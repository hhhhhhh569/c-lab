/*
 * 单链表模型：带「虚拟内存地址」和「单步执行轨迹」的纯函数模块。
 *
 * 为什么不用数组模拟：
 *   P2 要讲清的是「指针怎么动、内存怎么分」，而不是「数组怎么重排」。
 *   所以这里维护一个小堆（slots），每个结点有槽位 index → 地址 0x1000 + slot*16。
 *   结点被 free 后槽位回收，下一次 malloc 会复用同一地址 —— 这正是
 *   「悬空指针」和「改错指针顺序会断链」能被看见的地方。
 *
 * 每个操作返回 { list, steps, log }：
 *   steps 里每一步都带一张「那一刻的现场快照」（head / 结点 / 指针指向），
 *   UI 只要按 index 画快照就行，不需要自己重放指针操作。
 * 纯函数风格：所有操作都返回新的 list，不修改传入的对象。
 */

export const HEAP_BASE = 0x1000;
export const NODE_STRIDE = 16;

/** 槽位 → 虚拟地址字符串。 */
export function addrOf(slot) {
  return "0x" + (HEAP_BASE + slot * NODE_STRIDE).toString(16).toUpperCase();
}

/** 空链表：head = NULL，mem 记录所有曾分配过的结点（含已 free 的）。 */
export function createList() {
  return { head: null, mem: [], seq: 0 };
}

function clone(list) {
  return {
    head: list.head,
    seq: list.seq,
    mem: list.mem.map((n) => ({ id: n.id, value: n.value, next: n.next, slot: n.slot, freed: n.freed }))
  };
}

/** 当前活着的结点（freed === false）。 */
export function liveNodes(list) {
  return list.mem.filter((n) => !n.freed);
}

export function nodeById(list, id) {
  if (id === null || id === undefined) return null;
  return list.mem.find((n) => n.id === id) || null;
}

/** 分配一个结节：优先复用最小空闲槽位（这样 free 后地址会被真正复用）。 */
export function alloc(list, value) {
  const used = new Set(liveNodes(list).map((n) => n.slot));
  let slot = 0;
  while (used.has(slot)) slot++;
  list.seq += 1;
  const node = { id: "n" + list.seq, value: value, next: null, slot: slot, freed: false };
  list.mem.push(node);
  return node;
}

/**
 * 释放一个结点。
 * 注意入参可能是「结点 id」也可能是「结点对象」——内部一律按 id 取，避免
 * 把字符串 id 当成结点对象去读 .id/.value（这个错会静默地什么都不做）。
 */
export function free(list, nodeOrId) {
  const id = typeof nodeOrId === "string" ? nodeOrId : (nodeOrId && nodeOrId.id);
  const n = nodeById(list, id);
  if (n) n.freed = true;
  return n;
}

/* ---------- 现场快照 ---------- */

function snap(list, extra = {}) {
  return {
    head: list.head,
    nodes: list.mem.map((n) => ({ id: n.id, value: n.value, next: n.next, slot: n.slot, freed: n.freed })),
    ptrs: (extra.ptrs || []).map((p) => {
      const n = p.id === null || p.id === undefined ? null : nodeById(list, p.id);
      return { name: p.name, id: p.id === undefined ? null : p.id, addr: n ? addrOf(n.slot) : null };
    }),
    hl: extra.hl || null,
    dangling: extra.dangling || null
  };
}

/** 造一步：code 是 C 语句，note 是中文讲解，ptrs 是指针变量当时指向谁。 */
function step(steps, list, opts) {
  steps.push({
    code: opts.code || null,
    note: opts.note || "",
    snap: snap(list, opts)
  });
}

/** 从 head 顺着 next 走一遍（带 visited，防止在环里转不出去）。 */
export function chainIds(list) {
  const out = [];
  const seen = new Set();
  let cur = list.head;
  while (cur !== null && !seen.has(cur)) {
    seen.add(cur);
    out.push(cur);
    const n = nodeById(list, cur);
    if (!n || n.freed) break;
    cur = n.next;
  }
  return out;
}

