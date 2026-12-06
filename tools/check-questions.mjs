/*
 * 校验 data/questions.json：字段完整性、id 唯一、topic 存在、答案分布、章节覆盖
 * 用法：node tools/check-questions.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const file = path.join(root, "data", "questions.json");

let raw;
try {
  raw = fs.readFileSync(file, "utf8");
} catch (e) {
  console.log("FAIL 读不到 data/questions.json: " + e.message);
  process.exit(1);
}

let data;
try {
  data = JSON.parse(raw);
} catch (e) {
  console.log("FAIL JSON 解析失败: " + e.message);
  process.exit(1);
}

let fail = 0;
const bad = (m) => { console.log("FAIL " + m); fail++; };

/* ---------- 1. 顶层结构 ---------- */
if (!Array.isArray(data.topics) || data.topics.length === 0) bad("topics 缺失或为空");
if (!Array.isArray(data.questions) || data.questions.length === 0) bad("questions 缺失或为空");
if (!data.meta || !Array.isArray(data.meta.chapters)) bad("meta.chapters 缺失");
if (fail) { console.log("FAILURES: " + fail); process.exit(1); }

console.log("OK   topics = " + data.topics.length + "，questions = " + data.questions.length +
  "，chapters = " + data.meta.chapters.length);

/* ---------- 2. topics ---------- */
const topicIds = new Set();
const chapterSet = new Set(data.meta.chapters);
data.topics.forEach((t, i) => {
  if (!t.id) bad("topics[" + i + "] 缺 id");
  if (!t.name) bad("topics[" + i + "] 缺 name");
  if (!t.chapter) bad("topics[" + i + "] 缺 chapter");
  else if (!chapterSet.has(t.chapter)) bad("topics[" + i + "] 的 chapter 不在 meta.chapters 里: " + t.chapter);
  if (topicIds.has(t.id)) bad("topic id 重复: " + t.id);
  topicIds.add(t.id);
});
console.log("OK   topic id 唯一，chapter 全部命中 meta.chapters");

/* ---------- 3. questions 字段 ---------- */
const REQUIRED = ["id", "topic", "difficulty", "q", "options", "answer", "explain"];
const qIds = new Set();
const usedTopics = new Set();

data.questions.forEach((q, i) => {
  const tag = q.id || ("questions[" + i + "]");
  REQUIRED.forEach((k) => {
    if (q[k] === undefined || q[k] === null || q[k] === "") bad(tag + " 缺字段 " + k);
  });
  if (qIds.has(q.id)) bad("question id 重复: " + q.id);
  qIds.add(q.id);

  if (q.topic && !topicIds.has(q.topic)) bad(tag + " 的 topic 不存在: " + q.topic);
  if (q.topic) usedTopics.add(q.topic);

  if (typeof q.difficulty !== "number" || q.difficulty < 1 || q.difficulty > 3) {
    bad(tag + " difficulty 必须是 1~3 的数字，实际: " + q.difficulty);
  }
  if (!Array.isArray(q.options) || q.options.length !== 4) {
    bad(tag + " options 必须是 4 个选项的数组");
  }
  if (typeof q.answer !== "number" || q.answer < 0 || q.answer > 3) {
    bad(tag + " answer 必须是 0~3，实际: " + q.answer);
  }
  if (q.explain && q.explain.length < 30) bad(tag + " explain 太短（<30 字），讲不清为什么");

  if (Array.isArray(q.options)) {
    const s = new Set(q.options.map((x) => String(x).trim()));
    if (s.size !== q.options.length) bad(tag + " options 有重复项");
  }
});
console.log("OK   每道题字段齐全，id 唯一，topic 全部有效");

/* ---------- 4. 答案位置分布 ---------- */
const dist = {};
data.questions.forEach((q) => { dist[q.answer] = (dist[q.answer] || 0) + 1; });
console.log("OK   answer 位置分布: " + JSON.stringify(dist));
if (Object.keys(dist).length < 4) {
  bad("正确答案只落在 " + Object.keys(dist).length + " 个位置上（应为 4 个），太容易被蒙");
}
// 单一位置占比上限：4 选项理想各 25%，超过 40% 就算偏斜
const n = data.questions.length;
Object.keys(dist).forEach((k) => {
  const pct = dist[k] / n;
  if (pct > 0.40) bad("位置 " + k + " 占比 " + (pct * 100).toFixed(0) + "%，超过 40%，分布不均");
});

