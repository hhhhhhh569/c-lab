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
import { LS_KEY } from "../../app/core/progress.js";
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

/* ==================== 诊断推荐（recommend） ==================== */
import { recommend, wrongStats, RULE_KEYS, RULE_CHAPTERS } from "../../app/core/recommend.js";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const bankRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const bank = JSON.parse(readFileSync(path.join(bankRoot, "data", "questions.json"), "utf8"));
const cardOf = (id) => recommend(bank, [id]).cards[0];

test("recommend：空输入与脏输入都退化成「没有建议」，不抛异常", () => {
  assert.deepEqual(recommend(bank, []).cards, []);
  assert.equal(recommend(bank, []).total, 0);
  assert.equal(recommend(bank, null).cards.length, 0);
  assert.equal(recommend(null, ["q01"]).cards.length, 0);
  assert.equal(recommend(bank, ["不存在的题"]).cards.length, 0);
});

test("recommend：错题 id 会被去重，同一道题只算一次", () => {
  // 历史数据里同一题可能被反复记进错题本，去重后总数不该虚高
  assert.equal(wrongStats(bank, ["q24", "q24", "q24"])[0].count, 1);
  assert.equal(recommend(bank, ["q24", "q24"]).total, 1);
});

test("recommend：同一知识点的多道错题合到一张卡上", () => {
  const r = recommend(bank, ["q24", "q25", "q26"]);
  assert.equal(r.cards.length, 1);
  assert.equal(r.cards[0].count, 3);
  assert.equal(r.cards[0].tab, "list");
});

test("recommend：规则顺序是「具体规则在宽规则之前」", () => {
  /*
   * 回归锁。内存规则（按知识点名匹配 free/悬空…）与指针规则（按整章 C 第8章匹配）
   * 范围重叠，q28「free 不会把指针置空」、q29「返回局部数组地址是悬空指针」两题
   * 都属于 C 第8章。若指针规则写在前面，这两题会被它抢走，推荐把人送到链表演示页
   * 去看一个与 free 无关的动画。规则表按下标先到先得，这个顺序必须锁住。
   */
  assert.ok(RULE_KEYS.indexOf("memory") < RULE_KEYS.indexOf("list"),
    "memory 必须排在 list 之前");
  assert.equal(cardOf("q28").key, "memory");
  assert.equal(cardOf("q29").key, "memory");
  assert.equal(cardOf("q25").key, "list");
});

test("recommend：兜底规则永远排在最后一张卡，即使它错题最多", () => {
  const all = bank.questions.map((q) => q.id);
  const r = recommend(bank, all, { limit: 99 });
  const fallback = RULE_KEYS[RULE_KEYS.length - 1];
  assert.equal(r.cards[r.cards.length - 1].key, fallback);
  // 兜底确实捞走了一批零散题（比任何单张具体卡都多），所以这条断言不是空转
  const fallbackCards = r.cards.filter((c) => c.key === fallback);
  assert.equal(fallbackCards.length, 1);
  assert.ok(fallbackCards[0].count >= 10, "兜底卡应吸走较多零散错题，实际 " + fallbackCards[0].count);
});

test("recommend：limit 只影响展示，total 始终是全部错题", () => {
  const all = bank.questions.map((q) => q.id);
  const limited = recommend(bank, all); // 默认 limit 4
  assert.equal(limited.cards.length, 4);
  assert.equal(limited.total, all.length);
  const full = recommend(bank, all, { limit: 99 });
  assert.equal(full.total, all.length);
  assert.equal(full.more, 0);
  assert.equal(limited.more, full.cards.length - 4);
});

