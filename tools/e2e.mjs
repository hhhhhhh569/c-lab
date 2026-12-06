/*
 * E2E（Playwright）。
 *
 * 默认跑仓库根目录那份自包含 index.html，用 file:// 打开 —— 也就是用户
 * 「双击打开」的真实场景。验证一条完整链路：
 *   打开页面 → 答题 → 看到解析 → 刷新后进度还在
 * 外加 P3 的三个新面板与键盘无障碍。
 *
 * 浏览器来源按顺序尝试：
 *   1) CLAB_BROWSER 环境变量指定的可执行文件；
 *   2) 本机已装的 Edge / Chrome（Windows 上最省事，不用下载浏览器）；
 *   3) 装了完整版 playwright 时，用它自带的 chromium（CI 用这条）。
 * 三条都没有就打印 SKIP 并以 0 退出（这种环境跳过 E2E 不算失败）。
 *
 * 用法：node tools/e2e.mjs
 * 依赖：playwright-core（本机浏览器）或 playwright（自带 chromium）。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PAGE = "file:///" + path.join(root, "index.html").replace(/\\/g, "/");

const LOCAL_BROWSERS = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"
];

/** 决定用哪个浏览器；返回 {executablePath} 或 {playwright} 或 null。 */
async function resolveBrowser() {
  if (process.env.CLAB_BROWSER && fs.existsSync(process.env.CLAB_BROWSER)) {
    return { executablePath: process.env.CLAB_BROWSER };
  }
  const local = LOCAL_BROWSERS.find((p) => fs.existsSync(p));
  if (local) return { executablePath: local };

  // 有完整版 playwright（含浏览器下载能力）时用它自带的 chromium
  try {
    const bundled = await import("playwright");
    return { playwright: bundled.chromium };
  } catch {
    return null;
  }
}

const choice = await resolveBrowser();
if (!choice) {
  // CLAB_REQUIRE_E2E=1 时不允许跳过（CI 里用），避免「浏览器没装好 → 静默跳过 → 假绿」
  if (process.env.CLAB_REQUIRE_E2E === "1") {
    console.log("FAIL 要求跑 E2E（CLAB_REQUIRE_E2E=1），但找不到任何可用浏览器");
    process.exit(1);
  }
  console.log("SKIP 找不到可用浏览器（本机 Edge/Chrome 与 playwright 自带 chromium 都没有），跳过 E2E");
  process.exit(0);
}

let fail = 0;
const ok = (label, cond, extra) => {
  if (cond) console.log("OK   " + label);
  else { console.log("FAIL " + label + (extra ? "  —— " + extra : "")); fail++; }
};
const eq = (label, got, want) => ok(label, JSON.stringify(got) === JSON.stringify(want),
  "得到 " + JSON.stringify(got) + "，期望 " + JSON.stringify(want));

const browser = choice.playwright
  ? await choice.playwright.launch({ headless: true })
  : await chromium.launch({ executablePath: choice.executablePath, headless: true });
const ctx = await browser.newContext();
const page = await ctx.newPage();

