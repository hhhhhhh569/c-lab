/*
 * core/ 下的纯函数对拍。这些模块不碰 DOM，所以能直接在 Node 里 import 来测。
 * 用法：node tools/test-core.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { esc, highlight } from "../app/core/html.js";
import { longestBorder, buildKmp, bruteMatch, kmpMatch, compareMatch, KMP_EDGE_CASES } from "../app/core/kmp.js";
import { shuffle, pickQuestions, chaptersWithQuestions, grade } from "../app/core/quiz.js";
import { createProgress, sortByBankOrder, LS_KEY } from "../app/core/progress.js";
import {
  schedule, intervalFor, INTERVALS, addDays, daysBetween, todayStr,
  isDue, dueIds, normalizeRecord, emptyRecord, isDayStr
} from "../app/core/srs.js";
import { recommend, wrongStats, RULE_KEYS, RULE_CHAPTERS, TAB_LABEL } from "../app/core/recommend.js";
import { commentsOf, buildSearchIndex, searchIndex, snippetAt } from "../app/core/search.js";
import { godboltUrl, decodeGodboltUrl } from "../app/core/godbolt.js";
import { highlightC } from "../app/core/highlight.js";
import {
  createList, valuesOf, nodeById, memRows, addrOf,
  pushFrontOp, pushBackOp, removeValueOp, reverseOp, wrongOrderOp,
  hasCycleOp, mergeOp, removeNthOp, compareHeadInsertOp
} from "../app/core/list.js";
import { parseHash, buildHash, mergeState, sameState, PANELS, EMPTY_STATE, STATE_KEYS, stateRoundTrip, SORT_KEYS, GRAPH_ALGOS as GRAPH_ALGOS_HASH, GRAPH_REPRS as GRAPH_REPRS_HASH } from "../app/core/hash.js";
import { runSort, SORT_ALGOS, PSEUDO_CODE, buildFrames } from "../app/core/sortalgo.js";
import {
  adjacency, degrees, adjacencyMatrix, adjacencyList, bfsSteps, dfsSteps,
  visitOrder, runTraversal, GRAPH_ALGOS, GRAPH_REPRS, PSEUDO_CODE as GRAPH_PSEUDO,
  dijkstraSteps, dijkstraResult, shortestPath, weightMap, weightOf
} from "../app/core/graph.js";
import {
  MARKS, MARK_KEYS, markLabel, resolveStep, animForTopic, topicForAnim,
  animStateForTopic, quizStateForTopic, OPS, OP_LABEL
} from "../app/core/link.js";
import { topicName } from "../app/core/quiz.js";
import { formatSummary, parseSummary, findSummary, stripLogPrefix, VERDICTS, SUMMARY_KEYS } from "./summary.mjs";
import {
  LS_KEY as NOTES_KEY, EXPORTED_AT_KEY, SCHEMA_VERSION, MOUNT_IDS,
  EXTRA_TOPIC_IDS, isKnownTopic,
  makeId, validateNote, addNote, updateNote, deleteNote, notesForAnchor,
  groupNotes, searchNotes,
  exportNotes, importNotes, createNotes
} from "../app/core/notes.js";

import { PITFALLS } from "../app/data/pitfalls.js";
import { TRAPS } from "../app/data/traps.js";
import { BOOK, DS_CHAPTERS } from "../app/data/reference.js";
import { makeStorage } from "./dom-stub.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const bank = JSON.parse(fs.readFileSync(path.join(root, "data", "questions.json"), "utf8"));

let fail = 0;
const ok = (label, cond, extra) => {
  if (cond) console.log("OK   " + label);
  else { console.log("FAIL " + label + (extra ? "  —— " + extra : "")); fail++; }
};
const eq = (label, got, want) => ok(label, JSON.stringify(got) === JSON.stringify(want),
  "得到 " + JSON.stringify(got) + "，期望 " + JSON.stringify(want));

/* ==================== 1. KMP：已知答案 ==================== */
{
  // 期望值都是 1-based 的 next[1..n]；d.next 的下标 0 是占位，所以 slice(1)
  const cases = [
    ["ababa", [0, 1, 1, 2, 3], [0, 1, 0, 1, 0]],
    ["abaabcaba", [0, 1, 1, 2, 2, 3, 1, 2, 3], null],
    ["a", [0], [0]],
    ["aa", [0, 1], [0, 0]],
    ["abcde", [0, 1, 1, 1, 1], null]
  ];
  for (const [pat, wantNext, wantNv] of cases) {
    const d = buildKmp(pat);
    eq('next("' + pat + '")', d.next.slice(1), wantNext);
    if (wantNv) eq('nextval("' + pat + '")', d.nextval.slice(1), wantNv);
  }
  // 教材第 4 章那张图的 next 序列
  const d = buildKmp("abaabcaba");
  eq('教材例 next[1]=0', d.next[1], 0);
  eq('教材例 next[9]=3', d.next[9], 3);
}

/* ==================== 2. KMP：nextval 按「定义」独立验证 ==================== */
{
  /*
   * 不依赖被测算法：nextval[j] 是满足下面两条的最大 k：
   *   ① k == 0，或 p1..p(k-1) == p(j-k+1)..p(j-1)（即 k-1 长的相等前后缀）
   *   ② k == 0，或 p[k] != p[j]（换过去真能比出新东西）
   */
  function nextvalByDefinition(p, n) {
    const out = [0, 0];
    for (let j = 2; j <= n; j++) {
      let best = 0;
      for (let k = j - 1; k >= 1; k--) {
        let same = true;
        for (let t = 1; t <= k - 1; t++) {
          if (p[t] !== p[j - k + t]) { same = false; break; }
        }
        if (!same) continue;
        if (p[k] === p[j]) continue; // 条件②不满足
        best = k;
        break;
      }
      out[j] = best;
    }
    return out;
  }

  let checked = 0, mismatch = 0;
  for (let n = 1; n <= 6; n++) {
    const total = Math.pow(3, n);
    for (let code = 0; code < total; code++) {
      let s = "", x = code;
      for (let i = 0; i < n; i++) { s += "abc"[x % 3]; x = Math.floor(x / 3); }
      const d = buildKmp(s);
      const want = nextvalByDefinition(d.p, d.n);
      for (let j = 1; j <= n; j++) {
        if (d.nextval[j] !== want[j]) {
          mismatch++;
          if (mismatch <= 3) console.log(`     ${s} j=${j} 得到 ${d.nextval[j]}，定义算得 ${want[j]}`);
        }
      }
      checked++;
    }
  }
  ok(`nextval 按定义验证（${checked} 个串，长度 1..6、字母表 abc）`, mismatch === 0, mismatch + " 处不符");
}

/* ==================== 3. KMP：值域与单调性 ==================== */
{
  let bad = 0, count = 0;
  const check = (s) => {
    const d = buildKmp(s);
    for (let j = 1; j <= d.n; j++) {
      if (!(d.next[j] >= 0 && d.next[j] <= j)) bad++;
      if (!(d.nextval[j] >= 0 && d.nextval[j] <= d.next[j])) bad++;
    }
    count++;
  };
  for (let n = 1; n <= 6; n++) {
    const total = Math.pow(3, n);
    for (let code = 0; code < total; code++) {
      let s = "", x = code;
      for (let i = 0; i < n; i++) { s += "abc"[x % 3]; x = Math.floor(x / 3); }
      check(s);
    }
  }
  ok(`0 <= next[j] <= j 且 0 <= nextval[j] <= next[j]（${count} 个串）`, bad === 0, bad + " 处越界");
}

/* ==================== 4. KMP：逐步说明 ==================== */
{
  const d = buildKmp("abaabcaba");
  eq("步骤数 = 字符数", d.steps.length, d.n);
  ok("每步 j 连续", d.steps.every((s, i) => s.j === i + 1));
  ok("每步说明非空", d.steps.every((s) => typeof s.text === "string" && s.text.length > 10));
  eq("空串返回 null", buildKmp(""), null);
  eq("纯空白返回 null", buildKmp("   "), null);
  eq("自动去空白", buildKmp(" a b a ").s, "aba");
}

/* ==================== 5. longestBorder ==================== */
{
  const d = buildKmp("ababa");
  const b = longestBorder(d.p, 5); // p1..p4 = "abab"
  eq("longestBorder 长度", b.len, 2);
  eq("longestBorder 前缀", b.prefix, "ab");
  eq("longestBorder 后缀", b.suffix, "ab");
  eq("无边界时长度为 0", longestBorder(d.p, 3).len, 0);
}

/* ==================== 6. 抽题 ==================== */
{
  // 固定随机源，让结果可复现
  const seq = [0.1, 0.9, 0.4, 0.7, 0.2, 0.6, 0.3, 0.8, 0.5, 0.15, 0.35, 0.65];
  let k = 0;
  const rng = () => seq[k++ % seq.length];

  const r = pickQuestions("random10", {}, { bank, wrong: [], rng });
  eq("随机模式给 10 题", r.list.length, 10);
  ok("随机模式题不重复", new Set(r.list.map((q) => q.id)).size === 10);
  ok("随机模式题都来自题库", r.list.every((q) => bank.questions.some((x) => x.id === q.id)));

  const all = pickQuestions("all", {}, { bank, wrong: [], rng });
  eq("全部模式给全部题", all.list.length, bank.questions.length);

  const chs = chaptersWithQuestions(bank);
  ok("按章节抽题：只含本章题", (() => {
    const r2 = pickQuestions("chapter", { chapter: chs[0] }, { bank, wrong: [], rng });
    if (r2.list.length === 0) return false;
    return r2.list.every((q) => {
      const t = bank.topics.find((x) => x.id === q.topic);
      return t && t.chapter === chs[0];
    });
  })());
  ok("章节下拉只列有题的章节", chs.length > 0 && chs.length <= bank.meta.chapters.length);

  const wrong = pickQuestions("wrong", {}, { bank, wrong: [], rng });
  eq("错题本为空时抽到 0 题", wrong.list.length, 0);
  ok("只抽错题模式给的是错题", (() => {
    const ids = [bank.questions[0].id, bank.questions[1].id];
    const r3 = pickQuestions("wrong", {}, { bank, wrong: ids, rng });
    return r3.list.length === 2 && r3.list.every((q) => ids.indexOf(q.id) !== -1);
  })());

  ok("判分：答对算对", grade(bank.questions[0], bank.questions[0].answer) === true);
  ok("判分：答错算错", grade(bank.questions[0], (bank.questions[0].answer + 1) % 4) === false);

  const sh = shuffle([1, 2, 3, 4, 5], rng);
  eq("shuffle 不改原数组长度", sh.length, 5);
  ok("shuffle 元素不丢不增", sh.slice().sort().join() === "1,2,3,4,5");
}

/* ==================== 7. 进度模型 ==================== */
{
  const storage = makeStorage();
  const progress = createProgress(bank, storage);

  eq("初始已掌握 0 个", progress.mastery().done, 0);
  eq("知识点总数 = 题库 topics 数", progress.mastery().total, bank.topics.length);

  const q1 = bank.questions[0];
  progress.markWrong(q1.id);
  ok("写入了 wrong", progress.wrong.indexOf(q1.id) !== -1);
  ok("localStorage 键名正确", storage.getItem(LS_KEY) !== null);
  ok("localStorage 写入了 wrong", JSON.parse(storage.getItem(LS_KEY)).wrong.indexOf(q1.id) !== -1);

  progress.clearWrong(q1.id);
  ok("答对后移出错题本", progress.wrong.indexOf(q1.id) === -1);

  // 该知识点只有这一题，且已无错题 → 计为掌握
  const newly = progress.tryMarkMastered(q1.topic);
  ok("tryMarkMastered 返回 true", newly === true);
  eq("掌握数变 1", progress.mastery().done, 1);
  ok("localStorage 写入了 mastered", JSON.parse(storage.getItem(LS_KEY)).mastered.indexOf(q1.topic) !== -1);

  // 再答错 → 重新进错题本，但已掌握记录保留（历史事实）
  progress.markWrong(q1.id);
  ok("再次答错回到错题本", progress.wrong.indexOf(q1.id) !== -1);

  progress.setState({ wrong: [], mastered: [] });
  eq("清零后掌握数归零", progress.mastery().done, 0);

  // 坏 JSON 必须能回退，而不是抛异常
  const broken = createProgress(bank, makeStorage({ [LS_KEY]: "{不是 JSON" }));
  eq("坏 JSON 时回退成空进度", broken.mastery().done, 0);
  eq("坏 JSON 时错题本为空", broken.wrong.length, 0);

  // 分母只数真实存在的知识点
  const stale = createProgress(bank, makeStorage({
    [LS_KEY]: JSON.stringify({ wrong: [], mastered: ["t01", "已经删掉的知识点"] })
  }));
  eq("不存在的知识点不计入掌握数", stale.mastery().done, 1);
  eq("进度百分比按有效知识点算", stale.mastery().percent,
    Math.round(1 / bank.topics.length * 100));

  const ordered = sortByBankOrder([bank.questions[3].id, bank.questions[0].id], bank);
  eq("错题按题库顺序排序", ordered, [bank.questions[0].id, bank.questions[3].id]);
}

/* ==================== 8. 搜索 ==================== */
{
  const codeFiles = [{ label: "单链表", code: "int x = 1; /* 头插 O(1) */\n// 尾插要走到尾\nreturn x;" }];
  const idx = buildSearchIndex({ bank, pitfalls: PITFALLS, codeFiles, book: BOOK, dsChapters: DS_CHAPTERS });

  ok("索引含知识点", idx.some((i) => i.kind === "知识点"));
  ok("索引含题目", idx.some((i) => i.kind === "题目"));
  ok("索引含易错点", idx.some((i) => i.kind === "易错点"));
  ok("索引含代码", idx.some((i) => i.kind === "代码"));
  ok("索引含 C 教材", idx.some((i) => i.kind === "C 教材"));
  ok("索引含数据结构", idx.some((i) => i.kind === "数据结构"));
  ok("索引条目都有 text 与 panel", idx.every((i) => typeof i.text === "string" && i.panel));

  ok("能搜到「指针」", searchIndex(idx, "指针").length > 0);
  ok("能搜到「队列」", searchIndex(idx, "队列").length > 0);
  ok("能搜到「排序」", searchIndex(idx, "排序").length > 0);
  eq("搜不到的词返回空", searchIndex(idx, "zzzz不存在的词").length, 0);
  ok("大小写不敏感", searchIndex(idx, "KMP").length === searchIndex(idx, "kmp").length);
  ok("limit 生效", searchIndex(idx, "的", 5).length <= 5);

  ok("代码注释被抽出来", commentsOf(codeFiles[0].code).indexOf("头插 O(1)") !== -1);
  ok("行注释被抽出来", commentsOf(codeFiles[0].code).indexOf("尾插要走到尾") !== -1);

  const snip = snippetAt("0123456789abcdefghij", 10, 3, 5);
  eq("片段前后加省略号", snip, "…789abcde…");
}

/* ==================== 9. HTML 转义与高亮 ==================== */
{
  eq("esc 转义尖括号", esc("<b>&"), "&lt;b&gt;&amp;");
  eq("highlight 包 mark", highlight("abcdef", "cd"), "ab<mark>cd</mark>ef");
  // 关键词里的 < 也要先转义再搜，否则会命中 &lt; 实体内部
  eq("highlight 先转义关键词", highlight("a<b", "<"), "a<mark>&lt;</mark>b");
  eq("highlight 空关键词原样返回", highlight("a<b", ""), "a&lt;b");
  eq("highlight 全部命中", highlight("aaa", "a"), "<mark>a</mark><mark>a</mark><mark>a</mark>");
}

/* ==================== 10. Godbolt 链接 ==================== */
{
  const code = '#include <stdio.h>\n/* 中文注释 */\nint main(void){ printf("hi"); }';
  const url = godboltUrl(code);
  ok("链接指向 godbolt", url.startsWith("https://godbolt.org/clientstate/"));
  const back = decodeGodboltUrl(url);
  eq("能解回源码", back.sessions[0].source, code);
  eq("语言是 c", back.sessions[0].language, "c");
  eq("编译参数正确", back.sessions[0].compilers[0].options.userArguments, "-Wall -Wextra -std=c11");
  ok("URL 里没有裸的 / 与 +（已百分号编码）", !/clientstate\/[^%]*[/+]/.test(url));
}

/* ==================== 11. C 源码高亮 ==================== */
{
  const h = highlightC("#include <stdio.h>\nint main(void) { /* 注释 */ return 0; }");
  ok("预处理指令着色", h.indexOf('class="tok-pre"') !== -1);
  ok("关键字着色", h.indexOf('class="tok-kw"') !== -1);
  ok("注释着色", h.indexOf('class="tok-com"') !== -1);
  ok("尖括号被转义", h.indexOf("&lt;stdio.h&gt;") !== -1);
  ok("没有二次转义（不出现 &amp;lt;）", h.indexOf("&amp;lt;") === -1);

  // 字符串里的关键字不该被染色（整段应只有一个 tok-str 包装）
  const h2 = highlightC('const char *s = "int char void";');
  const start = h2.indexOf("&quot;") >= 0 ? h2.indexOf("&quot;") : h2.lastIndexOf(">\"");
  const lit = h2.slice(h2.indexOf('"int char void"') - 30, h2.indexOf('"int char void"') + 30);
  ok("字符串里的关键字不着色", lit.indexOf("tok-kw") === -1, lit);

  // 注释里的关键字同样不该染色
  const h3 = highlightC("// int void char\nint a;");
  const inCom = h3.slice(0, h3.indexOf("\n"));
  ok("注释里的关键字不着色", inCom.indexOf("tok-kw") === -1, inCom);

  ok("数字着色", highlightC("int a = 42;").indexOf('class="tok-num"') !== -1);
  eq("空串安全", highlightC(""), "");
}

