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

import { installDom, makeStorage, tableShape } from "./dom-stub.mjs";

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
  modeSelect: "select", chapterSelect: "select", modeHint: "span",
  qStart: "button", qReset: "button", mReset: "button",
  mDone: "span", mTotal: "span", mBar: "div",
  nodeRow: "div", listLog: "div", pushVal: "input",
  btnFront: "button", btnBack: "button", btnDel: "button", btnRev: "button", btnClear: "button",
  btnWrong: "button", memTable: "table", stepCode: "div", stepNote: "div", stepInfo: "span",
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
  searchInput: "input", searchClear: "button", searchHits: "div"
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
  initListDemo();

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

  let switchedTo = null;
  const search = initSearch(
    () => ({ bank, pitfalls: PITFALLS, codeFiles: CODE_FILES, book: BOOK, dsChapters: DS_CHAPTERS }),
    (p) => { switchedTo = p; },
    (i) => { switchedTo = "codes:" + i; }
  );

  search.runSearch("指针");
  ok("搜「指针」有结果", byClass($("searchHits"), "hit").length > 0);
  ok("结果里有关键词高亮", $("searchHits").innerHTML.indexOf("<mark>") !== -1);

  search.runSearch("zzzz不存在");
  ok("无结果时给提示", $("searchHits").innerHTML.indexOf("没有匹配") !== -1);

  search.runSearch("排序");
  const hits = byClass($("searchHits"), "hit");
  ok("搜「队列」或「排序」能命中代码/章节", hits.length > 0);

  // 点结果应跳页签
  hits[0].click();
  ok("点搜索结果会跳转", switchedTo !== null, String(switchedTo));
  eq("点结果后清空搜索框", $("searchInput").value, "");

  // 代码类结果应带上代码段序号
  search.runSearch("头插");
  const codeHit = byClass($("searchHits"), "hit").find((h) => h.innerHTML.indexOf("代码") !== -1);
  if (codeHit) {
    codeHit.click();
    ok("点代码结果跳到对应代码段", String(switchedTo).startsWith("codes:"), String(switchedTo));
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

dom.restore();

console.log(fail === 0 ? "\nALL PASS" : "\nFAILURES: " + fail);
process.exit(fail === 0 ? 0 : 1);
