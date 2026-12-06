/*
 * 排序动画面板：把 core/sortalgo.js 的帧画成柱状图。
 *
 * 复用链表那套思路：core 把过程录成「帧」，UI 只负责按 index 画。
 * 这里额外加了「同一组数据六个算法比一比」的基准卡。
 */
import { $, el } from "./dom.js";
import { SORT_ALGOS, runSort, demoArray } from "../core/sortalgo.js";

const MIN_N = 8;
const MAX_N = 60;

export function initSortPanel() {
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

  SORT_ALGOS.forEach((a) => {
    const o = el("option", "", a.name);
    o.value = a.key;
    algoSel.appendChild(o);
  });

  const state = { values: [], n: 18, seed: 7, run: null, at: 0, timer: null };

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
    const a = SORT_ALGOS.find((x) => x.key === algoSel.value);
    algoMeta.textContent = "最好 " + a.best + " · 平均 " + a.avg + " · 最坏 " + a.worst +
      " · 空间 " + a.space + " · " + (a.stable ? "稳定" : "不稳定");
  }

  function next() {
    const r = state.run;
    if (!r) return;
    if (state.at >= r.frames.length - 1) { state.at = 0; paint(); }
    else { state.at += 1; paint(); }
  }

  function prev() {
    if (!state.run) return;
    state.at = Math.max(0, state.at - 1);
    paint();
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
  algoSel.addEventListener("change", run);
  $("sortNew").addEventListener("click", () => {
    state.seed = (state.seed * 7919 + 13) & 0x7fffffff;
    restart();
  });
  $("sortSize1").addEventListener("click", () => {
    state.n = Math.max(MIN_N, state.n - 4);
    restart();
  });
  $("sortSize2").addEventListener("click", () => {
    state.n = Math.min(MAX_N, state.n + 4);
    restart();
  });
  $("sStepPrev").addEventListener("click", prev);
  $("sStepNext").addEventListener("click", next);
  $("sStepAuto").addEventListener("click", auto);
  $("sStepReset").addEventListener("click", () => { stopTimer(); state.at = 0; paint(); });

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
    const rows = SORT_ALGOS.map((a) => {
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
      "稳定性那一列与教材对比表一致。"));
  });

  restart();
  return { run, restart, get state() { return state; } };
}
