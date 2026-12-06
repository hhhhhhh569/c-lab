/*
 * 纯函数单测（node:test）。
 *
 * 与 tools/test-core.mjs 的分工：
 *   test-core.mjs   项目自带的「对拍」脚本，量在「多」——上千个串的穷举、
 *                   与独立实现交叉验证。跑得快、依赖少，作为 verify.sh 的一环。
 *   本目录          标准 node:test，量在「准」——每个函数单独一个 test()，
 *                   边界值写清楚「为什么是这个值」，失败时能直接定位到函数。
 *
 * 用法：node --test tools/unit/
 */
import test from "node:test";
import assert from "node:assert/strict";

import { buildKmp, longestBorder } from "../../app/core/kmp.js";
import { grade, shuffle, pickQuestions, chaptersWithQuestions } from "../../app/core/quiz.js";
import { createProgress } from "../../app/core/progress.js";
import { createList, valuesOf, pushFrontOp, pushBackOp, removeValueOp, reverseOp, lengthOf } from "../../app/core/list.js";
import { runSort, SORT_ALGOS } from "../../app/core/sortalgo.js";
import { bstFrom, indexTree, visitOrder, inorder, preorder, postorder, levelorder, treeStats } from "../../app/core/tree.js";
import { diagnose, DEBUG_QUESTIONS } from "../../app/core/debug.js";
import { makeStorage } from "../dom-stub.mjs";

/* ==================== KMP ==================== */
test("longestBorder：最长相等前后缀长度", () => {
  /*
   * 注意签名：longestBorder(p, j) 里的 p 是 1-based 的字符数组（p[0] 是占位），
   * j 是要看的「第 j 个位置之前」那一段的右端点。所以求整个串的前后缀时，
   * j 要传 n+1（表示看 p[1..n]）。
   */
  const arr = (s) => [""].concat(s.split(""));
  // 'a'：p[1..1] 只有一个字符，真前后缀都为空 → 0
  assert.equal(longestBorder(arr("a"), 2).len, 0);
  // 'aa'：p[1..2]='aa'，最长相等前后缀是 'a' → 1
  assert.equal(longestBorder(arr("aa"), 3).len, 1);
  // 'abab'：最长相等前后缀是 'ab' → 2（不能取整个串，所以不是 4）
  assert.equal(longestBorder(arr("abab"), 5).len, 2);
  // 'aaaa'：最长相等前后缀是 'aaa' → 3（真前后缀不能等于整串）
  assert.equal(longestBorder(arr("aaaa"), 5).len, 3);
  // 'abc'：没有任何相等前后缀 → 0
  assert.equal(longestBorder(arr("abc"), 4).len, 0);
});

test("buildKmp：教材例 pattern 的 next 序列", () => {
  const d = buildKmp("ababa");
  // 1-based：next[1] 恒为 0
  assert.equal(d.next[1], 0);
  assert.deepEqual(d.next.slice(1), [0, 1, 1, 2, 3]);
});

test("buildKmp：全相同字符的 nextval 全被优化成 0", () => {
  const d = buildKmp("aaaa");
  assert.deepEqual(d.next.slice(1), [0, 1, 2, 3]);     // next 递增
  // nextval：p[j] 与 p[next[j]] 相同，一路往前借，结果都是 0（第一个是规定 0）
  assert.deepEqual(d.nextval.slice(1), [0, 0, 0, 0]);
});

test("buildKmp：单字符与空串边界", () => {
  const one = buildKmp("a");
  assert.equal(one.n, 1);
  assert.equal(one.next[1], 0);
  /*
   * 空串按约定返回 null（页面据此显示「不能为空」提示，而不是当成一个空表）。
   * 这里把「返回 null」当作契约断言下来，避免以后有人改成返回 {n:0} 却没人发现。
   */
  assert.equal(buildKmp(""), null);
  // 纯空白串等同于空串（实现里先去掉所有空白）
  assert.equal(buildKmp("   "), null);
});

