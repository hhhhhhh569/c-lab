#!/usr/bin/env node
/*
 * 内容导入工具：把外部生成的知识点条目（C 陷阱 / 题库 / 教材知识点）先校验、
 * 再合并进站点数据文件，而不是手改 JSON / JS。
 *
 * 用法：
 *   node tools/add-content.mjs <kind> <file> [--dry-run] [--root <dir>]
 *
 *   kind = trap | question | topic
 *   file = .json（顶层数组，或 {traps:[...]} / {questions:[...]} / {topics:[...]}）
 *          或 .mjs/.js（export default [...] 或导出任意一个数组）
 *
 * 为什么要有它：手改数据文件最容易错的三件事——id 打错/重复、question 的 topic
 * 指向不存在的知识点、字段少一个。这些错在 CI 里才会红（check-questions /
 * test-core / test-ui），而数据文件同时是构建输入，改错还会连带产物指纹不一致。
 * 所以把「先校验、后写入、失败一条都不写」做成一个工具。
 *
 * 三条硬约定（对应 AGENTS.md「外部生成内容一律走 add-content」）：
 *   1) 校验失败 → 逐条列出原因、退出码非 0、**一个字节都不写**；
 *   2) 合并只追加，绝不改写已有条目（尾部 `];` / `]` 前的最后一个逗号除外）；
 *   3) 格式跟着现有文件走：traps.js 按现有 entry 的字段顺序与缩进生成；
 *      questions.json 保持 `JSON.stringify(data, null, 2)` 的写法——若现有文件
 *      不是这个标准序列化（说明被手排过），直接拒绝重写，免得整个文件重排。
 *
 * schema 不是发明的：字段与校验口径逐条对齐 tools/check-questions.mjs 与
 * app/ui/traps.js 的渲染要求（out 必须每行 2 格，否则 UI 会抛错）。
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const TOOL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const KINDS = Object.freeze(["trap", "question", "topic"]);

/** 三类内容各自落在哪个文件（相对仓库根）。 */
export const TARGETS = Object.freeze({
  trap: "app/data/traps.js",
  question: "data/questions.json",
  topic: "data/questions.json"
});

/* 允许出现在 innerHTML 段落里的白名单标签——与 check-questions.mjs 完全一致。
 * 其余 `<` `>` 必须实体化，否则 innerHTML 会把段落解析坏。 */
const ALLOWED_TAGS = /<\/?(b|code|br|i|em|strong)>/g;
const hasRawAngle = (s) => /[<>]/.test(String(s).replace(ALLOWED_TAGS, ""));

/* import 缓存穿透：同一毫秒内对同一路径 import 两次会命中缓存（拿到旧模块），
 * 而工具会"写完立刻 import 回读校验"——必须让每次 import 的 URL 都不一样。*/
let importSeq = 0;
const fileUrl = (abs) => pathToFileURL(abs).href + "?fresh=" + (++importSeq);
const isStr = (v) => typeof v === "string";
const nonEmpty = (v) => isStr(v) && v.trim().length > 0;
const isInt = (v) => typeof v === "number" && Number.isInteger(v);

