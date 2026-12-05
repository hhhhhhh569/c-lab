// 从 index.html 里抽出 KMP 的 longestBorder / buildKmp 两个函数，用已知正确答案对拍。
// 这样测的是页面上真正在跑的那份代码，不是另抄一份。
// 用法：node tools/test-kmp.js
const fs = require("fs");
const path = require("path");

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const m = html.match(/<script>([\s\S]*?)<\/script>/);
if (!m) { console.log("FAIL: no script"); process.exit(1); }
const src = m[1];

function grab(name) {
  const start = src.indexOf("function " + name + "(");
  if (start < 0) throw new Error("找不到函数 " + name);
  // 从函数起点做花括号配平
  let i = src.indexOf("{", start);
  let depth = 0;
  let inStr = null;
  let inLine = false;
  let inBlock = false;
  for (; i < src.length; i++) {
    const c = src[i];
    const n = src[i + 1];
    if (inLine) { if (c === "\n") inLine = false; continue; }
    if (inBlock) { if (c === "*" && n === "/") { inBlock = false; i++; } continue; }
    if (inStr) {
      if (c === "\\") { i++; continue; }
      if (c === inStr) inStr = null;
      continue;
    }
    if (c === "/" && n === "/") { inLine = true; i++; continue; }
    if (c === "/" && n === "*") { inBlock = true; i++; continue; }
    if (c === '"' || c === "'") { inStr = c; continue; }
    if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error("函数 " + name + " 花括号未闭合");
}

const code = grab("longestBorder") + "\n" + grab("buildKmp");
// buildKmp 里用到了页面上的 esc()
const escSrc = grab("esc");
const factory = new Function(escSrc + "\n" + code + "\nreturn { longestBorder: longestBorder, buildKmp: buildKmp };");
const { buildKmp } = factory();

let fail = 0;
function eq(label, got, want) {
  const g = JSON.stringify(got);
  const w = JSON.stringify(want);
  if (g !== w) { console.log("FAIL " + label + "\n  got  " + g + "\n  want " + w); fail++; }
  else console.log("OK   " + label);
}

function slice1(a, n) { return a.slice(1, n + 1); }

/* ---------- 用例：next 已与王道教材/手工推导核对 ---------- */
const cases = [
  // 教材例：ababa 的 PM 为 0 0 1 2 3，next = 0 1 1 2 3
  { s: "ababa",   next: [0, 1, 1, 2, 3], nextval: [0, 1, 0, 1, 0] },
  // 经典例子
  { s: "abaabcaba", next: [0, 1, 1, 2, 2, 3, 1, 2, 3], nextval: [0, 1, 0, 2, 1, 3, 0, 1, 0] },
  { s: "ababaa",  next: [0, 1, 1, 2, 3, 4], nextval: [0, 1, 0, 1, 0, 4] },
  // 单字符 / 全同 / 无重复
  { s: "a",       next: [0], nextval: [0] },
  { s: "aa",      next: [0, 1], nextval: [0, 0] },
  { s: "aaaaa",   next: [0, 1, 2, 3, 4], nextval: [0, 0, 0, 0, 0] },
  { s: "abcde",   next: [0, 1, 1, 1, 1], nextval: [0, 1, 1, 1, 1] },
  { s: "aabaabaaa", next: [0, 1, 2, 1, 2, 3, 4, 5, 6], nextval: [0, 0, 2, 0, 0, 2, 0, 0, 6] }
];

cases.forEach(function (c) {
  const d = buildKmp(c.s);
  eq('"' + c.s + '" next', slice1(d.next, d.n), c.next);
  eq('"' + c.s + '" nextval', slice1(d.nextval, d.n), c.nextval);
});

/* ---------- next 必须落在合法值域 ---------- */
console.log("\n-- 值域与单调性 --");
const alphabet = "abc";
let checked = 0;
function gen(prefix, maxLen, out) {
  if (prefix.length > 0) out.push(prefix);
  if (prefix.length === maxLen) return;
  for (const ch of alphabet) gen(prefix + ch, maxLen, out);
}
const all = [];
gen("", 6, all);
let rangeBad = 0;
all.forEach(function (s) {
  const d = buildKmp(s);
  for (let j = 1; j <= d.n; j++) {
    if (d.next[j] < 0 || d.next[j] > j) {
      console.log("FAIL 值域 " + s + " next[" + j + "]=" + d.next[j]);
      rangeBad++; fail++;
    }
    if (d.nextval[j] < 0 || d.nextval[j] > d.next[j]) {
      console.log("FAIL 值域 " + s + " nextval[" + j + "]=" + d.nextval[j] + " > next=" + d.next[j]);
      rangeBad++; fail++;
    }
  }
  checked++;
});
console.log("OK   检查了 " + checked + " 个模式串（长度 1..6，字母表 abc），next 满足 0<=next[j]<=j，nextval<=next");
if (rangeBad) console.log("FAIL 值域问题 " + rangeBad + " 处");

/* ---------- nextval 的独立实现交叉验证 ---------- */
console.log("\n-- nextval 交叉验证（另一套写法） --");
function nextvalByRule(p, next, n) {
  // 递推定义：nextval[1]=0；j>=2 时 p[j]!=p[next[j]] -> next[j]，否则 nextval[next[j]]
  const nv = [0];
  for (let j = 1; j <= n; j++) {
    if (j === 1) { nv[1] = 0; continue; }
    if (p[j] !== p[next[j]]) nv[j] = next[j];
    else nv[j] = nv[next[j]];
  }
  return nv;
}
let xBad = 0;
all.forEach(function (s) {
  const d = buildKmp(s);
  const ref = nextvalByRule(d.p, d.next, d.n);
  for (let j = 1; j <= d.n; j++) {
    if (d.nextval[j] !== ref[j]) {
      console.log("FAIL 交叉 " + s + " j=" + j + " page=" + d.nextval[j] + " ref=" + ref[j]);
      xBad++; fail++;
    }
  }
});
console.log(xBad === 0 ? "OK   " + all.length + " 个串的 nextval 与独立实现一致" : "FAIL " + xBad + " 处不一致");

/* ---------- steps 完整性 ---------- */
console.log("\n-- 步骤说明 --");
let stepBad = 0;
all.forEach(function (s) {
  const d = buildKmp(s);
  if (d.steps.length !== d.n) {
    console.log("FAIL " + s + " steps=" + d.steps.length + " 应等于 n=" + d.n);
    stepBad++; fail++;
  }
  d.steps.forEach(function (st, i) {
    if (st.j !== i + 1) { console.log("FAIL " + s + " 第 " + (i + 1) + " 步 j 错位"); stepBad++; fail++; }
    if (!st.text || st.text.length < 10) { console.log("FAIL " + s + " 第 " + st.j + " 步缺说明"); stepBad++; fail++; }
  });
});
console.log(stepBad === 0 ? "OK   每个串的步骤数等于字符数，且每步 j 连续、说明非空" : "FAIL 步骤问题 " + stepBad + " 处");

/* ---------- 边界 ---------- */
console.log("\n-- 边界 --");
if (buildKmp("") !== null) { console.log("FAIL 空串应返回 null"); fail++; }
else console.log("OK   空串返回 null");
if (buildKmp("   ") !== null) { console.log("FAIL 纯空白应返回 null"); fail++; }
else console.log("OK   纯空白返回 null");
const withSpace = buildKmp(" a b a ");
if (withSpace.s !== "aba") { console.log("FAIL 未去除空白: " + withSpace.s); fail++; }
else console.log("OK   自动去除空白");

/* ---------- 渲染冒烟测试：用最小 DOM 桩跑真渲染函数 ---------- */
console.log("\n-- 渲染冒烟测试 --");
function makeEl(tag) {
  const el = {
    tagName: tag,
    children: [],
    _text: "",
    _html: "",
    style: {},
    _attrs: {},
    _cls: [],
    get textContent() { return this._text; },
    set textContent(v) { this._text = String(v); },
    get innerHTML() { return this._html; },
    set innerHTML(v) { this._html = String(v); this.children = []; },
    classList: null,
    appendChild(c) { this.children.push(c); return c; },
    setAttribute(k, v) { this._attrs[k] = v; }
  };
  el.classList = {
    add(c) { if (el._cls.indexOf(c) < 0) el._cls.push(c); },
    remove(c) { el._cls = el._cls.filter(x => x !== c); },
    toggle(c) { el._cls.indexOf(c) < 0 ? el.classList.add(c) : el.classList.remove(c); },
    contains(c) { return el._cls.indexOf(c) >= 0; }
  };
  return el;
}

const registry = {};
["kmpInput", "kmpChar2", "kmpChars", "kmpTable", "kmpExplain", "kmpPresets",
 "kmpLoad", "kmpPrev", "kmpNext", "kmpAll"].forEach(id => {
  registry[id] = makeEl("div");
  registry[id].id = id;
  registry[id].value = "";
  registry[id].addEventListener = function () {};
});
const doc = {
  getElementById(id) { return registry[id] || null; },
  createElement(t) { return makeEl(t); }
};

// 取出 renderKmp 与 buildKmp 所需的全部代码段，注入 doc / kmpState
const renderSrc = grab("renderKmp");
const loadSrc = grab("loadKmp");
let smokeFails = 0;
try {
  const run = new Function(
    "document", "esc", "buildKmp", "kmpState", "kmpInput", "kmpChars", "kmpTable", "kmpExplain",
    renderSrc + "\n" + loadSrc + "\n" +
    "var ok = [];\n" +
    "loadKmp('abaabcaba');\n" +
    "var d0 = kmpState.data;\n" +
    "ok.push(['初始 0 步，表格已建', kmpTable.children.length === 2]);\n" +
    "ok.push(['字符条 n 个', kmpChars.children.length === d0.n]);\n" +
    "ok.push(['表头列数 = n+1', kmpTable.children[0].children[0].children.length === d0.n + 1]);\n" +
    "ok.push(['body 行数 = 3', kmpTable.children[1].children.length === 3]);\n" +
    "ok.push(['未展开时显示 ?', kmpTable.children[1].children[1].children[1].textContent === '?']);\n" +
    "kmpState.at = d0.steps.length;\n" +
    "renderKmp();\n" +
    "ok.push(['全展开后 next[1]=0', kmpTable.children[1].children[1].children[1].textContent === '0']);\n" +
    "ok.push(['全展开后 next[9]=3', kmpTable.children[1].children[1].children[9].textContent === '3']);\n" +
    "loadKmp('x');\n" +
    "ok.push(['单字符可用', kmpState.data.n === 1 && kmpTable.children[1].children[1].children.length === 2]);\n" +
    "loadKmp('');\n" +
    "ok.push(['空串不清空旧表', kmpState.data.n === 1]);\n" +
    "return ok;"
  )(
    doc, s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"),
    buildKmp,
    { data: null, at: 0 },
    registry.kmpInput, registry.kmpChars, registry.kmpTable, registry.kmpExplain
  );
  run.forEach(([label, pass]) => {
    console.log((pass ? "OK   " : "FAIL ") + label);
    if (!pass) { smokeFails++; fail++; }
  });
} catch (e) {
  console.log("FAIL 渲染抛异常: " + e.message);
  smokeFails++; fail++;
}
if (smokeFails === 0) console.log("OK   renderKmp / loadKmp 在 DOM 桩下无异常，结构与预期一致");

console.log(fail === 0 ? "\nALL PASS" : "\nFAILURES: " + fail);
process.exit(fail === 0 ? 0 : 1);
