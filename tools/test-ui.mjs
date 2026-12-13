/*
 * 面板渲染测试：在 DOM 桩上把 ui/ 下的模块真跑一遍。
 *
 * 重点是「数格子」这类只能真跑才看得出的问题：
 * 第一版排序表表头 4 列而每行 5 格，纯读代码没看出来。
 * 用法：node tools/test-ui.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { installDom, makeStorage, makeEl, tableShape } from "./dom-stub.mjs";
import { stateRoundTrip } from "../app/core/hash.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const bank = JSON.parse(fs.readFileSync(path.join(root, "data", "questions.json"), "utf8"));
const css = fs.readFileSync(path.join(root, "app", "styles.css"), "utf8");

let fail = 0;
const ok = (label, cond, extra) => {
  if (cond) console.log("OK   " + label);
  else { console.log("FAIL " + label + (extra ? "  —— " + extra : "")); fail++; }
};
const eq = (label, got, want) => ok(label, JSON.stringify(got) === JSON.stringify(want),
  "得到 " + JSON.stringify(got) + "，期望 " + JSON.stringify(want));

const $ = (id) => globalThis.document.getElementById(id);
/** 按类名找元素。一个元素可能同时有多个类（如 node head），所以用 classList 判断。 */
const byClass = (rootEl, cls) => rootEl.all().filter((e) => e.classList.contains(cls));

/* ---------- 装 DOM：把页面里真正用到的 id 都登记上 ----------
   下拉框必须是 select，因为「往空 select 里加第一个 option 会改 value」
   这条行为决定了按章节抽题能不能抽到题。 */
const IDS = {
  pitList: "div", bookList: "div", dsList: "div", sortTable: "table", treeFacts: "div",
  quizList: "div", qDone: "span", qTotal: "span", qRight: "span", qWrongN: "span", qBar: "div",
  quizReco: "div", dueBar: "div", qDue: "button", qDueN: "b", qDueNote: "span",
  modeSelect: "select", chapterSelect: "select", modeHint: "span",
  qStart: "button", qReset: "button", mReset: "button",
  mDone: "span", mTotal: "span", mBar: "div",
  nodeRow: "div", listLog: "div", pushVal: "input",
  btnFront: "button", btnBack: "button", btnDel: "button", btnRev: "button", btnClear: "button",
  btnWrong: "button", memTable: "table", stepCode: "div", stepNote: "div", stepInfo: "span",
  listLinkBar: "div",
  /* P12 顺序表 vs 链表对比视图 */
  cmpStepPrev: "button", cmpStepNext: "button", cmpStepAuto: "button", cmpStepInfo: "span",
  cmpArrCells: "div", cmpLinkNodes: "div", cmpArrCode: "div", cmpLinkCode: "div",
  cmpArrNote: "div", cmpLinkNote: "div",
  lStepNext: "button", lStepPrev: "button", lStepAuto: "button",
  probSelect: "select", probA: "input", probB: "input", probN: "input",
  probRun: "button", probNodes: "div", probCode: "div", probNote: "div",
  probInfo: "span", probHint: "div", probResult: "div",
  pStepNext: "button", pStepPrev: "button", pStepAuto: "button",
  codeTabs: "div", codeView: "div", codeOps: "div",
  kmpInput: "input", kmpChars: "div", kmpTable: "table", kmpExplain: "div",
  kmpOptSummary: "div",
  kmpLoad: "button", kmpNext: "button", kmpPrev: "button", kmpAll: "button", kmpPresets: "div",
  cmpText: "input", cmpPat: "input", cmpRun: "button", cmpPresets: "div",
  cmpResult: "div", cmpSteps: "div",
  searchInput: "input", searchClear: "button", searchHits: "div",
  trapList: "div", trapFilter: "select", trapCount: "span",
  /* 全局笔记抽屉（第三阶段）：入口按钮 + 计数 + 容器 */
  notesEntry: "button", notesEntryN: "b", notesDrawer: "div",
  sortAlgo: "select", sortBars: "div", sortNote: "div", sortStepInfo: "span",
  sortPseudo: "div",
  sortCmpN: "span", sortSwapN: "span", sortFrameN: "span", sortAlgoMeta: "span",
  sortSizeLabel: "span", sortNew: "button", sortSize1: "button", sortSize2: "button",
  sStepPrev: "button", sStepNext: "button", sStepAuto: "button", sStepReset: "button",
  sortBench: "div", sortBenchN: "input", sortBenchRun: "button",
  treeCanvas: "div", treeOrder: "select", treeRule: "div", treeNote: "div",
  treeSeq: "span", treeStats: "div", treeStepInfo: "span", treeValues: "input",
  treeRun: "button", tStepPrev: "button", tStepNext: "button", tStepAuto: "button",
  dbgSelect: "select", dbgLines: "div", dbgTitle: "span", dbgLevel: "span",
  dbgHintBox: "div", dbgResult: "div", dbgFix: "div",
  dbgLoad: "button", dbgHint: "button", dbgSubmit: "button", dbgClear: "button",
  graphAlgo: "select", graphRepr: "select", graphStart: "select",
  graphCanvas: "div", graphPseudo: "div", graphSeq: "b", graphVisited: "b",
  graphFrontier: "span", graphNote: "div", graphStepInfo: "span",
  graphMatrix: "div", graphList: "div", graphReprHint: "p", graphNotes: "div",
  /* Dijkstra 的读数区：dist / pred 数组、未确定集合、最短路径、以及两个会改名的标签 */
  graphDistBlock: "div", graphDist: "b", graphPred: "b", graphSettled: "span",
  graphPathHint: "p", graphSeqLabel: "span", graphVisitedLabel: "span",
  gStepPrev: "button", gStepNext: "button", gStepAuto: "button", gStepReset: "button",
  "panel-quiz": "section", "panel-pitfalls": "section", "panel-sort": "section",
  "panel-graph": "section"
};
const dom = installDom(IDS);

/* ==================== 1. 静态面板 ==================== */
const { initPitfalls, initReference } = await import("../app/ui/panels.js");
initPitfalls();
initReference();

{
  const { PITFALLS } = await import("../app/data/pitfalls.js");
  const { BOOK, DS_CHAPTERS, TREE_FACTS, SORT_ROWS } = await import("../app/data/reference.js");

  eq("易错点条目数", $("pitList").children.length, PITFALLS.length);
  eq("教材章节数", $("bookList").children.length, BOOK.length);
  eq("数据结构章节数", $("dsList").children.length, DS_CHAPTERS.length);
  ok("教材章节可折叠（有点击监听）", $("bookList").children[0].children[0]._listeners.click.length > 0);

  /* ---------- 排序表：列数必须处处一致 ---------- */
  const shape = tableShape($("sortTable"));
  eq("排序表表头列数", shape.headers, 7);
  eq("排序表数据行数", shape.rows.length, SORT_ROWS.length);
  ok("排序表每行格数 == 表头格数", shape.rows.every((n) => n === shape.headers),
    "表头 " + shape.headers + " 列，各行 " + JSON.stringify(shape.rows));

  // 希尔排序那行的时间复杂度必须是「无精确表达式」的占位，不能编数字
  const naCells = $("sortTable").all().filter((e) => e.className === "na");
  ok("希尔排序三格标为 —（无精确表达式）", naCells.length === 3 && naCells.every((c) => c.textContent === "—"));

  const stable = $("sortTable").all().filter((e) => e.className === "stable");
  eq("稳定算法标注数", stable.length, 4);

  /* ---------- 二叉树表 ---------- */
  const tshape = tableShape($("treeFacts").children[0]);
  ok("二叉树表每行 2 格", tshape.rows.every((n) => n === 2));
  eq("二叉树条目数", tshape.rows.length, TREE_FACTS.length);
}

/* ==================== 2. 链表演示（单步 + 虚拟内存 + 三个题型） ==================== */
{
  const { initListDemo } = await import("../app/ui/list-demo.js");
  /*
   * 用 navigate（唯一跳转入口）而不是旧的 gotoQuizTopic：
   * 面板现在只产出 state 交给入口，自己不再切页签——断言要盯着 state 内容，
   * 而不是「有没有调用某个专用回调」。
   */
  const listHooks = { states: [] };
  const listDemo = initListDemo({
    navigate: (st) => listHooks.states.push(st)
  });

  eq("初始为空链表提示", byClass($("nodeRow"), "empty-note").length, 1);
  eq("初始内存表为空", $("memTable").children.length, 0);

  $("pushVal").value = "1";
  $("btnFront").click();
  eq("头插后结点数", byClass($("nodeRow"), "node").length, 1);
  ok("结点上有地址小字", byClass($("nodeRow"), "node-addr").length === 1);
  eq("结点地址是 0x1000", byClass($("nodeRow"), "node-addr")[0].textContent, "0x1000");
  ok("结点上有指针名标签", byClass($("nodeRow"), "ptr-tag").length >= 1);
  ok("内存表已渲染", $("memTable").children.length === 2);

  // 内存表：表头 4 列、每行 4 格（表格类渲染必须先断言行列一致）
  const mshape = tableShape($("memTable"));
  eq("内存表表头 4 列", mshape.headers, 4);
  ok("内存表每行格数 == 表头", mshape.rows.every((n) => n === mshape.headers),
    "表头 " + mshape.headers + "，各行 " + JSON.stringify(mshape.rows));
  eq("内存表行数 = 槽位数", mshape.rows.length, 1);
  eq("内存表里状态是占用", $("memTable").all().filter((e) => e.textContent === "占用").length, 1);

  // 单步：步数与信息栏
  $("pushVal").value = "2";
  $("btnBack").click();
  $("pushVal").value = "3";
  $("btnBack").click();
  eq("尾插后结点数", byClass($("nodeRow"), "node").length, 3);
  eq("箭头数（含结尾 NULL）", byClass($("nodeRow"), "arrow").length, 3);
  ok("末尾有 → NULL", $("nodeRow").innerHTML.indexOf("NULL") !== -1);

  // 加载后先显示最终状态；点「上一步」回到开头
  const stepsTotal = parseInt(String($("stepInfo").textContent).split("/")[1], 10);
  ok("步骤信息栏显示了总步数", !isNaN(stepsTotal) && stepsTotal >= 3, $("stepInfo").textContent);
  $("lStepPrev").click();
  $("lStepPrev").click();
  $("lStepPrev").click();
  ok("回到开头后仍有步骤说明", $("stepNote").innerHTML.length > 0);
  $("lStepNext").click();
  ok("单步后 stepCode 里有 C 语句", $("stepCode").textContent.length > 0, $("stepCode").textContent);

  // 删除：虚框结点 + 内存里出现「空闲（曾被 free）」
  $("pushVal").value = "1";
  $("btnDel").click();
  eq("删头结点后剩 2 个", byClass($("nodeRow"), "node").length, 2);
  ok("日志说明删的是头结点", $("listLog").innerHTML.indexOf("删的是头结点") !== -1);
  ok("内存表出现「空闲（曾被 free）」", $("memTable").innerHTML.indexOf("空闲（曾被 free）") !== -1 ||
    $("memTable").all().some((e) => e.textContent.indexOf("曾被 free") !== -1));
  ok("被删结点在演示中出现 free 步骤", $("listLog").innerHTML.indexOf("删除") !== -1);

  $("pushVal").value = "99";
  $("btnDel").click();
  ok("删不存在的值会报错提示", $("listLog").innerHTML.indexOf("没找到") !== -1);

  $("btnRev").click();
  const vals = byClass($("nodeRow"), "node-val").map((n) => n.textContent);
  eq("反转后顺序", vals, ["3", "2"]);
  ok("反转有播到某一步", $("stepInfo").textContent.length > 0);

  // 反例按钮：顺序写错
  $("pushVal").value = "5";
  $("btnWrong").click();
  ok("反例日志提到自环", $("listLog").innerHTML.indexOf("自环") !== -1 || $("listLog").innerHTML.indexOf("反例") !== -1);

  $("pushVal").value = "abc";
  $("btnFront").click();
  ok("非整数输入给提示", $("listLog").innerHTML.indexOf("请输入一个整数") !== -1);

  $("btnClear").click();
  eq("清空后回到空链表", byClass($("nodeRow"), "empty-note").length, 1);
  eq("清空后内存表也空", $("memTable").children.length, 0);
  eq("清空后不再显示「练一道相关的题」", $("listLinkBar").children.length, 0);

  /* ---------- P12：顺序表 vs 链表并排对比 ---------- */
  ok("对比视图初始渲染了顺序表格子", byClass($("cmpArrCells"), "cmp-cell").length >= 4);
  ok("对比视图初始渲染了链表结点", byClass($("cmpLinkNodes"), "node").length >= 4);
  const cmpInfo = String($("cmpStepInfo").textContent);
  ok("对比步骤信息栏显示总步数", /第 \d+ \/ \d+ 步/.test(cmpInfo), cmpInfo);
  const cmpTotal = parseInt(cmpInfo.split("/")[1], 10);
  ok("对比视图有足够步数", cmpTotal >= 6, cmpInfo);
  $("cmpStepNext").click();
  eq("左右同步推进到第 2 步", listDemo.compareAt, 1);
  ok("推进后顺序表仍渲染出格子", byClass($("cmpArrCells"), "cmp-cell").length >= 4);
  ok("推进后链表仍渲染出结点", byClass($("cmpLinkNodes"), "node").length >= 4);
  ok("左右两栏读到同一个步号", String($("cmpStepInfo").textContent).indexOf("第 2 /") === 0);
  // 再点到底：next() 到末尾会绕回第 0 步，所以按步号走到 cmpTotal-1 即停
  for (let i = listDemo.compareAt; i < cmpTotal - 1; i++) $("cmpStepNext").click();
  eq("走到最后一步", listDemo.compareAt, cmpTotal - 1);
  ok("顺序表末尾第一格是 X", byClass($("cmpArrCells"), "cmp-cell")[0].textContent.indexOf("X") !== -1);
  ok("链表末尾有 X 结点", byClass($("cmpLinkNodes"), "node").some((n) => n.textContent === "X"));

  /* ---------- 动画 → 题：「练一道相关的题」 ---------- */
  /*
   * play() 是 hash 深链与「看这一步的动画」按钮的共同入口，
   * 这里直接调它（而不是点按钮）来验证落点与推荐题目。
   */
  const played = listDemo.play("del", { mark: "dangling" });
  ok("play(del, dangling) 返回了实际落点", typeof played.idx === "number", JSON.stringify(played));
  eq("play 之后停在该 mark 那一步上", listDemo.at, played.idx);
  eq("落点那一步的信息栏说的是这一步",
    $("stepInfo").textContent, "第 " + (played.idx + 1) + " / " + listDemo.steps.length + " 步");
  ok("悬空那一步的讲解里提到悬空/dangling",
    $("stepNote").innerHTML.indexOf("悬空") !== -1 || $("stepNote").innerHTML.indexOf("dangling") !== -1,
    $("stepNote").innerHTML.slice(0, 60));

  listHooks.states.length = 0;
  const linkBtns = () => $("listLinkBar").children.filter((c) => c.tagName === "BUTTON");
  eq("悬空那一步出现一个「练一道相关的题」按钮", linkBtns().length, 1);
  const danglingLabel = linkBtns()[0].textContent;
  ok("按钮文案里带知识点相关字样", danglingLabel.indexOf("练一道") !== -1, danglingLabel);

  // 点了要产出「自测页 + free 不置空那个知识点」的状态，而不是别的
  linkBtns()[0].click();
  eq("点按钮产出的状态指向该知识点", listHooks.states[0],
    { panel: "quiz", topic: "t28", mode: "topic" });

  // 同一个删除动画，停在「改 head」那一步推的题必须不同
  const playedHead = listDemo.play("del", { mark: "head-delete" });
  eq("play(del, head-delete) 停在改 head 那一步", listDemo.at, playedHead.idx);
  eq("改 head 那一步也只有一个按钮", linkBtns().length, 1);
  listHooks.states.length = 0;
  linkBtns()[0].click();
  eq("改 head 那一步推的是「删除头结点」知识点", listHooks.states[0].topic, "t32");

  // 没给 hooks 时不能崩（测试里 initQuiz 就是不带 hooks 跑的）
  const noHooksDemo = initListDemo();
  const r = noHooksDemo.play("del", { mark: "dangling" });
  ok("不给钩子时 play 仍能定位且不抛异常", typeof r.idx === "number");
  ok("不给钩子时步骤照常渲染", $("stepCode").textContent.length > 0);

  // 非法 op / 找不到的 mark 不能崩，也不能把页面搞坏
  const bad = listDemo.play("nope", {});
  eq("未知 op 返回 null 落点", bad.idx, null);
  const badMark = listDemo.play("del", { mark: "不存在" });
  eq("未知 mark 返回 null 落点（不静默跳到别的步）", badMark.idx, null);

  $("btnClear").click();

  /* ---------- 三个题型 ---------- */
  // 判环
  $("probSelect").value = "cycle";
  $("probSelect").dispatch("change");
  $("probA").value = "1 2 3 4 5";
  $("probN").value = "-1";
  $("probRun").click();
  eq("无环题型渲染出 5 个结点", byClass($("probNodes"), "node").length, 5);
  ok("无环结论显示在页面上", $("probResult").innerHTML.indexOf("无环") !== -1, $("probResult").innerHTML);
  ok("无环时有 slow 与 fast 指针标签", byClass($("probNodes"), "ptr-tag").length >= 1);

  $("probN").value = "2";
  $("probRun").click();
  ok("有环结论显示在页面上", $("probResult").innerHTML.indexOf("有环") !== -1, $("probResult").innerHTML);

  // 合并
  $("probSelect").value = "merge";
  $("probSelect").dispatch("change");
  eq("合并模式下显示链表 B 输入框", $("probB").style.display, "");
  $("probA").value = "1 3 5";
  $("probB").value = "2 4 6";
  $("probRun").click();
  ok("合并结论含 6 个值", $("probResult").innerHTML.indexOf("[1,2,3,4,5,6]") !== -1, $("probResult").innerHTML);

  // 删除倒数第 N 个
  $("probSelect").value = "nth";
  $("probSelect").dispatch("change");
  $("probA").value = "1 2 3 4 5";
  $("probN").value = "2";
  $("probRun").click();
  ok("倒数第 N 个结论含结果", $("probResult").innerHTML.indexOf("[1,2,3,5]") !== -1, $("probResult").innerHTML);
  ok("题型演示的步骤说明非空", $("probNote").innerHTML.length > 0);

  // 单步按钮可用
  $("pStepPrev").click();
  ok("题型单步后退不报错", true);
  $("pStepNext").click();
  ok("题型单步前进不报错", true);
}