/** 从 head 走一遍拿到的值序列（有环时只取到环为止）。 */
export function valuesOf(list) {
  return chainIds(list).map((id) => nodeById(list, id).value);
}

/** 长度（按 head 走，遇环即停）。 */
export function lengthOf(list) {
  return chainIds(list).length;
}

/**
 * 内存视图行：按槽位排列，一个槽位一行。
 * free=true 表示这个地址当前空闲；everFreed=true 表示它曾被释放过（可能被复用）。
 */
export function memRows(list, highlightSlot) {
  const live = {};
  const everFreed = {};
  let maxSlot = -1;
  list.mem.forEach((n) => {
    if (!n.freed) live[n.slot] = n;
    else everFreed[n.slot] = true;
    if (n.slot > maxSlot) maxSlot = n.slot;
  });
  const rows = [];
  for (let s = 0; s <= maxSlot; s++) {
    const n = live[s];
    rows.push({
      slot: s,
      addr: addrOf(s),
      free: !n,
      everFreed: !!everFreed[s],
      id: n ? n.id : null,
      value: n ? n.value : null,
      nextAddr: n && n.next !== null && nodeById(list, n.next)
        ? addrOf(nodeById(list, n.next).slot)
        : null,
      hl: s === highlightSlot
    });
  }
  return rows;
}

/* ==================== 基本操作 ==================== */

/** 头插：O(1)。 */
export function pushFrontOp(list0, value) {
  const list = clone(list0);
  const steps = [];
  const node = alloc(list, value);
  step(steps, list, {
    code: "Node *p = (Node *)malloc(sizeof(Node));",
    note: "先在堆上分配一个结点，拿到地址 " + addrOf(node.slot) + "。",
    ptrs: [{ name: "p", id: node.id }],
    hl: { id: node.id, kind: "new" }
  });
  node.next = list.head;
  step(steps, list, {
    code: "p->next = head;",
    note: "把原来的整条链表接到新结点后面。这一步必须在改 head 之前做。",
    ptrs: [{ name: "p", id: node.id }, { name: "head", id: list.head }],
    hl: { id: node.id, kind: "new" }
  });
  list.head = node.id;
  step(steps, list, {
    code: "head = p;",
    note: "head 改指向新结点。头插总共就这两步，和链表长度无关，所以是 O(1)。",
    ptrs: [{ name: "head", id: list.head }, { name: "p", id: node.id }],
    hl: { id: node.id, kind: "new" }
  });
  return { list, steps, log: "头插 " + value + "：O(1)，新结点成为 head" };
}

/** 尾插：O(n)，需要一步步走到尾。 */
export function pushBackOp(list0, value) {
  const list = clone(list0);
  const steps = [];
  const node = alloc(list, value);

  step(steps, list, {
    code: "Node *p = (Node *)malloc(sizeof(Node));",
    note: "分配新结点，地址 " + addrOf(node.slot) + "。",
    ptrs: [{ name: "p", id: node.id }],
    hl: { id: node.id, kind: "new" }
  });

  if (list.head === null) {
    list.head = node.id;
    step(steps, list, {
      code: "head = p;",
      note: "空表是个特例：新结点直接当 head，一步搞定。只有当链表为空时尾插才是 O(1)。",
      ptrs: [{ name: "head", id: list.head }],
      hl: { id: node.id, kind: "new" }
    });
    return { list, steps, log: "尾插 " + value + "：原来是空表，直接成为 head" };
  }

  step(steps, list, {
    code: "Node *q = head;",
    note: "尾插必须从 head 出发找最后一个结点，q 就是走路用的游标。",
    ptrs: [{ name: "q", id: list.head }],
    hl: { id: list.head, kind: "cur" }
  });
  let q = list.head;
  while (nodeById(list, q).next !== null) {
    q = nodeById(list, q).next;
    step(steps, list, {
      code: "q = q->next;",
      note: "沿 next 往前挪一格，现在停在 " + nodeById(list, q).value + "。",
      ptrs: [{ name: "q", id: q }],
      hl: { id: q, kind: "cur" }
    });
  }
  nodeById(list, q).next = node.id;
  step(steps, list, {
    code: "q->next = p;",
    note: "走到尾结点后把它接上新结点。走的这一路就是尾插 O(n) 的来源——除非额外维护一个尾指针。",
    ptrs: [{ name: "q", id: q }, { name: "p", id: node.id }],
    hl: { id: node.id, kind: "new" }
  });
  return { list, steps, log: "尾插 " + value + "：O(n)，从 head 走到尾才接上" };
}

