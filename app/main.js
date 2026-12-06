/*
 * 入口：把数据、纯函数与面板装配起来。
 *
 * 数据流向很单一——所有算法逻辑在 core/ 下（纯函数，可单测），
 * 所有 DOM 操作在 ui/ 下，这个文件只负责接线。
 */
import bank from "./data/bank.js";
import { createProgress } from "./core/progress.js";
import { PITFALLS } from "./data/pitfalls.js";
import { BOOK, DS_CHAPTERS } from "./data/reference.js";
import { CODE_FILES } from "./data/code.js";
import { TRAPS } from "./data/traps.js";
import { animStateForTopic, quizStateForTopic } from "./core/link.js";

import { initTabs, initPitfalls, initReference } from "./ui/panels.js";
import { initQuiz } from "./ui/quiz.js";
import { initListDemo } from "./ui/list-demo.js";
import { initCodePanel } from "./ui/code-panel.js";
import { initKmp } from "./ui/kmp.js";
import { initSearch } from "./ui/search.js";
import { initTraps } from "./ui/traps.js";
import { initSortPanel } from "./ui/sort-panel.js";
import { initTreePanel } from "./ui/tree-panel.js";
import { initDebugPanel } from "./ui/debug-panel.js";
import { initRouter } from "./ui/router.js";

/* ---------- 静态面板 ---------- */
const switchTab = initTabs();

/*
 * 联动要双向，但两个面板的实例不能互相 import（会成环）。
 * 做法：先声明「转发函数」，实例建好后再把真实实现填进去。
 * 这样 quiz 可以调用 gotoAnim、list-demo 可以调用 gotoQuizTopic，
 * 而两侧都只依赖自己那份 hooks。
 */
let router = null;

function gotoAnim(topic) {
  const a = animStateForTopic(topic);
  if (!a || !router) return null;
  // 走 router 而不是直接 switchTab + list.play：
  // 这样地址栏会同步，用户能把「删除头结点那一步」的链接分享出去
  return router.go(a.state);
}

function gotoQuizTopic(topic) {
  const s = quizStateForTopic(topic);
  if (!s || !router) return null;
  return router.go(s);
}

/*
 * 链表演示每走一步都要把「当前在第几步」写回地址栏。
 * router 还没建（下面才创建），所以这里同样先用转发函数——
 * 直接传 router.sync 会拿到 undefined，表现为「按下一步地址栏不动」，
 * 页面上完全看不出错，只有把 URL 复制出去才发现链接没带上步骤。
 */
function syncHash(state) {
  if (!router) return null;
  return router.sync(state);
}

initPitfalls();
initReference();
const listDemo = initListDemo({ gotoQuizTopic, sync: syncHash });
const kmp = initKmp();
const codePanel = initCodePanel(CODE_FILES);
const traps = initTraps();
const sortPanel = initSortPanel();
const treePanel = initTreePanel();

/* ---------- 进度 + 自测 ---------- */
const progress = createProgress(bank, window.localStorage);

const search = initSearch(
  () => ({ bank, pitfalls: PITFALLS, codeFiles: CODE_FILES, book: BOOK, dsChapters: DS_CHAPTERS, traps: TRAPS }),
  switchTab,
  (i) => codePanel.showCode(i)
);

const quiz = initQuiz(bank, progress, () => search.invalidate(), {
  switchTab,
  // 推荐卡片点「手算这组模式串」时，把 KMP 页签的输入框也一并换掉
  kmpLoad: (s) => { kmp.load(s); kmp.runCompare(); },
  // 答错后点「看这一步的动画」→ 链表演示页的对应步骤
  gotoAnim
});
const dbg = initDebugPanel(bank);

/*
 * 路由：先建实例，再把各面板的「进入某状态」能力接上，最后处理初始 hash。
 * 顺序很重要——start() 会立刻应用 hash 里的状态（分享链接进来时要跳到那一步），
 * 所以必须等 quiz / listDemo 都已初始化完才能调用。
 */
router = initRouter({
  switchTab,
  quiz: {
    filterTopic: (t) => quiz.filterTopic(t),
    startQuiz: () => quiz.startQuiz(),
    focusQuestion: (qid) => quiz.focusQuestion(qid)
  },
  list: {
    // 路由要求「进入某状态」时，把 op/mark/step 交给播放器
    play: (op, target) => listDemo.play(op, target)
  }
});

quiz.fillChapters();
quiz.startQuiz();
kmp.load("abaabcaba");
kmp.runCompare();

/* 处理初始 hash（分享链接）并接管前进/后退 */
router.listen();
router.start();

/* 供 E2E 与调试用：把这些实例挂出去，测试可以直接驱动它们 */
window.__clab = { quiz, kmp, codePanel, traps, sortPanel, treePanel, dbg, search, progress, listDemo, router };
