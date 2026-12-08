/*
 * tools/baseline.mjs 的单测：双向比较是「低于红 / 高于只提示」，方向相反，
 * 两个方向都必须被钉住，否则很容易写成「只在低时才红、高了也悄悄红」或者
 * 「高了自动改文件」——后者等于让闸门跟着实现走，再拦不住任何回退。
 *
 * 这里只测纯函数（不启浏览器、不写仓库文件），
 * 真实的红灯/提示行为由 tools/test-baseline-gate.mjs 跑真 E2E 反向验证。
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  readBaseline, judgeOutcome, raiseHint,
  BASELINE_REL, FALLBACK_MIN_CASES, OUTCOMES
} from "../baseline.mjs";

/* ==================== judgeOutcome：三条边界 ==================== */
test("judgeOutcome：实际低于基准 —— 必须失败（唯一的红灯方向）", () => {
  const r = judgeOutcome(119, 120);
  assert.equal(r.status, "below");
  assert.equal(r.fail, true);
  assert.equal(r.hintLine, null, "低于基准时不该出现抬基准的提示");
  assert.equal(r.raiseTo, null);
  // 闸门行必须保持 check-summary.mjs 能解析的形态
  assert.match(r.gateLine, /^断言数 119 >= 120/);
});

test("judgeOutcome：恰好等于基准 —— 通过且不提示", () => {
  const r = judgeOutcome(120, 120);
  assert.equal(r.status, "equal");
  assert.equal(r.fail, false);
  assert.equal(r.hintLine, null);
});

test("judgeOutcome：高于基准 —— 通过 + 提示，不自动改（raiseTo 只是建议）", () => {
  const r = judgeOutcome(124, 120);
  assert.equal(r.status, "above");
  assert.equal(r.fail, false, "高于基准绝不能判失败，否则加断言反而挨红");
  assert.equal(r.raiseTo, 124);
  assert.match(r.hintLine, /^HINT cases=124 gate=120 action=raise$/);
  // 纯 ASCII：CI 日志可 grep，不做 UI 提示用的中文
  assert.ok([...Buffer.from(r.hintLine)].every((b) => b >= 0x20 && b <= 0x7e));
});

test("judgeOutcome：差一条也要红（边界不是「差不多」）", () => {
  assert.equal(judgeOutcome(119, 120).fail, true);
  assert.equal(judgeOutcome(120, 120).fail, false);
});

test("judgeOutcome：status 取值只在窄集合里，拼错会让下游静默走错分支", () => {
  for (const [a, m] of [[1, 2], [2, 2], [3, 2]]) {
    assert.ok(OUTCOMES.includes(judgeOutcome(a, m).status), "未知 status：" + judgeOutcome(a, m).status);
  }
});

test("judgeOutcome：非法入参退回兜底下界，不静默变成 0（0 等于没有闸门）", () => {
  const r = judgeOutcome(0, "abc");
  assert.equal(r.fail, true);
  assert.match(r.gateLine, new RegExp(">= " + FALLBACK_MIN_CASES));
});

test("raiseHint：只有「高了」才给命令，命令只升不降", () => {
  assert.equal(raiseHint(judgeOutcome(100, 120)), null);
  const h = raiseHint(judgeOutcome(130, 120));
  assert.match(h, /check-baseline\.mjs --raise 130/);
  assert.match(h, /不自动改/);
});

/* ==================== readBaseline：路径与降级 ==================== */
/*
 * 临时目录：优先用系统 TEMP（CI 正常路径）。
 * 受限环境里系统临时目录可能不可写，这时退回仓库内的 _neg/（已 gitignore）。
 * 测试不该因为「TEMP 不可写」而红——那和被测逻辑无关。
 */
const tmpRoot = () => {
  try {
    const probe = fs.mkdtempSync(path.join(os.tmpdir(), "clab-probe-"));
    fs.rmSync(probe, { recursive: true, force: true });
    return os.tmpdir();
  } catch {
    const local = path.join(process.cwd(), "_neg");
    fs.mkdirSync(local, { recursive: true });
    return local;
  }
};
const withTmp = (fn) => {
  const dir = fs.mkdtempSync(path.join(tmpRoot(), "clab-baseline-"));
  try { return fn(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
};

test("readBaseline：正常文件读出 minCases", () => withTmp((dir) => {
  const p = path.join(dir, "b.json");
  fs.writeFileSync(p, JSON.stringify({ minCases: 137 }), "utf8");
  const r = readBaseline(dir, { file: p });
  assert.deepEqual([r.minCases, r.source, r.warning], [137, "file", null]);
}));

test("readBaseline：文件缺失时退回兜底值并给出可读的告警", () => withTmp((dir) => {
  const r = readBaseline(dir, { file: path.join(dir, "nope.json") });
  assert.equal(r.minCases, FALLBACK_MIN_CASES);
  assert.equal(r.source, "fallback");
  assert.match(r.warning, /读不到基准文件/);
}));

test("readBaseline：minCases 非正整数时也退回兜底，不返回 0", () => withTmp((dir) => {
  const p = path.join(dir, "b.json");
  fs.writeFileSync(p, JSON.stringify({ minCases: "abc" }), "utf8");
  const r = readBaseline(dir, { file: p });
  assert.equal(r.minCases, FALLBACK_MIN_CASES);
  assert.match(r.warning, /不是正整数/);
}));

test("readBaseline：默认位置在 tools/ 下，不是仓库根", () => {
  assert.equal(BASELINE_REL, "tools/e2e-baseline.json");
});
