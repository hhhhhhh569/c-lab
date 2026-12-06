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

import { initTabs, initPitfalls, initReference } from "./ui/panels.js";
import { initQuiz } from "./ui/quiz.js";
import { initListDemo } from "./ui/list-demo.js";
import { initCodePanel } from "./ui/code-panel.js";
import { initKmp } from "./ui/kmp.js";
import { initSearch } from "./ui/search.js";

/* ---------- 静态面板 ---------- */
const switchTab = initTabs();
initPitfalls();
initReference();
initListDemo();
const kmp = initKmp();
const codePanel = initCodePanel(CODE_FILES);

/* ---------- 进度 + 自测 ---------- */
const progress = createProgress(bank, window.localStorage);

const search = initSearch(
  () => ({ bank, pitfalls: PITFALLS, codeFiles: CODE_FILES, book: BOOK, dsChapters: DS_CHAPTERS }),
  switchTab,
  (i) => codePanel.showCode(i)
);

const quiz = initQuiz(bank, progress, () => search.invalidate());

quiz.fillChapters();
quiz.startQuiz();
kmp.load("abaabcaba");
kmp.runCompare();
