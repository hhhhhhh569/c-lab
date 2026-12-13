/*
 * 链表动手玩：把 core/list.js 的「步骤快照」画成结点 + 指针 + 虚拟内存。
 *
 * 这里只做渲染与交互，一个指针都不算。快照（snap）里已经带好了
 * 每一步的 head / 结点 / 指针指向，UI 按 index 画就行。
 */
import { $, el } from "./dom.js";
import { esc } from "../core/html.js";
import {
  addrOf, createList, memRows, valuesOf, nodeById,
  pushFrontOp, pushBackOp, removeValueOp, reverseOp, wrongOrderOp,
  hasCycleOp, mergeOp, removeNthOp, compareHeadInsertOp
} from "../core/list.js";
import { resolveStep, topicForAnim, quizStateForTopic, OPS, MARKS } from "../core/link.js";

/*
 * 自动播放按钮的两种状态。
 *
 * 为什么不用文本里的 static 文案：播放器会在播到末尾时自己停下，
 * 如果按钮不跟着变回「自动播放」，用户看到的是「暂停」却没有任何东西在播，
 * 再点一下会以为要暂停，实际是重新开始。
 */
function paintAutoBtn(btn, playing) {
  if (!btn) return;
  btn.textContent = playing ? "暂停" : "自动播放";
  if (playing) btn.setAttribute("aria-pressed", "true");
  else btn.removeAttribute("aria-pressed");
}

/* ---------- 通用步骤播放器（基本操作与题型演示共用同一套逻辑） ---------- */
function makePlayer(handles) {
  const state = { steps: [], at: 0, timer: null };

  function stopTimer() {
    if (state.timer !== null) {
      clearTimeout(state.timer);
      state.timer = null;
      notifyPlay();
    }
  }

  /**
   * 通知外部「在播 / 停了」。
   * 暂停键必须能反映真实状态：只看按钮文案的话，播完自动停下时按钮会一直写着
   * 「暂停」，用户再点一下反而以为要暂停（其实那是重新播放）。
   */
  function notifyPlay() {
    if (handles.onPlay) handles.onPlay(state.timer !== null);
  }

  function current() {
    return state.steps[state.at] || null;
  }

  function paint() {
    const st = current();
    handles.onStep(st, state.at, state.steps.length);
  }

  function set(steps, toEnd) {
    stopTimer();
    state.steps = steps || [];
    state.at = toEnd ? Math.max(0, state.steps.length - 1) : 0;
    paint();
  }

  function goto(i) {
    stopTimer();
    if (state.steps.length === 0) return;
    state.at = Math.max(0, Math.min(state.steps.length - 1, i));
    paint();
  }

  /** 单步：已经在末尾时，先回到开头再走一步（等于「回放」）。 */
  function next() {
    if (state.steps.length === 0) return;
    if (state.at >= state.steps.length - 1) { state.at = 0; paint(); }
    else { state.at += 1; paint(); }
  }

  function prev() {
    if (state.steps.length === 0) return;
    state.at = Math.max(0, state.at - 1);
    paint();
  }

  function auto() {
    if (state.steps.length === 0) return;
    // 已经在自动播放时再点一次 = 暂停（否则用户没法让它停下来）
    if (state.timer !== null) { stopTimer(); return; }
    /*
     * 暂停后从当前位置接着播，而不是回到开头。
     * 回到开头会让「看到一半想暂停再看看」变成「重新看一遍」，
     * 这个操作在单步动画里几乎是必然要做的。
     */
    if (state.at >= state.steps.length - 1) state.at = 0;
    paint();
    const tick = () => {
      if (state.at >= state.steps.length - 1) { state.timer = null; notifyPlay(); paint(); return; }
      state.at += 1;
      paint();
      state.timer = setTimeout(tick, 850);
    };
    state.timer = setTimeout(tick, 850);
    notifyPlay();
  }

  return {
    set, goto, next, prev, auto, stopTimer,
    get at() { return state.at; },
    get len() { return state.steps.length; },
    get steps() { return state.steps; }
  };
}

