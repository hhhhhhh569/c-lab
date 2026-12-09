/*
 * 入口：把数据、纯函数与面板装配起来。
 *
 * 数据流向很单一——所有算法逻辑在 core/ 下（纯函数，可单测），
 * 所有 DOM 操作在 ui/ 下，这个文件只负责接线。
 *
 * **跳转只有一条路径**：任何「去某个状态」都调 router.go(state)，
 * 状态由 core/link.js 的工厂函数产出（字段名对着 core/hash.js 的 schema）。
 * 页签栏、推荐卡、搜索结果、动画页的练习题按钮全部走它，谁都不许自己
 * hide/show 面板或直接改 location.hash——那会立刻出现第二条路径，
 * 于是「地址栏有没有跟上」就取决于你走的是哪条路。
 */
import bank from "./data/bank.js";
import { createProgress } from "./core/progress.js";
import { createNotes } from "./core/notes.js";
import { PITFALLS } from "./data/pitfalls.js";
import { BOOK, DS_CHAPTERS } from "./data/reference.js";
import { CODE_FILES } from "./data/code.js";
import { TRAPS } from "./data/traps.js";

import { initTabs, initPitfalls, initReference } from "./ui/panels.js";
import { initQuiz } from "./ui/quiz.js";
import { initListDemo } from "./ui/list-demo.js";
import { initCodePanel } from "./ui/code-panel.js";
import { initKmp } from "./ui/kmp.js";
import { initSearch } from "./ui/search.js";
import { initTraps } from "./ui/traps.js";
import { initSortPanel } from "./ui/sort-panel.js";
import { initTreePanel } from "./ui/tree-panel.js";
import { initGraphPanel } from "./ui/graph-panel.js";
import { initDebugPanel } from "./ui/debug-panel.js";
import { initRouter } from "./ui/router.js";
import { mountNotesPanel } from "./ui/notes-panel.js";

/*
 * router 要等所有面板建好才能 start()（它会立刻应用 hash 里的状态），
 * 但面板构造时又需要「跳转能力」。用一个转发函数打破这个先有鸡还是先有蛋：
 * 声明时 router 还是 null，实际调用发生在用户点击时，那时它已经建好了。
 */
let router = null;
function navigate(state) {
  if (!router) return null;
  return router.go(state);
}

function syncHash(state) {
  if (!router) return null;
  return router.sync(state);
}

/* ---------- 静态面板 ---------- */
/*
 * 页签栏的点击接到 navigate：点页签 = 跳到那个面板状态 = 写 hash。
 * 于是「点页签」与「点推荐卡的去看看」走的是同一条路，刷新结果一致。
 */
const tabs = initTabs((panel) => navigate({ panel: panel }));

/*
 * 代码笔记：全站共用一个模型实例。
 * 两个 createNotes 实例各有自己的内存副本，跨挂载点会互相覆盖——所以这里只建一次。
 * 位置要早于任何挂载点（陷阱 / 自测 / KMP 都要用它），但晚于 bank 装载。
 */
const notesModel = createNotes(bank, window.localStorage);
const notesHooks = { api: notesModel, mount: mountNotesPanel };

initPitfalls();
initReference();
const listDemo = initListDemo({ navigate, sync: syncHash });
const kmp = initKmp();
const codePanel = initCodePanel(CODE_FILES);
const traps = initTraps({ notes: notesHooks });
const sortPanel = initSortPanel({ sync: syncHash });
const treePanel = initTreePanel();
const graphPanel = initGraphPanel({ sync: syncHash });

/* ---------- 进度 + 自测 ---------- */
const progress = createProgress(bank, window.localStorage);

/*
 * 搜索结果点开也走 navigate（第二个参数）：目标面板与代码段序号
 * 一起进 state，由 router 统一落地。早先这里传的是 switchTab + showCode
 * 两个回调，那条路径不写 hash，刷新就丢——这正是要消灭的第二条路径。
 *
 * 索引失效由 quiz 的 onAnswered 负责调 search.invalidate()，不需要第三个参数。
 */
const search = initSearch(
  () => ({ bank, pitfalls: PITFALLS, codeFiles: CODE_FILES, book: BOOK, dsChapters: DS_CHAPTERS, traps: TRAPS }),
  navigate
);

/*
 * 代码笔记的模型实例已在上面（静态面板之前）建好，这里只做自测的挂载接线。
 */

const quiz = initQuiz(bank, progress, () => search.invalidate(), {
  navigate,
  syncHash,
  /* 代码笔记：公共模型 + 公共折叠组件；挂载点只调一行。 */
  notes: notesHooks
});
const dbg = initDebugPanel(bank);

/* KMP 挂载点：笔记挂在串格/手算表下方，不进单步执行器内部。 */
const kmpNotes = document.getElementById("kmpNotes");
if (kmpNotes) {
  mountNotesPanel(kmpNotes, { topic: "t41", mountId: "kmp-str", title: "我的 KMP 版本" },
    notesModel);
}

/*
 * 路由：先建实例，再把各面板的「进入某状态」能力接上，最后处理初始 hash。
 * 顺序很重要——start() 会立刻应用 hash 里的状态（分享链接进来时要跳到那一步），
 * 所以必须等 quiz / listDemo 都已初始化完才能调用。
 */
router = initRouter({
  tabs: { show: tabs.show },
  quiz: {
    filterTopic: (t) => quiz.filterTopic(t),
    startQuiz: () => quiz.startQuiz(),
    startDue: () => quiz.startDue(),
    startRetry: (ids) => quiz.startRetry(ids),
    setMode: (m) => quiz.setMode(m),
    focusQuestion: (qid) => quiz.focusQuestion(qid)
  },
  list: {
    // 路由要求「进入某状态」时，把 op/mark/step 交给播放器
    play: (op, target) => listDemo.play(op, target)
  },
  kmp: { load: (s) => { kmp.load(s); kmp.runCompare(); } },
  sort: { setAlgo: (k, st) => sortPanel.setAlgo(k, st) },
  graph: { applyState: (s) => graphPanel.applyState(s) },
  code: { show: (i) => codePanel.showCode(i) }
});

quiz.fillChapters();
quiz.startQuiz();
kmp.load("abaabcaba");
kmp.runCompare();

/* 处理初始 hash（分享链接）并接管前进/后退 */
router.listen();
router.start();

/* 供 E2E 与调试用：把这些实例挂出去，测试可以直接驱动它们 */
window.__clab = {
  quiz, kmp, codePanel, traps, sortPanel, treePanel, graphPanel, dbg, search, progress,
  listDemo, router, tabs, notes: notesModel
};
