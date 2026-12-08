/*
 * 图的遍历（BFS / DFS）与单源最短路（Dijkstra）：纯函数，不碰 DOM。
 *
 * 三者共用同一个「步骤数组」执行器：core 产出每一步的快照，UI 只按 index 画，
 * UI 里不重新推演算法——包括「下一步访问谁」「队列里现在有谁」「dist 现在是多少」
 * 这些全部来自步骤记录，避免 UI 与 core 各算一套然后悄悄分叉。
 *
 * 图对象形状（由 app/data/graph.js 提供数据，本文件不认识具体那张图）：
 *   { nodes: [0,1,2,...], edges: [[u,v], ...], pos: { 结点: {x, y} },
 *     weights: [[u,v,w], ...] }
 * edges 无向：一条边同时进两个端点的邻接表。
 * weights 是可选的（BFS/DFS 用不上）：缺省时每条边按 1 计，见 dijkstraSteps 的说明。
 *
 * ============================================================
 * 两条**必须写死**的约定（断言与实现都按它们来，改任一条都会让断言变红）
 * ============================================================
 *   约定 1：邻接点一律**按结点编号升序**访问。
 *           实现方式：adjacency() 在返回前对每个邻接表 sort((a,b)=>a-b)，
 *           遍历循环只认这个顺序，不会在别处再排一次（两处各排一次迟早漂移）。
 *           为什么强调：同样的图、同样的起点，只要邻接表的顺序不同，
 *           BFS/DFS 的访问序列就会变。这是「答案不唯一」的唯一来源，
 *           所以顺序必须固定成一条可写进注释的规则，断言才能精确到序列。
 *
 *   约定 2：DFS 用**递归**实现，BFS 用**队列**实现。
 *           - DFS：dfsVisit(u) 自己递归调用自己，栈就是函数调用栈；
 *             步骤里记录的 frontier 是「当前递归路径」（从起点到 u 的那条链）。
 *           - BFS：显式队列，push 进队尾、shift 出队头（FIFO）。
 *             步骤里记录的 frontier 是队列里此刻的结点，队头在左。
 *           为什么强调：用显式栈「模拟」DFS 很容易写出一个顺序看起来对、
 *           但和递归版的回溯顺序不一致的版本（尤其在有多条分支时）。
 *           实测的预期值是按照递归写的，所以实现也用递归，
 *           不给自己留「两种实现都叫 DFS」的口子。
 *
 * ============================================================
 * 步骤数组（UI 只按 index 画，不在 UI 里重新推演算法）
 * ============================================================
 * 每个步骤是一条记录：
 *   type     "visit" 访问该结点（输出） / "expand" 展开它的邻接点（BFS） /
 *            "leave" 递归返回上一层（DFS）
 *   node     当前结点
 *   parent   从哪个结点过来的（起点为 null）
 *   edge     当前高亮的那条边 [u, v]，没有则为 null
 *   visited  到这一步为止的**访问序列**（按访问先后，不是排序后的集合）
 *   frontier 当前队列（BFS）/ 当前递归栈（DFS）的内容
 *   added    这一步新发现（入队 / 递归进入）的结点，按编号升序
 *   line     当前伪代码行号（1 起，对应 PSEUDO_CODE[算法]）
 *   desc     一句话说明，UI 直接显示——不让 UI 各自拼文案
 *
 * 每个结点固定贡献两条步骤：BFS 是 visit + expand，DFS 是 visit + leave。
 * 这样两边的步数口径一致（都是 2n），UI 的「第 k / N 步」不会忽多忽少。
 */

/**
 * 由边表建邻接表（无向、去重、**升序**——约定 1）。
 * @returns {Map<number, number[]>} 结点 → 升序邻接点
 */
export function adjacency(graph) {
  const g = graph || {};
  const nodes = (g.nodes || []).slice().sort((a, b) => a - b);
  const adj = new Map(nodes.map((n) => [n, []]));
  (g.edges || []).forEach((e) => {
    const u = e[0];
    const v = e[1];
    // 边表里出现图里没有的结点 = 数据写错了，直接忽略而不是偷偷加一个结点
    if (!adj.has(u) || !adj.has(v)) return;
    if (adj.get(u).indexOf(v) === -1) adj.get(u).push(v);
    if (adj.get(v).indexOf(u) === -1) adj.get(v).push(u);
  });
  adj.forEach((list) => list.sort((a, b) => a - b));
  return adj;
}

