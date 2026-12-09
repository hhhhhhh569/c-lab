/* 自测面板：抽题、答题、错题本与知识点进度条。 */
import { $, el } from "./dom.js";
import { esc } from "../core/html.js";
import { pickQuestions, chaptersWithQuestions } from "../core/quiz.js";
import { sortByBankOrder } from "../core/progress.js";
import { recommend } from "../core/recommend.js";
import {
  animForTopic, animStateForTopic, quizStateForTopic,
  retryState, kmpState, quizModeState, tabState
} from "../core/link.js";

/**
 * @param {object} bank            题库
 * @param {object} progress        core/progress.js 的实例
 * @param {Function} onAnswered    答完一题后的回调（刷新搜索索引等）
 * @param {{navigate?:Function, syncHash?:Function, notes?:{api:object,mount:Function}}} [hooks]
 *   notes.api / notes.mount 是代码笔记的公共模型与公共折叠组件：
 *   每题解析下方用它挂「我的版本」，关联键 = q.topic + 'quiz-explain'。
 *   navigate(state) 是**唯一**的跳转入口：推荐卡片的动作、解析里的动画按钮
 *   都先算出目标 state（用 core/link.js 的工厂），再交给它。
 *   早先这里是 switchTab / kmpLoad / gotoAnim 三个各管一段的回调，
 *   于是「点推荐卡」成为一条不写 hash 的旁路——刷新后状态全丢，
 *   而页面上看不出来。现在只留一个入口，hash 与 UI 不可能再对不齐。
 *   缺省时按钮仍然渲染，但点了不会有反应（测试里就是这样跑）。
 *   syncHash(state) 把当前所在状态写回地址栏。
 */
