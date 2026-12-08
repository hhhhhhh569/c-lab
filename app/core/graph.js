/*
 * 图的遍历（BFS / DFS）：纯函数，不碰 DOM。
 *
 * 图对象形状（由 app/data/graph.js 提供数据，本文件不认识具体那张图）：
 *   { nodes: [0,1,2,...], edges: [[u,v], ...], pos: { 结点: {x, y} } }
 * edges 无向：一条边同时进两个端点的邻接表。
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

/** 只取访问序列的简写：runTraversal(graph, start, "bfs" | "dfs")。 */
export function runTraversal(graph, start, algo) {
  return algo === "dfs" ? dfsSteps(graph, start) : bfsSteps(graph, start);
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
  }
];

/** 表示法清单。key 与 core/hash.js 的 GRAPH_REPRS 白名单一一对应（有断言锁）。 */
export const GRAPH_REPRS = [
  { key: "matrix", name: "邻接矩阵", hint: "n×n 的 0/1 方阵，无向图一定对称。空间 O(n²)，判断两点是否相邻只要一次取值。" },
  { key: "list", name: "邻接表", hint: "每个结点挂一条链表，只存实际存在的边。空间 O(n+e)，但判断「是否相邻」要顺着链表找。" }
];
