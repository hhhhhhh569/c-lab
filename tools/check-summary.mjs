/*
 * 独立核对：从 e2e 日志里取 SUMMARY 行，
 * ① 逐字节确认全是 ASCII（非 ASCII 会让这行在转码后失真，那就白加了）；
 * ② 与「断言数 N >= M」里的 N 对账（差 1 就说明拿了错的快照）；
 * ③ 用 parseSummary 复核，并核对 verdict 与退出码一致。
 * 用法：node tools/check-summary.mjs <logfile> <e2e-exit-code>
 */
import fs from "node:fs";
import { parseSummary, findSummary } from "./summary.mjs";

const [, , logPath, exitArg] = process.argv;
if (!logPath) {
  console.log("用法: node tools/check-summary.mjs <logfile> [exitCode]");
  process.exit(2);
}

const buf = fs.readFileSync(logPath);
const text = buf.toString("utf8");
const lines = text.split(/\r?\n/);

let fail = 0;
const ok = (label, cond, extra) => {
  if (cond) console.log("OK   " + label);
  else { console.log("FAIL " + label + (extra ? "  —— " + extra : "")); fail++; }
};

/* ---- 1. 取出 SUMMARY 行，并逐字节验证 ASCII ---- */
const idx = lines.map((l, i) => ({ l, i })).filter((x) => /^SUMMARY /.test(x.l.trim()));
ok("日志里存在 SUMMARY 行", idx.length > 0, "行数 " + idx.length);
if (idx.length > 0) {
  const line = idx[idx.length - 1].l.trim();
  const bytes = Buffer.from(line, "utf8");
  const nonAscii = [...bytes].filter((b) => b < 0x20 || b > 0x7e);
  ok("SUMMARY 行逐字节纯 ASCII（转码也不会失真）", nonAscii.length === 0,
    "非 ASCII 字节数 " + nonAscii.length + "：" + line);
}

/* ---- 2. 与闸门行对账：cases 必须等于「断言数 N」 ---- */
const gateLine = lines.find((l) => /断言数\s*(\d+)\s*>=/.test(l));
const summary = findSummary(text);
ok("能解析出汇总数据", summary !== null, String(summary));
if (gateLine && summary) {
  const m = /断言数\s*(\d+)\s*>=/.exec(gateLine);
  const gateN = Number(m[1]);
  ok("SUMMARY.cases 与闸门行里的断言数一致（否则交叉校验会差 1）",
    summary.cases === gateN, "summary=" + summary.cases + " gateLine=" + gateN);
  ok("SUMMARY.gate 与闸门行的下界一致",
    summary.gate === Number((/>=\s*(\d+)/.exec(gateLine) || [0, -1])[1]),
    String(summary.gate));
}

/* ---- 3. verdict 与退出码不矛盾 ---- */
if (exitArg !== undefined && summary) {
  const code = Number(exitArg);
  const consistent = (code === 0 && summary.verdict !== "fail") || (code !== 0 && summary.verdict !== "pass");
  ok("verdict 与退出码一致", consistent,
    "exit=" + code + " verdict=" + summary.verdict);
}

console.log(fail === 0 ? "\nALL PASS" : "\nFAILURES: " + fail);
process.exit(fail === 0 ? 0 : 1);
