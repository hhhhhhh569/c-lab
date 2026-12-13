/*
 * tools/add-content.mjs 的测试。
 *
 * 分两层：
 *   1) 纯函数层：格式生成 / 字段校验（不碰磁盘）
 *   2) CLI 层：在临时目录里造一份「仓库副本」（questions.json + traps.js + notes.js），
 *      真的跑 `node tools/add-content.mjs ... --root <tmp>`，断言退出码、stdout 内容
 *      与文件字节。这一层才是验收要求里那 5 条（合并成功 / id 重复 / topic 不存在 /
 *      缺字段 / --dry-run 不写盘）的真正证明。
 *
 * 为什么不直接在真仓库上跑：真仓库跑一遍就会往里加条目，测试得自己清理，
 * 且并发跑会互相踩。临时副本下 `--root` 指过去，导入行为与真实完全一致
 * （同一份 merge/validate 代码），而 check-questions 的子进程校验只在真仓库触发。
 *
 * 用法：node tools/test-add-content.mjs
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  KINDS, TARGETS, splitKeepNewline, trapToSource, mergeTraps, mergeBankJson,
  parseExtraTopicIds, validateTopic, validateQuestion, validateTrap, canon,
  loadEntries, loadContext, validateEntries
} from "./add-content.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TOOL = path.join(root, "tools", "add-content.mjs");

let fail = 0;
const ok = (label, cond, extra) => {
  if (cond) console.log("OK   " + label);
  else { console.log("FAIL " + label + (extra ? "  —— " + extra : "")); fail++; }
};
const eq = (label, got, want) =>
  ok(label, JSON.stringify(got) === JSON.stringify(want),
    "got=" + JSON.stringify(got) + " want=" + JSON.stringify(want));

/* ------------------------------------------------------------------ *
 * 0. 临时仓库副本
 * ------------------------------------------------------------------ */

/*
 * 临时仓库副本放在仓库内的 .tmpwork/ 下（已在 .gitignore 里），而不是 os.tmpdir()。
 * 原因见 AGENTS.md「本机跑 verify.sh 的 TMPDIR 陷阱」：这台机器的 %TEMP% 对进程
 * 不可写时 mkdtemp 会 EPERM，整个测试还没开始就挂——那不是工具坏了，是临时目录。
 * 仓库内路径一定可写；再兜底到 os.tmpdir() 兼容别的环境。
 */
const tmpBase = (() => {
  const inRepo = path.join(root, ".tmpwork", "add-content-test-" + process.pid);
  try {
    fs.mkdirSync(inRepo, { recursive: true });
    return inRepo;
  } catch {
    return fs.mkdtempSync(path.join(os.tmpdir(), "clab-add-content-"));
  }
})();
const work = path.join(tmpBase, "repo");

/*
 * 真仓库数据文件的「指纹」。整轮测试结束时必须一致：
 * 本轮开发时踩过一次——测试里的 CLI 少传了 --root，工具就把测试条目写进了**真仓库**。
 * 那不是小事：真数据被污染，而测试还报绿。所以这条守卫必须留在测试里。
 */
const REAL_FILES = ["data/questions.json", "app/data/traps.js"];
const realHash = (rel) =>
  crypto.createHash("sha256").update(fs.readFileSync(path.join(root, rel))).digest("hex");
const realBefore = REAL_FILES.map(realHash);

/*
 * 测试用的 topic 必须**动态挑一个当前没被陷阱占用的题库 t-id**。
 * 写死 t06 之类会在「真仓库刚好用掉了那个 id」时红——那不是工具坏了，
 * 是测试数据撞车。挑法：题库 topics 里、traps.js 的 topic 字段中没出现过的第一个。
 */