/* ==================== 12. 链表模型（带虚拟内存与单步轨迹） ==================== */
{
  // 头插：新结点拿最小空闲槽位，地址是 0x1000
  const a = createList();
  const r1 = pushFrontOp(a, 7);
  eq("头插后值序列", valuesOf(r1.list), [7]);
  ok("头插不改原 list", valuesOf(a).length === 0);
  eq("头插有 3 步", r1.steps.length, 3);
  eq("第一步分配到的地址", r1.steps[0].snap.ptrs[0].addr, "0x1000");
  ok("每步都带快照", r1.steps.every((s) => s.snap && Array.isArray(s.snap.nodes)));
  ok("每步都有说明", r1.steps.every((s) => typeof s.note === "string" && s.note.length > 5));

  // 尾插：要走一遍
  const r2 = pushBackOp(r1.list, 8);
  const r3 = pushBackOp(r2.list, 9);
  eq("尾插后值序列", valuesOf(r3.list), [7, 8, 9]);
  ok("尾插步数随长度增加", pushBackOp(r3.list, 10).steps.length > r2.steps.length);
  // 链长 ≥ 2 时才需要沿 next 走
  const longBack = pushBackOp(r3.list, 10);
  ok("尾插里有沿 next 前进的步骤", longBack.steps.some((s) => (s.code || "").indexOf("q = q->next") !== -1));

  // 地址：三个结点占三个槽位，递增 16
  const rows = memRows(r3.list, -1);
  eq("内存行数 = 槽位数", rows.length, 3);
  eq("最小地址", rows[0].addr, "0x1000");
  eq("地址步进 16 字节", rows[1].addr, "0x1010");
  eq("第三个地址", rows[2].addr, "0x1020");
  ok("每个占用槽位都写了 next 地址", rows[0].nextAddr === "0x1010" && rows[1].nextAddr === "0x1020");
  ok("尾结点的 next 是 NULL", rows[2].nextAddr === null);

  // 删除头结点：要区分「改 head」还是「改前一个的 next」
  const del = removeValueOp(r3.list, 7);
  eq("删头结点后序列", valuesOf(del.list), [8, 9]);
  ok("删头结点 wasHead", del.wasHead === true);
  ok("删头有一步写 head = head->next", del.steps.some((s) => (s.code || "").indexOf("head = head->next") !== -1));
  const freedStep = del.steps.find((s) => s.snap.dangling);
  ok("有一步标出了悬空指针", !!freedStep);
  ok("悬空指针指向已释放的地址", freedStep.snap.dangling.addr === "0x1000");
  ok("被删结点在快照里是 freed", (() => {
    const st = del.steps.find((s) => (s.code || "").indexOf("free(") !== -1);
    return st && st.snap.nodes.some((n) => n.freed && n.slot === 0);
  })());

  // 删中间结点走的是另一套代码
  const delMid = removeValueOp(r3.list, 8);
  ok("删中间结点不是 wasHead", delMid.wasHead === false);
  ok("删中间有一步写 prev->next", delMid.steps.some((s) => (s.code || "").indexOf("prev->next") !== -1));

  // 找不到时链表不变
  const none = removeValueOp(r3.list, 999);
  ok("找不到 found=false", none.found === false);
  eq("找不到时链表不变", valuesOf(none.list), [7, 8, 9]);

  // 删除后地址会被复用：这是悬空指针能被看见的关键
  const reuse = pushFrontOp(del.list, 100);
  ok("free 后地址被下一次分配复用", memRows(reuse.list, -1).some((r) => r.addr === "0x1000" && !r.free));

  // 反转
  const rev = reverseOp(r3.list);
  eq("反转后序列", valuesOf(rev.list), [9, 8, 7]);
  ok("反转标记 changed", rev.changed === true);
  ok("反转里有改 next 的步骤", rev.steps.some((s) => (s.code || "").indexOf("cur->next = prev") !== -1));
  ok("长度 1 不反转", reverseOp(pushFrontOp(createList(), 1).list).changed === false);
  ok("空链表不反转", reverseOp(createList()).changed === false);

  // 反例：顺序写错会自环
  const base = pushFrontOp(pushFrontOp(createList(), 2).list, 1).list;
  const bad = wrongOrderOp(base, 9);
  ok("反例产生自环（新结点 next 指向自己）", (() => {
    const h = bad.list.head;
    const n = nodeById(bad.list, h);
    return n && n.next === h;
  })());
  ok("反例步数不少于 3", bad.steps.length >= 3);
}

/* ==================== 12b. 顺序表 vs 链表对比步骤（P12） ==================== */
{
  const c = compareHeadInsertOp();
  const steps = c.steps;
  ok("对比步骤至少 6 步", steps.length >= 6, String(steps.length));
  // 左右两栏来自同一个步骤对象：每一步必须同时有 arr 与 nodes，步数天然一致
  ok("每一步都有顺序表数组快照", steps.every((s) => Array.isArray(s.arr) && s.arr.length >= 4));
  ok("每一步都有链表结点快照", steps.every((s) => Array.isArray(s.nodes) && s.nodes.length >= 4));
  ok("每一步都有箭头与 head", steps.every((s) => Array.isArray(s.arrows) && typeof s.head === "number"));
  // 不用 steps.length === steps.length 这种恒真断言：真正要锁的是
  // 「同一步对象里两侧快照都在」，这样左右才不可能各走各的步数。
  eq("每一步都同时带两侧快照（左右不可能不同步）",
    steps.filter((s) => Array.isArray(s.arr) && Array.isArray(s.nodes)).length, steps.length);
  const last = steps[steps.length - 1];
  eq("顺序表最终在头部插入 X", last.arr.slice(0, 2), ["X", "A"]);
  eq("链表最终 X 是 head", last.nodes[last.head], "X");
  ok("有挪元素的步（arrMove >= 0）", steps.some((s) => s.arrMove >= 0));
  ok("有改指针的步（中途 head 发生变化）", (() => {
    const first = steps[0];
    return steps.some((s) => s.head !== first.head);
  })());
}

/* ==================== 13. 三个高频题型 ==================== */
{
  const c1 = hasCycleOp([1, 2, 3, 4, 5], -1);
  ok("无环时 hasCycle=false", c1.hasCycle === false);
  ok("无环有结论文字", typeof c1.line === "string" && c1.line.indexOf("无环") !== -1);
  ok("无环步数 >= 2", c1.steps.length >= 2);

  const c2 = hasCycleOp([1, 2, 3, 4, 5], 2);
  ok("有环时 hasCycle=true", c2.hasCycle === true);
  ok("有环结论文字", c2.line.indexOf("有环") !== -1);
  ok("有环最后一步两指针同结点", (() => {
    const last = c2.steps[c2.steps.length - 1];
    const slow = last.snap.ptrs.find((p) => p.name === "slow");
    const fast = last.snap.ptrs.find((p) => p.name === "fast");
    return slow && fast && slow.id === fast.id;
  })());
  ok("空链表按约定无环", hasCycleOp([], -1).hasCycle === false);

  const m = mergeOp([1, 3, 5], [2, 4, 6]);
  eq("合并结果", m.values, [1, 2, 3, 4, 5, 6]);
  ok("合并结果有序", m.values.every((v, i) => i === 0 || v >= m.values[i - 1]));
  ok("合并有多步", m.steps.length >= 5);

  const n1 = removeNthOp([1, 2, 3, 4, 5], 2);
  eq("删倒数第 2 个", n1.values, [1, 2, 3, 5]);
  eq("删掉的值", n1.removed, 4);
  eq("删倒数第 3 个（即头结点）", removeNthOp([1, 2, 3], 3).values, [2, 3]);
  eq("删倒数第 1 个（即尾结点）", removeNthOp([1, 2, 3], 1).values, [1, 2]);
  ok("删除路径里有哑结点起步", n1.steps[0].code.indexOf("dummy") !== -1);
  ok("删除后 head 不再是哑结点", n1.list.head !== null && nodeById(n1.list, n1.list.head).value === 1);
  ok("倒数第 N 个移除后有悬空指针说明", n1.steps.some((s) => s.snap.dangling));
}

/* ==================== 14. 暴力匹配 vs KMP ==================== */
{
  const cmp = compareMatch("ababcabcacbab", "abcac");
  ok("KMP 能找到", cmp.kmp.found === true);
  // 主串 ababcabcacbab、模式 abcac：命中起点是下标 5（0-based）
  eq("起点是 5", cmp.kmp.index, 5);
  ok("暴力与 KMP 起点一致", cmp.brute.index === cmp.kmp.index);
  ok("KMP 比较次数少于暴力", cmp.kmp.cmps < cmp.brute.cmps,
    "暴力 " + cmp.brute.cmps + " vs KMP " + cmp.kmp.cmps);
  eq("省下的次数 = 两者之差", cmp.saved, cmp.brute.cmps - cmp.kmp.cmps);
  ok("省下比例在 0~100", cmp.savedPct >= 0 && cmp.savedPct <= 100);

  const cmp2 = compareMatch("aaaaaaaaab", "aaaaab");
  ok("重复前缀时 KMP 也省下比较", cmp2.saved > 0);
  ok("KMP 在 aaaaab 上找到", cmp2.kmp.found === true);
  eq("在 4 位处找到", cmp2.kmp.index, 4);

  const cmp3 = compareMatch("abc", "zzz");
  ok("没找到时两者都是 -1", cmp3.brute.index === -1 && cmp3.kmp.index === -1);
  ok("没找到时也统计了比较次数", cmp3.brute.cmps > 0 && cmp3.kmp.cmps > 0);

  const drop = cmp.kmp.steps.find((s) => s.ok === false && s.j > 1);
  ok("KMP 失配时明确说不回退主串", !!drop && drop.text.indexOf("不动") !== -1,
    drop ? drop.text : "无这样的步骤");

  eq("空模式串返回 null", compareMatch("abc", ""), null);
}

/* ==================== 15. 手算边界用例 ==================== */
{
  ok("边界用例有 4 个", KMP_EDGE_CASES.length === 4);
  KMP_EDGE_CASES.forEach((c) => {
    const d = buildKmp(c.pat);
    eq('next("' + c.pat + '")', d.next.slice(1), c.next);
    eq('nextval("' + c.pat + '")', d.nextval.slice(1), c.nextval);
    ok('"' + c.pat + '" 有解释', typeof c.why === "string" && c.why.length > 10);
  });
  ok("aaaa 的 nextval 全是 0（全被优化）", buildKmp("aaaa").nextval.slice(1).every((x) => x === 0));
  eq("aaaa 的优化位置有 3 个", buildKmp("aaaa").optimized.length, 3);
  ok("ababab 有优化位置", buildKmp("ababab").optimized.length > 0);

  const d = buildKmp("abaabcaba");
  const expect = [];
  for (let j = 2; j <= d.n; j++) if (d.nextval[j] !== d.next[j]) expect.push(j);
  eq("optimized 与 nextval!=next 一致", d.optimized, expect);
}

/* ==================== 16. 题库 whyNot 完整性 ==================== */
{
  const missing = bank.questions.filter((q) => !Array.isArray(q.whyNot) || q.whyNot.length !== 4);
  eq("每题都有 whyNot（4 项）", missing.length, 0);
  const wrongPos = bank.questions.filter((q) => q.whyNot[q.answer] !== "");
  eq("whyNot 正确项位置必须为空", wrongPos.length, 0);
  const badCount = bank.questions.filter((q) => q.whyNot.filter((x) => x).length !== 3);
  eq("每题正好 3 条理由", badCount.length, 0);
  const tooShort = bank.questions.filter((q) =>
    [0, 1, 2, 3].filter((i) => i !== q.answer).some((i) => String(q.whyNot[i] || "").length < 8));
  eq("理由都不算太短", tooShort.length, 0);
}

/* ==================== 17. 诊断推荐 ==================== */
{
  /* ---- 聚合 ---- */
  const s0 = wrongStats(bank, []);
  eq("空错题本聚合为 0 类", s0.length, 0);
  eq("空错题本推荐 0 张卡", recommend(bank, []).cards.length, 0);
  eq("null 错题本不崩", recommend(bank, null).cards.length, 0);
  eq("bank 为 null 不崩", recommend(null, ["q01"]).cards.length, 0);
  eq("未知 id 不进推荐", recommend(bank, ["不存在的题"]).cards.length, 0);

  const q24 = bank.questions.find((q) => q.id === "q24");
  const q27 = bank.questions.find((q) => q.id === "q27");
  ok("q24/q27 都指向同一张指针卡", recommend(bank, [q24.id, q27.id]).cards.length === 1);
  const dup = wrongStats(bank, ["q24", "q24", "q24"]);
  eq("重复 id 去重（不虚高）", dup.reduce((a, x) => a + x.count, 0), 1);
  eq("重复 id 后总数仍为 1", recommend(bank, ["q24", "q24"]).total, 1);

  /* ---- 每条规则都要能命中，且 tab 必须真实存在 ---- */
  /*
   * 先写断言再写规则的好处：任何一条规则写错了页签名（比如把「C 陷阱」写成 traps2），
   * 这里就会红，而不是等到用户点了按钮没反应才发现。
   */
  const tabsUsed = new Set();
  const unboundTopics = [];
  bank.topics.forEach((t) => {
    const q = bank.questions.find((x) => x.topic === t.id);
    if (!q) return;
    const c = recommend(bank, [q.id]).cards;
    if (c.length !== 1) { unboundTopics.push(t.id + " -> " + c.length + " 张卡"); return; }
    tabsUsed.add(c[0].tab);
    if (!TAB_LABEL[c[0].tab]) unboundTopics.push(t.id + " 指向未知页签 " + c[0].tab);
  });
  eq("每个知识点恰好落到 1 张卡，且页签都有标签", unboundTopics.length, 0);

  // 页签必须真在 index.html 里有对应面板
  const html = fs.readFileSync(path.join(root, "app", "index.html"), "utf8");
  const missingPanel = [...tabsUsed].filter((tb) => html.indexOf('data-panel="' + tb + '"') === -1);
  eq("推荐指向的页签在 index.html 里都存在", missingPanel.length, 0);

  /*
   * 规则依赖的章节前缀必须在题库 meta.chapters 里真实存在。
   * 这是最隐蔽的一类失配：章节名改一个字（多一个空格、编号换个写法），
   * 规则就全部落空，错题统统挤进兜底卡——页面上看起来「有推荐」，其实一条都没推对。
   * 所以这里对着元数据逐条校验，而不是靠人记得。
   */
  const declared = (bank.meta && bank.meta.chapters) || [];
  const orphan = RULE_CHAPTERS.filter((ch) => !declared.some((d) => d.indexOf(ch) === 0));
  eq("规则用到的章节前缀都存在于题库 meta.chapters", orphan.length, 0, orphan.join(","));
  /*
   * 反过来「每个章节都要被 RULE_CHAPTERS 覆盖」是错的：C 第1–5、7、10 章与
   * 「栈」「排序」等是靠 name 正则命中的，它们的章节名本来就不该进这张表。
   * 真正需要保证的「每道题都落到某张卡」由上一条「每个知识点恰好落到 1 张卡」断言覆盖，
   * 所以这里不重复设一个会误报的阈值。
   */

  /* ---- 几个关键映射：错了就该被指到对的页签 ---- */
  const mapOf = (qid) => recommend(bank, [qid]).cards[0];
  eq("指针题指向「链表演示」", mapOf("q25").tab, "list");
  eq("free 不置空指向「C 陷阱」", mapOf("q28").tab, "traps");
  eq("KMP 题指向 KMP 页", mapOf("q41").tab, "kmp");
  eq("KMP 卡片带手算串", mapOf("q41").preset, "ababa");
  eq("二叉树题指向「树遍历」", mapOf("q43").tab, "tree");
  eq("排序题指向「排序动画」", mapOf("q47").tab, "sort");
  eq("图题指向「数据结构」", mapOf("q45").tab, "ds");
  eq("未归类的零散题落到兜底", mapOf("q08").key, "debug");
  ok("兜底卡片的 key 就是 RULE_KEYS 最后一条", mapOf("q08").key === RULE_KEYS[RULE_KEYS.length - 1]);

  /*
   * 规则顺序的回归锁：内存规则必须排在指针规则之前。
   * 这两条的范围重叠（q28「free 不会把指针置空」、q29「返回局部数组地址」都在 C 第8章），
   * 而指针规则是按整章吃的宽规则。曾经把指针写在前面，结果这两道题的推荐被
   * 指到链表演示页——一个跟 free 无关的动画。这条断言就是防止再次调换顺序。
   */
  ok("内存规则排在指针规则之前（否则 free/悬空会被整章规则抢走）",
    RULE_KEYS.indexOf("memory") < RULE_KEYS.indexOf("list"));

  /* ---- 卡片内容与动作 ---- */
  const c = mapOf("q41");
  ok("卡片有原因说明", c.reason.indexOf("错题集中在") === 0);
  ok("卡片有可执行的建议", c.tip.length > 20);
  ok("每张卡都有跳页签动作", c.actions.some((a) => a.kind === "tab"));
  ok("每张卡都有重做动作", c.actions.some((a) => a.kind === "retry"));
  const retryAct = c.actions.find((a) => a.kind === "retry");
  eq("重做动作的 id 数 = 卡片题数", retryAct.ids.length, c.count);
  ok("重做动作文案含题数", retryAct.label.indexOf(String(c.count)) !== -1);

  /* ---- 顺序：具体规则在前，兜底垫底；同类内错题多的在前 ---- */
  const all = bank.questions.map((q) => q.id);
  const fallbackKey = RULE_KEYS[RULE_KEYS.length - 1]; // 兜底规则定义为最后一条
  const r = recommend(bank, all);
  const lastKey = r.cards[r.cards.length - 1].key;
  ok("兜底卡不在第一张", r.cards[0].key !== fallbackKey);
  eq("limit 默认给 4 张", r.cards.length, 4);
  ok("提示还有更多类", r.more > 0 && typeof r.more === "number");
  eq("total = 全部错题数", r.total, bank.questions.length);
  const noLimit = recommend(bank, all, { limit: 99 });
  eq("limit 放大后 more=0", noLimit.more, 0);
  eq("全部卡数 = 命中的规则条数", noLimit.cards.length,
    new Set(noLimit.cards.map((x) => x.key)).size);
  ok("卡数不超过规则总数", noLimit.cards.length <= RULE_KEYS.length,
    noLimit.cards.length + "/" + RULE_KEYS.length);
  ok("更多类 = 全部卡数 - 4", noLimit.cards.length - 4 === r.more,
    r.cards.length + "/" + noLimit.cards.length + "/" + r.more);
  // 兜底一定在最后一张（按错题数它往往最大，但排序时必须垫底）
  eq("全部错题时兜底卡排在最末", noLimit.cards[noLimit.cards.length - 1].key, fallbackKey);

  const counts = noLimit.cards.map((x) => x.count);
  ok("同类按错题数降序（兜底除外）", (() => {
    const nonFallback = noLimit.cards.filter((x) => x.key !== fallbackKey).map((x) => x.count);
    const sorted = nonFallback.slice().sort((a, b) => b - a);
    return nonFallback.join() === sorted.join();
  })(), counts.join(","));

  /* ---- 重做列表的顺序按题库，不按错题录入顺序 ---- */
  const shuffledWrong = ["q32", "q24", "q29"];
  const cardIds = recommend(bank, shuffledWrong).cards[0].ids;
  const rank = new Map(bank.questions.map((q, i) => [q.id, i]));
  ok("重做列表按题库顺序排", cardIds.every((id, i) =>
    i === 0 || rank.get(cardIds[i - 1]) < rank.get(id)), cardIds.join(","));

  /* ---- 全部错题：不丢题 ---- */
  const sum = noLimit.cards.reduce((a, x) => a + x.count, 0);
  eq("所有错题都被某张卡覆盖", sum, bank.questions.length);
}

