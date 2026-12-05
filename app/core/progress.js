/*
 * 进度模型：错题本 + 已掌握知识点。
 * 纯逻辑（不碰 DOM），存储通过注入的 storage 访问，便于在 Node 里用桩测试。
 */

export const LS_KEY = "clab.v1";
export const EMPTY = () => ({ wrong: [], mastered: [] });

/**
 * @param {{topics:Array, questions:Array}} bank 题库
 * @param {{getItem:Function, setItem:Function}} storage 一般传 localStorage，测试可传桩
 * @param {Function} [onChange] 状态变化后的回调（页面用它刷新进度条）
 */
export function createProgress(bank, storage, onChange) {
  /** 坏 JSON / 隐私模式都退回空进度，不影响当次使用。 */
  function lsLoad() {
    try {
      const raw = storage.getItem(LS_KEY);
      if (!raw) return EMPTY();
      const o = JSON.parse(raw);
      return {
        wrong: Array.isArray(o.wrong) ? o.wrong : [],
        mastered: Array.isArray(o.mastered) ? o.mastered : []
      };
    } catch (e) {
      return EMPTY();
    }
  }

  function lsSave() {
    try {
      storage.setItem(LS_KEY, JSON.stringify({ wrong: state.wrong, mastered: state.mastered }));
    } catch (e) {
      // 写不进去就忽略，不阻断当次答题
    }
  }

  let state = lsLoad();

  function questionsOfTopic(topicId) {
    return bank ? bank.questions.filter((q) => q.topic === topicId) : [];
  }

  const api = {
    get wrong() { return state.wrong; },
    get mastered() { return state.mastered; },

    /** 直接覆盖状态（「清零」按钮、测试用）。 */
    setState(next) {
      state = {
        wrong: Array.isArray(next && next.wrong) ? next.wrong.slice() : [],
        mastered: Array.isArray(next && next.mastered) ? next.mastered.slice() : []
      };
      lsSave();
      if (onChange) onChange();
    },

    markWrong(qid) {
      if (state.wrong.indexOf(qid) === -1) state.wrong.push(qid);
      lsSave();
      if (onChange) onChange();
    },

    clearWrong(qid) {
      const i = state.wrong.indexOf(qid);
      if (i >= 0) state.wrong.splice(i, 1);
      lsSave();
      if (onChange) onChange();
    },

    topicOf(qid) {
      if (!bank) return null;
      const q = bank.questions.find((x) => x.id === qid);
      return q ? q.topic : null;
    },

    topicName(id) {
      if (!bank) return "";
      const t = bank.topics.find((x) => x.id === id);
      return t ? t.name : id;
    },

    /**
     * 一个知识点算「掌握」：它下面的题没有一道留在错题本里。
     * 返回是否本次新达成，供 UI 决定提示。
     */
    tryMarkMastered(topicId) {
      if (!bank || !topicId) return false;
      const ids = questionsOfTopic(topicId).map((q) => q.id);
      const clean = ids.every((id) => state.wrong.indexOf(id) === -1);
      if (clean && state.mastered.indexOf(topicId) === -1) {
        state.mastered.push(topicId);
        lsSave();
        if (onChange) onChange();
        return true;
      }
      return false;
    },

    /** 只统计仍在题库里的知识点，避免题库改过后分母虚高。 */
    totalTopics() {
      return bank ? bank.topics.length : 0;
    },

    masteredCount() {
      if (!bank) return state.mastered.length;
      const valid = new Set(bank.topics.map((t) => t.id));
      return state.mastered.filter((id) => valid.has(id)).length;
    },

    /** 返回 {done,total,percent}，顶部进度条直接用它。 */
    mastery() {
      const total = api.totalTopics();
      const done = api.masteredCount();
      return { done, total, percent: total ? Math.round((done / total) * 100) : 0 };
    }
  };

  return api;
}

/** 错题按题库顺序排序（错题本的 id 顺序无意义，展示时按题号更稳）。 */
export function sortByBankOrder(ids, bank) {
  if (!bank) return ids.slice();
  const rank = new Map(bank.questions.map((q, i) => [q.id, i]));
  return ids.slice().sort((a, b) => (rank.get(a) ?? 1e9) - (rank.get(b) ?? 1e9));
}