/* 页面里的 JS 报错都要抓出来：静默失败最难查 */
const pageErrors = [];
page.on("pageerror", (e) => pageErrors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error") pageErrors.push(m.text()); });

try {
  /* ---------- 1. 打开页面（file://，等同双击） ---------- */
  await page.goto(PAGE);
  eq("标题正确", await page.title(), "C Lab · C 语言与数据结构练习台");
  eq("自测渲染出 10 道题", await page.locator(".qbox").count(), 10);
  eq("每道题 4 个选项，共 40 个", await page.locator(".opt").count(), 40);
  ok("进度条已初始化（分母非空）", (await page.locator("#mTotal").textContent()) === "48",
    await page.locator("#mTotal").textContent());

  /* ---------- 2. 答题 → 看解析 ---------- */
  await page.locator('.tab[data-panel="quiz"]').click();
  /*
   * 先清空进度，保证「错题本计数」这一步有确定的预期：
   * 第 3 个选项不是答案时一定 +1，是答案时保持 0。
   * 这里不做「猜哪个是答案」的事——E2E 验的是链路通不通，不是答案对不对。
   */
  await page.evaluate(() => window.localStorage.removeItem("clab.v1"));
  await page.reload();
  await page.locator('.tab[data-panel="quiz"]').click();

  const firstBox = page.locator(".qbox").first();
  await firstBox.locator(".opt").nth(2).click();
  ok("答题后解析展开", await firstBox.locator(".explain.show").count() > 0);
  eq("答题后选项被禁用", await firstBox.locator(".opt[disabled]").count(), 4);
  ok("答题后显示「其它选项为什么不对」", await firstBox.locator(".whynot.show").count() > 0);
  ok("whyNot 里有 3 条理由", await firstBox.locator(".whynot li").count() === 3);
  eq("进度已推进 1 题", await page.locator("#qDone").textContent(), "1");

  const wrongAfterOne = Number(await page.locator("#qWrongN").textContent());
  ok("错题本计数与答题结果一致（0 或 1）", wrongAfterOne === 0 || wrongAfterOne === 1,
    String(wrongAfterOne));

  /* ---------- 3. 刷新后进度还在 ---------- */
  await page.reload();
  await page.locator('.tab[data-panel="quiz"]').click();
  const storedWrong = await page.evaluate(() => {
    const raw = window.localStorage.getItem("clab.v1");
    return raw ? JSON.parse(raw) : null;
  });
  ok("刷新后 localStorage 里仍存着进度", storedWrong !== null && Array.isArray(storedWrong.wrong),
    JSON.stringify(storedWrong));
  eq("刷新后错题本计数保留", await page.locator("#qWrongN").textContent(), String(wrongAfterOne));

  /* ---------- 4. 键盘无障碍：1/2/3/4 + Enter ---------- */
  await page.evaluate(() => {
    // 回到全部题目，保证第 1 题未作答
    window.localStorage.setItem("clab.v1", JSON.stringify({ wrong: [], mastered: [] }));
  });
  await page.reload();
  await page.locator('.tab[data-panel="quiz"]').click();
  await page.locator("body").press("1");
  ok("按 1 后第一个选项被高亮", await page.locator(".opt.kb-sel").count() === 1);
  await page.locator("body").press("Enter");
  eq("按 Enter 后该题被作答", await page.locator(".qbox").first().locator(".opt[disabled]").count(), 4);

  /* ---------- 5. P3：排序动画 ---------- */
  await page.locator('.tab[data-panel="sort"]').click();
  ok("排序面板渲染出柱子", await page.locator("#sortBars .bar").count() > 0);
  const f0 = await page.locator("#sortFrameN").textContent();
  ok("排序录到了多帧", Number(f0) > 1, f0);
  await page.locator("#sStepNext").click();
  ok("单步后帧信息更新", (await page.locator("#sortStepInfo").textContent()).includes("/"));
  await page.locator("#sortBenchRun").click();
  eq("六个算法对比表有 6 行", await page.locator("#sortBench tbody tr").count(), 6);

  /* ---------- 6. P3：树遍历 ---------- */
  await page.locator('.tab[data-panel="tree"]').click();
  eq("画出 7 个结点", await page.locator(".tnode").count(), 7);
  await page.locator("#treeOrder").selectOption("in");
  /*
   * 用「点到底」而不是等定时器：中序有 21 步，自动播放每步 420ms 需要近 9 秒，
   * 固定 sleep 很容易不够（第一次就只走到第 4 个结点）。点 N 次是确定性的。
   * 每次点完都读一下步数，避免多点。
   */
  for (let i = 0; i < 30; i++) {
    const info = await page.locator("#treeStepInfo").textContent();
    const m = info.match(/第 (\d+) \/ (\d+) 步/);
    if (m && Number(m[1]) >= Number(m[2])) break;
    await page.locator("#tStepNext").click();
  }
  const seqText = await page.locator("#treeSeq").textContent();
  ok("中序走完后得到升序序列", seqText.includes("20") && seqText.includes("80"), seqText);
  const seqNums = seqText.split("→").map((s) => s.trim()).filter(Boolean).map(Number);
  eq("中序访问了全部 7 个结点", seqNums.length, 7);
  ok("中序序列严格升序", seqNums.every((v, i) => i === 0 || seqNums[i - 1] < v),
    JSON.stringify(seqNums));

  /* ---------- 7. P3：改错练习 ---------- */
  await page.locator('.tab[data-panel="debug"]').click();
  ok("改错题的行渲染出来了", await page.locator("#dbgLines .cline").count() > 0);
  ok("每行都是 button（键盘可达）",
    await page.locator("#dbgLines button.cline").count() === await page.locator("#dbgLines .cline").count());
  await page.locator("#dbgLines .cline").nth(2).click();
  ok("点行能选中", await page.locator("#dbgLines .cline.picked").count() === 1);
  await page.locator("#dbgSubmit").click();
  ok("提交后有判定结果", (await page.locator("#dbgResult").textContent()).length > 0);

  /* ---------- 8. P3：C 陷阱 ---------- */
  await page.locator('.tab[data-panel="traps"]').click();
  eq("8 条陷阱都渲染了", await page.locator("#trapList .pit").count(), 8);
  await page.locator("#trapList .pit").first().locator(".pit-head").click();
  ok("点标题能展开", await page.locator("#trapList .pit").first().evaluate(
    (n) => n.classList.contains("open")));

  /* ---------- 9. 全站搜索能命中新内容 ---------- */
  await page.locator("#searchInput").fill("整数溢出");
  await page.waitForTimeout(300);
  ok("搜索能命中 C 陷阱", await page.locator("#searchHits .hit").count() > 0);

  /* ---------- 10. 没有页面级 JS 错误 ---------- */
  eq("没有未捕获的页面错误", pageErrors, []);
} catch (e) {
  ok("E2E 执行未抛异常", false, String(e && e.message));
} finally {
  await browser.close();
}

console.log(fail === 0 ? "\nALL PASS" : "\nFAILURES: " + fail);
process.exit(fail === 0 ? 0 : 1);