/** 每个结点的度（无向图里就是邻接点个数）。 */
export function degrees(graph) {
  const out = {};
  adjacency(graph).forEach((list, n) => { out[n] = list.length; });
  return out;
}

/**
 * 邻接矩阵：m[i][j] = 1 表示结点 i 与 j 之间有边。
 * 行列顺序都按 nodes 升序，返回 { nodes, m }。
 */
export function adjacencyMatrix(graph) {
  const nodes = (graph && graph.nodes ? graph.nodes : []).slice().sort((a, b) => a - b);
  const idx = new Map(nodes.map((n, i) => [n, i]));
  const m = nodes.map(() => nodes.map(() => 0));
  (graph && graph.edges ? graph.edges : []).forEach((e) => {
    const i = idx.get(e[0]);
    const j = idx.get(e[1]);
    if (i === undefined || j === undefined) return;
    m[i][j] = 1;
    m[j][i] = 1;               // 无向图：对称
  });
  return { nodes, m };
}

/** 邻接表（按结点升序，每个桶内也升序）。 */
export function adjacencyList(graph) {
  const adj = adjacency(graph);
  return Array.from(adj.keys()).map((n) => ({ node: n, neighbors: adj.get(n).slice() }));
}

/** 伪代码。行号 1 起，步骤里的 line 直接指向这里的下标 + 1。 */
export const PSEUDO_CODE = {
  dijkstra: [
    "dist[s] = 0，其余 = ∞；pred 全部为 -1",
    "while 未确定集合非空：",
    "  u = 未确定集合里 dist 最小的结点（dist 相同取编号小的）",
    "  u 移出未确定集合（确定下来）；for v in adj[u]（编号升序）：",
    "    if dist[u] + w(u,v) < dist[v]：dist[v] = dist[u] + w；pred[v] = u",
    "未确定集合空；dist / pred 就是最终答案"
  ],
  bfs: [
    "queue = [s]；标记 s 已访问",
    "while queue 非空：",
    "  u = queue 出队（队头）；访问 u",
    "  for v in adj[u]（编号升序）：",
    "    if v 未访问：标记 v；v 入队（队尾）"
  ],
  dfs: [
    "dfs(u)：访问 u；标记 u 已访问",
    "  for v in adj[u]（编号升序）：",
    "    if v 未访问：dfs(v)   ← 递归",
    "  返回到上一层（u 出栈）"
  ]
};

/** 行号常量：步骤里的 line 只从这里取，不写字面量，避免和伪代码错位。 */
const LINE = {
  dijkstra: { init: 1, pick: 3, relax: 5, done: 6 },
  bfs: { init: 1, visit: 3, scan: 4, push: 5 },
  dfs: { visit: 1, scan: 2, recurse: 3, back: 4 }
};

function edgeOf(u, v) {
  return u === null || u === undefined || v === null || v === undefined ? null : [u, v];
}

/**
 * BFS（队列，约定 2）。返回步骤数组；起点不在图里时返回空数组。
 *
 * 访问顺序 == 出队顺序。因为「标记 + 入队」发生在发现时、入队顺序按编号升序，
 * 所以 [0,1,2,3,4,5] 这张图从 0 出发必然得到 0,1,2,3,4,5。
 */
export function bfsSteps(graph, start) {
  const adj = adjacency(graph);
  const steps = [];
  if (start === null || start === undefined || !adj.has(start)) return steps;

  const seen = new Set([start]);
  const order = [];
  const queue = [start];        // 起点先入队；真正「访问」发生在出队那一刻
  const line = LINE.bfs;
  const parentOf = new Map([[start, null]]);

  while (queue.length) {
    const u = queue.shift();    // 约定 2：FIFO，从队头取
    order.push(u);
    steps.push({
      type: "visit",
      node: u,
      parent: parentOf.get(u),
      edge: edgeOf(parentOf.get(u), u),
      visited: order.slice(),
      frontier: queue.slice(),  // 出队之后、展开之前的队列内容
      added: [],
      line: line.visit,
      desc: "队头 " + u + " 出队并访问它（队列还剩 " + queue.length + " 个：" + (queue.join(" ") || "空") + "）。"
    });

    const added = [];
    adj.get(u).forEach((v) => {
      if (seen.has(v)) return;
      seen.add(v);
      parentOf.set(v, u);
      queue.push(v);            // 约定 2：进队尾
      added.push(v);
    });
    steps.push({
      type: "expand",
      node: u,
      parent: parentOf.get(u),
      edge: null,
      visited: order.slice(),
      frontier: queue.slice(),
      added: added,
      line: added.length ? line.push : line.scan,
      desc: added.length
        ? "展开 " + u + "：邻接点按编号升序发现 " + added.join("、") + "，标记并压入队尾（队列：" + queue.join(" ") + "）。"
        : "展开 " + u + "：邻接点都访问过了，没有新结点入队（队列：" + (queue.join(" ") || "空") + "）。"
    });
  }
  return steps;
}

