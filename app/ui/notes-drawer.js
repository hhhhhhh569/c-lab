/*
 * 全局笔记抽屉（代码笔记第三阶段 A 薄壳：读 + 搜 + 聚合 + 统一导出导入 + 跳转）。
 *
 * **不做编辑**：编辑仍然回各挂载点的内联折叠区（app/ui/notes-panel.js）。
 * 抽屉是「集中查看」，不是第二个编辑器——两个入口各自发明一套编辑状态，
 * 迟早出现「这边改了那边没变」的分歧。
 *
 * 三条硬约束：
 *   1) 容器与入口按钮都在所有 #panel-* 之外（见 app/index.html 的位置说明），
 *      所以 tabs.show() 的 hidden 类永远碰不到它们；
 *   2) 抽屉开合**不写 hash**：它不是页面状态的一部分，写进去会让「点页签」
 *      「分享链接」这些既有往返多一个无关字段（也就会多一条写 hash 的路径）。
 *      跳转仍然是 navigate(state) → router.go 这一条路；
 *   3) 导出/导入复用 notes-transfer.js（与内联折叠区同一份实现）。
 *
 * 跳转只到「页签级」：切页签 + 滚动到该挂载点的容器。不为某一条 trap /
 * 某一题扩 hash schema——那会让每条笔记都变成一条需要维护的深链。
 */
import { el } from "./dom.js";
import { groupNotes, searchNotes } from "../core/notes.js";
import { quizStateForTopic, tabState } from "../core/link.js";
import { exportNotesFile, readImportFile, commitImport } from "./notes-transfer.js";
import { refreshAllNotesPanels } from "./notes-panel.js";

/** mountId → 中文名（只影响显示，不参与关联键；关联键永远是 mountId 原值）。 */
export const MOUNT_LABELS = Object.freeze({
  "quiz-explain": "自测解析",
  "kmp-str": "KMP 手算",
  trap: "C 陷阱"
});

/** mountId → 目标页签（页签级；`null` 表示不知道该去哪，不硬跳）。 */
const MOUNT_PANEL = Object.freeze({
  "quiz-explain": "quiz",
  "kmp-str": "kmp",
  trap: "traps"
});

/** 组标题：topic 用题库名字，mountId 用中文名；查不到就显示原值（绝不隐藏组）。 */
function groupTitle(key, by, bank) {
  if (by === "mountId") return MOUNT_LABELS[key] || (key || "（无挂载点）");
  if (!bank || !Array.isArray(bank.topics)) return key;
  const t = bank.topics.find((x) => x.id === key);
  return t ? t.name + "（" + key + "）" : key;
}

/**
 * @param {HTMLElement} host 抽屉容器（必须在所有 #panel-* 之外）
 * @param {{api:object, bank?:object, navigate?:Function, onChange?:Function}} hooks
 *   api      createNotes(...) 实例
 *   bank     题库（用于 topic 名字；缺省时显示 topic id）
 *   navigate(state) 唯一跳转入口（main.js 接到 router.go）
 *   onChange 抽屉写完数据后的回调（刷新摘要等）
 * @returns {{open:Function, close:Function, toggle:Function, isOpen:Function,
 *            refresh:Function, destroy:Function, groupBy:Function, query:Function}}
 */
