/*
 * 进度模型：错题本 + 已掌握知识点 + 间隔重复记录。
 * 纯逻辑（不碰 DOM），存储通过注入的 storage 访问，便于在 Node 里用桩测试。
 */

import { schedule, normalizeRecord, dueIds, todayStr, daysBetween } from "./srs.js";

export const LS_KEY = "clab.v1";
export const EMPTY = () => ({ wrong: [], mastered: [], srs: {} });

/**
 * @param {{topics:Array, questions:Array}} bank 题库
 * @param {{getItem:Function, setItem:Function}} storage 一般传 localStorage，测试可传桩
 * @param {Function} [onChange] 状态变化后的回调（页面用它刷新进度条）
 */
export function createProgress(bank, storage, onChange) {
  /**
   * 坏 JSON / 隐私模式都退回空进度，不影响当次使用。
   *
   * srs 是后加的字段：老数据里根本没有它，所以这里必须容忍缺失，
   * 并且**沿用同一个 LS_KEY**——换个新键等于把用户已有的错题本和掌握度扔掉。
   */
  function lsLoad() {
    try {
      const raw = storage.getItem(LS_KEY);
      if (!raw) return EMPTY();
      const o = JSON.parse(raw);
      return {
        wrong: Array.isArray(o.wrong) ? o.wrong : [],
        mastered: Array.isArray(o.mastered) ? o.mastered : [],
        srs: loadSrs(o.srs)
      };
    } catch (e) {
      return EMPTY();
    }
  }

  /** 逐条过 normalizeRecord：字段缺失、类型不对的记录都补成合法形状。 */
  function loadSrs(raw) {
    if (!raw || typeof raw !== "object") return {};
    const out = {};
    Object.keys(raw).forEach((qid) => {
      const r = normalizeRecord(raw[qid]);
      // 一条什么都没记的记录等于没有，不必占位
      if (r.wrongCount || r.streak || r.lastSeen || r.nextDue) out[qid] = r;
    });
    return out;
  }

  function lsSave() {
    try {
      storage.setItem(LS_KEY, JSON.stringify({
        wrong: state.wrong,
        mastered: state.mastered,
        srs: state.srs
      }));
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
    get srs() { return state.srs; },

    /** 直接覆盖状态（「清零」按钮、测试用）。 */
    setState(next) {
      state = {
        wrong: Array.isArray(next && next.wrong) ? next.wrong.slice() : [],
        mastered: Array.isArray(next && next.mastered) ? next.mastered.slice() : [],
        srs: loadSrs(next && next.srs)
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

    /* ---------- 间隔重复 ---------- */

    /** 取某题的记录（没有就返回 null，不自动建）。 */
    recordOf(qid) {
      return state.srs[qid] || null;
    },

    /**
     * 按 srs.schedule 更新某题的记录并落盘。
     * @param {string} qid
     * @param {boolean} correct
     * @param {string} [today] 固定日期，测试用；页面不传，取今天
     * @returns {object} 新记录
     */
    review(qid, correct, today) {
      if (!qid) return null;
      const next = schedule(state.srs[qid], correct, today);
      state.srs[qid] = next;
      lsSave();
      if (onChange) onChange();
      return next;
    },

    /**
     * 今天到期的题（已含「在错题本里但没记录」的老数据）。
     *
     * 这里必须过滤掉**题库里已经不存在的 id**：wrong[] 是历史数据，题库改过之后
     * 里面可能留着已删除的题号。不过滤的话，按钮上会写「今日复习 3 道」而实际
     * 只能抽出 2 道（抽题那步按 id 取不到题），用户会以为页面坏了。
     * 判断标准与 recommend.js 对错题的处理保持一致：题库里没有的 id 一律不算。
     */
    dueToday(today) {
      const all = dueIds(state.srs, state.wrong, today);
      if (!bank) return all;
      const known = new Set(bank.questions.map((q) => q.id));
      return all.filter((x) => known.has(x.id));
    },

    /** 到期题数，给「今日复习」按钮上的角标用。 */
    dueCount(today) {
      return api.dueToday(today).length;
    },

    /** 每题的下次到期日，供「错题本」列表直接展示。 */
    dueLabel(qid, today) {
      const r = state.srs[qid];
      if (!r || !r.nextDue) return "未安排";
      const now = todayStr(today);
      if (r.nextDue <= now) {
        const late = daysBetween(r.nextDue, now);
        return late > 0 ? "已逾期 " + late + " 天" : "今天到期";
      }
      return r.nextDue + " 到期";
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