const TRAPS_TEXT_SRC = fs.readFileSync(path.join(root, "app/data/traps.js"), "utf8");
const USED_TOPICS = new Set(
  [...TRAPS_TEXT_SRC.matchAll(/\btopic:\s*"([^"]+)"/g)].map((m) => m[1]));
const FREE_TOPICS = JSON.parse(fs.readFileSync(path.join(root, "data/questions.json"), "utf8"))
  .topics.map((t) => t.id).filter((id) => !USED_TOPICS.has(id));
const FREE0 = FREE_TOPICS[0];
const FREE1 = FREE_TOPICS[1];
const FREE2 = FREE_TOPICS[2];
const FREE3 = FREE_TOPICS[3];
if (!FREE3) throw new Error("题库里空闲 topic 不够 4 个，测试无法构造互不冲突的用例");

function copyInto(rel) {
  const src = path.join(root, rel);
  const dst = path.join(work, rel);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
}
/* app/data/traps.js 是 .js 里的 ESM；临时目录没有 package.json 时会被 Node 当 CJS，
 * 所以副本里补一个只声明 type=module 的 package.json（不参与任何断言）。 */
function makeRepo() {
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(work, { recursive: true });
  fs.writeFileSync(path.join(work, "package.json"), JSON.stringify({ type: "module" }) + "\n", "utf8");
  ["data/questions.json", "app/data/traps.js", "app/core/notes.js"].forEach(copyInto);
}

const readW = (rel) => fs.readFileSync(path.join(work, rel), "utf8");
const writeW = (rel, text) => fs.writeFileSync(path.join(work, rel), text, "utf8");

/** 真跑 CLI。返回 {status, out, err}。 */
function cli(args, extraEnv) {
  /* 永远显式指定 --root：漏掉它就会写到**真仓库**上（本轮踩过一次）。 */
  const r = spawnSync(process.execPath, [TOOL, ...args, "--root", work], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, ...(extraEnv || {}) }
  });
  return { status: r.status, out: r.stdout || "", err: r.stderr || "" };
}

/** 把条目写成临时 JSON 文件，返回路径。 */
let nFile = 0;
function entriesFile(entries) {
  nFile += 1;
  const p = path.join(tmpBase, "in-" + nFile + ".json");
  fs.writeFileSync(p, JSON.stringify(entries, null, 2) + "\n", "utf8");
  return p;
}

const bankOf = (rel) => JSON.parse(readW(rel || "data/questions.json"));

makeRepo();
const BANK0 = bankOf();
const TRAPS_TEXT0 = readW("app/data/traps.js");

/* ------------------------------------------------------------------ *
 * 1. 纯函数：格式生成与合并
 * ------------------------------------------------------------------ */

