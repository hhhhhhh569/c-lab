/*
 * C 陷阱面板：把 app/data/traps.js 的条目渲染成可折叠卡片。
 * 每条包含：原理 → 会踩坑的写法 → 正确写法 → 真实运行结果表 → 记忆点。
 * 运行结果表里的数字来自 c-src/traps.c（gcc 编译真跑过），页面只是展示。
 */
import { $, el } from "./dom.js";
import { esc } from "../core/html.js";
import { TRAPS } from "../data/traps.js";

const LEVEL_LABEL = { 1: "基础", 2: "进阶", 3: "老手也错" };

/*
 * 折叠体的主体用真实元素拼，不整段塞 innerHTML。
 * 原因：运行结果表要能做到「先定行列数据、再一次性渲染」，这也是全站表格的
 * 统一做法（第一版排序表就是表头 4 列而每行 5 格，纯读代码看不出来）。
 * 文字段落（含白名单标签）才用 innerHTML。
 */
function trapBody(t) {
  const body = el("div", "pit-body-inner");

  const why = el("p", "why");
  why.innerHTML = t.why;
  body.appendChild(why);

  body.appendChild(el("p", "lbl bad", "✗ 会踩坑的写法"));
  const preBad = el("pre", "bad");
  preBad.appendChild(el("code", "", t.bad));
  body.appendChild(preBad);

  body.appendChild(el("p", "lbl good", "✓ 正确写法"));
  const preGood = el("pre", "good");
  preGood.appendChild(el("code", "", t.good));
  body.appendChild(preGood);

  body.appendChild(el("p", "lbl", "真实运行结果"));

  // 运行结果表：两列（表达式 / 结果），行数据直接来自 traps.js
  const wrap = el("div", "trap-out");
  const table = el("table", "cmp-table");
  const tbody = el("tbody");
  t.out.forEach((row) => {
    if (row.length !== 2) throw new Error("陷阱结果表必须每行 2 格：" + t.title);
    const tr = el("tr");
    tr.appendChild(el("td", "", row[0]));
    const td = el("td", "trap-val", row[1]);
    tr.appendChild(td);
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  wrap.appendChild(table);
  body.appendChild(wrap);

  const note = el("p", "trap-note");
  note.innerHTML = t.note;
  body.appendChild(note);

  return body;
}

/** 自己拼折叠盒子：head 用 innerHTML（只是文字），body 用真实元素。 */
function collapsibleNode(headHtml, bodyNode) {
  const box = el("div", "pit");
  const head = el("div", "pit-head");
  head.innerHTML = headHtml;
  head.addEventListener("click", () => box.classList.toggle("open"));
  box.appendChild(head);
  box.appendChild(bodyNode);
  return box;
}

export function initTraps() {
  const list = $("trapList");
  const filter = $("trapFilter");
  const count = $("trapCount");

  function render(level) {
    list.innerHTML = "";
    const shown = level ? TRAPS.filter((t) => t.level === level) : TRAPS;
    count.textContent = "共 " + TRAPS.length + " 条，当前显示 " + shown.length + " 条";
    shown.forEach((t) => {
      const head =
        '<span><span class="idx">' + t.level + "</span>" + esc(t.title) + "</span>" +
        '<span class="tag d' + t.level + '">' + LEVEL_LABEL[t.level] + "</span>";
      list.appendChild(collapsibleNode(head, trapBody(t)));
    });
    if (shown.length === 0) {
      list.appendChild(el("p", "empty-note", "这个难度下没有条目。"));
    }
  }

  filter.addEventListener("change", () => render(Number(filter.value)));
  render(0);
  return { render };
}
