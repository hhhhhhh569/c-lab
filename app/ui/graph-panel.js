/*
 * 「图」页签：BFS / DFS 遍历动画 + 邻接矩阵 / 邻接表切换。
 *
 * 分工和排序页、树页一致：
 *   core/graph.js 产出步骤数组（纯函数，可断言），本文件只按 index 画。
 *   UI 不做任何遍历推演——包括「下一步访问谁」「队列里现在有谁」
 *   这些全部来自步骤记录，避免 UI 与 core 各算一套然后悄悄分叉。
 *
 * 写 hash 只有 router 一条路径：本面板通过注入的 sync(state) 调 router.sync，
 * 自己绝不碰 location.hash。
 */
import { $, el } from "./dom.js";
import {
  GRAPH_ALGOS, GRAPH_REPRS, PSEUDO_CODE, adjacency, adjacencyMatrix, adjacencyList,
  runTraversal, visitOrder
} from "../core/graph.js";
import { GRAPH_REPRS as REPR_KEYS, GRAPH_ALGOS as ALGO_KEYS } from "../core/hash.js";
import { GRAPH_SETS, GRAPH_CANVAS, GRAPH_NOTES } from "../data/graph.js";

export function initGraphPanel(hooks) {
  const hk = hooks || {};
  const algoSel = $("graphAlgo");
  const reprSel = $("graphRepr");
  const startSel = $("graphStart");
  const canvas = $("graphCanvas");
  const pseudoBox = $("graphPseudo");
  const seqEl = $("graphSeq");
  const frontierEl = $("graphFrontier");
  const visitedEl = $("graphVisited");
  const noteEl = $("graphNote");
  const stepInfo = $("graphStepInfo");
  const matrixBox = $("graphMatrix");
  const listBox = $("graphList");
  const reprHint = $("graphReprHint");
  const autoBtn = $("gStepAuto");

  /* 下拉项与白名单同源（GRPH_KEYS 是唯一真源，这里不另抄一份清单） */
  ALGO_KEYS.forEach((k) => {
    const meta = GRAPH_ALGOS.find((a) => a.key === k);
    if (!meta) return;
    const o = el("option", "", meta.name);
    o.value = k;
    algoSel.appendChild(o);
  });
  REPR_KEYS.forEach((k) => {
    const meta = GRAPH_REPRS.find((r) => r.key === k);
    if (!meta) return;
    const o = el("option", "", meta.name);
    o.value = k;
    reprSel.appendChild(o);
  });
  GRAPH_SETS[0].nodes.forEach((n) => {
    const o = el("option", "", "从 " + n + " 出发");
    o.value = String(n);
    startSel.appendChild(o);
  });

  const state = {
    graph: GRAPH_SETS[0],
    algo: "bfs",
    repr: "matrix",
    start: 0,
    steps: [],
    at: 0,
    timer: null
  };

  /* ---------- hash 同步（唯一写路径：router.sync） ---------- */
  function syncHash(at) {
    if (!hk.sync) return;
    hk.sync({
      panel: "graph",
      gstart: state.start,
      galgo: state.algo,
      grep: state.repr,
      gstep: at
    });
  }

  function stopTimer() {
    if (state.timer !== null) { clearTimeout(state.timer); state.timer = null; }
    paintAutoBtn();
  }

  function clampStep(at) {
    const last = Math.max(0, state.steps.length - 1);
    const n = typeof at === "number" && at >= 0 ? at : 0;
    return Math.min(n, last);
  }

  /** 重算步骤（换算法 / 换起点 / 换图都会走这里）。 */
  function rebuild(keepStep) {
    state.steps = runTraversal(state.graph, state.start, state.algo);
    state.at = keepStep === true ? clampStep(state.at) : 0;
  }

  /* ---------- 伪代码 ---------- */
  function paintPseudo(line) {
    if (!pseudoBox) return;
    const lines = PSEUDO_CODE[state.algo] || [];
    pseudoBox.innerHTML = "";
    lines.forEach((text, i) => {
      const row = el("div", "pseudo-line" + (line === i + 1 ? " cur" : ""), text);
      row.setAttribute("data-line", String(i + 1));
      if (line === i + 1) row.setAttribute("aria-current", "step");
      pseudoBox.appendChild(row);
    });
  }

  /* ---------- 画布：结点 + 连线 ---------- */
  function paintGraph(step) {
    const g = state.graph;
    const { r } = GRAPH_CANVAS;
    /* 邻接表只算一次：每个结点都重算一遍会让「孤立点」判断变成 n 次建表 */
    const adj = adjacency(g);
    canvas.innerHTML = "";
    canvas.style.width = GRAPH_CANVAS.w + "px";
    canvas.style.height = GRAPH_CANVAS.h + "px";
    canvas.style.position = "relative";

    const visitedSet = new Set(step ? step.visited : []);
    const cur = step ? step.node : null;
    const hiEdge = step && step.edge ? step.edge.slice().sort((a, b) => a - b).join("-") : null;

    /* 连线画在底下（先 append），结点后 append 就能盖住线头 */
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", String(GRAPH_CANVAS.w));
    svg.setAttribute("height", String(GRAPH_CANVAS.h));
    svg.setAttribute("class", "graph-edges");
    g.edges.forEach((e) => {
      const a = g.pos[e[0]];
      const b = g.pos[e[1]];
      if (!a || !b) return;
      const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
      line.setAttribute("x1", String(a.x));
      line.setAttribute("y1", String(a.y));
      line.setAttribute("x2", String(b.x));
      line.setAttribute("y2", String(b.y));
      const key = e.slice().sort((x, y) => x - y).join("-");
      const on = key === hiEdge;
      line.setAttribute("stroke", on ? "#e0af68" : "#39435a");
      line.setAttribute("stroke-width", on ? "3.5" : "2");
      line.setAttribute("data-edge", key);
      svg.appendChild(line);
    });
    canvas.appendChild(svg);

    g.nodes.forEach((n) => {
      const p = g.pos[n];
      if (!p) return;
      const box = el("div", "gnode");
      box.style.left = (p.x - r) + "px";
      box.style.top = (p.y - r) + "px";
      box.style.width = (r * 2) + "px";
      box.style.height = (r * 2) + "px";
      box.textContent = String(n);
      box.setAttribute("data-node", String(n));
      if (visitedSet.has(n)) box.classList.add("visited");
      if (cur === n) box.classList.add("cur");
      /*
       * 孤立点单独标出来：它在遍历里永远不会被访问，
       * 不解释一下的话看起来像「画错了 / 少了一个」。
       */
      if (adj.get(n).length === 0) box.classList.add("isolated");
      const order = step ? step.visited.indexOf(n) : -1;
      if (order >= 0) box.title = "第 " + (order + 1) + " 个被访问";
      canvas.appendChild(box);
    });

    /*
     * 访问顺序与「已访问集合」分开显示：
     *   顺序是序列（0 → 1 → 2），集合是「走过哪些」。
     * 合成一句会让人以为集合是排序过的，而 BFS/DFS 的差别恰恰在序列上。
     */
    const seq = step ? step.visited : [];
    seqEl.textContent = seq.length ? seq.join(" → ") : "（还没开始）";
    visitedEl.textContent = seq.length
      ? "{" + seq.slice().sort((a, b) => a - b).join(", ") + "}"
      : "{}";
  }

  /* ---------- 邻接矩阵 ---------- */
  function paintMatrix(step) {
    const { nodes, m } = adjacencyMatrix(state.graph);
    matrixBox.innerHTML = "";
    const table = el("table", "cmp-table adj-matrix");
    table.setAttribute("aria-label", "邻接矩阵：行与列都是结点编号，1 表示有边");
    const thead = el("thead");
    const hr = el("tr");
    hr.appendChild(el("th", "", ""));
    nodes.forEach((n) => {
      const th = el("th", "", String(n));
      if (step && step.node === n) th.classList.add("cur");
      hr.appendChild(th);
    });
    thead.appendChild(hr);
    table.appendChild(thead);

    const tbody = el("tbody");
    const visitedSet = new Set(step ? step.visited : []);
    nodes.forEach((u, i) => {
      const tr = el("tr");
      const th = el("th", "", String(u));
      th.setAttribute("scope", "row");
      if (step && step.node === u) th.classList.add("cur");
      tr.appendChild(th);
      nodes.forEach((v, j) => {
        const td = el("td", m[i][j] ? "one" : "zero", String(m[i][j]));
        if (step && step.node === u) td.classList.add("row-cur");
        if (visitedSet.has(v)) td.classList.add("col-visited");
        tr.appendChild(td);
      });
      tr.setAttribute("data-row", String(u));
      if (step && step.node === u) tr.classList.add("cur");
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    matrixBox.appendChild(table);
  }

  /* ---------- 邻接表 ---------- */
  function paintList(step) {
    const rows = adjacencyList(state.graph);
    listBox.innerHTML = "";
    const visitedSet = new Set(step ? step.visited : []);
    rows.forEach((r) => {
      const bucket = el("div", "adj-bucket");
      bucket.setAttribute("data-bucket", String(r.node));
      if (step && step.node === r.node) bucket.classList.add("cur");
      if (visitedSet.has(r.node)) bucket.classList.add("visited");

      const head = el("span", "adj-head", String(r.node));
      bucket.appendChild(head);
      const arrow = el("span", "adj-arrow", "→");
      bucket.appendChild(arrow);

      if (r.neighbors.length === 0) {
        bucket.appendChild(el("span", "adj-empty", "NULL（孤立点）"));
      } else {
        r.neighbors.forEach((v, i) => {
          const chip = el("span", "adj-chip", String(v));
          if (visitedSet.has(v)) chip.classList.add("visited");
          bucket.appendChild(chip);
          bucket.appendChild(el("span", "adj-arrow", i === r.neighbors.length - 1 ? "→ ∧" : "→"));
        });
      }
      listBox.appendChild(bucket);
    });
  }

  /* ---------- 主绘制 ---------- */
  function paint() {
    const step = state.steps[state.at] || null;
    paintGraph(step);
    /*
     * 两种表示法**互斥显示**：只渲染当前那种，并显式隐藏另一种。
     * 只做「渲染哪一种」是不够的——另一个容器里还留着上一次的 DOM，
     * 结果是矩阵和邻接表同时挂在页面上，而且矩阵是旧步骤的内容（看起来像没联动）。
     * 所以这里除了渲染，还要把另一半清空并加 hidden。
     */
    const showMatrix = state.repr !== "list";
    if (showMatrix) {
      paintMatrix(step);
      listBox.innerHTML = "";
      listBox.classList.add("hidden");
      matrixBox.classList.remove("hidden");
    } else {
      paintList(step);
      matrixBox.innerHTML = "";
      matrixBox.classList.add("hidden");
      listBox.classList.remove("hidden");
    }

    const total = state.steps.length;
    stepInfo.textContent = total ? "第 " + (state.at + 1) + " / " + total + " 步" : "（没有步骤）";
    frontierEl.textContent = step
      ? (state.algo === "bfs" ? "队列 [" + (step.frontier.join(" ") || "") + "]"
        : "递归栈 [" + (step.frontier.join(" ") || "") + "]")
      : "—";
    paintPseudo(step ? step.line : 0);
    if (noteEl) {
      noteEl.innerHTML = step ? "<b>" + step.desc + "</b>" : "还没开始。";
    }
    paintAutoBtn();
  }

  /* ---------- 单步 / 自动 ---------- */
  function next() {
    if (state.steps.length === 0) return;
    stopTimer();
    state.at = state.at >= state.steps.length - 1 ? 0 : state.at + 1;
    paint();
    syncHash(state.at);
  }

  function prev() {
    if (state.steps.length === 0) return;
    stopTimer();
    state.at = Math.max(0, state.at - 1);
    paint();
    syncHash(state.at);
  }

  function auto() {
    if (state.steps.length === 0) return;
    if (state.timer !== null) { stopTimer(); return; }   // 再点一次 = 暂停
    if (state.at >= state.steps.length - 1) state.at = 0;
    paint();
    const tick = () => {
      if (state.at >= state.steps.length - 1) { state.timer = null; paintAutoBtn(); paint(); return; }
      state.at += 1;
      paint();
      syncHash(state.at);
      state.timer = setTimeout(tick, 520);
    };
    state.timer = setTimeout(tick, 520);
    paintAutoBtn();
  }

  /** 播放键两种状态：播到末尾自己停下时按钮也要回到「自动播放」。 */
  function paintAutoBtn() {
    const b = autoBtn;
    if (!b) return;
    const playing = state.timer !== null;
    b.textContent = playing ? "暂停" : "自动播放";
    if (playing) b.setAttribute("aria-pressed", "true");
    else b.removeAttribute("aria-pressed");
  }

  /* ---------- 换算法 / 换表示法 / 换起点 ---------- */
  function setAlgo(key, step) {
    if (ALGO_KEYS.indexOf(key) === -1) return false;
    stopTimer();
    const changed = state.algo !== key;
    state.algo = key;
    algoSel.value = key;
    if (changed) rebuild(false);
    state.at = clampStep(typeof step === "number" ? step : state.at);
    paint();
    return true;
  }

  function setRepr(key) {
    if (REPR_KEYS.indexOf(key) === -1) return false;
    state.repr = key;
    reprSel.value = key;
    const meta = GRAPH_REPRS.find((r) => r.key === key);
    if (reprHint && meta) reprHint.textContent = meta.hint;
    paint();
    return true;
  }

  function setStart(n, step) {
    const nodes = state.graph.nodes;
    if (nodes.indexOf(n) === -1) return false;
    stopTimer();
    const changed = state.start !== n;
    state.start = n;
    startSel.value = String(n);
    if (changed) rebuild(false);
    state.at = clampStep(typeof step === "number" ? step : state.at);
    paint();
    return true;
  }

  /**
   * router 专用入口：一次把四个字段都应用上（hash 深链）。
   * 传 null 的字段落默认值——默认值只在这个函数里定义，router 不替我们编。
   */
  function applyState(s) {
    const st = s || {};
    stopTimer();
    const wantedAlgo = ALGO_KEYS.indexOf(st.algo) !== -1 ? st.algo : "bfs";
    const wantedStart = state.graph.nodes.indexOf(st.start) !== -1 ? st.start : state.graph.nodes[0];
    const changed = wantedAlgo !== state.algo || wantedStart !== state.start;
    state.algo = wantedAlgo;
    state.start = wantedStart;
    if (REPR_KEYS.indexOf(st.repr) !== -1) state.repr = st.repr;
    algoSel.value = state.algo;
    startSel.value = String(state.start);
    reprSel.value = state.repr;
    if (changed || state.steps.length === 0) rebuild(false);
    state.at = clampStep(st.step);
    paint();
    return true;
  }

  /* ---------- 事件 ---------- */
  algoSel.addEventListener("change", () => {
    setAlgo(algoSel.value, 0);
    syncHash(0);
  });
  startSel.addEventListener("change", () => {
    setStart(parseInt(startSel.value, 10), 0);
    syncHash(0);
  });
  reprSel.addEventListener("change", () => {
    // 只换视图，步骤号保持不动（切个表示法不该把进度清零）
    setRepr(reprSel.value);
    syncHash(state.at);
  });
  $("gStepPrev").addEventListener("click", prev);
  $("gStepNext").addEventListener("click", next);
  $("gStepAuto").addEventListener("click", auto);
  $("gStepReset").addEventListener("click", () => {
    stopTimer();
    state.at = 0;
    paint();
    syncHash(0);
  });

  /* 那几条「为什么这么画」的说明 */
  const notesBox = $("graphNotes");
  if (notesBox) {
    GRAPH_NOTES.forEach((n) => {
      const box = el("div", "graph-note-item");
      box.innerHTML = "<b>" + n.k + "</b>：" + n.v;
      notesBox.appendChild(box);
    });
  }

  /* 初始：默认图、从 0 出发、BFS、邻接矩阵 */
  setRepr(state.repr);
  rebuild(false);
  paint();

  return {
    applyState,
    setAlgo,
    setRepr,
    setStart,
    next,
    prev,
    auto,
    /** 当前访问序列（与 core 的 visitOrder 一致），E2E 直接对账用。 */
    get order() { return visitOrder(state.steps.slice(0, state.at + 1)); },
    get steps() { return state.steps; },
    get step() { return state.at; },
    get algo() { return state.algo; },
    get repr() { return state.repr; },
    get start() { return state.start; },
    get graph() { return state.graph; },
    get state() { return state; }
  };
}