/** 按值删除第一个匹配结点，并把两套指针操作分开讲。 */
export function removeValueOp(list0, value) {
  const list = clone(list0);
  const steps = [];

  if (list.head === null) {
    step(steps, list, {
      code: "/* head == NULL */",
      note: "空链表，没有东西可删。"
    });
    return { list, steps, log: "链表为空，没找到 " + value, found: false };
  }

  let prev = null;
  let cur = list.head;
  step(steps, list, {
    code: "Node *prev = NULL, *cur = head;",
    note: "要删除就得记住「前一个结点」，因为改的是它的 next。删头结点时 prev 还是 NULL，这就是特例的来源。",
    ptrs: [{ name: "prev", id: null }, { name: "cur", id: cur }],
    hl: { id: cur, kind: "cur" }
  });

  while (cur !== null && nodeById(list, cur).value !== value) {
    prev = cur;
    cur = nodeById(list, cur).next;
    step(steps, list, {
      code: "prev = cur; cur = cur->next;",
      note: "当前结点不是 " + value + "，两个游标一起往前挪一格。",
      ptrs: [{ name: "prev", id: prev }, { name: "cur", id: cur }],
      hl: { id: cur, kind: "cur" }
    });
  }

  if (cur === null) {
    step(steps, list, {
      code: "/* cur == NULL */",
      note: "走到 NULL 也没找到 " + value + "，链表原样不动。",
      ptrs: [{ name: "prev", id: prev }, { name: "cur", id: null }]
    });
    return { list, steps, log: "没找到 " + value + "，链表未变", found: false };
  }

  const removedSlot = nodeById(list, cur).slot;
  let wasHead = false;
  if (prev === null) {
    wasHead = true;
    list.head = nodeById(list, cur).next;
    step(steps, list, {
      code: "head = head->next;",
      note: "删的是头结点：这里改的是 head 这个指针变量本身，删中间结点时改的却是前一个结点的 next —— 两套逻辑，所以要单独判一次。",
      ptrs: [{ name: "head", id: list.head }, { name: "cur", id: cur }],
      hl: { id: cur, kind: "del" }
    });
  } else {
    nodeById(list, prev).next = nodeById(list, cur).next;
    step(steps, list, {
      code: "prev->next = cur->next;",
      note: "让前一个结点的 next 直接跳过被删结点。注意 cur 自己没动，链已经接好了。",
      ptrs: [{ name: "prev", id: prev }, { name: "cur", id: cur }],
      hl: { id: cur, kind: "del" }
    });
  }

  free(list, cur);
  step(steps, list, {
    code: "free(cur);",
    note: "把结点还给分配器。看内存视图：地址 " + addrOf(removedSlot) +
      " 现在是空闲的，但 cur 这个指针里<b>还存着那个地址</b> —— 这就是悬空指针。下一个人 malloc 很可能又拿到这块内存。",
    ptrs: [{ name: "prev", id: prev }, { name: "cur", id: cur }],
    hl: { id: cur, kind: "del" },
    dangling: { name: "cur", addr: addrOf(removedSlot) }
  });

  step(steps, list, {
    code: "prev = NULL; /* 好习惯 */",
    note: "删除完成后链表是 " + JSON.stringify(valuesOf(list)) + "。",
    ptrs: [{ name: "head", id: list.head }]
  });

  return {
    list,
    steps,
    found: true,
    wasHead,
    log: "删除 " + value + (wasHead ? "：删的是头结点，head = head->next" : "：让前一个结点的 next 跳过它")
  };
}

