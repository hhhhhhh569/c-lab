/*
 * 机器可读的汇总行：纯函数，**只产出 ASCII**。
 *
 * 为什么需要它（真实踩过）：CI 日志里的逐条用例名是中文，一旦落盘环节
 * 按 ANSI 回写，中文变成「合法乱码」——U+FFFD 计数仍是 0，中文却一条都
 * 匹配不上，于是「没跑这些断言」和「抓取层把中文转坏了」在证据上无法区分。
 * 这一行只有 ASCII 数字与固定键名，任何编码往返都不会失真，可作锚点。
 *
 * 放在 tools/ 而不是 app/core/：它只服务测试与日志核对，不被页面 import。
 * 若放进 app/core/ 就会被 tools/fingerprint.mjs 算进「参与构建的源」，
 * 于是改这一行会触发「产物指纹不一致」的红灯——而 index.html 其实不受影响，
 * 那是假红。测试基础设施不该参与产物指纹。
 *
 * 固定格式（键序固定，便于 grep/sed/正则直接取）：
 *   SUMMARY cases=<n> fail=<n> skip=<n> gate=<n> verdict=<pass|fail|skip>
 */

/** 允许的 verdict 取值。故意用窄集合：拼错 verdict 会让下游判断静默走错分支。 */
export const VERDICTS = ["pass", "fail", "skip"];

/** 固定键序。对外承诺的一部分：同一组数字永远得到同一字符串。 */
export const SUMMARY_KEYS = ["cases", "fail", "skip", "gate"];

const int = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
};

/**
 * 生成汇总行。
 * @param {{cases?:number, fail?:number, skip?:number, gate?:number, verdict?:string}} o
 *   verdict 省略时按 fail>0 推导；显式给 "skip" 用于「根本没跑」的场合。
 * @returns {string} 纯 ASCII 一行
 */
export function formatSummary(o) {
  const s = o || {};
  const fail = int(s.fail);
  const skip = int(s.skip);
  let verdict = s.verdict;
  if (VERDICTS.indexOf(verdict) === -1) verdict = fail > 0 ? "fail" : "pass";
  return "SUMMARY cases=" + int(s.cases) +
    " fail=" + fail +
    " skip=" + skip +
    " gate=" + int(s.gate) +
    " verdict=" + verdict;
}

/**
 * 解析汇总行。只认**严格**格式：多一个键、少一个键、键序不对、出现非 ASCII，
 * 一律返回 null——宁可判「这行不可信」，也不要宽松匹配出半个结论。
 *
 * @param {string} line 单行文本
 * @returns {{cases:number, fail:number, skip:number, gate:number, verdict:string}|null}
 */
export function parseSummary(line) {
  if (typeof line !== "string") return null;
  const s = line.trim();
  // 只允许 ASCII 可见字符：这一行的意义就是「编码无关」，混进非 ASCII 就失去意义
  if (!/^[\x20-\x7e]+$/.test(s)) return null;
  const m = /^SUMMARY cases=(\d+) fail=(\d+) skip=(\d+) gate=(\d+) verdict=(pass|fail|skip)$/.exec(s);
  if (!m) return null;
  return {
    cases: Number(m[1]),
    fail: Number(m[2]),
    skip: Number(m[3]),
    gate: Number(m[4]),
    verdict: m[5]
  };
}

/**
 * 去掉日志行前面的可选时间戳前缀。
 *
 * 为什么需要：GitHub Actions 会给**每一行**日志加上 ISO 时间戳前缀，
 * 例如 `2026-12-06T13:54:59.8138295Z        SUMMARY cases=86 ...`。
 * 不去掉它就解析不出来——而「在 CI 日志里也能解析」正是这个锚点存在的理由，
 * 所以这一步必须在读取端做，而不是要求写出去的那行贴左。
 *
 * 只认 ISO-8601 形态（带 T、可选小数秒、末尾 Z 或 ±hh:mm）：
 * 这是日志系统的事实格式，比「去掉第一个空格前的所有内容」更不容易误伤。
 */
export function stripLogPrefix(line) {
  if (typeof line !== "string") return "";
  return line.replace(
    /^\s*\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})\s+?/,
    ""
  );
}

/**
 * 从多行文本里取出汇总行（按行找，只取最后一条）。
 * 用途：从已经落盘的日志里把锚点捞出来，不依赖任何中文用例名。
 * @returns {{cases:number, fail:number, skip:number, gate:number, verdict:string}|null}
 */
export function findSummary(text) {
  if (typeof text !== "string") return null;
  const lines = text.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const p = parseSummary(stripLogPrefix(lines[i]));
    if (p) return p;
  }
  return null;
}