/** 读文本并把 CRLF/CR 归一成 LF（.gitattributes 是 text=lf，这里只是兜底）。 */
export function readText(abs) {
  return fs.readFileSync(abs, "utf8").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

/* ------------------------------------------------------------------ *
 * 待导入条目的解析：JSON 或 JS 导出的数组
 * ------------------------------------------------------------------ */

/** 从模块里挑出那个数组：优先 default，其次常见命名导出，最后「第一个数组导出」。 */
function pickArray(mod, file) {
  const named = ["default", "entries", "ENTRIES", "items", "ITEMS", "traps", "questions", "topics"];
  for (const k of named) {
    if (Array.isArray(mod[k])) return mod[k];
    if (mod[k] && Array.isArray(mod[k].default)) return mod[k].default;
  }
  for (const k of Object.keys(mod)) {
    if (Array.isArray(mod[k])) return mod[k];
    if (mod[k] && Array.isArray(mod[k].default)) return mod[k].default;
  }
  throw new Error(file + " 里没有导出数组（支持 export default [...] / export const entries = [...]）");
}

/**
 * 读入待导入条目。返回数组；文件不存在 / 解析失败 / 不是数组 / 空数组都抛错。
 * @param {string} file 绝对路径
 */
export async function loadEntries(file) {
  if (!fs.existsSync(file)) throw new Error("读不到待导入文件：" + file);
  const ext = path.extname(file).toLowerCase();
  if (ext === ".json") {
    let j;
    try {
      j = JSON.parse(readText(file));
    } catch (e) {
      throw new Error(file + " 不是合法 JSON：" + e.message);
    }
    const arr = Array.isArray(j)
      ? j
      : ["traps", "questions", "topics", "entries", "items"].map((k) => j && j[k]).find(Array.isArray);
    if (!Array.isArray(arr)) throw new Error(file + " 顶层既不是数组，也没有 traps/questions/topics 数组字段");
    return checkNonEmpty(arr, file);
  }
  if (ext === ".mjs" || ext === ".js") {
    const mod = await import(fileUrl(file));
    return checkNonEmpty(pickArray(mod, file), file);
  }
  throw new Error("只支持 .json / .mjs / .js，实际：" + ext);
}

function checkNonEmpty(arr, file) {
  if (arr.length === 0) throw new Error(file + " 是空数组，没有可导入的条目");
  return arr;
}

/* ------------------------------------------------------------------ *
 * 校验：三类 schema
 * ------------------------------------------------------------------ */

/**
 * 知识点（topic）：id / name / chapter。
 * 与 check-questions.mjs 的 topics 段一致：chapter 必须命中 meta.chapters。
 */
export function validateTopic(raw, i, ctx) {
  const errs = [];
  const tag = "第 " + (i + 1) + " 条" + (nonEmpty(raw && raw.id) ? "（" + raw.id + "）" : "");
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { errs: [tag + "：不是一个对象"] };
  }
  const id = raw.id, name = raw.name, chapter = raw.chapter;
  if (!nonEmpty(id)) errs.push(tag + "：缺字段 id");
  else if (!/^t\d{2,}$/.test(id)) errs.push(tag + "：id 必须形如 tNN（与题库现有 t01..t" + ctx.maxTopicId + " 同一种写法），实际 " + JSON.stringify(id));
  if (!nonEmpty(name)) errs.push(tag + "：缺字段 name");
  if (!nonEmpty(chapter)) errs.push(tag + "：缺字段 chapter");
  else if (ctx.chapters.indexOf(chapter) === -1) {
    errs.push(tag + "：chapter " + JSON.stringify(chapter) + " 不在 meta.chapters 里（可选：" +
      ctx.chapters.slice(0, 6).join(" / ") + " …共 " + ctx.chapters.length + " 章）");
  }
  if (nonEmpty(id)) {
    if (ctx.topicIds.has(id)) errs.push(tag + "：id 重复，题库里已有知识点 " + id);
    if (ctx.batchIds.has(id)) errs.push(tag + "：id 重复，这次导入的文件里出现了两次 " + id);
  }
  return {
    errs,
    entry: { id, name, chapter },
    id,
    seq: /^t(\d{2,})$/.test(String(id)) ? parseInt(String(id).slice(1), 10) : null
  };
}

/**
 * 题库（question）。字段与口径对齐 tools/check-questions.mjs：
 * id/topic/difficulty/q/options/answer/explain，外加必填的 whyNot。
 */