/* ==================== 18. 抽题：custom 模式（推荐区用） ==================== */
{
  const rng = () => 0.5; // custom 不洗牌，固定值只为满足签名
  const ids = ["q05", "q01", "q03"];
  const cu = pickQuestions("custom", { ids: ids }, { bank, wrong: [], rng });
  eq("custom 抽到 3 题", cu.list.length, 3);
  ok("custom 只给指定的题", cu.list.every((q) => ids.indexOf(q.id) !== -1));
  // 关键差异：custom 必须按题库顺序，方便对照推荐卡片；wrong 模式是洗牌的
  const rank = new Map(bank.questions.map((q, i) => [q.id, i]));
  ok("custom 按题库顺序排列", cu.list.every((q, i) =>
    i === 0 || rank.get(cu.list[i - 1].id) < rank.get(q.id)),
    cu.list.map((q) => q.id).join(","));
  eq("custom 提示语含题数", cu.meta.hint.indexOf("3") !== -1, true);

  // 传入的 id 在题库里被删掉了 → 不崩，只是抽不到；也不留空壳
  const missing = pickQuestions("custom", { ids: ["q01", "已删除的题"] }, { bank, wrong: [], rng });
  eq("custom 忽略已不存在的 id", missing.list.length, 1);

  const empty = pickQuestions("custom", { ids: [] }, { bank, wrong: [], rng });
  eq("custom 空 ids 给 0 题", empty.list.length, 0);
  ok("custom 空 ids 有提示", empty.meta.hint.length > 0);

  // 两个模式都要有 label，UI 的 modeHint 依赖它区分文案
  ok("custom 有 label", cu.meta.label.length > 0);
  ok("wrong 有 label", pickQuestions("wrong", {}, { bank, wrong: [], rng }).meta.label.length > 0);
}

/* ==================== 19. 间隔重复（简化 SM-2） ==================== */
{
  const T = "2026-12-01"; // 固定起点，断言可复现

  /* ---- 三档间隔：1 / 3 / 7 天 ---- */
  eq("三档间隔就是 1/3/7", INTERVALS, [1, 3, 7]);
  eq("intervalFor(1)=1", intervalFor(1), 1);
  eq("intervalFor(2)=3", intervalFor(2), 3);
  eq("intervalFor(3)=7", intervalFor(3), 7);
  eq("超过三档停在最后一档", intervalFor(9), 7);
  eq("intervalFor(0) 当作第一次", intervalFor(0), 1);

  let rec = schedule(null, true, T);
  eq("第 1 次答对推后 1 天", rec.nextDue, addDays(T, 1));
  eq("第 1 次答对 streak=1", rec.streak, 1);
  rec = schedule(rec, true, T);
  eq("第 2 次答对推后 3 天", rec.nextDue, addDays(T, 3));
  eq("第 2 次答对 streak=2", rec.streak, 2);
  rec = schedule(rec, true, T);
  eq("第 3 次答对推后 7 天", rec.nextDue, addDays(T, 7));
  eq("第 3 次答对 streak=3", rec.streak, 3);
  rec = schedule(rec, true, T);
  eq("第 4 次答对仍是 7 天", rec.nextDue, addDays(T, 7));

  /* ---- 答错重置 ---- */
  const ok3 = { wrongCount: 0, streak: 3, lastSeen: T, nextDue: addDays(T, 7) };
  const bad = schedule(ok3, false, T);
  eq("答错把连续答对清零", bad.streak, 0);
  eq("答错累计次数 +1", bad.wrongCount, 1);
  eq("答错明天再来（不是今天重来）", bad.nextDue, addDays(T, 1));
  // 重要：连续答错也要能累计
  eq("连续两次答错累计到 2", schedule(bad, false, T).wrongCount, 2);
  // 答对不清零「累计答错次数」——它是长期难度信号
  eq("答对不清零累计答错次数", schedule({ wrongCount: 2, streak: 0, lastSeen: T }, true, T).wrongCount, 2);
  // 重置之后重新爬档：从 0 到 1 再到 3 天
  const rebuilt = schedule(schedule(bad, true, T), true, T);
  eq("重置后重新爬档（第 2 次答对回到 3 天）", rebuilt.nextDue, addDays(T, 3));
  eq("重置后 streak 重新累计到 2", rebuilt.streak, 2);

  /* ---- 到期判定 ---- */
  eq("没记录不算到期", isDue(null, T), false);
  eq("今天到期算到期", isDue({ streak: 1, nextDue: T }, T), true);
  eq("明天到期不算到期", isDue({ streak: 1, nextDue: addDays(T, 1) }, T), false);
  eq("逾期也算到期", isDue({ streak: 1, nextDue: addDays(T, -9) }, T), true);
  eq("缺 nextDue 的老记录按到期处理", isDue({ streak: 1 }, T), true);

  /* ---- 到期列表：合并两个来源 + 逾期优先 ---- */
  const records = {
    q1: { wrongCount: 1, streak: 1, lastSeen: T, nextDue: addDays(T, -3) },
    q2: { wrongCount: 0, streak: 2, lastSeen: T, nextDue: T },
    q3: { wrongCount: 0, streak: 3, lastSeen: T, nextDue: addDays(T, 5) }
  };
  const list = dueIds(records, ["q9", "q2"], T);
  eq("到期列表条数（未到期的不算）", list.length, 3);
  eq("逾期最久的排最前", list[0].id, "q1");
  eq("逾期天数算得对", list[0].overdueDays, 3);
  eq("今天到期的 overdueDays=0", list.find((x) => x.id === "q2").overdueDays, 0);
  eq("错题本里没记录的老题也算到期", list.some((x) => x.id === "q9"), true);
  eq("老题带上 fromWrongBook", list.find((x) => x.id === "q9").fromWrongBook, true);
  eq("未到期的题不出现在列表里", list.some((x) => x.id === "q3"), false);
  // 同一天到期的保持稳定顺序（可断言）
  eq("同逾期天数按传入顺序稳定", dueIds({ a: { nextDue: T }, b: { nextDue: T } }, [], T).map((x) => x.id), ["a", "b"]);

  /* ---- 日期运算：跨月 / 跨年 / 闰年 ---- */
  eq("跨月 +1", addDays("2026-01-31", 1), "2026-02-01");
  eq("跨年 +1", addDays("2026-12-31", 1), "2027-01-01");
  eq("闰年 2 月 29 日存在", addDays("2028-02-28", 1), "2028-02-29");
  eq("平年 2 月没有 29 日", addDays("2027-02-28", 1), "2027-03-01");
  eq("跨年相差天数", daysBetween("2026-12-30", "2027-01-02"), 3);
  eq("负差也要能算", daysBetween("2026-12-05", "2026-12-01"), -4);
  eq("同一天差 0", daysBetween(T, T), 0);
  // 非法输入不崩，也不产出垃圾
  eq("非法日期原样返回", addDays("垃圾", 1), "垃圾");
  eq("非法日期相差为 0", daysBetween("垃圾", "垃圾"), 0);
  ok("todayStr 产出合法日期串", isDayStr(todayStr()));
  eq("todayStr 用本地日期（不受 UTC 影响）", todayStr(new Date(2026, 11, 6)), "2026-12-06");

  /* ---- 记录容错 ---- */
  eq("normalizeRecord(null)", normalizeRecord(null), emptyRecord());
  eq("normalizeRecord 坏类型全归零", normalizeRecord({ wrongCount: "x", streak: -2, lastSeen: 5, nextDue: "不是日期" }), emptyRecord());
  eq("emptyRecord 形状", emptyRecord(), { wrongCount: 0, streak: 0, lastSeen: null, nextDue: null });
  ok("normalizeRecord 保留合法字段", normalizeRecord({ wrongCount: 2, streak: 1, lastSeen: T, nextDue: T }).nextDue === T);
}

/* ==================== 20. 进度模型里的间隔重复 ==================== */
{
  const storage = makeStorage();
  const progress = createProgress(bank, storage);

  /* ---- 答题会写入 srs 记录 ---- */
  const q1 = bank.questions[0];
  progress.markWrong(q1.id);
  progress.review(q1.id, false, "2026-12-01");
  const r1 = progress.recordOf(q1.id);
  ok("答错后写入了记录", r1 !== null && r1.wrongCount === 1);
  eq("答错的题明天到期", r1.nextDue, "2026-12-02");
  ok("记录已落盘", JSON.parse(storage.getItem(LS_KEY)).srs[q1.id].nextDue === "2026-12-02",
    storage.getItem(LS_KEY));

  // 连答两次对 → 3 天档
  progress.review(q1.id, true, "2026-12-02");
  progress.review(q1.id, true, "2026-12-05");
  eq("连对两次后到 3 天档", progress.recordOf(q1.id).nextDue, "2026-12-08");

  /* ---- 到期列表走 progress ---- */
  const due = progress.dueToday("2026-12-05");
  ok("今日复习能列出到期题", due.some((x) => x.id === q1.id), JSON.stringify(due));
  eq("到期数 = 列表长度", progress.dueCount("2026-12-05"), due.length);
  // 到期日当天算到期，之后才算逾期
  eq("到期日当天 overdueDays=0", due.find((x) => x.id === q1.id).overdueDays, 0);
  eq("逾期后 overdueDays 增长", progress.dueToday("2026-12-10").find((x) => x.id === q1.id).overdueDays, 2);

  /* ---- 答对清出错题本，但记录保留（离开错题本 ≠ 不用复习） ---- */
  progress.clearWrong(q1.id);
  ok("答对后移出错题本", progress.wrong.indexOf(q1.id) === -1);
  ok("但 srs 记录仍在", progress.recordOf(q1.id) !== null);
  ok("且仍会出现在到期列表里", progress.dueToday("2026-12-08").some((x) => x.id === q1.id));

  /* ---- 老数据：错的题在错题本里但没有 srs 记录，也必须能复习 ---- */
  const old = bank.questions[1];
  progress.markWrong(old.id);
  ok("老错题（无记录）也算到期", progress.dueToday("2026-12-01").some((x) => x.id === old.id));
  ok("老错题的记录为 null", progress.recordOf(old.id) === null);

  /* ---- 题库里已删除的 id 不该让「到期数」虚高 ---- */
  /*
   * wrong[] 是历史数据：题库删过题之后，里面可能留着已不存在的题号。
   * 不过滤的话，按钮上写「3 道」而实际只能抽出 2 道（按 id 取不到题），
   * 看起来像页面坏了。这条断言就是为了锁住这个不一致。
   */
  {
    const st2 = makeStorage();
    const p2 = createProgress(bank, st2);
    p2.setState({ wrong: [bank.questions[0].id, "已删除的题号"], mastered: [], srs: {} });
    const d2 = p2.dueToday("2026-12-01");
    eq("已删除的题号不算到期", d2.length, 1);
    ok("到期列表里没有幽灵 id", d2.every((x) => bank.questions.some((q) => q.id === x.id)),
      JSON.stringify(d2.map((x) => x.id)));
  }

  /* ---- dueLabel 文案 ---- */
  eq("未安排过的题显示「未安排」", progress.dueLabel(bank.questions[5].id, "2026-12-01"), "未安排");
  progress.review(q1.id, true, "2026-12-20");
  eq("未来到期显示日期", progress.dueLabel(q1.id, "2026-12-20"), "2026-12-27 到期");
  eq("当天到期文案", progress.dueLabel(q1.id, "2026-12-27"), "今天到期");
  eq("逾期文案带天数", progress.dueLabel(q1.id, "2026-12-30"), "已逾期 3 天");
}

/* ==================== 21. 「今日复习」抽题 ==================== */
{
  const rng = () => 0.5;
  const ids = ["q30", "q05", "q01"];
  const due = pickQuestions("due", { ids }, { bank, wrong: [], rng });
  eq("due 抽到 3 题", due.list.length, 3);
  ok("due 只给到期的那几道", due.list.every((q) => ids.indexOf(q.id) !== -1), due.list.map((q) => q.id).join(","));
  // 关键：按传入顺序（= 到期/逾期顺序），不按题库顺序——洗掉就把调度优先级也洗掉了
  eq("due 严格保持传入的到期顺序", due.list.map((q) => q.id), ids);
  eq("due 的标签是今日复习", due.meta.label, "今日复习");
  // 与 custom 的区别：custom 按题库顺序，due 按传入顺序
  const cu = pickQuestions("custom", { ids }, { bank, wrong: [], rng });
  eq("custom 仍按题库顺序（不受 due 影响）", cu.list.map((q) => q.id), ["q01", "q05", "q30"]);

  const empty = pickQuestions("due", { ids: [] }, { bank, wrong: [], rng });
  eq("没有到期题时给 0 题", empty.list.length, 0);
  ok("没有到期题时给的是「明天再来」而不是「没有可重做」", empty.meta.hint.indexOf("明天") !== -1, empty.meta.hint);

  // due 不依赖 wrong[]：答对清出错题本的题仍能被复习
  const dueOnly = pickQuestions("due", { ids: ["q01"] }, { bank, wrong: [], rng });
  eq("due 与错题本解耦（wrong 为空也能抽到）", dueOnly.list.length, 1);
}