{
  /* 多行字符串切片：每片自带结尾 \n，拼回去必须与原文相等且不丢换行 */
  const s = "a;\nb;\n\nc";
  eq("splitKeepNewline 切片数", splitKeepNewline(s).length, 4);
  eq("splitKeepNewline 拼回原文", splitKeepNewline(s).join(""), s);
  eq("splitKeepNewline 各片结尾保持 \\n", splitKeepNewline(s).map((x) => x.endsWith("\n")),
    [true, true, true, false]);
  eq("splitKeepNewline 空串", splitKeepNewline(""), [""]);

  const t = {
    title: "题目里有引号和反斜杠 \"x\" 和 \\n",
    level: 2, topic: "t09",
    why: "第一行\n第二行",
    bad: "int a = 1;\nprintf(\"%d\\n\", a);",
    good: "int a = 2;",
    out: [["a", "1"], ["b", "2"]],
    note: "记忆点"
  };
  const src = trapToSource(t);
  ok("trapToSource 以两条空格缩进的 { 开头", src.startsWith("  {\n"), JSON.stringify(src.slice(0, 8)));
  ok("trapToSource 字段顺序与现有文件一致（title→level→topic→why→bad→good→out→note）",
    (() => {
      const order = ["title:", "level:", "topic:", "why:", "bad:", "good:", "out:", "note:"];
      let last = -1;
      return order.every((k) => {
        const i = src.indexOf("\n    " + k);
        const good = i > last;
        last = i;
        return good;
      });
    })());
  ok("trapToSource 生成的文本能作为对象字面量被解析回来",
    canon(eval("(" + src + ")")) !== null);   // 仅就地求值为字面量：不执行任何用户代码
  eq("trapToSource 往返后内容一致（引号/反斜杠/换行都没坏）",
    canon(((x) => x)(eval("(" + src + ")"))), canon(t));

  /* mergeTraps 只追加：前缀必须逐字节不变 */
  const one = mergeTraps(TRAPS_TEXT0, [t]);
  ok("mergeTraps 后文件仍以 \\n];\\n 结尾", one.endsWith("\n];\n"));
  ok("mergeTraps 前缀（原有全部内容）逐字节未变",
    one.startsWith(TRAPS_TEXT0.slice(0, TRAPS_TEXT0.lastIndexOf("\n];\n"))));
  ok("mergeTraps 长度确实变长了", one.length > TRAPS_TEXT0.length);
  /* 现有最后一条的 } 后面多了个逗号——这是唯一被动的原有字节 */
  const tailOfOld = TRAPS_TEXT0.slice(0, TRAPS_TEXT0.lastIndexOf("\n];\n"));
  eq("mergeTraps 只在旧末条后补一个逗号",
    one.slice(tailOfOld.length, tailOfOld.length + 3), ",\n ");

  ok("mergeTraps 对非预期结尾抛错（不猜格式）",
    (() => { try { mergeTraps("export const TRAPS = [\n];", [t]); return false; } catch { return true; } })());

  /* mergeBankJson：标准序列化才改写 */
  const q = {
    id: "q99", topic: "t01", difficulty: 1, q: "题干？",
    options: ["A", "B", "C", "D"], answer: 0, explain: "x".repeat(40),
    whyNot: ["", "bbb reason", "ccc reason", "ddd reason"]
  };
  const bankText = JSON.stringify(BANK0, null, 2) + "\n";
  const merged = mergeBankJson(bankText, "question", [q]);
  eq("mergeBankJson 追加后 questions 数 +1", JSON.parse(merged).questions.length, BANK0.questions.length + 1);
  eq("mergeBankJson 追加后 topics 数不变", JSON.parse(merged).topics.length, BANK0.topics.length);
  ok("mergeBankJson 保持 2 空格缩进 + 结尾换行",
    merged === JSON.stringify(JSON.parse(merged), null, 2) + "\n");
  ok("mergeBankJson 对非标准序列化拒绝重写",
    (() => { try { mergeBankJson(JSON.stringify(BANK0), "question", [q]); return false; } catch { return true; } })());
  eq("mergeBankJson 追加 topic 落到 topics 数组",
    JSON.parse(mergeBankJson(bankText, "topic", [{ id: "t99", name: "n", chapter: BANK0.meta.chapters[0] }]))
      .topics.length, BANK0.topics.length + 1);

  eq("KINDS 恰好三类", KINDS, ["trap", "question", "topic"]);
  eq("TARGETS.trap 指向 traps.js", TARGETS.trap, "app/data/traps.js");
  eq("TARGETS.question/topic 共用题库 JSON", [TARGETS.question, TARGETS.topic], ["data/questions.json", "data/questions.json"]);
}

/* ------------------------------------------------------------------ *
 * 2. 纯函数：三类 schema 校验
 * ------------------------------------------------------------------ */