export function validateQuestion(raw, i, ctx) {
  const errs = [];
  const tag = "第 " + (i + 1) + " 条" + (nonEmpty(raw && raw.id) ? "（" + raw.id + "）" : "");
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { errs: [tag + "：不是一个对象"] };
  }
  const REQUIRED = ["id", "topic", "difficulty", "q", "options", "answer", "explain"];
  REQUIRED.forEach((k) => {
    if (raw[k] === undefined || raw[k] === null || raw[k] === "") errs.push(tag + "：缺字段 " + k);
  });
  if (nonEmpty(raw.id)) {
    if (!/^q\d{2,}$/.test(raw.id)) errs.push(tag + "：id 必须形如 qNN（与题库现有 q01..q" + ctx.maxQuestionId + " 同一种写法），实际 " + JSON.stringify(raw.id));
    if (ctx.questionIds.has(raw.id)) errs.push(tag + "：id 重复，题库里已有题目 " + raw.id);
    if (ctx.batchIds.has(raw.id)) errs.push(tag + "：id 重复，这次导入的文件里出现了两次 " + raw.id);
  }
  if (nonEmpty(raw.topic) && ctx.topicIds.has(raw.topic) === false) {
    errs.push(tag + "：topic " + JSON.stringify(raw.topic) + " 不存在于 topics[].id（可先用 kind=topic 导入知识点，或改成已有 id）");
  }
  if (!isInt(raw.difficulty) || raw.difficulty < 1 || raw.difficulty > 3) {
    errs.push(tag + "：difficulty 必须是 1~3 的整数，实际 " + JSON.stringify(raw.difficulty));
  }
  if (!Array.isArray(raw.options)) {
    errs.push(tag + "：options 必须是 4 个选项的数组");
  } else {
    if (raw.options.length !== 4) errs.push(tag + "：options 必须正好 4 项，实际 " + raw.options.length + " 项");
    if (raw.options.some((o) => !nonEmpty(o))) errs.push(tag + "：options 里有空选项或非字符串");
    const seen = new Set(raw.options.map((o) => String(o).trim()));
    if (seen.size !== raw.options.length) errs.push(tag + "：options 有重复项");
  }
  if (!isInt(raw.answer) || raw.answer < 0 || raw.answer > 3) {
    errs.push(tag + "：answer 必须是 0~3 的整数，实际 " + JSON.stringify(raw.answer));
  }
  if (nonEmpty(raw.explain)) {
    if (raw.explain.length < 30) errs.push(tag + "：explain 太短（" + raw.explain.length + " 字，<30 讲不清为什么）");
    if (hasRawAngle(raw.explain)) errs.push(tag + "：explain 里有未转义的 < 或 >（会破坏 HTML；白名单标签只有 b/code/br/i/em/strong）");
  }
  if (nonEmpty(raw.q) && hasRawAngle(raw.q)) {
    errs.push(tag + "：q 里有未转义的 < 或 >（会破坏 HTML）");
  }
  if (!Array.isArray(raw.whyNot)) {
    errs.push(tag + "：缺字段 whyNot（长度必须是 4：正确项空串 + 其它 3 项各一条理由）");
  } else if (raw.whyNot.length !== 4) {
    errs.push(tag + "：whyNot 长度必须是 4，实际 " + raw.whyNot.length);
  } else if (isInt(raw.answer) && raw.answer >= 0 && raw.answer <= 3) {
    if (raw.whyNot[raw.answer] !== "") errs.push(tag + "：whyNot 在正确选项位置必须是空串");
    const others = [0, 1, 2, 3].filter((k) => k !== raw.answer);
    others.forEach((k) => {
      const s = raw.whyNot[k];
      if (!nonEmpty(s) || s.length < 8) errs.push(tag + "：whyNot[" + k + "] 太短（其它选项也要说清为什么不对，≥8 字）");
      else if (hasRawAngle(s)) errs.push(tag + "：whyNot[" + k + "] 里有未转义的 < 或 >");
    });
    if (raw.whyNot.filter(Boolean).length !== 3) errs.push(tag + "：whyNot 非空条数必须是 3");
  }
  const entry = {
    id: raw.id, topic: raw.topic, difficulty: raw.difficulty, q: raw.q,
    options: raw.options, answer: raw.answer, explain: raw.explain, whyNot: raw.whyNot
  };
  return {
    errs, entry, id: raw.id,
    seq: /^q(\d{2,})$/.test(String(raw.id)) ? parseInt(String(raw.id).slice(1), 10) : null
  };
}

/**
 * C 陷阱（trap）。字段顺序与 app/data/traps.js 的现有条目一致。
 *
 * topic 是「我的版本」笔记的关联键（见 app/core/notes.js 的 isKnownTopic）：
 * 必须是题库 topics[].id（如 t09），或 EXTRA_TOPIC_IDS 里**已经登记**的
 * 挂载点专用 id（trap-xxx）。新陷阱若在题库里没有对应题、白名单里也没有，
 * 要先去 app/core/notes.js 的 EXTRA_TOPIC_IDS 登记——本工具不替它改白名单。
 */
