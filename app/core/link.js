/*
 * 「做题 ↔ 看动画」的联动规则：纯函数。
 *
 * 两个方向：
 *   题 → 动画：某道题错了，解析里出现「看这一步的动画」，
 *             直接跳到单链表页签并预置到对应操作的那一步。
 *   动画 → 题：动画每步下方出现「练一道相关的题」，
 *             跳到自测页并过滤到对应知识点。
 *
 * 关键设计：**锚点用 mark（语义），不用步骤序号**。
 *   步骤序号会随动画实现变化——加一步讲解、删一步过渡就整体错位，
 *   于是「删除头结点的悬空那一步」这个链接会静默跳到别的步骤上。
 *   用谓词（snap 里有 dangling、代码里出现 head = head->next）找落点，
 *   增删相邻步骤都不会影响它落对地方。
 *
 * 本模块不碰 DOM，所以「某个 mark 到底能不能在某个操作里找到落点」
 * 可以直接把操作跑一遍、用断言验证——这是防止「链接指向不存在的步骤」的唯一可靠办法。
 */

/**
 * mark 表：每个 mark 是一个「在某一步上为真」的谓词。
 * test 收到的是 core/list.js 的 step（{code, note, snap}）。
 *
 * **顺序有意义：越具体的排前面。** 两个地方依赖它：
 *   resolveStep 找落点时按表序取第一个命中；syncHash 把当前步写回地址栏时同理。
 * 把「看快照状态」的 dangling 排在「看代码文本」的 free 之前，是因为
 * free 那一步的快照**同时**带 dangling——若 free 在前，从 mark=dangling 的链接
 * 进来后地址栏会被立刻改写成 mark=free，分享出去的链接形态就悄悄变了。
 */