/** 反转：三指针原地翻转，逐步展示 next 域怎么被改。 */
export function reverseOp(list0) {
  const list = clone(list0);
  const steps = [];
  const n = lengthOf(list);

  if (n < 2) {
    step(steps, list, {
      code: "/* n < 2 */",
      note: "长度不足 2，反转没有意义。",
      ptrs: [{ name: "head", id: list.head }]
    });
    return { list, steps, changed: false, log: "长度不足 2，反转没有意义" };
  }

  let prev = null;
  let cur = list.head;
  step(steps, list, {
    code: "Node *prev = NULL, *cur = head;",
    note: "反转的本质是「把每个结点的 next 掉个头」。prev 记录已反转好的那一段的头，cur 是待处理的结点。",
    ptrs: [{ name: "prev", id: null }, { name: "cur", id: cur }],
    hl: { id: cur, kind: "cur" }
  });

  while (cur !== null) {
    const nextId = nodeById(list, cur).next;
    step(steps, list, {
      code: "Node *next = cur->next;",
      note: "先把下一个结点存起来。这一步绝不能省 —— 一旦改了 cur->next，就再也找不到后面了。",
      ptrs: [{ name: "prev", id: prev }, { name: "cur", id: cur }, { name: "next", id: nextId }],
      hl: { id: cur, kind: "cur" }
    });
    nodeById(list, cur).next = prev;
    step(steps, list, {
      code: "cur->next = prev;",
      note: "把 cur 的 next 掉头指向已反转段（" + (prev === null ? "NULL，所以它成了新的尾" : nodeById(list, prev).value) + "）。",
      ptrs: [{ name: "prev", id: prev }, { name: "cur", id: cur }, { name: "next", id: nextId }],
      hl: { id: cur, kind: "cur" }
    });
    prev = cur;
    cur = nextId;
    step(steps, list, {
      code: "prev = cur; cur = next;",
      note: "两个游标整体前移一格。注意从 head 出发的「顺着 next 走」这一路上，链已经被剪短了 —— 看内存视图才看得出真正的结构。",
      ptrs: [{ name: "prev", id: prev }, { name: "cur", id: cur }, { name: "next", id: nextId }],
      hl: { id: cur, kind: "cur" }
    });
  }

  list.head = prev;
  step(steps, list, {
    code: "head = prev;",
    note: "循环结束后 prev 指向原来最后一个结点，它就是新的 head。三步一循环，时间 O(n)，空间 O(1)。",
    ptrs: [{ name: "head", id: list.head }],
    hl: { id: list.head, kind: "new" }
  });

  return { list, steps, changed: true, log: "反转完成：原来的尾结点现在是 head" };
}

/**
 * 顺序表 vs 链表「头部插入」的并排对比步骤（P12）。
 *
 * 这里只产出数据，不碰 DOM、不碰任何现有执行器。
 * 两种表示的画面来自**同一个步骤数组**：每一步同时带 arr（顺序表这一刻的数组）
 * 与 nodes/ptrs（链表这一刻的结点与指针）。所以「左右同步、步骤数一致」
 * 是数据结构本身的性质，不是 UI 里两份计时器凑出来的巧合。
 *
 * 顺序表定长 4，插第 5 个时演示「没有空位」的痛点；链表每一步都只改一两个箭头。
 * 数组值故意用 A B C D，和链表值一一对应，方便左右对照。
 */