/**
 * DFS（递归，约定 2）。返回步骤数组；起点不在图里时返回空数组。
 *
 * 递归 + 邻接点升序 → 这张图从 0 出发必然得到 0,1,3,2,4,5：
 *   0 → 1 → 3 → 2（2 的邻接点 0/3 都访问过，返回）→ 回到 3 继续看 4 → 5。
 */
export function dfsSteps(graph, start) {
  const adj = adjacency(graph);
  const steps = [];
  if (start === null || start === undefined || !adj.has(start)) return steps;

  const seen = new Set();
  const order = [];
  const path = [];              // 当前递归栈（从起点到当前结点）
  const line = LINE.dfs;

  function dfsVisit(u, parent) {
    seen.add(u);
    order.push(u);
    path.push(u);
    steps.push({
      type: "visit",
      node: u,
      parent: parent,
      edge: edgeOf(parent, u),
      visited: order.slice(),
      frontier: path.slice(),
      added: [],
      line: line.visit,
      desc: (parent === null ? "从起点 " + u : "从 " + parent + " 递归进入 " + u) +
        " 并访问它（递归栈：" + path.join(" → ") + "）。"
    });

    const entered = [];
    adj.get(u).forEach((v) => {
      if (seen.has(v)) return;
      entered.push(v);
      dfsVisit(v, u);
    });

    path.pop();
    steps.push({
      type: "leave",
      node: u,
      parent: parent,
      edge: edgeOf(parent, u),
      visited: order.slice(),
      frontier: path.slice(),
      added: [],
      line: line.back,
      desc: (entered.length
        ? "结点 " + u + " 的邻接点都处理完了，"
        : "结点 " + u + " 没有未访问的邻接点，") +
        "返回到上一层（递归栈：" + (path.join(" → ") || "空") + "）。"
    });
  }

  dfsVisit(start, null);
  return steps;
}

/** 从步骤数组里取完整访问序列（只取 visit 步骤，按发生顺序）。 */
export function visitOrder(steps) {
  return (steps || []).filter((s) => s.type === "visit").map((s) => s.node);
}

