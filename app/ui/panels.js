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
  debug: "panel-debug"
};

/** 页签点击 → 只显示对应面板。返回 switchTab(name) 供搜索跳转复用。 */
export function initTabs(onSwitch) {
  const tabs = document.querySelectorAll(".tab");
  tabs.forEach((t) => {
    t.addEventListener("click", () => {
      tabs.forEach((x) => x.classList.remove("active"));
      t.classList.add("active");
      Object.values(PANEL_IDS).forEach((id) => $(id).classList.add("hidden"));
      $(PANEL_IDS[t.dataset.panel]).classList.remove("hidden");
      if (onSwitch) onSwitch(t.dataset.panel);
    });
  });

  return function switchTab(panelName) {
    const t = document.querySelector('.tab[data-panel="' + panelName + '"]');
    if (t) t.click();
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
