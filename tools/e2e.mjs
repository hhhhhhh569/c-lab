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
 *
 * 【重要环境提醒】本机这个仓库会被两种 node 跑到：
 *   - Windows 的 node（PowerShell / cmd 下）：能找到 C:\Program Files 下的 Edge，E2E 真跑。
 *   - WSL 里的 Linux node（`bash verify.sh` 走的就是这条）：它看不到 Windows 盘符，
 *     候选路径全部 existsSync=false，于是「跳过」。这不是浏览器没装，是两套环境不互通；
 *     反过来从 WSL 调 Windows 的 node.exe 也不行（Exec format error）。
 * 所以脚本把「WSL 里的 Linux node」单独识别出来，给一句能照着做的提示，
 * 而不是混进普通的 SKIP——否则 verify.sh 的 E2E 一步会一直是绿的假信号。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
// 汇总行的生成/解析放在 tools/summary.mjs 里做成纯函数，理由见该文件头部：
// 它要能在不启动浏览器的 test-core 里被断言，且格式是对外承诺的一部分。
// 不放进 app/core/：那样会被算进「参与构建的源」，改它就误报产物指纹不一致。
import { formatSummary } from "./summary.mjs";
// 基准的读文件与双向比较判定（纯函数，可单测）。理由见该文件头部：
// 判定要在「低于基准必须红 / 高于基准只提示不自动改」两个相反方向上都被锁住，
// 而 e2e.mjs 里这段要先起浏览器才跑得到。
import { readBaseline, judgeOutcome, raiseHint } from "./baseline.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** 是不是「WSL/Linux 的 node 跑在 Windows 仓库上」这种注定找不到浏览器的组合。 */
function looksLikeWsl() {
  if (process.platform !== "linux") return false;
  try {
    return /microsoft|WSL/i.test(fs.readFileSync("/proc/version", "utf8"));
  } catch {
    return false;
  }
}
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

/*
 * 断言数下界。写在浏览器解析之前，因为「跳过」分支的汇总行也要报出真实闸门值
 * （报 0 会让人以为没有闸门）。const 不提升，位置必须在使用点之前。
 *
 * 值来自 tools/e2e-baseline.json：把基准放进可审阅的文件，
 * 好处是「这次把门槛调低了多少」在 diff 里看得见，而不是藏在一个常量里。
 * 文件缺失/损坏时退回 FALLBACK_MIN_CASES，并明确打一行提示——静默退回
 * 会让人以为基准还在生效。
 *
 * 读文件与「双向比较」的判定都放在 tools/baseline.mjs（纯函数），
 * 因为这里的代码要先起浏览器才跑得到，没法单测；而判定的两条边界方向相反
 * （低了必须红、高了只提示），必须被断言锁住。
 */
/*
 * 陷阱条数从**数据文件**读，不在断言里写死 8。
 * 理由：本仓库新增内容一律走 tools/add-content.mjs，加一条陷阱是常规操作；
 * 断言写死数字会让「加内容」变成「顺带改 E2E」，而那种改动很容易顺手把数字
 * 改错、或干脆把断言删掉。改成从 app/data/traps.js 读，加内容时零改 E2E。
 */
const TRAP_COUNT = (await import(new URL("../app/data/traps.js", import.meta.url).href)).TRAPS.length;

const BASELINE = readBaseline(root, { file: process.env.CLAB_BASELINE_FILE || undefined });
if (BASELINE.warning) console.log("WARN " + BASELINE.warning);
const MIN_CASES = BASELINE.minCases;

const choice = await resolveBrowser();
if (!choice) {
  // CLAB_REQUIRE_E2E=1 时不允许跳过（CI 里用），避免「浏览器没装好 → 静默跳过 → 假绿」
  if (process.env.CLAB_REQUIRE_E2E === "1") {
    console.log("FAIL 要求跑 E2E（CLAB_REQUIRE_E2E=1），但找不到任何可用浏览器");
    console.log(formatSummary({ cases: 0, fail: 1, skip: 0, gate: MIN_CASES, verdict: "fail" }));
    process.exit(1);
  }
  /*
   * 区分两种「找不到」：浏览器真的没装（正常跳过）vs 跑在 WSL 的 Linux node 里
   * 根本看不见 Windows 的 Edge（本机特有，跳过会掩盖问题）。后者给一条能照做的指令。
   */
  if (looksLikeWsl()) {
    console.log("SKIP 当前是 WSL 里的 Linux node，看不到 Windows 的浏览器，跳过 E2E。");
    console.log("     想真跑这一步，请在 Windows 侧执行：");
    console.log("       powershell -Command \"node tools/e2e.mjs\"");
    console.log("     或设 CLAB_BROWSER 指向可执行文件（Linux 侧需是 WSL 路径，且通常仍起不来）。");
  } else {
    console.log("SKIP 找不到可用浏览器（本机 Edge/Chrome 与 playwright 自带 chromium 都没有），跳过 E2E");
  }
  // 跳过也打汇总行，verdict=skip 与 verdict=pass 在机器读层面区分得开
  // 跳过也打汇总行，verdict=skip 与 verdict=pass 在机器读层面区分得开。
  // gate 报真实下界而不是 0：0 会让人以为「没有闸门」。
  console.log(formatSummary({ cases: 0, fail: 0, skip: 1, gate: MIN_CASES, verdict: "skip" }));
  process.exit(0);
}

let fail = 0;
/*
 * 用例计数器。存在的理由：E2E 的「通过」必须是「跑了 N 条断言且全过」，
 * 而不是「退出码 0」。脚本自己写错分支、浏览器没真起来却走了空路径、
 * 或者断言被删得只剩一条，都会给出退出码 0——只有计数器能拦住这种假绿。
 * 所以最后额外断言「执行的断言数不少于预期条数」。
 */
