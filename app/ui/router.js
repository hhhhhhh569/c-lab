/*
 * hash 路由：把 URL 里的状态应用到页面上；**全站唯一写 hash 的地方**。
 *
 * 分工与 ui/ 下其他模块一致——这里只做「读 hash → 调各面板的能力」，
 * 具体怎么跳由面板自己实现（都通过注入的 hooks）。
 *
 * 为什么要有这一层，而不是让每个按钮自己拼 hash 然后 location.hash = ...：
 *   1) 「进入某个状态」与「地址栏同步」要分开做。分享链接进来时要恢复状态，
 *      用户点按钮时也要恢复状态，两者走同一条 applyState，不会各写一份而行为不同。
 *   2) 互斥清理集中在 core/hash.js 的 mergeState 里，不用每个调用点各记一遍。
 *   3) 只有一条路径，「有没有同步地址栏」才是结构性保证的事实，而不是
 *      每个调用点自觉性的总和——后者迟早会漏一处。
 *
 * 所有跳转入口（页签点击、推荐卡、搜索结果、动画页的练习题按钮）都调 go()；
 * 页面自己已经改好 UI、只需要写地址栏的场合调 sync()。
 */
import { parseHash, buildHash, mergeState, sameState } from "../core/hash.js";

/**
 * @param {object} hooks 各面板的「进入某状态」能力
 *   tabs: { show(panel) }                —— 只显示页签（纯 UI，不碰 URL）
 *   quiz: { filterTopic(topic), startQuiz(), startDue(), startRetry(ids),
 *           setMode(mode), focusQuestion(qid) }
 *   list: { play(op, {mark, step}) }     —— 到链表演示页并预置操作与步骤
 *   kmp:  { load(seq) }                  —— 预置模式串
 *   code: { show(idx) }                  —— 选中某个代码段
 *   sort: { setAlgo(key, step) }         —— 排序页的算法与步骤号
 *   graph:{ applyState({start,algo,repr,step}) } —— 图页的起点/算法/表示法/步号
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

    // 先切页签：下面各面板的「进入状态」都要求自己已经可见，
    // 否则滚动定位、画布尺寸计算会拿到隐藏元素上的 0 值。
    if (s.panel && hk.tabs && hk.tabs.show) hk.tabs.show(s.panel);

    if (s.panel === "quiz" && hk.quiz) {
      /*
       * 顺序要紧：先把「这一组题是哪些」定下来（按知识点 / 重做 / 指定模式），
       * 再定位到具体某道题。反过来的话 focusQuestion 找的题还没进 quizSet，滚动会落空。
       *
       * 这几种形态互斥（mergeState 保证过），所以用一条优先链而不是并列 if。
       */
      if (s.retry && hk.quiz.startRetry) {
        hk.quiz.startRetry(s.retry.split(",").filter(Boolean));
      } else if (s.topic && hk.quiz.filterTopic) {
        hk.quiz.filterTopic(s.topic);
      } else if (s.mode && hk.quiz.setMode) {
        hk.quiz.setMode(s.mode);
      } else if (hk.quiz.startQuiz) {
        hk.quiz.startQuiz();
      }
      if (s.q && hk.quiz.focusQuestion) hk.quiz.focusQuestion(s.q);
    }

    if (s.panel === "list" && hk.list && s.op) {
      hk.list.play(s.op, { mark: s.mark, step: s.step });
    }

    /*
     * 排序页：算法与步骤号都能从 hash 复原。
     * 只给了算法（没给 sstep）时落到第 0 帧；sstep 越界由 setAlgo 夹住。
     */
    if (s.panel === "sort" && hk.sort && hk.sort.setAlgo) {
      hk.sort.setAlgo(s.sort || "bubble", typeof s.sstep === "number" ? s.sstep : 0);
    }

    /*
     * 图页：起点 / 算法 / 表示法 / 步骤号四个都能从 hash 复原。
     * 缺字段时各面板自己落默认值（起点 0、BFS、邻接矩阵、第 0 步），
     * router 不替它编默认——默认值属于页面知识，写两处就会漂移。
     */
    if (s.panel === "graph" && hk.graph && hk.graph.applyState) {
      hk.graph.applyState({
        start: typeof s.gstart === "number" ? s.gstart : null,
        algo: s.galgo || null,
        repr: s.grep || null,
        step: typeof s.gstep === "number" ? s.gstep : 0
      });
    }

    // kmp 与 codes 的形态都只有「一个值」，不必先清后设
    if (s.panel === "kmp" && s.kmp && hk.kmp && hk.kmp.load) hk.kmp.load(s.kmp);
    if (s.panel === "codes" && typeof s.code === "number" && hk.code && hk.code.show) {
      hk.code.show(s.code);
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
    if (s.panel || s.op || s.topic || s.q || s.retry || s.mode || s.kmp ||
        s.sort || typeof s.code === "number" || typeof s.sstep === "number" ||
        s.galgo || s.grep || typeof s.gstart === "number" || typeof s.gstep === "number") {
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