export function compareHeadInsertOp() {
  const steps = [];
  const push = (o) => steps.push(o);

  // 初始：顺序表 4 格全满，链表 A→B→C→D→NULL，head 指向 A
  push({
    arr: ["A", "B", "C", "D"],
    arrFree: 0,
    arrMove: -1,
    nodes: ["A", "B", "C", "D"],
    head: 0,
    arrows: [[0, 1], [1, 2], [2, 3], [3, null]],
    code: "/* 初始状态 */",
    note: "顺序表：4 格全满，没留空位。链表：head 指向 A，每个结点拿一张纸条记着下一个的地址。"
  });

  // 顺序表：腾位置——从后往前挨个挪一格
  const arr1 = ["A", "B", "C", "D", "—"];
  push({
    arr: arr1, arrFree: 4, arrMove: 3,
    nodes: ["A", "B", "C", "D"], head: 0,
    arrows: [[0, 1], [1, 2], [2, 3], [3, null]],
    code: "for (i = n-1; i >= 0; i--) a[i+1] = a[i];",
    note: "顺序表要把 D、C、B、A 挨个往后挪一格，给新元素腾出第 1 格。挪的时候得从后往前，不然前面的值会被覆盖掉。"
  });
  const arr2 = ["A", "B", "C", "D", "—"];
  push({
    arr: arr2, arrFree: 4, arrMove: 2,
    nodes: ["A", "B", "C", "D"], head: 0,
    arrows: [[0, 1], [1, 2], [2, 3], [3, null]],
    code: "/* 继续挪：C → 第 4 格 */",
    note: "顺序表：C 也让位。链表这一步什么都不用做——它压根不需要连续的空间。"
  });
  const arr3 = ["A", "B", "C", "D", "—"];
  push({
    arr: arr3, arrFree: 4, arrMove: 1,
    nodes: ["A", "B", "C", "D"], head: 0,
    arrows: [[0, 1], [1, 2], [2, 3], [3, null]],
    code: "/* 继续挪：B → 第 3 格 */",
    note: "顺序表：B 也让位。链表还是原样——要改的只有两张纸条的箭头。"
  });
  const arr4 = ["A", "B", "C", "D", "—"];
  push({
    arr: arr4, arrFree: 4, arrMove: 0,
    nodes: ["A", "B", "C", "D"], head: 0,
    arrows: [[0, 1], [1, 2], [2, 3], [3, null]],
    code: "/* 继续挪：A → 第 2 格 */",
    note: "顺序表：A 挪到第 2 格，第 1 格终于空出来了。链表此时还没动手，但它的「插入」根本不用腾位置。"
  });

  // 顺序表写入；链表 malloc 新结点（两边同一帧各自做自己的事）
  push({
    arr: ["X", "B", "C", "D", "—"], arrFree: 4, arrMove: -1,
    nodes: ["A", "B", "C", "D", "X"], head: 0,
    arrows: [[0, 1], [1, 2], [2, 3], [3, null], [4, null]],
    code: "a[0] = 'X';  /  Node *p = malloc(...);",
    note: "顺序表把 X 写进腾出来的第 1 格。链表在别处分配了一个新结点 X，它的纸条暂时还没连进队伍。"
  });

  // 链表接两步指针（顺序表保持结果不变）
  push({
    arr: ["X", "B", "C", "D", "—"], arrFree: -1, arrMove: -1,
    nodes: ["A", "B", "C", "D", "X"], head: 4,
    arrows: [[0, 1], [1, 2], [2, 3], [3, null], [4, 0]],
    code: "p->next = head;  head = p;",
    note: "链表：让 X 的纸条指向原来的头 A，再把 head 改指 X。整条队伍就接好了——没有一格被挪动。"
  });

  push({
    arr: ["X", "A", "B", "C", "D"], arrFree: -1, arrMove: -1,
    nodes: ["X", "A", "B", "C", "D"], head: 0,
    arrows: [[0, 1], [1, 2], [2, 3], [3, 4], [4, null]],
    code: "/* 完成 */",
    note: "结果一样：X 在最前面。顺序表挪了 4 次才腾出位置；链表只改了 2 个箭头，和队伍有多长无关。"
  });

  return { steps, log: "头部插入对比：顺序表挪 4 次，链表改 2 个指针" };
}

/**
 * 反例演示：把「改指针的顺序」写错会怎样。
 * 正确顺序是先 p->next = head，再 head = p；写成先改 head 就会自环。
 */
