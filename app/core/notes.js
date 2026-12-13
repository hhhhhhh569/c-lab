/*
 * 代码笔记模型：纯函数，不碰 DOM，也不直接抓 localStorage。
 *
 * 存储约定（与 AGENTS.md 的项目约定一致）：
 *   - 单 key `clab.notes.v1`，整包 JSON；
 *   - 写入失败一律抛出，由 UI 给用户可见提示——这里绝不静默吞异常
 *     （core/progress.js 的 lsSave 是历史行为，笔记不能照抄那个吞法）；
 *   - 写失败时内存状态也不前进，保证「上次成功的那份」不被破坏。
 *
 * 导出 JSON 是唯一可靠的跨浏览器 / 跨设备真源，schemaVersion 从 1 起。
 */

export const LS_KEY = "clab.notes.v1";
export const EXPORTED_AT_KEY = "clab.notes.exportedAt";
export const SCHEMA_VERSION = 1;

/** 本阶段开放的挂载点。新增挂载点只往这里加，不再散落字符串字面量。 */
export const MOUNT_IDS = Object.freeze({
  QUIZ_EXPLAIN: "quiz-explain",
  KMP_STR: "kmp-str",
  TRAP: "trap"
});

/**
 * 不在题库 topics 里的「挂载点专用锚点」。
 *
 * 有些条目（C 陷阱里的无符号溢出、短路求值、宏括号……）在题库里没有对应题目，
 * 又不能拿中文标题当关联键——标题一改，用户的笔记就全挂不上了。所以给它们一个
 * 稳定的英文 id。
 *
 * 白名单只放「确实没有对应题目」的条目：题库里已有 t-id 的陷阱必须复用 t-id，
 * 不要在这里另起一个，否则同一个知识点会被拆成两个笔记抽屉。
 * 新增条目时同步写进 app/data/traps.js 的 topic 字段；tools/test-core.mjs 有断言
 * 锁「每条 trap 的 topic 要么是题库 t-id、要么在这张表里」。
 */
export const EXTRA_TOPIC_IDS = Object.freeze([
  "trap-unsigned-overflow",
  "trap-sign-compare",
  "trap-short-circuit",
  "trap-macro-parens",
  "trap-malloc-check",
  "trap-string-literal",
  "trap-integer-promotion",
  "trap-wild-pointer",
  "trap-int-as-address",
  "trap-pointer-decl-type"
]);

/** 关联键是否合法：题库里的 t-id，或挂载点专用 id。没有题库清单时不做检查（放行）。 */
export function isKnownTopic(topic, bank) {
  const t = str(topic).trim();
  if (!t) return false;
  const ids = bank && Array.isArray(bank.topics) ? bank.topics.map((x) => x.id) : null;
  if (!ids) return true;           // 没有题库清单（读旧数据）→ 不校验，别把用户笔记弄丢
  return ids.indexOf(t) !== -1 || EXTRA_TOPIC_IDS.indexOf(t) !== -1;
}

const LANGUAGES = ["c", "c++", "text"];
let idCounter = 0;

/** 稳定唯一 id：时间戳 + 进程内计数 + 随机尾，不依赖 crypto（file:// 下更省心）。 */
export function makeId(nowMs, rand) {
  idCounter += 1;
  const t = Number.isFinite(nowMs) ? nowMs : Date.now();
  const r = typeof rand === "function" ? rand() : Math.random();
  return "n_" + t.toString(36) + "_" + idCounter.toString(36) + "_" +
    Math.floor(r * 1e9).toString(36);
}

const str = (v) => (typeof v === "string" ? v : "");
const isIso = (v) => typeof v === "string" && !Number.isNaN(Date.parse(v));

/**
 * 把一条记录规范成合法笔记；非法返回 {error}。
 * topic 必须是题库里真实存在的 t-id（不认识就拒，避免导入后挂不到任何知识点）。
 */