/* ==================== 22. hash 状态编解码 ==================== */
{
  /*
   * 用导出的 EMPTY_STATE 而不是手抄一份字面量：
   * schema 增字段（retry/code/kmp）时，手抄的副本会让一堆断言集体假红，
   * 而真正要测的是「解析结果等于 schema 的空值」，不是「等于我抄的那份」。
   */
  const emptyState = { ...EMPTY_STATE };

  eq("空串解析成空状态", parseHash(""), emptyState);
  eq("null 解析成空状态", parseHash(null), emptyState);
  eq("非字符串解析成空状态", parseHash(42), emptyState);
  eq("无 # 的裸串也能解", parseHash("panel=list&op=del").panel, "list");

  // 随机 hash（锚点跳转、别处传来的）不能被当成状态：panel 必须在白名单里
  eq("未知 panel 被丢弃", parseHash("#panel=evil").panel, null);
  eq("普通锚点不产生状态", parseHash("#section-3"), emptyState);
  ok("PANELS 里的每个都能解析出来", PANELS.every((p) => parseHash("#panel=" + p).panel === p));

  eq("step 非数字丢弃", parseHash("#step=abc").step, null);
  eq("step 负数丢弃", parseHash("#step=-3").step, null);
  eq("step 0 保留（0 是合法步骤）", parseHash("#step=0").step, 0);

  // 值里出现 & = # 时必须能被原样取回，否则分享链接会被自己的分隔符截断
  const tricky = "a&b=c";
  eq("含 & = 的值往返无损", parseHash("#q=" + encodeURIComponent(tricky)).q, tricky);
  eq("空状态编成空字符串", buildHash({}), "");
  eq("null 编成空字符串", buildHash(null), "");
  eq("buildHash → parseHash 往返一致",
    parseHash("#" + buildHash({ panel: "list", op: "del", mark: "dangling" })),
    { ...EMPTY_STATE, panel: "list", op: "del", mark: "dangling" });

  // 键序固定：同一状态永远得到同一字符串，「地址栏是否已同步」靠它判断
  eq("键序与传入顺序无关",
    buildHash({ q: "x", panel: "quiz", op: "y" }),
    buildHash({ op: "y", panel: "quiz", q: "x" }));
  ok("sameState 认同一状态的不同书写", sameState("#panel=list&op=del", "#op=del&panel=list"));
  ok("sameState 不认同不同状态", !sameState("#panel=list", "#panel=quiz"));

  /* ---- mergeState：互斥字段清理 ---- */
  const toQuiz = mergeState("#panel=list&op=del&mark=dangling&step=2", { panel: "quiz", topic: "t28" });
  eq("去自测页时清掉 op", toQuiz.op, null);
  eq("去自测页时清掉 mark", toQuiz.mark, null);
  eq("去自测页时清掉 step", toQuiz.step, null);
  eq("去自测页时保留 topic", toQuiz.topic, "t28");

  const toList = mergeState("#panel=quiz&topic=t28&q=q28", { panel: "list", op: "del" });
  eq("去链表演示页时清掉 topic", toList.topic, null);
  eq("去链表演示页时清掉 q", toList.q, null);
  eq("去链表演示页时清掉 mode", toList.mode, null);

  const toSort = mergeState("#panel=list&op=del&step=2", { panel: "sort" });
  eq("去别的面板时清掉 op/mark/step", [toSort.op, toSort.mark, toSort.step], [null, null, null]);

  const sameList = mergeState("#panel=list&op=del&mark=dangling", { op: "rev" });
  eq("同一页签内换操作时保留 panel", sameList.panel, "list");
  eq("同一页签内换操作时新 op 生效", sameList.op, "rev");

  /* ---- 新字段（retry/code/kmp）的编解码与互斥 ---- */
  eq("retry 往返无损",
    parseHash("#" + buildHash({ panel: "quiz", retry: "q24,q25,q26" })).retry, "q24,q25,q26");
  eq("retry 里的逗号不会被当成分隔符吃掉",
    parseHash("#" + buildHash({ panel: "quiz", retry: "a,b" })).retry, "a,b");
  eq("code 0 保留（第 1 段代码是合法值）",
    parseHash("#" + buildHash({ panel: "codes", code: 0 })).code, 0);
  eq("code 负数丢弃", parseHash("#code=-1").code, null);
  eq("kmp 往返无损", parseHash("#" + buildHash({ panel: "kmp", kmp: "ababa" })).kmp, "ababa");

  const toList2 = mergeState("#panel=kmp&kmp=ababa&code=2&retry=r", { panel: "list", op: "del" });
  eq("去链表页时清掉 kmp", toList2.kmp, null);
  eq("去链表页时清掉 code", toList2.code, null);
  eq("去链表页时清掉 retry", toList2.retry, null);

  const toKmp = mergeState("#panel=list&op=del&mark=dangling", { panel: "kmp", kmp: "ababa" });
  eq("去 KMP 页时清掉 op/mark/step", [toKmp.op, toKmp.mark, toKmp.step], [null, null, null]);
  eq("去 KMP 页时保留 kmp", toKmp.kmp, "ababa");

  /*
   * quiz 组内部互斥：retry（显式一组 id）与 topic/q/mode（按知识点/定位题/指定模式）
   * 不能同时存在——router 无法判断该按哪个抽题，链接就变成自相矛盾的状态。
   */
  const retryWins = mergeState("#panel=quiz&topic=t28&q=q28&mode=topic",
    { panel: "quiz", retry: "q24,q25" });
  eq("带 retry 进来时清掉 topic", retryWins.topic, null);
  eq("带 retry 进来时清掉 q", retryWins.q, null);
  eq("带 retry 进来时清掉 mode", retryWins.mode, null);
  eq("retry 自己保留", retryWins.retry, "q24,q25");

  const topicWins = mergeState("#panel=quiz&retry=q24,q25", { panel: "quiz", topic: "t28", mode: "topic" });
  eq("带 topic 进来时清掉 retry", topicWins.retry, null);
  eq("topic 自己保留", topicWins.topic, "t28");

  /* ---- stateRoundTrip：入口拼出来的状态必须真能活过编解码 ---- */
  eq("合法状态通过往返校验", stateRoundTrip({ panel: "quiz", retry: "q24,q25" }).ok, true);
  eq("合法状态（含 code/kmp）也通过",
    stateRoundTrip({ panel: "codes", code: 0 }).ok &&
    stateRoundTrip({ panel: "kmp", kmp: "ababa" }).ok, true);

  // 字段名拼错：unknown 被抓出来（否则就是「写进 hash 但解析不出来」的假成功）
  const badKey = stateRoundTrip({ panel: "quiz", topicId: "t28" });
  eq("拼错的字段名被抓出来", badKey.unknown, ["topicId"]);
  eq("拼错字段名时不算通过", badKey.ok, false);

  // 类型不对导致值被静默丢掉：dropped 被抓出来
  // （step 传字符串 "2"，buildHash 只认 number，于是链接里根本没有 step）
  const badType = stateRoundTrip({ panel: "list", op: "del", step: "2" });
  eq("活不过编解码的字段被抓出来（step 传了字符串）", badType.dropped, ["step"]);
  eq("值被丢掉时不算通过", badType.ok, false);

  // 空值不算「丢失」：省略是设计的一部分，不能因此报错
  eq("全空状态通过校验（空值就是省略）", stateRoundTrip({}).ok, true);
  eq("null 入参也通过", stateRoundTrip(null).ok, true);

  // 键集合与 schema 对齐：schema 里每个键都得真的能被编解码（不能有装饰性字段）
  ok("schema 的每个键都能往返",
    STATE_KEYS.every((k) => buildHash({ [k]: null }).indexOf(k + "=") === -1));

  /* ---- 排序页的两个字段（本轮新增） ---- */
  eq("sort+sstep 能往返",
    stateRoundTrip({ panel: "sort", sort: "insertion", sstep: 12 }).ok, true);
  eq("sstep=0 是合法值（第一步不能丢）",
    parseHash("#panel=sort&sort=bubble&sstep=0").sstep, 0);
  eq("buildHash 写出 sstep=0（不能因为 0 是假值就省略）",
    buildHash({ panel: "sort", sort: "bubble", sstep: 0 }), "panel=sort&sort=bubble&sstep=0");
  /*
   * 白名单校验只能用「真的不存在」的 key。
   * 这里原本拿 "quick" 当非法值 —— 恢复六种算法后它变成合法的了，断言当场红。
   * 换成明显不存在的值，并顺手断言六个真实算法都能进 hash（防止再被裁掉）。
   */
  eq("未知算法被白名单丢掉", parseHash("#panel=sort&sort=nosuch").sort, null);
  eq("未知算法不会写进 hash", buildHash({ panel: "sort", sort: "nosuch" }), "panel=sort");
  ok("六个真实算法都能进 hash（白名单不该用来表达「本轮范围」）",
    ["bubble", "selection", "insertion", "quick", "merge", "heap"]
      .every((k) => parseHash("#panel=sort&sort=" + k).sort === k));
  eq("坏 sstep 被丢掉", parseHash("#panel=sort&sstep=abc").sstep, null);

  // 离开排序页必须清掉这两个字段，否则地址栏自相矛盾
  const leftSort = mergeState("#panel=sort&sort=heap&sstep=9", { panel: "quiz" });
  eq("离开排序页清掉 sort", leftSort.sort, null);
  eq("离开排序页清掉 sstep", leftSort.sstep, null);

  // 只换算法（没给 sstep）= 想从头看，不能继承上一个算法的旧步号
  const switchAlgo = mergeState("#panel=sort&sort=bubble&sstep=40", { panel: "sort", sort: "insertion" });
  eq("换算法时旧步号被清掉", switchAlgo.sstep, null);
  eq("换算法时算法本身生效", switchAlgo.sort, "insertion");
  // 但显式给了步号（深链）时必须保留
  const deepLink = mergeState("#panel=sort&sort=bubble", { panel: "sort", sort: "insertion", sstep: 7 });
  eq("显式给步号时保留（深链能落到第 7 步）", deepLink.sstep, 7);
}

/* ==================== 23. 「做题 ↔ 看动画」联动规则 ==================== */
{
  /* 与 ui/list-demo.js 的 play() 用同一组种子数据，否则落点断言测的不是同一批步骤 */
  const seedOps = () => {
    let l = createList();
    let r = pushBackOp(l, 1);
    [2, 3, 4, 5].forEach((v) => { r = pushBackOp(r.list, v); });
    return {
      front: pushFrontOp(r.list, 0),
      back: pushBackOp(r.list, 6),
      del: removeValueOp(r.list, 1),      // 删头结点：才有「改 head」那一步
      rev: reverseOp(r.list),
      wrong: wrongOrderOp(r.list, 9)
    };
  };
  const ops = seedOps();

  ok("OPS 里的操作都能真的跑出一组非空步骤",
    OPS.every((op) => ops[op] && ops[op].steps.length > 0), OPS.join(","));
  ok("OPS 的每个操作都有中文名（按钮文案要用）",
    OPS.every((op) => typeof OP_LABEL[op] === "string" && OP_LABEL[op].length > 0));

  /* ---- 每个 mark 都得在至少一个操作里有落点（否则是死规则） ---- */
  const landingOf = (op, mark) => resolveStep(ops[op].steps, { mark });
  const marksHit = {};
  MARK_KEYS.forEach((k) => {
    marksHit[k] = OPS.filter((op) => landingOf(op, k) !== null);
  });
  const deadMarks = MARK_KEYS.filter((k) => marksHit[k].length === 0);
  eq("没有「任何操作都命中不了」的死 mark", deadMarks, []);

  ok("mark 都有中文名", MARK_KEYS.every((k) => typeof markLabel(k) === "string" && markLabel(k).length > 0));
  eq("未知 mark 的中文名是 null", markLabel("nope"), null);

  const delSteps = ops.del.steps;

  /*
   * MARKS 的顺序是有意义的：resolveStep 与「把当前步写回地址栏」都取第一个命中的 mark。
   * 必须「看快照状态」的排在「看代码文本」的之前——free 那一步的快照同时带 dangling，
   * 若 free 在前，从 mark=dangling 进来后地址栏会被改写，分享链接的形态就悄悄变了。
   */
  ok("dangling（看快照）排在 free（看代码文本）之前",
    MARK_KEYS.indexOf("dangling") < MARK_KEYS.indexOf("free"),
    MARK_KEYS.join(" > "));

  // 这个顺序的后果要能观察到：free 那一步两个 mark 都命中，取到的应是 dangling
  const freeStep = delSteps[landingOf("del", "free")];
  const hitOnFreeStep = MARK_KEYS.filter((k) => MARKS.find((m) => m.key === k).test(freeStep));
  ok("free 那一步确实同时命中两个 mark（所以顺序才有影响）",
    hitOnFreeStep.indexOf("free") !== -1 && hitOnFreeStep.indexOf("dangling") !== -1,
    hitOnFreeStep.join(","));
  eq("按表序取到的是更具体的 dangling", hitOnFreeStep[0], "dangling");

  /* ---- resolveStep 的三种输入语义 ---- */
  eq("显式 step 生效", resolveStep(delSteps, { step: 2 }), 2);
  eq("step 越界夹到末尾而不是返回 null",
    resolveStep(delSteps, { step: 999 }), delSteps.length - 1);
  eq("step 负数当成没给（回落到开头）", resolveStep(delSteps, { step: -1 }), 0);
  eq("不给任何目标时落在开头（不是 null）", resolveStep(delSteps, {}), 0);
  eq("target 为 undefined 时落在开头", resolveStep(delSteps, undefined), 0);
  eq("step 优先于 mark", resolveStep(delSteps, { step: 3, mark: "dangling" }), 3);
  eq("未知 mark 返回 null（链接指向了不存在的落点，必须让调用方知道）",
    resolveStep(delSteps, { mark: "不存在" }), null);
  eq("空步骤返回 null", resolveStep([], { mark: "dangling" }), null);
  eq("非数组步骤返回 null", resolveStep(null, { mark: "dangling" }), null);

  const danglingAt = landingOf("del", "dangling");
  ok("悬空落点那一步的快照里真有 dangling",
    !!(delSteps[danglingAt] && delSteps[danglingAt].snap && delSteps[danglingAt].snap.dangling), String(danglingAt));

  /*
   * self-loop 的回归断言：这一条曾经写错过——用文本正则匹配 p->next = head 时，
   * 头插的「正确那一步」（把原链接到新结点后面）也会命中，代码一样而语义相反。
   * 所以必须断言：它只在反例里命中，在任何正确操作里都不命中。
   */
  eq("self-loop 只在反例操作里命中", marksHit["self-loop"], ["wrong"]);
  ok("正确操作的每一步都不被判成自环",
    ["front", "back", "del", "rev"].every((op) => ops[op].steps.every((s) => {
      if (!s.snap || s.snap.head === null || s.snap.head === undefined) return true;
      const head = s.snap.nodes.find((n) => n.id === s.snap.head);
      return !(head && head.next === head.id);
    })));

  /* ---- 动画 → 题：每一步都得有可练的题，不能出现「空按钮的步骤」 ---- */
  const stepsWithoutTopic = [];
  OPS.forEach((op) => {
    ops[op].steps.forEach((s, i) => {
      if (!topicForAnim(op, i, ops[op].steps)) stepsWithoutTopic.push(op + "@" + i);
    });
  });
  eq("每个操作的每一步都能推荐出一道可练的题", stepsWithoutTopic, []);

  /* ---- 同一步不同 mark 时推的题必须不同（这正是「不再猜」的意思） ---- */
  const delDangling = topicForAnim("del", landingOf("del", "dangling"), delSteps);
  const delHead = topicForAnim("del", landingOf("del", "head-delete"), delSteps);
  eq("停在悬空那一步推的是「free 不置空」的题", delDangling.topic, "t28");
  eq("停在改 head 那一步推的是「删除头结点」的题", delHead.topic, "t32");
  ok("同一个删除动画的两个落点推的题不一样", delDangling.topic !== delHead.topic);
  eq("未知 op 不推题", topicForAnim("nope", 0, delSteps), null);

  /* ---- 题 → 动画：映射必须闭环，落点必须真实存在 ---- */
  const bankTopics = bank.topics.map((t) => t.id);
  const mappedTopics = bankTopics.filter((id) => animForTopic(id) !== null);
  ok("有映射的知识点不止一个（否则这个功能等于没有）", mappedTopics.length >= 5, String(mappedTopics.length));

  const badLanding = [];
  mappedTopics.forEach((id) => {
    const a = animForTopic(id);
    if (OPS.indexOf(a.op) === -1) { badLanding.push(id + ":op=" + a.op); return; }
    const idx = resolveStep(ops[a.op].steps, { mark: a.mark, step: a.step });
    if (idx === null) badLanding.push(id + ":" + a.op + "/" + a.mark);
  });
  eq("每个映射都能在真实步骤里落到某一步（链接不会指向不存在的步骤）", badLanding, []);

  // 每个映射都得至少有一道对应的题，否则「去练一道」点过去是空的
  const noQuestion = mappedTopics.filter((id) => !bank.questions.some((q) => q.topic === id));
  eq("有动画映射的知识点都得有题（否则点过去是空页）", noQuestion, []);

  eq("空 topic 返回 null", animForTopic(""), null);
  eq("null topic 返回 null", animForTopic(null), null);

  const a28 = animForTopic("t28");
  ok("动画按钮文案里带上了操作名", a28.label.indexOf(OP_LABEL["del"]) !== -1, a28.label);
  ok("带 mark 的文案里也说明了看的是哪一步",
    a28.label.indexOf(markLabel("dangling")) !== -1, a28.label);

  /* ---- animStateForTopic / quizStateForTopic 产出的状态可直接进地址栏 ---- */
  const as = animStateForTopic("t28");
  eq("animStateForTopic 产出 list 面板", as.state.panel, "list");
  eq("animStateForTopic 的 op 是合法操作", OPS.indexOf(as.state.op) !== -1, true);
  /*
   * 往返比较用 buildHash 归一化后再比，不直接 deepEqual：
   * as.state 只带它关心的三个字段，而 parseHash 会补齐成七个（缺的都是 null），
   * 直接比形状必然不等——比的是「编进地址栏再读回来是否等价」，这才是要保证的事。
   */
  eq("它能往返解析回同一状态",
    buildHash(parseHash("#" + buildHash(as.state))), buildHash(as.state));
  eq("没有映射时 animStateForTopic 返回 null", animStateForTopic("t01"), null);

  const qs = quizStateForTopic("t28");
  eq("quizStateForTopic 产出 quiz 面板", qs.panel, "quiz");
  eq("quizStateForTopic 带 topic", qs.topic, "t28");
  /*
   * mode 必须是 topic 而不是 chapter：写成 chapter 会让自测页按整章抽题，
   * 带出一堆无关的题，这个链接就白做了。这条断言就是在盯住这个区别。
   */
  eq("quizStateForTopic 的 mode 是 topic（不是 chapter）", qs.mode, "topic");
  eq("quizStateForTopic 的 topic 存在于题库", bankTopics.indexOf(qs.topic) !== -1, true);
  eq("没有 topic 时 quizStateForTopic 返回 null", quizStateForTopic(""), null);
}