export function wrongOrderOp(list0, value) {
  const list = clone(list0);
  const steps = [];
  const node = alloc(list, value);

  step(steps, list, {
    code: "Node *p = malloc(...);",
    note: "分配新结点 " + addrOf(node.slot) + "，准备头插。下面是<b>写错顺序</b>的版本。",
    ptrs: [{ name: "p", id: node.id }],
    hl: { id: node.id, kind: "new" }
  });
  step(steps, list, {
    code: "/* 先接后链，这才是对的 */",
    note: "正确写法要先把原链挂到新结点后面。这里故意跳过它。",
    ptrs: [{ name: "p", id: node.id }, { name: "head", id: list.head }]
  });

  const oldHead = list.head;
  list.head = node.id;
  step(steps, list, {
    code: "head = p;   /* 错在这里 */",
    note: "先把 head 指到新结点，原来的 head（" +
      (oldHead === null ? "NULL" : nodeById(list, oldHead).value) + "）从此没有指针指向它了。",
    ptrs: [{ name: "head", id: list.head }, { name: "p", id: node.id }],
    hl: { id: node.id, kind: "cur" }
  });
  node.next = list.head;
  step(steps, list, {
    code: "p->next = head;   /* 现在 head 已经是 p 自己 */",
    note: "于是 p->next 指向 p 自己，形成自环。原来那条链彻底丢了 —— 而且顺着 next 走会在环里无限转，这就是「环」的来源之一。",
    ptrs: [{ name: "head", id: list.head }],
    hl: { id: node.id, kind: "del" }
  });

  return {
    list,
    steps,
    log: "反例：先改 head 再接 next，新结点指向自己（自环），原链表丢失"
  };
}

/* ==================== 三个高频题型 ==================== */

/**
 * 环形链表判环（快慢指针 / Floyd 判圈）。
 * @param {number[]} values 结点值
 * @param {number} pos 让最后一个结点的 next 指回下标 pos 的结点；-1 表示无环
 */
export function hasCycleOp(values, pos) {
  const list = createList();
  const steps = [];
  const ids = [];
  if (values.length === 0) {
    step(steps, list, { code: "/* head == NULL */", note: "空链表，按约定不算有环。" });
    return { list, steps, hasCycle: false, line: "空链表：按约定不算有环" };
  }
  values.forEach((v) => { ids.push(alloc(list, v).id); });
  for (let i = 0; i < ids.length - 1; i++) nodeById(list, ids[i]).next = ids[i + 1];
  list.head = ids[0];
  // 普通链表先把结构画出来（这一步不带指针）
  if (pos >= 0 && pos < ids.length) nodeById(list, ids[ids.length - 1]).next = ids[pos];

  step(steps, list, {
    code: "Node *slow = head, *fast = head;",
    note: (pos >= 0
      ? "把最后一个结点指回下标 " + pos + "（值为 " + values[pos] + "），造出一条带环的链。"
      : "造一条普通链表（无环）。") +
      "快慢指针从 head 一起出发：慢的走 1 步，快的走 2 步。",
    ptrs: [{ name: "slow", id: ids[0] }, { name: "fast", id: ids[0] }],
    hl: { id: ids[0], kind: "slow" }
  });

  let slow = ids[0];
  let fast = ids[0];
  let hasCycle = false;
  let guard = 0;
  while (guard++ < ids.length + 2) {
    const fn = nodeById(list, fast);
    const fnNext = fn.next === null ? null : nodeById(list, fn.next);
    if (fn.next === null || fnNext.next === null) {
      slow = fn.next === null ? slow : nodeById(list, slow).next;
      fast = fn.next === null ? null : fnNext.next;
      step(steps, list, {
        code: "while (fast && fast->next) { slow = slow->next; fast = fast->next->next; }",
        note: "fast 先走到 NULL（或 fast->next 是 NULL），说明后面没路了，<b>无环</b>。快指针每轮走 2 步，所以最多走 n/2 轮就到头。",
        ptrs: [{ name: "slow", id: slow }, { name: "fast", id: fast }],
        hl: { id: slow, kind: "slow" }
      });
      break;
    }
    slow = nodeById(list, slow).next;
    fast = fnNext.next;
    if (slow === fast) {
      hasCycle = true;
      step(steps, list, {
        code: "slow = slow->next; fast = fast->next->next;",
        note: "慢走 1 步、快走 2 步之后，两者<b>相遇</b>了（都在 " + nodeById(list, slow).value +
          "）。快指针在环里每轮比慢指针多走 1 步，所以只要进环就一定会追上 —— <b>有环</b>。",
        ptrs: [{ name: "slow", id: slow }, { name: "fast", id: fast }],
        hl: { id: slow, kind: "fast" }
      });
      break;
    }
    step(steps, list, {
      code: "slow = slow->next; fast = fast->next->next;",
      note: "慢指针走到 " + nodeById(list, slow).value + "，快指针走到 " + nodeById(list, fast).value +
        "。还没相遇，继续。",
      ptrs: [{ name: "slow", id: slow }, { name: "fast", id: fast }],
      hl: { id: nodeById(list, slow).value === nodeById(list, fast).value ? slow : slow, kind: "slow" }
    });
  }

  return {
    list,
    steps,
    hasCycle,
    line: hasCycle ? "有环：快慢指针相遇" : "无环：fast 先到 NULL"
  };
}