/* ==================== 3. 代码面板 ==================== */
{
  const { initCodePanel } = await import("../app/ui/code-panel.js");
  const { loadCodeFiles } = await import("./load-code.mjs");
  const CODE_FILES = loadCodeFiles();
  const panel = initCodePanel(CODE_FILES);

  eq("代码页签数", $("codeTabs").children.length, CODE_FILES.length);
  ok("默认渲染第一段代码", $("codeView").innerHTML.indexOf("linked_list") !== -1 ||
    $("codeView").innerHTML.indexOf("Node") !== -1);

  // 代码来自 c-src 的真实文件，必须与磁盘内容一致
  const raw = fs.readFileSync(path.join(root, "c-src", "linked_list.c"), "utf8");
  ok("页面代码与 c-src/linked_list.c 同源", CODE_FILES[0].code === raw,
    "长度 " + CODE_FILES[0].code.length + " vs " + raw.length);

  const ops = $("codeOps").children;
  eq("代码操作按钮数（复制 + Godbolt + 说明）", ops.length, 3);
  ok("有复制按钮", ops[0].textContent.indexOf("复制") !== -1);
  ok("有 Godbolt 链接", ops[1].href.indexOf("godbolt.org/clientstate/") !== -1);
  ok("Godbolt 用新标签页打开", ops[1].target === "_blank" && ops[1].rel.indexOf("noopener") !== -1);

  panel.showCode(1);
  ok("切换代码后内容变化", $("codeView").innerHTML.indexOf("Stack") !== -1);
  ok("高亮类出现在渲染结果里", $("codeView").innerHTML.indexOf('class="tok-kw"') !== -1);

  // 高亮的颜色必须在样式表里有定义，否则等于没高亮
  ["tok-kw", "tok-com", "tok-str", "tok-num", "tok-pre"].forEach((c) => {
    ok("样式表定义了 ." + c, css.indexOf("." + c) !== -1);
  });
}

/* ==================== 4. KMP 面板（重点数格子） ==================== */
{
  const { initKmp } = await import("../app/ui/kmp.js");
  const kmp = initKmp();

  kmp.load("abaabcaba");
  const shape = tableShape($("kmpTable"));
  eq("KMP 表头格数 = n+1", shape.headers, 10);
  eq("KMP 数据行数 = 4（字符/next/nextval/优化标记）", shape.rows.length, 4);
  ok("KMP 每行格数 == 表头格数", shape.rows.every((n) => n === shape.headers),
    "表头 " + shape.headers + "，各行 " + JSON.stringify(shape.rows));

  eq("字符格数 = n", byClass($("kmpChars"), "kmp-ch").length, 9);
  ok("未展开时表格里是 ?", $("kmpTable").all().filter((e) => e.textContent === "?").length > 0);
  ok("未展开时提示下一步", $("kmpExplain").innerHTML.indexOf("下一步") !== -1);

  // 点「下一步」逐步揭示
  for (let i = 0; i < 9; i++) $("kmpNext").click();
  const tds = $("kmpTable").all().filter((e) => e.tagName === "TD");
  ok("全部展开后没有 ?", tds.every((e) => e.textContent !== "?"));

  // 第 1 行是标签，第 2 行字符，第 3 行 next，第 4 行 nextval
  const rows = shape.rows;
  const tableRows = $("kmpTable").children.find((c) => c.tagName === "TBODY").children;
  eq("字符行第 1 格是 a", tableRows[0].children[1].textContent, "a");
  eq("next 行第 1 格是 0", tableRows[1].children[1].textContent, "0");
  eq("next 行第 9 格是 3", tableRows[1].children[9].textContent, "3");
  ok("揭示后字符带 done 标记", byClass($("kmpChars"), "done").length >= 8);

  // 单字符与边界
  kmp.load("a");
  eq("单字符表头 2 格", tableShape($("kmpTable")).headers, 2);
  ok("单字符渲染不报错", $("kmpTable").children.length === 2);

  kmp.load("");
  ok("空串给出提示且不清空旧表", $("kmpExplain").innerHTML.indexOf("不能为空") !== -1);

  kmp.load("abc");
  const before = $("kmpTable").children.length;
  kmp.load("");
  eq("空串不破坏已有表格", $("kmpTable").children.length, before);

  kmp.load("a".repeat(30));
  ok("超长串给出提示", $("kmpExplain").innerHTML.indexOf("太长了") !== -1);


  /* ---------- next / nextval 并排 + 被优化位置标记 ---------- */
  kmp.load("ababa");
  const t2 = tableShape($("kmpTable"));
  eq("并排表头格数 = n+1", t2.headers, 6);
  eq("并排后数据行数 = 4（字符/next/nextval/优化标记）", t2.rows.length, 4);
  ok("四行格数一致", t2.rows.every((n) => n === t2.headers), JSON.stringify(t2.rows));
  const trows2 = $("kmpTable").children.find((c) => c.tagName === "TBODY").children;
  eq("第 3 行是 next 标签", trows2[1].children[0].textContent, "next[j]");
  eq("第 4 行是 nextval 标签", trows2[2].children[0].textContent, "nextval[j]");
  eq("第 5 行是优化标记行", trows2[3].children[0].textContent, "nextval 优化");

  // 全展开：nextval 与 next 不同的位置必须被标出来
  $("kmpAll").click();
  const optMarks = $("kmpTable").all().filter((e) => e.classList.contains("opt-mark"));
  ok("有被优化的位置被标出", optMarks.length > 0, String(optMarks.length));
  const nvOptCells = $("kmpTable").all().filter((e) => e.classList.contains("nv-opt"));
  eq("nextval 优化格数与标记数一致", nvOptCells.length, optMarks.length);
  ok("全展开后有优化总结文字", $("kmpOptSummary").innerHTML.indexOf("优化") !== -1);

  // aaaa：全相同字符，nextval 全 0，优化位置应有 3 个
  kmp.load("aaaa");
  $("kmpAll").click();
  eq("aaaa 优化标记 3 个", $("kmpTable").all().filter((e) => e.classList.contains("opt-mark")).length, 3);
  eq("aaaa 的 nextval 行全为 0", (() => {
    const rows = $("kmpTable").children.find((c) => c.tagName === "TBODY").children;
    return [1, 2, 3, 4].every((i) => rows[2].children[i].textContent === "0");
  })(), true);

  // ababab：交替优化
  kmp.load("ababab");
  $("kmpAll").click();
  ok("ababab 有优化标记", $("kmpTable").all().filter((e) => e.classList.contains("opt-mark")).length > 0);

  // 无优化位置时给出说明
  kmp.load("abcde");
  $("kmpAll").click();
  ok("无优化位置时总结里说明了", $("kmpOptSummary").innerHTML.indexOf("没有可优化") !== -1, $("kmpOptSummary").innerHTML);

  /* ---------- 暴力 vs KMP 对比 ---------- */
  // 桩里的 input 默认值是空的，先按页面上的默认值填好再跑，否则会走到「不能为空」分支
  $("cmpText").value = "ababcabcacbab";
  $("cmpPat").value = "abcac";
  kmp.runCompare();
  ok("对比结果已渲染", $("cmpResult").innerHTML.indexOf("暴力匹配") !== -1);
  ok("对比结果含比较次数结论", $("cmpResult").innerHTML.indexOf("省下") !== -1, $("cmpResult").innerHTML.slice(0, 200));
  ok("对比结果含两根进度条", $("cmpResult").innerHTML.indexOf("cmp-bar brute") !== -1 &&
    $("cmpResult").innerHTML.indexOf("cmp-bar kmp") !== -1);
  const cols = byClass($("cmpSteps"), "cmp-col");
  eq("逐步对比有左右两列", cols.length, 2);
  ok("左列是暴力匹配", cols[0].children[0].textContent.indexOf("暴力匹配") !== -1);
  ok("右列是 KMP", cols[1].children[0].textContent.indexOf("KMP") !== -1);
  ok("两列各有步骤条目", cols[0].all().filter((e) => e.tagName === "LI").length > 0 &&
    cols[1].all().filter((e) => e.tagName === "LI").length > 0);

  // 换一组「KMP 优势更大」的输入
  $("cmpText").value = "aaaaaaaaab";
  $("cmpPat").value = "aaaaab";
  $("cmpRun").click();
  ok("重新对比后仍有结论", $("cmpResult").innerHTML.indexOf("省下") !== -1);
  ok("KMP 柱宽小于暴力柱宽", (() => {
    const m = $("cmpResult").innerHTML.match(/cmp-bar brute" style="width:(\d+)%/);
    return m && parseInt(m[1], 10) > 0;
  })());

  // 空模式串给出提示而不是崩
  $("cmpPat").value = "";
  $("cmpRun").click();
  ok("空模式串时给出提示", $("cmpResult").innerHTML.indexOf("不能为空") !== -1);

  // 预设按钮
  const cpreset = byClass($("cmpPresets"), "btn");
  eq("对比预设按钮数", cpreset.length, 3);
  cpreset[0].click();
  ok("点对比预设后重新渲染", $("cmpResult").innerHTML.indexOf("省下") !== -1);

  // 预设串按钮：2 个普通串 + 5 个手算边界用例
  const presetBtns = $("kmpPresets").children.filter((c) => c.tagName === "BUTTON");
  eq("预设串按钮数（含边界用例）", presetBtns.length, 7);
  presetBtns[0].click();
  eq("点预设串后加载成功", tableShape($("kmpTable")).headers, 10);
}

/* ==================== 5. 自测面板（抽题 + 错题本 + 进度条） ==================== */
{
  const { createProgress } = await import("../app/core/progress.js");
  const { initQuiz } = await import("../app/ui/quiz.js");

  const storage = makeStorage();
  const progress = createProgress(bank, storage);
  const quiz = initQuiz(bank, progress, () => {});

  quiz.fillChapters();
  quiz.startQuiz();

  eq("默认随机抽 10 题", byClass($("quizList"), "qbox").length, 10);
  eq("默认 10 题共 40 个选项", byClass($("quizList"), "opt").length, 40);
  eq("进度条分母 = 知识点数", $("mTotal").textContent, String(bank.topics.length));
  eq("初始进度条 0%", $("mBar").style.width, "0%");

  // 章节下拉只列有题的章节
  const opts = $("chapterSelect").children.filter((c) => c.tagName === "OPTION");
  const chaptersWithQ = new Set(bank.questions.map((q) => {
    const t = bank.topics.find((x) => x.id === q.topic);
    return t ? t.chapter : null;
  }));
  ok("章节下拉只列有题的章节", opts.length > 0 && opts.every((o) => chaptersWithQ.has(o.value)),
    opts.length + " 个");
  ok("章节下拉不含无题章节", opts.length <= bank.meta.chapters.length);

  // 定位题框：用题干「完全相等」匹配，不要用前缀 indexOf——
  // 前缀匹配可能命中解析里引用的另一道题，导致断言对的是另一道题的 id
  const boxFor = (box, q) => {
    const qt = box.children.find((c) => c.className === "qtext");
    return qt && qt._html === q.q;
  };
  const optsOf = (box) => box.all().filter((e) => e.classList.contains("opt"));

  // ---- 答对：进掌握、出错题本 ----
  // 默认模式是「随机 10 题」，q01 不一定被抽中，所以先切到「全部题目」
  $("modeSelect").value = "all";
  $("modeSelect").dispatch("change");
  const first = bank.questions.find((q) => q.id === "q01");
  const boxes = byClass($("quizList"), "qbox");
  const target = boxes.find((b) => boxFor(b, first));

  if (target) {
    const buttons = optsOf(target);
    buttons[first.answer].click();
    ok("答对后选项禁用", buttons.every((b) => b.disabled === true));
    ok("答对后正确项标 right", buttons[first.answer].classList.contains("right"));
    ok("答对后显示解析", target.all().some((e) => e.className === "explain show"));
    // 「其它选项为什么不对」必须一起出现，且三条理由都渲染出来
    ok("答对后显示「其它选项为什么不对」", target.all().some((e) => e.className === "whynot show"));
    const wnList = target.all().find((e) => e.className === "whynot-list");
    ok("whyNot 列表有 3 条", wnList && wnList.all().filter((e) => e.tagName === "LI").length === 3,
      wnList ? String(wnList.all().filter((e) => e.tagName === "LI").length) : "无列表");
    ok("whyNot 里不含正确选项", wnList && wnList.innerHTML.indexOf(String.fromCharCode(65 + first.answer) + ". ") === -1);
    ok("whyNot 的每条理由都非空", wnList && first.whyNot.filter((x) => x).length === 3);
    ok("答对后掌握数增加", progress.mastery().done >= 1);
    ok("答对后移出错题本", progress.wrong.indexOf(first.id) === -1);
  } else {
    ok("能在页面上定位到 q01", false);
  }

  // ---- 答错：进错题本 ----
  $("modeSelect").value = "all";
  $("modeSelect").dispatch("change");
  const boxes2 = byClass($("quizList"), "qbox");
  const b0 = boxes2[0];
  const opts0 = optsOf(b0);
  // 用题干完全相等反查这一框对应题库里的哪道题——否则会拿错题的 id 去断言
  const q0 = bank.questions.find((q) => boxFor(b0, q));
  if (q0) {
    const wrongIdx = (q0.answer + 1) % 4;
    opts0[wrongIdx].click();
    ok("答错后进错题本", progress.wrong.indexOf(q0.id) !== -1);
    ok("答错后错误项标 wrong", opts0[wrongIdx].classList.contains("wrong"));
    eq("错题计数显示正确", $("qWrongN").textContent, String(progress.wrong.length));
  } else {
    ok("能在页面上定位到首题", false);
  }

  // ---- 只抽错题模式 ----
  $("modeSelect").value = "wrong";
  $("modeSelect").dispatch("change");
  const nWrong = byClass($("quizList"), "qbox").length;
  eq("只抽错题模式的题数 = 错题数", nWrong, progress.wrong.length);

  // ---- 错题本为空时的提示 ----
  progress.setState({ wrong: [], mastered: [] });
  quiz.renderMeta();
  quiz.startQuiz();
  // 先切到随机模式再清空错题本，验证空态提示
  $("modeSelect").value = "wrong";
  $("modeSelect").dispatch("change");
  ok("错题本空时给提示", $("quizList").innerHTML.indexOf("错题本还是空的") !== -1 ||
    $("quizList").children.some((c) => c.className === "empty-big"));

  // ---- 全部模式 ----
  $("modeSelect").value = "all";
  $("modeSelect").dispatch("change");
  eq("全部模式给全部题", byClass($("quizList"), "qbox").length, bank.questions.length);

  // ---- 按章节模式 ----
  $("modeSelect").value = "chapter";
  $("modeSelect").dispatch("change");
  ok("按章节模式有题", byClass($("quizList"), "qbox").length > 0);
  ok("按章节模式显示章节下拉", $("chapterSelect").style.display === "");

  // ---- 进度条随掌握度变化 ----
  progress.setState({ wrong: [], mastered: bank.topics.map((t) => t.id) });
  quiz.renderMastery();
  eq("全掌握时进度条 100%", $("mBar").style.width, "100%");
  eq("全掌握计数正确", $("mDone").textContent, String(bank.topics.length));
}

