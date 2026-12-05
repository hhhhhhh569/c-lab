/*
 * core/ 下的纯函数对拍。这些模块不碰 DOM，所以能直接在 Node 里 import 来测。
 * 用法：node tools/test-core.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { esc, highlight } from "../app/core/html.js";
import { longestBorder, buildKmp } from "../app/core/kmp.js";
import { shuffle, pickQuestions, chaptersWithQuestions, grade } from "../app/core/quiz.js";
import { createProgress, sortByBankOrder, LS_KEY } from "../app/core/progress.js";
import { commentsOf, buildSearchIndex, searchIndex, snippetAt } from "../app/core/search.js";
import { godboltUrl, decodeGodboltUrl } from "../app/core/godbolt.js";
import { highlightC } from "../app/core/highlight.js";
import { pushFront, pushBack, removeValue, reverseList } from "../app/core/list.js";

import { PITFALLS } from "../app/data/pitfalls.js";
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

/* ==================== 12. 链表模型 ==================== */
{
  eq("头插", pushFront([2, 3], 1), [1, 2, 3]);
  eq("尾插", pushBack([1, 2], 3), [1, 2, 3]);
  ok("头插不改原数组", (() => { const a = [2]; pushFront(a, 1); return a.length === 1; })());

  const head = removeValue([1, 2, 3], 1);
  eq("删头结点成功", head.nodes, [2, 3]);
  ok("删头结点标记 wasHead", head.wasHead === true);

  const mid = removeValue([1, 2, 3], 2);
  eq("删中间结点", mid.nodes, [1, 3]);
  ok("删中间结点不是 wasHead", mid.wasHead === false);

  const none = removeValue([1, 2], 9);
  ok("找不到时 found=false", none.found === false);
  eq("找不到时链表不变", none.nodes, [1, 2]);

  const rev = reverseList([1, 2, 3]);
  eq("反转", rev.nodes, [3, 2, 1]);
  ok("反转标记 changed", rev.changed === true);
  ok("长度 1 不反转", reverseList([1]).changed === false);
  ok("空链表不反转", reverseList([]).changed === false);
}

console.log(fail === 0 ? "\nALL PASS" : "\nFAILURES: " + fail);
process.exit(fail === 0 ? 0 : 1);