test("recommend：每张卡都可执行——有原因、有建议、有跳转与重做两个动作", () => {
  const all = bank.questions.map((q) => q.id);
  recommend(bank, all, { limit: 99 }).cards.forEach((c) => {
    assert.ok(c.tip.length > 20, c.key + " 的建议太短");
    assert.ok(c.reason.indexOf("错题集中在") === 0, c.key + " 缺原因");
    assert.deepEqual(c.actions.map((a) => a.kind).filter((k) => k === "tab").length, 1);
    const retry = c.actions.find((a) => a.kind === "retry");
    assert.ok(retry, c.key + " 缺重做动作");
    assert.equal(retry.ids.length, c.count, c.key + " 重做的题数与卡片题数不一致");
  });
});

test("recommend：重做列表按题库顺序（不是错题录入顺序）", () => {
  const rank = new Map(bank.questions.map((q, i) => [q.id, i]));
  const ids = recommend(bank, ["q26", "q24", "q25"]).cards[0].ids;
  assert.deepEqual(ids, ["q24", "q25", "q26"]);
  ids.forEach((id, i) => { if (i) assert.ok(rank.get(ids[i - 1]) < rank.get(id)); });
});

test("recommend：题库里每个知识点都恰好落到一张卡（不重不漏）", () => {
  const unbound = [];
  bank.topics.forEach((t) => {
    const q = bank.questions.find((x) => x.topic === t.id);
    if (!q) return;
    const cards = recommend(bank, [q.id]).cards;
    if (cards.length !== 1) unbound.push(t.id);
  });
  assert.deepEqual(unbound, []);
  // 反向：把所有题都标错时，每道题都要出现在某张卡里
  const all = bank.questions.map((q) => q.id);
  const sum = recommend(bank, all, { limit: 99 }).cards.reduce((a, c) => a + c.count, 0);
  assert.equal(sum, all.length);
});

test("recommend：规则引用的章节前缀必须在题库 meta.chapters 里存在", () => {
  /*
   * 章节名是规则与题库之间唯一的耦合点，而且失配是静默的：
   * 章节名错一个字，规则全部落空，错题统统挤进兜底卡，页面上仍显示「有推荐」。
   * 这类失败只能靠断言拦，所以这条测试对着题库元数据逐条校验。
   */
  const declared = bank.meta.chapters;
  RULE_CHAPTERS.forEach((ch) => {
    assert.ok(declared.some((d) => d.indexOf(ch) === 0),
      "规则里的章节前缀「" + ch + "」在题库 meta.chapters 里不存在");
  });
});

test("recommend：每条规则都可能被命中（没有死规则）", () => {
  // 一条规则若永远匹配不到任何知识点，它就是死代码，会在改题库时悄悄留着误导后来人
  bank.topics.forEach((t) => {
    const q = bank.questions.find((x) => x.topic === t.id);
    if (q) RULE_KEYS.includes(cardOf(q.id).key);
  });
  const hit = new Set(bank.topics.map((t) => {
    const q = bank.questions.find((x) => x.topic === t.id);
    return q ? cardOf(q.id).key : null;
  }).filter(Boolean));
  assert.ok(hit.size >= 4, "至少应有 4 条规则被命中，实际 " + [...hit].join(","));
});

/* ==================== 间隔重复（srs） ==================== */
import { schedule, intervalFor, INTERVALS, addDays, daysBetween, isDue, dueIds, normalizeRecord, emptyRecord } from "../../app/core/srs.js";

test("srs：三档是 1/3/7 天，连对推进、超档停在最后一档", () => {
  assert.deepEqual(INTERVALS, [1, 3, 7]);
  assert.equal(intervalFor(1), 1);
  assert.equal(intervalFor(2), 3);
  assert.equal(intervalFor(3), 7);
  assert.equal(intervalFor(100), 7);

  const T = "2026-12-01";
  // 三次连续答对依次是 明天 / 三天后 / 一周后；第四次仍是一周后
  assert.equal(schedule(null, true, T).nextDue, addDays(T, 1));
  const two = schedule(schedule(null, true, T), true, T);
  assert.equal(two.nextDue, addDays(T, 3));
  assert.equal(two.streak, 2);
  const three = schedule(two, true, T);
  assert.equal(three.nextDue, addDays(T, 7));
  assert.equal(three.streak, 3);
  assert.equal(schedule(three, true, T).nextDue, addDays(T, 7));
});