/**
 * 合并两个有序链表。
 * @param {number[]} a 已升序
 * @param {number[]} b 已升序
 */
export function mergeOp(a, b) {
  const list = createList();
  const steps = [];

  const mk = (vals) => {
    const ids = [];
    vals.forEach((v) => ids.push(alloc(list, v).id));
    for (let i = 0; i < ids.length - 1; i++) nodeById(list, ids[i]).next = ids[i + 1];
    return ids.length ? ids[0] : null;
  };
  const headA = mk(a);
  const headB = mk(b);

  step(steps, list, {
    code: "/* 两条有序链：A=" + JSON.stringify(a) + "  B=" + JSON.stringify(b) + " */",
    note: "合并的思路是「每次只比较两条链的头结点，取小的那个接到结果链尾」。因为各自有序，取走的那个之后不会再有更小的。",
    ptrs: [{ name: "pA", id: headA }, { name: "pB", id: headB }],
    hl: { id: headA, kind: "cur" }
  });

  // 结果链用第三个指针 tail 维护
  let mergedHead = null;
  let tail = null;
  let pa = headA;
  let pb = headB;
  let guard = 0;
  while ((pa !== null || pb !== null) && guard++ < (a.length + b.length + 2)) {
    const va = pa === null ? null : nodeById(list, pa).value;
    const vb = pb === null ? null : nodeById(list, pb).value;
    let pick;
    let which;
    if (pb === null || (pa !== null && va <= vb)) { pick = pa; which = "A"; pa = nodeById(list, pa).next; }
    else { pick = pb; which = "B"; pb = nodeById(list, pb).next; }
    // 把 pick 从原链上摘下来（这里只改 result 链接，不动原结构，便于观察）
    if (mergedHead === null) mergedHead = pick;
    else nodeById(list, tail).next = pick;

    step(steps, list, {
      code: which === "A" ? "tail->next = pA; pA = pA->next;" : "tail->next = pB; pB = pB->next;",
      note: "比较 A 的头（" + (va === null ? "空" : va) + "）和 B 的头（" + (vb === null ? "空" : vb) +
        "），取" + which + " 的 " + nodeById(list, pick).value + " 接到结果链尾。",
      ptrs: [{ name: "pA", id: pa }, { name: "pB", id: pb }, { name: "tail", id: tail }],
      hl: { id: pick, kind: "new" }
    });
    tail = pick;
  }
  nodeById(list, tail).next = null;
    list.head = mergedHead;

  step(steps, list, {
    code: "head = mergedHead;",
    note: "一条链先空掉后，把另一条直接挂到结果链尾（剩下的一定已经有序，不用再逐个比）。合并完成：" +
      JSON.stringify(valuesOf(list)) + "。",
    ptrs: [{ name: "head", id: list.head }],
    hl: { id: list.head, kind: "new" }
  });

  return { list, steps, values: valuesOf(list), line: "合并结果 " + JSON.stringify(valuesOf(list)) };
}

/**
 * 删除倒数第 n 个结点（快慢指针 + 哑结点）。
 * @param {number[]} values
 * @param {number} n 从 1 开始
 */