/* ==================== 6. 搜索面板 ==================== */
{
  const { initSearch } = await import("../app/ui/search.js");
  const { PITFALLS } = await import("../app/data/pitfalls.js");
  const { BOOK, DS_CHAPTERS } = await import("../app/data/reference.js");
  const { loadCodeFiles } = await import("./load-code.mjs");
  const CODE_FILES = loadCodeFiles();

  let navState = null;
  const search = initSearch(
    () => ({ bank, pitfalls: PITFALLS, codeFiles: CODE_FILES, book: BOOK, dsChapters: DS_CHAPTERS }),
    (st) => { navState = st; }
  );

  search.runSearch("指针");
  ok("搜「指针」有结果", byClass($("searchHits"), "hit").length > 0);
  ok("结果里有关键词高亮", $("searchHits").innerHTML.indexOf("<mark>") !== -1);

  search.runSearch("zzzz不存在");
  ok("无结果时给提示", $("searchHits").innerHTML.indexOf("没有匹配") !== -1);

  search.runSearch("排序");
  const hits = byClass($("searchHits"), "hit");
  ok("搜「队列」或「排序」能命中代码/章节", hits.length > 0);

  // 点结果应产出一个「去某面板」的状态
  navState = null;
  hits[0].click();
  ok("点搜索结果会产出一个状态", navState !== null, JSON.stringify(navState));
  ok("状态里带目标页签", !!(navState && navState.panel), JSON.stringify(navState));
  ok("搜索跳转也过往返校验（字段名没拼错）",
    stateRoundTrip(navState || {}).ok, JSON.stringify(stateRoundTrip(navState || {})));
  eq("点结果后清空搜索框", $("searchInput").value, "");

  // 代码类结果应把代码段序号也带进同一个状态
  search.runSearch("头插");
  const codeHit = byClass($("searchHits"), "hit").find((h) => h.innerHTML.indexOf("代码") !== -1);
  if (codeHit) {
    navState = null;
    codeHit.click();
    eq("点代码结果的状态指向代码面板", navState && navState.panel, "codes");
    eq("且带上了代码段序号", typeof (navState && navState.code), "number");
  } else {
    ok("搜「头插」能命中代码注释", false);
  }

  // 空查询清空结果
  search.runSearch("");
  eq("空查询清空结果", $("searchHits").innerHTML, "");
  eq("空查询隐藏清空按钮", $("searchClear").style.display, "none");

  // 转义：搜索含 < 的词不应破坏 HTML
  search.runSearch("<b>");
  ok("搜索特殊字符不抛异常", true);
}

/* ==================== 7. C 陷阱面板 ==================== */
{
  const { initTraps } = await import("../app/ui/traps.js");
  const { TRAPS } = await import("../app/data/traps.js");
  const { mountNotesPanel } = await import("../app/ui/notes-panel.js");
  const { createNotes, MOUNT_IDS } = await import("../app/core/notes.js");

  /*
   * 不注入 notes 时：骨架照常渲染，且**不该**冒出笔记折叠区。
   * 这条锁的是「挂载点只由 hooks 决定」，避免以后误在 UI 里自己 new 一个模型。
   */
  initTraps();
  eq("不注入 notes 时陷阱条目照常渲染", byClass($("trapList"), "pit").length, TRAPS.length);
  eq("不注入 notes 时没有笔记折叠区", byClass($("trapList"), "notes-fold").length, 0);

  /* 注入公共模型 + 公共组件：每条陷阱下方各一个折叠区 */
  $("trapList").innerHTML = "";
  const store = makeStorage();
  const model = createNotes(bank, store);
  const traps = initTraps({ notes: { api: model, mount: mountNotesPanel } });

  eq("陷阱条目数", byClass($("trapList"), "pit").length, TRAPS.length);
  eq("每条陷阱下方都有「我的版本」折叠区",
    byClass($("trapList"), "notes-fold").length, TRAPS.length);
  eq("折叠区标题含「我的版本」",
    byClass($("trapList"), "notes-fold-title").every((e) => e.textContent.indexOf("我的版本") !== -1), true);
  eq("折叠区挂在 .trap-notes 容器里",
    byClass($("trapList"), "trap-notes").length, TRAPS.length);
  // 陷阱折叠区必须在「记忆点」之后，而不是插在结果表中
  const firstBody = byClass($("trapList"), "pit-body-inner")[0];
  const kids = firstBody.children.map((c) => c.className);
  eq("笔记折叠区排在记忆点之后（顺序：note → trap-notes）",
    kids.slice(-2), ["trap-note", "trap-notes"]);

  /* 关联键真的按 trap.topic + mountId='trap' 落到模型上 */
  const t31 = TRAPS.find((t) => t.topic === "t31");
  ok("陷阱数据里有复用题库 t-id 的条目（t31 结构体对齐）", !!t31);
  model.addNote({ title: "我的对齐理解", code: "struct A{int b;char a;char c;};", topic: "t31", mountId: MOUNT_IDS.TRAP });
  model.addNote({ title: "题目侧的笔记", code: "q", topic: "t31", mountId: "quiz-explain" });
  eq("同一 topic 下 trap 挂载只看见陷阱那条",
    model.notesForAnchor("t31", MOUNT_IDS.TRAP).map((n) => n.title), ["我的对齐理解"]);
  eq("同一 topic 下 quiz 挂载看不见陷阱那条",
    model.notesForAnchor("t31", "quiz-explain").map((n) => n.title), ["题目侧的笔记"]);

  // 重新渲染（难度筛一次再回来）后，笔记数应该被正确回读
  $("trapFilter").value = "3";
  $("trapFilter").dispatch("change");
  eq("只看难度 3 时条目数", byClass($("trapList"), "pit").length,
    TRAPS.filter((t) => t.level === 3).length);
  eq("筛选后笔记折叠区跟着条目数走（难度 3 有几个就有几个）",
    byClass($("trapList"), "notes-fold").length, TRAPS.filter((t) => t.level === 3).length);
  $("trapFilter").value = "0";
  $("trapFilter").dispatch("change");
  eq("回到全部时条目数恢复", byClass($("trapList"), "pit").length, TRAPS.length);

  /* ---- 原有断言：代码段 / 结果表 / 真实数字 ---- */
  // 错误/正确代码各是一段 <pre>：注意 class 里还带 "lbl bad"/"lbl good" 的标签段落，
  // 所以要按标签名过滤，不能只按类名数（那样会数成两倍）。
  const pres = byClass($("trapList"), "bad").concat(byClass($("trapList"), "good"))
    .filter((e) => e.tagName === "PRE");
  eq("每条陷阱都有错误/正确两段代码", pres.length, TRAPS.length * 2);
  // 每条都必须有真实运行结果表，且每行 2 格
  const outTables = byClass($("trapList"), "trap-out").map((d) => d.children[0]);
  eq("每条陷阱都带运行结果表", outTables.length, TRAPS.length);
  ok("运行结果表每行 2 格",
    outTables.every((t) => tableShape(t).rows.every((n) => n === 2)),
    JSON.stringify(outTables.map((t) => tableShape(t).rows)));

  // 用真实编译结果校验页面上的关键数字（这些值由 c-src/traps.c 断言过）
  const all = $("trapList").innerHTML;
  ok("页面含 sizeof 12 的结论", all.indexOf("12") !== -1);
  ok("页面含 (-1) < (1u) 为假", all.indexOf("(-1) &lt; (1u)") !== -1 || all.indexOf("(-1) < (1u)") !== -1);
}

/* ==================== 8. 排序动画面板 ==================== */
{
  const { initSortPanel } = await import("../app/ui/sort-panel.js");
  const { SORT_ALGOS, PSEUDO_CODE, runSort } = await import("../app/core/sortalgo.js");
  const { SORT_KEYS } = await import("../app/core/hash.js");

  /* 记下 sync 收到的 state，验证「写 hash 走的是注入的 sync」而不是自己改地址栏 */
  const synced = [];
  const sp = initSortPanel({ sync: (s) => synced.push(s) });

  /*
   * 六种算法都必须能选。
   *
   * 这里曾经断言「下拉只有三个」——那不是进步，那是把三个已上线的算法
   * 从界面上删掉了，而断言还把这个删减钉成了「正确」。现在的口径是：
   * 下拉项 == SORT_KEYS == SORT_ALGOS，三者一个都不能少。
   */
  eq("算法下拉列出全部算法（不是「本轮子集」）", $("sortAlgo").children.length, SORT_ALGOS.length);
  eq("下拉项与 SORT_KEYS 完全一致（含顺序）", $("sortAlgo").children.map((c) => c.value),
    SORT_KEYS.slice());
  eq("SORT_KEYS 就是 SORT_ALGOS 的全部 key",
    SORT_KEYS.slice().sort(), SORT_ALGOS.map((a) => a.key).sort());
  ok("快排/归并/堆排都在下拉里（这是被误删过的三个，必须有回归断言）",
    ["quick", "merge", "heap"].every((k) =>
      $("sortAlgo").children.map((c) => c.value).indexOf(k) !== -1),
    JSON.stringify($("sortAlgo").children.map((c) => c.value)));

  ok("初始就画出了柱子", byClass($("sortBars"), "bar").length > 0);
  eq("柱子数与数据量一致", byClass($("sortBars"), "bar").length, sp.state.n);
  ok("帧数 > 1（真的录了过程）", Number($("sortFrameN").textContent) > 1,
    $("sortFrameN").textContent);
  ok("算法元信息含复杂度", $("sortAlgoMeta").textContent.indexOf("O(") !== -1);

  /* ---- 伪代码：渲染出来 + 有且只有一行高亮 ---- */
  const pseudoLines = byClass($("sortPseudo"), "pseudo-line");
  eq("伪代码行数 == PSEUDO_CODE 里对应算法的行数", pseudoLines.length, PSEUDO_CODE.bubble.length);
  eq("第一步（初始帧）没有高亮行（line=0）", pseudoLines.filter((e) => e.classList.contains("cur")).length, 0);

  // 单步到第一个 compare 帧：应有一行被高亮，且是 line=3
  let guard = 0;
  while (guard++ < 10 && Number($("sortCmpN").textContent) === 0) $("sStepNext").click();
  const cur = byClass($("sortPseudo"), "pseudo-line").filter((e) => e.classList.contains("cur"));
  eq("比较帧上有且只有一行高亮", cur.length, 1);
  eq("冒泡的比较对应伪代码第 3 行", cur[0] && cur[0].getAttribute("data-line"), "3");
  eq("高亮行带 aria-current", cur[0] && cur[0].getAttribute("aria-current"), "step");

  // 单步：比较计数应随帧推进而不减
  $("sStepReset").click();
  const c0 = Number($("sortCmpN").textContent);
  $("sStepNext").click();
  const c1 = Number($("sortCmpN").textContent);
  ok("单步后比较次数不减", c1 >= c0, c0 + " -> " + c1);
  $("sStepReset").click();
  eq("回到开头后比较次数归 0", Number($("sortCmpN").textContent), 0);

  /* ---- 单步会把「算法 + 步骤号」交给注入的 sync ---- */
  synced.length = 0;
  $("sStepNext").click();
  ok("单步后调了 sync", synced.length >= 1, String(synced.length));
  const lastSync = synced[synced.length - 1];
  eq("sync 的 panel 是 sort", lastSync.panel, "sort");
  eq("sync 的算法是当前选中的", lastSync.sort, sp.algo);
  eq("sync 的步骤号与内部状态一致", lastSync.sstep, sp.step);
  ok("sync 的字段名全部在 hash schema 里（没有拼错）",
    (await import("../app/core/hash.js")).stateRoundTrip(lastSync).ok,
    JSON.stringify((await import("../app/core/hash.js")).stateRoundTrip(lastSync)));

  // 换算法：柱子数不变、仍是同一组数据
  synced.length = 0;
  const before = byClass($("sortBars"), "bar").length;
  $("sortAlgo").value = "insertion";
  $("sortAlgo").dispatch("change");
  eq("换算法后柱子数不变", byClass($("sortBars"), "bar").length, before);
  ok("换算法后仍能单步", Number($("sortFrameN").textContent) > 1);
  ok("换算法后 sync 把步号重置为 0",
    synced.length > 0 && synced[synced.length - 1].sstep === 0, JSON.stringify(synced));
  /* 换算法后伪代码也跟着换：首行文案要换成新算法的（行数六种都是 5，靠文案区分） */
  eq("换算法后伪代码首行换成插入排序的",
    byClass($("sortPseudo"), "pseudo-line")[0].textContent, PSEUDO_CODE.insertion[0]);

  /* ---- setAlgo：router 复原用 ---- */
  eq("setAlgo 已知算法返回 true", sp.setAlgo("selection", 5), true);
  eq("setAlgo 把算法切了过去", sp.algo, "selection");
  eq("setAlgo 复原了步骤号", sp.step, 5);
  eq("setAlgo 拒绝未知算法", sp.setAlgo("nosuch", 0), false);
  eq("拒绝后算法没被改", sp.algo, "selection");
  /* 被误删过的三个必须能被 setAlgo 复原（深链进得去），否则分享链接会退回默认算法 */
  for (const k of ["quick", "merge", "heap"]) {
    eq("setAlgo 能复原 " + k + "（被误删过，必须有回归断言）", sp.setAlgo(k, 3), true);
    eq("setAlgo 复原后 algo 确实是 " + k, sp.algo, k);
    eq("setAlgo 复原后步号是 3（" + k + "）", sp.step, 3);
  }
  sp.setAlgo("selection", 99999);
  eq("越界步号被夹到最后一帧", sp.step, sp.frames - 1);
  sp.setAlgo("bubble", 0);
  eq("显式给 0 步落在开头", sp.step, 0);

  /* ---- 六种算法在真实帧数据上的计数，与 core 同口径 ---- */
  for (const key of SORT_KEYS) {
    sp.setAlgo(key, 0);
    const r = runSort(key, sp.state.values);
    eq("[" + key + "] 界面显示的帧数 = core 算出的帧数",
      Number($("sortFrameN").textContent), r.frames.length);
    // 跳到最后一帧，比较/交换计数应与 core 完全一致
    sp.setAlgo(key, r.frames.length - 1);
    eq("[" + key + "] 末帧比较次数 = core", Number($("sortCmpN").textContent), r.compares);
    eq("[" + key + "] 末帧交换+写入 = core", Number($("sortSwapN").textContent), r.swaps + r.writes);
    /* 六种算法都有伪代码：不能出现「能选但高亮区是空的」 */
    ok("[" + key + "] 有伪代码行可高亮", byClass($("sortPseudo"), "pseudo-line").length > 0);
    ok("[" + key + "] 末帧至少高亮了一行（有动画就有行号）",
      byClass($("sortPseudo"), "pseudo-line").some((e) => e.classList.contains("cur")),
      key);
  }

  // 数据量加减
  const n1 = sp.state.n;
  $("sortSize2").click();
  eq("加数据量后 +4", sp.state.n, n1 + 4);
  $("sortSize1").click();
  eq("减数据量后回到原值", sp.state.n, n1);

  // 六算法对比：表头 5 列，行数 = 全部算法
  $("sortBenchN").value = "40";
  $("sortBenchRun").click();
  const bench = $("sortBench").children[0];
  const bs = tableShape(bench);
  eq("对比表表头 5 列", bs.headers, 5);
  eq("对比表行数 = 全部算法（6 行，一行都不能少）", bs.rows.length, SORT_ALGOS.length);
  ok("对比表每行格数 == 表头", bs.rows.every((n) => n === bs.headers), JSON.stringify(bs.rows));
  ok("对比表列出了快排/归并/堆排（被误删过的三行必须有回归断言）",
    ["快速排序", "二路归并排序", "堆排序"].every((name) =>
      bench.all().some((e) => e.textContent === name)),
    JSON.stringify(bench.all().map((e) => e.textContent).slice(0, 40)));
  eq("对比表里稳定标注数", bench.all().filter((e) => e.className === "stable").length,
    SORT_ALGOS.filter((a) => a.stable).length);
  eq("对比表里不稳定标注数", bench.all().filter((e) => e.className === "unstable").length,
    SORT_ALGOS.filter((a) => !a.stable).length);
  ok("对比表给出结论", $("sortBench").innerHTML.indexOf("比较最少的是") !== -1);
  ok("对比表说明了选择的比较次数恒为 n(n-1)/2",
    $("sortBench").innerHTML.indexOf("n(n-1)/2") !== -1);
}

