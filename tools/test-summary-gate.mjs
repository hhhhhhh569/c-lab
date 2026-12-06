/*
 * 反向验证 check-summary.mjs 与 verify.sh 的交叉校验真的会红。
 * 构造几份故意损坏的日志，逐条确认退出码为 1。
 * 这是「闸门必须反向验证过」这条纪律的落地——否则校验器本身可能是摆设。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmpDir = path.join(root, "_neg");
fs.mkdirSync(tmpDir, { recursive: true });

const goodLine = "OK   断言数 86 >=" + " 70（防止空跑）";
const cases = [
  {
    name: "缺 SUMMARY 行",
    body: [goodLine, "ALL PASS"].join("\n"),
    exit: 0,
    wantFail: true
  },
  {
    name: "SUMMARY 里混入中文（编码无关性被破坏）",
    body: [goodLine, "SUMMARY cases=86 fail=0 skip=0 gate=70 verdict=pass 注", "ALL PASS"].join("\n"),
    exit: 0,
    wantFail: true
  },
  {
    name: "cases 与闸门行差 1（拿了错的快照）",
    body: [goodLine, "SUMMARY cases=87 fail=0 skip=0 gate=70 verdict=pass", "ALL PASS"].join("\n"),
    exit: 0,
    wantFail: true
  },
  {
    name: "退出码 0 但 verdict=fail（自相矛盾）",
    body: [goodLine, "SUMMARY cases=86 fail=1 skip=0 gate=70 verdict=fail", "FAILURES: 1"].join("\n"),
    exit: 0,
    wantFail: true
  },
  {
    name: "退出码非 0 但 verdict=pass（自相矛盾）",
    body: [goodLine, "SUMMARY cases=86 fail=0 skip=0 gate=70 verdict=pass", "ALL PASS"].join("\n"),
    exit: 1,
    wantFail: true
  },
  {
    name: "正常日志（对照组，必须绿）",
    body: [goodLine, "SUMMARY cases=86 fail=0 skip=0 gate=70 verdict=pass", "ALL PASS"].join("\n"),
    exit: 0,
    wantFail: false
  }
];

let bad = 0;
cases.forEach((c, i) => {
  const p = path.join(tmpDir, "log" + i + ".txt");
  fs.writeFileSync(p, c.body + "\n", "utf8");
  let code = 0;
  let out = "";
  try {
    out = execFileSync(process.execPath, [path.join(root, "tools", "check-summary.mjs"), p, String(c.exit)], {
      encoding: "utf8"
    });
  } catch (e) {
    code = e.status === undefined ? 1 : e.status;
    out = String(e.stdout || "") + String(e.stderr || "");
  }
  const failed = code !== 0;
  const good = failed === c.wantFail;
  if (!good) bad++;
  console.log((good ? "OK   " : "FAIL ") + c.name +
    "  —— exit=" + code + "，期望" + (c.wantFail ? "非 0" : "0"));
});

fs.rmSync(tmpDir, { recursive: true, force: true });
console.log(bad === 0 ? "\nALL PASS（每个反向用例都按预期判定）" : "\nFAILURES: " + bad);
process.exit(bad === 0 ? 0 : 1);