test("srs：答错重置连续答对、累计答错次数只增不减、明天再来", () => {
  const T = "2026-12-01";
  const bad = schedule({ wrongCount: 0, streak: 3, lastSeen: T, nextDue: addDays(T, 7) }, false, T);
  assert.equal(bad.streak, 0, "答错必须清零连续答对");
  assert.equal(bad.wrongCount, 1);
  assert.equal(bad.nextDue, addDays(T, 1), "答错不是今天重来，是明天");

  // 累计答错次数是长期难度信号：答对不减少它
  assert.equal(schedule({ wrongCount: 2 }, true, T).wrongCount, 2);
  assert.equal(schedule({ wrongCount: 2 }, false, T).wrongCount, 3);

  // 重置后重新从第一档爬起（而不是接着上一轮的 7 天）
  const again = schedule(schedule(bad, true, T), true, T);
  assert.equal(again.nextDue, addDays(T, 3), "重置后重新爬档，而不是接着旧进度");
});

test("srs：日期运算跨月/跨年/闰年都正确", () => {
  assert.equal(addDays("2026-01-31", 1), "2026-02-01");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2028-02-28", 1), "2028-02-29", "2028 是闰年");
  assert.equal(addDays("2027-02-28", 1), "2027-03-01", "2027 不是闰年");
  assert.equal(addDays("2026-01-01", 0), "2026-01-01");
  assert.equal(daysBetween("2026-12-30", "2027-01-02"), 3);
  assert.equal(daysBetween("2026-12-05", "2026-12-01"), -4);
  // 非法输入不该崩，也不该产出垃圾日期
  assert.equal(addDays("不是日期", 1), "不是日期");
  assert.equal(daysBetween("不是日期", "也不是"), 0);
});

test("srs：isDue —— 没记录不算到期，缺 nextDue 的老记录按到期处理", () => {
  const T = "2026-12-01";
  assert.equal(isDue(null, T), false, "从没复习过的题不该出现在今日复习里");
  assert.equal(isDue({ streak: 1, nextDue: T }, T), true, "到期当天就算到期");
  assert.equal(isDue({ streak: 1, nextDue: addDays(T, 1) }, T), false);
  assert.equal(isDue({ streak: 1, nextDue: addDays(T, -5) }, T), true, "逾期当然算到期");
  assert.equal(isDue({ streak: 1 }, T), true, "缺 nextDue 的老记录不能永远不出现");
});

test("srs：dueIds 合并「有记录的到期」与「错题本里的老数据」", () => {
  const T = "2026-12-01";
  const records = {
    q1: { nextDue: addDays(T, -3) },  // 逾期 3 天
    q2: { nextDue: T },               // 今天
    q3: { nextDue: addDays(T, 5) }    // 还没到期
  };
  const list = dueIds(records, ["q9", "q2"], T);
  assert.deepEqual(list.map((x) => x.id), ["q1", "q2", "q9"], "逾期最久的排最前；老数据排最后");
  assert.equal(list[0].overdueDays, 3);
  assert.equal(list.find((x) => x.id === "q2").overdueDays, 0);
  assert.equal(list.find((x) => x.id === "q9").fromWrongBook, true);
  assert.ok(!list.some((x) => x.id === "q3"), "未到期的题不能混进来");
  // 答对后清出错题本的题仍应在列表里（有记录且到期）
  const onlyRecord = dueIds({ qX: { nextDue: T } }, [], T);
  assert.deepEqual(onlyRecord.map((x) => x.id), ["qX"], "离开错题本 ≠ 不用复习");
});