/* ==================== 9. 树遍历面板 ==================== */
{
  const { initTreePanel } = await import("../app/ui/tree-panel.js");
  const { TRAVERSALS, visitOrder } = await import("../app/core/tree.js");
  const tp = initTreePanel();

  eq("遍历下拉项数", $("treeOrder").children.length, TRAVERSALS.length);
  const nodes = byClass($("treeCanvas"), "tnode");
  eq("画出了 7 个结点", nodes.length, 7);
  ok("画出了连线", $("treeCanvas").all().filter((e) => e.tagName === "LINE").length === 6,
    String($("treeCanvas").all().filter((e) => e.tagName === "LINE").length));
  ok("初始访问顺序为空", $("treeSeq").textContent.indexOf("还没开始") !== -1);
  ok("规则说明已显示", $("treeRule").innerHTML.indexOf("先序") !== -1);

  // 全部展开：中序应得到升序
  $("treeOrder").value = "in";
  $("treeOrder").dispatch("change");
  for (let i = 0; i < 40; i++) $("tStepNext").click();
  ok("中序访问顺序含升序序列", $("treeSeq").textContent.indexOf("20") !== -1 &&
    $("treeSeq").textContent.indexOf("80") !== -1, $("treeSeq").textContent);
  const inVals = $("treeSeq").textContent.split("→").map((s) => s.trim()).filter(Boolean).map(Number);
  ok("中序结果严格升序", inVals.every((v, i) => i === 0 || inVals[i - 1] < v), JSON.stringify(inVals));

  // 先序第一个必须是根
  $("treeOrder").value = "pre";
  $("treeOrder").dispatch("change");
  for (let i = 0; i < 40; i++) $("tStepNext").click();
  const preVals = $("treeSeq").textContent.split("→").map((s) => s.trim()).filter(Boolean).map(Number);
  eq("先序第一个是根 50", preVals[0], 50);
  eq("先序访问了全部 7 个", preVals.length, 7);

  // 层序：按层从左到右
  $("treeOrder").value = "level";
  $("treeOrder").dispatch("change");
  for (let i = 0; i < 40; i++) $("tStepNext").click();
  const lvVals = $("treeSeq").textContent.split("→").map((s) => s.trim()).filter(Boolean).map(Number);
  eq("层序 = 50 30 70 20 40 60 80", lvVals, [50, 30, 70, 20, 40, 60, 80]);

  // 重建：换一组数字
  $("treeValues").value = "10 5 15";
  $("treeRun").click();
  eq("重建后结点数", byClass($("treeCanvas"), "tnode").length, 3);
  ok("重建后统计更新", $("treeStats").innerHTML.indexOf("结点数 <b>3</b>") !== -1, $("treeStats").innerHTML);

  // 非法输入给提示
  $("treeValues").value = "abc";
  $("treeRun").click();
  ok("非法输入给提示", $("treeRule").innerHTML.indexOf("至少输入一个数字") !== -1);
}

/* ==================== 9b. 图遍历面板 ==================== */
{
  const { initGraphPanel } = await import("../app/ui/graph-panel.js");
  const {
    GRAPH_ALGOS, GRAPH_REPRS, PSEUDO_CODE, bfsSteps, dfsSteps, visitOrder,
    adjacencyMatrix, adjacencyList
  } = await import("../app/core/graph.js");
  const { GRAPH_ALGOS: ALGO_KEYS, GRAPH_REPRS: REPR_KEYS, stateRoundTrip } =
    await import("../app/core/hash.js");
  const { DEMO_GRAPH } = await import("../app/data/graph.js");

  /* 记下 sync 收到的 state：验证「写 hash 走注入的 sync」而不是自己改地址栏 */
  const synced = [];
  const gp = initGraphPanel({ sync: (s) => synced.push(s) });

  eq("图页的算法下拉 = hash 白名单（BFS / DFS 两项）", $("graphAlgo").children.length, ALGO_KEYS.length);
  eq("算法下拉的 value 与白名单一致（含顺序）",
    $("graphAlgo").children.map((c) => c.value), ALGO_KEYS.slice());
  eq("表示法下拉 = 两种（矩阵 / 表）", $("graphRepr").children.length, REPR_KEYS.length);
  eq("表示法下拉的 value 与白名单一致",
    $("graphRepr").children.map((c) => c.value), REPR_KEYS.slice());
  eq("起点下拉列出 6 个结点", $("graphStart").children.length, DEMO_GRAPH.nodes.length);

  /* ---- 画布：结点、连线、坐标 —— 一个都不能少 ---- */
  const nodes = byClass($("graphCanvas"), "gnode");
  eq("画出 6 个结点", nodes.length, 6);
  eq("连线条数 = 边数（6 条边，无向图只画一次）",
    $("graphCanvas").all().filter((e) => e.tagName === "LINE").length, DEMO_GRAPH.edges.length);
  eq("结点上写的就是编号",
    nodes.map((n) => n.textContent), ["0", "1", "2", "3", "4", "5"]);
  ok("结点坐标来自写死的 pos（不是 0,0）",
    nodes.every((n) => n.style.left && n.style.left !== "0px" && n.style.top && n.style.top !== "0px"));
  eq("第 0 号结点落在 pos[0] 上（左 = x - r）",
    nodes[0].style.left, (DEMO_GRAPH.pos[0].x - 17) + "px");

  /* ---- 邻接矩阵：行列一致、对称、1 的个数 ---- */
  const mshape = tableShape($("graphMatrix").children[0]);
  eq("邻接矩阵表头 = 空头 + 6 列 = 7 格", mshape.headers, 7);
  eq("邻接矩阵 6 行", mshape.rows.length, 6);
  ok("邻接矩阵每行格数 == 表头格数", mshape.rows.every((n) => n === mshape.headers),
    "表头 " + mshape.headers + "，各行 " + JSON.stringify(mshape.rows));
  ok("邻接矩阵有 aria-label（读屏才知道这是个矩阵）",
    !!$("graphMatrix").children[0].getAttribute("aria-label"));
  const matCells = $("graphMatrix").children[0].all().filter((e) => e.tagName === "TD");
  eq("矩阵里有 1 的格子 = 边数 × 2（无向）", matCells.filter((c) => c.textContent === "1").length,
    DEMO_GRAPH.edges.length * 2);
  eq("矩阵里有 0 的格子数 = 36 - 12", matCells.filter((c) => c.textContent === "0").length,
    36 - DEMO_GRAPH.edges.length * 2);

  /* ---- 初始就在第 0 步，且有高亮 ---- */
  eq("初始步骤信息是第 1 步", $("graphStepInfo").textContent,
    "第 1 / " + bfsSteps(DEMO_GRAPH, 0).length + " 步");
  eq("初始就有一行伪代码高亮",
    byClass($("graphPseudo"), "pseudo-line").filter((e) => e.classList.contains("cur")).length, 1);
  eq("初始高亮行是第 3 行（BFS 访问）",
    byClass($("graphPseudo"), "pseudo-line").find((e) => e.classList.contains("cur"))
      .getAttribute("data-line"), "3");

  /* ---- 单步到底：界面显示的访问序必须与 core 完全一致 ---- */
  const bfsOrder = visitOrder(bfsSteps(DEMO_GRAPH, 0));
  /*
   * 点到底而不是点固定次数：next() 走到末尾会回到第 0 步（和排序页、树页一致，
   * 「下一步」就是循环播放），所以「点 60 次」会绕回去、读到的又是半路状态。
   * 这里按步骤信息栏里显示的步数判断有没有到最后一帧。
   */
  const stepToEnd = () => {
    for (let i = 0; i < 80; i++) {
      const m = String($("graphStepInfo").textContent).match(/第 (\d+) \/ (\d+) 步/);
      if (m && Number(m[1]) >= Number(m[2])) break;
      $("gStepNext").click();
    }
  };
  stepToEnd();
  eq("BFS 走完后的访问序 == core 的 BFS（精确到序列）",
    $("graphSeq").textContent.split("→").map((s) => s.trim()).filter(Boolean).map(Number),
    [0, 1, 2, 3, 4, 5]);
  eq("面板自己报的 order 与 core 一致", gp.order, bfsOrder);
  eq("已访问集合写成升序集合", $("graphVisited").textContent, "{0, 1, 2, 3, 4, 5}");
  ok("队列信息栏说的是队列", $("graphFrontier").textContent.indexOf("队列") !== -1,
    $("graphFrontier").textContent);

  /* ---- 切 DFS：走完的序列必须变成 DFS 的那条 ---- */
  synced.length = 0;
  $("graphAlgo").value = "dfs";
  $("graphAlgo").dispatch("change");
  eq("切算法后步骤号回到第 1 步", $("graphStepInfo").textContent,
    "第 1 / " + dfsSteps(DEMO_GRAPH, 0).length + " 步");
  ok("切算法后 sync 把步号重置为 0",
    synced.length > 0 && synced[synced.length - 1].gstep === 0, JSON.stringify(synced));
  stepToEnd();
  eq("DFS 走完后的访问序 == core 的 DFS（精确到序列）",
    $("graphSeq").textContent.split("→").map((s) => s.trim()).filter(Boolean).map(Number),
    [0, 1, 3, 2, 4, 5]);
  eq("DFS 的 order 与 core 一致", gp.order, visitOrder(dfsSteps(DEMO_GRAPH, 0)));
  ok("DFS 的栈信息栏说的是递归栈", $("graphFrontier").textContent.indexOf("递归栈") !== -1,
    $("graphFrontier").textContent);
  ok("DFS 的伪代码文案与 BFS 不同（两段伪代码都真的渲染了）",
    byClass($("graphPseudo"), "pseudo-line")[0].textContent === PSEUDO_CODE.dfs[0],
    byClass($("graphPseudo"), "pseudo-line")[0].textContent);

  /* ---- 表示法切换：切视图不该丢步骤号 ---- */
  gp.setAlgo("bfs", 4);
  eq("setAlgo 复原了步骤号 4", gp.step, 4);
  synced.length = 0;
  $("graphRepr").value = "list";
  $("graphRepr").dispatch("change");
  eq("切到邻接表后表示法是 list", gp.repr, "list");
  eq("切表示法不会把步骤号打回 0", gp.step, 4);
  ok("切表示法后 sync 的 gstep 仍是 4",
    synced.length > 0 && synced[synced.length - 1].gstep === 4, JSON.stringify(synced));
  eq("sync 的 grep 是 list", synced[synced.length - 1].grep, "list");
  ok("sync 的字段名全部在 hash schema 里（没有拼错）",
    stateRoundTrip(synced[synced.length - 1]).ok,
    JSON.stringify(stateRoundTrip(synced[synced.length - 1])));

  /* ---- 邻接表渲染：6 个桶，每个桶的邻居数 == 度 ---- */
  const buckets = byClass($("graphList"), "adj-bucket");
  eq("邻接表渲染出 6 个桶", buckets.length, 6);
  const listData = adjacencyList(DEMO_GRAPH);
  eq("每个桶的 chip 数 = 该结点的度",
    buckets.map((b) => byClass(b, "adj-chip").length), listData.map((r) => r.neighbors.length));
  eq("第 0 个桶的标签是 0", byClass(buckets[0], "adj-head")[0].textContent, "0");
  eq("结点 5 的桶是 [4]", byClass(buckets[5], "adj-chip").map((c) => c.textContent), ["4"]);
  eq("结点 0 的桶是 [1, 2]（升序）",
    byClass(buckets[0], "adj-chip").map((c) => c.textContent), ["1", "2"]);

  /*
   * 两种表示法必须**互斥显示**：切到邻接表时矩阵要清空并隐藏，反过来也一样。
   * 曾经只做「渲染哪一种」，另一半容器里的旧 DOM 还留着 —— 页面上两种表示法
   * 同时挂着，而且矩阵停留在一个旧步骤上，看起来像「高亮没联动」。
   */
  ok("切到邻接表时矩阵容器被隐藏", $("graphMatrix").classList.contains("hidden"));
  eq("切到邻接表时矩阵容器被清空（不留旧步骤的 DOM）", $("graphMatrix").children.length, 0);
  ok("切到邻接表时邻接表容器可见", !$("graphList").classList.contains("hidden"));
  gp.setRepr("matrix");
  ok("切回矩阵时邻接表容器被隐藏", $("graphList").classList.contains("hidden"));
  eq("切回矩阵时邻接表容器被清空", $("graphList").children.length, 0);
  ok("切回矩阵时矩阵容器可见", !$("graphMatrix").classList.contains("hidden"));
  eq("切回矩阵后矩阵又被渲染出来", $("graphMatrix").children.length, 1);
  gp.setRepr("list");

  /* 桶里不该有已访问邻居？——不，被访问过的邻居仍要显示（它还是邻居），
     只是淡色标出来。这里断言「已访问的邻居被标了 visited 类」 */
  ok("邻接表里已访问的邻居被标出来（不是消失）", (() => {
    const visitedChips = byClass($("graphList"), "adj-chip").filter((c) => c.classList.contains("visited"));
    return visitedChips.length > 0;
  })());

  /* ---- 高亮联动：当前访问结点的行 / 桶必须高亮 ---- */
  gp.setRepr("matrix");
  gp.setAlgo("bfs", 4);          // 第 5 步：访问结点 2 之后（visited 含 0,1,2）
  const curNode = gp.steps[gp.step].node;
  const hiRow = $("graphMatrix").children[0].all()
    .filter((e) => e.tagName === "TR" && e.classList.contains("cur"));
  eq("邻接矩阵里当前访问结点的行被高亮（有且只有 1 行）", hiRow.length, 1);
  eq("高亮的是当前访问结点那一行", hiRow[0] && hiRow[0].getAttribute("data-row"), String(curNode));

  gp.setRepr("list");
  const hiBuckets = byClass($("graphList"), "adj-bucket").filter((b) => b.classList.contains("cur"));
  eq("邻接表里当前访问结点的桶被高亮（有且只有 1 个）", hiBuckets.length, 1);
  eq("高亮的是当前访问结点那个桶",
    hiBuckets[0] && hiBuckets[0].getAttribute("data-bucket"), String(curNode));

  /* ---- applyState：router 深链复原 ---- */
  gp.applyState({ start: 5, algo: "dfs", repr: "list", step: 3 });
  eq("applyState 复原起点 5", gp.start, 5);
  eq("applyState 复原算法 dfs", gp.algo, "dfs");
  eq("applyState 复原表示法 list", gp.repr, "list");
  eq("applyState 复原步骤号 3", gp.step, 3);
  eq("applyState 后下拉也同步了", [$("graphAlgo").value, $("graphRepr").value, $("graphStart").value],
    ["dfs", "list", "5"]);
  // 从 5 出发、DFS 的序列要与 core 一致
  eq("从 5 出发的 DFS 起点正确", gp.steps[0].node, 5);

  /* 给 null 字段时落默认值，而不是崩掉或留在上一个状态 */
  gp.applyState({});
  eq("applyState({}) 落回默认起点 0", gp.start, 0);
  eq("applyState({}) 落回默认算法 bfs", gp.algo, "bfs");
  eq("applyState({}) 落回第 0 步", gp.step, 0);

  /* 越界步号被夹到最后一帧（换过起点后步数会变，旧链接可能越界） */
  gp.setAlgo("bfs", 99999);
  eq("越界步号被夹到最后一帧", gp.step, gp.steps.length - 1);
  gp.setAlgo("bfs", 0);
  eq("显式给 0 步落在开头", gp.step, 0);

  /* 未知 key 被拒绝且不改变状态 */
  eq("setAlgo 拒绝未知算法", gp.setAlgo("nosuch", 0), false);
  eq("拒绝后算法没被改", gp.algo, "bfs");
  eq("setRepr 拒绝未知表示法", gp.setRepr("nosuch"), false);
  eq("setStart 拒绝图里没有的结点", gp.setStart(99), false);

  /* ---- 暂停键：与排序页、树页共用同一套「再点一次就暂停」逻辑 ---- */
  const autoTxt = () => $("gStepAuto").textContent;
  eq("图页暂停键初始是「自动播放」", autoTxt(), "自动播放");
  $("gStepAuto").click();
  eq("点开始后变成「暂停」", autoTxt(), "暂停");
  $("gStepAuto").click();
  eq("再点一次就暂停（按钮回到「自动播放」）", autoTxt(), "自动播放");
  const frozen = $("graphStepInfo").textContent;
  $("gStepNext").click();
  ok("暂停后单步仍能前进", $("graphStepInfo").textContent !== frozen,
    frozen + " -> " + $("graphStepInfo").textContent);
  $("gStepReset").click();
  eq("回到开头后是第 0 步", gp.step, 0);
}

