/* 自测面板：抽题、答题、错题本与知识点进度条。 */
import { $, el } from "./dom.js";
import { esc } from "../core/html.js";
import { pickQuestions, chaptersWithQuestions } from "../core/quiz.js";
import { sortByBankOrder } from "../core/progress.js";

/**
 * @param {object} bank            题库
 * @param {object} progress        core/progress.js 的实例
 * @param {Function} onAnswered    答完一题后的回调（刷新搜索索引等）
 */
export function initQuiz(bank, progress, onAnswered) {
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

  let quizSet = [];
  let quizState = [];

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

  function renderMeta() {
    const mode = modeSelect.value;
    chapterSelect.style.display = mode === "chapter" ? "" : "none";
    qWrongNEl.textContent = progress.wrong.length;
    renderMastery();
    modeHint.textContent = mode === "all"
      ? "共 " + bank.questions.length + " 道"
      : mode === "wrong" && progress.wrong.length === 0
        ? "错题本是空的——先在别的模式里做错几道"
        : "";
  }

  /* ---------- 一组的开始与渲染 ---------- */
  function startQuiz() {
    const mode = modeSelect.value;
    const r = pickQuestions(mode, { chapter: chapterSelect.value }, {
      bank,
      wrong: progress.wrong
    });
    quizSet = r.list;
    quizState = quizSet.map(() => ({ answered: false, right: false, picked: -1 }));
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
    if (modeSelect.value === "wrong") {
      em.innerHTML = "错题本还是空的。<br>先去「随机 10 题」做几道，答错的会自动进这里。";
    } else if (modeSelect.value === "chapter") {
      em.innerHTML = "这个章节暂时没有题目。<br>换一个章节，或在 <code>data/questions.json</code> 里补几道。";
    } else {
      em.innerHTML = "没有可抽的题目。";
    }
    return em;
  }

  function renderQuiz() {
    quizList.innerHTML = "";
    qTotalEl.textContent = quizSet.length;
    updateScore();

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

        explain.classList.add("show");
        if (hasWhyNot) whyNotBox.classList.add("show");
        renderMeta();
        updateScore();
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
      box.appendChild(whyNotBox);
      quizList.appendChild(box);
    });
  }

  /* ---------- 交互挂钩 ---------- */
  $("qStart").addEventListener("click", startQuiz);

  $("qReset").addEventListener("click", () => {
    // 重做本组：只清本组状态，不动错题本
    quizState = quizSet.map(() => ({ answered: false, right: false, picked: -1 }));
    renderQuiz();
  });

  modeSelect.addEventListener("change", () => {
    renderMeta();
    startQuiz();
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
    startQuiz,
    renderQuiz,
    fillChapters,
    /** 键盘测试用：把当前光标设到第 q 题、第 o 个选项。 */
    kbSelect(q, o) { kb.qi = q; kb.oi = o; paintKbSel(); },
    kbGet() { return { qi: kb.qi, oi: kb.oi }; },
    /** 错题列表按题库顺序，供搜索或统计展示。 */
    wrongInOrder() { return sortByBankOrder(progress.wrong, bank); }
  };
}
