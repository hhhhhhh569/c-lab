/*
 * 排序动画：纯函数，不碰 DOM。
 *
 * 设计：每个算法写成一个生成器，每 yield 一个「操作」，主循环再把它应用到数组
 * 并记录一帧画面。算法本身是干净的、可以直接抄进课本的代码；动画只是外挂在
 * 它上面的观察者。想加暂停/调速/单步，只需要控制「什么时候调下一次 next()」，
 * 算法一行都不用改。
 *
 * 操作类型：
 *   { type: "compare", i, j }   正在比较 a[i] 与 a[j]
 *   { type: "swap", i, j }      交换 a[i] 与 a[j]
 *   { type: "write", i, value } 把 a[i] 写成 value（归并/堆用）
 *   { type: "pivot", i }        标记基准（快排用）
 *   { type: "sorted", i }       位置 i 已就位
 */

/**
 * 冒泡排序。
 * 每个 yield 带 line：对应 PSEUDO_BUBBLE 里的伪代码行号，UI 靠它高亮当前行。
 */
export function* bubbleSort(a) {
  const n = a.length;
  for (let i = 0; i < n - 1; i++) {
    let swapped = false;
    for (let j = 0; j < n - 1 - i; j++) {
      yield { type: "compare", i: j, j: j + 1, line: 3 };
      if (a[j] > a[j + 1]) {
        [a[j], a[j + 1]] = [a[j + 1], a[j]];
        swapped = true;
        yield { type: "swap", i: j, j: j + 1, line: 4 };
      }
    }
    yield { type: "sorted", i: n - 1 - i, line: 5 };
    if (!swapped) break;                 // 已有序，提前结束
  }
}

/** 选择排序。 */
export function* selectionSort(a) {
  const n = a.length;
  if (n === 0) return;                   // 空数组没有「已就位」的位置，别造出 sorted[-1]
  for (let i = 0; i < n - 1; i++) {
    let minI = i;
    for (let j = i + 1; j < n; j++) {
      yield { type: "compare", i: minI, j, line: 3 };
      if (a[j] < a[minI]) minI = j;
    }
    if (minI !== i) {
      [a[i], a[minI]] = [a[minI], a[i]];
      yield { type: "swap", i, j: minI, line: 4 };
    }
    yield { type: "sorted", i, line: 5 };
  }
  yield { type: "sorted", i: n - 1, line: 5 };
}

/** 直接插入排序。 */
export function* insertionSort(a) {
  const n = a.length;
  for (let i = 1; i < n; i++) {
    const key = a[i];
    let j = i - 1;
    while (j >= 0) {
      yield { type: "compare", i: j, j: i, line: 3 };
      if (a[j] <= key) break;
      a[j + 1] = a[j];
      yield { type: "write", i: j + 1, value: a[j], line: 4 };
      j--;
    }
    a[j + 1] = key;
    yield { type: "write", i: j + 1, value: key, line: 5 };
  }
}

/**
 * 三个 O(n²) 算法的伪代码，行号与上面 yield 里的 line 一一对应。
 * UI 只按行号高亮，不自己猜「这一句对应哪一行」——两处各写一份必然漂移。
 */
export const PSEUDO_CODE = {
  bubble: [
    "for i = 0 .. n-2:",
    "  swapped = false",
    "  for j = 0 .. n-2-i: 比较 a[j], a[j+1]",
    "    if a[j] > a[j+1]: 交换",
    "  标记 a[n-1-i] 已就位；swapped 为 false 则提前结束"
  ],
  selection: [
    "for i = 0 .. n-2:",
    "  minI = i",
    "  for j = i+1 .. n-1: 比较 a[minI], a[j]",
    "  if minI != i: 交换 a[i], a[minI]",
    "  标记 a[i] 已就位"
  ],
  insertion: [
    "for i = 1 .. n-1:",
    "  key = a[i]；j = i-1",
    "  while j >= 0: 比较 a[j], key",
    "    if a[j] > key: a[j+1] = a[j]；j--",
    "  a[j+1] = key"
  ],
  quick: [
    "qs(lo, hi)：lo >= hi 则返回（单元素直接标记就位）",
    "pivot = a[hi]（取最右为基准）",
    "for j = lo .. hi-1: 比较 a[j] 与 pivot",
    "  if a[j] < pivot: 交换 a[store], a[j]；store++",
    "交换 a[store], a[hi]；a[store] 就位；递归 qs(lo, store-1)、qs(store+1, hi)"
  ],
  merge: [
    "ms(lo, hi)：lo >= hi 则返回",
    "mid = (lo+hi)/2；递归 ms(lo,mid)、ms(mid+1,hi)",
    "双指针比较 buf[i] 与 buf[j]",
    "把较小者写回 a[k]；k++",
    "归并完成后标记 a[0..n-1] 全部就位"
  ],
  heap: [
    "for i = n/2-1 .. 0: 自底向上建大顶堆（siftDown）",
    "siftDown：largest = root（比较左右孩子）",
    "  比较孩子与 largest，更新 largest",
    "  若 largest != root：交换，继续下沉",
    "for end = n-1 .. 1: 交换 a[0], a[end]；a[end] 就位；siftDown(0, end-1)"
  ]
};