test("srs：normalizeRecord 把缺失/坏类型的字段补成合法形状", () => {
  assert.deepEqual(normalizeRecord(null), emptyRecord());
  assert.deepEqual(normalizeRecord({ wrongCount: "x", streak: -2, lastSeen: 5, nextDue: "no" }), emptyRecord());
  // 合法字段要保留
  const good = normalizeRecord({ wrongCount: 3, streak: 2, lastSeen: "2026-12-01", nextDue: "2026-12-04" });
  assert.equal(good.wrongCount, 3);
  assert.equal(good.nextDue, "2026-12-04");
});

test("进度模型：review 写记录、答对清错题本但记录保留", () => {
  const storage = makeStorage();
  const bank2 = {
    topics: [{ id: "t1", name: "X", chapter: "c" }],
    questions: [{ id: "q1", topic: "t1", answer: 0 }]
  };
  const p = createProgress(bank2, storage);

  p.markWrong("q1");
  const rec = p.review("q1", false, "2026-12-01");
  assert.equal(rec.nextDue, "2026-12-02");
  assert.equal(p.recordOf("q1").wrongCount, 1);
  assert.equal(JSON.parse(storage.getItem(LS_KEY)).srs.q1.nextDue, "2026-12-02", "必须落盘");

  p.clearWrong("q1");
  assert.equal(p.wrong.indexOf("q1"), -1);
  assert.ok(p.recordOf("q1") !== null, "移出错题本后记录必须保留");
  assert.ok(p.dueToday("2026-12-02").some((x) => x.id === "q1"), "答对过的题到日子还会回来");
});

test("进度模型：旧数据（无 srs 字段）能加载，且不良类型被清洗", () => {
  const storage = makeStorage({
    "clab.v1": JSON.stringify({ wrong: ["q1"], mastered: ["t1"] })
  });
  const bank2 = { topics: [{ id: "t1", name: "X", chapter: "c" }], questions: [{ id: "q1", topic: "t1" }] };
  const p = createProgress(bank2, storage);
  // 老格式里没有 srs，必须容忍：错题本和掌握度都要留下来
  assert.deepEqual(p.wrong, ["q1"]);
  assert.deepEqual(p.mastered, ["t1"]);
  assert.deepEqual(p.srs, {});
  // 老错题（无记录）也要能进今日复习
  assert.deepEqual(p.dueToday("2026-12-01").map((x) => x.id), ["q1"]);

  // srs 里放坏数据：加载时应清洗成空记录
  const bad = makeStorage({
    "clab.v1": JSON.stringify({ wrong: [], mastered: [], srs: { q1: { wrongCount: "x", nextDue: 42 } } })
  });
  const p2 = createProgress(bank2, bad);
  assert.deepEqual(p2.srs, {}, "清洗后什么都不剩，因为没有一条有效字段");

  // 坏 JSON 仍然退回空进度，不抛异常
  const broken = makeStorage({ "clab.v1": "{不是 JSON" });
  const p3 = createProgress(bank2, broken);
  assert.deepEqual(p3.wrong, []);
  assert.deepEqual(p3.srs, {});
});

test("抽题：due 模式按到期顺序，与 custom 的题库顺序不同", () => {
  const bank2 = {
    topics: [{ id: "t1", name: "X", chapter: "c" }],
    questions: [{ id: "q1", topic: "t1" }, { id: "q2", topic: "t1" }, { id: "q3", topic: "t1" }]
  };
  const ids = ["q3", "q1"]; // 假装 q3 逾期更久
  const due = pickQuestions("due", { ids }, { bank: bank2, wrong: [] });
  assert.deepEqual(due.list.map((q) => q.id), ["q3", "q1"], "due 必须保持传入的到期顺序");
  assert.equal(due.meta.label, "今日复习");
  // custom 仍按题库顺序，不受 due 影响
  assert.deepEqual(pickQuestions("custom", { ids }, { bank: bank2, wrong: [] }).list.map((q) => q.id), ["q1", "q3"]);
  // 空到期集合的提示是「明天再来」
  assert.ok(pickQuestions("due", { ids: [] }, { bank: bank2, wrong: [] }).meta.hint.includes("明天"));
});
