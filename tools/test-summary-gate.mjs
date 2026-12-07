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
  },
  {
    /*
     * CI 日志的真实形态：每行前面有 ISO 时间戳。
     * 若不剥前缀就解析不出来，锚点在它唯一的用武之地（CI 日志）里失效，
     * 而本地直跑却是绿的——这种「只在 CI 坏」的分歧最难查，必须锁住。
     */
    name: "带 CI 时间戳前缀的日志（对照组，必须绿）",
    body: [
      "2026-12-06T13:54:59.8137674Z        " + goodLine,
      "2026-12-06T13:54:59.8137894Z        ALL PASS",
      "2026-12-06T13:54:59.8138295Z        SUMMARY cases=86 fail=0 skip=0 gate=70 verdict=pass"
    ].join("\n"),
    exit: 0,
    wantFail: false
  },
  {
    name: "带时间戳但 cases 与闸门行差 1（必须红）",
    body: [
      "2026-12-06T13:54:59.8137674Z        " + goodLine,
      "2026-12-06T13:54:59.8138295Z        SUMMARY cases=85 fail=0 skip=0 gate=70 verdict=pass"
    ].join("\n"),
    exit: 0,
    wantFail: true
  },
  {
    /* 本机（WSL）必然跳过：没有闸门行，但这不是失败，不能因此红灯。 */
    name: "跳过分支（无闸门行、verdict=skip，必须绿）",
    body: [
      "SKIP 找不到可用浏览器，跳过 E2E",
      "SUMMARY cases=0 fail=0 skip=1 gate=70 verdict=skip"
    ].join("\n"),
    exit: 0,
    wantFail: false
  },
  {
    name: "跳过却报 skip=0（伪装成跑过，必须红）",
    body: [
      "SKIP 找不到可用浏览器",
      "SUMMARY cases=0 fail=0 skip=0 gate=70 verdict=skip"
    ].join("\n"),
    exit: 0,
    wantFail: true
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