/* ---------- 结点 + 指针 + 内存的渲染 ---------- */

/** 按 snap 里 head 出发走出的链（带 visited 防环）。 */
function chainOf(snap) {
  const byId = {};
  snap.nodes.forEach((n) => { byId[n.id] = n; });
  const out = [];
  const seen = new Set();
  let cur = snap.head;
  while (cur !== null && cur !== undefined && byId[cur] && !seen.has(cur)) {
    seen.add(cur);
    out.push(byId[cur]);
    cur = byId[cur].next;
  }
  return { list: out, byId };
}

function renderNodes(container, snap) {
  container.innerHTML = "";
  const { list } = chainOf(snap);
  if (list.length === 0) {
    container.appendChild(el("span", "empty-note", "空链表（head = NULL）"));
    return;
  }
  const ptrs = snap.ptrs.filter((p) => p.addr !== null);
  list.forEach((n, i) => {
    if (i > 0) container.appendChild(el("span", "arrow", "→"));
    const wrap = el("div", "node-wrap");
    // 该结点上的所有指针名（可能多个：prev/cur/next 同时指过来）
    const names = ptrs.filter((p) => p.id === n.id).map((p) => p.name);
    if (n.id === snap.head) names.unshift("head");
    if (names.length) wrap.appendChild(el("span", "ptr-tag", names.join(" · ")));
    const box = el("div", "node");
    box.appendChild(el("span", "node-val", String(n.value)));
    box.appendChild(el("span", "node-addr", addrOf(n.slot)));
    if (n.freed) box.classList.add("freed");
    if (snap.hl && snap.hl.id === n.id) box.classList.add(snap.hl.kind || "cur");
    wrap.appendChild(box);
    container.appendChild(wrap);
  });
  container.appendChild(el("span", "arrow", "→ NULL"));
}

