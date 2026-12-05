// 校验 index.html：JS 语法、DOM 引用、自测题答案索引、教材章节数据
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

/* ---------- 4. BOOK 章节数据 ---------- */
const bookMatch = m[1].match(/var BOOK = (\[[\s\S]*?\n  \]);/);
if (!bookMatch) {
  bad("cannot locate BOOK array");
} else {
  try {
    const B = new Function("return " + bookMatch[1])();
    console.log("OK  BOOK parsed, " + B.length + " chapters");
    if (B.length !== 10) bad("教材应为 10 章，实际 " + B.length);
    B.forEach((b, i) => {
      const expectCh = i + 1;
      if (b.ch !== expectCh) bad("第 " + expectCh + " 章序号错位: " + b.ch);
      ["title", "pages", "points"].forEach(k => {
        if (!b[k]) bad("第 " + b.ch + " 章缺 " + k);
      });
      if (typeof b.star !== "boolean") bad("第 " + b.ch + " 章 star 非布尔");
    });
    // 页码必须递增，避免抄错
    let prevEnd = 0;
    B.forEach(b => {
      const mm2 = b.pages.match(/^(\d+)[–-](\d+)$/);
      if (!mm2) { bad("第 " + b.ch + " 章页码格式异常: " + b.pages); return; }
      const start = Number(mm2[1]);
      if (start < prevEnd) bad("第 " + b.ch + " 章起始页 " + start + " 小于上一章结束页 " + prevEnd);
      prevEnd = Number(mm2[2]);
    });
  } catch (e) {
    bad("BOOK eval error: " + e.message);
  }
}

/* ---------- 5. DOM id ---------- */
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

/* ---------- 6. 页签映射 ---------- */
const panelRe = /data-panel="([^"]+)"/g;
const panels = [];
while ((mm = panelRe.exec(html)) !== null) panels.push(mm[1]);
panels.forEach(p => {
  if (!ids.has("panel-" + p)) bad('tab data-panel="' + p + '" 找不到 #panel-' + p);
});
console.log("OK  tabs: " + panels.length + " panels mapped");

/* ---------- 7. CODE_FILES 括号配平 ---------- */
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