export function validateNote(raw, bank) {
  if (!raw || typeof raw !== "object") return { error: "记录不是对象" };
  const id = str(raw.id).trim();
  if (!id) return { error: "缺少 id" };
  const topic = str(raw.topic).trim();
  if (!topic) return { error: id + "：缺少 topic" };
  // topic 必须是题库 t-id，或挂载点专用 id（EXTRA_TOPIC_IDS）——不认识就拒，
  // 避免导入后挂不到任何知识点。bank 为 null 时表示「读本地旧数据」，不做题库校验：
  // 题库改过也不能把用户笔记弄丢（这条与第一阶段一致）。
  if (bank && !isKnownTopic(topic, bank)) {
    return { error: id + "：topic " + topic + " 不在题库里" };
  }
  if (!isIso(raw.createdAt)) return { error: id + "：createdAt 不是合法时间" };
  if (!isIso(raw.updatedAt)) return { error: id + "：updatedAt 不是合法时间" };
  const mountId = raw.mountId === undefined || raw.mountId === null ? "" : str(raw.mountId);
  const language = str(raw.language) || "c";
  return {
    note: {
      id,
      title: str(raw.title) || "未命名笔记",
      language: LANGUAGES.indexOf(language) === -1 ? "text" : language,
      code: str(raw.code),
      topic,
      ...(mountId ? { mountId } : {}),
      createdAt: raw.createdAt,
      updatedAt: raw.updatedAt
    }
  };
}

/** 读取存储里的整包笔记；坏数据一律按空数组处理，不阻断页面。 */
export function loadNotes(storage) {
  try {
    const raw = storage && storage.getItem(LS_KEY);
    if (!raw) return [];
    const obj = JSON.parse(raw);
    const arr = obj && Array.isArray(obj.notes) ? obj.notes : (Array.isArray(obj) ? obj : []);
    const seen = new Set();
    const out = [];
    arr.forEach((n) => {
      const v = validateNote(n, null); // 读本地旧数据时不做题库校验：题库改过也不能把用户笔记弄丢
      if (!v.note || seen.has(v.note.id)) return;
      seen.add(v.note.id);
      out.push(v.note);
    });
    return out;
  } catch (e) {
    return [];
  }
}

/** 整包写入；任何异常都原样抛出（UI 负责显示），成功返回写入的数组副本。 */
export function saveNotes(notes, storage) {
  if (!storage || typeof storage.setItem !== "function") {
    throw new Error("没有可用的 localStorage");
  }
  const list = Array.isArray(notes) ? notes : [];
  storage.setItem(LS_KEY, JSON.stringify({ schemaVersion: SCHEMA_VERSION, notes: list }));
  return list.slice();
}

/* ---------- 纯 CRUD：一律返回新数组，绝不原地改 ---------- */

export function addNote(notes, input, opts) {
  const o = opts || {};
  const now = o.now || new Date().toISOString();
  const v = validateNote({
    id: o.id || makeId(o.nowMs, o.rand),
    title: input.title,
    language: input.language,
    code: input.code,
    topic: input.topic,
    mountId: input.mountId,
    createdAt: now,
    updatedAt: now
  }, o.bank);
  if (!v.note) throw new Error(v.error);
  const list = Array.isArray(notes) ? notes.slice() : [];
  if (list.some((n) => n.id === v.note.id)) throw new Error("id 已存在：" + v.note.id);
  list.push(v.note);
  return list;
}

export function updateNote(notes, id, patch, opts) {
  const o = opts || {};
  const now = o.now || new Date().toISOString();
  const list = Array.isArray(notes) ? notes.slice() : [];
  const i = list.findIndex((n) => n.id === id);
  if (i === -1) return list;
  const merged = { ...list[i], ...(patch || {}), id, updatedAt: now };
  const v = validateNote(merged, o.bank);
  if (!v.note) throw new Error(v.error);
  list[i] = v.note;
  return list;
}

export function deleteNote(notes, id) {
  return (Array.isArray(notes) ? notes : []).filter((n) => n.id !== id);
}