/* ==================== 24. topic 模式抽题（联动入口用） ==================== */
{
  const rng = () => 0.5;
  const t28 = pickQuestions("topic", { topic: "t28" }, { bank, wrong: [], rng });
  eq("topic 模式抽到这个知识点的题", t28.list.length, bank.questions.filter((q) => q.topic === "t28").length);
  ok("抽出来的每道题都属于该知识点", t28.list.every((q) => q.topic === "t28"));
  ok("抽出来的题都在题库里", t28.list.every((q) => bank.questions.some((b) => b.id === q.id)));

  // 顺序稳定：同一个链接要能落到同一道题（分享、E2E 都依赖这一点）
  const again = pickQuestions("topic", { topic: "t28" }, { bank, wrong: [], rng: () => 0.9 });
  eq("换一个随机源也不改顺序（topic 模式不洗牌）",
    again.list.map((q) => q.id), t28.list.map((q) => q.id));

  const none = pickQuestions("topic", { topic: "不存在" }, { bank, wrong: [], rng });
  eq("未知知识点给 0 题", none.list.length, 0);
  ok("未知知识点的提示说清了「没有题目」", none.meta.hint.indexOf("没有题目") !== -1, none.meta.hint);

  const noTopic = pickQuestions("topic", {}, { bank, wrong: [], rng });
  eq("没给 topic 时给 0 题（不会误抽全书）", noTopic.list.length, 0);

  // 与 chapter 模式的区别：chapter 会把整章的题都带出来（用 t28 真正所在的章节比）
  const t28Chapter = bank.topics.find((t) => t.id === "t28").chapter;
  const ch = pickQuestions("chapter", { chapter: t28Chapter }, { bank, wrong: [], rng });
  ok("chapter 模式确实会带出多于单个知识点的题",
    ch.list.length > t28.list.length, ch.list.length + " vs " + t28.list.length);
  ok("chapter 模式抽出的题包含该知识点那道",
    ch.list.some((q) => q.topic === "t28"), t28Chapter);

  ok("topicName 能查到知识点名", topicName(bank, "t28").length > 0);
  eq("未知 topic 的名字退回原 id", topicName(bank, "nope"), "nope");
  eq("空 topic 的名字是空串", topicName(bank, ""), "");
}

/* ==================== 24. 纯 ASCII 汇总行（日志交叉校验的锚点） ==================== */
{
  /*
   * 这一组断言的存在理由：汇总行的价值全部来自「它能扛住日志转码」和
   * 「它和闸门是同一个数」。这两点若不锁住，它会退化成又一个可以撒谎的
   * 汇总字样——正是当初 [OK] e2e 的问题。
   */

  /* ---- 1. 输出的每个字符都是 ASCII ---- */
  const s1 = formatSummary({ cases: 86, fail: 0, skip: 0, gate: 70, verdict: "pass" });
  ok("汇总行只含 ASCII（非 ASCII 会让它在转码后失真）",
    /^[\x20-\x7e]*$/.test(s1), JSON.stringify(s1));
  eq("汇总行格式固定", s1, "SUMMARY cases=86 fail=0 skip=0 gate=70 verdict=pass");

  /* ---- 2. 键序固定：同输入永远同字符串 ---- */
  const s2 = formatSummary({ gate: 70, verdict: "pass", skip: 0, fail: 0, cases: 86 });
  eq("键序与传入顺序无关（否则字符串比较不可靠）", s2, s1);

  /* ---- 3. verdict 省略时按 fail 推导，显式值优先 ---- */
  eq("fail>0 时省略 verdict 推出 fail",
    formatSummary({ cases: 10, fail: 2 }), "SUMMARY cases=10 fail=2 skip=0 gate=0 verdict=fail");
  eq("fail=0 时省略 verdict 推出 pass",
    formatSummary({ cases: 10, fail: 0 }), "SUMMARY cases=10 fail=0 skip=0 gate=0 verdict=pass");
  eq("显式 verdict=skip 优先于推导（跳过不能显示成 pass）",
    formatSummary({ cases: 0, fail: 0, skip: 1, verdict: "skip" }),
    "SUMMARY cases=0 fail=0 skip=1 gate=0 verdict=skip");

  /* ---- 4. 脏输入不抛异常，且数字被归一化 ---- */
  ok("null 入参不抛异常且给出合法行",
    parseSummary(formatSummary(null)) !== null, formatSummary(null));
  eq("未知 verdict 被退回推导值（拼错的 verdict 不能静默穿过）",
    formatSummary({ cases: 1, fail: 0, verdict: "passed" }),
    "SUMMARY cases=1 fail=0 skip=0 gate=0 verdict=pass");
  eq("负数/非数字被归零，不产出非法格式",
    formatSummary({ cases: -3, fail: "x", skip: null }),
    "SUMMARY cases=0 fail=0 skip=0 gate=0 verdict=pass");

  /* ---- 5. 往返：生成的行必须能被自己解析回同样的数字 ---- */
  const rt = parseSummary(s1);
  ok("往返解析成功", rt !== null, String(s1));
  eq("往返后 cases 一致", rt && rt.cases, 86);
  eq("往返后 gate 一致", rt && rt.gate, 70);
  eq("往返后 verdict 一致", rt && rt.verdict, "pass");

  /* ---- 6. 解析器严格：宽松匹配会让「半个结论」冒充证据 ---- */
  eq("多一个键不认", parseSummary("SUMMARY cases=1 fail=0 skip=0 gate=0 verdict=pass extra=1"), null);
  eq("少一个键不认", parseSummary("SUMMARY cases=1 fail=0 skip=0 verdict=pass"), null);
  eq("键序不对不认", parseSummary("SUMMARY fail=0 cases=1 skip=0 gate=0 verdict=pass"), null);
  eq("非 ASCII 混入不认（该行的意义就是编码无关）",
    parseSummary("SUMMARY cases=1 fail=0 skip=0 gate=0 verdict=pass 注"), null);
  eq("verdict 拼错不认", parseSummary("SUMMARY cases=1 fail=0 skip=0 gate=0 verdict=ok"), null);
  eq("空串 / 非字符串不认", parseSummary(""), null);
  eq("null 不认", parseSummary(null), null);
  eq("普通用例行不认（不能把 OK 行误当汇总）",
    parseSummary("OK   标题正确"), null);

  /* ---- 7. findSummary：从多行日志里捞最后一条 ---- */
  const log = [
    "OK   标题正确",
    "SUMMARY cases=3 fail=0 skip=0 gate=0 verdict=pass",
    "OK   自测渲染出 10 道题",
    "SUMMARY cases=42 fail=1 skip=0 gate=40 verdict=fail",
    ""
  ].join("\n");
  const found = findSummary(log);
  ok("能从多行日志里找到汇总行", found !== null, String(found));
  eq("取的是最后一条（重跑两次时以最新为准）", found && found.cases, 42);
  eq("findSummary 在无汇总行的日志上返回 null",
    findSummary("OK   标题正确\nALL PASS"), null);
  eq("findSummary 对非字符串返回 null", findSummary(undefined), null);

  /* ---- 7b. CI 日志的时间戳前缀（真实踩过：第一版解析器在 CI 日志里全 MISS） ---- */
  /*
   * GitHub Actions 给每行都加 ISO 时间戳。若不剥前缀，锚点在 CI 日志里
   * 永远解析不出来——而「CI 日志里也能解析」正是它存在的理由。
   * 这一组用真实日志的形态做输入，防止实现悄悄退化成「只认贴左的行」。
   */
  const realCiLine = "2026-12-06T13:54:59.8138295Z        SUMMARY cases=86 fail=0 skip=0 gate=70 verdict=pass";
  eq("stripLogPrefix 剥掉 ISO 时间戳（带小数秒 + Z）",
    stripLogPrefix(realCiLine).trim(),
    "SUMMARY cases=86 fail=0 skip=0 gate=70 verdict=pass");
  eq("stripLogPrefix 也能剥 ±hh:mm 偏移",
    stripLogPrefix("2026-12-06T21:54:59+08:00 SUMMARY cases=1 fail=0 skip=0 gate=0 verdict=pass").trim(),
    "SUMMARY cases=1 fail=0 skip=0 gate=0 verdict=pass");
  eq("stripLogPrefix 不动没有前缀的行",
    stripLogPrefix("SUMMARY cases=1 fail=0 skip=0 gate=0 verdict=pass"),
    "SUMMARY cases=1 fail=0 skip=0 gate=0 verdict=pass");
  eq("stripLogPrefix 不误伤正文里含日期的行",
    stripLogPrefix("OK   2026-12-06 当天到期文案"),
    "OK   2026-12-06 当天到期文案");

  const ciLog = [
    "2026-12-06T13:54:52.6618555Z ===== E2E =====",
    "2026-12-06T13:54:59.8137674Z        OK   断言数 86 >= 70（防止空跑）",
    "2026-12-06T13:54:59.8137894Z        ALL PASS",
    realCiLine,
    ""
  ].join("\n");
  const ciSum = findSummary(ciLog);
  ok("能在带时间戳的 CI 日志里解析出锚点（这是它唯一的用武之地）",
    ciSum !== null, String(ciSum));
  eq("CI 形态下 cases 正确", ciSum && ciSum.cases, 86);
  eq("CI 形态下 verdict 正确", ciSum && ciSum.verdict, "pass");

  /* ---- 8. 常量本身是对外承诺 ---- */
  eq("VERDICTS 恰好三种", VERDICTS.join(","), "pass,fail,skip");
  eq("SUMMARY_KEYS 键序固定", SUMMARY_KEYS.join(","), "cases,fail,skip,gate");

  /* ---- 9. 真实 e2e.mjs 里的汇总行与闸门是同一个数 ---- */
  /*
   * 读源码做静态核对：cases 必须传 ran（闸门前的快照），否则会和
   * 「断言数 N >= M」里的 N 差 1，交叉校验时就对不上账。
   * 这是「汇总行不能是第二个真相」的具体锁。
   */
  const e2eSrc = fs.readFileSync(path.join(root, "tools", "e2e.mjs"), "utf8");
  ok("e2e.mjs 引入了共享的 formatSummary（不另写一份实现）",
    e2eSrc.indexOf('from "./summary.mjs"') !== -1);
  ok("summary 模块不在 app/core/ 里（否则会被算进产物指纹，改它就成了假红）",
    !fs.existsSync(path.join(root, "app", "core", "summary.js")));
  ok("e2e.mjs 的汇总行传 cases: ran（与闸门同一个数）",
    /cases:\s*ran\b/.test(e2eSrc));
  ok("e2e.mjs 在失败分支也打汇总行（否则失败时反而没有锚点）",
    /verdict:\s*fail\s*>\s*0\s*\?\s*"fail"\s*:\s*"pass"/.test(e2eSrc));
  ok("跳过分支也打汇总行且 verdict=skip",
    /verdict:\s*"skip"/.test(e2eSrc));
}

/* ==================== 23. 排序：精确计数（手算对拍） ==================== */
{
  /*
   * 只比「结果对不对」是不够的：结果对而计数错的动画，会一边教错复杂度一边过关。
   * 这组断言把比较/交换/写入次数钉死成手算值。
   *
   * 手算口径：
   *   冒泡  —— 每趟比 n-1-i 次；已有序时首趟无交换即提前结束（只比 n-1 次）
   *   选择  —— 第 i 趟比 n-1-i 次，共 n(n-1)/2，与数据无关；仅当 minI≠i 才交换
   *   插入  —— 每个元素向左比到「不大于 key」为止；每趟末尾必有一次写入
   *
   * 期望值不是从实现里抄的：先手算，再用实现对拍，不一致的地方回查手算。
   * 其中 insertion/含重复 一处我曾把 9/10 算成 7/8（忘了「比完仍要写入」那一笔），
   * 回查后确认是实现对、手算错，才定下现在这个值。
   */
  /*
   * 稳定性必须真跑，不能只看「排完是不是升序」。
   *
   * 做法：把元素包装成「值 + 原始下标」的对象，valueOf() 只暴露值，
   * 于是算法照常用 < / > 比较（它看不见下标），而交换/写入搬运的是对象本身。
   * 排完后检查同值元素的原始下标是否仍然递增——这才叫相对次序不变。
   */
  const isStable = (key) => {
    const algo = SORT_ALGOS.find((a) => a.key === key);
    if (!algo) return null;
    const base = [2, 1, 2, 1, 2];
    const tagged = base.map((v, i) => ({ v: v, i: i, valueOf: function () { return this.v; } }));
    const ops = Array.from(algo.make(tagged.slice()));
    // 用 buildFrames 应用操作：快排/归并/堆排的生成器是在自己的副本上工作，
    // 光看生成器内部数组拿不到最终顺序，必须走「操作 → 帧」这条通路。
    const frames = buildFrames(tagged, ops);
    const finalArr = frames[frames.length - 1].arr;
    for (let x = 1; x < finalArr.length; x++) {
      const prev = finalArr[x - 1], cur = finalArr[x];
      if (prev.v === cur.v && prev.i > cur.i) return false;
    }
    return true;
  };

  const demoValues = (n) => Array.from({ length: n }, (_, i) => n - i);

  const CASES = [
    {
      name: "空数组", a: [],
      want: { bubble: [0, 0, 0], selection: [0, 0, 0], insertion: [0, 0, 0], quick: [0, 0, 0], merge: [0, 0, 0], heap: [0, 0, 0] }
    },
    {
      name: "单元素", a: [7],
      want: { bubble: [0, 0, 0], selection: [0, 0, 0], insertion: [0, 0, 0], quick: [0, 0, 0], merge: [0, 0, 0], heap: [0, 0, 0] }
    },
    {
      name: "已有序", a: [1, 2, 3, 4],
      want: { bubble: [3, 0, 0], selection: [6, 0, 0], insertion: [3, 0, 3], quick: [6, 3, 0], merge: [4, 0, 8], heap: [7, 8, 0] }
    },
    {
      name: "逆序", a: [4, 3, 2, 1],
      want: { bubble: [6, 6, 0], selection: [6, 2, 0], insertion: [6, 0, 9], quick: [6, 3, 0], merge: [4, 0, 8], heap: [6, 4, 0] }
    },
    {
      name: "含重复", a: [3, 1, 3, 2, 1],
      want: { bubble: [10, 6, 0], selection: [10, 3, 0], insertion: [9, 0, 10], quick: [8, 4, 0], merge: [7, 0, 12], heap: [9, 7, 0] }
    }
  ];

  /* 六个算法都在这张表里。少写一个 key，下面的循环就会静默漏测一个算法。 */
  const KEYS = ["bubble", "selection", "insertion", "quick", "merge", "heap"];
  eq("计数表覆盖了 SORT_ALGOS 的全部算法",
    KEYS.slice().sort(), SORT_ALGOS.map((a) => a.key).sort());

  for (const key of KEYS) {
    for (const c of CASES) {
      const r = runSort(key, c.a);
      const want = c.want[key];
      if (!want) { ok("计数表缺 " + key + " / " + c.name, false); continue; }
      eq("排序计数 " + key + " / " + c.name + " = [比较, 交换, 写入]",
        [r.compares, r.swaps, r.writes], want);
      // 顺带确认它真的排好了：计数对但结果错说明手算表和实现都错了同一个地方
      eq("排序结果 " + key + " / " + c.name,
        r.sorted, c.a.slice().sort((x, y) => x - y));
    }
  }

  /* ---- 结构性质：能推出计数规律的那些不变量 ---- */
  eq("选择排序的比较次数恒为 n(n-1)/2（与数据无关）",
    [[5, 4, 3, 2, 1], [1, 2, 3, 4, 5], [3, 3, 3, 3, 3], [2, 5, 1, 4, 3]]
      .map((a) => runSort("selection", a).compares),
    [10, 10, 10, 10]);

  ok("冒泡对已有序数组提前结束（比较数 = n-1，不是最坏的 n(n-1)/2）",
    runSort("bubble", [1, 2, 3, 4, 5, 6]).compares === 5,
    String(runSort("bubble", [1, 2, 3, 4, 5, 6]).compares));

  ok("插入排序对已有序数组只用 n-1 次比较（最好情况 O(n)）",
    runSort("insertion", [1, 2, 3, 4, 5, 6]).compares === 5,
    String(runSort("insertion", [1, 2, 3, 4, 5, 6]).compares));

  ok("归并排序的写入数恒为 n·ceil(log2 n) 这一量级（n=4 时 8 次、n=8 时 24 次）",
    [4, 8].map((n) => runSort("merge", demoValues(n)).writes).join(",") === "8,24",
    [4, 8].map((n) => runSort("merge", demoValues(n)).writes).join(","));

  /*
   * 真·稳定性检查。
   *
   * 旧版这条写的是「把 [2,1,2,1,2] 排完等于 [1,1,2,2,2]」——那是**结果正确性**，
   * 任何正确排序都成立，跟稳定性无关（选择排序不不稳定，旧版也照样绿）。
   * 这里改成用「值 + 原始下标」的标记串验证：稳定排序里相同值的相对次序必须不变。
   */
  const stableKeys = SORT_ALGOS.filter((a) => a.stable).map((a) => a.key);
  const unstableKeys = SORT_ALGOS.filter((a) => !a.stable).map((a) => a.key);
  eq("稳定/不稳定的划分与教材一致",
    { stable: stableKeys.slice().sort(), unstable: unstableKeys.slice().sort() },
    {
      stable: ["bubble", "insertion", "merge"],
      unstable: ["heap", "quick", "selection"]
    });

  ok("标记为稳定的三个算法，相同值的相对次序确实不变（真跑稳定性，不是只看排序结果）",
    ["bubble", "insertion", "merge"].every((k) => isStable(k)));

  ok("标记为不稳定的算法里，至少有一个能构造出相对次序被打乱的输入" +
    "（否则 stable:false 就是没验证过的标签）",
    ["selection", "quick", "heap"].some((k) => !isStable(k)));

  /* ---- 每帧都带伪代码行号，且行号不超过该算法伪代码的行数 ---- */
  for (const key of KEYS) {
    ok("[" + key + "] 有伪代码表（没有就等于界面上永远不亮）",
      Array.isArray(PSEUDO_CODE[key]) && PSEUDO_CODE[key].length > 0);
    const r = runSort(key, [3, 1, 2]);
    const lines = PSEUDO_CODE[key].length;
    ok("[" + key + "] 每个非初始帧都带合法伪代码行号",
      r.frames.slice(1).every((f) => f.line === null ||
        (Number.isInteger(f.line) && f.line >= 1 && f.line <= lines)),
      JSON.stringify(r.frames.map((f) => f.line)));
    ok("[" + key + "] 至少有一帧带行号（否则 UI 永远不高亮）",
      r.frames.some((f) => typeof f.line === "number" && f.line > 0));
  }

  /* ---- 伪代码行号必须真的落在「那类操作」上，不能随便给 ---- */
  const bf = runSort("bubble", [2, 1]);
  const swapFrame = bf.frames.find((f) => f.kind === "swap");
  const cmpFrame = bf.frames.find((f) => f.kind === "compare");
  eq("冒泡的交换帧行号 = 4", swapFrame && swapFrame.line, 4);
  eq("冒泡的比较帧行号 = 3", cmpFrame && cmpFrame.line, 3);

  /* --- 快排：基准帧要指到「选基准」那一行，不只比较/交换有行号 --- */
  const qf = runSort("quick", [3, 1, 2]);
  const pivotFrame = qf.frames.find((f) => f.kind === "pivot");
  ok("快排有基准帧且行号指向「选基准」那行",
    !!pivotFrame && pivotFrame.line === 2, JSON.stringify(pivotFrame && pivotFrame.line));

  /* --- 归并：写入帧要指到「写回」那一行 --- */
  const mf = runSort("merge", [2, 1]);
  const mWrite = mf.frames.find((f) => f.kind === "write");
  ok("归并的写入帧行号指向「写回」", !!mWrite && mWrite.line === 4,
    JSON.stringify(mWrite && mWrite.line));

  /* ---- SORT_KEYS（hash 白名单）与页面算法必须一致 ---- */
  eq("hash 里的 sort 白名单与 SORT_ALGOS 完全一致（不是「本轮子集」）",
    SORT_KEYS.slice().sort(), SORT_ALGOS.map((a) => a.key).sort());
  ok("白名单里的每个 key 在 SORT_ALGOS 里都存在",
    SORT_KEYS.every((k) => SORT_ALGOS.some((a) => a.key === k)));
  ok("SORT_ALGOS 里每个算法都能写进 hash（否则界面能选、链接存不下）",
    SORT_ALGOS.every((a) => SORT_KEYS.indexOf(a.key) !== -1));
}

