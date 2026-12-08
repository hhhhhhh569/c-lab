/*
 * 断言数基准的读写与判定：**纯函数，不碰浏览器、不写文件**。
 *
 * 为什么单独抽出来：
 *   1) 「基准」有两条边界，方向相反——低于基准要红（有人偷偷删断言），
 *      高于基准只提示、不自动改（功能变多了但基准没跟上）。两条都要能被
 *      断言锁住，而 e2e.mjs 里那段代码要先起浏览器才能跑到，没法单测。
 *   2) 判定必须只有一份实现。曾出现过「闸门在 e2e 里、抬基准在
 *      check-baseline 里、两个数字各写各的」的分歧，最后只能靠人肉对账。
 *
 * 放在 tools/ 而不是 app/core/：那里会被 tools/fingerprint.mjs 算进
 * 「参与构建的源」，改一个提示语就会误报「忘了重建产物」的红灯。
 */
import fs from "node:fs";
import path from "node:path";

/** 基准文件的规范位置（相对仓库根）。 */
export const BASELINE_REL = "tools/e2e-baseline.json";

/** 早期的位置：根目录。只用于给出迁移提示，不再读取。 */
export const LEGACY_BASELINE_REL = "e2e-baseline.json";

/** 文件缺失/损坏时的兜底下界。宁可高估也不要退回 0——0 等于没有闸门。 */
export const FALLBACK_MIN_CASES = 120;

/**
 * 读基准值。
 * @param {string} root 仓库根
 * @param {{file?: string}} [opts] file 可覆盖路径（反向验证用临时基准）
 * @returns {{minCases: number, file: string, source: "file"|"fallback", warning: string|null}}
 */
export function readBaseline(root, opts) {
  const file = (opts && opts.file) || path.join(root, BASELINE_REL);
  try {
    const j = JSON.parse(fs.readFileSync(file, "utf8"));
    if (Number.isInteger(j.minCases) && j.minCases > 0) {
      return { minCases: j.minCases, file, source: "file", warning: null };
    }
    return {
      minCases: FALLBACK_MIN_CASES,
      file,
      source: "fallback",
      warning: "基准文件里 minCases 不是正整数，退回 " + FALLBACK_MIN_CASES
    };
  } catch (e) {
    const moved = path.join(root, LEGACY_BASELINE_REL);
    const hint = fs.existsSync(moved)
      ? "（发现根目录还有旧位置 " + LEGACY_BASELINE_REL + "，基准已迁到 " + BASELINE_REL + "，请只保留一份）"
      : "";
    return {
      minCases: FALLBACK_MIN_CASES,
      file,
      source: "fallback",
      warning: "读不到基准文件 " + file + "（" + e.message + "），退回 " + FALLBACK_MIN_CASES + hint
    };
  }
}

/** 判定结论的三种取值。故意用窄集合：拼错会让下游静默走错分支。 */
export const OUTCOMES = ["below", "equal", "above"];

/**
 * 双向比较：把「实际跑出的断言数」和「基准值」比一次，给出结论。
 *
 *   below  actual <  minCases —— 必须失败（断言被删 / 某步静默空跑）
 *   equal  actual == minCases —— 通过，不提示
 *   above  actual >  minCases —— 通过，但提示抬高基准；**不自动改文件**
 *
 * 「只升不降」是另一条独立的约束（check-baseline.mjs 守），这里只管
 * 一次运行的结果判定，两者不能合并：基准文件本身合法，也可能因为这次
 * 少跑了断言而红灯。
 *
 * @param {number} actual 实际断言数
 * @param {number} minCases 基准值（下界）
 * @returns {{status: "below"|"equal"|"above", fail: boolean,
 *            gateLine: string|null, hintLine: string|null, raiseTo: number|null,
 *            detail: string}}
 */
export function judgeOutcome(actual, minCases) {
  const a = Number.isInteger(actual) && actual >= 0 ? actual : 0;
  const m = Number.isInteger(minCases) && minCases > 0 ? minCases : FALLBACK_MIN_CASES;

  if (a < m) {
    return {
      status: "below",
      fail: true,
      // 保持与 check-summary.mjs 正则 `断言数\s*(\d+)\s*>=` 一致的写法，
      // 改格式会同时弄坏日志交叉校验。
      gateLine: "断言数 " + a + " >= " + m + "（防止空跑或断言被删还报绿）",
      hintLine: null,
      raiseTo: null,
      detail: "实际只有 " + a + " 条，低于基准 " + m
    };
  }
  if (a === m) {
    return {
      status: "equal",
      fail: false,
      gateLine: "断言数 " + a + " >= " + m + "（防止空跑或断言被删还报绿）",
      hintLine: null,
      raiseTo: null,
      detail: "实际 " + a + " 条，正好等于基准"
    };
  }
  return {
    status: "above",
    fail: false,
    gateLine: "断言数 " + a + " >= " + m + "（防止空跑或断言被删还报绿）",
    /*
     * 纯 ASCII 一行：CI 日志里可 grep 到，提示「该抬基准了」。
     * action=raise 明确「要人手动做」，避免有人误以为脚本已经改过了。
     */
    hintLine: "HINT cases=" + a + " gate=" + m + " action=raise",
    raiseTo: a,
    detail: "实际 " + a + " 条，高于基准 " + m + " 条，建议抬高基准（不自动改）"
  };
}

/**
 * 给人看的抬基准提示（中文），只在 status=above 时非空。
 * @param {{raiseTo: number|null}} r judgeOutcome 的返回值
 */
export function raiseHint(r) {
  if (!r || r.raiseTo === null) return null;
  return "提示 实际断言数比基准高，建议抬高但**不自动改**：" +
    "node tools/check-baseline.mjs --raise " + r.raiseTo;
}
