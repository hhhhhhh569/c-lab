// 校验 index.html：JS 语法、DOM 引用、自测题、教材章节、数据结构章节、排序表
// 用法：node tools/check-index.js
const fs = require("fs");
const path = require("path");

const file = path.join(__dirname, "..", "index.html");
const html = fs.readFileSync(file, "utf8");
let fail = 0;
function bad(msg) { console.log("FAIL: " + msg); fail++; }

/* ---------- 1. JS 语法 ---------- */
const m = html.match(/<script>([\s\S]*?)<\/script>/);
if (!m) { bad("no script tag"); process.exit(1); }
try {
  new Function(m[1]);
  console.log("OK  JS syntax");
} catch (e) {
  bad("JS syntax error: " + e.message);
}

/* ---------- 2. QUIZ ---------- */
const quizMatch = m[1].match(/var QUIZ = (\[[\s\S]*?\n  \]);/);
if (!quizMatch) {
  bad("cannot locate QUIZ array");
} else {
  try {
    const QUIZ = new Function("return " + quizMatch[1])();
    console.log("OK  QUIZ parsed, " + QUIZ.length + " questions");
    QUIZ.forEach((q, i) => {
      if (!Array.isArray(q.opts) || q.opts.length < 2) bad("Q" + (i + 1) + " opts invalid");
      if (!(q.ans >= 0 && q.ans < q.opts.length)) bad("Q" + (i + 1) + " ans out of range: " + q.ans);
      if (!q.why || q.why.length < 10) bad("Q" + (i + 1) + " missing explanation");
      if (!q.q) bad("Q" + (i + 1) + " missing question text");
    });
    const dist = {};
    QUIZ.forEach(q => { dist[q.ans] = (dist[q.ans] || 0) + 1; });
    console.log("OK  answer distribution: " + JSON.stringify(dist));
    const covered = new Set(QUIZ.map(q => q.ans));
    if (covered.size < 3) bad("正确答案位置只覆盖了 " + covered.size + " 个位置，太容易被蒙");
  } catch (e) {
    bad("QUIZ eval error: " + e.message);
  }
}

/* ---------- 3. PITFALLS ---------- */
const pitMatch = m[1].match(/var PITFALLS = (\[[\s\S]*?\n  \]);/);
if (!pitMatch) {
  bad("cannot locate PITFALLS array");
} else {
  try {
    const P = new Function("return " + pitMatch[1])();
    console.log("OK  PITFALLS parsed, " + P.length + " entries");
    P.forEach((p, i) => {
      ["title", "why", "bad", "good"].forEach(k => {
        if (!p[k]) bad("P" + (i + 1) + " missing " + k);
      });
    });
  } catch (e) {
    bad("PITFALLS eval error: " + e.message);
  }
}

/* ---------- 4. BOOK（C 教材） ---------- */
function checkChapters(varName, expectCount, label) {
  const mm2 = m[1].match(new RegExp("var " + varName + " = (\\[[\\s\\S]*?\\n  \\]);"));
  if (!mm2) { bad("cannot locate " + varName); return; }
  let B;
  try {
    B = new Function("return " + mm2[1])();
  } catch (e) {
    bad(varName + " eval error: " + e.message);
    return;
  }
  console.log("OK  " + varName + " parsed, " + B.length + " chapters");
  if (B.length !== expectCount) bad(label + " 应为 " + expectCount + " 章，实际 " + B.length);
  B.forEach((b, i) => {
    if (b.ch !== i + 1) bad(label + " 第 " + (i + 1) + " 章序号错位: " + b.ch);
    ["title", "pages", "points"].forEach(k => {
      if (!b[k]) bad(label + " 第 " + b.ch + " 章缺 " + k);
    });
    if (typeof b.star !== "boolean") bad(label + " 第 " + b.ch + " 章 star 非布尔");
  });
  // 页码必须递增且不重叠
  let prevEnd = 0;
  B.forEach(b => {
    const p = b.pages.match(/^(\d+)[–-](\d+)$/);
    if (!p) { bad(label + " 第 " + b.ch + " 章页码格式异常: " + b.pages); return; }
    const start = Number(p[1]);
    const end = Number(p[2]);
    if (start < prevEnd) bad(label + " 第 " + b.ch + " 章起始页 " + start + " 小于上一章结束页 " + prevEnd);
    if (end < start) bad(label + " 第 " + b.ch + " 章页码倒置: " + b.pages);
    prevEnd = end;
  });
}
checkChapters("BOOK", 10, "C 教材");
checkChapters("DS_CHAPTERS", 8, "数据结构");