/* ==================== 判分 ==================== */
test("grade：只有精确匹配才算对，不给部分分", () => {
  const item = { answer: 2 };
  assert.equal(grade(item, 2), true);
  assert.equal(grade(item, 0), false);
  assert.equal(grade(item, 3), false);
  // 未作答（-1）也必须判错，不能因为「没选」而误判
  assert.equal(grade(item, -1), false);
});

test("shuffle：保留全部元素，不改原数组", () => {
  const src = [1, 2, 3, 4, 5];
  const out = shuffle(src, () => 0.5);
  assert.equal(src.length, 5);
  assert.deepEqual(src, [1, 2, 3, 4, 5]);              // 原数组不动
  assert.deepEqual(out.slice().sort(), [1, 2, 3, 4, 5]); // 元素一个不少
});

test("pickQuestions：random10 不超过题量且不重复", () => {
  const bank = {
    topics: [{ id: "t1", name: "X", chapter: "ch" }],
    questions: Array.from({ length: 6 }, (_, i) => ({ id: "q" + i, topic: "t1", chapter: "ch", answer: 0 }))
  };
  const r = pickQuestions("random10", {}, { bank, wrong: [] });
  // 只有 6 道，就不能给 10 道
  assert.equal(r.list.length, 6);
  const ids = r.list.map((x) => x.id);
  assert.equal(new Set(ids).size, ids.length);
});

test("chaptersWithQuestions：只列出真有题的章节", () => {
  /*
   * 章节是从「题 → topic → chapter」推出来的，不是直接读题上的字段。
   * 所以测试数据里必须有 topics，否则推出空集（这个坑我第一次就踩了）。
   * 同时：meta.chapters 里声明了但没有题的章节，不应出现在结果里。
   */
  const bank = {
    meta: { chapters: ["有题的章节", "另一章", "这个章节没有题"] },
    topics: [
      { id: "t1", name: "A", chapter: "有题的章节" },
      { id: "t2", name: "B", chapter: "另一章" },
      { id: "t3", name: "C", chapter: "这个章节没有题" }
    ],
    questions: [
      { id: "q1", topic: "t1", chapter: "有题的章节" },
      { id: "q2", topic: "t2", chapter: "另一章" }
    ]
  };
  const got = chaptersWithQuestions(bank);
  assert.deepEqual(got.slice().sort(), ["另一章", "有题的章节"].sort());
  assert.ok(!got.includes("这个章节没有题"), "没有题的章节不该出现");
});

/* ==================== 进度 ==================== */
test("progress：答错进错题本，答对移出；知识点掌握后不因再错而回退", () => {
  const bank = {
    topics: [{ id: "t1", name: "X", chapter: "c" }],
    questions: [{ id: "q1", topic: "t1", chapter: "c", answer: 0 }]
  };
  const store = makeStorage();
  const p = createProgress(bank, store);

  assert.equal(p.mastery().done, 0);
  p.markWrong("q1");
  assert.deepEqual(p.wrong, ["q1"]);

  p.clearWrong("q1");
  assert.deepEqual(p.wrong, []);
  assert.equal(p.tryMarkMastered("t1"), true);         // 该知识点下已无错题 → 计入掌握
  assert.equal(p.mastery().done, 1);

  // 再答错同一知识点：错题本重新有它，但已掌握计数不减少（掌握是累计的）
  p.markWrong("q1");
  assert.deepEqual(p.wrong, ["q1"]);
  assert.equal(p.mastery().done, 1);
});

test("progress：localStorage 里是坏 JSON 时回退成空进度，不抛异常", () => {
  const bank = { topics: [{ id: "t1", name: "X", chapter: "c" }], questions: [] };
  const store = makeStorage({ "clab.v1": "{这不是 JSON" });
  const p = createProgress(bank, store);
  assert.deepEqual(p.wrong, []);
  assert.deepEqual(p.mastered, []);
});

