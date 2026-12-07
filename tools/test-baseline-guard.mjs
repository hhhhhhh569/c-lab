/*
 * 反向验证 check-baseline.mjs 的守卫：把基准改低、history 改乱，
 * 逐条确认它真的会红；最后恢复原文件。
 * 关键在于「闸门本身不能是摆设」——一个永远绿的守卫等于没有。
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const file = path.join(root, "e2e-baseline.json");
const orig = fs.readFileSync(file, "utf8");

let bad = 0;
const run = () => {
  try {
    execFileSync(process.execPath, [path.join(root, "tools", "check-baseline.mjs")],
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
  }
];

for (const c of cases) {
  const j = JSON.parse(orig);
  c.mutate(j);
  fs.writeFileSync(file, JSON.stringify(j, null, 2) + "\n", "utf8");
  const code = run();
  const want = 1;
  const okk = code !== 0;
  if (okk) console.log("OK   " + c.name + "  —— exit=" + code + "，期望非 0");
  else { console.log("FAIL " + c.name + "  —— 没拦住，exit=0"); bad++; }
}

/* 恢复后必须重新变绿，否则说明守卫把正常基准也判错了 */
fs.writeFileSync(file, orig, "utf8");
const code = run();
if (code === 0) console.log("OK   恢复原基准后重新通过（对照组）");
else { console.log("FAIL 恢复原基准后仍然红，exit=" + code); bad++; }

console.log(bad === 0 ? "\nALL PASS（每条反向用例都按预期判定）" : "\nFAILURES: " + bad);
process.exit(bad === 0 ? 0 : 1);