{
  const ctx = {
    chapters: BANK0.meta.chapters,
    topicIds: new Set(BANK0.topics.map((t) => t.id)),
    questionIds: new Set(BANK0.questions.map((q) => q.id)),
    extraTopicIds: parseExtraTopicIds(fs.readFileSync(path.join(root, "app/core/notes.js"), "utf8")),
    maxTopicId: 48, maxQuestionId: 48,
    batchIds: new Set(), batchTrapTopics: new Set(),
    trapTopics: new Set(["t31", "t21", "t05"]), trapTitles: new Set(["已有标题"])
  };
  ok("EXTRA_TOPIC_IDS 被解析出来（10 条）", ctx.extraTopicIds.length === 10, JSON.stringify(ctx.extraTopicIds));
  ok("EXTRA_TOPIC_IDS 每条都是 trap- 前缀",
    ctx.extraTopicIds.every((x) => x.startsWith("trap-")), JSON.stringify(ctx.extraTopicIds));

  /* topic */
  const goodTopic = { id: "t49", name: "新知识点", chapter: ctx.chapters[1] };
  eq("合法 topic 无错误", validateTopic(goodTopic, 0, ctx).errs, []);
  eq("topic 缺 name → 报字段名",
    validateTopic({ ...goodTopic, name: "" }, 0, ctx).errs.filter((e) => e.indexOf("name") !== -1).length, 1);
  eq("topic 缺 chapter → 报字段名",
    validateTopic({ ...goodTopic, chapter: undefined }, 0, ctx).errs.filter((e) => e.indexOf("chapter") !== -1).length, 1);
  ok("topic 的 chapter 不在 meta.chapters → 报该 chapter",
    validateTopic({ ...goodTopic, chapter: "不存在的章" }, 0, ctx).errs.join(" ").indexOf("不存在的章") !== -1);
  eq("topic id 与现有重复 → 报重复 id",
    validateTopic({ ...goodTopic, id: "t48" }, 0, ctx).errs.filter((e) => e.indexOf("t48") !== -1).length, 1);
  ok("topic id 格式不对 → 提示 tNN 写法",
    validateTopic({ ...goodTopic, id: "topic-9" }, 0, ctx).errs.join(" ").indexOf("tNN") !== -1);

  /* question */
  const goodQ = {
    id: "q49", topic: "t01", difficulty: 2, q: "题干",
    options: ["A", "B", "C", "D"], answer: 1,
    explain: "解析解析解析解析解析解析解析解析解析解析解析解析解析解析解析解析解析解析",
    whyNot: ["A 不对因为什么什么", "", "C 不对因为什么什么", "D 不对因为什么什么"]
  };
  eq("合法 question 无错误", validateQuestion(goodQ, 0, ctx).errs, []);
  ok("question 的 topic 不存在 → 报该 topic",
    validateQuestion({ ...goodQ, topic: "t99" }, 0, ctx).errs.join(" ")
      .indexOf("t99") !== -1);
  eq("question 缺 explain → 报字段名",
    validateQuestion({ ...goodQ, explain: undefined }, 0, ctx).errs.filter((e) => e.indexOf("explain") !== -1).length, 1);
  ok("question 缺 difficulty → 报字段名",
    validateQuestion({ ...goodQ, difficulty: undefined }, 0, ctx).errs.some((e) => e.indexOf("difficulty") !== -1));
  eq("question options 不是 4 项 → 拒绝",
    validateQuestion({ ...goodQ, options: ["A", "B", "C"] }, 0, ctx).errs.some((e) => e.indexOf("4 项") !== -1), true);
  eq("question answer 越界 → 拒绝",
    validateQuestion({ ...goodQ, answer: 4 }, 0, ctx).errs.some((e) => e.indexOf("answer") !== -1), true);
  eq("question whyNot 长度不是 4 → 拒绝",
    validateQuestion({ ...goodQ, whyNot: ["", "b", "c"] }, 0, ctx).errs.some((e) => e.indexOf("whyNot") !== -1), true);
  eq("question whyNot 在正确项不为空串 → 拒绝",
    validateQuestion({ ...goodQ, whyNot: ["x", "b reason", "c reason", "d reason"] }, 0, ctx)
      .errs.some((e) => e.indexOf("空串") !== -1), true);
  eq("question explain <30 字 → 拒绝",
    validateQuestion({ ...goodQ, explain: "太短" }, 0, ctx).errs.some((e) => e.indexOf("30") !== -1), true);
  eq("question 题干里裸 < 号 → 拒绝",
    validateQuestion({ ...goodQ, q: "a < b 吗" }, 0, ctx).errs.some((e) => e.indexOf("未转义") !== -1), true);
  eq("question 用白名单标签 <code> 不报错",
    validateQuestion({ ...goodQ, explain: "解析里用 <code>x</code> 很正常" + "啊".repeat(20) }, 0, ctx).errs, []);

  /* trap */
  const goodTrap = {
    title: "新陷阱", level: 3, topic: FREE0,
    why: "原理", bad: "错代码", good: "对代码",
    out: [["表达式", "结果"]], note: "记忆点"
  };
  eq("合法 trap 无错误", validateTrap(goodTrap, 0, ctx).errs, []);
  ok("trap 的 out 不是 2 格 → 报「渲染会抛错」",
    validateTrap({ ...goodTrap, out: [["a", "b", "c"]] }, 0, ctx).errs.join(" ").indexOf("2 格") !== -1);
  eq("trap 缺 good → 报字段名",
    validateTrap({ ...goodTrap, good: "" }, 0, ctx).errs.filter((e) => e.indexOf("good") !== -1).length, 1);
  eq("trap level 越界 → 拒绝",
    validateTrap({ ...goodTrap, level: 4 }, 0, ctx).errs.some((e) => e.indexOf("level") !== -1), true);
  ok("trap 用题库没有、白名单也没有的 topic → 报关联规则",
    (() => {
      const errs = validateTrap({ ...goodTrap, topic: "trap-unknown-thing" }, 0, ctx).errs.join(" ");
      return errs.indexOf("EXTRA_TOPIC_IDS") !== -1 && errs.indexOf("关联规则") !== -1;
    })());
  eq("trap 用白名单里的 topic（trap-malloc-check）放行",
    validateTrap({ ...goodTrap, topic: "trap-malloc-check" }, 0, ctx).errs, []);
  eq("trap topic 与已有陷阱重复 → 拒绝",
    validateTrap({ ...goodTrap, topic: "t31" }, 0, ctx).errs.filter((e) => e.indexOf("t31") !== -1).length, 1);
  eq("trap topic 是中文标题 → 拒绝（不得拿标题当键）",
    validateTrap({ ...goodTrap, topic: "新陷阱" }, 0, ctx).errs.some((e) => e.indexOf("tNN") !== -1), true);
  eq("trap 标题与已有重复只 WARN 不拦",
    validateTrap({ ...goodTrap, title: "已有标题" }, 0, ctx).errs, []);
  eq("trap 标题重复会产出 warning",
    validateTrap({ ...goodTrap, title: "已有标题" }, 0, ctx).warnings.length, 1);
  eq("trap why 里裸 < 号 → 拒绝",
    validateTrap({ ...goodTrap, why: "x < y" }, 0, ctx).errs.some((e) => e.indexOf("未转义") !== -1), true);
}

