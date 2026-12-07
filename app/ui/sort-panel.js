/*
 * 排序动画面板：把 core/sortalgo.js 的帧画成柱状图。
 *
 * 复用链表那套思路：core 把过程录成「帧」，UI 只负责按 index 画。
 * 六种算法共用同一个单步执行器——没有「只在对比表里出现、点了却没有动画」
 * 的第二种形态，所以本页不需要额外的「仅对比表」标注。
 *
 * 写 hash 不在这里做：面板通过注入的 sync(state) 走 router.sync，
 * 全站仍然只有 router 一条写路径。
 */
import { $, el } from "./dom.js";
import { SORT_ALGOS, PSEUDO_CODE, runSort, demoArray } from "../core/sortalgo.js";
import { SORT_KEYS } from "../core/hash.js";

const MIN_N = 8;
const MAX_N = 60;

/**
 * 下拉与对比表都从 SORT_KEYS 推导，而不是各写一份清单。
 * 一份数据源 = 不会出现「下拉有六项、对比表只有三行」这种半一致。
 */
const PAGE_ALGOS = SORT_KEYS
  .map((k) => SORT_ALGOS.find((a) => a.key === k))
  .filter(Boolean);

export function initSortPanel(hooks) {
  const hk = hooks || {};
  const algoSel = $("sortAlgo");
  const bars = $("sortBars");
  const note = $("sortNote");
  const stepInfo = $("sortStepInfo");
  const cmpN = $("sortCmpN");
  const swapN = $("sortSwapN");
  const frameN = $("sortFrameN");
  const algoMeta = $("sortAlgoMeta");
  const sizeLabel = $("sortSizeLabel");
  const benchOut = $("sortBench");
  const benchN = $("sortBenchN");
  const pseudoBox = $("sortPseudo");

  PAGE_ALGOS.forEach((a) => {
    const o = el("option", "", a.name);
    o.value = a.key;
    algoSel.appendChild(o);
  });

  const state = { values: [], n: 18, seed: 7, run: null, at: 0, timer: null };

  /** 把当前「算法 + 步骤」写回地址栏。router 不在（单测）时静默跳过。 */
  function syncHash(at) {
    if (!hk.sync) return;
    hk.sync({ panel: "sort", sort: algoSel.value, sstep: at });
  }

  function stopTimer() {
    if (state.timer !== null) { clearTimeout(state.timer); state.timer = null; }
    /*
     * 停表就顺手刷按钮。所有暂停路径（重跑、换算法、点重置）都汇到这里，
     * 少写一处就会出现「已经停了但按钮还写着暂停」的假状态。
     */
    paintAutoBtn();
  }

  function makeValues() {
    state.values = demoArray(state.n, state.seed);
  }

  function run() {
    stopTimer();
    state.run = runSort(algoSel.value, state.values);
    state.at = 0;
    paint();
  }

  /** 伪代码高亮：只按帧里带的 line 上色，不在 UI 里重写一套行号映射。 */
  function paintPseudo(line) {
    if (!pseudoBox) return;
    const lines = PSEUDO_CODE[algoSel.value] || [];
    pseudoBox.innerHTML = "";
    lines.forEach((text, i) => {
      // 伪代码行号从 1 开始，数组下标从 0 开始
      const row = el("div", "pseudo-line" + (line === i + 1 ? " cur" : ""), text);
      row.setAttribute("data-line", String(i + 1));
      if (line === i + 1) row.setAttribute("aria-current", "step");
      pseudoBox.appendChild(row);
    });
  }

  function paint() {
    const r = state.run;
    if (!r || r.frames.length === 0) return;
    const f = r.frames[state.at];
    const maxV = Math.max.apply(null, state.values.concat([1]));

    bars.innerHTML = "";
    f.arr.forEach((v, i) => {
      const bar = el("div", "bar");
      bar.style.height = (Math.round((v / maxV) * 100)) + "%";
      bar.title = "a[" + i + "] = " + v;
      if (f.sorted.includes(i)) bar.classList.add("done");
      if (f.kind === "compare" && f.compare && f.compare.includes(i)) bar.classList.add("cmp");
      if ((f.kind === "swap" && f.swap && f.swap.includes(i)) ||
          (f.kind === "write" && f.write === i)) bar.classList.add("sw");
      if (f.kind === "pivot" && f.pivot === i) bar.classList.add("pivot");
      bars.appendChild(bar);
    });

    note.innerHTML = "<b>第 " + (state.at + 1) + " / " + r.frames.length + " 帧</b>：" + (f.note || "");
    cmpN.textContent = f.compares;
    swapN.textContent = f.swaps + f.writes;
    frameN.textContent = r.frames.length;
    stepInfo.textContent = "第 " + (state.at + 1) + " / " + r.frames.length + " 帧";
    paintPseudo(f.line);
    const a = SORT_ALGOS.find((x) => x.key === algoSel.value);
    algoMeta.textContent = "最好 " + a.best + " · 平均 " + a.avg + " · 最坏 " + a.worst +
      " · 空间 " + a.space + " · " + (a.stable ? "稳定" : "不稳定");
  }

  function next() {
    const r = state.run;
    if (!r) return;
    if (state.at >= r.frames.length - 1) { state.at = 0; paint(); }
    else { state.at += 1; paint(); }
    syncHash(state.at);
  }

  function prev() {
    if (!state.run) return;
    state.at = Math.max(0, state.at - 1);
    paint();
    syncHash(state.at);
  }

  function auto() {
    const r = state.run;
    if (!r) return;
    /*
     * 正在播时再点一次 = 暂停。
     * 这个面板的帧间隔最小（60ms），没有暂停键时用户只能刷新页面才能让它停下来。
     */
    if (state.timer !== null) { stopTimer(); paintAutoBtn(); return; }
    if (state.at >= r.frames.length - 1) state.at = 0;
    paint();
    const tick = () => {
      if (state.at >= r.frames.length - 1) { state.timer = null; paintAutoBtn(); paint(); return; }
      state.at += 1;
      paint();
      syncHash(state.at);
      state.timer = setTimeout(tick, 60);
    };
    state.timer = setTimeout(tick, 60);
    paintAutoBtn();
  }

  /** 播放键的两种状态：播到末尾自己停了，按钮也必须跟着回到「自动播放」。 */
  function paintAutoBtn() {
    const b = $("sStepAuto");
    if (!b) return;
    const playing = state.timer !== null;
    b.textContent = playing ? "暂停" : "自动播放";
    if (playing) b.setAttribute("aria-pressed", "true");
    else b.removeAttribute("aria-pressed");
  }

  function updateSizeLabel() {
    sizeLabel.textContent = "数据量 " + state.n + "（" + MIN_N + "–" + MAX_N + "）";
  }

  function restart() {
    makeValues();
    updateSizeLabel();
    run();
  }

  /* ---------- 挂钩 ---------- */
  /*
   * 用户自己换算法 = 明确的新意图，从第 0 帧重新看。
   * 同时 sync 一次步号，否则地址栏还留着上一个算法的旧步号。
   */
  algoSel.addEventListener("change", () => {
    run();
    syncHash(0);
  });
  $("sortNew").addEventListener("click", () => {
    state.seed = (state.seed * 7919 + 13) & 0x7fffffff;
    restart();
    syncHash(0);
  });
  $("sortSize1").addEventListener("click", () => {
    state.n = Math.max(MIN_N, state.n - 4);
    restart();
    syncHash(0);
  });
  $("sortSize2").addEventListener("click", () => {
    state.n = Math.min(MAX_N, state.n + 4);
    restart();
    syncHash(0);
  });
  $("sStepPrev").addEventListener("click", prev);
  $("sStepNext").addEventListener("click", next);
  $("sStepAuto").addEventListener("click", auto);
  $("sStepReset").addEventListener("click", () => {
    stopTimer();
    state.at = 0;
    paint();
    syncHash(0);
  });

  $("sortBenchRun").addEventListener("click", () => {
    const n = Math.max(4, Math.min(200, parseInt(benchN.value, 10) || 30));
    benchN.value = String(n);
    const data = demoArray(n, 20261206);
    benchOut.innerHTML = "";
    const table = el("table", "cmp-table");
    const thead = el("thead");
    const hr = el("tr");
    ["算法", "比较次数", "交换/写入", "帧数", "稳定性"].forEach((t) => hr.appendChild(el("th", "", t)));
    thead.appendChild(hr);
    table.appendChild(thead);
    const tbody = el("tbody");
    const rows = PAGE_ALGOS.map((a) => {
      const r = runSort(a.key, data);
      return { a, r };
    });
    const maxCmp = Math.max.apply(null, rows.map((x) => x.r.compares));
    rows.forEach(({ a, r }) => {
      const tr = el("tr");
      tr.appendChild(el("td", "", a.name));
      const tdCmp = el("td", "hi", String(r.compares));
      // 用格内条形直观表示比较次数的相对大小
      tdCmp.style.background =
        "linear-gradient(90deg, rgba(94,160,255,.35) " + Math.round((r.compares / maxCmp) * 100) + "%, transparent 0)";
      tr.appendChild(tdCmp);
      tr.appendChild(el("td", "", String(r.swaps + r.writes)));
      tr.appendChild(el("td", "", String(r.frames.length)));
      tr.appendChild(el("td", a.stable ? "stable" : "unstable", a.stable ? "稳定" : "不稳定"));
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    benchOut.appendChild(table);
    const best = rows.slice().sort((x, y) => x.r.compares - y.r.compares)[0];
    const worst = rows.slice().sort((x, y) => y.r.compares - x.r.compares)[0];
    benchOut.appendChild(el("p", "hint",
      "同一组 " + n + " 个随机数：比较最少的是 " + best.a.name + "（" + best.r.compares +
      " 次），最多的是 " + worst.a.name + "（" + worst.r.compares + " 次）。" +
      "选择的比较次数恒为 n(n-1)/2，与数据无关；那正是它「最好=最坏」的原因。"));
  });

  restart();

  /**
   * router 专用：按 hash 复原算法与步骤。
   *
   * 只允许这三个算法（另一侧 core/hash.js 的 SORT_KEYS 也做了白名单，
   * 两处都有才不会被手改的 hash 带进未知状态）。步骤号会被夹到当前帧数内——
   * 换过数据量后帧数会变，旧链接的步号可能越界。
   */
  function setAlgo(key, step) {
    if (SORT_KEYS.indexOf(key) === -1) return false;
    const changed = algoSel.value !== key;
    algoSel.value = key;
    if (changed) {
      stopTimer();
      state.run = runSort(key, state.values);
      state.at = 0;
    }
    const last = state.run ? state.run.frames.length - 1 : 0;
    const at = typeof step === "number" && step >= 0 ? Math.min(step, last) : 0;
    state.at = at;
    paint();
    return true;
  }

  return {
    run,
    restart,
    setAlgo,
    /** 当前步骤号，供 E2E 与断言读。 */
    get step() { return state.at; },
    get frames() { return state.run ? state.run.frames.length : 0; },
    get algo() { return algoSel.value; },
    get state() { return state; }
  };
}
