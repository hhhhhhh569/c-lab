/*
 * 极简 DOM 桩：让 ui/ 下的面板代码能在 Node 里真跑一遍。
 *
 * 存在的理由：表格类渲染（排序对比表、KMP 表）第一版出过「表头 4 列、
 * 每行 n+1 格」的错位，纯读代码看不出来，必须真跑一次数格子。
 */

/** 把桩元素序列化成 HTML 片段，供 innerHTML 的读取路径使用。 */
export function serialize(n) {
  if (!n) return "";
  const cls = n.className ? ' class="' + n.className + '"' : "";
  const inner = n.children.length ? n.children.map(serialize).join("") : (n._html || n._text || "");
  return "<" + n.tagName.toLowerCase() + cls + ">" + inner + "</" + n.tagName.toLowerCase() + ">";
}

export function makeEl(tag) {
  const el = {
    tagName: String(tag).toUpperCase(),
    children: [],
    className: "",
    _text: "",
    _html: "",
    value: "",
    disabled: false,
    href: "",
    title: "",
    rel: "",
    target: "",
    style: {},
    dataset: {},
    attrs: {},
    _listeners: {},
    scrollTop: 0,
    scrollHeight: 0,
    /*
     * classList 必须与 className 互相同步：真实 DOM 里它们是同一份数据的
     * 两个视图，桩里若各存一份，`className === "x"` 的断言就会漏掉
     * 通过 classList.add 加上的类（这正是第一版桩出现过的假阴性）。
     */
    classList: {
      _owner: null,
      _set() {
        return new Set(String(this._owner.className || "").split(/\s+/).filter(Boolean));
      },
      _sync(s) { this._owner.className = [...s].join(" "); },
      add(...c) { const s = this._set(); c.forEach((x) => s.add(x)); this._sync(s); },
      remove(...c) { const s = this._set(); c.forEach((x) => s.delete(x)); this._sync(s); },
      contains(c) { return this._set().has(c); },
      toggle(c) {
        const s = this._set();
        s.has(c) ? s.delete(c) : s.add(c);
        this._sync(s);
      }
    },
    get textContent() { return this._text; },
    set textContent(v) { this._text = String(v); this.children = []; },
    /*
     * innerHTML 在真实 DOM 里是「子节点的序列化」。桩里如果只回显自己那一份
     * 字符串，那么 `appendChild` 之后再去读 innerHTML 就会拿到空串——
     * 早先的桩有这个毛病，导致「结果里有 <mark>」这类断言假失败。
     * 所以有子节点时按标签名序列化，没有子节点才回显 _html。
     */
    get innerHTML() {
      if (this.children.length === 0) return this._html;
      return this.children.map(serialize).join("");
    },
    set innerHTML(v) { this._html = String(v); this.children = []; },
    appendChild(c) {
      /*
       * 真实浏览器里，往空 <select> 里追加第一个 <option> 会把该 select 的
       * value 设为这个 option 的值。桩必须照做，否则「按章节抽题」会因为
       * value 仍是空串而抽不到题（这是曾经的假失败原因）。
       */
      if (this.tagName === "SELECT" && c.tagName === "OPTION" && !this.value) {
        this.value = c.value;
      }
      this.children.push(c);
      return c;
    },
    removeChild(c) {
      const i = this.children.indexOf(c);
      if (i >= 0) this.children.splice(i, 1);
      return c;
    },
    setAttribute(k, v) {
      this.attrs[k] = String(v);
      /*
       * 真实 DOM 里 `class` 属性与 classList / className 是**同一份数据**的两个视图：
       * setAttribute("class", "a b") 之后 classList.contains("a") 必为 true。
       * 桩里若只存进 attrs，用 setAttribute 设的类就查不到——这是假失败
       * （代码没错，断言错了），会诱使人去改对的代码。所以这里同步过去。
       * SVG 元素常用 setAttribute 设 class，所以这条不是可选的。
       */
      if (k === "class") this.className = String(v);
    },
    /*
     * 真实 DOM 里取一个没设过的属性返回 null（不是 undefined）。
     * 这里必须照做：自测的键盘支持用「getAttribute("data-qi") !== null」
     * 判断某个子元素是不是题目框，返回 undefined 会把所有子元素都算进去。
     */
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; },
    /*
     * removeAttribute 是真实 DOM 就有的方法（自动播放键用它清 aria-pressed）。
     * 桩里缺了它，会让「代码正确但在桩上抛异常」的假红出现——这跟
     * 「桩提供了平台没有的方法导致假绿」是同一类错误的两面，都要避免。
     */
    removeAttribute(k) { delete this.attrs[k]; },
    addEventListener(type, fn) { (this._listeners[type] ||= []).push(fn); },
    dispatch(type, ev) { (this._listeners[type] || []).forEach((fn) => fn(ev || {})); },
    select() {},
    focus() {},
    click() { this.dispatch("click"); },
    /** 递归收集所有后代，便于统计行列数 */
    all() {
      const out = [];
      const walk = (n) => n.children.forEach((c) => { out.push(c); walk(c); });
      walk(this);
      return out;
    }
  };
  el.classList._owner = el;
  return el;
}