/* ============================================================
 * Dijkstra 单源最短路径（带权图）
 * ============================================================
 * 与 BFS/DFS 共用同一套「步骤数组 → UI 只按 index 画」的执行器形状，
 * 所以 dijkstraSteps 返回的记录里同样带 node / visited / frontier / edge / line，
 * 另外多三个只有它用得上的字段：settled（已确定集合）、dist、pred。
 *
 * 数据形状：图对象多了可选的 weights: [[u, v, w], ...]，无向（两边同权）。
 *   - weights 缺失、或某条边没给权重 → 该边按 **1** 计。
 *     为什么不是跳过它：跳过等于「这条边不存在」，图上明明画着却算不通，
 *     这种数据错误会伪装成算法错误。按 1 计至少有确定行为，且无权图
 *     退化成 BFS 语义，可以自洽。
 *
 * ============================================================
 * 四条**必须写死**的约定（断言与实现都按它们来，改任一条都会让断言变红）
 * ============================================================
 *   约定 1：每次从「未确定集合」里选 dist 最小的结点；
 *           **dist 相同时按结点编号升序选**，保证结果确定、可写精确断言。
 *   约定 2：松弛条件是 `dist[u] + w < dist[v]` —— **严格小于**。
 *           相等时不更新。原因不只是「省一次赋值」：path 的形态由 pred 决定，
 *           相等时若也更新，前驱就会从「先到的那条」漂到「后到的这条」，
 *           同一张图跑两遍结果看起来一样、前驱却不同，断言的稳定性就没了。
 *   约定 3：前驱用 **-1** 表示「没有前驱」（起点与不可达结点都是 -1）。
 *           不用 null / undefined：0 号结点是合法前驱，判真值会把它当空。
 *   约定 4：**不可达结点不进入已确定集合。** 教科书版 Dijkstra 会把
 *           剩余结点里的最小 dist 取出来——当它们全是 ∞ 时取到谁都没有意义，
 *           只会让「∞ 结点也算确定过」这件事看起来像是真的算出了答案。
 *           这里改成「候选只在 dist 有限的未确定结点里选」，全 ∞ 就结束。
 *
 * ============================================================
 * 示例图（6 结点，边 0-1,0-2,1-3,2-3,3-4,4-5）从 0 出发的完整手算
 * ============================================================
 *   权重：0-1=4, 0-2=10, 1-3=5, 2-3=1, 3-4=3, 4-5=1（**没有 1-2 这条边**）
 *
 *   初始               dist = [0, ∞, ∞, ∞, ∞, ∞]   pred = [-1,-1,-1,-1,-1,-1]
 *   确定 0（0）        松弛 0-1(4)→4、0-2(10)→10
 *                     dist = [0, 4, 10, ∞, ∞, ∞]   pred = [-1, 0, 0, -1, -1, -1]
 *   确定 1（4）        松弛 1-3(5)→9；1-0 不改进
 *                     dist = [0, 4, 10, 9, ∞, ∞]   pred = [-1, 0, 0, 1, -1, -1]
 *   确定 3（9）        松弛 3-2：9+1 = 10，**不小于** dist[2]=10 → 不更新
 *                     松弛 3-4(3)→12
 *                     dist = [0, 4, 10, 9, 12, ∞]  pred = [-1, 0, 0, 1, 3, -1]
 *   确定 2（10）       2 的邻居 0/3 都已确定，无改进
 *   确定 4（12）       松弛 4-5(1)→13
 *                     dist = [0, 4, 10, 9, 12, 13] pred = [-1, 0, 0, 1, 3, 4]
 *   确定 5（13）       无改进
 *   最终               dist = [0, 4, 10, 9, 12, 13]
 *                      pred = [-1, 0, 0, 1, 3, 4]
 *                      0→5 的路径 = 0 → 1 → 3 → 4 → 5（权重和 4+5+3+1 = 13）
 *
 * 三个值得单独盯的点：
 *   ① **dist[2] 的 10 不是「一开始就定死」的**：它确实来自 0-2 这条直连边，
 *      但真正的候选值 9+1=10 在 3 被确定时也算到过一遍，只是没变小。
 *      这条用例因此同时证明了「读的是当前 dist，不是初始权重」和
 *      「相等不更新」（pred[2] 始终保持 0，不会变成 3）。
 *   ② dist[3] 与 dist[4] 都是**中途被改小/改写出来的**：
 *      dist[3] 从 ∞ 变成 9（1-3，而不是 0-2-3 的 10+1=11），
 *      dist[4] 从 ∞ 变成 12（3-4）。若实现「只按初始权重走一遍」，
 *      dist[3] 会是 11、dist[4] 会是 14 —— 这两条断言就是用来红的。
 *   ③ 若图里**有** 1-2=2 这条边（权重表里给了，但示例图固定不加），结果是
 *      dist = [0,4,6,7,10,11]、pred = [-1,0,1,2,3,4]、路径 0→1→2→3→4→5。
 *      这个对照写在注释里而不是改成示例图：示例图的边是既定契约，不因算法变。
 */

/**
 * 边权表：键 `"min-max"` → 权重。无向，所以同一对端点只存一份。
 * 重复给同一条边时**后者覆盖前者**（数据错了也只有一个确定结果）。
 * @returns {Map<string, number>}
 */
export function weightMap(graph) {
  const m = new Map();
  ((graph && graph.weights) || []).forEach((t) => {
    if (!t || t.length < 3) return;
    const u = t[0];
    const v = t[1];
    const w = t[2];
    // 自环按「无向图的一条边」也没意义，直接忽略；非数字权重同样是坏数据
    if (u === v || typeof w !== "number" || !isFinite(w)) return;
    m.set(Math.min(u, v) + "-" + Math.max(u, v), w);
  });
  return m;
}

/** 单条边的权重；图里没有 weights 或这条边没给权重 → 1（约定见文件头）。 */
export function weightOf(graph, u, v) {
  const w = weightMap(graph).get(Math.min(u, v) + "-" + Math.max(u, v));
  return w === undefined ? 1 : w;
}

/** 未确定集合（按编号升序），derived 自已确定集合。 */
function unsettledOf(nodes, settledSet) {
  return nodes.filter((n) => !settledSet.has(n));
}