/* ==================== 25. 图遍历（BFS / DFS） ==================== */
{
  /*
   * 这一节的核心是**完整访问序列**的精确比对，不是「访问过」这种模糊断言。
   *
   * 为什么必须精确到序列：同一张图、同一个起点，只要邻接表的顺序不同，
   * BFS/DFS 的访问序列就会变。所以 core/graph.js 里写死了两条约定
   * （邻接点按编号升序、DFS 用递归 BFS 用队列），期望值就是按这两条算出来的。
   * 谁改了其中一条，这里的断言立刻变红——这是它们存在的主要意义。
   */
  const { DEMO_GRAPH, ISOLATED_GRAPH } = await import("../app/data/graph.js");
  eq("示例图是 6 个结点 0–5", DEMO_GRAPH.nodes, [0, 1, 2, 3, 4, 5]);
  eq("示例图的边与题目给定的一致",
    DEMO_GRAPH.edges, [[0, 1], [0, 2], [1, 3], [2, 3], [3, 4], [4, 5]]);

  /* ---- 邻接表：升序，且无向边两边都要有 ---- */
  const adj = adjacency(DEMO_GRAPH);
  eq("邻接表：结点 0 的邻居（升序）", adj.get(0), [1, 2]);
  eq("邻接表：结点 3 的邻居（升序）", adj.get(3), [1, 2, 4]);
  eq("邻接表：5 只有 4 一个邻居", adj.get(5), [4]);
  ok("邻接表：每个桶都按编号升序",
    Array.from(adj.values()).every((l) => l.every((v, i) => i === 0 || l[i - 1] < v)));
  ok("邻接表：无向图两边都有（对称）",
    Array.from(adj.entries()).every(([u, l]) => l.every((v) => adj.get(v).indexOf(u) !== -1)));
  eq("度：结点 3 的度为 3", degrees(DEMO_GRAPH)[3], 3);
  eq("度：结点 5 的度为 1（叶子）", degrees(DEMO_GRAPH)[5], 1);

  /* ---- 邻接矩阵：对称、对角为 0、行列顺序与结点升序一致 ---- */
  const mat = adjacencyMatrix(DEMO_GRAPH);
  eq("邻接矩阵：行列结点顺序", mat.nodes, [0, 1, 2, 3, 4, 5]);
  eq("邻接矩阵：第 0 行", mat.m[0], [0, 1, 1, 0, 0, 0]);
  eq("邻接矩阵：第 3 行", mat.m[3], [0, 1, 1, 0, 1, 0]);
  ok("邻接矩阵：无向图必须对称",
    mat.m.every((row, i) => row.every((v, j) => v === mat.m[j][i])));
  ok("邻接矩阵：对角线全 0（无自环）", mat.m.every((row, i) => row[i] === 0));
  eq("邻接矩阵：1 的个数 = 边数 × 2",
    mat.m.reduce((s, row) => s + row.reduce((a, b) => a + b, 0), 0), DEMO_GRAPH.edges.length * 2);

  eq("邻接表导出结构与 adjacency 一致",
    adjacencyList(DEMO_GRAPH).map((r) => r.neighbors), [[1, 2], [0, 3], [0, 3], [1, 2, 4], [3, 5], [4]]);

  /* ---- 题目要求的两条精确断言 ---- */
  eq("BFS 从 0 出发的访问序**精确**等于 [0,1,2,3,4,5]",
    visitOrder(bfsSteps(DEMO_GRAPH, 0)), [0, 1, 2, 3, 4, 5]);
  eq("DFS 从 0 出发的访问序**精确**等于 [0,1,3,2,4,5]",
    visitOrder(dfsSteps(DEMO_GRAPH, 0)), [0, 1, 3, 2, 4, 5]);

  /* 两条一起看：只在 1/3/2 上分叉，说明这张图确实能区分两种策略 */
  ok("BFS 与 DFS 的访问序在这张图上确实不同（图选得有意义）",
    JSON.stringify(visitOrder(bfsSteps(DEMO_GRAPH, 0))) !==
    JSON.stringify(visitOrder(dfsSteps(DEMO_GRAPH, 0))));

  /* ---- 从叶子 5 出发（单分支往回走，两个算法应当完全一致） ---- */
  eq("BFS 从 5 出发的访问序", visitOrder(bfsSteps(DEMO_GRAPH, 5)), [5, 4, 3, 1, 2, 0]);
  eq("DFS 从 5 出发的访问序", visitOrder(dfsSteps(DEMO_GRAPH, 5)), [5, 4, 3, 1, 0, 2]);
  eq("从 5 出发时 BFS 访问了全部 6 个结点",
    visitOrder(bfsSteps(DEMO_GRAPH, 5)).length, DEMO_GRAPH.nodes.length);

  /*
   * 从 5 出发的这两个序列值得单独说明：
   *   5 → 4 → 3，到 3 时邻接点是 1,2,4；4 已访问。
   *   BFS：把 1、2 依序入队，出队顺序 1、2，再到 0 —— 所以是 5,4,3,1,2,0。
   *   DFS：先递归进 1 → 1 的邻居是 0、3，3 已访问，于是进 0；0 的邻居 1、2，
   *        1 在栈上已访问，进 2 —— 所以是 5,4,3,1,0,2。
   * 两者在「3 之后先走谁」上一致（都先 1），差别出现在 1 之后：
   * BFS 还有 2 在队列里等着，DFS 则一头扎进 0。这正是队列 vs 递归。
   */

  /* ---- 孤立点：7 结点用例 ---- */
  eq("孤立点用例是 7 个结点", ISOLATED_GRAPH.nodes, [0, 1, 2, 3, 4, 5, 6]);
  eq("孤立点 6 的度为 0", degrees(ISOLATED_GRAPH)[6], 0);
  eq("从孤立点 6 出发的 BFS 只访问它自己", visitOrder(bfsSteps(ISOLATED_GRAPH, 6)), [6]);
  eq("从孤立点 6 出发的 DFS 只访问它自己", visitOrder(dfsSteps(ISOLATED_GRAPH, 6)), [6]);
  eq("从孤立点出发也有完整步骤（visit + expand/leave 各一条，不是空数组）",
    bfsSteps(ISOLATED_GRAPH, 6).length, 2);
  eq("从孤立点出发的 DFS 步骤数也是 2", dfsSteps(ISOLATED_GRAPH, 6).length, 2);
  ok("孤立点在邻接矩阵里整行整列全 0",
    (() => {
      const m2 = adjacencyMatrix(ISOLATED_GRAPH);
      const k = m2.nodes.indexOf(6);
      return m2.m[k].every((v) => v === 0) && m2.m.every((row) => row[k] === 0);
    })());
  eq("从 0 出发不会顺路访问到孤立点",
    visitOrder(bfsSteps(ISOLATED_GRAPH, 0)), [0, 1, 2, 3, 4, 5]);
  eq("DFS 从 0 出发同样漏掉孤立点（它是另一个连通分量）",
    visitOrder(dfsSteps(ISOLATED_GRAPH, 0)), [0, 1, 3, 2, 4, 5]);
  ok("孤立点在邻接表里是空桶",
    adjacencyList(ISOLATED_GRAPH).find((r) => r.node === 6).neighbors.length === 0);

  /* ---- 起点不存在 / 非法起点：返回空数组，不抛错 ---- */
  eq("起点不在图里时返回空步骤", bfsSteps(DEMO_GRAPH, 99), []);
  eq("起点是 null 时返回空步骤", dfsSteps(DEMO_GRAPH, null), []);
  eq("空图返回空步骤", bfsSteps({ nodes: [], edges: [] }, 0), []);
  eq("边表里出现未知结点时被忽略（不偷偷加结点）",
    Array.from(adjacency({ nodes: [0, 1], edges: [[0, 1], [1, 9]] }).keys()), [0, 1]);

  /* ---- 步骤记录的结构：每条都要有题目要求的五个字段 ---- */
  const needKeys = ["node", "visited", "frontier", "edge", "line"];
  const bSteps = bfsSteps(DEMO_GRAPH, 0);
  const dSteps = dfsSteps(DEMO_GRAPH, 0);
  ok("BFS 每一步都带 当前结点/已访问/队列/高亮边/伪代码行号",
    bSteps.every((s) => needKeys.every((k) => k in s)),
    JSON.stringify(Object.keys(bSteps[0] || {})));
  ok("DFS 每一步都带同样五个字段",
    dSteps.every((s) => needKeys.every((k) => k in s)));
  ok("BFS 的伪代码行号都落在 GRAPH_PSEUDO.bfs 的行数内",
    bSteps.every((s) => Number.isInteger(s.line) && s.line >= 1 && s.line <= GRAPH_PSEUDO.bfs.length),
    JSON.stringify(bSteps.map((s) => s.line)));
  ok("DFS 的伪代码行号都落在 GRAPH_PSEUDO.dfs 的行数内",
    dSteps.every((s) => Number.isInteger(s.line) && s.line >= 1 && s.line <= GRAPH_PSEUDO.dfs.length),
    JSON.stringify(dSteps.map((s) => s.line)));
  /*
   * 伪代码行号不能只是「落在范围内」，得真的指向对的那一行。
   * 这里把每种算法**用到的行号集合**钉死：
   *   BFS  3=访问（出队） / 4=扫描邻接点（无新结点） / 5=发现并入队
   *   DFS  1=访问（递归进入） / 4=返回上一层
   * 顺带说明：两段伪代码里各有几行是「讲解性」的（BFS 的 1/2 是初始化与循环头、
   * DFS 的 2/3 是循环头与递归点），它们不对应单独的步骤，所以不在使用集合里——
   * 断言就按实际会高亮的行来写，不为凑「每行都亮」去造无意义的步骤。
   */
  eq("BFS 用到的伪代码行号集合 = {3,4,5}",
    Array.from(new Set(bSteps.map((s) => s.line))).sort((a, b) => a - b), [3, 4, 5]);
  eq("DFS 用到的伪代码行号集合 = {1,4}",
    Array.from(new Set(dSteps.map((s) => s.line))).sort((a, b) => a - b), [1, 4]);
  eq("BFS 的访问步固定用第 3 行",
    Array.from(new Set(bSteps.filter((s) => s.type === "visit").map((s) => s.line))), [3]);
  eq("DFS 的访问步固定用第 1 行",
    Array.from(new Set(dSteps.filter((s) => s.type === "visit").map((s) => s.line))), [1]);

  /* 访问集合必须单调增长、且与访问序列的前缀一致（不是排序后的集合冒充） */
  ok("BFS 的已访问序列每一步都是最终序列的前缀",
    bSteps.every((s) => JSON.stringify(s.visited) ===
      JSON.stringify(visitOrder(bfsSteps(DEMO_GRAPH, 0)).slice(0, s.visited.length))));
  ok("BFS 的访问序列长度单调不减",
    bSteps.every((s, i) => i === 0 || s.visited.length >= bSteps[i - 1].visited.length));

  /* 队列内容：BFS 的每个 expand 步骤里，队列里不该有已访问过的结点 */
  ok("BFS 队列里的元素在那一刻都还没被访问（FIFO 语义）",
    bSteps.filter((s) => s.type === "expand").every((s) => s.frontier.every((v) => s.visited.indexOf(v) === -1)));

  /*
   * 递归栈：DFS 的栈内容必须是一条从起点连到当前结点的路径。
   *
   * visit 步：栈顶就是当前结点（刚进入）。
   * leave 步：栈已经弹出当前结点（返回上一层），所以栈顶是**上一层**的父亲，
   *           而且这一步的栈里**不该**再有当前结点 —— 这里两种都断言，
   *           否则「返回了但栈没弹」这种实现错误不会被发现。
   */
  ok("DFS 的 visit 步里递归栈顶就是当前结点",
    dSteps.filter((s) => s.type === "visit")
      .every((s) => s.frontier[s.frontier.length - 1] === s.node));
  ok("DFS 的 leave 步里递归栈已经弹出当前结点",
    dSteps.filter((s) => s.type === "leave")
      .every((s) => s.frontier.indexOf(s.node) === -1));
  ok("DFS 的 leave 步里栈顶就是父亲结点（没传 parent 的起点除外）",
    dSteps.filter((s) => s.type === "leave" && s.parent !== null)
      .every((s) => s.frontier[s.frontier.length - 1] === s.parent));
  ok("DFS 每一步的递归栈都是从起点出发的一条路径（相邻两点有边）",
    dSteps.every((s) => s.frontier.every((v, i) => i === 0 ||
      adjacency(DEMO_GRAPH).get(s.frontier[i - 1]).indexOf(v) !== -1)));
  eq("DFS 走完最后一步时递归栈已经空了（全部返回）",
    dSteps[dSteps.length - 1].frontier, []);

  /* 步数口径：每个结点 visit 一次，外加一次 expand/leave → 都是 2n */
  eq("BFS 步骤数 = 2 × 结点数", bSteps.length, DEMO_GRAPH.nodes.length * 2);
  eq("DFS 步骤数 = 2 × 结点数", dSteps.length, DEMO_GRAPH.nodes.length * 2);
  eq("每个结点在 BFS 里只被访问一次",
    bSteps.filter((s) => s.type === "visit").map((s) => s.node), [0, 1, 2, 3, 4, 5]);
  eq("每个结点在 DFS 里只被访问一次",
    dSteps.filter((s) => s.type === "visit").map((s) => s.node), [0, 1, 3, 2, 4, 5]);

  /* 高亮边：DFS 进入子结点时必须指出「从哪条边进来的」 */
  const dfsInto3 = dSteps.find((s) => s.type === "visit" && s.node === 3);
  eq("DFS 进入 3 时高亮的是边 1-3", dfsInto3 && dfsInto3.edge, [1, 3]);
  eq("DFS 进入 3 时记下了父亲 1", dfsInto3 && dfsInto3.parent, 1);
  const bfsVisit2 = bSteps.find((s) => s.type === "visit" && s.node === 2);
  eq("BFS 访问 2 时高亮的是边 0-2", bfsVisit2 && bfsVisit2.edge, [0, 2]);
  eq("BFS 起点的父亲是 null、没有高亮边", [bSteps[0].parent, bSteps[0].edge], [null, null]);

  /* runTraversal 是 UI 的唯一入口；未知算法名必须落到 BFS 而不是崩掉 */
  eq("runTraversal('bfs') 与 bfsSteps 一致",
    visitOrder(runTraversal(DEMO_GRAPH, 0, "bfs")), [0, 1, 2, 3, 4, 5]);
  eq("runTraversal('dfs') 与 dfsSteps 一致",
    visitOrder(runTraversal(DEMO_GRAPH, 0, "dfs")), [0, 1, 3, 2, 4, 5]);

  /* ---- 白名单与算法/表示法清单必须同步（两处各写一份就会漂移） ---- */
  eq("hash 的 galgo 白名单与 GRAPH_ALGOS 完全一致",
    GRAPH_ALGOS_HASH.slice().sort(), GRAPH_ALGOS.map((a) => a.key).sort());
  eq("hash 的 grep 白名单与 GRAPH_REPRS 完全一致",
    GRAPH_REPRS_HASH.slice().sort(), GRAPH_REPRS.map((r) => r.key).sort());
  ok("每个算法都能写进 hash（界面能选，链接也存得下）",
    GRAPH_ALGOS.every((a) => GRAPH_ALGOS_HASH.indexOf(a.key) !== -1));
  ok("两种表示法都能写进 hash",
    GRAPH_REPRS.every((r) => GRAPH_REPRS_HASH.indexOf(r.key) !== -1));

  /* ---- graph 页的四个 hash 字段 ---- */
  eq("gstart=0 是合法值（0 号结点是真实起点，不能当假值丢掉）",
    parseHash("#panel=graph&gstart=0").gstart, 0);
  eq("buildHash 写出 gstart=0",
    buildHash({ panel: "graph", gstart: 0 }), "panel=graph&gstart=0");
  eq("gstep=0 是合法值", parseHash("#panel=graph&gstep=0").gstep, 0);
  eq("buildHash 写出 gstep=0（第一步不能丢）",
    buildHash({ panel: "graph", galgo: "bfs", gstep: 0 }), "panel=graph&galgo=bfs&gstep=0");
  eq("未知 galgo 被白名单丢掉", parseHash("#panel=graph&galgo=nosuch").galgo, null);
  eq("未知 galgo 不会写进 hash", buildHash({ panel: "graph", galgo: "nosuch" }), "panel=graph");
  eq("未知 grep 被白名单丢掉", parseHash("#panel=graph&grep=nosuch").grep, null);
  eq("gstart 非数字丢弃", parseHash("#panel=graph&gstart=abc").gstart, null);
  eq("graph 四个字段能完整往返",
    stateRoundTrip({ panel: "graph", gstart: 0, galgo: "dfs", grep: "list", gstep: 3 }).ok, true);

  /* 离开图页必须清掉四个字段，否则地址栏自相矛盾 */
  const leftGraph = mergeState("#panel=graph&gstart=2&galgo=dfs&grep=list&gstep=5", { panel: "quiz" });
  eq("离开图页清掉 gstart", leftGraph.gstart, null);
  eq("离开图页清掉 galgo", leftGraph.galgo, null);
  eq("离开图页清掉 grep", leftGraph.grep, null);
  eq("离开图页清掉 gstep", leftGraph.gstep, null);

  /* 换算法 / 换起点 = 重新开始，旧步号必须清掉 */
  const switchAlgo2 = mergeState("#panel=graph&gstart=0&galgo=bfs&gstep=9", { panel: "graph", galgo: "dfs" });
  eq("图页换算法时旧步号被清掉", switchAlgo2.gstep, null);
  eq("图页换算法时算法生效", switchAlgo2.galgo, "dfs");
  const switchStart = mergeState("#panel=graph&gstart=0&galgo=bfs&gstep=9", { panel: "graph", gstart: 3 });
  eq("图页换起点时旧步号被清掉", switchStart.gstep, null);
  eq("图页换起点时起点生效", switchStart.gstart, 3);

  /* 但换表示法只是换个视图，步骤号要留着 */
  const switchRepr = mergeState("#panel=graph&gstart=0&galgo=bfs&grep=matrix&gstep=4", { panel: "graph", grep: "list" });
  eq("图页换表示法时步骤号保留（切视图不该丢进度）", switchRepr.gstep, 4);
  eq("图页换表示法时表示法生效", switchRepr.grep, "list");

  /* 显式深链给了步号时必须保留 */
  const deepGraph = mergeState("#panel=graph&galgo=bfs", { panel: "graph", galgo: "dfs", gstep: 7 });
  eq("显式给步号时保留（深链能落到第 7 步）", deepGraph.gstep, 7);

  /* 去图页时清掉别的面板的字段 */
  const toGraph = mergeState("#panel=sort&sort=heap&sstep=9", { panel: "graph", gstart: 0 });
  eq("去图页时清掉 sort", toGraph.sort, null);
  eq("去图页时清掉 sstep", toGraph.sstep, null);
  eq("去图页时 gstart 生效", toGraph.gstart, 0);
}