/**
 * 造一个全局 document / window，并返回按 id 索引的元素注册表。
 * @param {string[]|Record<string,string>} ids id 列表，或 id → 标签名。
 *   标签名很重要：<select> 的 value 行为与其他元素不同，一律建成 div 会漏测。
 */
export function installDom(ids = []) {
  const tagOf = Array.isArray(ids)
    ? Object.fromEntries(ids.map((id) => [id, "div"]))
    : { ...ids };

  const byId = new Map();
  Object.keys(tagOf).forEach((id) => byId.set(id, makeEl(tagOf[id])));

  const doc = {
    _listeners: {},
    getElementById(id) {
      // 未登记的 id 也给一个，避免调用方因为缺一个 id 直接崩掉整个测试
      if (!byId.has(id)) byId.set(id, makeEl("div"));
      return byId.get(id);
    },
    createElement: makeEl,
    /*
     * 树遍历面板用 SVG 画连线，会调 createElementNS。
     * 桩里同样返回一个普通元素即可——测试关心的是「有没有连线、端点算得对不对」，
     * 不需要真的 SVG 语义。
     */
    createElementNS: (ns, tag) => makeEl(tag),
    querySelectorAll: () => [],
    querySelector: () => null,
    /*
     * 自测的键盘支持挂在 document 上。桩要能记录这些监听器，
     * 测试才能模拟 keydown 验证「按 1/2/3/4 与 Enter 能答题」。
     */
    addEventListener(type, fn) { (this._listeners[type] ||= []).push(fn); },
    dispatch(type, ev) { (this._listeners[type] || []).forEach((fn) => fn(ev || {})); },
    execCommand: () => true,
    body: makeEl("body")
  };

  const prev = { document: globalThis.document, window: globalThis.window };
  globalThis.document = doc;
  globalThis.window = { localStorage: makeStorage(), Notification: undefined };

  return {
    byId,
    doc,
    restore() {
      globalThis.document = prev.document;
      globalThis.window = prev.window;
    }
  };
}

/** localStorage 桩：可注入坏值以测回退逻辑。 */
export function makeStorage(initial) {
  const map = new Map(Object.entries(initial || {}));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    _map: map
  };
}

/** 统计一个 <table> 桩的表头格数与各行格数，用来断言行列一致。 */
export function tableShape(table) {
  const thead = table.children.find((c) => c.tagName === "THEAD");
  const tbody = table.children.find((c) => c.tagName === "TBODY");
  const headerRow = thead ? thead.children[0] : null;
  const headers = headerRow ? headerRow.children.length : 0;
  const rows = tbody ? tbody.children.map((tr) => tr.children.length) : [];
  return { headers, rows };
}