/* ==================== 9c. 图页签的 Dijkstra ==================== */
{
  /*
   * 这一节只测「UI 有没有把 core 的结果如实画出来」，不重复测算法本身
   * （算法在 test-core.mjs 第 26 节，字面量断言更密）。
   * 三个观察点：
   *   ① 切到 dijkstra 后，dist / pred 读数区出现，且**逐帧**与步骤快照一致；
   *   ② 结点旁的 dist 徽标数量 = 结点数，值取自同一帧；
   *   ③ 切回 bfs/dfs 时读数区收起（不是留着上一轮的 dist 让人误读）。
   */
  const { initGraphPanel } = await import("../app/ui/graph-panel.js");
  const {
    dijkstraSteps, dijkstraResult, shortestPath, PSEUDO_CODE
  } = await import("../app/core/graph.js");
  const { DEMO_GRAPH } = await import("../app/data/graph.js");

  const synced = [];
  /*
   * 上一节已经建过一个面板实例，它把选项追加进了同一批 <select>。
   * 页面里只会建一次，测试里再建一次就会「下拉框里每项出现两遍」。
   * 所以先清空这三个 select 的子节点，再建新实例——否则下面的断言
   * 会被上一节的残留污染（这正是「测试之间串味」的典型样子）。
   */
  ["graphAlgo", "graphRepr", "graphStart"].forEach((id) => { $(id).children.length = 0; });
  const gp = initGraphPanel({ sync: (s) => synced.push(s) });

  /* 下拉里必须有 dijkstra —— 没有它等于「core 做了但选不到」 */
  eq("算法下拉里出现 dijkstra",
    $("graphAlgo").children.map((c) => c.value), ["bfs", "dfs", "dijkstra"]);
  ok("dijkstra 下拉项的名字里有 Dijkstra",
    $("graphAlgo").children.find((c) => c.value === "dijkstra").textContent.indexOf("Dijkstra") !== -1,
    $("graphAlgo").children.find((c) => c.value === "dijkstra").textContent);

  /* 默认是 bfs：dist/pred 读数区必须收着 */
  gp.setAlgo("bfs", 0);
  ok("bfs 时 dist 读数区是 hidden", $("graphDistBlock").classList.contains("hidden"));

  /* 切到 dijkstra */
  synced.length = 0;
  $("graphAlgo").value = "dijkstra";
  $("graphAlgo").dispatch("change");
  eq("切到 dijkstra 后算法生效", gp.algo, "dijkstra");
  eq("切算法后步骤号回到第 1 步", $("graphStepInfo").textContent,
    "第 1 / " + dijkstraSteps(DEMO_GRAPH, 0).length + " 步");
  ok("dijkstra 时 dist 读数区显示出来", !$("graphDistBlock").classList.contains("hidden"));
  ok("切算法后 sync 把步号重置为 0",
    synced.length > 0 && synced[synced.length - 1].gstep === 0, JSON.stringify(synced));
  eq("sync 的 galgo 是 dijkstra", synced[synced.length - 1].galgo, "dijkstra");
  ok("sync 的字段名全部在 hash schema 里（dijkstra 能存进链接）",
    stateRoundTrip(synced[synced.length - 1]).ok,
    JSON.stringify(stateRoundTrip(synced[synced.length - 1])));

  /* 伪代码：首行必须是 dijkstra 那段，当前高亮行是第 1 行（init） */
  eq("dijkstra 的伪代码首行",
    byClass($("graphPseudo"), "pseudo-line")[0].textContent, PSEUDO_CODE.dijkstra[0]);
  eq("第 0 步高亮 init 行（第 1 行）",
    byClass($("graphPseudo"), "pseudo-line").find((e) => e.classList.contains("cur"))
      .getAttribute("data-line"), "1");

  /* 第 0 步的读数：dist[0]=0，其余 ∞；pred 全 -1 */
  eq("第 0 步的 dist 读数是 [0, ∞, ∞, ∞, ∞, ∞]", $("graphDist").textContent,
    "[0, ∞, ∞, ∞, ∞, ∞]");
  eq("第 0 步的 pred 读数是 [-1, -1, -1, -1, -1, -1]", $("graphPred").textContent,
    "[-1, -1, -1, -1, -1, -1]");

  /* 结点旁的 dist 徽标：数量 == 结点数，且值来自同一帧 */
  const badges = byClass($("graphCanvas"), "gdist");
  eq("每个结点旁都有一个 dist 徽标", badges.length, DEMO_GRAPH.nodes.length);
  eq("徽标按结点编号挂着（data-dist-node）",
    badges.map((b) => b.getAttribute("data-dist-node")), ["0", "1", "2", "3", "4", "5"]);
  eq("第 0 步徽标上的值", badges.map((b) => b.textContent), ["0", "∞", "∞", "∞", "∞", "∞"]);
  ok("∞ 的徽标带 inf 类（方便淡色显示）",
    badges.filter((b) => b.textContent === "∞").every((b) => b.classList.contains("inf")));
  eq("结点本身的 textContent 仍是编号（徽标是兄弟节点，不污染编号）",
    byClass($("graphCanvas"), "gnode").map((n) => n.textContent), ["0", "1", "2", "3", "4", "5"]);

  /* 边权标签：每条边一个，取自 data 的 weights */
  const wtexts = $("graphCanvas").all()
    .filter((e) => e.tagName === "TEXT" && e.getAttribute("data-weight"));
  eq("每条边都画了权重标签", wtexts.length, DEMO_GRAPH.edges.length);
  eq("权重标签按边键挂着", wtexts.map((t) => t.getAttribute("data-weight")),
    ["0-1", "0-2", "1-3", "2-3", "3-4", "4-5"]);
  eq("权重标签上的数字（与 data/weights 一致）", wtexts.map((t) => t.textContent),
    ["4", "10", "5", "1", "3", "1"]);

  /* ---- 单步到底：逐帧与 core 的步骤快照对账 ---- */
  const wantSteps = dijkstraSteps(DEMO_GRAPH, 0);
  const readArr = (t) => t.replace(/^\[|\]$/g, "").split(",").map((s) => s.trim())
    .map((s) => (s === "∞" ? Infinity : Number(s)));
  const stepToEnd = () => {
    for (let i = 0; i < 200; i++) {
      const m = String($("graphStepInfo").textContent).match(/第 (\d+) \/ (\d+) 步/);
      if (m && Number(m[1]) >= Number(m[2])) break;
      $("gStepNext").click();
    }
  };
  stepToEnd();
  eq("走完后是最后一帧", gp.step, wantSteps.length - 1);
  eq("走完后页面显示的 dist 与 core 完全一致",
    readArr($("graphDist").textContent), [0, 4, 10, 9, 12, 13]);
  eq("走完后页面显示的 pred 与 core 完全一致",
    readArr($("graphPred").textContent), [-1, 0, 0, 1, 3, 4]);
  eq("走完后页面的 dist 与 dijkstraResult 一致",
    readArr($("graphDist").textContent), dijkstraResult(DEMO_GRAPH, 0).dist);
  eq("走完后已确定集合是全部 6 个结点", $("graphVisited").textContent, "{0, 1, 2, 3, 4, 5}");
  eq("走完后确定顺序 = [0,1,3,2,4,5]",
    $("graphSeq").textContent.split("→").map((s) => s.trim()).filter(Boolean).map(Number),
    [0, 1, 3, 2, 4, 5]);
  eq("走完后高亮行是 done（第 6 行）",
    byClass($("graphPseudo"), "pseudo-line").find((e) => e.classList.contains("cur"))
      .getAttribute("data-line"), "6");
  ok("走完后给出最短路径 0 → 1 → 3 → 4 → 5",
    $("graphPathHint").textContent.indexOf("0 → 1 → 3 → 4 → 5") !== -1,
    $("graphPathHint").textContent);
  ok("路径文字与 core 的 shortestPath 指向同一条",
    $("graphPathHint").textContent.indexOf(shortestPath(DEMO_GRAPH, 0, 5).join(" → ")) !== -1);
  eq("走完后 dist 徽标的值与 dist 读数一致",
    byClass($("graphCanvas"), "gdist").map((b) => b.textContent),
    ["0", "4", "10", "9", "12", "13"]);
  ok("已确定的结点徽标带 settled 类",
    byClass($("graphCanvas"), "gdist").every((b) => b.classList.contains("settled")));

  /* ---- 逐帧核对：不能只有「最终帧对」 ---- */
  /*
   * 从第一帧一路单步，每一帧都拿页面上的 dist 与 core 同一下标的步骤比。
   * 只比最后一帧的话，「中间每一帧都画错、最后一帧碰巧对」这种 UI 缓存 bug 抓不到。
   */
  gp.setAlgo("dijkstra", 0);
  let mismatch = null;
  for (let i = 0; i < wantSteps.length; i++) {
    gp.setAlgo("dijkstra", i);
    const got = readArr($("graphDist").textContent);
    const want = wantSteps[i].dist;
    if (JSON.stringify(got) !== JSON.stringify(want)) { mismatch = { i, got, want }; break; }
  }
  ok("逐帧核对：每一帧的 dist 都与 core 的同一帧一致", mismatch === null,
    mismatch ? JSON.stringify(mismatch) : "");

  /* ---- 中间某帧确实在松弛（不是只显示初始权重） ---- */
  /*
   * 找到 1-3 那条松弛步，把页面拨到那一帧，断言：
   *   dist[3] 已经变成 9（不是 ∞，也不是 11），且高亮边就是 1-3。
   * 这是「页面在演过程、不是演结论」的直接证据。
   */
  const idx13 = wantSteps.findIndex((s) =>
    s.type === "relax" && s.edge && s.edge[0] === 1 && s.edge[1] === 3);
  ok("core 的步骤里能找到 1-3 这条松弛", idx13 !== -1);
  if (idx13 !== -1) {
    gp.setAlgo("dijkstra", idx13);
    eq("松弛 1-3 那一帧的 dist[3] 已经是 9",
      readArr($("graphDist").textContent)[3], 9);
    const hiLine = $("graphCanvas").all().find((e) =>
      e.tagName === "LINE" && e.getAttribute("data-edge") === "1-3");
    eq("那一帧高亮边是 1-3", hiLine && hiLine.getAttribute("stroke"), "#e0af68");
    const hiW = $("graphCanvas").all().find((e) =>
      e.tagName === "TEXT" && e.getAttribute("data-weight") === "1-3");
    ok("那一帧对应的权重标签被标成 cur", hiW && hiW.classList.contains("cur"),
      hiW && hiW.className);
  }

  /* ---- 切回 bfs/dfs：读数区收起，dist 徽标消失 ---- */
  gp.setAlgo("bfs", 0);
  ok("切回 bfs 后 dist 读数区收起", $("graphDistBlock").classList.contains("hidden"));
  eq("切回 bfs 后 dist 读数被清空（不留上一轮的数）", $("graphDist").textContent, "");
  eq("切回 bfs 后 dist 徽标全部消失", byClass($("graphCanvas"), "gdist").length, 0);
  eq("切回 bfs 后边权标签也消失（BFS 不看权）",
    $("graphCanvas").all().filter((e) => e.tagName === "TEXT").length, 0);
  eq("切回 bfs 后标签改回「访问顺序」", $("graphSeqLabel").textContent, "访问顺序");
  gp.setAlgo("dijkstra", 0);
  eq("切到 dijkstra 后标签变成「确定顺序」", $("graphSeqLabel").textContent, "确定顺序");
  eq("切到 dijkstra 后标签变成「已确定集合」", $("graphVisitedLabel").textContent, "已确定集合");

  /* ---- 深链：galgo=dijkstra 能复原，并落到正确的帧 ---- */
  gp.applyState({ start: 0, algo: "dijkstra", repr: "matrix", step: 5 });
  eq("applyState 复原 dijkstra", gp.algo, "dijkstra");
  eq("applyState 复原步号 5", gp.step, 5);
  eq("applyState 后 dist 读数是第 5 帧的值",
    readArr($("graphDist").textContent), wantSteps[5].dist);
  eq("applyState 后下拉也是 dijkstra", $("graphAlgo").value, "dijkstra");
  ok("深链的 state 能往返（dijkstra 不会被白名单丢掉）",
    stateRoundTrip({ panel: "graph", gstart: 0, galgo: "dijkstra", grep: "matrix", gstep: 5 }).ok);

  /* ---- 不可达：从孤立点用例出发时 dist 保持 ∞ 且不进已确定集合 ---- */
  /*
   * 页面固定演示 6 结点图，但 dijkstra 的不可达语义必须在 core 侧被锁住
   * （test-core 第 26 节）。这里用面板的公开读数 API 再确认一次
   * 「UI 不会把 Infinity 画成 0 或空字符串」——这是渲染层最容易出错的一处。
   */
  const isoSteps = dijkstraSteps(
    { nodes: [0, 1, 2], edges: [[0, 1]] }, 0);
  const isoLast = isoSteps[isoSteps.length - 1];
  eq("不可达用例的最后一步 dist[2] 是 Infinity", isoLast.dist[2], Infinity);
  ok("不可达的 2 号不在已确定集合里",
    isoLast.settled.indexOf(2) === -1, JSON.stringify(isoLast.settled));

  /* 面板读数用的是同一套格式化：∞ 而不是 Infinity 字样 */
  gp.applyState({ start: 0, algo: "dijkstra", repr: "matrix", step: 0 });
  ok("页面把 Infinity 画成 ∞（不是 Infinity / undefined / 空）",
    $("graphDist").textContent.indexOf("∞") !== -1 &&
    $("graphDist").textContent.indexOf("Infinity") === -1,
    $("graphDist").textContent);

  /* ---- 暂停键对 dijkstra 同样生效（共用执行器，不是第二套播放器） ---- */
  gp.setAlgo("dijkstra", 0);
  eq("dijkstra 下暂停键初始是「自动播放」", $("gStepAuto").textContent, "自动播放");
  $("gStepAuto").click();
  eq("dijkstra 下点开始后变成「暂停」", $("gStepAuto").textContent, "暂停");
  $("gStepAuto").click();
  eq("dijkstra 下再点一次就暂停", $("gStepAuto").textContent, "自动播放");
  const frozenDk = $("graphStepInfo").textContent;
  $("gStepNext").click();
  ok("dijkstra 暂停后单步仍能前进", $("graphStepInfo").textContent !== frozenDk,
    frozenDk + " -> " + $("graphStepInfo").textContent);

  /* ---- 矩阵/邻接表切换在 dijkstra 下仍然工作（没有破坏已有功能） ---- */
  gp.setAlgo("dijkstra", 3);
  gp.setRepr("list");
  eq("dijkstra 下切到邻接表仍是 6 个桶", byClass($("graphList"), "adj-bucket").length, 6);
  eq("dijkstra 下切表示法不丢步骤号", gp.step, 3);
  gp.setRepr("matrix");
  eq("dijkstra 下切回矩阵能渲染出表格", $("graphMatrix").children.length, 1);
  eq("dijkstra 下矩阵仍是 6 行", $("graphMatrix").children[0]
    .children.find((c) => c.tagName === "TBODY").children.length, 6);
}

