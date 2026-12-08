/*
 * 基准守卫：tools/e2e-baseline.json 的 minCases 只能升不能降。
 *
 * 为什么需要它：`minCases` 是「断言数下界」，它唯一的敌人就是被人往下调。
 * 一旦有人为了让红灯变绿而改成 10，闸门就成了摆设，而 diff 里只是
 * 一个数字改动，review 时极易漏过。所以把「不得低于历史最高」做成硬校验。
 *
 * 为什么基准在 tools/ 而不是仓库根：它只服务测试，和守卫、反向验证脚本
 * 放一起，改基准时能在同一个目录里看到「谁在用它、谁在守它」。
 *
 * 用法：
 *   node tools/check-baseline.mjs            —— 校验（verify.sh 里跑这个）
 *   node tools/check-baseline.mjs --raise N  —— 把 minCases 提到 N 并追加历史
 *   node tools/check-baseline.mjs --file F   —— 校验另一份基准（反向验证用）
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BASELINE_REL, LEGACY_BASELINE_REL } from "./baseline.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/* --file 用于反向验证：拿一份临时的坏基准来跑，不必动真文件。 */
const fi = process.argv.indexOf("--file");
const file = fi !== -1 && process.argv[fi + 1]
  ? path.resolve(process.argv[fi + 1])
  : path.join(root, BASELINE_REL);

let fail = 0;
const ok = (label, cond, extra) => {
  if (cond) console.log("OK   " + label);
  else { console.log("FAIL " + label + (extra ? "  —— " + extra : "")); fail++; }
};

let j;
try {
  j = JSON.parse(fs.readFileSync(file, "utf8"));
} catch (e) {
  console.log("FAIL 读不到或解析不了 " + path.relative(root, file) + "：" + e.message);
  process.exit(1);
}

/* 旧位置还留着副本时会让人不知道哪份生效，直接判红。 */
if (fi === -1 && fs.existsSync(path.join(root, LEGACY_BASELINE_REL))) {
  console.log("FAIL 根目录还有旧位置的 " + LEGACY_BASELINE_REL +
    "，基准已迁到 " + BASELINE_REL + "，只允许留一份");
  fail++;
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

ok("minE2ECases 与 minCases 同步（两个字段是给不同读法用的同一个值）",
  j.minE2ECases === undefined || j.minE2ECases === cur,
  "minE2ECases=" + j.minE2ECases + "，minCases=" + cur);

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
  if (n === cur) {
    console.log("基准已经是 " + cur + "，无需调整");
    console.log("\nALL PASS");
    process.exit(0);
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
