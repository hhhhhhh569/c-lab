// 用 DOM 桩真跑页面的核心逻辑，验证练习闭环：
//   抽题四种模式 / 答对答错对错题本与掌握度的影响 / 进度统计 / 搜索命中 / Godbolt 链接
// 用法：node tools/test-p0.js
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const js = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const bank = JSON.parse(fs.readFileSync(path.join(root, "data", "questions.json"), "utf8"));

let fail = 0;
function eq(label, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g !== w) { console.log("FAIL " + label + "\n  got  " + g + "\n  want " + w); fail++; }
  else console.log("OK   " + label);
}
function ok(label, cond) {
  if (!cond) { console.log("FAIL " + label); fail++; }
  else console.log("OK   " + label);
}

/* ---------- 从页面里抽出需要的函数体 ---------- */
function grab(name) {
  const start = js.indexOf("function " + name + "(");
  if (start < 0) throw new Error("找不到函数 " + name);
  let i = js.indexOf("{", start);
  let depth = 0, inStr = null, inLine = false, inBlock = false;
  for (; i < js.length; i++) {
    const c = js[i], n = js[i + 1];
    if (inLine) { if (c === "\n") inLine = false; continue; }
    if (inBlock) { if (c === "*" && n === "/") { inBlock = false; i++; } continue; }
    if (inStr) { if (c === "\\") { i++; continue; } if (c === inStr) inStr = null; continue; }
    if (c === "/" && n === "/") { inLine = true; i++; continue; }
    if (c === "/" && n === "*") { inBlock = true; i++; continue; }
    if (c === '"' || c === "'") { inStr = c; continue; }
    if (c === "{") depth++;
    else if (c === "}") { depth--; if (depth === 0) return js.slice(start, i + 1); }
  }
  throw new Error("函数 " + name + " 未闭合");
}

