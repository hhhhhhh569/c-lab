/*
 * 反向验证「断言数基准」这道闸门真的会红、也真的只在「高了」时提示。
 *
 * 为什么必须有这个文件：闸门只有在被反向验证过时才算存在。一个永远绿的
 * 守卫和不存在的守卫，在 CI 日志里长得一模一样。
 *
 * 做法是跑**真实的** E2E（不是模拟），用 CLAB_BASELINE_FILE 指一份临时基准，
 * 仓库里那份自始至终不碰（末尾用 sha256 复核）：
 *
 *   ① 基准 999（远高于实际）      → 必须非 0 退出，日志里看得见 FAIL 闸门行
 *   ② 基准 = 实际 + 1（只差一条） → 必须非 0 退出，钉住边界
 *   ③ 基准 1（远低于实际）        → 必须 0 退出，出现 HINT，且临时基准未被改写
 *
 * ③ 同时是「只提示、不自动改」的证明：把基准文件的哈希前后比一次，
 * 变了就说明脚本偷偷自己抬了闸门——那正是最坏的一种「绿」。
 *
 * 找不到浏览器时（本机 WSL 里的必然情况）整段 SKIP 并说明原因：
 * 跳过不是通过，不要把它读成绿。
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { BASELINE_REL } from "./baseline.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const realBaseline = path.join(root, BASELINE_REL);
const tmpDir = path.join(root, "_neg");
fs.mkdirSync(tmpDir, { recursive: true });

const sha = (p) => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex").slice(0, 16);
const realHashBefore = sha(realBaseline);

/** 跑一次 e2e，返回 {code, out}。out 落盘便于事后回看。 */
function runE2E(baselineFile) {
  // playwright 要在临时目录里建快照目录；沙箱下系统 TEMP 可能不可写，
  // 指到仓库内一个可写目录（_neg/ 已被 .gitignore 忽略）。
  const tmp = path.join(tmpDir, "tmp");
  fs.mkdirSync(tmp, { recursive: true });
  let code = 0;
  let out = "";
  try {
    out = execFileSync(process.execPath, [path.join(root, "tools", "e2e.mjs")], {
      cwd: root,
      stdio: "pipe",
      env: { ...process.env, CLAB_BASELINE_FILE: baselineFile, TEMP: tmp, TMP: tmp }
    }).toString();
  } catch (e) {
    code = e.status === undefined ? 1 : e.status;
    out = (e.stdout ? e.stdout.toString() : "") + (e.stderr ? e.stderr.toString() : "");
  }
  fs.writeFileSync(path.join(tmpDir, "e2e-gate.log"), out, "utf8");
  return { code, out };
}

const writeBaseline = (name, minCases) => {
  const p = path.join(tmpDir, name);
  fs.writeFileSync(p,
    JSON.stringify({ minCases, minE2ECases: minCases, history: [] }, null, 2) + "\n", "utf8");
  return p;
};

let bad = 0;
const check = (label, cond, extra) => {
  if (cond) console.log("OK   " + label);
  else { console.log("FAIL " + label + (extra ? "  —— " + extra : "")); bad++; }
};

/* ==================== ③ 先跑「基准 1」：顺便当探针 ==================== */
const low = writeBaseline("low.json", 1);
const lowHashBefore = sha(low);
const r3 = runE2E(low);

if (r3.code === 0 && /^SKIP/m.test(r3.out) && /skip=1/.test(r3.out)) {
  console.log("SKIP 找不到可用浏览器，反向验证未执行（跳过 ≠ 通过）。");
  console.log("     本机要在 Windows 侧跑：node tools/test-baseline-gate.mjs");
  process.exit(0);
}

const actual = Number((/^SUMMARY cases=(\d+)/m.exec(r3.out) || [])[1] || 0);
check("基准 1 < 实际时 e2e 正常通过（对照：闸门不误伤）", r3.code === 0, "exit=" + r3.code);
check("探针跑出了真实的断言数", Number.isInteger(actual) && actual > 1, "cases=" + actual);
check("日志里出现 HINT 抬基准提示", /^HINT cases=\d+ gate=\d+ action=raise/m.test(r3.out));
check("提示里给出了可照做的命令（--raise N）", /check-baseline\.mjs --raise \d+/.test(r3.out));
check("高于基准时**没有**自动改写基准文件（只提示不改）",
  sha(low) === lowHashBefore, "文件内容变了：自动抬闸门是禁止的");

/* ==================== ① 基准远高于实际：必须红 ==================== */
const high = writeBaseline("high.json", 999);
const r1 = runE2E(high);
check("基准 999 > 实际 " + actual + " 时 e2e 非 0 退出", r1.code !== 0, "exit=" + r1.code);
check("日志里有闸门行的 FAIL（红线可见，不是静默失败）",
  /FAIL\s+断言数\s*\d+\s*>=/.test(r1.out), "未找到 FAIL 闸门行");
check("日志里 SUMMARY 的 verdict=fail", /verdict=fail/.test(r1.out));

/* ==================== ② 边界：只差一条也要红 ==================== */
const off = writeBaseline("offbyone.json", actual + 1);
const r2 = runE2E(off);
check("基准 = 实际+1 时同样非 0 退出（差一条也拦住）", r2.code !== 0, "exit=" + r2.code);

/* ==================== 真基准必须毫发无损 ==================== */
check("仓库里的 " + BASELINE_REL + " 全程未被改动", sha(realBaseline) === realHashBefore);

console.log(bad === 0
  ? "\nALL PASS（低于基准红灯、高于基准只提示不改，两个方向都验证过）"
  : "\nFAILURES: " + bad);
process.exit(bad === 0 ? 0 : 1);