export function validateTrap(raw, i, ctx) {
  const errs = [];
  const tag = "第 " + (i + 1) + " 条" + (nonEmpty(raw && raw.title) ? "（" + raw.title.slice(0, 16) + "…）" : "");
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { errs: [tag + "：不是一个对象"] };
  }
  ["title", "why", "bad", "good", "note"].forEach((k) => {
    if (!nonEmpty(raw[k])) errs.push(tag + "：缺字段 " + k);
  });
  if (!isInt(raw.level) || raw.level < 1 || raw.level > 3) {
    errs.push(tag + "：level 必须是 1~3 的整数（1 基础 / 2 进阶 / 3 老手也会错），实际 " + JSON.stringify(raw.level));
  }
  const topic = raw.topic;
  if (!nonEmpty(topic)) {
    errs.push(tag + "：缺字段 topic（它是「我的版本」笔记的关联键，不能省）");
  } else if (!/^(t\d{2,}|trap-[a-z0-9-]+)$/.test(topic)) {
    errs.push(tag + "：topic 必须形如 tNN 或 trap-<小写串>，实际 " + JSON.stringify(topic));
  } else if (ctx.trapTopics.has(topic)) {
    errs.push(tag + "：topic 重复，已有陷阱占用了 " + topic + "（同一知识点只能挂一条陷阱）");
  } else if (ctx.batchTrapTopics.has(topic)) {
    errs.push(tag + "：topic 重复，这次导入的文件里出现了两次 " + topic);
  } else if (ctx.topicIds.has(topic) === false && ctx.extraTopicIds.indexOf(topic) === -1) {
    errs.push(tag + "：topic " + JSON.stringify(topic) + " 既不合法也不在白名单。关联规则：题库有对应题就填 topics[].id（如 t09），" +
      "题库没有对应题则必须先在 app/core/notes.js 的 EXTRA_TOPIC_IDS 里登记一个 trap-xxx 专用 id（本工具不改 notes.js）");
  }
  if (nonEmpty(raw.why) && hasRawAngle(raw.why)) {
    errs.push(tag + "：why 里有未转义的 < 或 >（why/note 走 innerHTML，白名单标签只有 b/code/br/i/em/strong）");
  }
  if (nonEmpty(raw.note) && hasRawAngle(raw.note)) {
    errs.push(tag + "：note 里有未转义的 < 或 >（why/note 走 innerHTML）");
  }
  if (!Array.isArray(raw.out) || raw.out.length === 0) {
    errs.push(tag + "：out 必须是「真实运行结果」的非空数组，每行 [表达式, 结果]");
  } else {
    raw.out.forEach((row, k) => {
      if (!Array.isArray(row) || row.length !== 2) {
        errs.push(tag + "：out[" + k + "] 必须正好 2 格（app/ui/traps.js 里每行 2 格，否则渲染会抛错）");
      } else if (row.some((c) => !isStr(c) || c.length === 0)) {
        errs.push(tag + "：out[" + k + "] 两格都必须是非空字符串");
      }
    });
  }
  const entry = {
    title: raw.title, level: raw.level, topic: raw.topic, why: raw.why,
    bad: raw.bad, good: raw.good, out: raw.out, note: raw.note
  };
  // 标题重复只提示不拦：改标题重导时不该因为旧标题还在而被挡住。
  const warnings = [];
  if (nonEmpty(raw.title) && ctx.trapTitles.has(raw.title)) {
    warnings.push(tag + "：标题与已有陷阱重复（允许，但先确认不是重复内容）：" + raw.title);
  }
  return { errs, warnings, entry, id: raw.topic, seq: null };
}

/* ------------------------------------------------------------------ *
 * 合并：只追加，保持现有格式
 * ------------------------------------------------------------------ */

/** 把字符串切成「每片自带结尾换行」的片段，用来还原 traps.js 现有的多行字符串写法。 */
export function splitKeepNewline(s) {
  const out = [];
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "\n") {
      out.push(s.slice(start, i + 1));
      start = i + 1;
    }
  }
  if (start < s.length) out.push(s.slice(start));
  return out.length ? out : [""];
}