/** 关联键过滤：mountId 传空串表示不限挂载点。 */
export function notesForAnchor(notes, topic, mountId) {
  return (Array.isArray(notes) ? notes : []).filter((n) =>
    n.topic === topic && (!mountId || n.mountId === mountId));
}

/**
 * 聚合：按 topic 或 mountId 分组，供「全局笔记抽屉」集中查看。
 *
 * 纯函数，不碰 DOM——分组结果是可断言的（每组 key 与 count 精确等于手算值），
 * 抽屉只负责把这份结果画出来。放在 core 而不是 ui，是为了让「分组对不对」
 * 能在不起浏览器的情况下被锁住；抽屉的排序/过滤若写在 DOM 里，就只能靠肉眼看。
 *
 * 约定：
 *   - 组按 key 升序（key 为字符串；空 mountId 记作 ""，排最前）——同一份数据
 *     永远得到同一个顺序，测试与 E2E 才能精确比对，而不是「顺序看起来对」；
 *   - 组内按 updatedAt 倒序（最近改过的在前），时间相同则保持输入顺序（稳定排序）；
 *   - 非数组输入返回空数组，不抛错（读坏数据的路径不该阻断整页）。
 *
 * @param {Array} notes 笔记数组
 * @param {"topic"|"mountId"} [by] 分组键，缺省 topic；未知值回落到 topic
 * @returns {Array<{key:string, count:number, notes:Array}>}
 */
export function groupNotes(notes, by) {
  const key = by === "mountId" ? "mountId" : "topic";
  const list = Array.isArray(notes) ? notes : [];
  const buckets = new Map();
  list.forEach((n) => {
    const k = str(n && n[key]);
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push(n);
  });
  return Array.from(buckets.keys()).sort().map((k) => {
    // slice() 后再排：不能原地改调用方传进来的数组（core 的纯函数约定）
    const arr = buckets.get(k).slice();
    /*
     * 组内按 updatedAt 倒序。用普通字符串比较而不是 localeCompare：
     * ISO 8601 时间戳的字典序就是时间序，而 localeCompare 的结果依赖运行环境
     * 的 locale（中文环境里数字/标点的排序规则不同），那会让「同一份数据在
     * 本机与 CI 得到同一顺序」这条不成立。相等时返回 0 保持输入顺序（sort 稳定）。
     */
    arr.sort((a, b) => {
      const x = str(a && a.updatedAt);
      const y = str(b && b.updatedAt);
      return x === y ? 0 : (x < y ? 1 : -1);
    });
    return { key: k, count: arr.length, notes: arr };
  });
}

/**
 * 抽屉里的全文搜索：匹配 title / code / topic / mountId。
 *
 * - 大小写不敏感、前后空白忽略；
 * - 空查询返回全部（副本），便于「清空搜索 = 回到全量」；
 * - 只做包含匹配，不做模糊/分词：用户搜的是自己写过的词，包含就够，
 *   而且「命中集精确等于手算值」这条才测得出来。
 *
 * @param {Array} notes 笔记数组
 * @param {string} query 搜索词
 * @returns {Array} 命中的笔记（保持输入顺序）
 */
export function searchNotes(notes, query) {
  const list = Array.isArray(notes) ? notes : [];
  const q = str(query).trim().toLowerCase();
  if (!q) return list.slice();
  return list.filter((n) => {
    if (!n) return false;
    return [n.title, n.code, n.topic, n.mountId].some((v) =>
      str(v).toLowerCase().indexOf(q) !== -1);
  });
}

/** 导出：文件级 schemaVersion + exportedAt，正文就是当前笔记数组。 */
export function exportNotes(notes, now) {
  return {
    schemaVersion: SCHEMA_VERSION,
    exportedAt: now || new Date().toISOString(),
    notes: (Array.isArray(notes) ? notes : []).slice()
  };
}

/**
 * 导入：校验 schema / 字段 / topic；重复 id 按 updatedAt 取新。
 * 返回 {merged, rejected}，rejected 里每条给出 id 和原因，绝不静默丢记录。
 */