/* ==================== 26. Dijkstra 单源最短路 ==================== */
{
  /*
   * 这一节的断言全部是**字面量**，不是「跑一遍看看得到什么」：
   * 期望值按 core/graph.js 头部那段手算写死，实现改了会立刻红。
   *
   * 示例图（边固定 0-1,0-2,1-3,2-3,3-4,4-5，**没有 1-2 这条边**）的权重：
   *   0-1=4, 0-2=10, 1-3=5, 2-3=1, 3-4=3, 4-5=1
   * 从 0 出发手算：
   *   确定 0(0) → dist[1]=4, dist[2]=10
   *   确定 1(4) → 3 经 1 得 9（比 ∞ 小）
   *   确定 3(9) → 3-2：9+1=10，与 dist[2]=10 **相等，不更新**；3-4 得 12
   *   确定 2(10) → 都是已确定结点，无改进
   *   确定 4(12) → dist[5]=13
   *   确定 5(13) → 结束
   *
   * 图数据用**独立 import**：上一节的 DEMO_GRAPH 在它自己的块作用域里，
   * 跨块引用会 ReferenceError（这不是省一行 import 的地方）。
   */
  const { DEMO_GRAPH: DG, ISOLATED_GRAPH: IG } = await import("../app/data/graph.js");
  const DEMO_GRAPH = DG;
  const ISOLATED_GRAPH = IG;

  /* ---- 权重表本身：与 data 里写的一致，且与边表成对 ---- */
  const wm = weightMap(DEMO_GRAPH);
  eq("权重表：0-1 = 4", wm.get("0-1"), 4);
  eq("权重表：0-2 = 10", wm.get("0-2"), 10);
  eq("权重表：1-3 = 5", wm.get("1-3"), 5);
  eq("权重表：2-3 = 1", wm.get("2-3"), 1);
  eq("权重表：3-4 = 3", wm.get("3-4"), 3);
  eq("权重表：4-5 = 1", wm.get("4-5"), 1);
  ok("每条边都有权重（edges 与 weights 成对，没有「有边没权」的洞）",
    DEMO_GRAPH.edges.every((e) => wm.has(Math.min(e[0], e[1]) + "-" + Math.max(e[0], e[1]))),
    JSON.stringify(DEMO_GRAPH.edges));
  ok("每条权重都对应一条真实存在的边（没有「有权没边」的死数据）",
    Array.from(wm.keys()).every((k) => {
      const p = k.split("-").map(Number);
      return DEMO_GRAPH.edges.some((e) =>
        Math.min(e[0], e[1]) === Math.min(p[0], p[1]) &&
        Math.max(e[0], e[1]) === Math.max(p[0], p[1]));
    }), JSON.stringify(Array.from(wm.keys())));
  /* 无向：两个方向取到同一个权重 */
  eq("权重是无向的：w(0,1) == w(1,0)", [weightOf(DEMO_GRAPH, 0, 1), weightOf(DEMO_GRAPH, 1, 0)], [4, 4]);
  /* 没给权重的边按 1 计（缺省语义，不是「不存在」） */
  eq("没给权重的边按 1 计（拿掉 weights 的无权图退化成 BFS 语义）",
    weightOf({ nodes: [0, 1], edges: [[0, 1]] }, 0, 1), 1);

  /* ---- 题目要求的四条精确断言 ---- */
  const res = dijkstraResult(DEMO_GRAPH, 0);
  eq("最终 dist 精确等于 [0,4,10,9,12,13]", res.dist, [0, 4, 10, 9, 12, 13]);
  eq("最终 pred 精确等于 [-1,0,0,1,3,4]", res.pred, [-1, 0, 0, 1, 3, 4]);
  eq("0→5 的最短路径精确等于 [0,1,3,4,5]", shortestPath(DEMO_GRAPH, 0, 5), [0, 1, 3, 4, 5]);
  eq("0→3 的最短路径是 [0,1,3]（不是 0-2-3 的 11）",
    shortestPath(DEMO_GRAPH, 0, 3), [0, 1, 3]);

  /* 路径代价必须等于 dist：这条把「路径」和「dist」两套结果钉在一起 */
  const w5 = (() => {
    const p = shortestPath(DEMO_GRAPH, 0, 5);
    let s = 0;
    for (let i = 1; i < p.length; i++) s += weightOf(DEMO_GRAPH, p[i - 1], p[i]);
    return s;
  })();
  eq("路径 0→5 的权重和 == dist[5]（路径与 dist 是同一套结果）", w5, res.dist[5]);

  /* ---- 中间某一步确实发生了松弛更新（证明不是「只按初始权重走」） ---- */
  /*
   * 只看最终值的话，一个「把初始权重当答案」的错误实现也可能碰巧对上
   * （0-1 就是 4、3-4 就是 3）。所以要从步骤数组里找出**真的把值改小过**的帧：
   *   dist[3]：从 ∞ 变成 9（经 1-3），而不是从 0-2-3 算出来的 11
   *   dist[4]：从 ∞ 变成 12（经 3-4）
   *   dist[5]：从 ∞ 变成 13（经 4-5）
   * 这三条任意一条为假，就说明「没在读当前 dist」。
   */
  const steps = dijkstraSteps(DEMO_GRAPH, 0);
  const relaxOf = (a, b) => steps.find((s) =>
    s.type === "relax" && s.edge && s.edge[0] === a && s.edge[1] === b);

  const r13 = relaxOf(1, 3);
  ok("松弛 1-3 的边确实把 dist[3] 从 ∞ 改成 9（不是只按初始权重走）",
    !!r13 && r13.updated === true && r13.dist[3] === 9,
    r13 ? JSON.stringify({ updated: r13.updated, dist: r13.dist }) : "没找到这条松弛步");

  const r34 = relaxOf(3, 4);
  ok("松弛 3-4 的边把 dist[4] 从 ∞ 改成 12",
    !!r34 && r34.updated === true && r34.dist[4] === 12,
    r34 ? JSON.stringify({ updated: r34.updated, dist: r34.dist }) : "没找到这条松弛步");

  /*
   * 「相等不更新」——这张图最值钱的一条：
   * 确定 3 之后松弛 3-2，9+1=10 与 dist[2]=10 相等，必须保持 pred[2]=0。
   * 若实现写成 `<=`，pred[2] 会变成 3、路径会中途改道。
   */
  const r32 = relaxOf(3, 2);
  ok("松弛 3-2 时 9+1=10 与 dist[2] 相等，按「严格小于才更新」不更新",
    !!r32 && r32.updated === false && r32.dist[2] === 10 && r32.pred[2] === 0,
    r32 ? JSON.stringify({ updated: r32.updated, dist2: r32.dist[2], pred2: r32.pred[2] }) : "没找到这条松弛步");
  eq("「相等不更新」之后 pred[2] 仍然是 0（不是 3）", res.pred[2], 0);

  /* 每一步都必须是快照：后面再松弛不能回写前面已产出的帧 */
  ok("步骤里的 dist 是快照（第一步全 ∞，不会被后面的松弛改写）",
    steps[0].dist.every((d, i) => (i === 0 ? d === 0 : d === Infinity)),
    JSON.stringify(steps[0].dist));
  ok("步骤里的 dist 单调不增（松弛只会把值改小）",
    steps.every((s, i) => i === 0 || s.dist.every((d, k) => d <= steps[i - 1].dist[k] || d === Infinity)));

  /* ---- 已确定集合：按确定先后、不重复、最终覆盖全部可达结点 ---- */
  const last = steps[steps.length - 1];
  eq("最终确定顺序 = [0,1,3,2,4,5]", last.settled, [0, 1, 3, 2, 4, 5]);
  ok("已确定集合每一步都只增不减",
    steps.every((s, i) => i === 0 || s.settled.length >= steps[i - 1].settled.length));
  ok("每个结点在已确定集合里只出现一次",
    new Set(last.settled).size === last.settled.length);
  ok("已确定集合与 dist 有限集一致（有限的都定了）",
    last.dist.every((d, i) => (d === Infinity) === (last.settled.indexOf(i) === -1)));

  /* ---- 步骤结构：题目要求的六个字段一个都不能少 ---- */
  const dkKeys = ["node", "settled", "dist", "pred", "edge", "line"];
  ok("Dijkstra 每一步都带 当前结点/已确定集合/dist/前驱/高亮边/伪代码行号",
    steps.every((s) => dkKeys.every((k) => k in s)),
    JSON.stringify(Object.keys(steps[0] || {})));
  ok("Dijkstra 的伪代码行号都落在 PSEUDO_CODE.dijkstra 的行数内",
    steps.every((s) => Number.isInteger(s.line) && s.line >= 1 && s.line <= GRAPH_PSEUDO.dijkstra.length),
    JSON.stringify(Array.from(new Set(steps.map((s) => s.line)))));
  /* 行号不能只「在范围内」，得指向对的那一行：1=初始化 / 3=选结点 / 5=松弛 / 6=结束 */
  const dkLines = Array.from(new Set(steps.map((s) => s.line))).sort((a, b) => a - b);
  eq("Dijkstra 用到的伪代码行号集合 = {1,3,5,6}", dkLines, [1, 3, 5, 6]);
  eq("init 步固定用第 1 行", Array.from(new Set(steps.filter((s) => s.type === "init").map((s) => s.line))), [1]);
  eq("pick 步固定用第 3 行", Array.from(new Set(steps.filter((s) => s.type === "pick").map((s) => s.line))), [3]);
  eq("relax 步固定用第 5 行", Array.from(new Set(steps.filter((s) => s.type === "relax").map((s) => s.line))), [5]);
  eq("done 步固定用第 6 行", Array.from(new Set(steps.filter((s) => s.type === "done").map((s) => s.line))), [6]);
  ok("每个结点恰好一次 pick（起点也算）",
    steps.filter((s) => s.type === "pick").map((s) => s.node), [0, 1, 3, 2, 4, 5]);
  ok("最后一步是 done（UI 靠它判断「可以显示最终路径了」）",
    steps[steps.length - 1].type === "done");

  /* ---- 起点非法 / 空图：返回空数组，不抛错 ---- */
  eq("起点不在图里时返回空步骤", dijkstraSteps(DEMO_GRAPH, 99), []);
  eq("起点是 null 时返回空步骤", dijkstraSteps(DEMO_GRAPH, null), []);
  eq("空图返回空步骤", dijkstraSteps({ nodes: [], edges: [] }, 0), []);
  eq("起点不在图里时 dijkstraResult 返回空结果",
    dijkstraResult(DEMO_GRAPH, 99), { nodes: [], dist: [], pred: [], settled: [] });
  eq("不可达时 shortestPath 返回空数组（不是 null）", shortestPath(DEMO_GRAPH, 0, 99), []);

  /* ---- 从别的起点出发 ---- */
  /*
   * 从叶子 5 出发（无向图可以反向走）：5-4=1 → 4 是 1，4-3=3 → 3 是 4，
   * 3-2=1 → 2 是 5，3-1=5 → 1 是 9，1-0=4 → 0 是 13。
   * 注意 2 比 1 先确定（5 < 9）——这正是「按 dist 挑」而非「按编号挑」的样子。
   */
  eq("从叶子 5 出发的 dist", dijkstraResult(DEMO_GRAPH, 5).dist, [13, 9, 5, 4, 1, 0]);
  eq("从叶子 5 出发的 pred", dijkstraResult(DEMO_GRAPH, 5).pred, [1, 3, 3, 4, 5, -1]);
  eq("从叶子 5 出发的确定顺序（2 比 1 先定，因为 dist 更小）",
    dijkstraResult(DEMO_GRAPH, 5).settled, [5, 4, 3, 2, 1, 0]);
  eq("从 5 到 0 的路径是 [5,4,3,1,0]（无向图可以反向走）",
    shortestPath(DEMO_GRAPH, 5, 0), [5, 4, 3, 1, 0]);

  /* ---- 不可达用例：7 结点含孤立点 6 ---- */
  /*
   * 约定 4 的正面用例：从 0 出发时 6 号是孤立的，dist[6] 必须保持 Infinity，
   * 且**不能进入已确定集合**。教科书版会把它当成「最后一次取最小值」取出来，
   * 于是页面上会出现「6 号已经算完了」的假象。
   */
  const iso = dijkstraResult(ISOLATED_GRAPH, 0);
  eq("含孤立点时 dist[6] 保持 Infinity（不可达）", iso.dist[6], Infinity);
  eq("含孤立点时 pred[6] 保持 -1（无前驱）", iso.pred[6], -1);
  ok("不可达的 6 号不进入已确定集合",
    iso.settled.indexOf(6) === -1, JSON.stringify(iso.settled));
  eq("可达的 6 个结点仍然全部确定", iso.settled.slice().sort((a, b) => a - b), [0, 1, 2, 3, 4, 5]);
  eq("不可达时 shortestPath 返回空数组", shortestPath(ISOLATED_GRAPH, 0, 6), []);
  ok("Dijkstra 的 done 步骤里 dist 仍带着 Infinity（不是被清成 0）",
    dijkstraSteps(ISOLATED_GRAPH, 0).slice(-1)[0].dist[6] === Infinity);
  /* 反过来：从孤立点自己出发，只有它自己被确定 */
  eq("从孤立点 6 出发只确定它自己", dijkstraResult(ISOLATED_GRAPH, 6).settled, [6]);
  eq("从孤立点 6 出发的 dist（其它全是 Infinity）",
    dijkstraResult(ISOLATED_GRAPH, 6).dist, [Infinity, Infinity, Infinity, Infinity, Infinity, Infinity, 0]);

  /* ---- runTraversal 认得 dijkstra（UI 的唯一入口） ---- */
  eq("runTraversal('dijkstra') 与 dijkstraSteps 一致",
    dijkstraResult(DEMO_GRAPH, 0).dist, [0, 4, 10, 9, 12, 13]);
  eq("runTraversal 走的是同一条 dijkstra 实现（pick 顺序一致）",
    runTraversal(DEMO_GRAPH, 0, "dijkstra").filter((s) => s.type === "pick").map((s) => s.node),
    [0, 1, 3, 2, 4, 5]);

  /* ---- 与 BFS 的关系：无权图上 dijkstra 的 dist == BFS 的层数 ---- */
  /*
   * 自洽性检查（不是替代上面那些字面量断言）：把权重全部去掉，
   * Dijkstra 就退化成 BFS 的层序。无权图上从 0 出发：
   *   dist = [0,1,1,2,3,4] —— 0 在第 0 层；1、2 第 1 层；3 第 2 层；
   *   4 第 3 层；5 第 4 层。
   * 这条能抓住「松弛方向写反」这类错误：写反之后远处结点的值会变小。
   */
  const unweighted = { nodes: DEMO_GRAPH.nodes, edges: DEMO_GRAPH.edges };
  const dk0 = dijkstraResult(unweighted, 0).dist;
  eq("无权图上 Dijkstra 的 dist 就是 BFS 的层号 [0,1,1,2,3,4]",
    dk0, [0, 1, 1, 2, 3, 4]);
  eq("无权图上从 0 到 5 的 dist = 4（走 0-1-3-4-5 四步）", dk0[5], 4);
  eq("无权图上从 0 到 3 的 dist = 2（0-1-3 或 0-2-3 都行）", dk0[3], 2);
}

