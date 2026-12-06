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

/** 冒泡排序。 */
export function* bubbleSort(a) {
  const n = a.length;
  for (let i = 0; i < n - 1; i++) {
    let swapped = false;
    for (let j = 0; j < n - 1 - i; j++) {
      yield { type: "compare", i: j, j: j + 1 };
      if (a[j] > a[j + 1]) {
        [a[j], a[j + 1]] = [a[j + 1], a[j]];
        swapped = true;
        yield { type: "swap", i: j, j: j + 1 };
      }
    }
    yield { type: "sorted", i: n - 1 - i };
    if (!swapped) break;                 // 已有序，提前结束
  }
}

/** 选择排序。 */
export function* selectionSort(a) {
  const n = a.length;
  for (let i = 0; i < n - 1; i++) {
    let minI = i;
    for (let j = i + 1; j < n; j++) {
      yield { type: "compare", i: minI, j };
      if (a[j] < a[minI]) minI = j;
    }
    if (minI !== i) {
      [a[i], a[minI]] = [a[minI], a[i]];
      yield { type: "swap", i, j: minI };
    }
    yield { type: "sorted", i };
  }
  yield { type: "sorted", i: n - 1 };
}

/** 直接插入排序。 */
export function* insertionSort(a) {
  const n = a.length;
  for (let i = 1; i < n; i++) {
    const key = a[i];
    let j = i - 1;
    while (j >= 0) {
      yield { type: "compare", i: j, j: i };
      if (a[j] <= key) break;
      a[j + 1] = a[j];
      yield { type: "write", i: j + 1, value: a[j] };
      j--;
    }
    a[j + 1] = key;
    yield { type: "write", i: j + 1, value: key };
  }
}

/** 快速排序（Lomuto 划分，取最右为基准）。返回浅拷贝，避免改动调用方数组。 */
export function* quickSort(a) {
  const arr = a.slice();
  const n = arr.length;
  if (n === 0) return;

  function* qs(lo, hi) {
    if (lo >= hi) {
      if (lo === hi) yield { type: "sorted", i: lo };
      return;
    }
    const pivot = arr[hi];
    yield { type: "pivot", i: hi };
    let store = lo;
    for (let j = lo; j < hi; j++) {
      yield { type: "compare", i: j, j: hi };
      if (arr[j] < pivot) {
        if (store !== j) {
          [arr[store], arr[j]] = [arr[j], arr[store]];
          yield { type: "swap", i: store, j };
        }
        store++;
      }
    }
    [arr[store], arr[hi]] = [arr[hi], arr[store]];
    yield { type: "swap", i: store, j: hi };
    yield { type: "sorted", i: store };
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
      yield { type: "compare", i: lo + i, j: lo + j };
      if (buf[i] <= buf[j]) {
        arr[k] = buf[i++];
      } else {
        arr[k] = buf[j++];
      }
      yield { type: "write", i: k, value: arr[k] };
      k++;
    }
    while (i < leftEnd) { arr[k] = buf[i++]; yield { type: "write", i: k, value: arr[k] }; k++; }
    while (j < rightEnd) { arr[k] = buf[j++]; yield { type: "write", i: k, value: arr[k] }; k++; }
  }

  yield* ms(0, n - 1);
  for (let i = 0; i < n; i++) yield { type: "sorted", i };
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
        yield { type: "compare", i: l, j: largest };
        if (arr[l] > arr[largest]) largest = l;
      }
      if (r <= end) {
        yield { type: "compare", i: r, j: largest };
        if (arr[r] > arr[largest]) largest = r;
      }
      if (largest === root) return;
      [arr[root], arr[largest]] = [arr[largest], arr[root]];
      yield { type: "swap", i: root, j: largest };
      root = largest;
    }
  }

  for (let i = Math.floor(n / 2) - 1; i >= 0; i--) yield* siftDown(i, n - 1);
  for (let end = n - 1; end > 0; end--) {
    [arr[0], arr[end]] = [arr[end], arr[0]];
    yield { type: "swap", i: 0, j: end };
    yield { type: "sorted", i: end };
    yield* siftDown(0, end - 1);
  }
  if (n > 0) yield { type: "sorted", i: 0 };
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

  snapshot({ kind: "init", note: "初始数组" });

  for (const op of ops) {
    if (op.type === "compare") {
      compares++;
      snapshot({ kind: "compare", compare: [op.i, op.j], note: "比较 a[" + op.i + "] 与 a[" + op.j + "]" });
    } else if (op.type === "swap") {
      [arr[op.i], arr[op.j]] = [arr[op.j], arr[op.i]];
      swaps++;
      snapshot({ kind: "swap", swap: [op.i, op.j], note: "交换 a[" + op.i + "] 与 a[" + op.j + "]" });
    } else if (op.type === "write") {
      arr[op.i] = op.value;
      writes++;
      snapshot({ kind: "write", write: op.i, note: "把 a[" + op.i + "] 写成 " + op.value });
    } else if (op.type === "pivot") {
      snapshot({ kind: "pivot", pivot: op.i, note: "选 a[" + op.i + "] 作基准" });
    } else if (op.type === "sorted") {
      sorted.add(op.i);
      snapshot({ kind: "sorted", sortedAt: op.i, note: "a[" + op.i + "] 已就位" });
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
