// 校验 index.html：JS 语法、DOM 引用、题库加载、教材章节、数据结构章节、排序表、搜索与代码操作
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

/* ---------- 2. 题库已内联（构建产物） ---------- */
// 页面必须自带题库：双击 index.html（file://）时 fetch 会被浏览器拒绝，
// 所以这里要求「有内联 BANK」且「没有任何 fetch 题库的代码」。
if (/var\s+QUIZ\s*=/.test(m[1])) {
  bad("index.html 里还有旧的 QUIZ 数组，这是第一版遗留，应该删掉");
}
if (/fetch\s*\(\s*["'][^"']*questions\.json/.test(m[1])) {
  bad("index.html 里还在 fetch questions.json —— 双击会失败，应该由 tools/build.js 内联");
}
if (/__BANK_JSON__/.test(html)) {
  bad("index.html 里还有未替换的占位符 __BANK_JSON__，跑 node tools/build.js");
}
const bankMatch = m[1].match(/var BANK = (\{[\s\S]*?\});\s*\n/);
if (!bankMatch) {
  bad("index.html 里找不到内联的 var BANK = {...};（应由 tools/build.js 生成）");
} else {
  try {
    const bank = JSON.parse(bankMatch[1]);
    if (!Array.isArray(bank.questions) || !Array.isArray(bank.topics)) {
      bad("内联 BANK 缺 questions / topics 数组");
    } else {
      console.log("OK   题库已内联（" + bank.questions.length + " 题 / " +
        bank.topics.length + " 知识点 / " + bank.meta.chapters.length + " 章节）");
    }
  } catch (e) {
    bad("内联 BANK 不是合法 JSON：" + e.message);
  }
}
["loadBank", "startQuiz", "renderQuiz", "pickQuestions", "markWrong",
 "clearWrong", "renderMastery", "tryMarkMastered"].forEach(fn => {
  if (m[1].indexOf("function " + fn) === -1) bad("缺少函数 " + fn);
});
console.log("OK  题库加载与进度函数齐全");

/* ---------- 2b. 自包含：双击可用 ---------- */
// file:// 下任何「取外部资源」的动作都会失败，所以产物里不允许有：
// 外部 script/link、import、require、XHR、fetch 题库
if (/<script[^>]+\bsrc\s*=/i.test(html)) bad("index.html 引用了外部脚本，双击会加载失败");
if (/<link[^>]+\bhref\s*=/i.test(html)) bad("index.html 引用了外部样式，双击会加载失败");
if (/\bXMLHttpRequest\b/.test(m[1])) bad("index.html 里有 XMLHttpRequest");
if (/\bimport\s+[\w{*]/.test(m[1]) || /\brequire\s*\(/.test(m[1])) {
  bad("index.html 里有模块导入，双击时可能受同源限制");
}
console.log("OK  自包含（无外部脚本/样式/模块导入/XHR）");

/* ---------- 3. 四种抽题模式 ---------- */
["random10", "chapter", "wrong", "all"].forEach(v => {
  if (html.indexOf('value="' + v + '"') === -1) bad("抽题模式缺选项 " + v);
});
console.log("OK  四种抽题模式选项齐全");

/* ---------- 4. localStorage 键与字段 ---------- */
if (!/localStorage\.setItem/.test(m[1])) bad("没有写 localStorage");
if (!/localStorage\.getItem/.test(m[1])) bad("没有读 localStorage");
if (!/LS_KEY\s*=\s*"clab\.v1"/.test(m[1])) bad("localStorage 键名未按约定");
if (!/wrong:\s*state\.wrong/.test(m[1])) bad("没保存 wrong 字段");
if (!/mastered:\s*state\.mastered/.test(m[1])) bad("没保存 mastered 字段");
console.log("OK  localStorage 记录 wrong / mastered");

/* ---------- 5. 搜索 ---------- */
["searchInput", "searchHits", "searchClear", "buildSearchIndex", "runSearch", "highlight"].forEach(k => {
  if (m[1].indexOf(k) === -1 && html.indexOf('id="' + k + '"') === -1) bad("搜索模块缺 " + k);
});
if (!/commentsOf/.test(m[1])) bad("搜索没有覆盖代码注释");
console.log("OK  全站搜索索引包含知识点/题目/易错点/代码注释/章节");

/* ---------- 6. 复制与 Compiler Explorer ---------- */
if (!/godbolt\.org\/clientstate\//.test(m[1])) bad("没有 Compiler Explorer 链接拼接");
if (!/navigator\.clipboard/.test(m[1])) bad("复制按钮没用 clipboard API");
if (!/fallbackCopy/.test(m[1])) bad("复制缺少兜底方案（非 https 环境）");
if (html.indexOf('id="codeOps"') === -1) bad("缺少代码操作条容器 #codeOps");
console.log("OK  代码块有复制按钮 + Godbolt 链接（含兜底复制）");

/* ---------- 7. PITFALLS ---------- */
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

/* ---------- 8. 章节数据 ---------- */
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

/* ---------- 9. 排序对比表 ---------- */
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
    const stableNames = R.filter(r => r[5] === "稳定").map(r => r[0]);
    console.log("OK  stable algorithms: " + stableNames.join(", "));
    if (stableNames.length !== 4) bad("稳定排序应正好 4 个，实际 " + stableNames.length);
    const nlogn = R.filter(r => typeof r[2] === "string" && r[2].indexOf("n log n") !== -1);
    const nlognStable = nlogn.filter(r => r[5] === "稳定");
    if (nlognStable.length !== 1 || nlognStable[0][0].indexOf("归并") === -1) {
      bad("平均 O(n log n) 中稳定的应只有归并，实际: " + nlognStable.map(r => r[0]).join(","));
    }
  } catch (e) {
    bad("SORT_ROWS eval error: " + e.message);
  }
}

/* ---------- 10. DOM id ---------- */
// 只扫 HTML 部分（<body> 里），避免把 JS 拼接的字符串当成 id
const bodyStart = html.indexOf("<body>");
const bodyEnd = html.indexOf("<script>");
const htmlOnly = html.slice(bodyStart, bodyEnd);

const ids = new Set();
let mm;
const idRe = /\sid="([^"]+)"/g;
while ((mm = idRe.exec(htmlOnly)) !== null) ids.add(mm[1]);

const usedIds = new Set();
const useRe = /getElementById\("([^"]+)"\)/g;
while ((mm = useRe.exec(m[1])) !== null) usedIds.add(mm[1]);