/* ---------- 5. 排序对比表 ---------- */
const rowMatch = m[1].match(/var SORT_ROWS = (\[[\s\S]*?\n  \]);/);
if (!rowMatch) {
  bad("cannot locate SORT_ROWS");
} else {
  try {
    const R = new Function("return " + rowMatch[1])();
    console.log("OK  SORT_ROWS parsed, " + R.length + " algorithms");
    if (R.length !== 8) bad("排序算法应为 8 个，实际 " + R.length);
    R.forEach((row, i) => {
      if (row.length !== 7) bad("第 " + (i + 1) + " 行应有 7 列，实际 " + row.length);
      const stability = row[5];
      if (stability !== "稳定" && stability !== "不稳定") {
        bad("第 " + (i + 1) + " 行稳定性取值异常: " + stability);
      }
    });
    // 稳定的必须正好是 插入/冒泡/归并/基数 四个
    const stableNames = R.filter(r => r[5] === "稳定").map(r => r[0]);
    console.log("OK  stable algorithms: " + stableNames.join(", "));
    if (stableNames.length !== 4) bad("稳定排序应正好 4 个，实际 " + stableNames.length);
    // 平均 O(n log n) 里稳定的只有归并
    const nlogn = R.filter(r => typeof r[2] === "string" && r[2].indexOf("n log n") !== -1);
    const nlognStable = nlogn.filter(r => r[5] === "稳定");
    if (nlognStable.length !== 1 || nlognStable[0][0].indexOf("归并") === -1) {
      bad("平均 O(n log n) 中稳定的应只有归并，实际: " + nlognStable.map(r => r[0]).join(","));
    }
  } catch (e) {
    bad("SORT_ROWS eval error: " + e.message);
  }
}

/* ---------- 6. DOM id ---------- */
const ids = new Set();
let mm;
const idRe = /\sid="([^"]+)"/g;
while ((mm = idRe.exec(html)) !== null) ids.add(mm[1]);

const usedIds = new Set();
const useRe = /getElementById\("([^"]+)"\)/g;
while ((mm = useRe.exec(m[1])) !== null) usedIds.add(mm[1]);

usedIds.forEach(id => {
  if (!ids.has(id)) bad('getElementById("' + id + '") 在 HTML 中不存在');
});
console.log("OK  DOM ids: used " + usedIds.size + ", all resolved");

/* ---------- 7. 页签映射 ---------- */
const panelRe = /data-panel="([^"]+)"/g;
const panels = [];
while ((mm = panelRe.exec(html)) !== null) panels.push(mm[1]);
panels.forEach(p => {
  if (!ids.has("panel-" + p)) bad('tab data-panel="' + p + '" 找不到 #panel-' + p);
});
console.log("OK  tabs: " + panels.length + " panels mapped");

/* ---------- 8. 标签闭合粗检 ---------- */
["section", "div", "table", "script", "style"].forEach(tag => {
  const open = (html.match(new RegExp("<" + tag + "[\\s>]", "g")) || []).length;
  const close = (html.match(new RegExp("</" + tag + ">", "g")) || []).length;
  if (open !== close) bad("<" + tag + "> 开闭不配对: " + open + " 开 / " + close + " 闭");
});

/* ---------- 8.5 KMP 模块结构 ---------- */
["longestBorder", "buildKmp", "loadKmp", "renderKmp"].forEach(fn => {
  if (m[1].indexOf("function " + fn) === -1) bad("index.html 缺少 KMP 函数 " + fn);
});
["kmpInput", "kmpLoad", "kmpPrev", "kmpNext", "kmpAll", "kmpChars", "kmpTable", "kmpExplain", "kmpPresets"].forEach(id => {
  if (!ids.has(id)) bad("KMP 缺少元素 #" + id);
});
// KMP 约定必须是 1-based 且 next[1]=0
if (!/next\[1\]\s*=\s*0/.test(m[1])) bad("KMP 未按王道约定设 next[1]=0");
if (!/下标从 1 开始/.test(html)) bad("KMP 面板未声明 1-based 约定");

/* ---------- 9. CODE_FILES 括号配平 ---------- */
function stripLiterals(src) {
  return src
    .replace(/\/\/[^\n]*/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/'(?:\\.|[^'\\])'/g, "''")
    .replace(/"(?:\\.|[^"\\])*"/g, '""');
}

const codeMatch = m[1].match(/var CODE_FILES = (\[[\s\S]*?\n  \]);/);
if (codeMatch) {
  try {
    const F = new Function("return " + codeMatch[1])();
    console.log("OK  CODE_FILES parsed, " + F.length + " snippets");
    F.forEach(f => {
      const s = stripLiterals(f.code);
      const open = (s.match(/\{/g) || []).length;
      const close = (s.match(/\}/g) || []).length;
      if (open !== close) bad(f.label + " 花括号不配平: " + open + " vs " + close);
      const po = (s.match(/\(/g) || []).length;
      const pc = (s.match(/\)/g) || []).length;
      if (po !== pc) bad(f.label + " 圆括号不配平: " + po + " vs " + pc);
    });
  } catch (e) {
    bad("CODE_FILES eval error: " + e.message);
  }
}

console.log(fail === 0 ? "ALL PASS" : ("FAILURES: " + fail));
process.exit(fail === 0 ? 0 : 1);
