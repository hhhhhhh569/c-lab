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

/* ---------- 静态面板 ---------- */
const switchTab = initTabs();
initPitfalls();
initReference();
initListDemo();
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
  kmpLoad: (s) => { kmp.load(s); kmp.runCompare(); }
});
const dbg = initDebugPanel(bank);

quiz.fillChapters();
quiz.startQuiz();
kmp.load("abaabcaba");
kmp.runCompare();

/* 供 E2E 与调试用：把这些实例挂出去，测试可以直接驱动它们 */
window.__clab = { quiz, kmp, codePanel, traps, sortPanel, treePanel, dbg, search, progress };
