// 校验 index.html：JS 语法、DOM 引用是否都存在、自测题答案索引是否越界
// 用法：node tools/check-index.js
const fs = require("fs");
const path = require("path");

const file = path.join(__dirname, "..", "index.html");
const html = fs.readFileSync(file, "utf8");
let fail = 0;
function bad(msg) { console.log("FAIL: " + msg); fail++; }

// 1. JS 语法
const m = html.match(/<script>([\s\S]*?)<\/script>/);
if (!m) { bad("no script tag"); process.exit(1); }
try {
  new Function(m[1]);
  console.log("OK  JS syntax");
} catch (e) {
  bad("JS syntax error: " + e.message);
}

// 2. 抽取 QUIZ 检查答案索引
const quizMatch = m[1].match(/var QUIZ = (\[[\s\S]*?\n  \]);/);
if (!quizMatch) {
  bad("cannot locate QUIZ array");
} else {
  let QUIZ;
  try {
    QUIZ = new Function("return " + quizMatch[1])();
    console.log("OK  QUIZ parsed, " + QUIZ.length + " questions");
    QUIZ.forEach((q, i) => {
      if (!Array.isArray(q.opts) || q.opts.length < 2) bad("Q" + (i+1) + " opts invalid");
      if (!(q.ans >= 0 && q.ans < q.opts.length)) bad("Q" + (i+1) + " ans out of range: " + q.ans);
      if (!q.why || q.why.length < 10) bad("Q" + (i+1) + " missing explanation");
      if (!q.q) bad("Q" + (i+1) + " missing question text");
    });
    // 答案分布，避免全挤在同一个位置
    const dist = {};
    QUIZ.forEach(q => { dist[q.ans] = (dist[q.ans] || 0) + 1; });
    console.log("OK  answer distribution: " + JSON.stringify(dist));
    const covered = new Set(QUIZ.map(q => q.ans));
    if (covered.size < 3) {
      bad("正确答案位置只覆盖了 " + covered.size + " 个位置，太容易被蒙");
    }
  } catch (e) {
    bad("QUIZ eval error: " + e.message);
  }
}

// 3. PITFALLS 检查
const pitMatch = m[1].match(/var PITFALLS = (\[[\s\S]*?\n  \]);/);
if (!pitMatch) {
  bad("cannot locate PITFALLS array");
} else {
  try {
    const P = new Function("return " + pitMatch[1])();
    console.log("OK  PITFALLS parsed, " + P.length + " entries");
    P.forEach((p, i) => {
      ["title", "why", "bad", "good"].forEach(k => {
        if (!p[k]) bad("P" + (i+1) + " missing " + k);
      });
    });
  } catch (e) {
    bad("PITFALLS eval error: " + e.message);
  }
}

// 4. DOM 引用检查：getElementById 用到的 id 必须在 HTML 里存在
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

// 5. data-panel 与 panel-* id 对应
const panelRe = /data-panel="([^"]+)"/g;
const panels = [];
while ((mm = panelRe.exec(html)) !== null) panels.push(mm[1]);
panels.forEach(p => {
  if (!ids.has("panel-" + p)) bad('tab data-panel="' + p + '" 找不到 #panel-' + p);
});
console.log("OK  tabs: " + panels.length + " panels mapped");

// 6. 代码片段花括号配平（先剥掉字符/字符串字面量与注释，避免 '{' 误报）
function stripLiterals(src) {
  return src
    .replace(/\/\/[^\n]*/g, "")          // 行注释
    .replace(/\/\*[\s\S]*?\*\//g, "")    // 块注释
    .replace(/'(?:\\.|[^'\\])'/g, "''")  // 字符字面量
    .replace(/"(?:\\.|[^"\\])*"/g, '""'); // 字符串字面量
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