/** 快速排序（Lomuto 划分，取最右为基准）。返回浅拷贝，避免改动调用方数组。 */
export function* quickSort(a) {
  const arr = a.slice();
  const n = arr.length;
  if (n === 0) return;

  function* qs(lo, hi) {
    if (lo >= hi) {
      if (lo === hi) yield { type: "sorted", i: lo, line: 1 };
      return;
    }
    const pivot = arr[hi];
    yield { type: "pivot", i: hi, line: 2 };
    let store = lo;
    for (let j = lo; j < hi; j++) {
      yield { type: "compare", i: j, j: hi, line: 3 };
      if (arr[j] < pivot) {
        if (store !== j) {
          [arr[store], arr[j]] = [arr[j], arr[store]];
          yield { type: "swap", i: store, j, line: 4 };
        }
        store++;
      }
    }
    [arr[store], arr[hi]] = [arr[hi], arr[store]];
    yield { type: "swap", i: store, j: hi, line: 5 };
    yield { type: "sorted", i: store, line: 5 };
    yield* qs(lo, store - 1);
    yield* qs(store + 1, hi);
  }

  yield* qs(0, n - 1);
}

/** 二路归并排序。 */
export function* mergeSort(a) {
  const arr = a.slice();
  const n = arr.length;

  function* ms(lo, hi) {
    if (lo >= hi) return;
    const mid = (lo + hi) >> 1;
    yield* ms(lo, mid);
    yield* ms(mid + 1, hi);

    const buf = arr.slice(lo, hi + 1);
    let i = 0, j = mid + 1 - lo, k = lo;
    const leftEnd = mid + 1 - lo, rightEnd = hi + 1 - lo;
    while (i < leftEnd && j < rightEnd) {
      yield { type: "compare", i: lo + i, j: lo + j, line: 3 };
      if (buf[i] <= buf[j]) {
        arr[k] = buf[i++];
      } else {
        arr[k] = buf[j++];
      }
      yield { type: "write", i: k, value: arr[k], line: 4 };
      k++;
    }
    while (i < leftEnd) { arr[k] = buf[i++]; yield { type: "write", i: k, value: arr[k], line: 4 }; k++; }
    while (j < rightEnd) { arr[k] = buf[j++]; yield { type: "write", i: k, value: arr[k], line: 4 }; k++; }
  }

  yield* ms(0, n - 1);
  for (let i = 0; i < n; i++) yield { type: "sorted", i, line: 5 };
}

/** 堆排序（大顶堆）。 */
export function* heapSort(a) {
  const arr = a.slice();
  const n = arr.length;

  function* siftDown(root, end) {
    while (true) {
      let largest = root;
      const l = 2 * root + 1;
      const r = 2 * root + 2;
      if (l <= end) {
        yield { type: "compare", i: l, j: largest, line: 3 };
        if (arr[l] > arr[largest]) largest = l;
      }
      if (r <= end) {
        yield { type: "compare", i: r, j: largest, line: 3 };
        if (arr[r] > arr[largest]) largest = r;
      }
      if (largest === root) return;
      [arr[root], arr[largest]] = [arr[largest], arr[root]];
      yield { type: "swap", i: root, j: largest, line: 4 };
      root = largest;
    }
  }

  for (let i = Math.floor(n / 2) - 1; i >= 0; i--) yield* siftDown(i, n - 1);
  for (let end = n - 1; end > 0; end--) {
    [arr[0], arr[end]] = [arr[end], arr[0]];
    yield { type: "swap", i: 0, j: end, line: 5 };
    yield { type: "sorted", i: end, line: 5 };
    yield* siftDown(0, end - 1);
  }
  if (n > 0) yield { type: "sorted", i: 0, line: 5 };
}