/**
 * 生成 traps.js 里一条 entry 的源码文本。
 * 字段顺序 / 缩进 / 多行字符串的 `+` 拼接方式都照现有条目来（diff 才干净）。
 */
export function trapToSource(t) {
  const NL = "\n";
  const L = [];
  L.push("  {");
  L.push("    title: " + JSON.stringify(t.title) + ",");
  L.push("    level: " + t.level + ",");
  L.push("    topic: " + JSON.stringify(t.topic) + ",");
  ["why", "bad", "good"].forEach((k) => {
    const parts = splitKeepNewline(t[k]);
    L.push("    " + k + ":");
    parts.forEach((p, idx) => {
      L.push("      " + JSON.stringify(p) + (idx < parts.length - 1 ? " +" : ","));
    });
  });
  L.push("    out: [");
  t.out.forEach((row, idx) => {
    L.push("      [" + row.map((c) => JSON.stringify(c)).join(", ") + "]" + (idx < t.out.length - 1 ? "," : ""));
  });
  L.push("    ],");
  L.push("    note: " + JSON.stringify(t.note));
  L.push("  }");
  return L.join(NL);
}

/**
 * 把 N 条 trap 追加到 traps.js 文本末尾。
 * 只动结尾：`  }` 后面补一个逗号，然后接新条目，再接回 `];`。
 * 若文件结尾不是预期形态就抛错——宁可不动，也不猜格式。
 */
