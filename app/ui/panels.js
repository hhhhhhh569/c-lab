/* 页签切换与三个静态参考面板（易错点、C 教材脉络、数据结构、排序表、二叉树）。 */
import { $, el, collapsible } from "./dom.js";
import { esc } from "../core/html.js";
import { PITFALLS } from "../data/pitfalls.js";
import { BOOK, DS_CHAPTERS, SORT_ROWS, TREE_FACTS } from "../data/reference.js";

const PANEL_IDS = {
  pitfalls: "panel-pitfalls",
  quiz: "panel-quiz",
  list: "panel-list",
  codes: "panel-codes",
  book: "panel-book",
  ds: "panel-ds",
  kmp: "panel-kmp",
  traps: "panel-traps",
  sort: "panel-sort",
  tree: "panel-tree",
  graph: "panel-graph",
  debug: "panel-debug"
};

/**
 * 页签栏：**只负责显示**，不负责导航。
 *
 * 关键设计：点击页签本身不改 URL，而是把「用户想去哪个面板」交给 onSwitch；
 * onSwitch 在 main.js 里接到 router.go 上。于是「切页签」这件事全站只有一条路径
 * （router.go → applyState → show），地址栏永远跟着页面状态走。
 *
 * 反过来说：如果这里自己 hide/show（早先的实现就是），那么「点页签」和
 * 「点推荐卡的去看看」就成了两条路径——前者不写 hash，后者写；
 * 刷新之后两者结果不同，且这种不一致在页面上看不出来。
 *
 * @param {Function} [onSwitch] 用户点了某个页签时调用，参数是面板名
 * @returns {{show:Function, active:Function}} show 是纯 UI 切换（router 用）
 */
export function initTabs(onSwitch) {
  /*
   * 转成真数组再用。
   * 真实浏览器的 querySelectorAll 返回 NodeList——它**没有** find/forEach，
   * 而 DOM 桩返回的是真数组。若直接写 tabs.find(...)，桩上通过、浏览器里静默失效，
   * 表现为「点了页签没有任何反应」，而且不报错。
   */
  const tabs = Array.prototype.slice.call(document.querySelectorAll(".tab"));

  /** 把某个面板显示出来（纯 UI，不碰 URL）。 */
  function show(panelName) {
    Object.values(PANEL_IDS).forEach((id) => $(id).classList.add("hidden"));
    tabs.forEach((x) => x.classList.remove("active"));
    const t = tabs.find((x) => x.dataset.panel === panelName);
    if (t) t.classList.add("active");
    if (PANEL_IDS[panelName]) $(PANEL_IDS[panelName]).classList.remove("hidden");
  }

  tabs.forEach((t) => {
    t.addEventListener("click", () => {
      if (onSwitch) onSwitch(t.dataset.panel);
    });
  });

  return {
    show: show,
    active: () => {
      const t = tabs.find((x) => x.classList.contains("active"));
      return t ? t.dataset.panel : null;
    }
  };
}

/** 易错点：错误写法 → 为什么错 → 正确写法。 */
export function initPitfalls() {
  const list = $("pitList");
  PITFALLS.forEach((p, i) => {
    list.appendChild(collapsible(
      '<span><span class="idx">' + (i + 1) + ".</span>" + esc(p.title) + "</span><span>▾</span>",
      '<p class="why">' + p.why + "</p>" +
      '<p class="lbl bad">✗ 错误写法</p>' +
      '<pre class="bad"><code>' + esc(p.bad) + "</code></pre>" +
      '<p class="lbl good">✓ 正确写法</p>' +
      '<pre class="good"><code>' + esc(p.good) + "</code></pre>"
    ));
  });
}

const chapterHead = (b) =>
  '<span><span class="idx">' + (b.star ? "★" : "&nbsp;") + "</span>第 " + b.ch + " 章　" + b.title + "</span>" +
  '<span style="color:var(--muted);font-weight:400;font-size:12px">p.' + b.pages + " ▾</span>";

/** 教材脉络与数据结构八章：同一套折叠行。 */
export function initReference() {
  const bookList = $("bookList");
  BOOK.forEach((b) => bookList.appendChild(
    collapsible(chapterHead(b), '<p class="why">' + b.points + "</p>")
  ));

  const dsList = $("dsList");
  DS_CHAPTERS.forEach((b) => dsList.appendChild(
    collapsible(chapterHead(b), '<p class="why">' + b.points + "</p>")
  ));

  buildSortTable();
  buildTreeFacts();
}

/*
 * 表格先定成数据（表头 + 行），再一次性渲染。
 * 上一轮出过「表头 4 列、每行 n+1 格」的错位，所以这里把列数当成不变量。
 */
function buildSortTable() {
  const HEADERS = ["算法", "最好", "平均", "最坏", "空间", "稳定性", "链式存储"];
  const table = $("sortTable");

  const thead = el("thead");
  const hr = el("tr");
  HEADERS.forEach((t) => hr.appendChild(el("th", "", t)));
  thead.appendChild(hr);
  table.appendChild(thead);

  const tbody = el("tbody");
  SORT_ROWS.forEach((row) => {
    if (row.length !== HEADERS.length) {
      throw new Error("排序表行列数不符：表头 " + HEADERS.length + " 列，该行 " + row.length + " 格");
    }
    const tr = el("tr");
    row.forEach((cell, ci) => {
      const td = el("td");
      if (cell === null) {
        td.className = "na";
        td.textContent = "—";
        td.title = "希尔排序的时间复杂度取决于增量序列，无精确表达式";
      } else if (ci === 5) {
        td.className = row[5] === "稳定" ? "stable" : "unstable";
        td.textContent = cell;
      } else {
        td.textContent = cell;
      }
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
}

function buildTreeFacts() {
  const table = el("table", "cmp-table");
  const tb = el("tbody");
  TREE_FACTS.forEach((f) => {
    const tr = el("tr");
    tr.appendChild(el("td", "", f.k));
    const td2 = el("td", "", f.v);
    td2.style.fontFamily = '"Cascadia Code", Consolas, monospace';
    td2.style.color = "#9ecbff";
    tr.appendChild(td2);
    tb.appendChild(tr);
  });
  table.appendChild(tb);
  $("treeFacts").appendChild(table);
}