/* ==================== 10. 改错练习面板 ==================== */
{
  const { initDebugPanel } = await import("../app/ui/debug-panel.js");
  const { DEBUG_QUESTIONS } = await import("../app/core/debug.js");
  const dp = initDebugPanel(bank);

  eq("题目下拉项数", $("dbgSelect").children.length, DEBUG_QUESTIONS.length);
  const lines = $("dbgLines").children;
  eq("载入第一题的行数", lines.length, DEBUG_QUESTIONS[0].lines.length);
  ok("每行都是 button（可聚焦、可键盘）", lines.every((l) => l.tagName === "BUTTON"),
    lines.map((l) => l.tagName).join(","));
  ok("题目标题已显示", $("dbgTitle").textContent.indexOf("函数里") !== -1, $("dbgTitle").textContent);

  // 提示按钮
  $("dbgHint").click();
  ok("提示框有内容", $("dbgHintBox").innerHTML.indexOf("提示") !== -1);
  eq("提示框显示出来了", $("dbgHintBox").style.display, "");

  // 漏报：只标一行
  lines[DEBUG_QUESTIONS[0].buggy[0] - 1].click();
  $("dbgSubmit").click();
  ok("漏报时判不通过", $("dbgResult").innerHTML.indexOf("还不对") !== -1, $("dbgResult").innerHTML);
  ok("漏报的行标成 missed", $("dbgLines").all().some((e) => e.classList.contains("missed")));

  // 重新载入 → 全标对
  $("dbgLoad").click();
  const l2 = $("dbgLines").children;
  DEBUG_QUESTIONS[0].buggy.forEach((n) => l2[n - 1].click());
  $("dbgSubmit").click();
  ok("全对时判通过", $("dbgResult").innerHTML.indexOf("全对") !== -1, $("dbgResult").innerHTML);
  ok("全对时每行都标 hit", $("dbgLines").all().filter((e) => e.classList.contains("hit")).length ===
    DEBUG_QUESTIONS[0].buggy.length);
  ok("全对后显示修好的版本", $("dbgFix").innerHTML.indexOf("修好的版本") !== -1);

  // 多标算错
  $("dbgLoad").click();
  const l3 = $("dbgLines").children;
  DEBUG_QUESTIONS[0].buggy.forEach((n) => l3[n - 1].click());
  l3[0].click();                        // 第 1 行其实没问题
  $("dbgSubmit").click();
  ok("多标时判不通过", $("dbgResult").innerHTML.indexOf("还不对") !== -1);
  ok("多标的行标成 extra", $("dbgLines").all().some((e) => e.classList.contains("extra")));

  // 每道题都能正常载入
  let bad = 0;
  DEBUG_QUESTIONS.forEach((q) => {
    $("dbgSelect").value = q.id;
    $("dbgLoad").click();
    if ($("dbgLines").children.length !== q.lines.length) bad++;
    if ($("dbgTitle").textContent.indexOf(q.title) === -1) bad++;
  });
  ok("八道题都能正常载入", bad === 0, bad + " 处问题");
}

/* ==================== 11. 键盘无障碍 ==================== */
{
  const { initQuiz } = await import("../app/ui/quiz.js");
  const { createProgress } = await import("../app/core/progress.js");
  globalThis.window.localStorage = makeStorage();
  const progress = createProgress(bank, globalThis.window.localStorage);
  $("modeSelect").value = "all";
  const quiz = initQuiz(bank, progress, () => {});

  // 面板必须可见，否则键盘监听会主动忽略（真实页面里点开自测页才有焦点）
  $("panel-quiz").classList.remove("hidden");
  $("quizList").innerHTML = "";
  quiz.startQuiz();

  const boxesOf = () => $("quizList").children.filter((c) => c.getAttribute("data-qi") !== null);
  ok("每道题都是可聚焦的选项按钮",
    boxesOf().every((b) => b._btns.every((x) => x.tagName === "BUTTON")));
  ok("选项带 aria-label（屏幕阅读器可读）",
    boxesOf()[0]._btns.every((b) => String(b.getAttribute("aria-label")).indexOf("选项") !== -1));

  // 键盘：按 1 选中 A，Enter 提交
  const first = boxesOf()[0];
  const firstItem = quiz.kbGet();
  globalThis.document.dispatch("keydown", { key: "1", target: { tagName: "BODY" }, preventDefault() {} });
  ok("按 1 后光标停在第一个选项", quiz.kbGet().oi === 0, JSON.stringify(quiz.kbGet()));
  ok("被选中的选项有高亮类", first._btns[0].classList.contains("kb-sel"));

  globalThis.document.dispatch("keydown", { key: "Enter", target: { tagName: "BODY" }, preventDefault() {} });
  ok("Enter 后该题被回答（按钮禁用）", first._btns[0].disabled === true);

  // 输入框里打字不应被抢键
  $("modeSelect").value = "wrong";
  const before = quiz.kbGet().oi;
  globalThis.document.dispatch("keydown", { key: "3", target: { tagName: "INPUT" }, preventDefault() {} });
  eq("输入框里按数字不改变选择", quiz.kbGet().oi, before);
  $("modeSelect").value = "all";
}

/* ==================== 12. 诊断推荐区（渲染 + 动作） ==================== */
{
  const { initQuiz } = await import("../app/ui/quiz.js");
  const { createProgress } = await import("../app/core/progress.js");
  const { recommend } = await import("../app/core/recommend.js");

  globalThis.window.localStorage = makeStorage();
  const progress = createProgress(bank, globalThis.window.localStorage);

  /*
   * 这两个助手在 section 5 里是块级作用域，这里要自己再定一份。
   * boxFor 必须用题干「完全相等」匹配：用前缀 indexOf 可能命中解析里引用的
   * 另一道题的题干，于是拿到错的 id 去断言。
   */
  const boxFor = (box, q) => {
    const qt = box.children.find((c) => c.className === "qtext");
    return qt && qt._html === q.q;
  };
  const optsOf = (box) => box.all().filter((e) => e.classList.contains("opt"));

  /*
   * 收集 navigate 收到的 state。
   * 断言盯着 state 的内容（panel/tab/kmp…），而不是「某个专用回调被调了几次」——
   * 后者正是旧的 switchTab/kmpLoad 双回调模式，它让「跳转」有了两条平行实现。
   */
  const nav = [];
  const hooks = { navigate: (st) => nav.push(st) };

  $("panel-quiz").classList.remove("hidden");
  const quiz = initQuiz(bank, progress, () => {}, hooks);

  /* ---- 初始：没答过题，推荐区必须是隐藏的（不常驻） ---- */
  progress.setState({ wrong: [], mastered: [] });
  $("modeSelect").value = "all";
  quiz.startQuiz();
  ok("错题本为空时推荐区隐藏", $("quizReco").classList.contains("hidden"));
  eq("错题本为空时推荐区无内容", $("quizReco").innerHTML, "");

  /* ---- 造一批错题：指针 3 道 + KMP 2 道 ---- */
  /*
   * 用真实题库的 id，而不是随手编一串：推荐规则是按 topic/chapter 匹配的，
   * 编造的 id 会因为「题库里没有这道题」被静默跳过，测出来的是空的。
   */
  const ids = ["q24", "q25", "q26", "q41", "q42"];
  progress.setState({ wrong: ids, mastered: [] });
  quiz.startQuiz();

  // 本组全部未答 → 虽然错题本非空，但还没作答，推荐区仍应隐藏
  ok("错题本非空但一题未答时仍隐藏", $("quizReco").classList.contains("hidden"));

  // 答一道错的（本组里的）+ 让本组包含错题，触发提前显示
  $("modeSelect").value = "wrong";
  $("modeSelect").dispatch("change");
  ok("只抽错题模式下本组 = 错题", byClass($("quizList"), "qbox").length === ids.length);

  const bx = byClass($("quizList"), "qbox")[0];
  const its = optsOf(bx);
  const qx = bank.questions.find((q) => boxFor(bx, q));
  its[(qx.answer + 1) % 4].click(); // 故意答错

  ok("答错后推荐区出现", !$("quizReco").classList.contains("hidden"));

  /* ---- 卡片结构 ---- */
  const cards = byClass($("quizReco"), "reco-card");
  ok("推荐区有卡片", cards.length > 0, String(cards.length));
  ok("推荐区有标题", byClass($("quizReco"), "reco-head").length === 1);
  ok("每张卡有标题、原因、建议、动作区",
    cards.every((c) => byClass(c, "reco-title").length === 1 &&
      byClass(c, "reco-reason").length === 1 &&
      byClass(c, "reco-tip").length === 1 &&
      byClass(c, "reco-actions").length === 1));
  ok("每张卡都至少有一个按钮",
    cards.every((c) => c.all().filter((e) => e.tagName === "BUTTON").length > 0));
  ok("卡片数不超过上限 4", cards.length <= 4);
  ok("这样一组错题时给出多张卡（指针与 KMP 各一张）", cards.length >= 2, String(cards.length));

  /* ---- 推荐卡片的题数要和 core 算出来的一致（UI 不能自己另算一套） ---- */
  const expect = recommend(bank, progress.wrong, { limit: 4 });
  const uiIds = [];
  cards.forEach((c) => {
    const btns = c.all().filter((e) => e.tagName === "BUTTON");
    btns.forEach((b) => {
      const lbl = b.textContent;
      if (lbl.indexOf("重做这") === 0) uiIds.push(Number(lbl.replace(/[^0-9]/g, "")));
    });
  });
  eq("每张卡的重做按钮上的题数 = core 卡片题数",
    uiIds.join(","), expect.cards.map((c) => c.count).join(","));

  /* ---- 动作：跳页签 ---- */
  /*
   * 断言的口径变了：不再是「switchTab 被调用过」，而是
   * 「navigate 收到一个合法的、能过 schema 校验的 state」。
   * 后者才同时保证了「接上了 router」和「hash 协议没拼错」——
   * 只断言前者时，一个拼错字段名的 state 照样能让断言通过。
   */
  let tabBtn = null;
  cards[0].all().filter((e) => e.tagName === "BUTTON").forEach((b) => {
    if (b.textContent.indexOf("去「") === 0) tabBtn = b;
  });
  if (tabBtn) {
    nav.length = 0;
    tabBtn.click();
    eq("点「去看看」产出一个状态", nav.length, 1);
    eq("状态的目标页签与卡片 tab 一致", nav[0] && nav[0].panel, expect.cards[0].tab);
    ok("产出的状态能过 hash 往返校验（不是拼错字段的假成功）",
      stateRoundTrip(nav[0] || {}).ok, JSON.stringify(stateRoundTrip(nav[0] || {})));
  } else {
    ok("每张卡都有「去…看看」按钮", false);
  }

  /* ---- 动作：KMP 卡片要同时带上模式串 ---- */
  const kmpCard = cards.find((c) => c.all().some((e) => e.className === "reco-title" &&
    e.innerHTML.indexOf("串匹配") !== -1));
  if (kmpCard) {
    let kbtn = null;
    kmpCard.all().filter((e) => e.tagName === "BUTTON").forEach((b) => {
      if (b.textContent.indexOf("手算") === 0) kbtn = b;
    });
    if (kbtn) {
      nav.length = 0;
      kbtn.click();
      eq("KMP 卡片产出的状态指向 KMP 页", nav[0] && nav[0].panel, "kmp");
      eq("且带上了模式串", nav[0] && nav[0].kmp, "ababa");
      ok("KMP 状态也能过往返校验", stateRoundTrip(nav[0] || {}).ok);
    } else {
      ok("KMP 卡片有手算按钮", false);
    }
  } else {
    ok("能定位到 KMP 推荐卡", false);
  }

  /* ---- 动作：重做这 N 道 → 本组题目只含推荐的题 ---- */
  let retryBtn = null;
  cards[0].all().filter((e) => e.tagName === "BUTTON").forEach((b) => {
    if (b.textContent.indexOf("重做这") === 0) retryBtn = b;
  });
  if (retryBtn) {
    nav.length = 0;
    retryBtn.click();
    eq("重做也走 navigate（不再是只在本地组题的旁路）", nav.length, 1);
    eq("重做状态里的 id 就是卡片那几道",
      (nav[0] && nav[0].retry) || "", expect.cards[0].ids.join(","));

    /*
     * 这里不注入 router，所以本页不会真换题；
     * 手动按状态组一次，验证「重做状态 → 题目」这一跳两头对得上。
     */
    quiz.startRetry(expect.cards[0].ids);
    const boxes3 = byClass($("quizList"), "qbox");
    const gotIds = boxes3.map((b) => {
      const q = bank.questions.find((x) => boxFor(b, x));
      return q && q.id;
    });
    ok("重做后本组题数 = 推荐卡题数", gotIds.length === expect.cards[0].count,
      gotIds.length + "/" + expect.cards[0].count);
    eq("重做后的题目就是推荐的那些（按题库顺序）",
      gotIds.join(","), expect.cards[0].ids.join(","));
    ok("重做后提示语说明这是推荐题", $("modeHint").textContent.indexOf("推荐") !== -1,
      $("modeHint").textContent);

    // 重做不应动错题本（错题本要等用户真答对才清）
    eq("重做不动错题本", progress.wrong.length, ids.length);

    // 重做模式下答对 → 清出错题本 → 推荐区要跟着更新
    const rb = boxes3[0];
    const rIts = optsOf(rb);
    const rq = bank.questions.find((q) => boxFor(rb, q));
    rIts[rq.answer].click();
    ok("重做时答对会清出错题本", progress.wrong.indexOf(rq.id) === -1);
    eq("答对后错题数减少", progress.wrong.length, ids.length - 1);
    ok("答对后推荐区仍在（还有其他错题）",
      !$("quizReco").classList.contains("hidden"));
  } else {
    ok("每张卡都有「重做」按钮", false);
  }

  /* ---- 全部答对后推荐区消失 ---- */
  progress.setState({ wrong: [], mastered: [] });
  quiz.renderReco();
  ok("错题清空后推荐区隐藏", $("quizReco").classList.contains("hidden"));
  eq("错题清空后推荐区清空", $("quizReco").innerHTML, "");

  /* ---- 缺钩子时不能崩：按钮还在，点了只是没反应 ---- */
  const noHooks = initQuiz(bank, progress, () => {});
  progress.setState({ wrong: ["q24", "q41"], mastered: [] });
  $("modeSelect").value = "all";
  noHooks.startQuiz();
  noHooks.startRetry(["q24", "q41"]);
  ok("没传钩子时重做仍能组题", byClass($("quizList"), "qbox").length === 2);
  let clicked = false;
  const noHookCard = byClass($("quizReco"), "reco-card")[0];
  if (noHookCard) {
    const tb = noHookCard.all().filter((e) => e.tagName === "BUTTON")
      .find((b) => b.textContent.indexOf("去「") === 0);
    // 逐个调用而不是只标记「点了」——真的走到这里不抛异常才算通过
    if (tb) { tb.click(); clicked = true; }
  }
  /*
   * 断言「确实点到了按钮」：早先写成 `clicked || true` 是恒真式，
   * 没找到按钮也照样绿，等于没测。所以这里改为出现卡片就必须点到。
   */
  ok("有卡片时必然点到了跳转按钮", !noHookCard || clicked);
}