export function mergeTraps(beforeText, entries) {
  const suffix = "\n];\n";
  if (!beforeText.endsWith(suffix)) {
    throw new Error("app/data/traps.js 结尾不是预期的 \"\\n];\\n\"，工具不敢自动改（请检查文件是否被手工重排）");
  }
  const head = beforeText.slice(0, beforeText.length - suffix.length);
  const emptyArray = /\[\s*$/.test(head);
  const src = entries.map(trapToSource).join(",\n");
  const sep = emptyArray ? "\n" : ",\n";
  return head + sep + src + suffix;
}

/**
 * 把 N 条 entry 追加到 questions.json 的某个数组里。
 * 先确认现有文件就是「JSON.stringify(data, null, 2) + \n」——不是的话拒绝，
 * 因为重写会把整个文件重排，diff 里几百行无意义改动。
 */
export function mergeBankJson(beforeText, kind, entries) {
  const std = (d) => JSON.stringify(d, null, 2) + "\n";
  let data;
  try {
    data = JSON.parse(beforeText);
  } catch (e) {
    throw new Error("data/questions.json 不是合法 JSON：" + e.message);
  }
  if (std(data) !== beforeText) {
    throw new Error("data/questions.json 不是标准的 2 空格缩进序列化（可能被手工重排过），" +
      "工具不敢重写——重写会把整个文件重排。请先把它恢复成 JSON.stringify(data, null, 2) 的形态。");
  }
  if (kind === "topic") data.topics = data.topics.concat(entries);
  else data.questions = data.questions.concat(entries);
  return std(data);
}

/* ------------------------------------------------------------------ *
 * 上下文：现有数据 + 白名单
 * ------------------------------------------------------------------ */

/** 从 notes.js 源码里解析 EXTRA_TOPIC_IDS（不 import，测试可在临时根目录里放副本）。 */
export function parseExtraTopicIds(text) {
  const m = text.match(/export\s+const\s+EXTRA_TOPIC_IDS\s*=\s*Object\.freeze\(\[([\s\S]*?)\]\)/);
  if (!m) return [];
  return (m[1].match(/"([^"]+)"/g) || []).map((s) => s.slice(1, -1));
}

/** 收集校验需要的一切：已有 id / topic / 章节 / 白名单 / 现有条目。 */
export async function loadContext(root, kind) {
  const bankAbs = path.join(root, "data", "questions.json");
  if (!fs.existsSync(bankAbs)) throw new Error("读不到 " + bankAbs);
  const bank = JSON.parse(readText(bankAbs));
  if (!bank || !Array.isArray(bank.topics) || !Array.isArray(bank.questions) || !bank.meta) {
    throw new Error("data/questions.json 结构不对：需要 meta / topics[] / questions[]");
  }
  const notesAbs = path.join(root, "app", "core", "notes.js");
  const extraTopicIds = fs.existsSync(notesAbs) ? parseExtraTopicIds(readText(notesAbs)) : [];
  const topicIds = new Set(bank.topics.map((t) => t.id));
  const questionIds = new Set(bank.questions.map((q) => q.id));
  const maxOf = (ids, prefix) => [...ids].reduce((m, id) => {
    const mm = new RegExp("^" + prefix + "(\\d{2,})$").exec(String(id));
    return mm ? Math.max(m, parseInt(mm[1], 10)) : m;
  }, 0);
  const ctx = {
    root, kind, bank,
    chapters: Array.isArray(bank.meta.chapters) ? bank.meta.chapters : [],
    topicIds, questionIds, extraTopicIds,
    maxTopicId: maxOf(topicIds, "t"),
    maxQuestionId: maxOf(questionIds, "q"),
    trapTopics: new Set(), trapTitles: new Set(),
    batchIds: new Set(), batchTrapTopics: new Set()
  };
  if (kind === "trap") {
    const trapsAbs = path.join(root, TARGETS.trap);
    if (!fs.existsSync(trapsAbs)) throw new Error("读不到 " + trapsAbs);
    // 用 import 拿真实条目（而不是正则扒源码）：数组里的转义、模板串都算得对。
    const mod = await import(fileUrl(trapsAbs));
    const traps = mod.TRAPS;
    if (!Array.isArray(traps)) throw new Error("app/data/traps.js 没有导出 TRAPS 数组");
    traps.forEach((t) => {
      if (nonEmpty(t && t.topic)) ctx.trapTopics.add(t.topic);
      if (nonEmpty(t && t.title)) ctx.trapTitles.add(t.title);
    });
    ctx.trapCount = traps.length;
  }
  return ctx;
}

/* ------------------------------------------------------------------ *
 * 校验入口：逐条跑，把错误汇总
 * ------------------------------------------------------------------ */

/**
 * @returns {{errors: string[], warnings: string[], entries: object[]}}
 */
export function validateEntries(kind, rawEntries, ctx) {
  const errors = [];
  const warnings = [];
  const entries = [];
  if (KINDS.indexOf(kind) === -1) {
    return { errors: ["未知 kind：" + kind + "（只支持 " + KINDS.join(" / ") + "）"], warnings: [], entries: [] };
  }
  const fn = kind === "trap" ? validateTrap : kind === "question" ? validateQuestion : validateTopic;
  rawEntries.forEach((raw, i) => {
    const r = fn(raw, i, ctx);
    (r.errors || r.errs || []).forEach((e) => errors.push(e));
    (r.warnings || []).forEach((w) => warnings.push(w));
    if (r.id) ctx.batchIds.add(r.id);
    if (kind === "trap" && nonEmpty(raw && raw.topic)) ctx.batchTrapTopics.add(raw.topic);
    entries.push(r.entry || null);
    if (typeof r.seq === "number") ctx.lastSeq = r.seq;
  });
  // 追加顺序：现有文件按 id 升序（topics t01.. / questions q01..），追加也必须保持升序。
  if (kind !== "trap" && !errors.length) {
    let prevMax = kind === "topic" ? ctx.maxTopicId : ctx.maxQuestionId;
    entries.forEach((e, i) => {
      const seq = parseInt(String(e.id).slice(1), 10);
      if (seq <= prevMax) {
        errors.push("第 " + (i + 1) + " 条（" + e.id + "）：现有文件按 id 升序排列，新 id 必须大于当前最大 " +
          (kind === "topic" ? "t" : "q") + String(prevMax).padStart(2, "0") + "，实际 " + e.id);
      }
      prevMax = seq;
    });
  }
  return { errors, warnings, entries: entries.filter(Boolean) };
}

/* ------------------------------------------------------------------ *
 * 写盘 + 写入后自检（失败回滚）
 * ------------------------------------------------------------------ */

/** 规范化对象用于深比较（键序无关）。 */

/** canon 的字符串形态：对象身份比较没意义，"写完回读"必须比内容。 */
export const canonJson = (v) => JSON.stringify(canon(v));
export function canon(v) {
  if (Array.isArray(v)) return v.map(canon);
  if (v && typeof v === "object") {
    const o = {};
    Object.keys(v).sort().forEach((k) => { o[k] = canon(v[k]); });
    return o;
  }
  return v;
}

/* ------------------------------------------------------------------ *
 * 主流程
 * ------------------------------------------------------------------ */

function usage() {
  return [
    "用法：node tools/add-content.mjs <kind> <file> [--dry-run] [--root <dir>]",
    "",
    "  kind   trap（C 陷阱）| question（选择题）| topic（教材知识点）",
    "  file   .json（数组，或 {traps|questions|topics:[...]}）或 .mjs/.js（export default [...]）",
    "",
    "  --dry-run      只校验，不写任何文件",
    "  --root <dir>   指定仓库根（默认就是本工具所在的仓库；测试用）",
    "",
    "退出码：0 成功；1 校验失败/写入失败；2 用法错误"
  ].join("\n");
}

function parseArgv(argv) {
  const out = { kind: "", file: "", dryRun: false, root: TOOL_ROOT, rest: [] };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") out.dryRun = true;
    else if (a === "--root") {
      const v = argv[++i];
      if (!v) throw new Error("--root 需要一个目录参数");
      out.root = path.resolve(v);
    } else if (a === "-h" || a === "--help") out.help = true;
    else if (a.startsWith("--")) throw new Error("未知参数：" + a);
    else rest.push(a);
  }
  if (rest.length > 2) throw new Error("参数太多：只接受 <kind> <file>（多余：" + rest.slice(2).join(" ") + "）");
  out.kind = rest[0] || "";
  out.file = rest[1] || "";
  out.rest = rest;
  return out;
}