/** 内存表：一个槽位一行，空闲槽位也列出来（这才看得出地址会被复用）。 */
function renderMem(table, snap) {
  table.innerHTML = "";
  const hlSlot = snap.hl && snap.hl.id ? (snap.nodes.find((x) => x.id === snap.hl.id) || {}).slot : -1;
  const rows = memRows({ mem: snap.nodes, head: snap.head }, hlSlot);

  /*
   * 无障碍：这张表是「数据表」而不是布局表，所以
   *   ① 表头格加 scope="col"，屏幕阅读器才知道「占用」是「状态」列的值；
   *   ② 表格本身有 aria-label，否则读出来只有「表格」两个字。
   * 纯视觉上完全看不出来，但不加的话这一块对读屏用户等于不存在。
   */
  table.setAttribute("aria-label", "虚拟内存视图：每个结点的地址、值、next 指向与占用状态");
  const thead = el("thead");
  const hr = el("tr");
  ["地址", "值", "next 指向", "状态"].forEach((t) => {
    const th = el("th", "", t);
    th.setAttribute("scope", "col");
    hr.appendChild(th);
  });
  thead.appendChild(hr);
  table.appendChild(thead);

  const tbody = el("tbody");
  rows.forEach((r) => {
    const tr = el("tr");
    if (r.hl) tr.classList.add("mem-hl");
    tr.appendChild(el("td", "", r.addr));
    tr.appendChild(el("td", "", r.free ? "—" : String(r.value)));
    tr.appendChild(el("td", "", r.free ? "—" : (r.nextAddr === null ? "NULL" : r.nextAddr)));
    const statusCell = el("td", r.free ? (r.everFreed ? "mem-reused" : "mem-free") : "mem-live",
      r.free ? (r.everFreed ? "空闲（曾被 free）" : "空闲") : "占用");
    tr.appendChild(statusCell);
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
}

/* ==================== 面板入口 ==================== */

export function initListDemo(hooks) {
  const hk = hooks || {};
  const nodeRow = $("nodeRow");
  const listLog = $("listLog");
  const pushVal = $("pushVal");
  const memTable = $("memTable");
  const stepCode = $("stepCode");
  const stepNote = $("stepNote");
  const stepInfo = $("stepInfo");
  const linkBar = $("listLinkBar");

  // 当前链表状态（纯数据）与「悬空指针」提示
  let list = createList();
  let dangling = null;
  let logLines = [];
  // 当前播放的是哪个操作（「练一道相关的题」要按它 + 当前步来选题目）
  let curOp = null;

  function log(msg, kind) {
    const cls = kind === "ok" ? "ok" : kind === "bad" ? "bad" : "";
    logLines.push(cls ? '<span class="' + cls + '">' + esc(msg) + "</span>" : esc(msg));
    if (logLines.length > 40) logLines.shift();
    listLog.innerHTML = logLines.join("\n");
    listLog.scrollTop = listLog.scrollHeight;
  }

  /* ----- 基本操作的播放器 ----- */
  const basic = makePlayer({
    onPlay: (playing) => paintAutoBtn($("lStepAuto"), playing),
    onStep(st, at, total) {
      if (!st) {
        nodeRow.innerHTML = "";
        nodeRow.appendChild(el("span", "empty-note", "空链表（head = NULL）"));
        stepCode.textContent = "";
        stepNote.innerHTML = "先做一次操作（头插 / 尾插 / 删除 / 反转），再点「单步」看指针是怎么动的。";
        memTable.innerHTML = "";
        stepInfo.textContent = "";
        renderLink(null, at);
        return;
      }
      renderNodes(nodeRow, st.snap);
      renderMem(memTable, st.snap);
      stepCode.textContent = st.code || "";
      stepNote.innerHTML = st.note || "";
      stepInfo.textContent = "第 " + (at + 1) + " / " + total + " 步";
      dangling = st.snap.dangling || null;
      renderLink(st, at);
      syncHash(at);
    }
  });

  /**
   * 把「正在看哪一步」写进地址栏。
   *
   * 用 mark 而不是 step 序号（有 mark 时）：序号会随动画实现变化，
   * 分享出去的链接会在下次改动画后落到别的地方；mark 是语义，落点运行时重新算。
   * 这一步里没有对应 mark 时退回写序号，至少保证链接能复现到同一步。
   *
   * 走 router.sync（replaceState）而不是 go：用户每点一次「下一步」都塞一条历史记录，
   * 会让返回键被卡在这一页里出不去。
   */
  function syncHash(at) {
    if (!hk.sync || !curOp) return;
    const st = basic.steps[at];
    let mark = null;
    if (st) {
      const marks = MARKS.filter((m) => m.test(st));
      // 取最具体的那个（MARKS 顺序即「具体 → 宽泛」）
      if (marks.length) mark = marks[0].key;
    }
    hk.sync({ panel: "list", op: curOp, mark: mark, step: mark ? null : at });
  }

  /**
   * 「练一道相关的题」按钮。
   * 每一步都可能推荐不同的题——停在「悬空」那一步推 free 不置空，
   * 停在「改 head」那一步推删除头结点的特例。这正是「不再猜」的意思。
   */
  function renderLink(step, at) {
    if (!linkBar) return;
    linkBar.innerHTML = "";
    if (!curOp || !step) {
      linkBar.style.display = "none";
      return;
    }
    const hit = topicForAnim(curOp, at, basic.steps);
    if (!hit || !hk.navigate) {
      linkBar.style.display = "none";
      return;
    }
    linkBar.style.display = "";
    const b = el("button", "btn ghost link-btn", hit.label + " →");
    b.type = "button";
    b.title = "跳到自测页，只抽「" + hit.topic + "」这个知识点的题";
    /*
     * 走 navigate（→ router.go）而不是自己切页签：切完页签才组题的话，
     * 地址栏还停在链表页，这条「练一道」的链接复制出去打开就不是这个状态。
     */
    b.addEventListener("click", () => {
      const st = quizStateForTopic(hit.topic);
      if (st) hk.navigate(st);
    });
    linkBar.appendChild(b);
    linkBar.appendChild(el("span", "link-note", "看动画之后马上做一道，比只看更记得住。"));
  }

  function loadResult(result) {
    list = result.list;
    dangling = null;
    basic.set(result.steps, true);   // 先显示最终结果
    if (result.log) log(result.log, result.found === false || result.changed === false ? "bad" : "ok");
  }

  function readVal(input) {
    const v = parseInt(input.value, 10);
    if (isNaN(v)) {
      log("请输入一个整数", "bad");
      return null;
    }
    return v;
  }

  /*
   * 记下「正在播放哪个操作」，再加载它的步骤。
   * 必须集中在一处：curOp 只写一次，「练一道相关的题」才不会因为
   * 某个按钮忘了记而推荐错题（这类漏记在页面上看不出来，只表现为推荐不对）。
   */
  function runOp(op, fn) {
    curOp = op;
    loadResult(fn(list));
  }

  /* ----- 基本操作按钮 ----- */
  $("btnFront").addEventListener("click", () => {
    const v = readVal(pushVal);
    if (v === null) return;
    runOp("front", (l) => pushFrontOp(l, v));
  });

  $("btnBack").addEventListener("click", () => {
    const v = readVal(pushVal);
    if (v === null) return;
    runOp("back", (l) => pushBackOp(l, v));
  });

  $("btnDel").addEventListener("click", () => {
    const v = readVal(pushVal);
    if (v === null) return;
    runOp("del", (l) => removeValueOp(l, v));
  });

  $("btnRev").addEventListener("click", () => {
    runOp("rev", reverseOp);
  });

  $("btnWrong").addEventListener("click", () => {
    const v = readVal(pushVal);
    if (v === null) return;
    runOp("wrong", (l) => wrongOrderOp(l, v));
  });

  $("btnClear").addEventListener("click", () => {
    list = createList();
    curOp = null;
    logLines = [];
    listLog.innerHTML = "";
    basic.set([], false);
    nodeRow.innerHTML = "";
    nodeRow.appendChild(el("span", "empty-note", "空链表（head = NULL）"));
    memTable.innerHTML = "";
    stepCode.textContent = "";
    log("已清空链表（相当于 free 全部结点），head = NULL，内存视图也一起清空");
  });

  $("lStepNext").addEventListener("click", () => basic.next());
  $("lStepPrev").addEventListener("click", () => basic.prev());
  $("lStepAuto").addEventListener("click", () => basic.auto());

  /* ==================== 题型演示 ==================== */
  const probSel = $("probSelect");
  const probA = $("probA");
  const probB = $("probB");
  const probN = $("probN");
  const probNodes = $("probNodes");
  const probCode = $("probCode");
  const probNote = $("probNote");
  const probInfo = $("probInfo");
  const probHint = $("probHint");

  const prob = makePlayer({
    onPlay: (playing) => paintAutoBtn($("pStepAuto"), playing),
    onStep(st, at, total) {
      if (!st) {
        probNodes.innerHTML = "";
        probNodes.appendChild(el("span", "empty-note", "先点「运行」，再看单步。"));
        probCode.textContent = "";
        probNote.innerHTML = "";
        probInfo.textContent = "";
        return;
      }
      renderNodes(probNodes, st.snap);
      probCode.textContent = st.code || "";
      probNote.innerHTML = st.note || "";
      probInfo.textContent = "第 " + (at + 1) + " / " + total + " 步";
    }
  });

  function syncProbInputs() {
    const kind = probSel.value;
    probB.style.display = kind === "merge" ? "" : "none";
    probN.style.display = kind === "nth" ? "" : "none";
    probHint.textContent = {
      cycle: "用「快慢指针」判环：慢的走 1 步、快的走 2 步，相遇就有环。末尾位置填 -1 表示无环。",
      merge: "合并两条已升序的链：每次取两条链头里较小的那个接到结果链尾。",
      nth: "删除倒数第 N 个：让 fast 先走 N 步，再和 slow 同步走，fast 到头时 slow 正好在待删结点的前一个。"
    }[kind] || "";
  }

  function parseVals(s) {
    return String(s).split(/[\s,，]+/).filter((x) => x !== "").map((x) => parseInt(x, 10)).filter((x) => !isNaN(x));
  }

  function runProb() {
    const kind = probSel.value;
    let result = null;
    if (kind === "cycle") {
      const vals = parseVals(probA.value);
      const pos = parseInt(probN.value, 10);
      result = hasCycleOp(vals, isNaN(pos) ? -1 : pos);
    } else if (kind === "merge") {
      const valsA = parseVals(probA.value);
      const valsB = parseVals(probB.value);
      if (valsA.length === 0 || valsB.length === 0) {
        probNote.innerHTML = "<b>两条链都得有结点</b>，否则没什么可合并的。";
        return;
      }
      result = mergeOp(valsA, valsB);
    } else {
      const vals = parseVals(probA.value);
      const n = parseInt(probN.value, 10);
      if (isNaN(n) || n < 1 || n > vals.length) {
        probNote.innerHTML = "<b>N 要在 1 到链表长度（" + vals.length + "）之间。</b>";
        return;
      }
      result = removeNthOp(vals, n);
    }
    if (!result) return;
    prob.set(result.steps, true);
    if (result.line && $("probResult")) $("probResult").innerHTML = "<b>结论：</b>" + result.line;
  }

  probSel.addEventListener("change", () => { syncProbInputs(); prob.set([], false); runProb(); });
  $("probRun").addEventListener("click", runProb);
  $("pStepNext").addEventListener("click", () => prob.next());
  $("pStepPrev").addEventListener("click", () => prob.prev());
  $("pStepAuto").addEventListener("click", () => prob.auto());

  /* ==================== 顺序表 vs 链表 并排对比（P12） ==================== */
  /*
   * 两边的画面都来自同一个步骤对象：左边读 st.arr / st.arrMove，右边读
   * st.nodes / st.arrows / st.head。一个 makePlayer 驱动两栏，步骤号天然同步，
   * 左右步数必然相等——不需要两份计时器，也没有「一边播完一边还在动」的可能。
   * 这一段不写 hash：它是纯对比演示，不是可分享的动画状态。
   */
  const cmpArrCells = $("cmpArrCells");
  const cmpLinkNodes = $("cmpLinkNodes");

  function renderCmpArr(st) {
    cmpArrCells.innerHTML = "";
    if (!st) return;
    st.arr.forEach((v, i) => {
      const cell = el("div", "cmp-cell", v);
      cell.appendChild(el("small", "", "[" + i + "]"));
      if (i === st.arrMove) cell.classList.add("move");
      if (i === st.arrFree) cell.classList.add("empty");
      cmpArrCells.appendChild(cell);
    });
  }

  function renderCmpLink(st) {
    cmpLinkNodes.innerHTML = "";
    if (!st) return;
    const arrow = (to) => el("span", "cmp-two-arrow", to === null ? "→ NULL" : "→");
    st.nodes.forEach((v, i) => {
      const wrap = el("div", "node-wrap");
      if (i === st.head) wrap.appendChild(el("span", "ptr-tag", "head"));
      const box = el("div", "node", v);
      // 新插入的 X 用绿色高亮，指向刚改过的箭头用 cur 色，方便一眼看出改了哪
      if (v === "X") box.classList.add("new");
      if (st.arrows.some((a) => a[0] === i && a[1] !== null)) box.classList.add("cur");
      wrap.appendChild(box);
      cmpLinkNodes.appendChild(wrap);
      cmpLinkNodes.appendChild(arrow(st.arrows[i][1]));
    });
  }

  const compare = makePlayer({
    onPlay: (playing) => paintAutoBtn($("cmpStepAuto"), playing),
    onStep(st, at, total) {
      $("cmpStepInfo").textContent = "第 " + (at + 1) + " / " + total + " 步";
      if (!st) {
        cmpArrCells.innerHTML = "";
        cmpLinkNodes.innerHTML = "";
        $("cmpArrCode").textContent = "";
        $("cmpLinkCode").textContent = "";
        $("cmpArrNote").textContent = "";
        $("cmpLinkNote").textContent = "";
        return;
      }
      renderCmpArr(st);
      renderCmpLink(st);
      $("cmpArrCode").textContent = st.code;
      $("cmpLinkCode").textContent = st.code;
      $("cmpArrNote").textContent = st.note;
      $("cmpLinkNote").textContent = st.note;
    }
  });

  $("cmpStepPrev").addEventListener("click", () => compare.prev());
  $("cmpStepNext").addEventListener("click", () => compare.next());
  $("cmpStepAuto").addEventListener("click", () => compare.auto());
  compare.set(compareHeadInsertOp().steps, false);
  paintAutoBtn($("cmpStepAuto"), false);

  /* ----- 初始化 ----- */
  basic.set([], false);
  /*
   * 播放键的文案由这里定，不靠 HTML 里的初始值：
   * 靠 HTML 的话，只要有人改了标记或没写，按钮就会是空白的，
   * 而「点一下才知道它是什么」是最不该出现的交互。
   */
  paintAutoBtn($("lStepAuto"), false);
  paintAutoBtn($("pStepAuto"), false);
  syncProbInputs();
  log("初始为空链表。先用「头插」和「尾插」加几个结点，然后点「单步」看指针怎么动。");
  runProb();

  /**
   * 对外：进入某个操作的某一步。hash 深链与「看这一步的动画」按钮都走它。
   *
   * @param {string} op front/back/del/rev/wrong
   * @param {{mark?:string, step?:number}} [target] 落点；都不给就停在第一步
   * @returns {{op:string, idx:number|null}} idx 为实际落点（找不到 mark 时为 null）
   *
   * 为什么要重新跑一遍操作而不是「记住上次的步骤」：
   *   分享链接进来时页面里可能还是初始空链表，根本没有步骤可跳；
   *   而且同一操作的步骤数会随题库/演示数据变化。重跑一次才有确定的步骤数组，
   *   也才能让「同一链接在任何人机器上落到同一步」成立。
   * 操作的数据源固定为 1..5 的链（首元素与题号无关，只保证删除/反转有足够结点）。
   */
  function play(op, target) {
    if (OPS.indexOf(op) === -1) return { op: op, idx: null };
    const base = seedList();
    const ops = {
      front: () => pushFrontOp(base, 0),
      back: () => pushBackOp(base, 6),
      del: () => removeValueOp(base, 1),         // 删头结点：才有「改 head」这一步
      rev: () => reverseOp(base),
      wrong: () => wrongOrderOp(base, 9)
    };
    const result = ops[op]();
    curOp = op;
    list = result.list;
    basic.set(result.steps, false);   // 先停在开头，再按 target 定位
    if (result.log) log(result.log, result.found === false || result.changed === false ? "bad" : "ok");

    const idx = resolveStep(result.steps, target || {});
    if (idx !== null) basic.goto(idx);
    return { op: op, idx: idx };
  }

  /** 演示用的固定链表 1..5（每次重跑都从同一状态出发，落点才可复现）。 */
  function seedList() {
    let l = createList();
    let r = pushBackOp(l, 1);
    [2, 3, 4, 5].forEach((v) => { r = pushBackOp(r.list, v); });
    return r.list;
  }

  return {
    play,
    get steps() { return basic.steps; },
    get at() { return basic.at; },
    /** P12 对比视图：步数与当前步号，供 E2E 核对左右同步。 */
    get compareAt() { return compare.at; },
    get compareLen() { return compare.len; }
  };
}
