/*
 * 独立核对：从日志里取 SUMMARY 行并校验。
 * ① 该行存在（**允许前面带日志系统的时间戳前缀**——CI 给每行都加）；
 * ② 去掉前缀后的 SUMMARY 本体逐字节纯 ASCII（转码时不会失真）；
 * ③ cases 与「断言数 N >= M」里的 N 是同一个数（差 1 说明拿了错的快照）；
 * ④ verdict 与退出码不矛盾。
 *
 * 第 ② 条为什么要去前缀：CI 日志的 ASCII 安全区只是 SUMMARY 本体，
 * 时间戳也是 ASCII，但它不是我们承诺的格式；把两者一起检查会掩盖
 * 「本体被写了中文」这种真问题。
 *
 * 用法：node tools/check-summary.mjs <logfile> [e2e-exit-code]
 */
import fs from "node:fs";
import { parseSummary, findSummary, stripLogPrefix } from "./summary.mjs";

const [, , logPath, exitArg] = process.argv;
if (!logPath) {
  console.log("用法: node tools/check-summary.mjs <logfile> [exitCode]");
  process.exit(2);
}

const text = fs.readFileSync(logPath, "utf8");
const lines = text.split(/\r?\n/);

let fail = 0;
const ok = (label, cond, extra) => {
  if (cond) console.log("OK   " + label);
  else { console.log("FAIL " + label + (extra ? "  —— " + extra : "")); fail++; }
};

/* ---- 1. 找到 SUMMARY 本体（剥掉日志时间戳前缀后） ---- */
const bodies = lines
  .map((l) => stripLogPrefix(l).trim())
  .filter((l) => l.indexOf("SUMMARY ") === 0);
ok("日志里存在 SUMMARY 行（含带时间戳前缀的形态）", bodies.length > 0, "行数 " + bodies.length);

if (bodies.length > 0) {
  const body = bodies[bodies.length - 1];
  const bytes = Buffer.from(body, "utf8");
  const nonAscii = [...bytes].filter((b) => b < 0x20 || b > 0x7e);
  ok("SUMMARY 本体逐字节纯 ASCII（转码也不会失真）", nonAscii.length === 0,
    "非 ASCII 字节数 " + nonAscii.length + "：" + body);
}

/* ---- 2. 可解析 +（真跑时）与闸门行对账 ---- */
const summary = findSummary(text);
ok("能解析出汇总数据", summary !== null, String(summary));

/*
 * 闸门对账只在「真跑了」时成立：skip 分支根本没有闸门行（没跑就没有
 * 「断言数 N >= M」那条），若不加这个条件，本机每次 verify 都会因为
 * 「找不到闸门行」判失败——那会把「本机必然跳过」变成红灯，等于逼人关掉校验。
 */
if (summary && summary.verdict === "skip") {
  ok("跳过时 skip=1 且 cases=0（跳过不能伪装成跑过）",
    summary.skip === 1 && summary.cases === 0,
    "cases=" + summary.cases + " skip=" + summary.skip);
  ok("跳过时不要求闸门行（本来就没跑）", true);
} else {
  const gateLine = lines.find((l) => /断言数\s*(\d+)\s*>=/.test(l));
  ok("找到断言闸门行", gateLine !== undefined, String(gateLine));
  if (gateLine && summary) {
    const gateN = Number(/断言数\s*(\d+)\s*>=/.exec(gateLine)[1]);
    const gateM = Number(/>=\s*(\d+)/.exec(gateLine)[1]);
    ok("SUMMARY.cases 与闸门行里的断言数一致（否则交叉校验会差 1）",
      summary.cases === gateN, "summary=" + summary.cases + " gateLine=" + gateN);
    ok("SUMMARY.gate 与闸门行的下界一致",
      summary.gate === gateM, "summary=" + summary.gate + " gateLine=" + gateM);
  }
}

/* ---- 3. verdict 与退出码不矛盾 ---- */
if (exitArg !== undefined && summary) {
  const code = Number(exitArg);
  const consistent = (code === 0 && summary.verdict !== "fail") ||
    (code !== 0 && summary.verdict !== "pass");
  ok("verdict 与退出码一致", consistent, "exit=" + code + " verdict=" + summary.verdict);
}

console.log(fail === 0 ? "\nALL PASS" : "\nFAILURES: " + fail);
process.exit(fail === 0 ? 0 : 1);