export function removeNthOp(values, n) {
  const list = createList();
  const steps = [];
  const ids = [];
  // 哑结点（dummy）：让「删头结点」不再是特例
  const dummy = alloc(list, "dummy");
  list.head = dummy.id;
  values.forEach((v) => ids.push(alloc(list, v).id));
  ids.forEach((id, i) => { nodeById(list, dummy.id).next = ids[0]; nodeById(list, id).next = ids[i + 1] || null; });

  step(steps, list, {
    code: "Node *dummy = malloc(...); dummy->next = head;",
    note: "先加一个<b>哑结点</b>指向 head。它的唯一作用就是让「要删的是头结点」也走同一套代码，不用写特例。",
    ptrs: [{ name: "dummy", id: dummy.id }, { name: "head", id: ids[0] }],
    hl: { id: dummy.id, kind: "cur" }
  });

  let fast = dummy.id;
  let slow = dummy.id;
  step(steps, list, {
    code: "Node *fast = dummy, *slow = dummy;",
    note: "两个指针都从哑结点出发。思路是让 fast 先走 n 步，这样 slow 和 fast 之间永远隔着 n 个结点。",
    ptrs: [{ name: "fast", id: fast }, { name: "slow", id: slow }],
    hl: { id: fast, kind: "fast" }
  });

  for (let i = 0; i < n; i++) {
    fast = nodeById(list, fast).next;
    step(steps, list, {
      code: "fast = fast->next;   /* 走 " + (i + 1) + "/" + n + " 步 */",
      note: "fast 先走一步（第 " + (i + 1) + " 步），现在停在 " + nodeById(list, fast).value + "。",
      ptrs: [{ name: "fast", id: fast }, { name: "slow", id: slow }],
      hl: { id: fast, kind: "fast" }
    });
  }

  while (nodeById(list, fast).next !== null) {
    fast = nodeById(list, fast).next;
    slow = nodeById(list, slow).next;
    step(steps, list, {
      code: "fast = fast->next; slow = slow->next;",
      note: "两个指针同步往前。它们始终保持 " + n + " 个结点的间距 —— 这正是「倒数第 " + n + " 个」的含义。",
      ptrs: [{ name: "fast", id: fast }, { name: "slow", id: slow }],
      hl: { id: slow, kind: "slow" }
    });
  }

  const doomedId = nodeById(list, slow).next;
  const doomed = doomedId === null ? null : nodeById(list, doomedId);
  const doomedValue = doomed === null ? null : doomed.value;
  nodeById(list, slow).next = doomed === null ? null : doomed.next;
  step(steps, list, {
    code: "slow->next = slow->next->next;",
    note: "fast 到头了，此时 slow 正好停在待删结点的<b>前一个</b>，删掉它后面的结点即可（值 " + doomedValue + "）。",
    ptrs: [{ name: "slow", id: slow }, { name: "fast", id: fast }],
    hl: { id: doomedId, kind: "del" }
  });
  const doomedSlot = doomed === null ? null : doomed.slot;
  if (doomed) free(list, doomed);
  step(steps, list, {
    code: "free(doomed);",
    note: "释放待删结点。地址 " + (doomedSlot === null ? "—" : addrOf(doomedSlot)) +
      " 变空闲，但如果有别的指针还指着它，那就是悬空指针。",
    ptrs: [{ name: "slow", id: slow }],
    hl: { id: doomedId, kind: "del" },
    dangling: doomedSlot === null ? null : { name: "doomed", addr: addrOf(doomedSlot) }
  });

  list.head = dummy.next;
  step(steps, list, {
    code: "head = dummy->next; free(dummy);",
    note: "把哑结点摘掉，head 恢复。结果：" + JSON.stringify(valuesOf(list)) + "。全程只走了一趟，时间 O(n)、空间 O(1)。",
    ptrs: [{ name: "head", id: list.head }],
    hl: { id: list.head, kind: "new" }
  });

  return { list, steps, values: valuesOf(list), removed: doomedValue, line: "删掉倒数第 " + n + " 个（值 " + doomedValue + "），结果 " + JSON.stringify(valuesOf(list)) };
}
