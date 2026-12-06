/*
 * 二叉树遍历动画：纯函数，不碰 DOM。
 *
 * 树用嵌套对象表示：{ v, left, right }，null 表示空。
 * 每个遍历都产出「逐步事件」序列，页面按序列高亮结点、点亮访问顺序。
 *
 * 事件类型：
 *   { type: "enter", id }  第一次到（入栈/进函数）
 *   { type: "visit", id }  输出该结点
 *   { type: "leave", id }  处理完（出栈/返回）
 */

/** 按值构造一棵二叉搜索树（左小右大），用于演示。 */
export function bstInsert(root, v) {
  if (!root) return { v, left: null, right: null };
  if (v < root.v) root.left = bstInsert(root.left, v);
  else if (v > root.v) root.right = bstInsert(root.right, v);
  return root;                       // 重复值忽略
}

export function bstFrom(values) {
  let root = null;
  for (const v of values) root = bstInsert(root, v);
  return root;
}

/**
 * 给每个结点编号，返回 { idOf, node } 便于事件只带 id。
 * 编号按先序（根 → 左 → 右），和画图顺序一致，便于调试时对照。
 */
export function indexTree(root) {
  let seq = 0;
  const node = new Map();
  const walk = (t) => {
    if (!t) return;
    const id = "n" + (++seq);
    node.set(id, t);
    t.id = id;
    walk(t.left);
    walk(t.right);
  };
  walk(root);
  return { count: seq, node };
}

/** 前序：根 → 左 → 右。 */
export function preorder(root) {
  const ev = [];
  const go = (t) => {
    if (!t) return;
    ev.push({ type: "enter", id: t.id });
    ev.push({ type: "visit", id: t.id });
    go(t.left);
    go(t.right);
    ev.push({ type: "leave", id: t.id });
  };
  go(root);
  return ev;
}

/** 中序：左 → 根 → 右。BST 上得到升序。 */
export function inorder(root) {
  const ev = [];
  const go = (t) => {
    if (!t) return;
    ev.push({ type: "enter", id: t.id });
    go(t.left);
    ev.push({ type: "visit", id: t.id });
    go(t.right);
    ev.push({ type: "leave", id: t.id });
  };
  go(root);
  return ev;
}

/** 后序：左 → 右 → 根。 */
export function postorder(root) {
  const ev = [];
  const go = (t) => {
    if (!t) return;
    ev.push({ type: "enter", id: t.id });
    go(t.left);
    go(t.right);
    ev.push({ type: "visit", id: t.id });
    ev.push({ type: "leave", id: t.id });
  };
  go(root);
  return ev;
}

/** 层序：用队列逐层访问（这棵是二叉搜索树，队列是显式的）。 */
export function levelorder(root) {
  const ev = [];
  if (!root) return ev;
  const q = [root];
  ev.push({ type: "enter", id: root.id });
  while (q.length) {
    const t = q.shift();
    ev.push({ type: "visit", id: t.id });
    if (t.left) { ev.push({ type: "enter", id: t.left.id }); q.push(t.left); }
    if (t.right) { ev.push({ type: "enter", id: t.right.id }); q.push(t.right); }
    ev.push({ type: "leave", id: t.id });
  }
  return ev;
}

/** 只取被访问的顺序，用于和「手算答案」比对。 */
export function visitOrder(events) {
  return events.filter((e) => e.type === "visit").map((e) => e.id);
}

export const TRAVERSALS = [
  { key: "pre", name: "先序（根左右）", run: preorder, rule: "先输出根，再递归左子树，再递归右子树。" },
  { key: "in", name: "中序（左根右）", run: inorder, rule: "先递归左子树，再输出根，再递归右子树。二叉搜索树上结果一定升序。" },
  { key: "post", name: "后序（左右根）", run: postorder, rule: "先递归左、再右，最后才输出根。算表达式求值/释放整棵树时用它。" },
  { key: "level", name: "层序（逐层）", run: levelorder, rule: "用一个队列，一层一层从左到右访问。不是递归，要显式队列。" }
];

/**
 * 把树的层高与布局算出来，页面照着画。
 * 返回每个 id 的 { x 层内序号, y 深度, parent, side }。
 */
export function layoutTree(root) {
  const pos = {};
  let maxDepth = 0;
  const walk = (t, depth, order, parent, side) => {
    if (!t) return order;
    pos[t.id] = { depth, order, parent, side, value: t.v };
    maxDepth = Math.max(maxDepth, depth);
    order = walk(t.left, depth + 1, order, t.id, "L");
    order = walk(t.right, depth + 1, order, t.id, "R");
    return order;
  };
  walk(root, 0, 0, null, null);

  // 按中序给 x 坐标，结点就不会互相压住
  const xById = {};
  let x = 0;
  const inorderX = (t) => {
    if (!t) return;
    inorderX(t.left);
    xById[t.id] = x++;
    inorderX(t.right);
  };
  inorderX(root);

  const nodes = Object.keys(pos).map((id) => ({
    id,
    value: pos[id].value,
    x: xById[id],
    y: pos[id].depth,
    parent: pos[id].parent,
    side: pos[id].side
  }));
  return { nodes, width: x, height: maxDepth + 1 };
}

/** 树的结点总数与高度（顺带作为校验用）。 */
export function treeStats(root) {
  let count = 0, height = 0;
  const walk = (t, d) => {
    if (!t) return;
    count++;
    height = Math.max(height, d + 1);
    walk(t.left, d + 1);
    walk(t.right, d + 1);
  };
  walk(root, 0);
  return { count, height };
}

/** 演示用的默认树（BST）。 */
export const DEMO_TREE_VALUES = [50, 30, 70, 20, 40, 60, 80];
