/*
 * 链表模型：纯函数，输入输出都是普通数组，不触碰 DOM。
 * UI 只负责把数组画成结点，逻辑都在这里，方便单测。
 */

/** 头插：O(1)，新元素成为 head。返回新数组，不改原数组。 */
export function pushFront(nodes, v) {
  return [v].concat(nodes);
}

/** 尾插：O(n)，追加到末尾。 */
export function pushBack(nodes, v) {
  return nodes.concat([v]);
}

/**
 * 按值删除第一个匹配项。
 * 返回 { nodes, found, wasHead }：wasHead 用来生成「删头结点」还是
 * 「让前一个结点的 next 跳过它」这句提示——两者的指针操作不同。
 */
export function removeValue(nodes, v) {
  const idx = nodes.indexOf(v);
  if (idx === -1) return { nodes: nodes.slice(), found: false, wasHead: false };
  const out = nodes.slice();
  out.splice(idx, 1);
  return { nodes: out, found: true, wasHead: idx === 0 };
}

/** 反转：长度不足 2 时原样返回，并告知是否真的发生了反转。 */
export function reverseList(nodes) {
  if (nodes.length < 2) return { nodes: nodes.slice(), changed: false };
  return { nodes: nodes.slice().reverse(), changed: true };
}