/* ==================== 链表 ==================== */
test("reverseList（reverseOp）：0/1/2/3 个元素的边界", () => {
  const empty = createList();
  assert.equal(reverseOp(empty).changed, false);       // 空链表不反转

  const one = pushFrontOp(createList(), 1).list;
  assert.equal(reverseOp(one).changed, false);         // 单元素不反转

  const two = pushBackOp(pushFrontOp(createList(), 1).list, 2).list;
  assert.deepEqual(valuesOf(reverseOp(two).list), [2, 1]);
  assert.equal(reverseOp(two).changed, true);

  const three = pushBackOp(pushBackOp(pushFrontOp(createList(), 1).list, 2).list, 3).list;
  assert.deepEqual(valuesOf(reverseOp(three).list), [3, 2, 1]);
});

test("链表基本操作：头插/尾插/按值删除/长度", () => {
  let l = createList();
  l = pushFrontOp(l, 1).list;         // [1]
  l = pushBackOp(l, 2).list;          // [1, 2]
  l = pushFrontOp(l, 0).list;         // [0, 1, 2]
  assert.deepEqual(valuesOf(l), [0, 1, 2]);
  assert.equal(lengthOf(l), 3);

  const del = removeValueOp(l, 1);
  assert.deepEqual(valuesOf(del.list), [0, 2]);

  // 删不存在的值：链表不变，且明确告知没找到
  const noHit = removeValueOp(l, 99);
  assert.deepEqual(valuesOf(noHit.list), [0, 1, 2]);
  assert.equal(noHit.found, false);
});

/* ==================== 排序 ==================== */
for (const algo of SORT_ALGOS) {
  test("排序 " + algo.name + "：结果正确且帧数与数据一致", () => {
    const cases = [[], [1], [2, 1], [3, 3, 3], [5, 1, 4, 2, 8]];
    for (const c of cases) {
      const r = runSort(algo.key, c);
      assert.deepEqual(r.sorted, c.slice().sort((a, b) => a - b), algo.key + " 输入 " + JSON.stringify(c));
      for (const f of r.frames) assert.equal(f.arr.length, c.length);
    }
  });
}

test("排序：冒泡对已排序数组提前结束，比较次数远小于最坏", () => {
  const sorted = Array.from({ length: 20 }, (_, i) => i + 1);
  const r = runSort("bubble", sorted);
  assert.ok(r.compares < 20, "已排序时应只比较约 n-1 次，实际 " + r.compares);
});

/* ==================== 树 ==================== */
test("树：四种遍历的访问顺序（含 BST 中序升序）", () => {
  const root = bstFrom([50, 30, 70, 20, 40, 60, 80]);
  indexTree(root);
  const vals = new Map();
  const collect = (t) => { if (!t) return; vals.set(t.id, t.v); collect(t.left); collect(t.right); };
  collect(root);
  const seq = (fn) => visitOrder(fn(root)).map((id) => vals.get(id));

  assert.deepEqual(seq(preorder), [50, 30, 20, 40, 70, 60, 80]);
  assert.deepEqual(seq(inorder), [20, 30, 40, 50, 60, 70, 80]);
  assert.deepEqual(seq(postorder), [20, 40, 30, 60, 80, 70, 50]);
  assert.deepEqual(seq(levelorder), [50, 30, 70, 20, 40, 60, 80]);
});

test("树：空树与单结点", () => {
  assert.deepEqual(visitOrder(inorder(null)), []);
  assert.deepEqual(treeStats(null), { count: 0, height: 0 });

  const one = bstFrom([7]);
  indexTree(one);
  assert.deepEqual(treeStats(one), { count: 1, height: 1 });
  assert.deepEqual(visitOrder(inorder(one)), [one.id]);
  assert.deepEqual(visitOrder(levelorder(one)), [one.id]);
});

/* ==================== 改错题判分 ==================== */
test("diagnose：全对通过；漏报/误报都不通过", () => {
  const q = DEBUG_QUESTIONS[0];
  assert.equal(diagnose(q, q.buggy).pass, true);
  assert.equal(diagnose(q, []).pass, false);                     // 什么都没标
  assert.equal(diagnose(q, [q.buggy[0]]).pass, false);           // 漏标
  assert.equal(diagnose(q, q.buggy.concat([1])).pass, false);    // 多标
  // 重复点击同一行不应被算成两次（集合语义）
  assert.equal(diagnose(q, q.buggy.concat([q.buggy[0]])).pass, true);
});