export const MARKS = [
  {
    key: "dangling",
    label: "free 之后的悬空指针",
    // 快照里带了 dangling，说明这一刻某个指针还存着刚被释放的地址
    test: (s) => !!(s.snap && s.snap.dangling)
  },
  {
    key: "head-delete",
    label: "改 head 本身那一步",
    test: (s) => typeof s.code === "string" && /head\s*=\s*head\s*->\s*next/.test(s.code)
  },
  {
    key: "self-loop",
    label: "先改 head 导致自环",
    /*
     * 必须从**快照**判断有没有自环，不能只看代码文本。
     * 教训：最初写成 /p->next = head/ 的正则，结果头插的「正确那一步」
     * （p->next = head; 把原链接到新结点后面）也命中了它——同一个代码片段
     * 在正确顺序里是接链、在错误顺序里是自环，文本一样而语义相反。
     * 改成「head 的 next 指回自己」，只有真的成环才为真。
     */
    test: (s) => {
      if (!s.snap || s.snap.head === null || s.snap.head === undefined) return false;
      const head = s.snap.nodes.find((n) => n.id === s.snap.head);
      return !!head && head.next === head.id;
    }
  },
  {
    key: "free",
    label: "free 那一步",
    test: (s) => typeof s.code === "string" && /free\s*\(/.test(s.code)
  }
];

/** 有哪些 mark（供测试与 UI 校验用）。 */
export const MARK_KEYS = MARKS.map((m) => m.key);

/** mark 的中文名；未知 mark 返回 null。 */
export function markLabel(key) {
  const m = MARKS.find((x) => x.key === key);
  return m ? m.label : null;
}

/**
 * 在一组步骤里找出某个 mark 的落点序号。
 *
 * @param {Array} steps core/list.js 产出的步骤数组
 * @param {{mark?:string, step?:number}} target
 * @returns {number|null} 步骤下标（0 起）；步骤为空、或**指定了 mark 但找不到**时返回 null
 *
 * 优先级：显式 step > mark > 开头。
 * 显式 step 先看是因为它由调用方直接给出（调试/高级用法）；
 * 越界会被夹到合法范围而不是返回 null——「跳到末尾」比「什么都不跳」更接近意图。
 *
 * 「没给任何目标」返回 0 而不是 null：调用方拿到的语义是「这一步的存在性没问题，
 * 从开头放」。若返回 null，调用方就得自己区分「没有落点」与「从开头开始」，
 * 这个区分在 play() 里没有意义，却会让「链接一定会落到某一步」这条不变量失效。
 * 真正该返回 null 的只有两种情况：步骤为空，以及给了 mark 但这一步不存在——
 * 后者意味着链接指向了一个已经改掉的动画，必须让调用方知道。
 */
export function resolveStep(steps, target) {
  const t = target || {};
  if (!Array.isArray(steps) || steps.length === 0) return null;

  if (typeof t.step === "number" && isFinite(t.step) && t.step >= 0) {
    return Math.max(0, Math.min(steps.length - 1, Math.floor(t.step)));
  }

  if (t.mark) {
    const m = MARKS.find((x) => x.key === t.mark);
    if (!m) return null;
    for (let i = 0; i < steps.length; i++) {
      if (m.test(steps[i])) return i;
    }
    return null;
  }

  return 0;
}

/**
 * 题 → 动画：知识点该看哪个操作的哪一步。
 *
 * topic id 取自 data/questions.json 的 topics。这里**只列真有对应关系的题**：
 * 硬凑一个「相关题」比不提供更糟——学生点过去看到的是一道无关的题，
 * 以后就再也不信这个按钮了。没有映射的题就不显示动画按钮。
 *
 * op 取值必须与 core/list.js 的操作名一致（front/back/del/rev/wrong），
 * 这点有断言盯着：拿着这里的 op 去跑一遍，mark 必须能落到某一步上。
 */
export const TOPIC_TO_ANIM = [
  // free 之后指针仍存着旧地址 → 删除操作里 free 那一步
  { topic: "t28", op: "del", mark: "dangling" },
  // 悬空指针的另一种来源（返回局部数组地址）→ 同一处机制，看删除时的悬空
  { topic: "t29", op: "del", mark: "dangling" },
  // 删除头结点要单独判一次 → 直接停在「改 head 本身」那一步
  { topic: "t32", op: "del", mark: "head-delete" },
  // 头插 O(1) → 头插的两步
  { topic: "t37", op: "front", mark: null },
  // 指针是「带类型的地址」→ 反转时改的是 next 域，看得见指针在动
  { topic: "t25", op: "rev", mark: null },
  // 二级指针改指针本身 → 反例：先改 head 导致自环，正是「改错了那个指针」
  { topic: "t27", op: "wrong", mark: "self-loop" }
];

/**
 * 动画 → 题：某个操作（停在某一步时）该练哪道题。
 *
 * mark 优先于 op：停在「悬空」那一步时最该练的是 t28（free 不置空），
 * 而停在「改 head」那一步时最该练的是 t32（删除头结点的特殊分支）。
 * 这正是「不再猜、直接送到对的那一步」的意思——同一个删除动画，
 * 停在不同步骤推荐的题是不一样的。
 */
export const ANIM_TO_TOPIC = [
  { op: "del", mark: "dangling", topic: "t28" },
  { op: "del", mark: "head-delete", topic: "t32" },
  { op: "del", mark: null, topic: "t32" },
  { op: "front", mark: null, topic: "t37" },
  // 尾插没有独立的知识点，用「头插是 O(1)」作对照——尾插动画的讲解本身就在强调
  // 「走的这一路就是尾插 O(n) 的来源」，看点正是它与头插的复杂度差。
  { op: "back", mark: null, topic: "t37" },
  { op: "rev", mark: null, topic: "t25" },
  { op: "wrong", mark: null, topic: "t27" }
];

/** 链表演示页支持的操作名（与 ui/list-demo.js 的按钮一一对应）。 */
export const OPS = ["front", "back", "del", "rev", "wrong"];

/** op 的中文名，动作文案要用。 */
export const OP_LABEL = {
  front: "头插",
  back: "尾插",
  del: "按值删除",
  rev: "反转",
  wrong: "反例：顺序写错"
};

/**
 * 给定知识点，返回「看动画」目标；没有对应关系时返回 null。
 * @param {string} topicId
 * @param {{mark?:string, step?:number}} [opts] 覆盖 mark/step（诊断推荐用得上）
 */
export function animForTopic(topicId, opts) {
  const hit = TOPIC_TO_ANIM.find((x) => x.topic === topicId);
  if (!hit) return null;
  const o = opts || {};
  return {
    panel: "list",
    op: hit.op,
    mark: "mark" in o ? o.mark : hit.mark,
    step: "step" in o ? o.step : null,
    label: "看这一步的动画：" + OP_LABEL[hit.op] + (hit.mark ? "（" + markLabel(hit.mark) + "）" : "")
  };
}

/**
 * 给定「当前在看哪个操作的哪一步」，返回该练的知识点。
 * @param {string} op
 * @param {number|null} stepIdx 当前步骤下标
 * @param {Array} [steps] 当前步骤数组（用来判断这一步命中了哪个 mark）
 * @returns {{topic:string, label:string, mark:string|null}|null}
 *
 * 判定顺序：先看当前步命中哪些 mark，取表里第一个匹配且带 mark 的条目；
 * 都不命中再退回该 op 的无 mark 兜底条目。
 */
export function topicForAnim(op, stepIdx, steps) {
  const cur = Array.isArray(steps) && typeof stepIdx === "number" ? steps[stepIdx] : null;

  // 当前步命中了哪些 mark（可能有多个，按 MARKS 顺序取最具体的那个）
  const hitMarks = [];
  if (cur) {
    MARKS.forEach((m) => { if (m.test(cur)) hitMarks.push(m.key); });
  }

  for (let i = 0; i < hitMarks.length; i++) {
    const mk = hitMarks[i];
    const entry = ANIM_TO_TOPIC.find((x) => x.op === op && x.mark === mk);
    if (entry) return { topic: entry.topic, label: "练一道相关的题", mark: mk };
  }

  const fallback = ANIM_TO_TOPIC.find((x) => x.op === op && x.mark === null);
  if (!fallback) return null;
  return { topic: fallback.topic, label: "练一道相关的题", mark: null };
}

/**
 * 把「知识点 → 动画目标」整条链走完，得到一个可以直接写进地址栏的 hash 状态。
 * 诊断推荐用它：不用猜学生该看什么，直接给出落点的 hash。
 * @returns {{state:object, label:string}|null}
 */
export function animStateForTopic(topicId, opts) {
  const a = animForTopic(topicId, opts);
  if (!a) return null;
  return {
    state: { panel: "list", op: a.op, mark: a.mark, step: a.step },
    label: a.label
  };
}

/** 「练一道相关的题」的 hash 状态：自测页 + 按知识点过滤。 */
export function quizStateForTopic(topicId) {
  if (!topicId) return null;
  // mode 必须是 topic：写成 chapter 会让自测页按「章节」抽题，
  // 结果带出一整章的题，而不是这一个知识点的那几道（链接就白做了）
  return { panel: "quiz", topic: topicId, mode: "topic" };
}

/*
 * ---------- 状态工厂 ----------
 *
 * **全站所有「跳转」都必须用这里的函数产出状态，再交给 router.go。**
 * 不允许任何面板自己拼 hash 或直接调 switchTab——那会立刻出现第二条路径，
 * 于是「地址栏有没有跟上」取决于你走的是哪条路，久了一定对不齐。
 *
 * 这几个工厂存在的原因还有一个：状态字段名必须与 core/hash.js 的 schema 一致。
 * 散在各处手写对象字面量时，把 topic 拼成 topicId、step 拼成字符串这类错误
 * 不会抛异常，只会让链接「写进 hash 但 router 解析不出来」——假成功。
 * 收拢到一处才有唯一的地方做校验（见 test-core 的 stateRoundTrip 断言）。
 */

/** 只切页签（没有额外状态）。 */
export function tabState(panel) {
  if (!panel) return null;
  return { panel: panel };
}

/** KMP 页 + 预置模式串。 */
export function kmpState(seq) {
  if (!seq) return null;
  return { panel: "kmp", kmp: seq };
}

/** 自测页 + 重做一组显式 id 的题（推荐卡的「重做这 N 道」）。 */
export function retryState(ids) {
  if (!ids || ids.length === 0) return null;
  return { panel: "quiz", retry: ids.join(",") };
}

/** 自测页 + 指定抽题模式（下拉框里那几个模式，深链与「用户手动改了」都用它）。 */
export function quizModeState(mode) {
  if (!mode) return null;
  return { panel: "quiz", mode: mode };
}

/** 搜索结果命中的目标：页签（代码类结果额外带代码段序号）。 */
export function searchHitState(panel, codeIdx) {
  if (!panel) return null;
  const s = { panel: panel };
  if (panel === "codes" && typeof codeIdx === "number" && codeIdx >= 0) s.code = codeIdx;
  return s;
}