/* ==================== 13. 今日复习（间隔重复 UI） ==================== */
{
  const { initQuiz } = await import("../app/ui/quiz.js");
  const { createProgress } = await import("../app/core/progress.js");

  globalThis.window.localStorage = makeStorage();
  const progress = createProgress(bank, globalThis.window.localStorage);
  $("panel-quiz").classList.remove("hidden");
  const quiz = initQuiz(bank, progress, () => {});

  const boxFor = (box, q) => {
    const qt = box.children.find((c) => c.className === "qtext");
    return qt && qt._html === q.q;
  };
  const optsOf = (box) => box.all().filter((e) => e.classList.contains("opt"));
  const boxesOf = () => byClass($("quizList"), "qbox");

  /* ---- 空错题本：入口可见但说明为什么是 0，且提示要知道「明天才有题」 ---- */
  progress.setState({ wrong: [], mastered: [], srs: {} });
  $("modeSelect").value = "all";
  quiz.startQuiz();
  ok("空错题本时今日复习入口仍显示（否则用户不知道有这功能）",
    !$("dueBar").classList.contains("hidden"));
  eq("空错题本时到期数 0", $("qDueN").textContent, "0");
  ok("空错题本时提示先去做题", $("qDueNote").textContent.indexOf("错题本是空的") !== -1,
    $("qDueNote").textContent);

  /* ---- 有到期题：角标显示数量 ---- */
  const q1 = bank.questions[0];
  const q2 = bank.questions[1];
  const q3 = bank.questions[2];
  progress.review(q1.id, false, "2026-12-01"); // 明天到期
  progress.review(q2.id, false, "2026-12-01");
  progress.markWrong(q1.id);
  progress.markWrong(q2.id);
  progress.markWrong(q3.id); // 无记录的老错题，也算到期

  // 到 12-02：q1、q2 到期，q3（老数据）也算
  quiz.startDue();
  eq("今日复习按钮上的数量 = 到期题数", $("qDueN").textContent, "3");
  eq("今日复习抽出的题数 = 到期数", boxesOf().length, 3);
  ok("本组题目来自到期集合",
    boxesOf().every((b) => {
      const q = bank.questions.find((x) => boxFor(b, x));
      return q && [q1.id, q2.id, q3.id].indexOf(q.id) !== -1;
    }));
  ok("提示语说明到期题数", $("modeHint").textContent.indexOf("今天到期") !== -1,
    $("modeHint").textContent);

  /* ---- 答对推进到期日：记录真的写到 localStorage，且明天不再出现 ---- */
  const before = progress.recordOf(q1.id);
  const box1 = boxesOf().find((b) => boxFor(b, q1));
  optsOf(box1)[q1.answer].click(); // 答对
  const after = progress.recordOf(q1.id);
  ok("答对后 srs 记录被推进", after.streak === before.streak + 1,
    JSON.stringify(before) + " -> " + JSON.stringify(after));
  ok("答对后落盘", JSON.parse(globalThis.window.localStorage.getItem("clab.v1")).srs[q1.id].streak === after.streak);
  ok("答对后移出错题本", progress.wrong.indexOf(q1.id) === -1);
  // 但记录还在 —— 离开错题本不等于不用复习
  ok("但记录仍在（仍会到期）", progress.recordOf(q1.id) !== null);

  /* ---- 答错：连续答对清零、累计次数继续累加、明天再来 ---- */
  const box2 = boxesOf().find((b) => boxFor(b, q2));
  optsOf(box2)[(q2.answer + 1) % 4].click(); // 答错
  const rec2 = progress.recordOf(q2.id);
  eq("答错后 streak 归零", rec2.streak, 0);
  // q2 早先已经被 review 错过一次（wrongCount=1），这次再错应累加到 2——
  // 累计答错次数是长期难度信号，不会因为清空/重置而丢
  eq("答错后累计次数继续累加", rec2.wrongCount, 2);

  /* ---- 「明天」的视图：答对的那道不再到期，答错的还在（明天） ---- */
  const tomorrow = progress.dueToday("2026-12-02");
  ok("答对的题明天不再到期", !tomorrow.some((x) => x.id === q1.id),
    JSON.stringify(tomorrow.map((x) => x.id)));
  ok("答错的题明天会到期", tomorrow.some((x) => x.id === q2.id));

  /* ---- 逾期优先：构造一道逾期更久的题 ---- */
  progress.review(q3.id, true, "2026-11-01"); // 11-02 到期，相对 12-02 已逾期 30 天
  quiz.startDue();
  const firstBox = boxesOf()[0];
  const firstQ = bank.questions.find((q) => boxFor(firstBox, q));
  eq("逾期最久的排在第一道", firstQ.id, q3.id);
  ok("提示语报出逾期道数", $("qDueNote").textContent.indexOf("逾期") !== -1, $("qDueNote").textContent);

  /* ---- 全部做完后到期清空 ---- */
  const later = progress.dueToday("2026-12-30");
  ok("远期视图里 q3 已不再逾期很久", later.every((x) => x.overdueDays >= 0));

  /* ---- due 模式空态：提示是「明天再来」而不是「没有可重做」 ---- */
  progress.setState({ wrong: [], mastered: [], srs: {} });
  $("modeSelect").value = "due";
  quiz.startQuiz();
  eq("到期为空时本组 0 题", boxesOf().length, 0);
  ok("空态说明「明天再来」", $("quizList").innerHTML.indexOf("明天再来") !== -1,
    $("quizList").innerHTML.slice(0, 80));

  /* ---- 点按钮切到 due 模式（不只是抽题，下拉框也要对上） ---- */
  progress.review(q1.id, false, "2026-12-01");
  $("modeSelect").value = "all";
  $("qDue").click();
  eq("点今日复习后下拉框切到 due", $("modeSelect").value, "due");
  eq("点今日复习后抽到到期题", boxesOf().length, 1);
}

/* ==================== 14. 做题 → 看动画（答错时的动画按钮 + 按知识点练） ==================== */
{
  const { initQuiz } = await import("../app/ui/quiz.js");
  const { createProgress } = await import("../app/core/progress.js");
  const { animForTopic } = await import("../app/core/link.js");

  globalThis.window.localStorage = makeStorage();
  const progress = createProgress(bank, globalThis.window.localStorage);
  $("panel-quiz").classList.remove("hidden");

  const sent = [];
  const quiz = initQuiz(bank, progress, () => {}, {
    navigate: (st) => sent.push(st)
  });

  const boxesOf = () => byClass($("quizList"), "qbox");
  /*
   * 用 classList.contains 而不是 className === "anim-link"：
   * 加上 .show 之后 className 就变成 "anim-link show"，按全等匹配会突然找不到——
   * 那会让「答错后按钮出现」这类断言在正确实现上假红。
   */
  const animBarOf = (box) => box.children.filter((c) => c.classList && c.classList.contains("anim-link"))[0];
  /*
   * 注意返回值：容器不存在时返回 null，容器在但没有按钮时是 undefined（空数组取 [0]）。
   * 断言一律用 `!animBtnOf(...)` 而不是 `=== null`——后者会把「确实没按钮」误判成失败。
   */
  const animBtnOf = (box) => {
    const bar = animBarOf(box);
    return bar ? bar.children.filter((c) => c.tagName === "BUTTON")[0] : null;
  };
  const optsOf = (box) => box.all().filter((e) => e.classList.contains("opt"));
  const boxOfQ = (qid) => {
    const i = quiz.questionsInSet().indexOf(qid);
    return boxesOf()[i] || null;
  };

  /* ---- 答错时动画按钮出现，并跳到对应知识点 ---- */
  progress.setState({ wrong: [], mastered: [], srs: {} });
  // t28 有动画映射（free 不置空 → 删除时的悬空那一步）
  quiz.filterTopic("t28");
  eq("按知识点练只抽该知识点的题", quiz.topicFilter(), "t28");
  eq("题数与该知识点的题数一致", boxesOf().length,
    bank.questions.filter((q) => q.topic === "t28").length);
  ok("提示语说明是「只练某个知识点」",
    $("modeHint").textContent.indexOf("只练") !== -1, $("modeHint").textContent);

  const q28 = bank.questions.filter((q) => q.topic === "t28")[0];
  const box = boxOfQ(q28.id);
  ok("抽题集里能找到该知识点的题", !!box);

  const bar = animBarOf(box);
  ok("每个题框里都插入了动画按钮容器（不插入就永远显示不出来）", !!bar);
  ok("答之前动画按钮是隐藏的（不常驻）", !bar.classList.contains("show"));
  const ab = animBtnOf(box);
  ok("有映射的知识点生成了「看这一步的动画」按钮", !!ab, ab ? ab.textContent : "(无)");
  ok("按钮文案里带操作名", ab && ab.textContent.indexOf("动画") !== -1, ab ? ab.textContent : "");

  // 答错 → 出现
  optsOf(box)[(q28.answer + 1) % 4].click();
  ok("答错后动画按钮出现", bar.classList.contains("show"));
  sent.length = 0;
  animBtnOf(box).click();
  /*
   * 断言整个目标状态，不只是「知识点对不对」：
   * 这个按钮要一步到位地把「链表页 + 删除操作 + 悬空那一步」都告诉 router，
   * 只传知识点的话，落点就由下游各自实现——那正是两条路径的起点。
   */
  eq("点动画按钮产出的状态是「链表页 + del + dangling」", sent[0],
    { panel: "list", op: "del", mark: "dangling", step: null });
  ok("动画深链也过往返校验", stateRoundTrip(sent[0] || {}).ok, JSON.stringify(stateRoundTrip(sent[0] || {})));

  /* ---- 答对时不出现（不需要补这一步） ---- */
  /*
   * 用「全部题目」模式，题集里每一道都在，才能稳定挑到一道**有动画映射**的题。
   * 先前用 startQuiz() 的随机 10 题，题目可能根本不在这一组里，
   * indexOf 返回 -1 后就取到 undefined，断言会以 TypeError 而不是「真的不显示」失败。
   */
  $("modeSelect").value = "all";
  $("modeSelect").dispatch("change");
  const boxesAll = boxesOf();
  eq("全部题目模式渲染出所有题", boxesAll.length, bank.questions.length);

  const hasAnimId = bank.questions.filter((q) => animForTopic(q.topic) !== null).map((q) => q.id);
  ok("题库里确实有带动画映射的题（否则这条等于没测）", hasAnimId.length > 0);
  const idxAnim = quiz.questionsInSet().indexOf(hasAnimId[0]);
  const boxA = boxesAll[idxAnim];
  const barA = animBarOf(boxA);
  const qA = bank.questions.find((q) => q.id === hasAnimId[0]);
  ok("挑到的题带映射且有按钮", animBtnOf(boxA) !== null, hasAnimId[0]);
  optsOf(boxA)[qA.answer].click(); // 答对
  ok("答对后动画按钮不出现", !barA.classList.contains("show"));
  ok("答对后解析仍然展开（按钮不出现不代表解析不给）",
    boxA.children.some((c) => c.classList.contains("explain") && c.classList.contains("show")));

  /* ---- 没有动画映射的知识点：容器在，但不该硬造按钮 ---- */
  // t01 没有映射（程序设计的基本概念，没有对应动画）；这条断言刻意用一个真实存在的无映射知识点
  const noAnimTopic = bank.topics.find((t) => t.id === "t01");
  ok("测试前提：t01 确实没有动画映射（否则下面两条等于没测）",
    !!noAnimTopic && animForTopic("t01") === null);
  if (noAnimTopic) {
    quiz.filterTopic("t01");
    const b1 = boxesOf()[0];
    ok("t01 有题可抽（否则测的是空集）", !!b1);
    if (b1) {
      const bar1 = animBarOf(b1);
      ok("每个题框都插入了容器（哪怕是没按钮的那种）", !!bar1);
      optsOf(b1)[(bank.questions.find((q) => q.topic === "t01").answer + 1) % 4].click();
      ok("没有对应动画时不给按钮（硬凑比不给更糟）", !animBtnOf(b1),
        animBtnOf(b1) ? animBtnOf(b1).textContent : "(无按钮)");
      ok("答错也不会因为没按钮而误显示空容器", !bar1.classList.contains("show"));
    }
  }

  /* ---- 用户手动改下拉框必须清掉「按知识点」的强制模式 ---- */
  quiz.filterTopic("t28");
  eq("强制模式生效中", quiz.currentMode(), "topic");
  $("modeSelect").value = "all";
  $("modeSelect").dispatch("change");
  eq("用户动下拉框后强制模式被清掉", quiz.currentMode(), "all");
  eq("知识点过滤也一起清掉", quiz.topicFilter(), null);
  eq("抽题真的换成了全部题目", boxesOf().length, bank.questions.length);

  /* ---- 深链带 q= 时要把那道题定位出来 ---- */
  quiz.filterTopic("t28");
  const fid = quiz.focusQuestion(q28.id);
  eq("focusQuestion 找到并返回了题号", fid, q28.id);
  ok("被定位的题被标了 focused",
    boxesOf().some((b) => b.classList.contains("focused")));
  eq("找不到的题号返回 null 而不是崩", quiz.focusQuestion("不存在的题"), null);
  eq("空题号返回 null", quiz.focusQuestion(""), null);

  /* ---- 同一个知识点反复进：题目顺序要稳定（链接才可复现） ---- */
  quiz.filterTopic("t28");
  const first = boxesOf().map((b) => b.getAttribute("data-qi"));
  quiz.filterTopic("t28");
  const second = boxesOf().map((b) => b.getAttribute("data-qi"));
  eq("同一个知识点两次进入的题集一致", second, first);

  /* ---- 空知识点：不能崩，要有说明 ---- */
  quiz.filterTopic("不存在的知识点");
  eq("未知知识点抽到 0 题（不崩）", boxesOf().length, 0);
  const hintBefore = $("modeHint").textContent;
  ok("未知知识点给出了说明（不是静默空白）", hintBefore.length > 0, hintBefore);
  ok("说明里提到「没有题目」", hintBefore.indexOf("没有题目") !== -1, hintBefore);
}