/**
 * Dijkstra 单源最短路（约定 1~4）。返回步骤数组；起点不在图里时返回空数组。
 *
 * 步骤类型：
 *   init   初始化：dist[s]=0、其余 ∞、pred 全 -1
 *   pick   从「未确定集合」里选中 u 并把它移进已确定集合
 *   relax  松弛一条边 u-v（`updated` 标明这次到底有没有变小）
 *   done   未确定集合已无可达结点：dist / pred 就是答案
 *
 * 每条记录都带：
 *   node     当前选中的结点（init 是起点、done 是 null）
 *   settled  已确定集合（按确定先后，不是排序后的集合）
 *   dist     各结点当前 dist，数组下标与 nodes 升序对齐（不可达为 Infinity）
 *   pred     各结点前驱，下标同上（-1 = 无前驱）
 *   edge     这一步正在松弛的边 [u, v]，没有则为 null
 *   line     当前伪代码行号（1 起，对应 PSEUDO_CODE.dijkstra）
 *   visited  与 settled 相同的序列（为了和 BFS/DFS 的字段形状统一，UI 不用分叉）
 *   frontier 此刻的未确定集合（同样为了形状统一；升序）
 */
export function dijkstraSteps(graph, start) {
  const adj = adjacency(graph);
  const steps = [];
  if (start === null || start === undefined || !adj.has(start)) return steps;

  const nodes = Array.from(adj.keys()).sort((a, b) => a - b);
  const idx = new Map(nodes.map((n, i) => [n, i]));
  const wm = weightMap(graph);
  const weight = (u, v) => {
    const w = wm.get(Math.min(u, v) + "-" + Math.max(u, v));
    return w === undefined ? 1 : w;
  };

  const dist = nodes.map(() => Infinity);
  const pred = nodes.map(() => -1);
  /** 已确定集合（按确定先后）+ 它的 Set 版本（判成员用，避免每步 O(n) 查）。 */
  const settled = [];
  const settledSet = new Set();
  const line = LINE.dijkstra;

  const snap = () => ({
    // slice 是为了让步骤记录成为快照：后面对 dist/pred 的修改绝不能回写已产出的步骤
    dist: dist.slice(),
    pred: pred.slice(),
    settled: settled.slice(),
    visited: settled.slice(),
    frontier: unsettledOf(nodes, settledSet)
  });

  dist[idx.get(start)] = 0;
  steps.push({
    type: "init",
    node: start,
    edge: null,
    updated: false,
    line: line.init,
    desc: "初始化：dist[" + start + "] = 0，其余记 ∞；前驱全部置 -1。",
    ...snap()
  });

  while (settled.length < nodes.length) {
    /*
     * 约定 1：在「dist 有限的未确定结点」里取最小；相同则取编号小的。
     * 约定 4：dist 为 ∞ 的结点不参与选取——它们没被算出距离，
     *         不该借「∞ 也是最小值」混进已确定集合。
     * 顺序遍历 nodes（升序）+ 严格小于比较 → 天然满足「相同取编号小的」，
     * 不需要额外比较编号；这里把编号比较也显式写上，防止以后改成别的遍历顺序时静默漂移。
     */
    let best = -1;
    for (let i = 0; i < nodes.length; i++) {
      if (settledSet.has(nodes[i])) continue;
      if (dist[i] === Infinity) continue;
      if (best === -1 || dist[i] < dist[best] ||
          (dist[i] === dist[best] && nodes[i] < nodes[best])) best = i;
    }
    if (best === -1) break;          // 约定 4：剩下的都不可达，结束

    const u = nodes[best];
    settledSet.add(u);
    settled.push(u);
    steps.push({
      type: "pick",
      node: u,
      edge: null,
      updated: false,
      line: line.pick,
      desc: "从未确定集合里选 dist 最小的结点 " + u + "（dist = " + dist[best] +
        "），把它移入已确定集合。",
      ...snap()
    });

    /* 约定 1 的另一半：邻接点按编号升序松弛（adjacency() 已经排好） */
    adj.get(u).forEach((v) => {
      const vi = idx.get(v);
      const w = weight(u, v);
      const cand = dist[best] + w;
      const before = dist[vi];          // 先存旧值：描述文字要用到「原来是多少」
      // 约定 2：严格小于才更新；相等保持原前驱不动
      const better = cand < before;
      if (better) {
        dist[vi] = cand;
        pred[vi] = u;
      }
      steps.push({
        type: "relax",
        node: u,
        edge: [u, v],
        updated: better,
        line: line.relax,
        desc: better
          ? "松弛 " + u + "-" + v + "（w=" + w + "）：" + dist[best] + " + " + w + " = " + cand +
            " < " + before + "，更新 dist[" + v + "] = " + cand + "、pred[" + v + "] = " + u + "。"
          : "松弛 " + u + "-" + v + "（w=" + w + "）：" + dist[best] + " + " + w + " = " + cand +
            (cand === before
              ? "，与原 dist[" + v + "] 相等；按「相等不更新」保持 pred[" + v + "] = " + pred[vi] + "。"
              : "，不小于当前 dist[" + v + "] = " + before + "，不更新。"),
        ...snap()
      });
    });
  }

  steps.push({
    type: "done",
    node: null,
    edge: null,
    updated: false,
    line: line.done,
    desc: "未确定集合里已经没有可达结点，算法结束：dist / pred 就是最终结果。",
    ...snap()
  });
  return steps;
}