usedIds.forEach(id => {
  if (!ids.has(id)) bad('getElementById("' + id + '") 在 HTML 中不存在');
});
console.log("OK  DOM ids: used " + usedIds.size + ", all resolved");

/* ---------- 11. 页签映射 ---------- */
const panelRe = /data-panel="([a-z]+)"/g;
const panels = [];
while ((mm = panelRe.exec(htmlOnly)) !== null) panels.push(mm[1]);
panels.forEach(p => {
  if (!ids.has("panel-" + p)) bad('tab data-panel="' + p + '" 找不到 #panel-' + p);
});
if (new Set(panels).size !== panels.length) bad("页签 data-panel 有重复");
console.log("OK  tabs: " + panels.length + " panels mapped");

/* ---------- 12. 标签闭合粗检 ---------- */
["section", "div", "table", "script", "style"].forEach(tag => {
  const open = (html.match(new RegExp("<" + tag + "[\\s>]", "g")) || []).length;
  const close = (html.match(new RegExp("</" + tag + ">", "g")) || []).length;
  if (open !== close) bad("<" + tag + "> 开闭不配对: " + open + " 开 / " + close + " 闭");
});

/* ---------- 13. KMP 模块结构 ---------- */
["longestBorder", "buildKmp", "loadKmp", "renderKmp"].forEach(fn => {
  if (m[1].indexOf("function " + fn) === -1) bad("index.html 缺少 KMP 函数 " + fn);
});
["kmpInput", "kmpLoad", "kmpPrev", "kmpNext", "kmpAll", "kmpChars", "kmpTable", "kmpExplain", "kmpPresets"].forEach(id => {
  if (!ids.has(id)) bad("KMP 缺少元素 #" + id);
});
if (!/next\[1\]\s*=\s*0/.test(m[1])) bad("KMP 未按王道约定设 next[1]=0");
if (!/下标从 1 开始/.test(html)) bad("KMP 面板未声明 1-based 约定");

/* ---------- 14. CODE_FILES 括号配平 ---------- */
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
