/*
 * hash 路由：把 URL 里的状态应用到页面上。
 *
 * 分工与 ui/ 下其他模块一致——这里只做「读 hash → 调各面板的能力」，
 * 具体怎么跳由面板自己实现（都通过注入的 hooks）。
 *
 * 为什么要有这一层，而不是让每个按钮自己拼 hash 然后 location.hash = ...：
 *   1) 「进入某个状态」与「地址栏同步」要分开做。分享链接进来时要恢复状态，
 *      用户点按钮时也要恢复状态，两者走同一条 applyState，不会各写一份而行为不同。
 *   2) 互斥清理集中在 core/hash.js 的 mergeState 里，不用每个调用点各记一遍。
 */
import { parseHash, buildHash, mergeState, sameState } from "../core/hash.js";

/**
 * @param {object} hooks 各面板的「进入某状态」能力
 *   switchTab(panel)                —— 切页签
 *   quiz: { filterTopic(topic), startQuiz(), focusQuestion(qid) }
 *   list: { play(op, {mark, step}) } —— 到链表演示页并预置操作与步骤
 * @param {object} [win] 缺省用 window；测试可传桩
 *
 * @returns {{start:Function, listen:Function, go:Function, sync:Function,
 *            applied():string, syncCount():number, applyCount():number}}
 */
export function initRouter(hooks, win) {
  const w = win || (typeof window !== "undefined" ? window : null);
  const hk = hooks || {};

  /**
   * 最近一次**由本模块主动应用**的 hash 值。
   *
   * 为什么要记它：`location.hash = ...` 会异步派发 hashchange，而我们紧接着
   * 已经手工 applyState 过一次。用「值」而不是一个布尔/计数器来判断，是因为
   * 一次跳转可能引发两次赋值（先写 op/mark，play 之后 onStep 又按真实落点写一次），
   * 布尔标志只够挡一次，计数又会因为浏览器合并事件而错位。
   * 只要 hashchange 收到的值等于我们已经应用过的，就跳过——重复应用不仅白干，
   * 对「重跑链表操作」还会造成可见闪动与重复日志。
   */
  let appliedHash = null;
  let syncCount = 0;
  let applyCount = 0;

  /** 当前地址栏里的状态。 */
  function current() {
    return w ? parseHash(w.location.hash) : parseHash("");
  }

  /**
   * 应用一个状态。**不写回地址栏**——写回只由 go/sync 负责。
   */
  function applyState(state) {
    const s = state || {};
    applyCount += 1;
    if (s.panel && hk.switchTab) hk.switchTab(s.panel);

    if (s.panel === "quiz" && hk.quiz) {
      /*
       * 顺序要紧：先按知识点组好题，再定位到具体某道题。
       * 反过来的话 focusQuestion 找的题还没进 quizSet，滚动会落空。
       */
      if (s.topic && hk.quiz.filterTopic) hk.quiz.filterTopic(s.topic);
      else if (hk.quiz.startQuiz) hk.quiz.startQuiz();
      if (s.q && hk.quiz.focusQuestion) hk.quiz.focusQuestion(s.q);
    }

    if (s.panel === "list" && hk.list && s.op) {
      hk.list.play(s.op, { mark: s.mark, step: s.step });
    }
    return s;
  }

  /** 写地址栏（不触发再次应用）。 */
  function writeHash(hash, replace) {
    if (!w) return;
    const url = w.location.pathname + w.location.search + (hash ? "#" + hash : "");
    if (replace && w.history && w.history.replaceState) {
      // replaceState 不派发 hashchange，所以连 recorded 都不用更新
      w.history.replaceState(null, "", url);
      return;
    }
    if (!sameState(w.location.hash, hash)) w.location.hash = hash;
  }

  /**
   * 跳到某个状态并同步地址栏。
   * @param {object} next 目标状态（与当前状态合并，互斥字段自动清理）
   * @param {{replace?:boolean, replay?:boolean}} [opt]
   *   replace=true 用 replaceState，不往历史里塞记录——用于「看动画时每走一步
   *     都更新地址栏」这类用户没主动跳转的场景；否则返回键会被卡在页面里出不去。
   *   replay=false 只写地址栏、不重放状态。**页面自己已经改好 UI 时必须传它**，
   *     否则 applyState 会再调一次 play → 又 sync → 无限递归。
   */
  function go(next, opt) {
    const o = opt || {};
    const merged = mergeState(w ? w.location.hash : "", next);
    const hash = buildHash(merged);
    /*
     * 先记 appliedHash 再写地址栏。
     * 顺序反了就会漏挡：给 location.hash 赋值可能在**同步**路径上派发 hashchange
     * （测试桩、以及部分内嵌浏览器的实现就是同步的），那时 appliedHash 还是旧值，
     * 于是刚应用过的状态被再应用一遍——页面上表现为切两次页签、动画重跑两遍。
     * 不能指望「浏览器总是异步派发」来保证正确性。
     */
    appliedHash = hash;
    writeHash(hash, !!o.replace);
    if (o.replay !== false) applyState(parseHash(hash));
    return merged;
  }

  /** 只同步地址栏、不重放状态（页面自己已经改好了 UI）。 */
  function sync(next) {
    syncCount += 1;
    return go(next, { replace: true, replay: false });
  }

  /**
   * 处理初始 hash（分享链接进来）。
   * 没有任何 hash 时什么都不做，让页面保持自己的默认初始状态。
   */
  function start() {
    const s = current();
    if (s.panel || s.op || s.topic || s.q) {
      appliedHash = buildHash(s);
      applyState(s);
    }
    return s;
  }

  /** 监听浏览器前进/后退。 */
  function listen() {
    if (!w || !w.addEventListener) return;
    w.addEventListener("hashchange", () => {
      const raw = w.location.hash;
      // 自己刚写过的那个值：已经手工应用过，跳过
      if (appliedHash !== null && sameState(raw, appliedHash)) return;
      const s = parseHash(raw);
      appliedHash = buildHash(s);
      applyState(s);
    });
  }

  return {
    start: start,
    listen: listen,
    go: go,
    sync: sync,
    applyState: applyState,
    current: current,
    /** 诊断/断言用：本模块记录的状态与计数。 */
    applied: () => appliedHash,
    syncCount: () => syncCount,
    applyCount: () => applyCount
  };
}