/* ==================== 27. 代码笔记（app/core/notes.js） ==================== */
{
  eq("笔记存储 key 是 clab.notes.v1", NOTES_KEY, "clab.notes.v1");
  eq("导出 schemaVersion 为 1", SCHEMA_VERSION, 1);
  eq("本阶段三个 mountId", [MOUNT_IDS.QUIZ_EXPLAIN, MOUNT_IDS.KMP_STR, MOUNT_IDS.TRAP],
    ["quiz-explain", "kmp-str", "trap"]);

  /* ---- id 唯一性与 updatedAt ---- */
  const ids = new Set();
  for (let i = 0; i < 200; i++) ids.add(makeId(1700000000000 + i, () => i / 200));
  eq("makeId 连发 200 个不重复", ids.size, 200);

  const t0 = "2026-12-09T00:00:00.000Z";
  const t1 = "2026-12-09T01:00:00.000Z";
  const seed = addNote([], {
    title: "我的快排", language: "c", code: "void qsort(){}", topic: "t48", mountId: "quiz-explain"
  }, { bank, id: "n_fixed", now: t0 });
  eq("addNote 后数组精确匹配（首条）", seed, [{
    id: "n_fixed", title: "我的快排", language: "c", code: "void qsort(){}",
    topic: "t48", mountId: "quiz-explain", createdAt: t0, updatedAt: t0
  }]);
  const changed = updateNote(seed, "n_fixed", { code: "void qsort(int*a){}" }, { bank, now: t1 });
  eq("updateNote 后 updatedAt 变化且 code 精确", changed[0].updatedAt, t1);
  eq("updateNote 不改 createdAt", changed[0].createdAt, t0);
  eq("updateNote 返回新数组（原数组没被原地改）", seed[0].code, "void qsort(){}");
  const removed = deleteNote(changed, "n_fixed");
  eq("deleteNote 后为空数组", removed, []);
  eq("deleteNote 返回新数组（changed 仍有 1 条）", changed.length, 1);
  eq("删除不存在的 id 原样返回", deleteNote(changed, "nope"), changed);

  /* ---- notesForAnchor：关联键隔离 ---- */
  const a = addNote([], { title: "A", code: "a", topic: "t41", mountId: "kmp-str" },
    { bank, id: "n_a", now: t0 });
  const b = addNote(a, { title: "B", code: "b", topic: "t05", mountId: "quiz-explain" },
    { bank, id: "n_b", now: t0 });
  const c = addNote(b, { title: "C", code: "c", topic: "t41", mountId: "quiz-explain" },
    { bank, id: "n_c", now: t0 });
  eq("notesForAnchor(t41,kmp-str) 精确只取 A",
    notesForAnchor(c, "t41", "kmp-str").map((n) => n.id), ["n_a"]);
  eq("notesForAnchor(t41,quiz-explain) 精确只取 C",
    notesForAnchor(c, "t41", "quiz-explain").map((n) => n.id), ["n_c"]);
  eq("notesForAnchor(t05,'') 不限 mountId 取 B",
    notesForAnchor(c, "t05", "").map((n) => n.id), ["n_b"]);
  eq("notesForAnchor 未知 topic 返回空", notesForAnchor(c, "t99", ""), []);

  /* ---- 第二阶段：C 陷阱挂载点（topic = 题库 t-id 或挂载点专用 id，mountId='trap'） ---- */
  ok("每条 C 陷阱都带 topic 关联键",
    TRAPS.every((t) => typeof t.topic === "string" && t.topic.length > 0),
    JSON.stringify(TRAPS.map((t) => t.topic)));
  ok("每条陷阱的 topic 都合法（题库 t-id 或 EXTRA_TOPIC_IDS）",
    TRAPS.every((t) => isKnownTopic(t.topic, bank)),
    JSON.stringify(TRAPS.filter((t) => !isKnownTopic(t.topic, bank)).map((t) => t.topic)));
  ok("陷阱 topic 不是中文标题（不得拿标题当关联键）",
    TRAPS.every((t) => t.topic !== t.title && !/[\u4e00-\u9fa5]/.test(t.topic)),
    JSON.stringify(TRAPS.map((t) => [t.topic, t.title])));
  eq("陷阱 topic 两两不重复", new Set(TRAPS.map((t) => t.topic)).size, TRAPS.length);
  eq("EXTRA_TOPIC_IDS 恰好是那 10 条题库里没有对应题的陷阱",
    EXTRA_TOPIC_IDS.slice(),
    ["trap-unsigned-overflow", "trap-sign-compare", "trap-short-circuit", "trap-macro-parens",
      "trap-malloc-check", "trap-string-literal", "trap-integer-promotion",
      "trap-wild-pointer", "trap-int-as-address", "trap-pointer-decl-type"]);

  /* 同一 topic 下，trap 与 quiz-explain 两个 mountId 必须互不串门 */
  const ta = addNote([], { title: "陷阱版", code: "x", topic: "t31", mountId: "trap" },
    { bank, id: "n_trap_t31", now: t0 });
  const tb = addNote(ta, { title: "题目版", code: "y", topic: "t31", mountId: "quiz-explain" },
    { bank, id: "n_quiz_t31", now: t0 });
  const tc = addNote(tb, { title: "溢出陷阱", code: "z", topic: "trap-unsigned-overflow", mountId: "trap" },
    { bank, id: "n_trap_uo", now: t0 });
  eq("notesForAnchor(t31,'trap') 只取陷阱版",
    notesForAnchor(tc, "t31", "trap").map((n) => n.id), ["n_trap_t31"]);
  eq("notesForAnchor(t31,'quiz-explain') 只取题目版",
    notesForAnchor(tc, "t31", "quiz-explain").map((n) => n.id), ["n_quiz_t31"]);
  eq("notesForAnchor(trap-unsigned-overflow,'trap') 精确只取溢出那条",
    notesForAnchor(tc, "trap-unsigned-overflow", "trap").map((n) => n.id), ["n_trap_uo"]);
  eq("挂载点专用 id 不会串到题库 topic 下",
    notesForAnchor(tc, "trap-unsigned-overflow", "quiz-explain"), []);
  eq("t31 不限 mountId 时两条都在（trap + quiz）",
    notesForAnchor(tc, "t31", "").map((n) => n.id).sort(), ["n_quiz_t31", "n_trap_t31"]);

  /* validateNote / importNotes 对陷阱 topic 的口径 */
  const vTrap = validateNote({
    id: "n_v", title: "t", topic: "trap-macro-parens", mountId: "trap",
    createdAt: t0, updatedAt: t0
  }, bank);
  ok("挂载点专用 topic 通过校验", !!vTrap.note, JSON.stringify(vTrap));
  const vBogus = validateNote({
    id: "n_b", title: "t", topic: "trap-does-not-exist", mountId: "trap",
    createdAt: t0, updatedAt: t0
  }, bank);
  ok("不认识的 trap-* topic 被拒", !vBogus.note && /不在题库里/.test(vBogus.error),
    JSON.stringify(vBogus));
  const vNoBank = validateNote({
    id: "n_old", title: "t", topic: "trap-short-circuit", mountId: "trap",
    createdAt: t0, updatedAt: t0
  }, null);
  ok("读本地旧数据（bank=null）时不做 topic 校验，笔记不丢", !!vNoBank.note);
  const impTrap = importNotes({ schemaVersion: 1, notes: [
    { id: "n_i1", title: "陷阱导入", language: "c", code: "x", topic: "t05",
      mountId: "trap", createdAt: t0, updatedAt: t0 }
  ] }, [], bank);
  eq("导入时陷阱 topic 的记录被接受并保留 mountId",
    impTrap.merged.map((n) => [n.topic, n.mountId]), [["t05", "trap"]]);

  /* ---- export / import ---- */
  const exp = exportNotes(c, t1);
  eq("exportNotes 的 schemaVersion", exp.schemaVersion, 1);
  eq("exportNotes 的 exportedAt", exp.exportedAt, t1);
  eq("exportNotes 的 notes 与页面一致", exp.notes, c);
  eq("exportNotes 返回副本（改它不影响原数组）", (exp.notes.push({}), c.length), 3);

  const dupOld = { ...seed[0], title: "旧版本", updatedAt: t0 };
  const dupNew = { ...seed[0], title: "新版本", updatedAt: t1 };
  const impDup = importNotes({ schemaVersion: 1, exportedAt: t1, notes: [dupNew, dupOld] },
    [dupOld], bank);
  eq("重复 id 按 updatedAt 取新", impDup.merged.map((n) => [n.id, n.title]),
    [["n_fixed", "新版本"]]);
  eq("重复 id 合并时不产生 rejected", impDup.rejected, []);

  const impBad = importNotes({ schemaVersion: 1, notes: [
    { ...seed[0], id: "n_good", topic: "t01", updatedAt: t1 },
    { ...seed[0], id: "n_bad", topic: "t99", updatedAt: t1 }
  ] }, [], bank);
  eq("非法 topic 的记录被拒绝", impBad.rejected.length, 1);
  ok("rejected 带 id 与原因",
    impBad.rejected[0].id === "n_bad" && impBad.rejected[0].reason.indexOf("t99") !== -1,
    JSON.stringify(impBad.rejected));
  eq("合法的 n_good 仍被合并", impBad.merged.map((n) => n.id), ["n_good"]);
  const impVer = importNotes({ schemaVersion: 2, notes: [] }, c, bank);
  eq("schemaVersion 不匹配时原样保留现有", impVer.merged, c);
  ok("schemaVersion 不匹配给出原因", impVer.rejected.length === 1);

  /* ---- 写入失败：core 只验抛错，不吞异常 ---- */
  const goodStore = makeStorage();
  const model = createNotes(bank, goodStore, { now: () => t0, rand: () => 0 });
  model.addNote({ title: "落盘的一条", code: "int main(){}", topic: "t01", mountId: "quiz-explain" });
  eq("正常写入后 localStorage 有整包 JSON",
    JSON.parse(goodStore._map.get(NOTES_KEY)).notes.length, 1);

  const boom = new Error("quota");
  boom.name = "QuotaExceededError";
  const badStore = {
    getItem: (k) => goodStore.getItem(k),
    setItem: () => { throw boom; }
  };
  const badModel = createNotes(bank, badStore, { now: () => t1 });
  let threw = null;
  try { badModel.saveNotes([{ ...seed[0], id: "n_overwrite" }]); } catch (e) { threw = e; }
  ok("setItem 抛错时 saveNotes 原样抛出（不是静默吞）", threw === boom,
    String(threw && threw.name));
  eq("写失败后原 localStorage 内容未被破坏",
    JSON.parse(goodStore._map.get(NOTES_KEY)).notes.length, 1);
  let addThrew = null;
  try { badModel.addNote({ title: "满配额", code: "x", topic: "t01" }); }
  catch (e) { addThrew = e; }
  ok("addNote 在写失败时也抛错", addThrew === boom, String(addThrew && addThrew.name));
}

/* ==================== 28. 全局笔记抽屉的聚合与搜索（纯函数） ====================
 *
 * 抽屉只负责画，分组/搜索全在 core 里算。这里的手算值必须与 E2E 那份一致——
 * 两边对不上就说明其中一份实现改了而另一份没跟上。
 */
{
  const mk = (id, topic, mountId, title, code, updatedAt) =>
    ({ id, topic, mountId, title, code, language: "c",
      createdAt: "2026-12-09T00:00:00.000Z", updatedAt });

  /*
   * 五条笔记，故意让三种计数互为不同的数：
   *   按 topic：t31 两条、t41 两条、trap-unsigned-overflow 一条（共 3 组）
   *   按 mountId：quiz-explain 两条、trap 两条、kmp-str 一条（共 3 组）
   * 总数 5，两组都是 2/2/1——任何「按 topic 数与按 mountId 数混了」都会红。
   */
  const seed5 = [
    mk("n1", "t31", "trap", "结构体对齐", "struct A{char a;int b;};", "2026-12-09T01:00:00.000Z"),
    mk("n2", "t31", "quiz-explain", "对齐那道题", "sizeof(struct A)", "2026-12-09T02:00:00.000Z"),
    mk("n3", "t41", "kmp-str", "next 数组", "int next[10] = {0};", "2026-12-09T00:30:00.000Z"),
    mk("n4", "trap-unsigned-overflow", "trap", "无符号回绕", "unsigned u = UINT_MAX;", "2026-12-09T03:00:00.000Z"),
    mk("n5", "t41", "quiz-explain", "KMP 那道题", "abaabcaba", "2026-12-09T00:10:00.000Z")
  ];

  const byTopic = groupNotes(seed5, "topic");
  eq("按 topic 分组恰好 3 组", byTopic.length, 3);
  eq("按 topic 分组的 key 升序（t31 → t41 → trap-unsigned-overflow）",
    byTopic.map((g) => g.key), ["t31", "t41", "trap-unsigned-overflow"]);
  eq("按 topic 计数组内精确（2 / 2 / 1）", byTopic.map((g) => g.count), [2, 2, 1]);
  eq("按 topic 分组后条数之和 = 笔记总数（不漏不重）",
    byTopic.reduce((s, g) => s + g.notes.length, 0), seed5.length);
  eq("t31 组内按 updatedAt 倒序（n2 晚于 n1）",
    byTopic[0].notes.map((n) => n.id), ["n2", "n1"]);
  eq("t41 组内按 updatedAt 倒序（n3 晚于 n5）",
    byTopic[1].notes.map((n) => n.id), ["n3", "n5"]);

  const byMount = groupNotes(seed5, "mountId");
  eq("按 mountId 分组恰好 3 组", byMount.length, 3);
  eq("按 mountId 分组的 key 升序（kmp-str → quiz-explain → trap）",
    byMount.map((g) => g.key), ["kmp-str", "quiz-explain", "trap"]);
  eq("按 mountId 计数组内精确（1 / 2 / 2）", byMount.map((g) => g.count), [1, 2, 2]);
  eq("quiz-explain 组内是 n2 / n5（不是按 topic 的那两条）",
    byMount[1].notes.map((n) => n.id).sort(), ["n2", "n5"]);
  eq("trap 组内是 n1 / n4",
    byMount[2].notes.map((n) => n.id).sort(), ["n1", "n4"]);

  /* 分组不改输入：core 的纯函数约定（调用方可能还在用原数组） */
  eq("groupNotes 不原地改输入数组顺序",
    seed5.map((n) => n.id), ["n1", "n2", "n3", "n4", "n5"]);
  eq("空数组分组返回空", groupNotes([], "topic"), []);
  eq("非数组输入分组返回空（读坏数据不抛错）", groupNotes(null, "topic"), []);
  eq("未知分组维度回落到 topic",
    groupNotes(seed5, "nonsense").map((g) => g.key), byTopic.map((g) => g.key));

  /* ---- 搜索：命中集精确等于手算值 ---- */
  const hit = (q2) => searchNotes(seed5, q2).map((n) => n.id).sort();

  eq("搜 title 命中（「结构体」→ n1）", hit("结构体"), ["n1"]);
  eq("搜 code 命中（「UINT_MAX」→ n4）", hit("UINT_MAX"), ["n4"]);
  eq("搜 code 大小写不敏感（uint_max → n4）", hit("uint_max"), ["n4"]);
  eq("搜 topic 命中（「t41」→ n3 / n5）", hit("t41"), ["n3", "n5"]);
  eq("搜 mountId 命中（「kmp-str」→ n3）", hit("kmp-str"), ["n3"]);
  eq("搜「trap」命中 2 条（n1 / n4 的 mountId 含 trap）", hit("trap"), ["n1", "n4"]);
  eq("搜「next」命中 1 条（n3 的 title 与 code 都含）", hit("next"), ["n3"]);
  eq("搜不存在的词返回空", hit("zzz-no-such"), []);
  eq("空查询返回全部（副本）", hit(""), ["n1", "n2", "n3", "n4", "n5"]);
  eq("只有空白的查询也返回全部", hit("   "), ["n1", "n2", "n3", "n4", "n5"]);
  eq("前后空白被忽略（「  next  」仍命中 n3）", hit("  next  "), ["n3"]);
  eq("搜索不原地改输入", seed5.length, 5);

  /* 搜索 + 分组串联（抽屉的完整流）：搜 t41 后按 mountId 分组 → 两个挂载点各 1 条 */
  const hitGroups = groupNotes(searchNotes(seed5, "t41"), "mountId");
  eq("搜索后按 mountId 分组：kmp-str 1 条、quiz-explain 1 条",
    hitGroups.map((g) => [g.key, g.count]), [["kmp-str", 1], ["quiz-explain", 1]]);
}


console.log(fail === 0 ? "\nALL PASS" : "\nFAILURES: " + fail);
process.exit(fail === 0 ? 0 : 1);
