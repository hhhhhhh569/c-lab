/*
 * 反向验证 check-baseline.mjs 的守卫：把基准改低、history 改乱，
 * 逐条确认它真的会红；最后恢复原文件。
 * 关键在于「闸门本身不能是摆设」——一个永远绿的守卫等于没有。
 *
 * 用 --file 指向临时基准文件，而不是就地改写仓库里那份真基准：
 * 「为了验证守卫而先把真基准改坏再恢复」在进程被杀时会留下坏文件，
 * 而且并发的 verify 可能正好读到中间态。临时的坏文件则彼此隔离。
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { BASELINE_REL } from "./baseline.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const realFile = path.join(root, BASELINE_REL);
const orig = fs.readFileSync(realFile, "utf8");
const tmpDir = path.join(root, "_neg");
fs.mkdirSync(tmpDir, { recursive: true });
const probe = path.join(tmpDir, "guard-baseline.json");

let bad = 0;
const run = (file) => {
  try {
    execFileSync(process.execPath,
      [path.join(root, "tools", "check-baseline.mjs"), "--file", file],
      { cwd: root, stdio: "pipe" });
    return 0;
  } catch (e) {
    return e.status === undefined ? 1 : e.status;
  }
};

const cases = [
  {
    name: "把 minCases 调到历史最高以下（必须红）",
    mutate: (j) => { j.minCases = 10; }
  },
  {
    name: "minCases 与 history 末条不一致（必须红）",
    mutate: (j) => { j.minCases = 200; }
  },
  {
    name: "history 的 minCases 不是单调不减（必须红）",
    mutate: (j) => {
      j.history = [
        { date: "2026-12-01", minCases: 100 },
        { date: "2026-12-02", minCases: 50 }
      ];
      j.minCases = 50;
    }
  },
  {
    name: "minCases 不是正整数（必须红）",
    mutate: (j) => { j.minCases = "abc"; }
  },
  {
    name: "minE2ECases 与 minCases 打架（必须红）",
    mutate: (j) => { j.minE2ECases = 60; }
  }
];

for (const c of cases) {
  const j = JSON.parse(orig);
  c.mutate(j);
  fs.writeFileSync(probe, JSON.stringify(j, null, 2) + "\n", "utf8");
  const code = run(probe);
  if (code !== 0) console.log("OK   " + c.name + "  —— exit=" + code + "，期望非 0");
  else { console.log("FAIL " + c.name + "  —— 没拦住，exit=0"); bad++; }
}

/* --raise 只能往上：给低了必须拒绝 */
const raiseLow = () => {
  try {
    execFileSync(process.execPath,
      [path.join(root, "tools", "check-baseline.mjs"), "--file", probe, "--raise", "5"],
      { cwd: root, stdio: "pipe" });
    return 0;
  } catch (e) {
    return e.status === undefined ? 1 : e.status;
  }
};
fs.writeFileSync(probe, orig, "utf8");
if (raiseLow() !== 0) console.log("OK   --raise 给低于基准的值被拒绝（只升不降）");
else { console.log("FAIL --raise 5 竟然通过了，只升不降被破坏"); bad++; }

/* 对照组：正常基准 + 恢复后必须重新变绿，否则说明守卫把正常基准也判错了 */
fs.writeFileSync(probe, orig, "utf8");
const code = run(probe);
if (code === 0) console.log("OK   正常基准重新通过（对照组）");
else { console.log("FAIL 正常基准仍被判红，exit=" + code); bad++; }

/* 真基准必须毫发无损 */
if (fs.readFileSync(realFile, "utf8") === orig) console.log("OK   仓库里的基准文件全程未被改动");
else { console.log("FAIL 仓库里的基准文件被改动了"); bad++; }

console.log(bad === 0 ? "\nALL PASS（每条反向用例都按预期判定）" : "\nFAILURES: " + bad);
process.exit(bad === 0 ? 0 : 1);