export const SORT_ALGOS = [
  { key: "bubble", name: "冒泡排序", best: "O(n)", avg: "O(n²)", worst: "O(n²)", space: "O(1)", stable: true, make: bubbleSort },
  { key: "selection", name: "简单选择排序", best: "O(n²)", avg: "O(n²)", worst: "O(n²)", space: "O(1)", stable: false, make: selectionSort },
  { key: "insertion", name: "直接插入排序", best: "O(n)", avg: "O(n²)", worst: "O(n²)", space: "O(1)", stable: true, make: insertionSort },
  { key: "quick", name: "快速排序", best: "O(n log n)", avg: "O(n log n)", worst: "O(n²)", space: "O(log n)", stable: false, make: quickSort },
  { key: "merge", name: "二路归并排序", best: "O(n log n)", avg: "O(n log n)", worst: "O(n log n)", space: "O(n)", stable: true, make: mergeSort },
  { key: "heap", name: "堆排序", best: "O(n log n)", avg: "O(n log n)", worst: "O(n log n)", space: "O(1)", stable: false, make: heapSort }
];

/**
 * 把生成器产出的操作序列转成帧。
 * 每一帧是数组的一份快照 + 本步的高亮信息，页面直接照着画柱状图。
 * 同时统计比较/交换（写入）次数——这是和 KMP 那套一致的口径。
 */
export function buildFrames(values, ops) {
  const arr = values.slice();
  const frames = [];
  const sorted = new Set();
  let compares = 0;
  let swaps = 0;
  let writes = 0;

  const snapshot = (info) => {
    frames.push(Object.assign({
      arr: arr.slice(),
      sorted: Array.from(sorted),
      compares,
      swaps,
      writes
    }, info));
  };

  snapshot({ kind: "init", note: "初始数组", line: 0 });

  for (const op of ops) {
    // line 由算法自己给出（见 PSEUDO_CODE），帧只是把它带下去给 UI 高亮
    const line = typeof op.line === "number" ? op.line : null;
    if (op.type === "compare") {
      compares++;
      snapshot({ kind: "compare", compare: [op.i, op.j], line: line, note: "比较 a[" + op.i + "] 与 a[" + op.j + "]" });
    } else if (op.type === "swap") {
      [arr[op.i], arr[op.j]] = [arr[op.j], arr[op.i]];
      swaps++;
      snapshot({ kind: "swap", swap: [op.i, op.j], line: line, note: "交换 a[" + op.i + "] 与 a[" + op.j + "]" });
    } else if (op.type === "write") {
      arr[op.i] = op.value;
      writes++;
      snapshot({ kind: "write", write: op.i, line: line, note: "把 a[" + op.i + "] 写成 " + op.value });
    } else if (op.type === "pivot") {
      snapshot({ kind: "pivot", pivot: op.i, line: line, note: "选 a[" + op.i + "] 作基准" });
    } else if (op.type === "sorted") {
      sorted.add(op.i);
      snapshot({ kind: "sorted", sortedAt: op.i, line: line, note: "a[" + op.i + "] 已就位" });
    }
  }

  return frames;
}

/**
 * 跑完一个算法，返回 {frames, sorted, compares, swaps, writes}。
 * 这样算法正确性可以在 Node 里直接断言，不依赖页面。
 */
export function runSort(key, values) {
  const algo = SORT_ALGOS.find((x) => x.key === key);
  if (!algo) throw new Error("未知排序算法：" + key);
  const work = values.slice();
  const ops = Array.from(algo.make(work));
  const frames = buildFrames(values, ops);
  const last = frames[frames.length - 1];
  return {
    algo: algo.name,
    frames,
    sorted: last.arr,
    compares: last.compares,
    swaps: last.swaps,
    writes: last.writes
  };
}

/** 生成一组用于演示的伪随机数组（固定种子，保证可复现）。 */
export function demoArray(n, seed) {
  let x = seed >>> 0;
  const out = [];
  for (let i = 0; i < n; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    out.push((x % 95) + 5);
  }
  return out;
}