/**
 * 完整导入流程（校验 → 合并 → 写盘 → 自检）。返回给人看的报告行。
 * 供 CLI 与测试共用：测试可以直接断言「不抛错 + 文件变了」。
 */
export async function runImport({ kind, file, dryRun = false, root = TOOL_ROOT }) {
  const lines = [];
  if (KINDS.indexOf(kind) === -1) throw new Error("未知 kind：" + kind + "（只支持 " + KINDS.join(" / ") + "）");
  const targetRel = TARGETS[kind];
  const targetAbs = path.join(root, targetRel);
  if (!fs.existsSync(targetAbs)) throw new Error("读不到目标数据文件：" + targetAbs);

  const rawEntries = await loadEntries(path.resolve(file));
  const ctx = await loadContext(root, kind);
  const { errors, warnings, entries } = validateEntries(kind, rawEntries, ctx);
  warnings.forEach((w) => lines.push("WARN " + w));

  if (errors.length) {
    const err = new Error("校验失败，共 " + errors.length + " 处，未写入任何文件");
    err.details = errors;
    throw err;
  }
  lines.push("OK   校验通过：" + entries.length + " 条 " + kind + "（目标 " + targetRel + "）");
  if (dryRun) {
    lines.push("DRY-RUN 未写文件。" + targetRel + " 将 " +
      (kind === "trap" ? ctx.trapCount + " → " + (ctx.trapCount + entries.length) + " 条"
        : kind === "topic" ? ctx.bank.topics.length + " → " + (ctx.bank.topics.length + entries.length) + " 个知识点"
          : ctx.bank.questions.length + " → " + (ctx.bank.questions.length + entries.length) + " 道题"));
    return { lines, written: false, entries };
  }

  const beforeText = readText(targetAbs);
  let beforeCount;
  if (kind === "trap") {
    beforeCount = ctx.trapCount;
  } else {
    beforeCount = (kind === "topic" ? ctx.bank.topics : ctx.bank.questions).length;
  }
  let afterText;
  if (kind === "trap") {
    afterText = mergeTraps(beforeText, entries);
  } else {
    afterText = mergeBankJson(beforeText, kind, entries);
  }
  if (afterText === beforeText) throw new Error("合并结果与原文相同（没有可追加的条目？）");

  const backup = beforeText;
  fs.writeFileSync(targetAbs, afterText, "utf8");
  let afterCount = 0;
  try {
    // 写后自检 1：文件能解析、末条内容与输入一致（用真实模块/JSON，不信自己的字符串拼接）。
    if (kind === "trap") {
      const mod = await import(fileUrl(targetAbs));
      const got = mod.TRAPS;
      afterCount = got.length;
      if (got.length !== beforeCount + entries.length) {
        throw new Error("写入后 TRAPS 条数不对：期望 " + (beforeCount + entries.length) + "，实际 " + got.length);
      }
      if (canonJson(got[got.length - 1]) !== canonJson(entries[entries.length - 1])) {
        throw new Error("写入后最后一条与待导入条目不一致");
      }
    } else {
      const data = JSON.parse(readText(targetAbs));
      const key = kind === "topic" ? "topics" : "questions";
      afterCount = data[key].length;
      if (data[key].length !== beforeCount + entries.length) {
        throw new Error("写入后 " + key + " 条数不对：期望 " + (beforeCount + entries.length) + "，实际 " + data[key].length);
      }
      if (canonJson(data[key][data[key].length - 1]) !== canonJson(entries[entries.length - 1])) {
        throw new Error("写入后最后一条与待导入条目不一致");
      }
      // 写后自检 2：question 必须仍然过仓库自带的题库校验（口径与 CI 完全一致）。
      // topic 不跑：新知识点在补上题目之前，check-questions 会按设计报「没有对应题目」。
      if (kind === "question" && root === TOOL_ROOT) {
        const r = spawnSync(process.execPath, ["tools/check-questions.mjs"], { cwd: root, encoding: "utf8" });
        if (r.status !== 0) {
          const tail = String(r.stdout || "").split("\n").filter((l) => l.indexOf("FAIL") === 0).slice(0, 5).join("; ");
          throw new Error("合并后 tools/check-questions.mjs 不通过：" + (tail || "见其输出"));
        }
      }
    }
  } catch (e) {
    fs.writeFileSync(targetAbs, backup, "utf8");   // 回滚
    throw new Error("写入后自检失败，已回滚到原文件：" + e.message);
  }

  lines.push("OK   已写入 " + targetRel + "：" + beforeCount + " → " + afterCount +
    (kind === "topic" ? " 个知识点" : kind === "trap" ? " 条陷阱" : " 道题"));
  if (kind === "topic") {
    lines.push("WARN 新知识点还没有题目，check-questions.mjs 会报「知识点没有对应题目」；" +
      "请接着导入一条 topic 指向它的 question，两条都进库后再 npm run build。");
  }
  lines.push("下一步：npm run build（数据文件参与产物指纹，不重建 verify.sh 会红灯）");
  return { lines, written: true, entries, beforeCount, afterCount };
}