/* ---------- 最小 DOM 桩 ---------- */
function makeEl(tag) {
  const el = {
    tagName: tag, children: [], style: {}, _attrs: {}, _cls: [], _text: "", _html: "",
    value: "", id: "", className: "",
    get textContent() { return this._text; },
    set textContent(v) { this._text = String(v); },
    get innerHTML() { return this._html; },
    set innerHTML(v) { this._html = String(v); this.children = []; },
    appendChild(c) { this.children.push(c); return c; },
    setAttribute(k, v) { this._attrs[k] = v; },
    addEventListener(ev, fn) { (this._ev = this._ev || {})[ev] = fn; },
    click() { if (this._ev && this._ev.click) this._ev.click(); },
    querySelector() { return null; },
    focus() {}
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
function getEl(id) {
  if (!registry[id]) { registry[id] = makeEl("div"); registry[id].id = id; }
  return registry[id];
}
const storage = {};
const localStorageStub = {
  getItem(k) { return Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null; },
  setItem(k, v) { storage[k] = String(v); },
  removeItem(k) { delete storage[k]; }
};

const doc = {
  getElementById: getEl,
  createElement: makeEl,
  querySelector() { return null; },
  body: makeEl("body")
};

/* ---------- 只跑「进度 + 抽题」这一块逻辑 ---------- */
// 从页面里抽出这些函数 + 需要的变量声明
const pieces = [
  grab("lsLoad"),
  grab("lsSave"),
  grab("markWrong"),
  grab("clearWrong"),
  grab("topicOf"),
  grab("tryMarkMastered"),
  grab("renderMastery"),
  grab("shuffle"),
  grab("topicName"),
  grab("pickQuestions"),
  grab("renderMeta")
].join("\n\n");

const harness = `
var BANK = __BANK__;
var PROGRESS = lsLoad();
var LS_KEY = "clab.v1";
var mDoneEl = document.getElementById("mDone");
var mTotalEl = document.getElementById("mTotal");
var mBarEl = document.getElementById("mBar");
var qWrongNEl = document.getElementById("qWrongN");
var modeSelect = document.getElementById("modeSelect");
var chapterSelect = document.getElementById("chapterSelect");
var modeHint = document.getElementById("modeHint");
function esc(s) { return String(s); }
${pieces}
return {
  getProgress: function(){ return PROGRESS; },
  setProgress: function(p){ PROGRESS = p; },
  markWrong: markWrong,
  clearWrong: clearWrong,
  tryMarkMastered: tryMarkMastered,
  renderMastery: renderMastery,
  pickQuestions: pickQuestions,
  renderMeta: renderMeta,
  topicOf: topicOf
};
`;

const api = new Function(
  "document", "localStorage", "__BANK__",
  harness.replace("__BANK__", "arguments[2]")
)(doc, localStorageStub, bank);

/* ---------- 1. 初始进度 ---------- */
api.renderMastery();
eq("初始已掌握 0 个", getEl("mDone").textContent, "0");
eq("知识点总数 = 题库 topics 数", getEl("mTotal").textContent, String(bank.topics.length));
eq("初始进度条宽度", getEl("mBar").style.width, "0%");

/* ---------- 2. 抽题：随机 10 题 ---------- */
getEl("modeSelect").value = "random10";
let set10 = api.pickQuestions();
eq("随机模式给 10 题", set10.length, 10);
ok("随机模式题不重复", new Set(set10.map(q => q.id)).size === 10);
ok("随机模式每道题都在题库里", set10.every(q => bank.questions.some(b => b.id === q.id)));

/* ---------- 3. 抽题：全部 ---------- */
getEl("modeSelect").value = "all";
eq("全部模式给全部题", api.pickQuestions().length, bank.questions.length);

/* ---------- 4. 抽题：按章节 ---------- */
getEl("modeSelect").value = "chapter";
// 取一个有题的章节
const topicChapter = {};
bank.topics.forEach(t => { topicChapter[t.id] = t.chapter; });
const chapterWithQ = bank.meta.chapters.find(ch =>
  bank.questions.some(q => topicChapter[q.topic] === ch)
);
getEl("chapterSelect").value = chapterWithQ;
const chSet = api.pickQuestions();
ok("按章节抽题只含该章节的题（" + chapterWithQ + "，共 " + chSet.length + " 道）",
  chSet.length > 0 && chSet.every(q => topicChapter[q.topic] === chapterWithQ));

/* ---------- 5. 抽题：只抽错题（空） ---------- */
getEl("modeSelect").value = "wrong";
api.setProgress({ wrong: [], mastered: [] });
eq("错题本为空时抽到 0 题", api.pickQuestions().length, 0);

/* ---------- 6. 答错 → 进错题本 ---------- */
const q1 = bank.questions[0];
api.markWrong(q1.id);
eq("答错后错题本有 1 条", api.getProgress().wrong, [q1.id]);
eq("错题本计数显示正确", (api.renderMeta(), getEl("qWrongN").textContent), "1");
eq("错题模式能抽到 1 题", (getEl("modeSelect").value = "wrong", api.pickQuestions().length), 1);

/* ---------- 7. 同一题重复答错不重复入本 ---------- */
api.markWrong(q1.id);
eq("重复答错不重复记录", api.getProgress().wrong.length, 1);

/* ---------- 8. 答对 → 移出错题本 ---------- */
api.clearWrong(q1.id);
eq("答对后错题本清空", api.getProgress().wrong, []);

/* ---------- 9. 知识点掌握判定 ---------- */
// 找一个只有 1 道题的知识点
const oneQTopic = (() => {
  const cnt = {};
  bank.questions.forEach(q => { cnt[q.topic] = (cnt[q.topic] || 0) + 1; });
  return Object.keys(cnt).find(t => cnt[t] === 1);
})();
const theQ = bank.questions.find(q => q.topic === oneQTopic);
api.setProgress({ wrong: [], mastered: [] });
api.tryMarkMastered(oneQTopic);
eq("该知识点唯一一题答对后标记为已掌握", api.getProgress().mastered, [oneQTopic]);
api.renderMastery();
eq("已掌握计数变成 1", getEl("mDone").textContent, "1");
ok("进度条宽度不再是 0", getEl("mBar").style.width !== "0%");

/* ---------- 10. 该知识点又有错题时不算掌握 ---------- */
api.setProgress({ wrong: [theQ.id], mastered: [] });
const marked = api.tryMarkMastered(oneQTopic);
eq("有错题时不标记掌握", marked, false);
eq("mastered 仍为空", api.getProgress().mastered, []);

/* ---------- 11. localStorage 真的写了 ---------- */
api.setProgress({ wrong: ["q01"], mastered: ["t01"] });
api.markWrong("q02");
const saved = JSON.parse(storage["clab.v1"]);
ok("localStorage 写入了 wrong", Array.isArray(saved.wrong) && saved.wrong.indexOf("q02") >= 0);
ok("localStorage 写入了 mastered", Array.isArray(saved.mastered));

/* ---------- 12. 损坏的 localStorage 不会让页面崩 ---------- */
storage["clab.v1"] = "{坏掉的 json";
const recovered = api.getProgress;  // 已加载，改用直接测 lsLoad
const lsLoadFn = new Function("localStorage", grab("lsLoad") + "\nreturn lsLoad();")(localStorageStub);
eq("坏 JSON 时回退成空进度", lsLoadFn, { wrong: [], mastered: [] });

/* ---------- 13. Godbolt 链接 ---------- */
const godboltSrc = grab("godboltUrl");
const godboltFn = new Function("TextEncoder", "btoa", "encodeURIComponent",
  godboltSrc + "\nreturn godboltUrl;")(TextEncoder, btoa, encodeURIComponent);
const sampleCode = '#include <stdio.h>\nint main(void){ printf("hi\\n"); return 0; }';
const url = godboltFn(sampleCode);
ok("链接指向 godbolt", url.startsWith("https://godbolt.org/clientstate/"));
ok("链接里的 payload 能解回源码", (() => {
  const b64 = decodeURIComponent(url.replace("https://godbolt.org/clientstate/", ""));
  const pad = b64 + "=".repeat((4 - b64.length % 4) % 4);
  const json = Buffer.from(pad, "base64").toString("utf8");
  const st = JSON.parse(json);
  return st.sessions[0].source === sampleCode &&
         st.sessions[0].language === "c" &&
         st.sessions[0].compilers[0].options.userArguments.indexOf("-Wall") >= 0;
})());
ok("含中文注释的代码也能编码（不抛异常）", (() => {
  try { godboltFn("int main(void){ /* 中文注释 */ return 0; }"); return true; }
  catch (e) { return false; }
})());

/* ---------- 14. 搜索索引覆盖 ---------- */
// 单独测 commentsOf 与匹配逻辑：模拟「搜注释里的词」
const commentsSrc = grab("commentsOf");
const commentsFn = new Function(commentsSrc + "\nreturn commentsOf;" )();
const codeWithComment = "int x = 1;  // 这里讲指针传参\n/* 二级指针才能改到外面 */";
const cm = commentsFn(codeWithComment);
ok("commentsOf 能抽出 // 注释", cm.indexOf("指针传参") >= 0);
ok("commentsOf 能抽出 /* */ 注释", cm.indexOf("二级指针") >= 0);

/* ---------- 15. 题库本身的一致性 ---------- */
eq("题库 48 题", bank.questions.length, 48);
eq("知识点 48 个", bank.topics.length, 48);
const ansDist = {};
bank.questions.forEach(q => { ansDist[q.answer] = (ansDist[q.answer] || 0) + 1; });
eq("答案四个位置各 12 道", ansDist, { "0": 12, "1": 12, "2": 12, "3": 12 });

/* ---------- 16. 页面内联的题库 = data/questions.json ---------- */
// 构建期内联后，这两者必须完全一致，否则「改了 JSON 忘了构建」会静默上线旧题
const inlined = (() => {
  const mm = js.match(/var BANK = (\{[\s\S]*?\});\s*\n/);
  return mm ? JSON.parse(mm[1]) : null;
})();
ok("index.html 内有内联题库", inlined !== null);
if (inlined) {
  eq("内联题库与 data/questions.json 完全一致", inlined, bank);
}

console.log(fail === 0 ? "\nALL PASS" : "\nFAILURES: " + fail);
process.exit(fail === 0 ? 0 : 1);