export function initNotesDrawer(host, hooks) {
  const hk = hooks || {};
  const api = hk.api;
  const noop = { open() {}, close() {}, toggle() {}, isOpen: () => false, refresh() {}, destroy() {}, groupBy() {}, query() {} };
  if (!host || !api) return noop;

  const panel = el("div", "notes-drawer-panel");
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "全部代码笔记");
  host.appendChild(panel);

  let by = "topic";          // 当前分组维度
  let q = "";                // 当前搜索词
  let preview = null;        // 导入预览（不写盘）
  let opened = false;

  /* ---------- 骨架：标题栏 ---------- */
  const head = el("div", "notes-drawer-head");
  const titleWrap = el("div", "notes-drawer-titlewrap");
  titleWrap.appendChild(el("span", "notes-drawer-title", "全部代码笔记"));
  const summary = el("span", "notes-drawer-sum", "");
  titleWrap.appendChild(summary);
  head.appendChild(titleWrap);
  const closeBtn = el("button", "btn ghost notes-drawer-close", "关闭");
  closeBtn.type = "button";
  closeBtn.addEventListener("click", () => close());
  head.appendChild(closeBtn);
  panel.appendChild(head);

  /* ---------- 工具条：搜索 + 分组切换 ---------- */
  const tools = el("div", "notes-drawer-tools");
  const search = el("input", "notes-drawer-search");
  search.type = "search";
  search.placeholder = "搜索标题 / 代码 / 知识点 / 挂载点…";
  search.addEventListener("input", () => { q = search.value; renderList(); });
  tools.appendChild(search);

  const modeRow = el("div", "notes-drawer-modes");
  const modeBtns = {};
  [["topic", "按知识点"], ["mountId", "按挂载点"]].forEach(([key, label]) => {
    const b = el("button", "btn ghost notes-drawer-mode", label);
    b.type = "button";
    b.setAttribute("data-by", key);
    b.addEventListener("click", () => { by = key; renderList(); });
    modeBtns[key] = b;
    modeRow.appendChild(b);
  });
  tools.appendChild(modeRow);
  panel.appendChild(tools);

  /* ---------- 导出 / 导入（与内联折叠区同一份实现） ---------- */
  const bar = el("div", "notes-drawer-bar");
  const expBtn = el("button", "btn ghost notes-drawer-export", "导出 JSON");
  expBtn.type = "button";
  expBtn.addEventListener("click", () => {
    try {
      exportNotesFile(api);
      clearMsg();
      renderAll();
    } catch (e) {
      showMsg("导出失败：" + String(e && e.message || e), true);
    }
  });
  const impLabel = el("label", "btn ghost notes-import notes-drawer-import", "导入 JSON");
  const fileInput = el("input", "notes-file notes-drawer-file");
  fileInput.type = "file";
  fileInput.accept = "application/json,.json";
  fileInput.addEventListener("change", () => {
    const f = fileInput.files && fileInput.files[0];
    fileInput.value = "";
    if (!f) return;
    readImportFile(f, api).then((p) => {
      preview = p;
      clearMsg();
      renderAll();
    }).catch((e) => showMsg("导入失败：" + String(e && e.message || e), true));
  });
  impLabel.appendChild(fileInput);
  bar.appendChild(expBtn);
  bar.appendChild(impLabel);
  panel.appendChild(bar);

  /* ---------- 消息条（错误/提示，始终在 DOM 里只切可见性） ---------- */
  const msg = el("div", "notes-error hidden notes-drawer-msg");
  panel.appendChild(msg);

  /* ---------- 分组列表 ---------- */
  const listBox = el("div", "notes-drawer-list");
  panel.appendChild(listBox);

  function clearMsg() { msg.textContent = ""; msg.classList.add("hidden"); }
  function showMsg(text, isErr) {
    msg.textContent = text;
    msg.classList.toggle("notes-msg-ok", !isErr);
    msg.classList.remove("hidden");
  }

  /*
   * 跳转：只切页签 + 滚动到挂载点容器。
   * 先 navigate（router.go 会同步 applyState），再在下一帧滚——
   * 页签刚显示出来时布局还没稳，立刻 scrollIntoView 可能算到 0 高度。
   *
   * 为什么 quiz 用 quizStateForTopic 而不是裸 tabState：页签级 = 「到这个页签」，
   * 但自测页一次渲染一组题，不按知识点过滤的话目标那道题的容器根本不在页面上，
   * 「滚动到挂载点」就落空。这个工厂用的是**既有** hash 字段（panel/topic/mode），
   * 不新增 schema，也不引入精确定位参数。
   * KMP 用裸 tabState：kmpState() 会顺手把模式串改成固定值，那等于把用户
   * 正在算的那个串覆盖掉——跳转不该改用户数据。
   */
  function noteTarget(n) {
    const mountId = n.mountId || "";
    const panelName = MOUNT_PANEL[mountId];
    if (panelName === "quiz" && n.topic) return quizStateForTopic(n.topic);
    if (panelName === "kmp") return tabState("kmp");
    if (panelName === "traps") return tabState("traps");
    return null;
  }

  /*
   * 目标容器可能被两层折叠挡着：
   *   ① 卡片本身是 .pit，靠 .open 类展开（陷阱页每条陷阱一个）；
   *   ② 笔记区是 <details class="notes-fold">，靠 open 属性展开。
   * 不打开它们，scrollIntoView 会落到一个 display:none 的元素上——「跳过去了
   * 但什么也看不见」，这比不跳更糟。所以这里显式沿祖先链把两层都展开。
   */
  function revealAncestors(node) {
    let cur = node;
    while (cur && cur !== document.body) {
      if (cur.classList && cur.classList.contains("pit")) cur.classList.add("open");
      if (cur.tagName === "DETAILS" && "open" in cur) cur.open = true;
      cur = cur.parentNode;
    }
  }

  function scrollToMount(n) {
    const mountId = n.mountId || "";
    let target = null;
    if (mountId === "kmp-str") target = document.getElementById("kmpNotes");
    else if (mountId === "quiz-explain") {
      const all = document.querySelectorAll(".qnotes");
      target = all && all.length ? all[0] : null;
    } else if (mountId === "trap") {
      const list = document.querySelectorAll("#trapList .pit");
      target = Array.prototype.find.call(list || [], (p) => p.getAttribute &&
        p.getAttribute("data-topic") === n.topic) || null;
    }
    if (!target) return;
    revealAncestors(target);
    if (target.scrollIntoView) target.scrollIntoView({ block: "center" });
  }

  function jumpTo(n) {
    const st = noteTarget(n);
    if (st && hk.navigate) hk.navigate(st);
    // 无论有没有 hash 可写，都滚到容器；下一帧做，避开「刚显示就量高度」
    setTimeout(() => scrollToMount(n), 0);
    close();
  }

  function noteRow(n) {
    const row = el("div", "notes-drawer-item");
    row.setAttribute("data-note-id", n.id);
    row.setAttribute("data-topic", n.topic || "");
    row.setAttribute("data-mount", n.mountId || "");

    const line = el("div", "notes-drawer-item-head");
    line.appendChild(el("span", "notes-drawer-item-title", n.title || "未命名笔记"));
    line.appendChild(el("span", "notes-drawer-item-time", (n.updatedAt || "").slice(0, 10)));
    row.appendChild(line);

    const meta = el("div", "notes-drawer-item-meta");
    meta.appendChild(el("span", "notes-drawer-chip", MOUNT_LABELS[n.mountId] || n.mountId || "未标注"));
    meta.appendChild(el("span", "notes-drawer-chip", n.topic || ""));
    if (n.language) meta.appendChild(el("span", "notes-drawer-chip", n.language));
    row.appendChild(meta);

    if (n.code) {
      // 只给前几行：这里要么看一眼确认是哪条，要么点进去改；全文去内联区看
      const first = String(n.code).split("\n").slice(0, 3).join("\n");
      const pre = el("pre", "notes-drawer-code");
      pre.textContent = first;
      row.appendChild(pre);
    }

    const go = el("button", "btn ghost notes-drawer-go", "跳到该页签");
    go.type = "button";
    go.addEventListener("click", (ev) => { if (ev && ev.stopPropagation) ev.stopPropagation(); jumpTo(n); });
    row.appendChild(go);
    // 整行也可点：按钮和整行是同一个动作，不存在两套语义
    row.addEventListener("click", () => jumpTo(n));
    return row;
  }

  function renderList() {
    // 分组切换按钮的视觉状态
    Object.keys(modeBtns).forEach((k) => modeBtns[k].classList.toggle("active", k === by));

    const all = api.notes;
    const hit = searchNotes(all, q);
    const groups = groupNotes(hit, by);

    // 摘要：全量条数 + （搜索时）命中条数
    summary.textContent = q
      ? "共 " + all.length + " 条，命中 " + hit.length + " 条"
      : "共 " + all.length + " 条";

    listBox.innerHTML = "";
    listBox.setAttribute("data-group-by", by);

    /*
     * 「还没导出过」警告**只在这里出现一份**（第三阶段收敛：各锚点不再重复）。
     * 只在真有笔记时提示——没有笔记的人没什么可备份的。
     */
    const last = api.lastExportedAt();
    if (all.length > 0 && !last) {
      listBox.appendChild(el("p", "notes-warn notes-drawer-warn",
        "还没有导出过。localStorage 可能被清理，建议现在导出一份 JSON 备份。"));
    } else if (last) {
      listBox.appendChild(el("p", "notes-meta notes-drawer-meta", "上次导出：" + last));
    }

    if (preview) {
      listBox.appendChild(previewBox());
      return;
    }

    if (hit.length === 0) {
      listBox.appendChild(el("p", "notes-empty", all.length === 0
        ? "还没有笔记。答完题、推完一个 KMP 串、看完一条 C 陷阱，在内联折叠区写下你的版本，它会汇总到这里。"
        : "没有匹配「" + q + "」的笔记。"));
      return;
    }

    groups.forEach((g) => {
      const box = el("section", "notes-drawer-group");
      box.setAttribute("data-group-key", g.key);
      const gh = el("div", "notes-drawer-group-head");
      gh.appendChild(el("span", "notes-drawer-group-title", groupTitle(g.key, by, hk.bank)));
      gh.appendChild(el("span", "notes-drawer-group-count", "（" + g.count + "）"));
      box.appendChild(gh);
      g.notes.forEach((n) => box.appendChild(noteRow(n)));
      listBox.appendChild(box);
    });
  }

  function previewBox() {
    const p = preview;
    const box = el("div", "notes-import-preview notes-drawer-preview");
    box.appendChild(el("p", "notes-import-title",
      "导入预览：" + p.fileName + "（不会立即覆盖现有笔记）"));
    box.appendChild(el("p", "notes-import-summary",
      "当前 " + api.notes.length + " 条 → 合并后 " + p.merged.length + " 条；拒绝 " +
      p.rejected.length + " 条。"));
    if (p.rejected.length) {
      const ul = el("ul", "notes-import-rejects");
      p.rejected.forEach((x) => ul.appendChild(el("li", "", (x.id ? x.id + "：" : "") + x.reason)));
      box.appendChild(ul);
    }
    const row = el("div", "notes-editor-row");
    const yes = el("button", "btn notes-drawer-import-yes", "确认导入");
    yes.type = "button";
    yes.addEventListener("click", () => {
      try {
        commitImport(api, preview);       // 唯一写盘点
        const n = preview.rejected.length;
        preview = null;
        clearMsg();
        refreshAllNotesPanels();
        if (hk.onChange) hk.onChange();
        renderAll();
        showMsg("导入完成" + (n ? "，拒绝 " + n + " 条" : "") + "。", false);
      } catch (e) {
        showMsg("确认导入失败：" + String(e && e.message || e) + "。现有笔记没有被改动。", true);
      }
    });
    const no = el("button", "btn ghost notes-drawer-import-no", "取消");
    no.type = "button";
    no.addEventListener("click", () => { preview = null; clearMsg(); renderAll(); });
    row.appendChild(yes);
    row.appendChild(no);
    box.appendChild(row);
    return box;
  }

  function renderAll() {
    renderList();
    if (hk.onChange) hk.onChange();
  }

  function open() {
    if (opened) return;
    opened = true;
    host.classList.remove("hidden");
    host.setAttribute("data-open", "1");
    if (hk.onOpenChange) hk.onOpenChange(true);
    renderAll();
    search.focus();
  }

  function close() {
    if (!opened) return;
    opened = false;
    host.classList.add("hidden");
    host.removeAttribute("data-open");
    if (hk.onOpenChange) hk.onOpenChange(false);
  }

  function toggle() { if (opened) close(); else open(); }

  /*
   * 点容器背板关闭：抽屉是「内联下拉式」而不是模态浮层——这是刻意的。
   * 模态浮层会盖住页签栏，于是「抽屉打开时还能不能切页签」就变成 CSS 层叠的
   * 运气问题；内联展开时页签始终可点，两种方向的交互都天然成立。
   */
  host.addEventListener("click", (ev) => { if (ev && ev.target === host) close(); });

  host.classList.add("hidden");
  renderList();

  return {
    open,
    close,
    toggle,
    isOpen: () => opened,
    refresh: renderList,
    /** 测试/调试用：强制分组维度与搜索词（不经过 DOM 事件）。 */
    groupBy(k) { by = k === "mountId" ? "mountId" : "topic"; renderList(); return by; },
    query(s) { q = String(s == null ? "" : s); search.value = q; renderList(); return q; },
    destroy() {
      /*
       * DOM 桩没有 contains（真实元素有），这里两种都兼容：
       * 用 contains 时是真实 DOM 的语义，退化到 indexOf 时是桩的语义。
       * 只做「摘掉自己加的那个 panel」，不越权清空宿主容器。
       */
      const has = typeof host.contains === "function"
        ? host.contains(panel)
        : Array.prototype.indexOf.call(host.children || [], panel) !== -1;
      if (has) host.removeChild(panel);
    }
  };
}