/** CLI 入口。
 *
 * @param {string[]} argv 命令行参数（不含 node 与脚本路径）
 * @param {(s: string) => void} [log] 输出函数；测试可传一个收集器，不必抢 stdout
 */
export async function main(argv, log = console.log) {
  let opt;
  try {
    opt = parseArgv(argv);
  } catch (e) {
    log("FAIL " + e.message);
    log(usage());
    return 2;
  }
  if (opt.help) { log(usage()); return 0; }
  if (!opt.kind || !opt.file) {
    log(usage());
    return 2;
  }
  /* 用法错误（kind 不认识）按用法处理，退出码 2；写盘失败/校验失败才是 1。 */
  if (KINDS.indexOf(opt.kind) === -1) {
    log("FAIL 未知 kind：" + opt.kind + "（只支持 " + KINDS.join(" / ") + "）");
    log(usage());
    return 2;
  }
  try {
    const r = await runImport({ kind: opt.kind, file: opt.file, dryRun: opt.dryRun, root: opt.root });
    r.lines.forEach((l) => log(l));
    return 0;
  } catch (e) {
    if (e.details) {
      e.details.forEach((d) => log("FAIL " + d));
      log("FAIL " + e.message);
    } else {
      log("FAIL " + e.message);
    }
    return 1;
  }
}

/* 只有直接执行时才跑 main：被测试 import 时不该有副作用。 */
const invokedDirectly = process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (invokedDirectly) {
  main(process.argv.slice(2)).then((code) => process.exit(code));
}