export function importNotes(json, existing, bank, now) {
  const base = Array.isArray(existing) ? existing.slice() : [];
  let obj = json;
  if (typeof json === "string") {
    try { obj = JSON.parse(json); }
    catch (e) { return { merged: base, rejected: [{ id: null, reason: "JSON 解析失败：" + e.message }] }; }
  }
  const rejected = [];
  if (!obj || typeof obj !== "object" || !Array.isArray(obj.notes)) {
    return { merged: base, rejected: [{ id: null, reason: "文件缺少 notes 数组" }] };
  }
  if (obj.schemaVersion !== SCHEMA_VERSION) {
    return { merged: base, rejected: [{ id: null, reason: "schemaVersion 不支持：" + String(obj.schemaVersion) }] };
  }

  const valid = [];
  obj.notes.forEach((raw) => {
    const v = validateNote(raw, bank);
    if (v.note) valid.push(v.note);
    else rejected.push({ id: raw && raw.id ? str(raw.id) : null, reason: v.error });
  });

  // 同一个导入文件内部重复 id：按 updatedAt 取新，先按 id 分组
  const byId = new Map();
  valid.forEach((n) => {
    const prev = byId.get(n.id);
    if (!prev || n.updatedAt > prev.updatedAt) byId.set(n.id, n);
  });

  const merged = base.slice();
  byId.forEach((incoming, id) => {
    const i = merged.findIndex((n) => n.id === id);
    if (i === -1) merged.push(incoming);
    else if (incoming.updatedAt > merged[i].updatedAt) merged[i] = incoming;
    // 相等或更旧：保留现有那条（确定性，不靠遍历顺序碰运气）
  });
  return { merged, rejected };
}

/** 工厂：把纯函数接到注入的 storage 上，供页面与测试共用。 */
export function createNotes(bank, storage, opts) {
  const o = opts || {};
  const nowFn = o.now || (() => new Date().toISOString());
  let state = loadNotes(storage);

  function commit(next) {
    saveNotes(next, storage);       // 失败抛错 → state 不前进，磁盘上那份保持原样
    state = next.slice();
    return state.slice();
  }

  return {
    get notes() { return state.slice(); },

    loadNotes() { state = loadNotes(storage); return state.slice(); },

    /** 显式整包保存（测试用它验失败路径）。 */
    saveNotes(next) { return commit(next); },

    addNote(input) {
      return commit(addNote(state, input, { bank, now: nowFn(), nowMs: Date.now(), rand: o.rand })) &&
        state[state.length - 1];
    },

    updateNote(id, patch) {
      const next = updateNote(state, id, patch, { bank, now: nowFn() });
      if (next === state || JSON.stringify(next) === JSON.stringify(state)) return null;
      commit(next);
      return state.find((n) => n.id === id) || null;
    },

    deleteNote(id) {
      const next = deleteNote(state, id);
      if (next.length === state.length) return false;
      commit(next);
      return true;
    },

    notesForAnchor(topic, mountId) { return notesForAnchor(state, topic, mountId); },

    exportNotes() {
      const obj = exportNotes(state, nowFn());
      try { storage.setItem(EXPORTED_AT_KEY, obj.exportedAt); } catch (e) { /* 导出本身已成功 */ }
      return obj;
    },

    /*
     * 导入只做**预览**：返回 {merged, rejected}，绝不写盘。
     * 写盘的时机由 UI 决定——先展示合并/拒绝摘要，用户点「确认导入」后
     * 再调 saveNotes(preview.merged)。这样误点导入不会覆盖已有笔记。
     * 纯函数 importNotes 的语义不变（照样返回 {merged, rejected}），
     * core 断言测的是纯函数；这里只是不给它接 commit。
     */
    importNotes(json) {
      return importNotes(json, state, bank, nowFn());
    },

    lastExportedAt() {
      try { return storage.getItem(EXPORTED_AT_KEY) || null; } catch (e) { return null; }
    }
  };
}