/* ---------- 5. 知识点覆盖 ---------- */
const uncovered = [...topicIds].filter((t) => !usedTopics.has(t));
if (uncovered.length) {
  bad(uncovered.length + " 个知识点没有对应题目: " + uncovered.slice(0, 5).join(", "));
} else {
  console.log("OK   全部 " + topicIds.size + " 个知识点都有对应题目");
}

/* ---------- 6. 章节覆盖 ---------- */
const topicChapter = {};
data.topics.forEach((t) => { topicChapter[t.id] = t.chapter; });
const chapterCount = {};
data.questions.forEach((q) => {
  const ch = topicChapter[q.topic];
  if (ch) chapterCount[ch] = (chapterCount[ch] || 0) + 1;
});
const emptyCh = data.meta.chapters.filter((c) => !chapterCount[c]);
if (emptyCh.length) {
  console.log("WARN 以下章节没有题目（按章节抽题时会是空的）: " + emptyCh.join(" / "));
} else {
  console.log("OK   全部 " + data.meta.chapters.length + " 个章节都有题目");
}

/* ---------- 7. 难度分布 ---------- */
const diff = {};
data.questions.forEach((q) => { diff[q.difficulty] = (diff[q.difficulty] || 0) + 1; });
console.log("OK   难度分布: " + JSON.stringify(diff));
[1, 2, 3].forEach((d) => {
  if (!diff[d]) bad("没有难度 " + d + " 的题目，抽题会失衡");
});

/* ---------- 7.5 每题都必须有「其它选项为什么不对」 ---------- */
{
  let checked = 0;
  data.questions.forEach((q) => {
    const wn = q.whyNot;
    if (!Array.isArray(wn) || wn.length !== 4) { bad(q.id + " 缺 whyNot（长度必须是 4）"); return; }
    if (wn[q.answer] !== "") bad(q.id + " 的 whyNot 在正确选项位置应为空串");
    const others = [0, 1, 2, 3].filter((i) => i !== q.answer);
    others.forEach((i) => {
      if (typeof wn[i] !== "string" || wn[i].length < 8) bad(q.id + " 选项 " + i + " 的 whyNot 太短");
      const stripped = wn[i].replace(/<\/?(b|code|br|i|em|strong)>/g, "");
      if (/[<>]/.test(stripped)) bad(q.id + " 选项 " + i + " 的 whyNot 里有未转义的 < 或 >");
    });
    // 正好 3 条非空、且都不在正确位置
    const nonEmpty = wn.filter((x) => x).length;
    if (nonEmpty !== 3) bad(q.id + " 的 whyNot 非空条数应为 3，实际 " + nonEmpty);
    checked++;
  });
  if (checked === data.questions.length) {
    console.log("OK   每道题都有 4 项 whyNot（正确项为空 + 其它 3 项各一条理由）");
  }
}

/* ---------- 8. 题干里不该有未转义的裸 < > ---------- */
data.questions.forEach((q) => {
  ["q", "explain"].forEach((k) => {
    const s = q[k] || "";
    // 允许白名单标签，其余 < > 必须实体化，否则 innerHTML 会解析坏
    const stripped = s.replace(/<\/?(b|code|br|i|em|strong)>/g, "");
    if (/[<>]/.test(stripped)) {
      bad(q.id + "." + k + " 里有未转义的 < 或 >（会破坏 HTML）: " + stripped.match(/[<>]/g).join(""));
    }
  });
});
console.log("OK   题干与解析里的 < > 都已转义或包在允许的标签里");

console.log(fail === 0 ? "\nALL PASS" : "\nFAILURES: " + fail);
process.exit(fail === 0 ? 0 : 1);