export function initQuiz(bank, progress, onAnswered, hooks) {
  const hk = hooks || {};
  const quizList = $("quizList");
  const qDoneEl = $("qDone");
  const qTotalEl = $("qTotal");
  const qRightEl = $("qRight");
  const qWrongNEl = $("qWrongN");
  const qBarEl = $("qBar");
  const modeSelect = $("modeSelect");
  const chapterSelect = $("chapterSelect");
  const modeHint = $("modeHint");

  const mDoneEl = $("mDone");
  const mTotalEl = $("mTotal");
  const mBarEl = $("mBar");

  const dueBar = $("dueBar");
  const dueNEl = $("qDueN");
  const dueNoteEl = $("qDueNote");

  let quizSet = [];
  let quizState = [];
  /*
   * 当前这一组是不是「推荐区点进来的重做题」。
   * 单独记一个标记，而不是把 "custom" 塞进 modeSelect：那会让下拉框出现一个
   * 用户无法主动选中的幽灵选项，也会让 renderMeta 的提示跟下拉框对不上。
   */
  let retrySet = false;
  /*
   * 今天到期题的 id 顺序（逾期久的在前）。
   * 缓存起来而不是每次现算：一组题做完的过程中会反复调 renderMeta / renderReco，
   * 而 dueToday 的排序每次都要遍历记录；更要紧的是——如果每题答完都重算，
   * 「本组还剩几道没复习」这类判断会被途中变化的到期集合搞乱。
   */
  let dueList = [];
  /*
   * 当前按知识点过滤的 topic id（动画页跳过来时设置）。
   * 与 retrySet 分开记：retrySet 的题来自显式 id 列表，topicFilter 的题来自知识点筛选，
   * 两者混进一个变量会导致「重做推荐」和「按知识点练」互相覆盖。
   */
  let topicFilter = null;
  /*
   * 被强迫的抽题模式（deep link / 联动入口用）。
   *
   * 为什么需要它：下拉框里没有「按知识点」这个选项（那是给链接用的，不是让用户选的），
   * 而 `select.value = "topic"` 在浏览器里会被当成「不存在的选项」→ value 变成空串，
   * 于是 runQuiz 读到的模式是 ""，工作完全不对。所以模式不靠下拉框承载，
   * 而是「下拉框值」与「外部指定值」两者取其一：modeOverride 优先。
   * 用户自己动下拉框时 modeOverride 必须清掉，否则他选了「全部题目」也没反应。
   */
  let modeOverride = null;

  /** 当前生效的抽题模式。 */
  function currentMode() {
    if (retrySet) return "custom";
    return modeOverride || modeSelect.value;
  }

  /* ---------- 进度条 ---------- */
  function renderMastery() {
    const m = progress.mastery();
    mDoneEl.textContent = m.done;
    mTotalEl.textContent = m.total;
    mBarEl.style.width = m.percent + "%";
  }

  /* ---------- 章节下拉：只列出真有题的章节 ---------- */
  function fillChapters() {
    chapterSelect.innerHTML = "";
    chaptersWithQuestions(bank).forEach((ch) => {
      const o = el("option", "", ch);
      o.value = ch;
      chapterSelect.appendChild(o);
    });
  }

  /* ---------- 今日复习（间隔重复） ---------- */
  /*
   * 刷新到期数量与提示。
   * dueList 在每次开新一组题时重算（见 runQuiz），这里只负责画出来。
   */
  function renderDue() {
    if (!dueBar) return;
    dueBar.classList.remove("hidden");
    dueNEl.textContent = dueList.length;
    if (dueList.length === 0) {
      dueNoteEl.textContent = dueList.length === 0 && progress.wrong.length === 0
        ? "错题本是空的——先去做几道，做错的题明天就会出现在这里"
        : "今天没有到期的题，明天再来";
    } else {
      const overdue = dueList.filter((x) => x.overdueDays > 0).length;
      dueNoteEl.textContent = overdue > 0
        ? "其中 " + overdue + " 道已逾期（逾期越久越先复习）"
        : "答对一次推后 1 天，再对 3 天，再对 7 天；答错重置";
    }
  }

  /** 从到期列表重新抽一组题，并切到 due 模式。 */
  function startDue() {
    retrySet = false;
    topicFilter = null;
    modeOverride = null;
    dueList = progress.dueToday();
    modeSelect.value = "due";
    runQuiz(dueList.map((x) => x.id));
  }

  function renderMeta() {
    /*
     * 用 currentMode() 而不是 modeSelect.value：按知识点练时 modeOverride 才是真相源，
     * 下拉框里根本没有对应的 option（去了也读不出正确值）。
     */
    const mode = currentMode();
    chapterSelect.style.display = mode === "chapter" ? "" : "none";
    qWrongNEl.textContent = progress.wrong.length;
    renderMastery();
    renderDue();
    modeHint.textContent = retrySet
      ? "重做推荐里的 " + quizSet.length + " 道"
      : mode === "topic"
        ? (quizSet.length
          ? "只练「" + progress.topicName(topicFilter) + "」：" + quizSet.length + " 道"
          : "这个知识点暂时没有题目")
        : mode === "due"
          ? (quizSet.length ? "今天到期 " + quizSet.length + " 道" : "今天没有到期的题——明天再来")
          : mode === "all"
            ? "共 " + bank.questions.length + " 道"
            : mode === "wrong" && progress.wrong.length === 0
              ? "错题本是空的——先在别的模式里做错几道"
              : "";
  }

  /* ---------- 一组的开始与渲染 ---------- */
  function startQuiz() {
    retrySet = false;
    topicFilter = null;
    modeOverride = null;
    runQuiz();
  }

  /** 由推荐卡片的「重做这 N 道」调用：直接按 id 组一组题。 */
  function startRetry(ids) {
    retrySet = true;
    topicFilter = null;
    modeOverride = null;
    runQuiz(ids);
  }

  /**
   * 当前「抽题形态」的 hash 状态。
   *
   * 与真正抽题用同一套判断（retrySet > topicFilter > 模式），
   * 这样地址栏描述的一定是页面上正在发生的事，不会两处各写一份而漂移。
   */
  function formState() {
    if (retrySet) return retryState(quizSet.map((q) => q.id));
    if (topicFilter) return quizStateForTopic(topicFilter);
    return quizModeState(currentMode());
  }

  /**
   * 用户**自己**改了抽题形态（动下拉框、点今日复习、点开始）时，把新形态写回地址栏。
   *
   * 为什么这些要同步、而 router 调进来的那些不要：router.go 已经写过一遍了，
   * 再写是多余；而用户手动改的时候没有任何人会写——不同步的话，
   * 地址栏还停在旧状态，刷新后看到的和刚才屏幕上的不一样，分享出去更是另一个页面。
   */
  function syncForm() {
    if (!hk.syncHash) return;
    const st = formState();
    if (st) hk.syncHash(st);
  }

  /**
   * 由 hash 深链调用：把抽题模式设成指定值再组题。
   *
   * 与直接写 modeSelect.value 的区别：下拉框里没有 "topic" 这个 option
   * （那是给链接用的，不是让用户选的），在浏览器里 `select.value = "topic"`
   * 会被当成不存在的选项而变成空串，于是抽题逻辑读到 "" 什么都不对。
   * 所以模式走 modeOverride，下拉框只表示「用户手动选的那个」。
   */
  function setMode(mode) {
    if (!mode) return;
    retrySet = false;
    topicFilter = null;
    modeOverride = mode;
    // 下拉框里真有这个 option 时也同步上，否则界面与状态看起来会不一致
    // （桩里的 select 不做选项校验，所以「有没有这个选项」只能按 value 判断）
    if (modeSelect.children.some && modeSelect.children.some((o) => o.value === mode)) {
      modeSelect.value = mode;
    }
    runQuiz();
  }

  /**
   * 由动画页「练一道相关的题」或 hash 深链调用：只抽某个知识点的题。
   * @param {string} topic topic id
   */
  function filterTopic(topic) {
    if (!topic) return;
    retrySet = false;
    topicFilter = topic;
    modeOverride = "topic";
    runQuiz();
  }

  /** 深链指向某道具体的题时，把它滚到视野里并高亮一下。 */
  function focusQuestion(qid) {
    if (!qid) return null;
    /*
     * 变量不能叫 boxes——那会遮蔽同作用域里的 boxes() 函数，
     * 于是 `const boxes = boxes()` 在初始化前自引用，直接抛 TDZ 错误。
     */
    const hits = boxes().filter((b) => {
      const i = Number(b.getAttribute("data-qi"));
      return quizSet[i] && quizSet[i].id === qid;
    });
    const box = hits[0];
    if (!box) return null;
    if (box.scrollIntoView) box.scrollIntoView({ block: "center" });
    box.classList.add("focused");
    return qid;
  }

  function runQuiz(customIds) {
    // 每次开新一组都重算到期集合：上一组答对/答错的题会改变自己的到期日
    dueList = progress.dueToday();
    const mode = currentMode();
    /*
     * 三种「按 id 列表 / 按知识点」的模式共用一个分支：
     *   custom —— 推荐卡片的「重做这 N 道」
     *   due    —— 今日复习
     *   topic  —— 动画页跳过来，按知识点过滤
     */
    const r = (mode === "custom" || mode === "due" || mode === "topic")
      ? pickQuestions(mode, {
        ids: mode === "due" ? dueList.map((x) => x.id) : customIds,
        topic: mode === "topic" ? topicFilter : null
      }, { bank, wrong: progress.wrong })
      : pickQuestions(mode, { chapter: chapterSelect.value }, {
        bank,
        wrong: progress.wrong
      });
    quizSet = r.list;
    quizState = quizSet.map(() => ({ answered: false, right: false, picked: -1 }));
    // 先刷元信息：modeHint 要说明「这是推荐题」，它依赖 quizSet.length 与 retrySet
    renderMeta();
    renderQuiz();
  }

  function updateScore() {
    const done = quizState.filter((s) => s.answered).length;
    const right = quizState.filter((s) => s.right).length;
    qDoneEl.textContent = done;
    qRightEl.textContent = right;
    qBarEl.style.width = quizSet.length ? (done / quizSet.length * 100) + "%" : "0%";
  }

  function emptyNotice() {
    const em = el("div", "empty-big");
    if (retrySet) {
      // 推荐里的题可能刚被答对清出错题本，这时按 id 就抽不到东西了
      em.innerHTML = "这几道题已经不在错题本里了。<br>说明你已经做对了——换个模式继续。";
    } else if (modeSelect.value === "due") {
      em.innerHTML = "今天没有到期的题。<br>" +
        "间隔重复的节奏就是这样：答对一次推后 1 天、再对推 3 天、再对推 7 天，" +
        "所以明天再来。想多练就切到别的模式。";
    } else if (modeSelect.value === "wrong") {
      em.innerHTML = "错题本还是空的。<br>先去「随机 10 题」做几道，答错的会自动进这里。";
    } else if (modeSelect.value === "chapter") {
      em.innerHTML = "这个章节暂时没有题目。<br>换一个章节，或在 <code>data/questions.json</code> 里补几道。";
    } else {
      em.innerHTML = "没有可抽的题目。";
    }
    return em;
  }

  /* ---------- 诊断推荐区 ---------- */
  /*
   * 出现时机：这一组题全部答完之后。
   * 不常驻的理由：一组题还没做完时，错题本反映的是「上一次练习」的旧结果，
   * 拿它来推荐会指错方向；做完了才是一次完整的观测。
   * 代价是「全部题目」模式下要答完 48 道才出现——所以下面额外放宽了一条：
   * 只要本组已经出现过错题（错题本里确实有本组的题），就提前给出来。
   */
  function recoDue() {
    if (quizState.length === 0) return false;
    if (quizState.every((s) => s.answered)) return true;
    const inSet = progress.wrong.some((id) => quizSet.some((q) => q.id === id));
    return inSet && quizState.some((s) => s.answered);
  }

  function renderReco() {
    const box = $("quizReco");
    if (!box) return;
    box.innerHTML = "";
    const r = recommend(bank, progress.wrong, { limit: 4 });
    if (!recoDue() || r.cards.length === 0) {
      box.classList.add("hidden");
      return;
    }
    box.classList.remove("hidden");

    const head = el("div", "reco-head");
    const h = el("h3", "", "接下来练什么");
    const sub = el("span", "reco-sub", "错题本里 " + r.total + " 道，按知识点归了 " + r.cards.length + " 类");
    head.appendChild(h);
    head.appendChild(sub);
    box.appendChild(head);
    const why = el("p", "reco-sub", "这不是随机推荐：下面是按你的错题知识点推的，每题都指到能看懂它那个页签。");
    box.appendChild(why);

    r.cards.forEach((card) => {
      const c = el("div", "reco-card");
      const t = el("p", "reco-title");
      t.innerHTML = esc(card.title) + ' <span class="reco-n">×' + card.count + "</span>";
      const reason = el("p", "reco-reason", card.reason);
      const tip = el("p", "reco-tip", card.tip);
      const acts = el("div", "reco-actions");
      card.actions.forEach((a) => {
        const b = el("button", "btn ghost", a.label);
        b.type = "button";
        b.addEventListener("click", () => runAction(a));
        acts.appendChild(b);
      });
      c.appendChild(t);
      c.appendChild(reason);
      c.appendChild(tip);
      c.appendChild(acts);
      box.appendChild(c);
    });

    if (r.more > 0) {
      const more = el("p", "reco-more", "还有 " + r.more + " 类错题没列出来——先解决上面这些，再回来看。");
      box.appendChild(more);
    }
  }

  /** 推荐卡片上的动作：跳页签 / 载入 KMP 串 / 重做指定题。 */
  function runAction(a) {
    /*
     * 三种动作都换算成**同一个 state 形态**再交给 navigate。
     * 特别注意重做：「只在本页重新组题」是不够的——那样地址栏还停在前一个状态，
     * 刷新就回到推荐前的样子。走 retryState 后，链接能复现「重做这几道」。
     */
    let st = null;
    if (a.kind === "tab") st = tabState(a.tab);
    else if (a.kind === "kmp") st = kmpState(a.preset);
    else if (a.kind === "retry") st = retryState(a.ids);

    if (st && hk.navigate) hk.navigate(st);
    // 没有 navigate（测试里不注入钩子）时，重做至少要能在本页生效，不能点了没反应
    else if (a.kind === "retry") startRetry(a.ids);
  }

  function renderQuiz() {
    quizList.innerHTML = "";
    qTotalEl.textContent = quizSet.length;
    updateScore();
    renderReco();

    if (quizSet.length === 0) {
      quizList.appendChild(emptyNotice());
      return;
    }

    quizSet.forEach((item, qi) => {
      const box = el("div", "qbox");

      const num = el("div", "qnum");
      num.innerHTML = "第 " + (qi + 1) + " 题" +
        '<span class="tag d' + item.difficulty + '">难度 ' + item.difficulty + "</span>" +
        '<span class="tag">' + esc(progress.topicName(item.topic)) + "</span>";

      const qtext = el("div", "qtext");
      qtext.innerHTML = item.q;

      const opts = el("div", "opts");
      const explain = el("div", "explain");
      explain.innerHTML = "<b>解析：</b>" + item.explain;
      // 「为什么其他选项错」— 这是自学工具和普通题库 App 的核心差别
      const whyNotBox = el("div", "whynot");
      const whyNotList = el("ul", "whynot-list");
      const wrongIdxs = [0, 1, 2, 3].filter((i) => i !== item.answer);
      let hasWhyNot = false;
      wrongIdxs.forEach((i) => {
        const reason = item.whyNot && item.whyNot[i];
        if (!reason) return;
        hasWhyNot = true;
        const li = el("li");
        li.innerHTML = '<b class="wn-opt">' + String.fromCharCode(65 + i) + ". " + item.options[i] +
          "</b><span class=\"wn-why\">" + reason + "</span>";
        whyNotList.appendChild(li);
      });
      if (hasWhyNot) {
        const head = el("div", "whynot-head", "其它选项为什么不对");
        whyNotBox.appendChild(head);
        whyNotBox.appendChild(whyNotList);
      }

      /*
       * 「看这一步的动画」按钮：只有该知识点真有对应动画时才出现。
       * 硬凑一个按钮比不提供更糟——点过去看到无关内容，以后就再也不点了。
       * 答错时才显示（用户自己的要求：答错 → 解析里多一个按钮），
       * 因为答对的人不需要补这一步；同时它也只回答错的场景才符合「哪里不懂看哪里」。
       */
      const anim = animForTopic(item.topic);
      const animBar = el("div", "anim-link");
      if (anim && hk.navigate) {
        const ab = el("button", "btn ghost link-btn", anim.label + " →");
        ab.type = "button";
        ab.title = "跳到链表演示页并停在对应那一步";
        ab.addEventListener("click", () => {
          /*
           * 用 animStateForTopic 把「知识点 → 操作 + 语义落点」整条链走完，
           * 而不是只传 topic 让下游再算一遍：下游各自实现时，
           * 这条链的每一段都可能被简化成「先跳页签再说」。
           */
          const a2 = animStateForTopic(item.topic);
          if (a2) hk.navigate(a2.state);
        });
        animBar.appendChild(ab);
        animBar.appendChild(el("span", "link-note",
          "做错了说明这一步没真懂，看动画比再看一遍文字管用。"));
      }

      const btns = [];
      /*
       * 把「答这道题」抽成一个具名函数，键盘和鼠标都走它。
       * 这样无障碍支持不是另写一套逻辑，而是给同一逻辑多加一个入口。
       */
      function answer(oi) {
        if (quizState[qi].answered) return;
        const b = btns[oi];
        if (!b) return;
        const right = oi === item.answer;
        quizState[qi] = { answered: true, right, picked: oi };

        btns.forEach((x, xi) => {
          x.disabled = true;
          if (xi === item.answer) x.classList.add("right");
        });
        if (!right) b.classList.add("wrong");

        if (right) {
          progress.clearWrong(item.id);
          progress.tryMarkMastered(item.topic);
        } else {
          progress.markWrong(item.id);
        }
        /*
         * 无论对错都记一次复习：这就是间隔重复的「观测点」。
         * 答对推进到下一档（1 → 3 → 7 天），答错把连续答对清零、明天再来。
         * 注意答对只是从**错题本**移除，记录本身保留——离开错题本不等于不用复习。
         */
        progress.review(item.id, right);

        explain.classList.add("show");
        if (hasWhyNot) whyNotBox.classList.add("show");
        /*
         * 动画按钮只在**答错**时出现。答对的人不需要补这一步，
         * 而且「哪里不懂看哪里」的入口越克制，点它的人越会认真看。
         */
        if (!right && animBar.children.length) animBar.classList.add("show");
        renderMeta();
        updateScore();
        // 答完一题就可能满足「推荐条件」，所以这里也要重算一次
        renderReco();
        if (onAnswered) onAnswered();
      }

      item.options.forEach((text, oi) => {
        const b = el("button", "opt", String.fromCharCode(65 + oi) + ". " + text);
        b.type = "button";
        // 让屏幕阅读器和键盘都能定位到「第几题第几个选项」
        b.setAttribute("aria-label",
          "第 " + (qi + 1) + " 题，选项 " + String.fromCharCode(65 + oi) + "：" + text);
        b.addEventListener("click", () => answer(oi));
        btns.push(b);
        opts.appendChild(b);
      });
      // 键盘用：把这一题的按钮挂到 box 上，供全局 keydown 找到
      box._btns = btns;
      box._answer = answer;
      box.setAttribute("data-qi", String(qi));

      box.appendChild(num);
      box.appendChild(qtext);
      box.appendChild(opts);
      box.appendChild(explain);
      box.appendChild(animBar);
      box.appendChild(whyNotBox);

      /* 代码笔记：公共组件，一行挂载。只在答题后展开（解析可见时才出现）。 */
      if (hk.notes && hk.notes.api && hk.notes.mount) {
        const notesHost = el("div", "qnotes");
        hk.notes.mount(notesHost, {
          topic: item.topic, mountId: "quiz-explain", title: "我的版本（这道题）"
        }, hk.notes.api);
        box.appendChild(notesHost);
      }
      quizList.appendChild(box);
    });
  }

  /* ---------- 交互挂钩 ---------- */
  /*
   * 以下四个都是「用户自己发起的抽题形态改变」，改完要把新形态写回地址栏
   * （syncForm）。router 调进来的那几路不写——router.go 已经写过一遍了。
   */
  $("qStart").addEventListener("click", () => { startQuiz(); syncForm(); });

  // 「今日复习」快捷入口：点了直接组一组到期题
  if ($("qDue")) $("qDue").addEventListener("click", () => { startDue(); syncForm(); });

  $("qReset").addEventListener("click", () => {
    // 重做本组：只清本组状态，不动错题本
    quizState = quizSet.map(() => ({ answered: false, right: false, picked: -1 }));
    renderQuiz();
  });

  modeSelect.addEventListener("change", () => {
    /*
     * 用户自己动了下拉框 = 明确表达了新的抽题意图，
     * 所以必须清掉 deep link / 联动入口留下的 modeOverride，
     * 否则他选了「全部题目」也会被上一轮的 topic 模式顶着，点了没反应。
     */
    modeOverride = null;
    topicFilter = null;
    renderMeta();
    startQuiz();
    // 用户手动改模式后，地址栏应变成「quiz + 该模式」，而不是留着旧 topic
    syncForm();
  });

  $("mReset").addEventListener("click", () => {
    if (!confirm("清空所有进度（错题本 + 已掌握知识点）？")) return;
    progress.setState({ wrong: [], mastered: [] });
    renderMeta();
    renderQuiz();
  });

  /* ---------- 键盘操作 ---------- */
  /*
   * 无障碍：题目选项本来就是 <button>（不是 div），Tab 能聚焦、屏幕阅读器能读；
   * 这里再加一层「按题」的快捷键：1/2/3/4 选中，Enter 提交，n 跳到下一题。
   * 纯键盘用户不需要碰鼠标也能做完整套题。
   */
  const kb = { qi: 0, oi: -1 };

  function boxes() {
    // 同 debug-panel：children 是 HTMLCollection，得先转数组才有 filter
    return Array.from(quizList.children)
      .filter((c) => c.getAttribute && c.getAttribute("data-qi") !== null);
  }

  function paintKbSel() {
    boxes().forEach((box, i) => {
      const btns = box._btns || [];
      btns.forEach((b, oi) => {
        if (i === kb.qi && oi === kb.oi && !quizState[i].answered) b.classList.add("kb-sel");
        else b.classList.remove("kb-sel");
      });
    });
  }

  function firstUnanswered() {
    for (let i = 0; i < quizState.length; i++) if (!quizState[i].answered) return i;
    return quizState.length - 1;
  }

  document.addEventListener("keydown", (e) => {
    // 输入框里打字时不抢键
    const tag = (e.target && e.target.tagName) || "";
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
    if (quizSet.length === 0) return;
    if ($("panel-quiz").classList.contains("hidden")) return;

    const box = boxes()[kb.qi];
    if (!box) return;

    if (e.key >= "1" && e.key <= "4") {
      const oi = Number(e.key) - 1;
      if (quizState[kb.qi].answered) { kb.qi = firstUnanswered(); paintKbSel(); return; }
      kb.oi = oi;
      paintKbSel();
      e.preventDefault();
    } else if (e.key === "Enter") {
      if (kb.oi < 0) {
        if (quizState[kb.qi].answered) { kb.qi = firstUnanswered(); paintKbSel(); }
        return;
      }
      box._answer(kb.oi);
      kb.qi = firstUnanswered();
      kb.oi = -1;
      paintKbSel();
      e.preventDefault();
    } else if (e.key === "n" || e.key === "N") {
      kb.qi = Math.min(quizState.length - 1, kb.qi + 1);
      kb.oi = -1;
      paintKbSel();
    } else if (e.key === "p" || e.key === "P") {
      kb.qi = Math.max(0, kb.qi - 1);
      kb.oi = -1;
      paintKbSel();
    }
  });

  /* ---------- 对外 ---------- */
  /*
   * 构造时先渲染一次元信息：进度条的「已掌握 X / N 个知识点」必须一进页面
   * 就是对的，不能等用户答完第一题才出现。原单文件版在启动段有这一步，
   * 拆分时容易漏掉（漏了页面不会报错，只是分母一直是空的）。
   */
  renderMeta();

  return {
    renderMastery,
    renderMeta,
    renderReco,
    renderDue,
    startQuiz,
    startRetry,
    startDue,
    /** 外部入口：按 hash 里的 mode 设抽题模式（深链用）。 */
    setMode,
    /** 外部入口：按知识点练（动画页的「练一道相关的题」与 hash 深链）。 */
    filterTopic,
    /** 外部入口：把某道题滚进视野（hash 里带 q= 时用）。 */
    focusQuestion,
    renderQuiz,
    fillChapters,
    /** 当前是否按知识点过滤，以及过滤的是哪个（E2E 与测试断言用）。 */
    topicFilter() { return topicFilter; },
    currentMode,
    /** 当前这一组的题目 id，按显示顺序（测试定位题框、E2E 断言用）。 */
    questionsInSet() { return quizSet.map((q) => q.id); },
    /** 今日到期的题（顺序 = 复习顺序），供测试与「错题本」列表复用。 */
    dueList() { return dueList.slice(); },
    /** 键盘测试用：把当前光标设到第 q 题、第 o 个选项。 */
    kbSelect(q, o) { kb.qi = q; kb.oi = o; paintKbSel(); },
    kbGet() { return { qi: kb.qi, oi: kb.oi }; },
    /** 错题列表按题库顺序，供搜索或统计展示。 */
    wrongInOrder() { return sortByBankOrder(progress.wrong, bank); }
  };
}
