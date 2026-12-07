/*
 * 基准守卫：e2e-baseline.json 的 minCases 只能升不能降。
 *
 * 为什么需要它：`minCases` 是「断言数下界」，它唯一的敌人就是被人往下调。
 * 一旦有人为了让红灯变绿而改成 10，闸门就成了摆设，而 diff 里只是
 * 一个数字改动，review 时极易漏过。所以把「不得低于历史最高」做成硬校验。
 *
 * 用法：
 *   node tools/check-baseline.mjs            —— 校验（verify.sh 里跑这个）
 *   node tools/check-baseline.mjs --raise N  —— 把 minCases 提到 N 并追加历史
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const file = path.join(root, "e2e-baseline.json");

let fail = 0;
const ok = (label, cond, extra) => {
  if (cond) console.log("OK   " + label);
  else { console.log("FAIL " + label + (extra ? "  —— " + extra : "")); fail++; }
};

let j;
try {
  j = JSON.parse(fs.readFileSync(file, "utf8"));
} catch (e) {
  console.log("FAIL 读不到或解析不了 e2e-baseline.json：" + e.message);
  process.exit(1);
}

const cur = j.minCases;
ok("minCases 是正整数", Number.isInteger(cur) && cur > 0, String(cur));

const history = Array.isArray(j.history) ? j.history : [];
ok("history 是数组且不为空", history.length > 0, String(history.length));

const histMax = history.reduce(
  (m, h) => (Number.isInteger(h.minCases) && h.minCases > m ? h.minCases : m), 0);
ok("minCases 不低于历史最高值（只升不降）", cur >= histMax,
  "当前 " + cur + "，历史最高 " + histMax);

const last = history[history.length - 1];
ok("history 末条与当前 minCases 一致（改基准时要同时留痕）",
  last && last.minCases === cur, "末条 " + (last && last.minCases) + "，当前 " + cur);

ok("history 的 minCases 单调不减",
  history.every((h, i) => i === 0 || !Number.isInteger(h.minCases) ||
    h.minCases >= history[i - 1].minCases),
  JSON.stringify(history.map((h) => h.minCases)));

/* --raise：只允许往上调 */
const ri = process.argv.indexOf("--raise");
if (ri !== -1) {
  const n = parseInt(process.argv[ri + 1], 10);
  if (!Number.isInteger(n) || n <= 0) {
    console.log("FAIL --raise 需要一个正整数");
    process.exit(1);
  }
  if (n < cur) {
    console.log("FAIL 不允许把基准从 " + cur + " 降到 " + n + "（只升不降）");
    process.exit(1);
  }
  j.minCases = n;
  j.minE2ECases = n;
  j.updatedAt = new Date().toISOString().slice(0, 10);
  j.history.push({ date: j.updatedAt, minCases: n, note: "check-baseline --raise" });
  fs.writeFileSync(file, JSON.stringify(j, null, 2) + "\n", "utf8");
  console.log("已把 minCases 提到 " + n + " 并追加历史");
}

console.log(fail === 0 ? "\nALL PASS" : "\nFAILURES: " + fail);
process.exit(fail === 0 ? 0 : 1);