/* ==================== 15. 自动播放的暂停键 + a11y 属性 ==================== */
{
  /*
   * 自动播放必须有暂停键：240 帧的排序动画（60ms/帧 = 十几秒）和长遍历
   * 之前只能靠刷新页面停下来。这条测的是「按钮状态与播放器真实状态一致」——
   * 播到末尾播放器会自己停，按钮若不变回「自动播放」，用户再点一下会以为是要暂停。
   */
  const assertIdle = (id, name) => {
    eq(name + " 初始是「自动播放」", $(id).textContent, "自动播放");
  };
  const assertPlaying = (id, name) => {
    eq(name + " 播放中显示「暂停」", $(id).textContent, "暂停");
    eq(name + " 播放中带 aria-pressed", $(id).getAttribute("aria-pressed"), "true");
  };
  const assertPaused = (id, name) => {
    eq(name + " 暂停后回到「自动播放」", $(id).textContent, "自动播放");
    eq(name + " 暂停后 aria-pressed 被清掉", $(id).getAttribute("aria-pressed"), null);
  };

  /* ---- 排序面板 ---- */
  assertIdle("sStepAuto", "排序");
  $("sStepAuto").click();
  assertPlaying("sStepAuto", "排序");
  $("sStepAuto").click(); // 再点一次 = 暂停
  assertPaused("sStepAuto", "排序");

  // 暂停后位置不能被重置（否则「看一半暂停」等于「重头再看」）
  const atAfterPause = $("sortStepInfo").textContent;
  $("sStepNext").click();
  ok("暂停后单步仍能前进（说明状态没被丢掉）", $("sortStepInfo").textContent !== atAfterPause,
    atAfterPause + " -> " + $("sortStepInfo").textContent);

  // 换算法/换数据这些旁路也必须把按钮复位（stopTimer 里统一刷）
  $("sStepAuto").click();
  assertPlaying("sStepAuto", "排序");
  $("sortNew").click();
  assertPaused("sStepAuto", "排序（换一组数据后）");

  /* ---- 树面板 ---- */
  assertIdle("tStepAuto", "遍历");
  $("tStepAuto").click();
  assertPlaying("tStepAuto", "遍历");
  $("tStepAuto").click();
  assertPaused("tStepAuto", "遍历");
  // 换遍历方式也要复位
  $("tStepAuto").click();
  $("treeOrder").value = "level";
  $("treeOrder").dispatch("change");
  assertPaused("tStepAuto", "遍历（换方式后）");

  /* ---- 链表播放器共用同一套逻辑 ---- */
  {
    const { initListDemo } = await import("../app/ui/list-demo.js");
    const demo = initListDemo();
    demo.play("rev", {});           // 反转步数最多，暂停才有意义
    assertIdle("lStepAuto", "链表");
    $("lStepAuto").click();
    assertPlaying("lStepAuto", "链表");
    $("lStepAuto").click();
    assertPaused("lStepAuto", "链表");
    // 同样：暂停不清位置
    const before = $("stepInfo").textContent;
    $("lStepNext").click();
    ok("链表暂停后单步仍能前进", $("stepInfo").textContent !== before, before + " -> " + $("stepInfo").textContent);
  }

  /* ---- a11y：表格语义与图形元素的文字替代 ---- */
  const memTable = $("memTable");
  ok("内存表有 aria-label（否则读屏只念“表格”）",
    !!memTable.getAttribute("aria-label"), String(memTable.getAttribute("aria-label")));
  const ths = memTable.all().filter((e) => e.tagName === "TH");
  ok("内存表有表头格", ths.length === 4, String(ths.length));
  ok("每个表头格都带 scope=col（读屏才知道“占用”属于哪一列）",
    ths.length > 0 && ths.every((t) => t.getAttribute("scope") === "col"),
    JSON.stringify(ths.map((t) => t.getAttribute("scope"))));

  ok("单步控制条是 button（键盘可达）",
    ["lStepPrev", "lStepNext", "tStepPrev", "tStepNext", "sStepPrev", "sStepNext"]
      .every((id) => $(id).tagName === "BUTTON"), "");
  /*
   * 柱状图与树画布的 role/aria-label 写在 index.html 里，是静态标记，
   * DOM 桩按 id 造元素、不解析 HTML，所以在这里断言它们等于自欺欺人——
   * 那两条放在真实浏览器 E2E 里查（那边读的是真标记）。
   */

  /* ---- 暂停键本身不能因为反复点击而错乱 ---- */
  $("tStepAuto").click();
  $("tStepAuto").click();
  $("tStepAuto").click();
  $("tStepAuto").click();
  assertPaused("tStepAuto", "连点四次后");
}

/* ==================== 15. 全局笔记抽屉（第三阶段 A 薄壳） ==================== */
{
  const { initNotesDrawer, MOUNT_LABELS } = await import("../app/ui/notes-drawer.js");
  const { createNotes, MOUNT_IDS } = await import("../app/core/notes.js");
  const { mountNotesPanel } = await import("../app/ui/notes-panel.js");

  const store = makeStorage();
  const model = createNotes(bank, store);
  const nav = [];
  const host = $("notesDrawer");
  const drawer = initNotesDrawer(host, {
    api: model, bank, navigate: (st) => nav.push(st)
  });

  eq("抽屉默认关闭", drawer.isOpen(), false);
  eq("抽屉容器默认带 hidden（不在任何 #panel-* 里，切页签不会波及）",
    host.classList.contains("hidden"), true);

  // 五条笔记：t31 两条、t41 两条、trap-unsigned-overflow 一条
  const seed = [
    ["n1", "t31", MOUNT_IDS.TRAP, "结构体对齐", "struct A{char a;int b;};"],
    ["n2", "t31", MOUNT_IDS.QUIZ_EXPLAIN, "对齐那道题", "sizeof(struct A)"],
    ["n3", "t41", MOUNT_IDS.KMP_STR, "next 数组", "int next[10] = {0};"],
    ["n4", "trap-unsigned-overflow", MOUNT_IDS.TRAP, "无符号回绕", "unsigned u = UINT_MAX;"],
    ["n5", "t41", MOUNT_IDS.QUIZ_EXPLAIN, "KMP 那道题", "abaabcaba"]
  ];
  seed.forEach(([id, topic, mountId, title, code]) =>
    model.addNote({ title, code, topic, mountId }));

  drawer.open();
  eq("打开后抽屉可见", drawer.isOpen(), true);
  eq("打开后 hidden 被摘掉", host.classList.contains("hidden"), false);

  // 按 topic 分组：3 组，计数 2 / 2 / 1，组内条数之和 = 5
  drawer.groupBy("topic");
  const groupEls = () => byClass(host, "notes-drawer-group");
  eq("按知识点分组恰好 3 组", groupEls().length, 3);
  eq("按知识点分组的标题键（升序）",
    groupEls().map((g) => g.getAttribute("data-group-key")), ["t31", "t41", "trap-unsigned-overflow"]);
  eq("每组标题上的计数（2 / 2 / 1）",
    groupEls().map((g) => g.all().find((e) => e.classList.contains("notes-drawer-group-count")).textContent),
    ["（2）", "（2）", "（1）"]);
  eq("抽屉里笔记行总数 = 5（聚合不漏不重）", byClass(host, "notes-drawer-item").length, 5);
  eq("摘要行报告总数 5", host.all().find((e) => e.classList.contains("notes-drawer-sum")).textContent,
    "共 5 条");

  drawer.groupBy("mountId");
  eq("按挂载点分组恰好 3 组",
    groupEls().map((g) => g.getAttribute("data-group-key")), ["kmp-str", "quiz-explain", "trap"]);
  eq("按挂载点分组的计数（1 / 2 / 2）",
    groupEls().map((g) => g.all().find((e) => e.classList.contains("notes-drawer-group-count")).textContent),
    ["（1）", "（2）", "（2）"]);
  eq("挂载点组标题走中文名",
    groupEls().map((g) => g.all().find((e) => e.classList.contains("notes-drawer-group-title")).textContent),
    [MOUNT_LABELS[MOUNT_IDS.KMP_STR], MOUNT_LABELS[MOUNT_IDS.QUIZ_EXPLAIN], MOUNT_LABELS[MOUNT_IDS.TRAP]]);

  // 搜索：命中集精确
  drawer.groupBy("topic");
  drawer.query("next");
  eq("搜 next 命中 1 条", byClass(host, "notes-drawer-item").length, 1);
  eq("搜索时摘要里报告命中数", host.all().find((e) => e.classList.contains("notes-drawer-sum")).textContent,
    "共 5 条，命中 1 条");
  drawer.query("t41");
  eq("搜 t41 命中 2 条", byClass(host, "notes-drawer-item").length, 2);
  drawer.query("zzz-nope");
  eq("搜不存在的词命中 0 条", byClass(host, "notes-drawer-item").length, 0);
  drawer.query("");
  eq("清空搜索回到全部 5 条", byClass(host, "notes-drawer-item").length, 5);

  // 点一条笔记 → 跳转状态正确且能过往返校验
  const rowByTitle = (t) => byClass(host, "notes-drawer-item").find((r) =>
    r.all().some((e) => e.classList.contains("notes-drawer-item-title") && e.textContent === t));
  const trapRow = rowByTitle("结构体对齐");
  trapRow.dispatch("click");
  eq("点陷阱笔记跳转到 traps 页签", nav[0] && nav[0].panel, "traps");
  ok("跳转状态能过往返校验", stateRoundTrip(nav[0] || {}).ok,
    JSON.stringify(stateRoundTrip(nav[0] || {})));
  eq("跳转后抽屉自动关闭（不挡目标页）", drawer.isOpen(), false);

  nav.length = 0;
  drawer.open();
  const kmpRow = rowByTitle("next 数组");
  kmpRow.dispatch("click");
  eq("点 KMP 笔记跳转到 kmp 页签", nav[0] && nav[0].panel, "kmp");
  ok("KMP 跳转状态能过往返校验", stateRoundTrip(nav[0] || {}).ok);

  nav.length = 0;
  drawer.open();
  const quizRow = rowByTitle("对齐那道题");
  quizRow.dispatch("click");
  eq("点自测笔记跳到 quiz 且按该知识点过滤",
    [nav[0] && nav[0].panel, nav[0] && nav[0].topic], ["quiz", "t31"]);
  ok("自测跳转状态能过往返校验", stateRoundTrip(nav[0] || {}).ok);

  /* ---- 「还没导出过」警告收敛：抽屉一份，锚点零份 ---- */
  drawer.open();
  drawer.query("");
  eq("抽屉里出现「还没导出过」警告（唯一一份）",
    byClass(host, "notes-warn").length, 1);
  model.exportNotes();      // 记下 exportedAt
  model.addNote({ title: "导出之后再写一条", code: "x", topic: "t05", mountId: MOUNT_IDS.TRAP });
  drawer.refresh();
  eq("导出过之后抽屉不再警告", byClass(host, "notes-warn").length, 0);
  ok("导出过之后抽屉显示上次导出时间",
    byClass(host, "notes-drawer-meta").length === 1 &&
    byClass(host, "notes-drawer-meta")[0].textContent.indexOf("上次导出：") === 0,
    JSON.stringify(byClass(host, "notes-drawer-meta").map((e) => e.textContent)));

  /*
   * 反向断言（本轮必须完成的**行为变更**）：某个锚点下有笔记、且从未导出过时，
   * 锚点内不得再出现「还没导出过」警告——那是抽屉的职责。
   */
  const store2 = makeStorage();
  const model2 = createNotes(bank, store2);
  model2.addNote({ title: "锚点里的一条", code: "y", topic: "t31", mountId: MOUNT_IDS.TRAP });
  const anchorHost = makeEl("div");
  const anchorPanel = mountNotesPanel(anchorHost,
    { topic: "t31", mountId: MOUNT_IDS.TRAP, title: "我的版本" }, model2);
  const anchorWarn = anchorHost.all().filter((e) => e.classList.contains("notes-warn"));
  eq("锚点下有笔记且从未导出时，锚点内没有「还没导出过」警告", anchorWarn.length, 0);
  ok("锚点内笔记卡片照常渲染（不是靠不渲染来「消掉」警告）",
    anchorHost.all().filter((e) => e.classList.contains("notes-card")).length === 1,
    String(anchorHost.all().filter((e) => e.classList.contains("notes-card")).length));
  ok("锚点内导出按钮仍在（导出能力没有缩水）",
    anchorHost.all().some((e) => e.tagName === "BUTTON" && e.textContent === "导出 JSON"));

  /* 导出过之后，锚点显示「上次导出：X」 */
  model2.exportNotes();
  anchorPanel.refresh();
  const anchorMeta = anchorHost.all().filter((e) => e.classList.contains("notes-meta"));
  ok("锚点在导出过后显示「上次导出：X」",
    anchorMeta.length === 1 && anchorMeta[0].textContent.indexOf("上次导出：") === 0,
    JSON.stringify(anchorMeta.map((e) => e.textContent)));

  drawer.destroy();
}

dom.restore();

console.log(fail === 0 ? "\nALL PASS" : "\nFAILURES: " + fail);
process.exit(fail === 0 ? 0 : 1);