/* ------------------------------------------------------------------ *
 * 3. CLI：合法条目合并成功（验收第 1 条）
 * ------------------------------------------------------------------ */

const GOOD_TRAP = {
  title: "测试用：负数的整除与取余是「向零截断」",
  level: 2,
  topic: FREE0,
  why: "测试原理段落",
  bad: "int q = -7 / 2;\nint r = -7 % 2;",
  good: "int q = -7 / 2;   /* -3 */",
  out: [["-7 / 2", "-3"], ["-7 % 2", "-1"]],
  note: "测试记忆点"
};

{
  makeRepo();
  const before = readW("app/data/traps.js");
  const beforeCount = (before.match(/^  \{$/gm) || []).length;
  const r = cli(["trap", entriesFile([GOOD_TRAP])]);
  ok("合法 trap → 退出码 0", r.status === 0, "status=" + r.status + " out=" + r.out + " err=" + r.err);
  ok("合法 trap → stdout 有 OK 校验通过", r.out.indexOf("OK   校验通过") !== -1, r.out);
  const after = readW("app/data/traps.js");
  const afterCount = (fs.readFileSync(path.join(work, "app/data/traps.js"), "utf8").match(/^  \{$/gm) || []).length;
  eq("合并后 traps.js 条目数 +1", afterCount, beforeCount + 1);
  ok("合并后前缀（原有条目）逐字节未变",
    after.startsWith(before.slice(0, before.lastIndexOf("\n];\n"))));
  /* 真值：用 ESM import 读回来，确认能解析且末条内容精确一致 */
  const mod = await import(pathToFileURLReal(path.join(work, "app/data/traps.js")));
  eq("合并后 TRAPS.length 等于条目数", mod.TRAPS.length, afterCount);
  eq("合并后的最后一条与导入内容完全一致", canon(mod.TRAPS[mod.TRAPS.length - 1]), canon(GOOD_TRAP));

  /* 合法 question 合并成功 + 顺序保持升序 */
  makeRepo();
  const q = {
    id: "q49", topic: "t01", difficulty: 1, q: "测试题干？",
    options: ["甲", "乙", "丙", "丁"], answer: 2,
    explain: "这是一段足够长的解析，用来通过 explain 至少 30 字的检查。" + "补".repeat(5),
    whyNot: ["甲不对的原因说明", "乙不对的原因说明", "", "丁不对的原因说明"]
  };
  const rq = cli(["question", entriesFile([q])]);
  ok("合法 question → 退出码 0", rq.status === 0, "out=" + rq.out + " err=" + rq.err);
  const b2 = bankOf();
  eq("合并后 questions 数 +1", b2.questions.length, BANK0.questions.length + 1);
  eq("合并后新题就在末尾（保持 q01.. 升序）", b2.questions[b2.questions.length - 1].id, "q49");
  eq("合并后 topics 数一个没动", b2.topics.length, BANK0.topics.length);
  ok("合并后 JSON 仍是标准 2 空格序列化",
    readW("data/questions.json") === JSON.stringify(b2, null, 2) + "\n");

  /* 合法 topic 合并成功 */
  makeRepo();
  const rt = cli(["topic", entriesFile([{ id: "t49", name: "测试知识点", chapter: BANK0.meta.chapters[0] }])]);
  ok("合法 topic → 退出码 0（带「还没有题目」警告）", rt.status === 0, "out=" + rt.out);
  ok("topic 合并后有「还没有对应题目」的 WARN", rt.out.indexOf("还没有题目") !== -1, rt.out);
  const b3 = bankOf();
  eq("合并后 topics 数 +1", b3.topics.length, BANK0.topics.length + 1);
  eq("合并后新 topic 在末尾", b3.topics[b3.topics.length - 1].id, "t49");

  /* 写法二：.mjs 导出的数组也能读 */
  makeRepo();
  const mjs = path.join(tmpBase, "entries.mjs");
  fs.writeFileSync(mjs, "export default " + JSON.stringify([{ ...GOOD_TRAP, topic: FREE1 }], null, 2) + ";\n", "utf8");
  const rm = cli(["trap", mjs]);
  ok(".mjs 导出数组也能导入", rm.status === 0, rm.out + rm.err);
  eq(".mjs 导入后条目数 +1",
    (readW("app/data/traps.js").match(/^  \{$/gm) || []).length,
    (TRAPS_TEXT0.match(/^  \{$/gm) || []).length + 1);
}

/* ------------------------------------------------------------------ *
 * 4. CLI：id 重复 → 拒绝且不写盘（验收第 2 条）
 * ------------------------------------------------------------------ */

{
  makeRepo();
  const before = [readW("app/data/traps.js"), readW("data/questions.json")];
  const r = cli(["question", entriesFile([{
    id: "q01", topic: "t01", difficulty: 1, q: "重复 id 的题？",
    options: ["A", "B", "C", "D"], answer: 0,
    explain: "这段解析足够长，讲清楚为什么这个选项对，也讲清楚别的为什么不对，凑满三十字。",
    whyNot: ["", "B 这个选项不对，因为原因在这里说明。", "C 这个选项不对，因为原因在这里说明。", "D 这个选项不对，因为原因在这里说明。"]
  }])]);
  ok("question id 重复 → 退出码非 0", r.status !== 0, "status=" + r.status);
  ok("question id 重复 → 报错含重复 id q01", r.out.indexOf("q01") !== -1, r.out);
  ok("question id 重复 → stdout 有 FAIL", r.out.indexOf("FAIL") !== -1);
  eq("question id 重复 → 校验失败一个文件都没写",
    [readW("app/data/traps.js"), readW("data/questions.json")], before);

  const rt = cli(["trap", entriesFile([{ ...GOOD_TRAP, topic: "t31" }])]);
  ok("trap topic 与已有条目重复 → 退出码非 0", rt.status !== 0, rt.out);
  eq("trap topic 重复 → traps.js 一字节未变", readW("app/data/traps.js"), before[0]);

  /* 同一批里两条同 id 也要拦（不是只跟库比） */
  const same = {
    id: "q77", topic: "t01", difficulty: 1, q: "同批重复？",
    options: ["A", "B", "C", "D"], answer: 0,
    explain: "这段解析足够长，讲清楚为什么这个选项对，也讲清楚别的为什么不对，凑满三十字。",
    whyNot: ["", "B 这个选项不对，因为原因在这里说明。", "C 这个选项不对，因为原因在这里说明。", "D 这个选项不对，因为原因在这里说明。"]
  };
  const rb = cli(["question", entriesFile([same, same])]);
  ok("同一文件里两条同 id → 拒绝", rb.status !== 0, rb.out);
  ok("同一文件里两条同 id → 报错含该 id", rb.out.indexOf("q77") !== -1, rb.out);
  eq("同批重复 → 仍然没写盘", readW("data/questions.json"), before[1]);
}

/* ------------------------------------------------------------------ *
 * 5. CLI：question 的 topic 不存在 → 拒绝（验收第 3 条）
 * ------------------------------------------------------------------ */

{
  makeRepo();
  const before = readW("data/questions.json");
  const r = cli(["question", entriesFile([{
    id: "q50", topic: "t99", difficulty: 1, q: "topic 指向不存在的知识点？",
    options: ["A", "B", "C", "D"], answer: 0,
    explain: "这段解析足够长，讲清楚为什么这个选项对，也讲清楚别的为什么不对，凑满三十字。",
    whyNot: ["", "B 这个选项不对，因为原因在这里说明。", "C 这个选项不对，因为原因在这里说明。", "D 这个选项不对，因为原因在这里说明。"]
  }])]);
  ok("topic 不存在 → 退出码非 0", r.status !== 0);
  ok("topic 不存在 → 报错含该 topic t99", r.out.indexOf("t99") !== -1, r.out);
  ok("topic 不存在 → 报错说「不存在于 topics[].id」", r.out.indexOf("topics[].id") !== -1, r.out);
  eq("topic 不存在 → questions.json 一字节未变", readW("data/questions.json"), before);
}

/* ------------------------------------------------------------------ *
 * 6. CLI：缺必填字段 → 拒绝（验收第 4 条）
 * ------------------------------------------------------------------ */

{
  makeRepo();
  const before = readW("data/questions.json");
  const r = cli(["question", entriesFile([{
    id: "q51", topic: "t01", difficulty: 1, q: "缺 explain 和 whyNot？",
    options: ["A", "B", "C", "D"], answer: 0
  }])]);
  ok("缺字段 → 退出码非 0", r.status !== 0);
  ok("缺字段 → 报错含 explain", r.out.indexOf("explain") !== -1, r.out);
  ok("缺字段 → 报错含 whyNot", r.out.indexOf("whyNot") !== -1, r.out);
  eq("缺字段 → 没写盘", readW("data/questions.json"), before);

  const rt = cli(["trap", entriesFile([{ title: "只有标题", level: 1, topic: "t09" }])]);
  ok("trap 缺字段 → 退出码非 0", rt.status !== 0);
  ["why", "bad", "good", "out", "note"].forEach((k) => {
    ok("trap 缺 " + k + " → 报错含字段名", rt.out.indexOf(k) !== -1, rt.out);
  });
}

/* ------------------------------------------------------------------ *
 * 7. CLI：--dry-run 不写文件（验收第 5 条）
 * ------------------------------------------------------------------ */

{
  makeRepo();
  const trapsBefore = fs.readFileSync(path.join(work, "app/data/traps.js"));
  const bankBefore = fs.readFileSync(path.join(work, "data/questions.json"));
  const r = cli(["trap", entriesFile([{ ...GOOD_TRAP, topic: FREE2 }]), "--dry-run"]);
  ok("--dry-run 合法条目退出码 0", r.status === 0, r.out);
  ok("--dry-run 输出里有 DRY-RUN 字样", r.out.indexOf("DRY-RUN") !== -1, r.out);
  ok("--dry-run 说明条数变化（8 → 9 之类）", /\d+ → \d+ 条/.test(r.out), r.out);
  eq("--dry-run 后 traps.js 逐字节未变",
    fs.readFileSync(path.join(work, "app/data/traps.js")).equals(trapsBefore), true);
  eq("--dry-run 后 questions.json 逐字节未变",
    fs.readFileSync(path.join(work, "data/questions.json")).equals(bankBefore), true);

  const bad = cli(["question", entriesFile([{ id: "q52" }]), "--dry-run"]);
  ok("--dry-run 也会真校验（非法条目仍然非 0）", bad.status !== 0, bad.out);
}

/* ------------------------------------------------------------------ *
 * 8. 用法错误 / 边界
 * ------------------------------------------------------------------ */

{
  makeRepo();
  eq("未知 kind → 退出码 2", cli(["food", entriesFile([{}])]).status, 2);
  eq("缺参数 → 退出码 2", cli([]).status, 2);
  ok("未知参数 → 报错", cli(["trap", entriesFile([{}]), "--nope"]).out.indexOf("未知参数") !== -1);
  ok("空数组文件 → 拒绝", cli(["trap", entriesFile([])]).status !== 0);
  ok("不存在的文件 → 拒绝", cli(["trap", path.join(tmpBase, "no-such.json")]).status !== 0);

  /* loadEntries：JSON 也接受 {traps:[...]} 包一层 */
  const wrapped = path.join(tmpBase, "wrapped.json");
  fs.writeFileSync(wrapped, JSON.stringify({ traps: [{ ...GOOD_TRAP, topic: FREE3 }] }) + "\n", "utf8");
  eq("loadEntries 支持 {traps:[...]} 包装", (await loadEntries(wrapped)).length, 1);

  /* validateEntries：追加必须保持 id 升序（不许插到中间） */
  const ctx = await loadContext(work, "question");
  const res = validateEntries("question", [{
    id: "q00", topic: "t01", difficulty: 1, q: "插队？",
    options: ["A", "B", "C", "D"], answer: 0,
    explain: "这段解析足够长，讲清楚为什么这个选项对，也讲清楚别的为什么不对，凑满三十字。",
    whyNot: ["", "B 这个选项不对，因为原因在这里说明。", "C 这个选项不对，因为原因在这里说明。", "D 这个选项不对，因为原因在这里说明。"]
  }], ctx);
  ok("新 question 的 id 小于当前最大 → 拒绝（保持升序）",
    res.errors.some((e) => e.indexOf("升序") !== -1), JSON.stringify(res.errors));
  ok("升序报错里说明了当前最大 id", res.errors.join(" ").indexOf("q48") !== -1, JSON.stringify(res.errors));

  /* 目标文件被人手工重排过 → 拒绝，不动它 */
  makeRepo();
  const rearranged = JSON.stringify(BANK0, null, 4) + "\n";
  writeW("data/questions.json", rearranged);
  const rr = cli(["question", entriesFile([{
    id: "q60", topic: "t01", difficulty: 1, q: "格式被重排过？",
    options: ["A", "B", "C", "D"], answer: 0,
    explain: "这段解析足够长，讲清楚为什么这个选项对，也讲清楚别的为什么不对，凑满三十字。",
    whyNot: ["", "B 这个选项不对，因为原因在这里说明。", "C 这个选项不对，因为原因在这里说明。", "D 这个选项不对，因为原因在这里说明。"]
  }])]);
  ok("目标文件非标准缩进 → 拒绝重写", rr.status !== 0, rr.out);
  eq("目标文件非标准缩进 → 文件原样未动", readW("data/questions.json"), rearranged);
}

/* ------------------------------------------------------------------ *
 * 汇总
 * ------------------------------------------------------------------ */

function pathToFileURLReal(p) {
  return "file:///" + p.replace(/\\/g, "/").replace(/^\/*/, "") + "?t=" + Date.now();
}

/* 守卫：整轮测试不许动真仓库的数据文件（--root 漏传时这条会红）。 */
eq("测试全程没有写进真仓库的 data/questions.json 与 app/data/traps.js",
  REAL_FILES.map(realHash), realBefore);

try { fs.rmSync(tmpBase, { recursive: true, force: true }); } catch { /* 临时目录删不掉不影响结论 */ }

console.log(fail === 0 ? "\nALL PASS" : "\nFAILURES: " + fail);
process.exit(fail === 0 ? 0 : 1);