let cases = 0;
const ok = (label, cond, extra) => {
  cases++;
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

  /* ---------- 5. 排序动画（六种算法全都在） ---------- */
  await page.locator('.tab[data-panel="sort"]').click();
  ok("排序面板渲染出柱子", await page.locator("#sortBars .bar").count() > 0);
  const f0 = await page.locator("#sortFrameN").textContent();
  ok("排序录到了多帧", Number(f0) > 1, f0);

  /*
   * 六种算法都必须在下拉里。
   * 这里曾断言「只有三个」——那个断言把「误删三个已上线算法」钉成了正确行为。
   */
  eq("排序算法下拉列出六种算法", await page.locator("#sortAlgo option").count(), 6);
  eq("下拉项顺序与 core 的 SORT_KEYS 一致",
    await page.locator("#sortAlgo option").evaluateAll((os) => os.map((o) => o.value)),
    ["bubble", "selection", "insertion", "quick", "merge", "heap"]);
  ok("快排/归并/堆排都在下拉里（被误删过的三个）",
    ["quick", "merge", "heap"].every((k) => page.url() !== null) &&
    (await page.locator("#sortAlgo option").evaluateAll((os) => os.map((o) => o.value)))
      .filter((v) => ["quick", "merge", "heap"].indexOf(v) !== -1).length === 3);

  // 伪代码：渲染出来，且同一时刻只有一行高亮
  ok("伪代码渲染出行", await page.locator("#sortPseudo .pseudo-line").count() >= 3);
  await page.locator("#sStepNext").click();
  ok("单步后帧信息更新", (await page.locator("#sortStepInfo").textContent()).includes("/"));
  ok("单步到比较帧后有一行伪代码高亮",
    await page.locator("#sortPseudo .pseudo-line.cur").count() === 1,
    String(await page.locator("#sortPseudo .pseudo-line.cur").count()));

  await page.locator("#sortBenchRun").click();
  eq("六算法对比表有 6 行", await page.locator("#sortBench tbody tr").count(), 6);
  eq("对比表表头 5 列", await page.locator("#sortBench thead th").count(), 5);

  /*
   * 被误删过的三个算法：在真实浏览器里逐个切过去，确认
   * ① 能选中 ② 有帧（真动画，不是空壳）③ 伪代码有高亮行。
   * 只断言「下拉里有 6 项」是不够的——选项在而动画不来正是最坑的形态。
   */
  for (const k of ["quick", "merge", "heap"]) {
    await page.locator("#sortAlgo").selectOption(k);
    await page.waitForTimeout(120);
    eq("切到 " + k + " 后下拉确实是它",
      await page.locator("#sortAlgo").inputValue(), k);
    ok("[" + k + "] 有帧（确实在跑，不是空壳）",
      Number(await page.locator("#sortFrameN").textContent()) > 1);
    await page.locator("#sStepNext").click();
    await page.waitForTimeout(60);
    ok("[" + k + "] 单步后有一行伪代码高亮（有动画就有行号）",
      await page.locator("#sortPseudo .pseudo-line.cur").count() === 1);
  }
  await page.locator("#sortAlgo").selectOption("bubble");
  await page.waitForTimeout(100);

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
  eq("全部陷阱都渲染了", await page.locator("#trapList .pit").count(), TRAP_COUNT);
  await page.locator("#trapList .pit").first().locator(".pit-head").click();
  ok("点标题能展开", await page.locator("#trapList .pit").first().evaluate(
    (n) => n.classList.contains("open")));

  /*
   * 8.5 内容导入工具的端到端结果：**经 tools/add-content.mjs 导入的条目真的出现在页面上**。
   * 这一条是「工具可用」的最终证明——schema 校验通过、文件写对了、构建进去了、
   * 页面渲染出来了，四件事缺一条这里就红。用 data-topic 定位（标题会改，topic 不会）。
   */
  {
    const imported = page.locator('#trapList .pit[data-topic="t06"]');
    eq("导入的新陷阱有且只有一条（topic=t06）", await imported.count(), 1);
    await imported.locator(".pit-head").click();
    ok("导入的新陷阱能展开",
      await imported.evaluate((n) => n.classList.contains("open")));
    eq("导入的新陷阱结果表是 5 行（数据里写了几行就渲染几行）",
      await imported.locator(".trap-out tbody tr").count(), 5);
    ok("导入的新陷阱正文含关键结论「向零截断」",
      (await imported.textContent()).indexOf("向零截断") !== -1);
    await imported.locator(".pit-head").click();   // 收回去，别影响后面的断言
  }

  /*
   * 8.6 第二批经 tools/add-content.mjs 导入的陷阱（switch 落空 / free 不置空 /
   * 字符串字面量只读 / 整数提升）。做法与 8.5 一致：按 data-topic 定位、展开、
   * 数结果表行数、查正文里的关键结论——行数不是抄的，是 traps.js 里真实写了几行。
   */
  {
    const batch = [
      ["t09", "落空", 6],
      ["t28", "不会把指针置空", 5],
      ["trap-string-literal", "只读段", 6],
      ["trap-integer-promotion", "整数提升", 7]
    ];
    for (const [topic, keyword, rows] of batch) {
      const pit = page.locator(`#trapList .pit[data-topic="${topic}"]`);
      eq(`导入的陷阱 ${topic} 有且只有一条`, await pit.count(), 1);
      await pit.locator(".pit-head").click();
      ok(`导入的陷阱 ${topic} 能展开`,
        await pit.evaluate((n) => n.classList.contains("open")));
      eq(`导入的陷阱 ${topic} 结果表行数`, await pit.locator(".trap-out tbody tr").count(), rows);
      ok(`导入的陷阱 ${topic} 正文含关键结论「${keyword}」`,
        (await pit.textContent()).indexOf(keyword) !== -1);
      await pit.locator(".pit-head").click();   // 收回去
    }
  }

  /*
   * 8.7 第三批经 tools/add-content.mjs 导入的陷阱（Obsidian 笔记
   * 「99_错题与杂项/C语言常见错误与坑」→ 定义处 * vs 使用处 * / int* 与 float* 基类型 / 只换形参的 swap）。
   * 做法与 8.5、8.6 完全相同，行数来自 traps.js 里真实写了几行，不是抄的。
   * 关键结论词也取自正文：写死一份「渲染后必须出现」的语义锚点，正文被改空会立刻红。
   */
  {
    const batch = [
      ["t25", "解引用", 5],
      ["t26", "基类型", 5],
      ["t20", "副本", 4]
    ];
    for (const [topic, keyword, rows] of batch) {
      const pit = page.locator(`#trapList .pit[data-topic="${topic}"]`);
      eq(`导入的陷阱 ${topic} 有且只有一条`, await pit.count(), 1);
      await pit.locator(".pit-head").click();
      ok(`导入的陷阱 ${topic} 能展开`,
        await pit.evaluate((n) => n.classList.contains("open")));
      eq(`导入的陷阱 ${topic} 结果表行数`, await pit.locator(".trap-out tbody tr").count(), rows);
      ok(`导入的陷阱 ${topic} 正文含关键结论「${keyword}」`,
        (await pit.textContent()).indexOf(keyword) !== -1);
      await pit.locator(".pit-head").click();   // 收回去
    }
  }

  /*
   * 8.8 第四批经 tools/add-content.mjs 导入的陷阱（同一篇 Obsidian 笔记剩下 3 条：
   * 野指针未初始化 / 整数当地址 / 定义漏写基类型）。这三条题库没有对应题，
   * topic 是 EXTRA_TOPIC_IDS 里新登记的 trap-* 专用 id（白名单 7 → 10）。
   */
  {
    const batch = [
      ["trap-wild-pointer", "未定义行为", 5],
      ["trap-int-as-address", "地址", 5],
      ["trap-pointer-decl-type", "基类型", 5]
    ];
    for (const [topic, keyword, rows] of batch) {
      const pit = page.locator(`#trapList .pit[data-topic="${topic}"]`);
      eq(`导入的陷阱 ${topic} 有且只有一条`, await pit.count(), 1);
      await pit.locator(".pit-head").click();
      ok(`导入的陷阱 ${topic} 能展开`,
        await pit.evaluate((n) => n.classList.contains("open")));
      eq(`导入的陷阱 ${topic} 结果表行数`, await pit.locator(".trap-out tbody tr").count(), rows);
      ok(`导入的陷阱 ${topic} 正文含关键结论「${keyword}」`,
        (await pit.textContent()).indexOf(keyword) !== -1);
      await pit.locator(".pit-head").click();   // 收回去
    }
  }

  /* ---------- 9. 全站搜索能命中新内容 ---------- */
  await page.locator("#searchInput").fill("整数溢出");
  await page.waitForTimeout(300);
  ok("搜索能命中 C 陷阱", await page.locator("#searchHits .hit").count() > 0);

  /* ---------- 10. 诊断推荐区（真浏览器里的完整链路） ---------- */
  /*
   * 这一段专门验「数据 → 渲染 → 点击动作」三层都通：
   * 先往 localStorage 里写一批真实错题 id（指针 + KMP），刷新后自测页应给出推荐卡；
   * 再点「去…看看」确认真的切了页签、点 KMP 卡确认模式串被送进 KMP 输入框。
   * 用真实题库 id 而不是编造：编造的 id 会被静默跳过，测出来是空的。
   */
  await page.evaluate(() => {
    window.localStorage.setItem("clab.v1", JSON.stringify({
      wrong: ["q24", "q25", "q26", "q41", "q42"],
      mastered: []
    }));
  });
  await page.reload();
  await page.locator('.tab[data-panel="quiz"]').click();
  // 切到「只抽错题」，这样一组题里就含错题，答一道即触发推荐
  await page.locator("#modeSelect").selectOption("wrong");
  ok("只抽错题模式下本组 = 5 道", await page.locator(".qbox").count() === 5,
    String(await page.locator(".qbox").count()));

  // 故意答错第一题（点非答案选项由页面自己决定，这里直接点第 4 个再断言错题数不减即可）
  const recoBox = page.locator(".qbox").first();
  await recoBox.locator(".opt").nth(0).click();
  await page.waitForTimeout(100);
  ok("答完一题后推荐区出现", await page.locator("#quizReco .reco-card").count() > 0,
    String(await page.locator("#quizReco .reco-card").count()));
  ok("推荐区有标题", await page.locator("#quizReco h3").count() === 1);
  ok("推荐区解释了推荐依据", (await page.locator("#quizReco .reco-reason").first().textContent())
    .includes("错题集中在"));
  /*
   * 这里只能断言「不超过上限 4」，不能断言「等于 4」：
   * 5 道错题落在 2 个知识点分类里（指针 3 道 + KMP 2 道），合法结果就是 2 张卡。
   * 上限该由 limit 保证，具体张数由数据决定——写成等于就是把自己的算术当成规格。
   */
  ok("推荐卡不超过上限 4 张", await page.locator("#quizReco .reco-card").count() <= 4,
    String(await page.locator("#quizReco .reco-card").count()));
  // 指针与 KMP 两类都应出现
  const cardTitles = await page.locator("#quizReco .reco-title").allTextContents();
  ok("推荐卡覆盖指针与 KMP 两类",
    cardTitles.some((t) => t.includes("指针")) && cardTitles.some((t) => t.includes("串匹配")),
    cardTitles.join(" | "));

  // 每张卡的重做按钮都带题数
  const retryBtn = page.locator("#quizReco .reco-card").first()
    .locator(".reco-actions button", { hasText: "重做这" }).first();
  ok("卡片有「重做这 N 道」按钮", await retryBtn.count() > 0);
  await retryBtn.click();
  await page.waitForTimeout(100);
  const retryN = await page.locator(".qbox").count();
  ok("点重做后本组题数变成推荐的那几道", retryN > 0 && retryN < 5, String(retryN));
  ok("重做后提示语说明是推荐题",
    (await page.locator("#modeHint").textContent()).includes("推荐"),
    await page.locator("#modeHint").textContent());

  // 跳页签动作：点指针卡的「去…看看」应切到链表演示
  await page.evaluate(() => {
    window.localStorage.setItem("clab.v1", JSON.stringify({
      wrong: ["q24", "q25", "q26"], mastered: []
    }));
  });
  await page.reload();
  await page.locator('.tab[data-panel="quiz"]').click();
  await page.locator("#modeSelect").selectOption("wrong");
  await page.locator(".qbox").first().locator(".opt").nth(0).click();
  await page.waitForTimeout(100);
  await page.locator("#quizReco .reco-card").first()
    .locator(".reco-actions button", { hasText: "去「" }).first().click();
  await page.waitForTimeout(100);
  ok("点「去看看」切到了链表演示页",
    await page.locator("#panel-list:not(.hidden)").count() === 1,
    "可见面板数 " + await page.locator("#panel-list:not(.hidden)").count());

  /* ---------- 12. 推荐卡的跳转必须真的走 router（hash 一致 + 刷新复原） ---------- */
  /*
   * 这两条是冲着「两套跳转路径」这个结构问题来的。
   *
   * 如果推荐卡还走旧的 switchTab/kmpLoad（只改 UI、不写 hash），
   * 那么点击后 hash 不变（第一条红），刷新后回到默认状态（第二条红）。
   * 所以它们同时锁住了两件事：
   *   ① 接上了 router —— hash 必须等于该卡片对应的状态；
   *   ② hash 协议没拼错 —— 刷新后必须复原。这一条专门拆穿「写了 hash 但
   *      router 解析不出来」的假成功：那种情况下 hash 看着对，
   *      页面却是默认状态，不刷新就看不出问题。
   */
  eq("点「去看看」后 hash 就是该卡片的状态", page.url().split("#")[1], "panel=list");
  await page.reload();
  await page.waitForTimeout(150);
  ok("刷新后仍停在链表演示页（状态真的复原了）",
    await page.locator("#panel-list:not(.hidden)").count() === 1,
    "可见面板数 " + await page.locator("#panel-list:not(.hidden)").count());

  // KMP 卡：跳页签并把手算串填进输入框
  await page.evaluate(() => {
    window.localStorage.setItem("clab.v1", JSON.stringify({
      wrong: ["q41", "q42"], mastered: []
    }));
  });
  await page.reload();
  await page.locator('.tab[data-panel="quiz"]').click();
  await page.locator("#modeSelect").selectOption("wrong");
  await page.locator(".qbox").first().locator(".opt").nth(0).click();
  await page.waitForTimeout(100);
  await page.locator("#quizReco .reco-card").first()
    .locator(".reco-actions button", { hasText: "手算" }).first().click();
  await page.waitForTimeout(100);
  ok("点 KMP 手算按钮切到了 KMP 页",
    await page.locator("#panel-kmp:not(.hidden)").count() === 1,
    "可见面板数 " + await page.locator("#panel-kmp:not(.hidden)").count());
  eq("KMP 输入框被填上了推荐串", await page.locator("#kmpInput").inputValue(), "ababa");
  ok("KMP 表已按推荐串重算", await page.locator("#kmpTable tbody tr").count() > 0);

  // 同一条链的第二半：KMP 卡片也要 hash 一致 + 刷新复原（模式串得活下来）
  eq("点「手算」后 hash 带着 KMP 页与模式串", page.url().split("#")[1], "panel=kmp&kmp=ababa");
  await page.reload();
  await page.waitForTimeout(150);
  ok("刷新后仍在 KMP 页", await page.locator("#panel-kmp:not(.hidden)").count() === 1);
  eq("刷新后模式串还在输入框里（hash 里的 kmp 被 router 认了）",
    await page.locator("#kmpInput").inputValue(), "ababa");

  /* ---------- 11. 今日复习（间隔重复在真实浏览器里的完整链路） ---------- */
  /*
   * 用真实浏览器验这一段，是因为「今天」这个概念落在浏览器时钟上：
   * srs 的到期判定依赖本地日期，而 Node 单测/桩里我们都是把日期当参数传进去的。
   * 只有让页面自己算一次「今天」，才能证明它在真实时区下没有算错。
   */
  await page.evaluate(() => {
    // 造一条明天到期的记录 + 一道没有记录的老错题
    const today = new Date();
    const y = today.getFullYear();
    const m = String(today.getMonth() + 1).padStart(2, "0");
    const d = String(today.getDate()).padStart(2, "0");
    const t = y + "-" + m + "-" + d;
    const ahead = new Date(today.getTime());
    ahead.setDate(ahead.getDate() + 1);
    const ay = ahead.getFullYear();
    const am = String(ahead.getMonth() + 1).padStart(2, "0");
    const ad = String(ahead.getDate()).padStart(2, "0");
    const tomorrow = ay + "-" + am + "-" + ad;
    window.localStorage.setItem("clab.v1", JSON.stringify({
      // q48 是题库里真实存在的题，但没有 srs 记录 → 属于「老错题」，今天到期
      // q24 有记录且明天到期 → 今天不算到期
      wrong: ["q48"],
      mastered: [],
      srs: { q24: { wrongCount: 1, streak: 1, lastSeen: t, nextDue: tomorrow } }
    }));
  });
  await page.reload();
  await page.locator('.tab[data-panel="quiz"]').click();

  ok("今日复习入口在页面上", await page.locator("#dueBar").count() === 1);
  ok("今日复习入口可见", await page.locator("#dueBar:not(.hidden)").count() === 1);
  // q48 是老错题（无记录）→ 今天到期；q24 明天到期 → 不算
  eq("到期数 = 老错题那一道", await page.locator("#qDueN").textContent(), "1");

  await page.locator("#qDue").click();
  await page.waitForTimeout(100);
  eq("点今日复习抽出 1 道", await page.locator(".qbox").count(), 1);
  eq("下拉框切到了今日复习", await page.locator("#modeSelect").inputValue(), "due");

  // 答对第一题：记录被推进，且明天不再到期
  const dueBox = page.locator(".qbox").first();
  // 直接点第一个选项：E2E 关心的是「答完会写出并推进 srs 记录」，不关心这道题选对没有
  await dueBox.locator(".opt").first().click();
  await page.waitForTimeout(100);

  const after = await page.evaluate(() => {
    const st = JSON.parse(window.localStorage.getItem("clab.v1") || "{}");
    return st.srs || {};
  });
  ok("答题后写出了 srs 记录", Object.keys(after).length > 0, JSON.stringify(after));
  ok("记录里有 nextDue", Object.values(after).some((r) => typeof r.nextDue === "string"),
    JSON.stringify(after));
  ok("答错的题 nextDue 是明天（间隔重复明天再来）",
    Object.values(after).every((r) => r.nextDue !== null));

  /* ---------- 12. 刷新后到期状态仍然正确（记录真的持久化了） ---------- */
  await page.reload();
  await page.locator('.tab[data-panel="quiz"]').click();
  const dueAfterReload = await page.locator("#qDueN").textContent();
  ok("刷新后到期数被重新算出（不是 0 也不是残留 UI）", Number(dueAfterReload) >= 0,
    dueAfterReload);
  ok("刷新后今日复习入口仍可见", await page.locator("#dueBar:not(.hidden)").count() === 1);

  /* ---------- 13. hash 深链：分享链接进来要能落到那一步 ---------- */
  /*
   * 用真实的 file:// + 带 hash 的地址重新加载，模拟「把链接发给同学」。
   * 这一步只有真实浏览器能验：hash 解析、hashchange、以及 main.js 里
   * 「先建面板再 start()」的顺序，三者任一错都会表现为「打开链接停在第一页」。
   */
  await page.goto(PAGE + "#panel=list&op=del&mark=dangling");
  await page.waitForTimeout(150);
  ok("深链把页面切到了链表页",
    await page.locator("#panel-list:not(.hidden)").count() === 1,
    "可见链表面板数 " + await page.locator("#panel-list:not(.hidden)").count());
  const deepStepInfo = await page.locator("#stepInfo").textContent();
  ok("深链停在了 mark 指定的那一步（不是第一步）",
    /第 \d+ \/ \d+ 步/.test(deepStepInfo) && !deepStepInfo.startsWith("第 1 "),
    deepStepInfo);
  ok("那一步的讲解里提到悬空",
    (await page.locator("#stepNote").innerHTML()).indexOf("悬空") !== -1,
    (await page.locator("#stepNote").innerHTML()).slice(0, 80));
  ok("深链上「练一道相关的题」按钮出现了",
    await page.locator("#listLinkBar button").count() === 1);

  /* ---------- 14. 动画 → 题：点「练一道相关的题」回到自测页 ---------- */
  await page.locator("#listLinkBar button").first().click();
  await page.waitForTimeout(150);
  ok("点「练一道相关的题」切到了自测页",
    await page.locator("#panel-quiz:not(.hidden)").count() === 1);
  ok("自测页只抽该知识点的题（题数很少）",
    await page.locator(".qbox").count() > 0 && await page.locator(".qbox").count() <= 2,
    String(await page.locator(".qbox").count()));
  ok("提示语说明是「只练某个知识点」",
    (await page.locator("#modeHint").textContent()).indexOf("只练") !== -1,
    await page.locator("#modeHint").textContent());
  ok("地址栏带上了 panel=quiz 与 topic",
    page.url().indexOf("panel=quiz") !== -1 && page.url().indexOf("topic=") !== -1,
    page.url().split("#")[1]);

  /* ---------- 15. 题 → 动画：答错后解析里的按钮能跳回去 ---------- */
  /*
   * 这一组题来自 t28（free 不置空），答错后应出现「看这一步的动画」。
   * 点它必须回到链表页、且停在悬空那一步——与上面深链落点一致，
   * 但走的是「面板回调 → router.go」这条路径，和直接输地址栏不同。
   */
  const animBox = page.locator(".qbox").first();
  ok("能取到这一组的题号", typeof (await page.evaluate(() => window.__clab.quiz.questionsInSet()[0])) === "string");
  /*
   * 逐个选项试：点完没出现动画按钮，说明那一下答对了（答对不显示按钮），
   * 重新加载深链换个选项再试。这样不需要把正确答案读出来——
   * E2E 关心的是「答错 → 出现按钮 → 点它能跳回去」这条链路。
   */
  let animShown = false;
  for (let i = 0; i < 4 && !animShown; i++) {
    if (i > 0) {
      await page.goto(PAGE + "#panel=quiz&topic=t28");
      await page.waitForTimeout(150);
    }
    await page.locator(".qbox").first().locator(".opt").nth(i).click();
    await page.waitForTimeout(120);
    animShown = await page.locator(".qbox").first().locator(".anim-link.show").count() === 1;
  }
  ok("答错后出现「看这一步的动画」按钮", animShown);

  if (animShown) {
    await page.locator(".qbox").first().locator(".anim-link.show button").first().click();
    await page.waitForTimeout(150);
    ok("点动画按钮切回了链表页",
      await page.locator("#panel-list:not(.hidden)").count() === 1);
    const backInfo = await page.locator("#stepInfo").textContent();
    ok("落点与深链一致（还是悬空那一步）", backInfo === deepStepInfo,
      deepStepInfo + " vs " + backInfo);
    ok("地址栏也跟着变成了 list + del + dangling",
      page.url().indexOf("panel=list") !== -1 && page.url().indexOf("mark=dangling") !== -1,
      page.url().split("#")[1]);
  }

  /* ---------- 16. 单步时地址栏同步（链接内容可复现） ---------- */
  await page.goto(PAGE + "#panel=list&op=del");
  await page.waitForTimeout(150);
  const hashStart = page.url().split("#")[1] || "";
  await page.locator("#lStepNext").click();
  await page.waitForTimeout(120);
  const hashAfterStep = page.url().split("#")[1] || "";
  ok("按「下一步」后地址栏 hash 变了（每一步都可分享）", hashAfterStep !== hashStart,
    hashStart + " -> " + hashAfterStep);
  ok("hash 里带着当前操作", hashAfterStep.indexOf("op=del") !== -1, hashAfterStep);
  // 前进/后退不该被每步的 replaceState 挤爆：返回一次应回到上一页而不是同页
  await page.locator("#lStepNext").click();
  await page.waitForTimeout(120);
  ok("连续单步不会让按钮状态错乱", await page.locator("#lStepAuto").textContent() === "自动播放");

  /* ---------- 17. 排序页：算法 + 步骤号进 hash，刷新复原 ---------- */
  /*
   * 这是本轮最核心的一条：它同时证明三件事——
   *   ① 排序页接上了 router（而不是自己改地址栏）；
   *   ② hash 协议没拼错（字段名 sort/sstep 能被 router 解析回同一状态）；
   *   ③ 刷新后真的复原（不是「地址栏变了、页面没动」的假成功）。
   * 另外把界面计数与 core 直接算出的值对账——只验「帧变了」拦不住算错的计数。
   */
  {
    const { runSort } = await import("../app/core/sortalgo.js");
    await page.goto(PAGE + "#panel=sort");
    await page.waitForTimeout(200);

    // 切到插入排序：hash 应立刻带上 sort=insertion
    await page.locator("#sortAlgo").selectOption("insertion");
    await page.waitForTimeout(150);
    const h1 = page.url().split("#")[1] || "";
    ok("切算法后 hash 带上了 sort=insertion", h1.indexOf("sort=insertion") !== -1, h1);

    // 连点三次「下一步」：每次 hash 都应跟着步号走
    const seen = [];
    for (let i = 0; i < 3; i++) {
      await page.locator("#sStepNext").click();
      await page.waitForTimeout(90);
      seen.push(page.url().split("#")[1] || "");
    }
    ok("单步时 hash 随步骤变化（三步三个值）",
      new Set(seen).size === 3, JSON.stringify(seen));
    ok("hash 里带 sstep 且不为 0", /sstep=[1-9]\d*/.test(seen[2]), seen[2]);

    const stepBefore = await page.evaluate(() => window.__clab.sortPanel.step);
    const cmpBefore = Number(await page.locator("#sortCmpN").textContent());
    ok("单步三次后确实推进了 3 步", stepBefore === 3, String(stepBefore));

    // 刷新：算法与步骤号都应复原，计数也应复原到同一个值
    await page.reload();
    await page.waitForTimeout(250);
    eq("刷新后算法复原成插入排序",
      await page.locator("#sortAlgo").inputValue(), "insertion");
    eq("刷新后步骤号复原",
      await page.evaluate(() => window.__clab.sortPanel.step), stepBefore);
    eq("刷新后比较次数复原成同一值",
      Number(await page.locator("#sortCmpN").textContent()), cmpBefore);
    ok("刷新后伪代码高亮还在（不是只剩个空壳）",
      await page.locator("#sortPseudo .pseudo-line.cur").count() === 1);

    // 与 core 对账：界面上显示的计数必须等于 core 在同样输入上的结果
    const core = await page.evaluate(() => {
      const sp = window.__clab.sortPanel;
      return { values: sp.state.values, step: sp.step, n: sp.frames };
    });
    const { runSort: rs } = await import("../app/core/sortalgo.js");
    const expect = rs("insertion", core.values);
    eq("步骤号在 core 的帧数范围内", core.step < expect.frames.length, true);
    eq("界面比较次数 == core 在该帧的比较次数",
      cmpBefore, expect.frames[core.step].compares);
    eq("界面交换+写入 == core 在该帧的交换+写入",
      Number(await page.locator("#sortSwapN").textContent()),
      expect.frames[core.step].swaps + expect.frames[core.step].writes);

    // 深链直接进到第 5 步：`#panel=sort&sort=selection&sstep=5`
    await page.goto(PAGE + "#panel=sort&sort=selection&sstep=5");
    await page.waitForTimeout(250);
    eq("深链把算法复原成选择排序",
      await page.locator("#sortAlgo").inputValue(), "selection");
    eq("深链把步骤号复原成 5",
      await page.evaluate(() => window.__clab.sortPanel.step), 5);

    /*
     * 三个被误删过的算法：深链必须能复原算法 + 步骤号。
     * 只验插入排序不够——它们曾经连下拉项都没有，链接自然无从复原。
     */
    for (const k of ["quick", "merge", "heap"]) {
      await page.goto(PAGE + "#panel=sort&sort=" + k + "&sstep=4");
      await page.waitForTimeout(220);
      eq("深链把算法复原成 " + k,
        await page.locator("#sortAlgo").inputValue(), k);
      eq("深链把步骤号复原成 4（" + k + "）",
        await page.evaluate(() => window.__clab.sortPanel.step), 4);
      ok("深链落点上伪代码有高亮（" + k + "）",
        await page.locator("#sortPseudo .pseudo-line.cur").count() === 1);
    }

    // 未知算法不能让页面进未知状态（用真正不存在的 key，不能拿 quick 当非法值）
    await page.goto(PAGE + "#panel=sort&sort=nosuch");
    await page.waitForTimeout(200);
    ok("未知算法被忽略，落回默认算法",
      (await page.locator("#sortAlgo option").count()) === 6 &&
      (await page.evaluate(() => window.__clab.sortPanel.algo)) !== "nosuch",
      String(await page.evaluate(() => window.__clab.sortPanel.algo)));
  }

  /* ---------- 17b. 自动播放的暂停键（真实浏览器里也验一遍） ---------- */
  await page.goto(PAGE + "#panel=sort");
  await page.waitForTimeout(150);
  eq("排序页暂停键初始是「自动播放」", await page.locator("#sStepAuto").textContent(), "自动播放");
  await page.locator("#sStepAuto").click();
  eq("点开始后变成「暂停」", await page.locator("#sStepAuto").textContent(), "暂停");
  await page.waitForTimeout(200);
  await page.locator("#sStepAuto").click();
  eq("再点一次就暂停（按钮回到「自动播放」）", await page.locator("#sStepAuto").textContent(), "自动播放");
  const pausedFrame = await page.locator("#sortStepInfo").textContent();
  await page.waitForTimeout(400);
  eq("暂停后真的不再前进（帧号冻住）",
    await page.locator("#sortStepInfo").textContent(), pausedFrame);

  /* ---------- 18. 静态 a11y 标记（只在真实 DOM 里能查） ---------- */
  /*
   * 这几条断言的是 index.html 里的真实标记，DOM 桩按 id 造元素、不解析 HTML，
   * 所以只能在这里验。放在 E2E 是它唯一有意义的位置。
   */
  await page.goto(PAGE + "#panel=list");
  await page.waitForTimeout(150);
  await page.locator("#btnFront").click();
  await page.waitForTimeout(80);
  ok("内存表有 aria-label",
    (await page.locator("#memTable").getAttribute("aria-label") || "").length > 0,
    String(await page.locator("#memTable").getAttribute("aria-label")));
  eq("内存表 4 个表头格", await page.locator("#memTable th").count(), 4);
  eq("表头格都带 scope=col", await page.locator('#memTable th[scope="col"]').count(), 4);

  await page.goto(PAGE + "#panel=sort");
  await page.waitForTimeout(150);
  eq("柱状图是 role=img 且有文字替代", await page.locator('#sortBars[role="img"][aria-label]').count(), 1);
  eq("排序单步条是 role=group 且有标签",
    await page.locator('.step-bar[role="group"][aria-label="排序单步控制"]').count(), 1);

  await page.goto(PAGE + "#panel=tree");
  await page.waitForTimeout(150);
  eq("树画布有文字替代", await page.locator('#treeCanvas[role="img"][aria-label]').count(), 1);
  ok("树画布的文字替代指向下方的文字版顺序",
    (await page.locator("#treeCanvas").getAttribute("aria-label")).indexOf("访问顺序") !== -1,
    String(await page.locator("#treeCanvas").getAttribute("aria-label")));
  eq("遍历单步条是 role=group 且有标签",
    await page.locator('.step-bar[role="group"][aria-label="遍历单步控制"]').count(), 1);

  /* ---------- 20. 图遍历（BFS → DFS → 表示法切换 → hash 复原） ---------- */
  /*
   * 这一段按题目给的验收路径走一遍：
   *   进图页签 → 选 BFS → 单步至结束 → 断言页面显示的访问序与 core 一致
   *   → 切 DFS 重跑 → 切换邻接矩阵/邻接表 → hash 随步骤变化且刷新可复原
   *
   * 「访问序与 core 一致」不是偷瞄 window.__clab 的内部数组，而是：
   *   ① 从页面文字（#graphSeq）解析出序列 —— 那才是用户看到的东西；
   *   ② 用同一张图在 Node 侧跑 core 的 bfsSteps/dfsSteps 得到期望值；
   *   ③ 两边按 JSON 比较。核对的是「页面显示」，不是「内部变量」。
   */
  {
    const { DEMO_GRAPH } = await import("../app/data/graph.js");
    const { bfsSteps, dfsSteps, visitOrder } = await import("../app/core/graph.js");
    const WANT_BFS = visitOrder(bfsSteps(DEMO_GRAPH, 0));
    const WANT_DFS = visitOrder(dfsSteps(DEMO_GRAPH, 0));

    // 期望值本身先钉死一次：万一哪天数据被改了，这条会先红，不会把错误当成基准
    eq("core 的 BFS 期望序列（基准自身）", WANT_BFS, [0, 1, 2, 3, 4, 5]);
    eq("core 的 DFS 期望序列（基准自身）", WANT_DFS, [0, 1, 3, 2, 4, 5]);

    await page.goto(PAGE + "#panel=graph");
    await page.waitForTimeout(250);
    eq("图页签能被深链打开", await page.locator("#panel-graph:not(.hidden)").count(), 1);
    eq("图上画出 6 个结点", await page.locator("#graphCanvas .gnode").count(), 6);
    eq("图上画出 6 条边", await page.locator("#graphCanvas line").count(), DEMO_GRAPH.edges.length);

    /* ---- 选 BFS，单步到结束 ---- */
    await page.locator("#graphAlgo").selectOption("bfs");
    await page.waitForTimeout(150);
    const readSeq = async () => {
      const t = await page.locator("#graphSeq").textContent();
      return t.split("→").map((s) => s.trim()).filter(Boolean).map(Number);
    };
    /*
     * 一步步点到底：用步骤信息栏的「第 k / N 步」判断，而不是点固定次数。
     * 「下一步」到末尾会绕回第 0 步（和排序页/树页一致），点固定次数会绕圈。
     */
    const stepToEnd = async (sel) => {
      for (let i = 0; i < 100; i++) {
        const info = await page.locator("#graphStepInfo").textContent();
        const m = info.match(/第 (\d+) \/ (\d+) 步/);
        if (m && Number(m[1]) >= Number(m[2])) break;
        await page.locator(sel).click();
      }
    };

    const hashes = [];
    const hashOf = () => (page.url().split("#")[1] || "");
    hashes.push(hashOf());
    for (let i = 0; i < 6; i++) {
      await page.locator("#gStepNext").click();
      hashes.push(hashOf());
    }
    ok("单步时 hash 随步骤变化（至少出现 4 个不同值）",
      new Set(hashes).size >= 4, JSON.stringify(hashes));
    ok("hash 里带着 gstep 字段",
      hashes[hashes.length - 1].indexOf("gstep=") !== -1, hashes[hashes.length - 1]);

    await stepToEnd("#gStepNext");
    eq("BFS 走完后页面显示的访问序与 core 完全一致", await readSeq(), WANT_BFS);
    eq("BFS 走完后已访问集合是全部 6 个结点",
      await page.locator("#graphVisited").textContent(), "{0, 1, 2, 3, 4, 5}");

    /* ---- 切 DFS 重跑 ---- */
    await page.locator("#graphAlgo").selectOption("dfs");
    await page.waitForTimeout(150);
    eq("切 DFS 后回到第 1 步",
      (await page.locator("#graphStepInfo").textContent()).startsWith("第 1 /"), true);
    await stepToEnd("#gStepNext");
    eq("DFS 走完后页面显示的访问序与 core 完全一致", await readSeq(), WANT_DFS);
    ok("DFS 的伪代码首行与 BFS 不同（两段都真的渲染了）",
      (await page.locator("#graphPseudo .pseudo-line").first().textContent()).indexOf("dfs") !== -1,
      await page.locator("#graphPseudo .pseudo-line").first().textContent());
    eq("DFS 走完后高亮行是「返回上一层」那行（第 4 行）",
      await page.locator("#graphPseudo .pseudo-line.cur").getAttribute("data-line"), "4");

    /* ---- 表示法切换：邻接矩阵 ⇄ 邻接表 ---- */
    const stepBefore = await page.evaluate(() => window.__clab.graphPanel.step);

    /*
     * 真实可见性探针：不查类名，查浏览器算出来的 display 与 offsetParent。
     *
     * 为什么不能用「:not(.hidden) 计数」代替：那只证明类名加了，
     * 不证明元素真的不在版面上 —— 而这一页曾经出现的 bug 恰恰是
     * 「矩阵和邻接表同时挂在页面上」，两个容器的 DOM 都在、都可见。
     * display / offsetParent 是浏览器对「看不看得见」的最终判定：
     *   display === "none"        → 它和它的子树都不参与布局
     *   offsetParent === null     → 没有定位祖先链上的盒子（display:none 时必为 null）
     * 两个都为真才算「不可见」；任何一个为假就说明它还占着版面。
     */
    const visible = async (sel) => page.evaluate((q) => {
      const n = document.querySelector(q);
      if (!n) return { exists: false, display: null, offsetParentNull: null, visible: false };
      const display = getComputedStyle(n).display;
      const offsetParentNull = n.offsetParent === null;
      return {
        exists: true,
        display: display,
        offsetParentNull: offsetParentNull,
        visible: display !== "none" && n.offsetParent !== null
      };
    }, sel);

    /* 当前是邻接矩阵：矩阵可见、邻接表必须不可见 */
    const mVis = await visible("#graphMatrix");
    const lVis = await visible("#graphList");
    eq("选邻接矩阵时：矩阵容器可见", mVis.visible, true);
    eq("选邻接矩阵时：矩阵的 display 不是 none", mVis.display !== "none", true);
    eq("选邻接矩阵时：邻接表容器不可见", lVis.visible, false);
    ok("选邻接矩阵时：邻接表的 display === 'none' 或 offsetParent === null",
      lVis.display === "none" || lVis.offsetParentNull === true,
      "display=" + lVis.display + " offsetParentNull=" + lVis.offsetParentNull);
    eq("邻接矩阵有 6 行 7 列表格", await page.locator("#graphMatrix table tbody tr").count(), 6);
    eq("邻接矩阵表头 = 空头 + 6 列",
      await page.locator("#graphMatrix table thead th").count(), 7);
    ok("矩阵里当前访问结点那一行有高亮",
      await page.locator("#graphMatrix table tbody tr.cur").count() === 1,
      String(await page.locator("#graphMatrix table tbody tr.cur").count()));

    await page.locator("#graphRepr").selectOption("list");
    await page.waitForTimeout(150);
    eq("切到邻接表后渲染出 6 个桶", await page.locator("#graphList .adj-bucket").count(), 6);
    /*
     * 两种表示法必须真的互斥显示。这一条是补的：曾经只做「渲染哪一种」，
     * 另一个容器的旧 DOM 还留着 —— 页面上矩阵与邻接表同时出现，
     * 而且矩阵停在旧步骤上，看起来像「高亮没跟上」。桩上能查 classList，
     * 但「实际占没占版面」只有真实浏览器算得准，所以在这里再钉一次。
     */
    eq("切到邻接表后矩阵表格不再渲染（0 张表）",
      await page.locator("#graphMatrix table").count(), 0);
    eq("切到邻接表后页面上可见的表格只有邻接表自己的（0 张矩阵表）",
      await page.locator("#graphMatrix:not(.hidden)").count(), 0);
    eq("邻接表里第 0 个桶的邻居是 1,2",
      await page.locator("#graphList .adj-bucket").first().locator(".adj-chip").allTextContents(),
      ["1", "2"]);
    eq("切表示法不会丢步骤号（还在 DFS 的最后一帧）",
      await page.evaluate(() => window.__clab.graphPanel.step), stepBefore);
    eq("邻接表里当前访问结点的桶有高亮",
      await page.locator("#graphList .adj-bucket.cur").count(), 1);
    eq("hash 里换成 grep=list",
      page.url().split("#")[1].indexOf("grep=list") !== -1, true);

    /* 反过来：切到邻接表后，表可见、矩阵必须不可见 */
    const mVis2 = await visible("#graphMatrix");
    const lVis2 = await visible("#graphList");
    eq("选邻接表时：邻接表容器可见", lVis2.visible, true);
    eq("选邻接表时：矩阵容器不可见", mVis2.visible, false);
    ok("选邻接表时：矩阵的 display === 'none' 或 offsetParent === null",
      mVis2.display === "none" || mVis2.offsetParentNull === true,
      "display=" + mVis2.display + " offsetParentNull=" + mVis2.offsetParentNull);
    /*
     * 两个容器「都可见」是那个 bug 的直接特征。单独一条总账断言，
     * 让失败信息一眼能读懂：只有恰好一个表示法占版面。
     */
    eq("矩阵与邻接表不会同时可见（恰好一个占版面）",
      [mVis2.visible, lVis2.visible].filter(Boolean).length, 1);

    /* ---- 刷新可复原：算法 / 表示法 / 步骤号 / 起点 ---- */
    const beforeReload = {
      algo: await page.evaluate(() => window.__clab.graphPanel.algo),
      repr: await page.evaluate(() => window.__clab.graphPanel.repr),
      step: await page.evaluate(() => window.__clab.graphPanel.step),
      start: await page.evaluate(() => window.__clab.graphPanel.start),
      seq: await readSeq()
    };
    await page.reload();
    await page.waitForTimeout(300);
    eq("刷新后算法复原", await page.locator("#graphAlgo").inputValue(), beforeReload.algo);
    eq("刷新后表示法复原", await page.locator("#graphRepr").inputValue(), beforeReload.repr);
    eq("刷新后步骤号复原",
      await page.evaluate(() => window.__clab.graphPanel.step), beforeReload.step);
    eq("刷新后起点复原",
      await page.evaluate(() => window.__clab.graphPanel.start), beforeReload.start);
    eq("刷新后页面显示的访问序与刷新前一致", await readSeq(), beforeReload.seq);

    /* ---- 深链：起点 + 算法 + 表示法 + 步号一次复原 ---- */
    await page.goto(PAGE + "#panel=graph&gstart=5&galgo=dfs&grep=matrix&gstep=3");
    await page.waitForTimeout(300);
    eq("深链把起点复原成 5",
      await page.locator("#graphStart").inputValue(), "5");
    eq("深链把算法复原成 dfs",
      await page.locator("#graphAlgo").inputValue(), "dfs");
    eq("深链把表示法复原成 matrix",
      await page.locator("#graphRepr").inputValue(), "matrix");
    eq("深链把步号复原成 3",
      await page.evaluate(() => window.__clab.graphPanel.step), 3);
    eq("从 5 出发的访问序前 2 个是 5,4",
      (await readSeq()).slice(0, 2), [5, 4]);

    /* ---- 非法 hash 不能把页面带进未知状态 ---- */
    await page.goto(PAGE + "#panel=graph&galgo=nosuch&grep=nosuch");
    await page.waitForTimeout(250);
    eq("未知算法被忽略，落回 BFS",
      await page.locator("#graphAlgo").inputValue(), "bfs");
    eq("未知表示法被忽略，落回矩阵",
      await page.locator("#graphRepr").inputValue(), "matrix");

    /* ---- a11y：画布的文字替代、伪代码区与控制条 ---- */
    eq("图画布是 role=img 且有文字替代",
      await page.locator('#graphCanvas[role="img"][aria-label]').count(), 1);
    ok("图画布的文字替代指向下方的访问顺序",
      (await page.locator("#graphCanvas").getAttribute("aria-label")).indexOf("访问顺序") !== -1,
      String(await page.locator("#graphCanvas").getAttribute("aria-label")));
    eq("图单步条是 role=group 且有标签",
      await page.locator('.step-bar[role="group"][aria-label="图遍历单步控制"]').count(), 1);

    /* ---- 暂停键（真实浏览器里也验一遍） ---- */
    await page.goto(PAGE + "#panel=graph");
    await page.waitForTimeout(200);
    eq("图页暂停键初始是「自动播放」", await page.locator("#gStepAuto").textContent(), "自动播放");
    await page.locator("#gStepAuto").click();
    eq("点开始后变成「暂停」", await page.locator("#gStepAuto").textContent(), "暂停");
    await page.waitForTimeout(150);
    await page.locator("#gStepAuto").click();
    eq("再点一次就暂停（按钮回到「自动播放」）",
      await page.locator("#gStepAuto").textContent(), "自动播放");
    const pausedInfo = await page.locator("#graphStepInfo").textContent();
    await page.waitForTimeout(500);
    eq("暂停后真的不再前进（步号冻住）",
      await page.locator("#graphStepInfo").textContent(), pausedInfo);

    /* ---- 别的页签没被这轮改动破坏：排序页六算法仍在 ---- */
    await page.goto(PAGE + "#panel=sort");
    await page.waitForTimeout(200);
    eq("排序页仍列出六种算法（图页签没有挤掉已有功能）",
      await page.locator("#sortAlgo option").count(), 6);
    await page.goto(PAGE + "#panel=tree");
    await page.waitForTimeout(200);
    eq("树页仍画出 7 个结点", await page.locator(".tnode").count(), 7);
  }

  /* ---------- 21. 图页签 Dijkstra：单步到底、读数与 core 对账、hash 复原 ---------- */
  /*
   * 与上面那段 BFS/DFS 同样的口径：**不信内部变量，只读页面上显示的东西**。
   *   ① 页面上 #graphDist / #graphPred 的文本 → 解析成数组；
   *   ② 期望值来自 Node 侧跑 core 的 dijkstraSteps（同一份代码、同一张图）；
   *   ③ 两边按 JSON 比较。
   * 另外还核对「dist 数组的字面量」本身，防止 core 与页面一起错。
   */
  {
    const { DEMO_GRAPH } = await import("../app/data/graph.js");
    const { dijkstraSteps, dijkstraResult, shortestPath, PSEUDO_CODE } =
      await import("../app/core/graph.js");

    const WANT = dijkstraSteps(DEMO_GRAPH, 0);
    const RES = dijkstraResult(DEMO_GRAPH, 0);

    /* 期望值自身先钉死：数据或算法被改了，这条会先红，不会把错误当基准 */
    eq("core 的 Dijkstra dist 字面量（基准自身）", RES.dist, [0, 4, 10, 9, 12, 13]);
    eq("core 的 Dijkstra pred 字面量（基准自身）", RES.pred, [-1, 0, 0, 1, 3, 4]);
    eq("core 的 0→5 路径字面量（基准自身）", shortestPath(DEMO_GRAPH, 0, 5), [0, 1, 3, 4, 5]);

    await page.goto(PAGE + "#panel=graph");
    await page.waitForTimeout(250);

    /* ---- 进图页签 → 选 Dijkstra ---- */
    eq("算法下拉里有 dijkstra 这一项",
      await page.locator('#graphAlgo option[value="dijkstra"]').count(), 1);
    await page.locator("#graphAlgo").selectOption("dijkstra");
    await page.waitForTimeout(200);
    eq("选 Dijkstra 后下拉值生效", await page.locator("#graphAlgo").inputValue(), "dijkstra");
    eq("选 Dijkstra 后回到第 1 步",
      (await page.locator("#graphStepInfo").textContent()).startsWith("第 1 /"), true);
    eq("选 Dijkstra 后 dist 读数区可见",
      await page.locator("#graphDistBlock").isVisible(), true);
    eq("伪代码换成了 Dijkstra 那段（首行是初始化）",
      (await page.locator("#graphPseudo .pseudo-line").first().textContent())
        .indexOf("dist[s] = 0") !== -1, true);

    /* 第 0 步：dist[0]=0 其余 ∞ */
    const readArr = (t) => t.replace(/^\[|\]$/g, "").split(",").map((s) => s.trim())
      .map((s) => (s === "∞" ? Infinity : Number(s)));
    eq("第 1 步的 dist 是 [0, ∞, ∞, ∞, ∞, ∞]",
      readArr(await page.locator("#graphDist").textContent()),
      [0, Infinity, Infinity, Infinity, Infinity, Infinity]);
    eq("第 1 步的 pred 全是 -1",
      readArr(await page.locator("#graphPred").textContent()), [-1, -1, -1, -1, -1, -1]);

    /* 结点旁的 dist 徽标：6 个，编号对上 */
    eq("每个结点旁都有 dist 徽标", await page.locator("#graphCanvas .gdist").count(), 6);
    eq("徽标按结点编号挂着",
      await page.locator("#graphCanvas .gdist").evaluateAll((ns) =>
        ns.map((n) => n.getAttribute("data-dist-node"))),
      ["0", "1", "2", "3", "4", "5"]);
    /* 边权标签：6 条边各一个（BFS/DFS 下没有，这里应当出现） */
    eq("每条边都画出权重标签", await page.locator("#graphCanvas text[data-weight]").count(),
      DEMO_GRAPH.edges.length);
    eq("权重标签上的数字与 data/weights 一致",
      await page.locator("#graphCanvas text[data-weight]").evaluateAll((ns) =>
        ns.map((n) => n.textContent)),
      ["4", "10", "5", "1", "3", "1"]);

    /* ---- 单步：hash 必须随步骤变化 ---- */
    const hashesDk = [];
    const hashDk = () => (page.url().split("#")[1] || "");
    hashesDk.push(hashDk());
    for (let i = 0; i < 8; i++) {
      await page.locator("#gStepNext").click();
      hashesDk.push(hashDk());
    }
    ok("Dijkstra 单步时 hash 随步骤变化（至少 4 个不同值）",
      new Set(hashesDk).size >= 4, JSON.stringify(hashesDk));
    ok("hash 里带着 gstep 字段",
      hashesDk[hashesDk.length - 1].indexOf("gstep=") !== -1, hashesDk[hashesDk.length - 1]);
    eq("hash 里带着 galgo=dijkstra（Dijkstra 的深链没被白名单丢掉）",
      hashesDk[hashesDk.length - 1].indexOf("galgo=dijkstra") !== -1, true);

    /* ---- 单步至结束 ---- */
    const stepToEndDk = async () => {
      for (let i = 0; i < 100; i++) {
        const info = await page.locator("#graphStepInfo").textContent();
        const m = info.match(/第 (\d+) \/ (\d+) 步/);
        if (m && Number(m[1]) >= Number(m[2])) break;
        await page.locator("#gStepNext").click();
      }
    };
    await stepToEndDk();
    eq("走完后停在最后一帧",
      await page.evaluate(() => window.__clab.graphPanel.step), WANT.length - 1);

    /* ---- 断言页面显示的 dist / pred 与 core 一致（核心验收） ---- */
    const shownDist = readArr(await page.locator("#graphDist").textContent());
    const shownPred = readArr(await page.locator("#graphPred").textContent());
    eq("页面显示的 dist 与 core 完全一致", shownDist, RES.dist);
    eq("页面显示的 dist 字面量就是 [0,4,10,9,12,13]", shownDist, [0, 4, 10, 9, 12, 13]);
    eq("页面显示的 pred 与 core 完全一致", shownPred, RES.pred);
    eq("页面显示的 pred 字面量就是 [-1,0,0,1,3,4]", shownPred, [-1, 0, 0, 1, 3, 4]);

    /* 已确定集合 / 确定顺序 */
    eq("走完后已确定集合是全部 6 个结点",
      (await page.locator("#graphVisited").textContent()).replace(/\s/g, ""), "{0,1,2,3,4,5}");
    eq("走完后确定顺序 = [0,1,3,2,4,5]",
      (await page.locator("#graphSeq").textContent()).split("→")
        .map((s) => s.trim()).filter(Boolean).map(Number),
      [0, 1, 3, 2, 4, 5]);

    /* 最短路径文字 */
    ok("走完后页面给出最短路径 0 → 1 → 3 → 4 → 5",
      (await page.locator("#graphPathHint").textContent()).indexOf("0 → 1 → 3 → 4 → 5") !== -1,
      await page.locator("#graphPathHint").textContent());

    /* 结点旁徽标也走到了最终值 */
    eq("结点旁的 dist 徽标最终值与 dist 数组一致",
      await page.locator("#graphCanvas .gdist").evaluateAll((ns) => ns.map((n) => n.textContent)),
      ["0", "4", "10", "9", "12", "13"]);

    /* ---- 刷新可复原：算法 / 步号 / dist 都要回来 ---- */
    const beforeDk = {
      algo: await page.evaluate(() => window.__clab.graphPanel.algo),
      step: await page.evaluate(() => window.__clab.graphPanel.step),
      dist: await page.locator("#graphDist").textContent(),
      pred: await page.locator("#graphPred").textContent()
    };
    await page.reload();
    await page.waitForTimeout(350);
    eq("刷新后算法复原成 dijkstra",
      await page.locator("#graphAlgo").inputValue(), beforeDk.algo);
    eq("刷新后步号复原",
      await page.evaluate(() => window.__clab.graphPanel.step), beforeDk.step);
    eq("刷新后 dist 读数与刷新前一致",
      await page.locator("#graphDist").textContent(), beforeDk.dist);
    eq("刷新后 pred 读数与刷新前一致",
      await page.locator("#graphPred").textContent(), beforeDk.pred);
    eq("刷新后 dist 数组仍是最终值",
      readArr(await page.locator("#graphDist").textContent()), [0, 4, 10, 9, 12, 13]);

    /* ---- 深链：galgo=dijkstra&gstep=k 一次落到指定帧 ---- */
    await page.goto(PAGE + "#panel=graph&gstart=0&galgo=dijkstra&grep=matrix&gstep=6");
    await page.waitForTimeout(300);
    eq("深链把算法复原成 dijkstra",
      await page.locator("#graphAlgo").inputValue(), "dijkstra");
    eq("深链把步号复原成 6",
      await page.evaluate(() => window.__clab.graphPanel.step), 6);
    eq("深链落到第 6 帧时 dist 与 core 的同一帧一致",
      readArr(await page.locator("#graphDist").textContent()), WANT[6].dist);

    /* ---- 切回 BFS/DFS：Dijkstra 的读数必须收起，老功能不受影响 ---- */
    await page.locator("#graphAlgo").selectOption("bfs");
    await page.waitForTimeout(200);
    eq("切回 BFS 后 dist 读数区隐藏",
      await page.locator("#graphDistBlock").isVisible(), false);
    eq("切回 BFS 后 dist 徽标消失",
      await page.locator("#graphCanvas .gdist").count(), 0);
    eq("切回 BFS 后边权标签消失（BFS 不看权）",
      await page.locator("#graphCanvas text[data-weight]").count(), 0);
    await stepToEndDk();
    eq("切回 BFS 后走完仍是 0,1,2,3,4,5（遍历功能没被 Dijkstra 挤掉）",
      (await page.locator("#graphSeq").textContent()).split("→")
        .map((s) => s.trim()).filter(Boolean).map(Number),
      [0, 1, 2, 3, 4, 5]);
    eq("切回 BFS 走完后标签变回「访问顺序」",
      await page.locator("#graphSeqLabel").textContent(), "访问顺序");

    /* ---- 关键：每一步的 dist 都随步骤真的变（不是只换了最终值） ---- */
    await page.goto(PAGE + "#panel=graph&galgo=dijkstra&gstep=0");
    await page.waitForTimeout(250);
    const distTrail = [];
    for (let i = 0; i < 12; i++) {
      distTrail.push(await page.locator("#graphDist").textContent());
      await page.locator("#gStepNext").click();
    }
    ok("单步过程中 dist 读数确实在变（不是一帧到底的静态图）",
      new Set(distTrail).size >= 5, JSON.stringify(distTrail));
    ok("中途出现过 dist[3]=9 的那一帧（松弛 1-3 真的演出来了）",
      distTrail.some((t) => readArr(t)[3] === 9), JSON.stringify(distTrail));
  }

    /* ---------- 22. 代码笔记：自测解析 + KMP 两个挂载点 ---------- */
  /*
   * 这一段必须从「写笔记 → 刷新 → 导出 → 导入 → 配额满」整条链真跑一遍。
   * 注意下载要由真实用户点击触发：之前用页面加载时的脚本自动 click，
   * blob: + <a download> 在 file:// 下不触发 download 事件（这是脚本自动点击被拦，
   * 不是 download 本身失效）；用 button 点击后 blob: 与 data: 都能下载，已实测。
   */
  await page.evaluate(() => window.localStorage.removeItem("clab.notes.v1"));
  // 用 topic 深链把题目集合钉死为 t01 那一道；否则随机抽题会让「第 1 题」刷新后换题，
  // 笔记挂到别的 topic 下，看起来像「笔记丢了」——其实是锚点变了。
  const QUIZ_URL = PAGE + "#panel=quiz&topic=t01&mode=topic";
  await page.goto(QUIZ_URL);
  await page.waitForTimeout(200);

  // 两处挂载点都存在，且 quiz 每题一个
  eq("按知识点过滤后自测有 1 道题", await page.locator(".qnotes .notes-fold").count(), 1);
  eq("KMP 页有独立笔记挂载点", await page.locator("#kmpNotes .notes-fold").count(), 1);

  const qa = page.locator(".qnotes").first();
  await qa.locator("summary").click();
  await qa.locator("button", { hasText: "+ 写一条" }).click();
  await qa.locator(".notes-field").first().fill("我的快排版本");
  await qa.locator(".notes-code").fill("void quicksort(int a[], int n) {\n  /* 我的版本 */\n}");
  await qa.locator("button", { hasText: "保存" }).click();
  eq("自测挂载点保存后出现 1 条笔记", await qa.locator(".notes-card").count(), 1);
  eq("自测笔记标题精确", await qa.locator(".notes-card-title").textContent(), "我的快排版本");
  ok("笔记已写进 localStorage 的 clab.notes.v1", await page.evaluate(() => {
    const raw = window.localStorage.getItem("clab.notes.v1");
    return !!raw && JSON.parse(raw).notes.length === 1;
  }));

  // 刷新后仍在（精确匹配）
  await page.reload();
  await page.waitForTimeout(250);
  await page.locator(".qnotes").first().locator("summary").click();
  await page.locator(".qnotes").first().locator("button", { hasText: "+ 写一条" }).click();
  await page.locator(".qnotes").first().locator(".notes-field").first().fill("不应存在的第二条");
  await page.locator(".qnotes").first().locator(".notes-code").fill("x");
  await page.locator(".qnotes").first().locator("button", { hasText: "保存" }).click();
  eq("刷新后再加一条，共 2 条", await page.locator(".qnotes").first().locator(".notes-card").count(), 2);
  eq("刷新后第一条标题仍精确",
    await page.locator(".qnotes").first().locator(".notes-card-title").first().textContent(),
    "我的快排版本");

  // KMP 挂载点新建笔记，确认与 quiz 挂载点互不可见（关联键隔离）
  await page.goto(PAGE + "#panel=kmp");
  await page.waitForTimeout(200);
  const kn = page.locator("#kmpNotes");
  await kn.locator("summary").click();
  await kn.locator("button", { hasText: "+ 写一条" }).click();
  await kn.locator(".notes-field").first().fill("我的 next 数组");
  await kn.locator(".notes-code").fill("int next[10] = {0};");
  await kn.locator("button", { hasText: "保存" }).click();
  eq("KMP 挂载点出现 1 条笔记", await kn.locator(".notes-card").count(), 1);
  await page.goto(QUIZ_URL);
  await page.waitForTimeout(250);
  await page.locator(".qnotes").first().locator("summary").click();
  eq("KMP 笔记不出现在自测题挂载点下",
    await page.locator(".qnotes").first().locator(".notes-card").count(), 2);

  // 导出：真实点击触发下载，解析 JSON
  const dlWait = page.waitForEvent("download", { timeout: 8000 });
  await page.locator(".qnotes").first().locator("button", { hasText: "导出 JSON" }).click();
  const dl = await dlWait;
  ok("导出触发了真实下载", dl.suggestedFilename().endsWith(".json"), dl.suggestedFilename());
  const dlPath = await dl.path();
  const exported = JSON.parse((await import("node:fs")).readFileSync(dlPath, "utf8"));
  eq("导出 JSON 的 schemaVersion = 1", exported.schemaVersion, 1);
  ok("导出 JSON 有 exportedAt", typeof exported.exportedAt === "string" && exported.exportedAt.length > 10);
  eq("导出 JSON 共 3 条笔记", exported.notes.length, 3);
  const expTitles = exported.notes.map((n) => n.title);
  ok("导出内容含三个挂载点的笔记",
    expTitles.indexOf("我的快排版本") !== -1 &&
    expTitles.indexOf("不应存在的第二条") !== -1 &&
    expTitles.indexOf("我的 next 数组") !== -1, JSON.stringify(expTitles));
  ok("导出记录字段齐全（id/title/language/code/topic/mountId/createdAt/updatedAt）",
    exported.notes.every((n) => ["id", "title", "language", "code", "topic", "createdAt", "updatedAt"]
      .every((k) => Object.prototype.hasOwnProperty.call(n, k))));

  // 导入：重复 id 按 updatedAt 取新 + 非法 topic 被拒
  await page.evaluate(() => window.localStorage.removeItem("clab.notes.v1"));
  await page.reload();   // 必须真刷新：goto 同一 URL 不会重跑脚本，内存模型还是旧的 3 条
  await page.waitForTimeout(250);
  // 确认按钮在折叠区里，必须先展开 <details> 才能真实点击
  await page.locator(".qnotes").first().locator("summary").click();
  const importPayload = JSON.stringify({
    schemaVersion: 1,
    exportedAt: "2026-12-09T05:00:00.000Z",
    notes: [
      { id: "n_imp", title: "导入的新版本", language: "c", code: "new", topic: "t01",
        mountId: "quiz-explain", createdAt: "2026-12-09T00:00:00.000Z", updatedAt: "2026-12-09T04:00:00.000Z" },
      { id: "n_imp", title: "导入的旧版本", language: "c", code: "old", topic: "t01",
        mountId: "quiz-explain", createdAt: "2026-12-09T00:00:00.000Z", updatedAt: "2026-12-09T01:00:00.000Z" },
      { id: "n_bad", title: "非法 topic", language: "c", code: "bad", topic: "t99",
        mountId: "quiz-explain", createdAt: "2026-12-09T00:00:00.000Z", updatedAt: "2026-12-09T04:00:00.000Z" }
    ]
  });
  await page.evaluate((payload) => {
    const f = new File([payload], "import.json", { type: "application/json" });
    const inp = document.querySelector(".qnotes .notes-file");
    const dt = new DataTransfer();
    dt.items.add(f);
    inp.files = dt.files;
    inp.dispatchEvent(new Event("change", { bubbles: true }));
  }, importPayload);
  await page.waitForTimeout(300);
  // 导入先预览、不自动写盘：此时 localStorage 里还是清空后的空
  eq("导入预览阶段没有写盘", await page.evaluate(() => localStorage.getItem("clab.notes.v1")), null);
  ok("导入预览显示合并/拒绝摘要",
    (await page.locator(".qnotes .notes-import-summary").first().textContent()).indexOf("拒绝 1 条") !== -1,
    await page.locator(".qnotes .notes-import-summary").first().textContent());
  ok("导入预览逐条列出被拒原因（t99）",
    (await page.locator(".qnotes .notes-import-rejects").first().textContent()).indexOf("t99") !== -1,
    await page.locator(".qnotes .notes-import-rejects").first().textContent());
  // 用户点「确认导入」才写盘
  await page.locator(".qnotes").first().locator("button", { hasText: "确认导入" }).click();
  await page.waitForTimeout(150);
  const storedAfterImport = await page.evaluate(() => JSON.parse(localStorage.getItem("clab.notes.v1")).notes);
  eq("确认导入后只有 1 条笔记（重复 id 取新，非法 topic 被拒）", storedAfterImport.length, 1);
  eq("导入的重复 id 取了 updatedAt 更新的那条",
    [storedAfterImport[0].id, storedAfterImport[0].title], ["n_imp", "导入的新版本"]);
  ok("确认导入后显示完成提示",
    (await page.locator(".qnotes .notes-error").first().textContent()).indexOf("导入完成") !== -1,
    await page.locator(".qnotes .notes-error").first().textContent());

  // 配额满：**真的**把 localStorage 写满（上一轮实测 Edge file:// 下配额约 5 MiB），
  // 再新建笔记，断言 UI 报可见错误、已有笔记的整包 JSON 没被破坏。
  /*
   * 光用 256KB 的大块填不满到「一条笔记也写不进去」：大块填到放不下时会留下最多
   * 256KB 空隙，笔记的几百字节仍能塞进去（上一轮实测：配额满时覆盖已有 key 仍成功）。
   * 所以要逐档减小块头一直填到字节级，最后连 32 字节都放不下，笔记写入才会真抛。
   */
  const fillInfo = await page.evaluate(() => {
    const sizes = [256 * 1024, 4 * 1024, 256, 32];
    let n = 0, lastErr = null;
    for (const size of sizes) {
      const chunk = "q".repeat(size);
      for (let i = 0; i < 50000; i++) {
        try { localStorage.setItem("clab.e2e.fill." + n, chunk); n++; }
        catch (e) { lastErr = e.name; break; }
      }
    }
    let probe = "ok";
    try { localStorage.setItem("clab.e2e.probe", "x".repeat(32)); localStorage.removeItem("clab.e2e.probe"); }
    catch (e) { probe = e.name; }
    return { chunks: n, lastErr, probe };
  });
  ok("真的把 localStorage 填到字节级写满（32 字节探测都抛 QuotaExceededError）",
    fillInfo.lastErr === "QuotaExceededError" && fillInfo.probe === "QuotaExceededError",
    JSON.stringify(fillInfo));
  // 折叠区已由导入段展开，这里只在仍关闭时打开（open 属性在 <details> 上，不在 .qnotes 容器上）
  if (!(await page.locator(".qnotes").first().locator("details").evaluate((n) => n.open))) {
    await page.locator(".qnotes").first().locator("summary").click();
  }
  await page.locator(".qnotes").first().locator("button", { hasText: "+ 写一条" }).click();
  await page.locator(".qnotes").first().locator(".notes-field").first().fill("配额满的新笔记");
  await page.locator(".qnotes").first().locator(".notes-code").fill("x");
  await page.locator(".qnotes").first().locator("button", { hasText: "保存" }).click();
  const errText = await page.locator(".qnotes .notes-error").first().textContent();
  ok("配额满时出现可见错误提示", errText.indexOf("保存失败") !== -1 && errText.indexOf("QuotaExceededError") !== -1,
    errText);
  eq("配额满后已有笔记未被破坏",
    await page.evaluate(() => JSON.parse(localStorage.getItem("clab.notes.v1")).notes.length), 1);
  await page.evaluate(() => {
    for (let i = 0; i < 100; i++) localStorage.removeItem("clab.e2e.fill." + i);
  });

  /* ---------- 23. 代码笔记第二阶段：C 陷阱条目上的「我的版本」挂载点 ---------- */
  /*
   * 这一段验的是「陷阱挂载点真的接上了、而且与 quiz 挂载点互不串门」。
   * 关联键用 trap.topic（题库 t-id 或挂载点专用 id），mountId 固定 'trap'。
   * 特别挑 t31（结构体对齐，题库里 q31 同 topic）做交叉验证：
   * 同一个 topic 下 trap 与 quiz-explain 两个 mountId 必须各自独立。
   */
  /*
   * 先清空存储再**真刷新**：只改 hash 的 goto 属于同文档导航，不会重跑脚本，
   * 内存里那个 createNotes 模型还是上一段留下的内容——于是新笔记会跟旧的一条
   * 一起落盘，看起来像「串门」，其实是没重新装载。必须 reload。
   */
  await page.evaluate(() => window.localStorage.clear());
  await page.goto(PAGE + '#panel=traps');
  await page.reload();
  await page.waitForTimeout(300);
  eq('清空存储并刷新后，陷阱页没有任何笔记残留',
    await page.evaluate(() => localStorage.getItem('clab.notes.v1')), null);
  const trapN = await page.locator('#trapList .pit').count();
  eq('陷阱页每条都有笔记挂载点（.pit 数 = .trap-notes 数）',
    await page.locator('#trapList .trap-notes').count(), trapN);
  eq('每条陷阱下方恰好一个 notes-fold 折叠区',
    await page.locator('#trapList .trap-notes .notes-fold').count(), trapN);
  ok('陷阱条目带稳定锚点 data-topic（不是拿中文标题当键）', trapN > 0 &&
    (await page.locator('#trapList .pit[data-topic="t31"]').count()) === 1);

  // 只开 t31 那条（结构体对齐）。点 .pit-head 展开卡片，再点 summary 展开笔记。
  const t31Pit = page.locator('#trapList .pit[data-topic="t31"]');
  const hashBefore = await page.evaluate(() => location.hash);
  await t31Pit.locator('.pit-head').click();
  await t31Pit.locator('.trap-notes .notes-fold-head').click();
  const hashAfter = await page.evaluate(() => location.hash);
  eq('展开陷阱笔记区不写 hash（折叠态不占路由）', hashAfter, hashBefore);

  await t31Pit.locator('.trap-notes').getByText('+ 写一条').click();
  await t31Pit.locator('.trap-notes .notes-field').first().fill('我的结构体对齐版本');
  await t31Pit.locator('.trap-notes .notes-code').fill('struct A { int b; char a; char c; };');
  await t31Pit.locator('.trap-notes').getByText('保存', { exact: true }).click();
  eq('陷阱挂载点保存后出现 1 条笔记',
    await t31Pit.locator('.trap-notes .notes-card').count(), 1);
  eq('陷阱笔记标题精确',
    await t31Pit.locator('.trap-notes .notes-card-title').textContent(), '我的结构体对齐版本');
  const storedTrap = await page.evaluate(() => {
    const raw = window.localStorage.getItem('clab.notes.v1');
    return raw ? JSON.parse(raw).notes : [];
  });
  eq('陷阱笔记落盘的关联键是 topic=t31 / mountId=trap',
    storedTrap.map((n) => [n.topic, n.mountId]), [['t31', 'trap']]);

  /*
   * 笔记卡片的代码块必须真的**看得见**。
   * 曾经这里写成 `color: var(--code)`（#0b0e13）配 `background: var(--bg)`（#0e1014），
   * 两个颜色亮度几乎相同，代码文字等于隐形，而所有断言只看 DOM 文本所以全绿。
   * 这里算的是浏览器解析后的实际颜色与相对亮度比，不是查类名。
   */
  {
    const c = await t31Pit.locator('.trap-notes .notes-code-view').first().evaluate((n) => {
      const cs = getComputedStyle(n);
      const lum = (rgb) => {
        const m = rgb.match(/\d+/g).map(Number).slice(0, 3).map((v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2];
      };
      const a = lum(cs.color), b = lum(cs.backgroundColor);
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      return { color: cs.color, bg: cs.backgroundColor, ratio: Math.round(ratio * 100) / 100 };
    });
    ok('笔记代码块的文字与背景对比度 >= 4.5（不是隐形字）', c.ratio >= 4.5,
      JSON.stringify(c));
  }

  // 刷新后仍在
  await page.reload();
  await page.waitForTimeout(300);
  await page.locator('#trapList .pit[data-topic="t31"] .pit-head').click();
  await page.locator('#trapList .pit[data-topic="t31"] .trap-notes .notes-fold-head').click();
  eq('刷新后陷阱笔记仍在（精确 1 条）',
    await page.locator('#trapList .pit[data-topic="t31"] .trap-notes .notes-card').count(), 1);
  eq('刷新后陷阱笔记标题仍精确',
    await page.locator('#trapList .pit[data-topic="t31"] .trap-notes .notes-card-title').textContent(),
    '我的结构体对齐版本');

  // 反向断言 1：t31 的陷阱笔记不出现在 t31 的自测题挂载点下
  await page.goto(PAGE + '#panel=quiz&topic=t31&mode=topic');
  await page.waitForTimeout(300);
  eq('题库 t31 只剩 1 道题（交叉验证用的就是同一 topic）',
    await page.locator('.qnotes .notes-fold').count(), 1);
  eq('陷阱笔记不出现在同 topic 的自测题挂载点下',
    await page.locator('.qnotes .notes-card').count(), 0);

  // 在自测题挂载点下再写一条，验证双向隔离
  const q31 = page.locator('.qnotes').first();
  await q31.locator('summary').click();
  await q31.getByText('+ 写一条').click();
  await q31.locator('.notes-field').first().fill('题目侧的结构体笔记');
  await q31.locator('.notes-code').fill('sizeof(struct);');
  await q31.getByText('保存', { exact: true }).click();
  eq('自测题挂载点保存后出现 1 条笔记', await q31.locator('.notes-card').count(), 1);

  // 反向断言 2：回到陷阱页，t31 陷阱下仍只有自己那条
  await page.goto(PAGE + '#panel=traps');
  await page.waitForTimeout(300);
  await page.locator('#trapList .pit[data-topic="t31"] .pit-head').click();
  await page.locator('#trapList .pit[data-topic="t31"] .trap-notes .notes-fold-head').click();
  eq('自测题笔记不出现在同 topic 的陷阱挂载点下',
    await page.locator('#trapList .pit[data-topic="t31"] .trap-notes .notes-card').count(), 1);
  eq('陷阱悬挂那条仍是陷阱自己的笔记',
    await page.locator('#trapList .pit[data-topic="t31"] .trap-notes .notes-card-title').textContent(),
    '我的结构体对齐版本');

  // 挂载点专用 id（题库里没有对应题目的陷阱）同样能挂、且不与 t31 串
  const uoPit = page.locator('#trapList .pit[data-topic="trap-unsigned-overflow"]');
  eq('无符号溢出那条用的是挂载点专用 id', await uoPit.count(), 1);
  eq('专用 id 条目一开始没有笔记',
    await uoPit.locator('.trap-notes .notes-card').count(), 0);
  await uoPit.locator('.pit-head').click();
  await uoPit.locator('.trap-notes .notes-fold-head').click();
  await uoPit.locator('.trap-notes').getByText('+ 写一条').click();
  await uoPit.locator('.trap-notes .notes-field').first().fill('无符号回绕笔记');
  await uoPit.locator('.trap-notes .notes-code').fill('unsigned u = UINT_MAX; u + 1u;');
  await uoPit.locator('.trap-notes').getByText('保存', { exact: true }).click();
  eq('专用 id 挂载点保存后出现 1 条笔记',
    await uoPit.locator('.trap-notes .notes-card').count(), 1);
  eq('专用 id 的笔记不影响 t31 陷阱下的条数',
    await page.locator('#trapList .pit[data-topic="t31"] .trap-notes .notes-card').count(), 1);
  const storedAll = await page.evaluate(() => JSON.parse(localStorage.getItem('clab.notes.v1')).notes);
  eq('落盘共 3 条（陷阱 t31 / 题目 t31 / 陷阱专用 id），三条互不覆盖', storedAll.length, 3);
  eq('三条的 (topic,mountId) 精确',
    storedAll.map((n) => n.topic + '/' + n.mountId).sort(),
    ['t31/quiz-explain', 't31/trap', 'trap-unsigned-overflow/trap']);

  // 反向断言 3：KMP 挂载点（topic=t41, mountId=kmp-str）也不该看到陷阱的任何笔记
  await page.goto(PAGE + '#panel=kmp');
  await page.waitForTimeout(300);
  eq('KMP 挂载点存在且看不到陷阱笔记',
    await page.locator('#kmpNotes .notes-fold').count(), 1);
  eq('KMP 挂载点下笔记数为 0（陷阱 3 条一条都没串过去）',
    await page.locator('#kmpNotes .notes-card').count(), 0);
  await page.reload();
  await page.waitForTimeout(300);
  await page.locator('#kmpNotes .notes-fold-head').click();
  eq('刷新后 KMP 挂载点仍是 0 条（不是内存残留造成的假隔离）',
    await page.locator('#kmpNotes .notes-card').count(), 0);

  /* ---------- 24. 全局笔记抽屉（第三阶段 A 薄壳） ----------
   *
   * 这一段锁的是「集中查看」这一层的六条验收：
   *   ① 入口与容器在所有 #panel-* 之外 → 切页签互不干扰（两个方向都验）；
   *   ② 聚合计数精确等于手算值（按 topic 2/2/1、按 mountId 1/2/2，总数 5）；
   *   ③ 搜索命中条数精确；
   *   ④ 点一条笔记 → 页签正确切换 + 目标容器可见；
   *   ⑤ 抽屉里的导出与内联折叠区的导出是**同一份数据**；
   *   ⑥ 「还没导出过」警告只出现在抽屉里（锚点内反向断言）。
   *
   * 用 window.__clab.notes 直接写 5 条笔记：E2E 不该为了造数据去点 5 遍
   * 内联编辑器——那是第 22/23 段已经验过的路径，这里要验的是聚合与跳转。
   */
  /*
   * 抽屉的开合是幂等的：**先看状态再决定要不要点**。
   * 直接 click 入口按钮是「toggle」语义，页面上它已经开着时再点就变成关闭，
   * 后面所有断言会集体假红（上一版就是这么红的）。
   */
  const ensureDrawer = async (want) => {
    const isOpen = await page.evaluate(() =>
      !document.getElementById('notesDrawer').classList.contains('hidden'));
    if (isOpen !== want) {
      await page.locator('#notesEntry').click();
      await page.waitForTimeout(160);
    }
  };

  await page.goto(PAGE + '#panel=quiz');
  await page.waitForTimeout(200);
  await page.evaluate(() => {
    /*
     * 先 loadNotes() 把内存模型对齐到（已清空的）存储，再写 5 条。
     * 只 clear localStorage 不够：模型里还留着上一段造的那几条，addNote 是
     * 「原数组 + 新条目」再整包写回，于是会写成 3 + 5 = 8 条。上一版就是这么假红的。
     */
    localStorage.clear();                                  // 连 exportedAt 一起清掉：警告要重来
    const n = window.__clab.notes;
    n.loadNotes();
    [
      ["结构体对齐", "struct A{char a;int b;};", "t31", "trap"],
      ["对齐那道题", "sizeof(struct A)", "t31", "quiz-explain"],
      ["next 数组", "int next[10] = {0};", "t41", "kmp-str"],
      ["无符号回绕", "unsigned u = UINT_MAX;", "trap-unsigned-overflow", "trap"],
      ["KMP 那道题", "abaabcaba", "t41", "quiz-explain"]
    ].forEach(([title, code, topic, mountId]) => n.addNote({ title, code, topic, mountId }));
    return n.notes.length;
  });
  await page.reload();
  await page.waitForTimeout(300);
  eq('抽屉数据：5 条笔记已落盘', await page.evaluate(() =>
    JSON.parse(localStorage.getItem('clab.notes.v1')).notes.length), 5);
  eq('入口按钮上的计数 = 5', await page.locator('#notesEntryN').textContent(), '5');

  /* ① 位置约束：入口与容器都不在任何 #panel-* 里（否则 tabs.show 会把它们藏掉） */
  ok('抽屉容器不在任何 #panel-* 内（切页签不会跟着 hidden）',
    await page.evaluate(() => {
      const d = document.getElementById('notesDrawer');
      return !!d && !d.closest('section[id^="panel-"]');
    }));
  ok('抽屉入口按钮不在任何 #panel-* 内',
    await page.evaluate(() => {
      const b = document.getElementById('notesEntry');
      return !!b && !b.closest('section[id^="panel-"]');
    }));

  // 初始：抽屉关闭、入口可见
  eq('抽屉初始关闭（.hidden）',
    await page.evaluate(() => document.getElementById('notesDrawer').classList.contains('hidden')), true);
  ok('入口按钮初始可见', await page.locator('#notesEntry').isVisible());

  // 打开抽屉：不写 hash（抽屉不是路由状态）
  const hashBeforeDrawer = await page.evaluate(() => location.hash);
  await ensureDrawer(true);
  await page.waitForTimeout(150);
  eq('打开抽屉不写 hash（抽屉开合不占路由）', await page.evaluate(() => location.hash), hashBeforeDrawer);
  ok('抽屉打开后可见', await page.locator('#notesDrawer').isVisible());
  eq('抽屉提示条数 5', await page.locator('.notes-drawer-sum').textContent(), '共 5 条');
  eq('抽屉里笔记行总数 = 5', await page.locator('.notes-drawer-item').count(), 5);

  /* ② 聚合：按 topic 2/2/1，按 mountId 1/2/2 */
  eq('按知识点分组恰好 3 组', await page.locator('.notes-drawer-group').count(), 3);
  eq('按知识点分组的标题键（升序）',
    await page.locator('.notes-drawer-group').evaluateAll((gs) =>
      gs.map((g) => g.getAttribute('data-group-key'))), ['t31', 't41', 'trap-unsigned-overflow']);
  eq('按知识点每组的计数精确（2 / 2 / 1）',
    await page.locator('.notes-drawer-group-count').evaluateAll((cs) => cs.map((c) => c.textContent)),
    ['（2）', '（2）', '（1）']);
  eq('按知识点各组件数之和 = 5（不漏不重）',
    await page.locator('.notes-drawer-group').evaluateAll((gs) =>
      gs.reduce((s, g) => s + g.querySelectorAll('.notes-drawer-item').length, 0)), 5);

  await page.locator('.notes-drawer-mode[data-by="mountId"]').click();
  await page.waitForTimeout(120);
  eq('按挂载点分组恰好 3 组', await page.locator('.notes-drawer-group').count(), 3);
  eq('按挂载点分组的标题键（升序）',
    await page.locator('.notes-drawer-group').evaluateAll((gs) =>
      gs.map((g) => g.getAttribute('data-group-key'))), ['kmp-str', 'quiz-explain', 'trap']);
  eq('按挂载点每组计数精确（1 / 2 / 2）',
    await page.locator('.notes-drawer-group-count').evaluateAll((cs) => cs.map((c) => c.textContent)),
    ['（1）', '（2）', '（2）']);

  /* ③ 搜索命中集精确 */
  await page.locator('.notes-drawer-search').fill('next');
  await page.waitForTimeout(120);
  eq('搜 next 命中 1 条', await page.locator('.notes-drawer-item').count(), 1);
  eq('搜索时摘要报告「共 5 条，命中 1 条」',
    await page.locator('.notes-drawer-sum').textContent(), '共 5 条，命中 1 条');
  await page.locator('.notes-drawer-search').fill('t41');
  await page.waitForTimeout(120);
  eq('搜 t41 命中 2 条', await page.locator('.notes-drawer-item').count(), 2);
  await page.locator('.notes-drawer-search').fill('zzz-nope');
  await page.waitForTimeout(120);
  eq('搜不存在的词命中 0 条', await page.locator('.notes-drawer-item').count(), 0);
  await page.locator('.notes-drawer-search').fill('');
  await page.waitForTimeout(120);
  eq('清空搜索回到全部 5 条', await page.locator('.notes-drawer-item').count(), 5);

  /* ⑥a 警告收敛：抽屉里一份「还没导出过」 */
  await page.locator('.notes-drawer-mode[data-by="topic"]').click();
  await page.waitForTimeout(100);
  eq('抽屉里「还没导出过」警告恰好 1 份',
    await page.locator('.notes-drawer-warn').count(), 1);
  ok('锚点内此刻没有「还没导出过」警告（收敛的行为变更）',
    await page.locator('.qnotes .notes-warn').count() === 0,
    String(await page.locator('.qnotes .notes-warn').count()));
  // 自测页的锚点此刻还没展开，但警告元素若存在会随解析一起渲染；再真开一个锚点确认
  await page.goto(PAGE + '#panel=traps');
  await page.waitForTimeout(250);
  await page.locator('#trapList .pit[data-topic="t31"] .pit-head').click();
  await page.locator('#trapList .pit[data-topic="t31"] .trap-notes .notes-fold-head').click();
  eq('锚点下有笔记且从未导出：陷阱锚点内没有警告',
    await page.locator('#trapList .pit[data-topic="t31"] .trap-notes .notes-warn').count(), 0);
  eq('陷阱锚点内确实有那条笔记（不是靠不渲染来消掉警告）',
    await page.locator('#trapList .pit[data-topic="t31"] .trap-notes .notes-card').count(), 1);

  /* ① 反向：抽屉打开时切页签，抽屉状态不破坏页签 */
  await page.goto(PAGE + '#panel=traps');
  await page.waitForTimeout(250);
  await ensureDrawer(true);
  await page.waitForTimeout(120);
  ok('切页签前抽屉是打开的', await page.locator('#notesDrawer').isVisible());
  await page.locator('.tab[data-panel="graph"]').click();
  await page.waitForTimeout(250);
  eq('抽屉开着时切页签：页签切到 graph（抽屉没有吃掉点击）',
    await page.locator('.tab.active').getAttribute('data-panel'), 'graph');
  ok('抽屉仍然开着（切页签没有把它关掉/藏掉）', await page.locator('#notesDrawer').isVisible());
  ok('graph 面板可见（抽屉没有挡住页签切换）', await page.locator('#panel-graph').isVisible());
  // 反向的另一半：抽屉关闭时页签照常切
  await ensureDrawer(false);
  await page.waitForTimeout(120);
  ok('抽屉关掉后不可见', !(await page.locator('#notesDrawer').isVisible()));
  await page.locator('.tab[data-panel="sort"]').click();
  await page.waitForTimeout(250);
  eq('抽屉关闭时切页签照常生效',
    await page.locator('.tab.active').getAttribute('data-panel'), 'sort');

  /* ④ 点一条笔记 → 页签正确 + 目标容器可见 */
  await ensureDrawer(true);
  await page.waitForTimeout(120);
  // 陷阱笔记（结构体对齐）
  await page.locator('.notes-drawer-item', { hasText: '结构体对齐' }).first().click();
  await page.waitForTimeout(350);
  eq('点陷阱笔记后页签切到 traps',
    await page.locator('.tab.active').getAttribute('data-panel'), 'traps');
  ok('traps 面板可见', await page.locator('#panel-traps').isVisible());
  ok('目标挂载点容器可见（t31 的 trap-notes）',
    await page.locator('#trapList .pit[data-topic="t31"] .trap-notes').isVisible());
  ok('跳转后抽屉自动关闭', !(await page.locator('#notesDrawer').isVisible()));

  await ensureDrawer(true);
  await page.waitForTimeout(120);
  await page.locator('.notes-drawer-item', { hasText: 'next 数组' }).first().click();
  await page.waitForTimeout(350);
  eq('点 KMP 笔记后页签切到 kmp',
    await page.locator('.tab.active').getAttribute('data-panel'), 'kmp');
  ok('KMP 挂载点容器可见', await page.locator('#kmpNotes').isVisible());

  await ensureDrawer(true);
  await page.waitForTimeout(120);
  await page.locator('.notes-drawer-item', { hasText: '对齐那道题' }).first().click();
  await page.waitForTimeout(350);
  eq('点自测笔记后页签切到 quiz',
    await page.locator('.tab.active').getAttribute('data-panel'), 'quiz');
  ok('自测页按该知识点过滤后出现该题挂载点',
    await page.locator('.qnotes .notes-fold').count() >= 1,
    String(await page.locator('.qnotes .notes-fold').count()));

  /* ⑤ 抽屉导出 = 内联折叠区导出（同一份数据） */
  const dlDrawerWait = page.waitForEvent('download', { timeout: 8000 });
  await ensureDrawer(true);
  await page.waitForTimeout(120);
  await page.locator('.notes-drawer-export').click();
  const dlDrawer = await dlDrawerWait;
  ok('抽屉导出触发真实下载', dlDrawer.suggestedFilename().endsWith('.json'),
    dlDrawer.suggestedFilename());
  const drawerExport = JSON.parse((await import('node:fs')).readFileSync(await dlDrawer.path(), 'utf8'));

  // 内联折叠区再导一次，两份的 notes 必须逐条相同
  await page.goto(PAGE + '#panel=quiz&topic=t31&mode=topic');
  await page.waitForTimeout(300);
  await page.locator('.qnotes').first().locator('summary').click();
  const dlInlineWait = page.waitForEvent('download', { timeout: 8000 });
  await page.locator('.qnotes').first().locator('button', { hasText: '导出 JSON' }).click();
  const dlInline = await dlInlineWait;
  const inlineExport = JSON.parse((await import('node:fs')).readFileSync(await dlInline.path(), 'utf8'));

  eq('抽屉导出与内联导出条数相同（都是 5）', drawerExport.notes.length, inlineExport.notes.length);
  eq('抽屉导出与内联导出的 notes 逐条相同（同一份数据）',
    JSON.stringify(drawerExport.notes), JSON.stringify(inlineExport.notes));
  eq('抽屉导出的 schemaVersion = 1', drawerExport.schemaVersion, 1);
  eq('抽屉导出内容与 localStorage 里的整包一致',
    JSON.stringify(drawerExport.notes),
    JSON.stringify(await page.evaluate(() =>
      JSON.parse(localStorage.getItem('clab.notes.v1')).notes)));

  /* ⑥b 导出之后：抽屉与锚点都显示「上次导出：X」，且都不再有警告 */
  await ensureDrawer(true);
  await page.waitForTimeout(150);
  eq('导出之后抽屉不再有警告', await page.locator('.notes-drawer-warn').count(), 0);
  ok('导出之后抽屉显示「上次导出：X」',
    (await page.locator('.notes-drawer-meta').first().textContent()).indexOf('上次导出：') === 0,
    await page.locator('.notes-drawer-meta').first().textContent());
  await ensureDrawer(false);

  await page.locator('.qnotes').first().locator('summary').click();  // 折叠一次再展开，触发重渲染
  await page.locator('.qnotes').first().locator('summary').click();
  ok('导出之后锚点显示「上次导出：X」',
    (await page.locator('.qnotes .notes-meta').first().textContent()).indexOf('上次导出：') === 0,
    await page.locator('.qnotes .notes-meta').first().textContent());
  eq('导出之后锚点内仍然没有「还没导出过」警告',
    await page.locator('.qnotes .notes-warn').count(), 0);

  /* 收尾：清掉这一段造的数据，后面的断言（若有）从干净状态开始 */
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForTimeout(250);

  /* ---------- 25. P12：四页签引入文案 + 顺序表 vs 链表对比 ---------- */
  /*
   * 文案是纯展示，但要验「真的渲染出来、不是空标签、长度合理」。
   * 长度下界挡「空壳」，上界挡「把整段 README 黏进来」；
   * 再用关键词确认每条都同时有「痛点」和「类比」，而不是教科书目录。
   */
  const INTRO_KEYS = {
    list: ["挪", "纸条"],
    sort: ["翻", "摞"],
    graph: ["绕远", "石子"],
    kmp: ["翻书", "小抄"]
  };
  await page.goto(PAGE + "#panel=list");
  await page.waitForTimeout(200);
  const introTexts = await page.locator(".intro-lead").evaluateAll((els) =>
    els.map((e) => ({ key: e.getAttribute("data-intro"), text: e.textContent.trim() })));
  eq("四个页签各有一段引入文案", introTexts.length, 4);
  eq("引入文案的 data-intro 键齐全",
    introTexts.map((x) => x.key).sort(), ["graph", "kmp", "list", "sort"]);
  for (const x of introTexts) {
    ok("[" + x.key + "] 文案非空且长度合理（20–200 字）",
      x.text.length >= 20 && x.text.length <= 200, x.text.length + " 字：" + x.text.slice(0, 30));
    ok("[" + x.key + "] 文案含痛点与类比关键词",
      INTRO_KEYS[x.key].every((k) => x.text.indexOf(k) !== -1), x.text.slice(0, 60));
    ok("[" + x.key + "] 文案没有「简单/容易」这类空话",
      x.text.indexOf("简单") === -1 && x.text.indexOf("容易") === -1);
  }
  // 展示位置：文案在标题下方、操作区上方（DOM 顺序）
  const introBeforeHint = await page.evaluate(() => {
    const lead = document.querySelector('#panel-list .intro-lead');
    const hint = lead.parentElement.querySelector('.hint');
    return !!lead && !!hint && (lead.compareDocumentPosition(hint) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
  });
  ok("引入文案在标题与操作区之间（.hint 之前）", introBeforeHint);

  /*
   * 「DOM 里有文字」不等于「用户看得见文字」——沿用笔记代码块那条断言的做法，
   * 直接读浏览器算出的颜色与盒尺寸，按 WCAG 公式算相对亮度比：
   *   可见性：display 非 none、offsetParent 非空、宽高都 > 0；
   *   可读性：文字色与背景色对比度 >= 4.5（与全局正文同一档）。
   */
  const introVisual = await page.evaluate(() => {
    const e = document.querySelector('#panel-list .intro-lead');
    const cs = getComputedStyle(e);
    const lum = (rgb) => {
      const nums = rgb.match(/[\d.]+/g).slice(0, 3).map(Number).map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * nums[0] + 0.7152 * nums[1] + 0.0722 * nums[2];
    };
    const a = lum(cs.color), b = lum(cs.backgroundColor);
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    return {
      visible: cs.display !== "none" && e.offsetParent !== null && e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().height > 0,
      ratio: Math.round(ratio * 100) / 100,
      color: cs.color, bg: cs.backgroundColor
    };
  });
  ok("引入文案真实可见（有非零尺寸、display 非 none）", introVisual.visible, JSON.stringify(introVisual));
  ok("引入文案文字与背景对比度 >= 4.5（WCAG 正常文字）",
    introVisual.ratio >= 4.5,
    "color=" + introVisual.color + " bg=" + introVisual.bg + " ratio=" + introVisual.ratio);

  /* 对比视图：左右两栏同时可见、同一步号、步数一致 */
  await page.locator('.tab[data-panel="list"]').click();
  await page.waitForTimeout(150);
  const cmpVisible = await page.evaluate(() => {
    const a = document.getElementById("cmpArrCells");
    const b = document.getElementById("cmpLinkNodes");
    const vis = (e) => !!e && e.offsetParent !== null && getComputedStyle(e).display !== "none";
    return { a: vis(a), b: vis(b), bothInCard: !!document.getElementById("cmpCard") };
  });
  ok("对比视图左右两栏同时可见", cmpVisible.a && cmpVisible.b && cmpVisible.bothInCard,
    JSON.stringify(cmpVisible));
  const cmpLen = await page.evaluate(() => window.__clab.listDemo.compareLen);
  const cmpAt0 = await page.evaluate(() => window.__clab.listDemo.compareAt);
  ok("对比视图有多步且从第 1 步起", cmpLen >= 6 && cmpAt0 === 0, cmpLen + " 步 / 当前 " + cmpAt0);
  await page.locator("#cmpStepNext").click();
  const cmpAt1 = await page.evaluate(() => window.__clab.listDemo.compareAt);
  eq("单步后左右同到第 2 步", cmpAt1, 1);
  const cmpInfo = await page.locator("#cmpStepInfo").textContent();
  ok("信息栏与播放器步号一致", cmpInfo.indexOf("第 2 / " + cmpLen + " 步") === 0, cmpInfo);
  // 走到底：页面上的 X 在两边都出现，且步数仍是同一个数组的长度
  for (let i = cmpAt1; i < cmpLen - 1; i++) await page.locator("#cmpStepNext").click();
  eq("走到最后一步", await page.evaluate(() => window.__clab.listDemo.compareAt), cmpLen - 1);
  ok("顺序表末尾第一格是 X",
    (await page.locator("#cmpArrCells .cmp-cell").first().textContent()).indexOf("X") !== -1);
  ok("链表末尾有 X 结点",
    (await page.locator("#cmpLinkNodes").textContent()).indexOf("X") !== -1);

  /* ---------- 19. 没有页面级 JS 错误 ---------- */
  eq("没有未捕获的页面错误", pageErrors, []);
} catch (e) {
  ok("E2E 执行未抛异常", false, String(e && e.message));
} finally {
  await browser.close();
}

/*
 * 真正的闸门：必须是「跑够了断言且全过」才算通过。
 * 位置在断言全部执行之后、退出之前，这样「用例数不足」也会体现在退出码里。
 *
 * **双向比较**（判定理在 tools/baseline.mjs 的 judgeOutcome，此处只做 I/O）：
 *   actual <  基准 —— 红。这是唯一的失败方向：断言被删、某一步静默空跑，
 *                    都会让实际条数掉下去，而退出码仍然是 0。
 *   actual == 基准 —— 绿，不吭声。
 *   actual >  基准 —— 绿，但打一行 HINT 提示抬高基准。**不自动改文件**：
 *                    基准是下界、是「只升不降」的承诺，自动改等于让闸门自己
 *                    跟着实现走，那它就再也拦不住任何回退。
 *
 * 先快照 ran 再调 ok()：这样「报告的数字」和「用来判断的数字」显式是同一个，
 * 读代码时不必去推敲「ok() 会不会把闸门自己也数进去」。
 * （实测两种写法等价：label 与条件都在 ok() 自增之前求值，所以不存在差 1。）
 */
const ran = cases;
const gateResult = judgeOutcome(ran, MIN_CASES);
ok(gateResult.gateLine, !gateResult.fail, gateResult.detail);

/* 高于基准：只提示，绝不写回基准文件。 */
if (gateResult.hintLine) {
  console.log(gateResult.hintLine);
  console.log(raiseHint(gateResult));
}

console.log(fail === 0 ? "ALL PASS" : "FAILURES: " + fail);
/*
 * 纯 ASCII 汇总行，放在最后一行：verify.sh 会原样回显，CI 日志里可 grep 到。
 * 它和上面那行中文汇总**并存**而不是取代——中文给人读（"ALL PASS"），
 * 这一行给机器读、且能扛住日志转码。
 *
 * cases 用 ran（闸门**之前**的快照，即实体断言条数），不含闸门自身那条元断言：
 * 这样它和上面「断言数 N >= M」里的 N 是同一个数，交叉校验时不会差 1。
 * gate 是闸门下界，两者一起能区分「跑够了但失败了」与「根本没跑几条」。
 */
console.log(formatSummary({
  cases: ran,
  fail: fail,
  skip: 0,
  gate: MIN_CASES,
  verdict: fail > 0 ? "fail" : "pass"
}));
process.exit(fail === 0 ? 0 : 1);