/**
 * 只取最终结果的简写：{ nodes, dist, pred, settled }。
 * dist / pred 下标与 nodes 升序对齐；起点不在图里时返回空结果（不是抛错）。
 */
export function dijkstraResult(graph, start) {
  const steps = dijkstraSteps(graph, start);
  if (steps.length === 0) return { nodes: [], dist: [], pred: [], settled: [] };
  const last = steps[steps.length - 1];
  return {
    nodes: Array.from(adjacency(graph).keys()).sort((a, b) => a - b),
    dist: last.dist.slice(),
    pred: last.pred.slice(),
    settled: last.settled.slice()
  };
}

/**
 * 从 start 到 target 的最短路径（结点编号数组，含两端）。
 *
 * 用 **pred 反向回溯**再反转，而不是「一边跑一边记路径」：
 * 后者每一步都要复制整条路径，而且 pred 一旦和路径各算一套，
 * 就会出「pred 指的和显示的路径不是同一条」这种只能在某条用例上撞见的分叉。
 *
 * 不可达（或起点/终点不在图里）返回 **空数组**：`null` 和 `[]` 在这里
 * 没有语义差别，少一种返回值就少一种调用点判错的可能。
 */
export function shortestPath(graph, start, target) {
  const { nodes, dist, pred } = dijkstraResult(graph, start);
  const si = nodes.indexOf(start);
  const ti = nodes.indexOf(target);
  if (si === -1 || ti === -1) return [];
  if (dist[ti] === Infinity) return [];
  const out = [target];
  let cur = ti;
  // 最多走 n 步：pred 若成环（数据坏了）也不会死循环
  for (let i = 0; i < nodes.length; i++) {
    const p = pred[cur];
    if (p === -1) break;
    cur = nodes.indexOf(p);
    if (cur === -1) return [];
    out.push(nodes[cur]);
  }
  out.reverse();
  return out[0] === start ? out : [];
}

/** 只取访问序列的简写：runTraversal(graph, start, "bfs" | "dfs" | "dijkstra")。 */
export function runTraversal(graph, start, algo) {
  if (algo === "dfs") return dfsSteps(graph, start);
  if (algo === "dijkstra") return dijkstraSteps(graph, start);
  return bfsSteps(graph, start);
}

/** 算法清单。key 与 core/hash.js 的 GRAPH_ALGOS 白名单一一对应（有断言锁）。 */
export const GRAPH_ALGOS = [
  {
    key: "bfs",
    name: "BFS 广度优先（队列）",
    run: bfsSteps,
    rule: "用队列：先发现的先访问。邻接点按编号升序入队，所以同层结点按编号从左到右出现。"
  },
  {
    key: "dfs",
    name: "DFS 深度优先（递归）",
    run: dfsSteps,
    rule: "用递归：一条路走到底再回头。邻接点按编号升序尝试，所以先钻进编号最小的那个分支。"
  },
  {
    key: "dijkstra",
    name: "Dijkstra 最短路（贪心）",
    run: dijkstraSteps,
    rule: "带权图：每次从「未确定集合」里挑 dist 最小的结点定下来，再用它松弛邻边。" +
      "dist 相同时选编号小的；松弛严格变小才更新前驱；不可达结点保持 ∞ 且不算确定。"
  }
];

/** 表示法清单。key 与 core/hash.js 的 GRAPH_REPRS 白名单一一对应（有断言锁）。 */
export const GRAPH_REPRS = [
  { key: "matrix", name: "邻接矩阵", hint: "n×n 的 0/1 方阵，无向图一定对称。空间 O(n²)，判断两点是否相邻只要一次取值。" },
  { key: "list", name: "邻接表", hint: "每个结点挂一条链表，只存实际存在的边。空间 O(n+e)，但判断「是否相邻」要顺着链表找。" }
];
