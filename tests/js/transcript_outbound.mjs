// 会话收件箱的出站能力（事件标签 / 发送区 / 标准动作面板 / 与构建器互跳）——回归测试的 node 侧。
//
// 用法: node transcript_outbound.mjs <static/js 目录>
//
// 给页面依赖的全局函数打桩，用一张极简假 DOM 跑真实的 transcript.js 与 events.js，
// 断言的是"发给后端什么"与"闭环怎么接线"：
// - 发送区的方法与参数表单由能力清单（适配器签名自省）生成，不写死；
// - /api/dsl/send 的请求体（session / method / args / mods / account_id）；
// - 「事件」标签复用 /api/events?session=，隐私模式下原始 JSON 里的 ID 打码；
// - 时间窗内没有记录的会话也能选中并直接发送；会话键不合法不跳转；
// - 收件箱 ⇄ 事件构建器带着同一个会话互跳（入站构建 → 出站发送）；
// - 标准动作面板：参数预填、破坏性动作二次确认、自定义动作走逃生舱。
//
// 状态一律从 DOM 读（会话头部、激活的标签、输入框的值），不碰模块内部变量。

import path from "node:path";
import { pathToFileURL } from "node:url";

const staticJs = process.argv[2];
const failures = [];
let checks = 0;

const check = (name, cond, detail) => {
  checks += 1;
  if (!cond) failures.push(name + (detail ? "：" + detail : ""));
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const realSetTimeout = globalThis.setTimeout;
const settle = async (turns = 6) => {
  for (let i = 0; i < turns; i++) await new Promise((r) => realSetTimeout(r, 0));
};

// ── 极简假 DOM：栈式解析本页自己生成的 HTML，支持后代选择器 ──
const ATTR_RE = /([\w-]+)(?:="([^"]*)"|='([^']*)')?/g;
const TAG_RE = /<(\/?)([a-zA-Z][\w-]*)((?:\s+[\w-]+(?:="[^"]*"|='[^']*')?)*)\s*(\/?)>/g;
const VOID_TAGS = new Set(["INPUT", "BR", "IMG", "LINE", "POLYLINE", "PATH", "CIRCLE", "RECT", "POLYGON"]);

function applyAttrs(el, text) {
  ATTR_RE.lastIndex = 0;
  let m;
  while ((m = ATTR_RE.exec(text))) {
    const name = m[1];
    const val = m[2] != null ? m[2] : m[3];
    if (name === "class") el.className = val;
    else if (name === "value") el._value = val;
    else if (name === "checked") el.checked = true;
    else if (name === "disabled") el.disabled = true;
    else if (name === "selected") el.selected = true;
    else if (name.startsWith("data-")) el.dataset[name.slice(5)] = val != null ? val : "";
    else el.attrs[name] = val != null ? val : "";
  }
}

function compound(el, part) {
  // 简单选择器：tag / #id / .class / [attr] / [attr="v"] 的组合
  const re = /(^[a-zA-Z][\w-]*)|#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:="([^"]*)")?\]/g;
  let m;
  let any = false;
  while ((m = re.exec(part))) {
    any = true;
    if (m[1] && el.tagName !== m[1].toUpperCase()) return false;
    if (m[2] && el.id !== m[2]) return false;
    if (m[3] && !el.className.split(/\s+/).includes(m[3])) return false;
    if (m[4]) {
      const has = m[4].startsWith("data-") ? m[4].slice(5) in el.dataset : m[4] in el.attrs;
      if (!has) return false;
      if (m[5] != null) {
        const v = m[4].startsWith("data-") ? el.dataset[m[4].slice(5)] : el.attrs[m[4]];
        if (v !== m[5]) return false;
      }
    }
  }
  return any;
}

function matches(el, sel) {
  const parts = sel.trim().split(/\s+/);
  if (!compound(el, parts.pop())) return false;
  let node = el.parentElement;
  for (let i = parts.length - 1; i >= 0; i--) {
    while (node && !compound(node, parts[i])) node = node.parentElement;
    if (!node) return false;
    node = node.parentElement;
  }
  return true;
}

function parseHtml(html, parent) {
  const roots = [];
  const stack = [];
  TAG_RE.lastIndex = 0;
  let last = 0;
  let m;
  const top = () => stack[stack.length - 1];
  const attach = (el) => {
    if (top()) top().children.push(el);
    else roots.push(el);
    el.parentElement = top() || parent || null;
  };
  while ((m = TAG_RE.exec(html))) {
    const text = html.slice(last, m.index);
    if (text && top()) top()._html += text;
    last = m.index + m[0].length;
    if (m[1]) {
      // 闭合标签：弹到匹配的那一层
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].tagName === m[2].toUpperCase()) {
          stack.length = i;
          break;
        }
      }
      continue;
    }
    const el = makeEl("", m[2]);
    applyAttrs(el, m[3]);
    attach(el);
    if (!m[4] && !VOID_TAGS.has(el.tagName)) stack.push(el);
  }
  if (last < html.length && top()) top()._html += html.slice(last);
  return roots;
}

const registry = [];

function makeEl(id, tag = "div") {
  // className 与 classList 同一份存储：选择器匹配读 className，toggle 写 classList
  const classes = new Set();
  const el = {
    id,
    tagName: tag.toUpperCase(),
    _html: "",
    children: [],
    links: [], // 静态页面结构里的子节点（dash.html 的包含关系）
    parentElement: null,
    style: {},
    dataset: {},
    attrs: {},
    disabled: false,
    checked: false,
    selected: false,
    scrollTop: 0,
    scrollHeight: 0,
    _value: undefined,
    get className() {
      return Array.from(classes).join(" ");
    },
    set className(v) {
      classes.clear();
      String(v).split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
    },
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      toggle: (c, force) => {
        if (force === undefined) force = !classes.has(c);
        if (force) classes.add(c);
        else classes.delete(c);
        return force;
      },
      contains: (c) => classes.has(c),
    },
    get innerHTML() {
      return this._html;
    },
    set innerHTML(v) {
      this._html = "";
      this.children = parseHtml(String(v), this);
    },
    get textContent() {
      // 与真实 DOM 一致：读文本时实体解码（esc() 写入的 &quot; 等还原）
      return (this.children.map((c) => c.textContent).join("") + this._html)
        .replace(/&quot;/g, '"')
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&amp;/g, "&");
    },
    set textContent(v) {
      this._html = String(v);
      this.children = [];
    },
    get options() {
      return this.children.filter((c) => c.tagName === "OPTION");
    },
    get value() {
      if (this._value !== undefined) return this._value;
      if (this.tagName === "SELECT") {
        const opts = this.options;
        const sel = opts.find((o) => o.selected);
        return sel ? sel.value : opts[0] ? opts[0].value : "";
      }
      return "";
    },
    set value(v) {
      if (this.tagName === "SELECT") this.children.filter((c) => c.tagName === "OPTION").forEach((o) => (o.selected = o.value === String(v)));
      this._value = v;
    },
    getAttribute(n) {
      if (n.startsWith("data-")) return n.slice(5) in this.dataset ? this.dataset[n.slice(5)] : null;
      return n in this.attrs ? this.attrs[n] : null;
    },
    setAttribute(n, v) {
      if (n.startsWith("data-")) this.dataset[n.slice(5)] = String(v);
      else this.attrs[n] = String(v);
    },
    removeAttribute(n) {
      if (n.startsWith("data-")) delete this.dataset[n.slice(5)];
      else delete this.attrs[n];
    },
    hasAttribute(n) {
      return this.getAttribute(n) !== null;
    },
    hasAttr(n) {
      return this.getAttribute(n) !== null;
    },
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        node.children.forEach((c) => {
          if (matches(c, sel)) out.push(c);
          walk(c);
        });
        node.links.forEach((c) => {
          if (matches(c, sel)) out.push(c);
          walk(c);
        });
      };
      walk(this);
      return out;
    },
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    },
    appendChild(c) {
      this.children.push(c);
      c.parentElement = this;
      return c;
    },
    closest(sel) {
      let n = this;
      while (n) {
        if (compound(n, String(sel).trim())) return n;
        n = n.parentElement;
      }
      return null;
    },
    insertAdjacentHTML(pos, html) {
      const nodes = parseHtml(String(html), this);
      if (pos === "beforeend") nodes.forEach((n) => this.children.push(n));
      else nodes.forEach((n) => this.children.unshift(n));
    },
    remove() {
      // 与真实 DOM 一致：从父节点摘掉，之后不再被查询到
      this.removed = true;
      if (this.parentElement) {
        const i = this.parentElement.children.indexOf(this);
        if (i >= 0) this.parentElement.children.splice(i, 1);
      }
    },
    addEventListener() {},
    focus() {},
    select() {},
    scrollIntoView() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }),
  };
  registry.push(el);
  return el;
}

const byId = {};
const TAGS = {
  trSendMethod: "select",
  trAccount: "select",
  trComposerInput: "textarea",
  trModAt: "input",
  trModAtAll: "input",
  trModReply: "input",
  platformSelect: "select",
  botSelect: "select",
  sessionType: "select",
  sessionId: "input",
  detailType: "select",
  platformCustom: "input",
  botCustom: "input",
  eventJsonPreview: "pre",
};
const el = (id) => byId[id] || (byId[id] = makeEl(id, TAGS[id] || "div"));
// dash.html 里的静态包含关系（查询用）
const TREE = {
  transcriptComposer: ["trSendMethodWrap", "trAccountWrap", "trModsRow", "trSendArgs", "composerInput"],
  trSendMethodWrap: ["trSendMethod"],
  trAccountWrap: ["trAccount"],
  trModsRow: ["trModAt", "trModAtAll", "trModReply"],
  composerInput: ["trComposerInput", "sendBtn"],
  transcriptTabs: ["trTabMsgs", "trTabEvents", "trApiBtn"],
  "p-event-stream": ["evBuilderTab"],
};
function staticEl(id, cls, tag = "div", dataset = {}) {
  const e = makeEl(id, tag);
  e.className = cls;
  Object.assign(e.dataset, dataset);
  byId[id] = e;
  return e;
}
staticEl("trTabMsgs", "tr-tab active", "button", { tab: "msgs" });
staticEl("trTabEvents", "tr-tab", "button", { tab: "events" });
staticEl("trApiBtn", "btn btn-secondary btn-xs tr-api-btn", "button");
staticEl("sendBtn", "btn btn-primary tr-send-btn", "button");
staticEl("composerInput", "", "div");
staticEl("evBuilderTab", "view-btn pkg-tab", "button", { tab: "ev-builder" });
Object.keys(TREE).forEach((parent) => {
  TREE[parent].forEach((childId) => {
    const child = el(childId);
    child.parentElement = el(parent);
    el(parent).links.push(child);
  });
});

const body = makeEl("body", "body");
globalThis.window = globalThis;
globalThis.matchMedia = () => ({ matches: false });
// events.js 经 core/utils.js 带入 core/i18n.js，导入时探测语言
var _lsStore = {};
globalThis.localStorage = {
  getItem: (k) => (k in _lsStore ? _lsStore[k] : null),
  setItem(k, v) { _lsStore[k] = String(v); },
  removeItem(k) { delete _lsStore[k]; },
};
Object.defineProperty(globalThis, "navigator", { value: { language: "zh-CN" }, configurable: true });
const docClickListeners = [];
// 收件箱页（WS 增量按 .page.active 判断当前页）
staticEl("p-transcript", "page active", "div");
globalThis.document = {
  readyState: "complete",
  body,
  activeElement: null,
    addEventListener(type, fn) {
      if (type === "click") docClickListeners.push(fn);
    },
  removeEventListener() {},
  getElementById: (id) => el(id),
  createElement: (tag) => makeEl("", tag),
  querySelector: (sel) => registry.find((e) => !e.removed && matches(e, sel)) || null,
  querySelectorAll: (sel) => registry.filter((e) => !e.removed && matches(e, sel)),
};
globalThis.t = (key) =>
  ({
    transcript_m_Text: "文本",
    transcript_arg_file: "文件地址",
    notice: "通知",
    message: "消息",
  })[key] || key;
globalThis.esc = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// 与 core/utils.js 同实现：内联 onclick 里的字符串先转义再走 esc（引号变 &quot;）
globalThis._jsq = (s) =>
  globalThis.esc(
    String(s)
      .replace(/\\/g, "\\\\")
      .replace(/'/g, "\\'")
  );
globalThis.formatTime = () => "12:00:00";
globalThis.getLocale = () => "zh-CN";
let privacy = false;
globalThis.privText = (txt) =>
  privacy && txt != null ? "\u2022".repeat(Math.max(4, Math.min(String(txt).length, 20))) : txt;
const toasts = [];
globalThis.toast = (msg, type) => toasts.push([msg, type]);
const navigations = [];
globalThis.go = (page) => navigations.push(page);
globalThis.switchEventTab = (tab) => navigations.push("tab:" + tab);
let confirmAnswer = false;
globalThis.confirm2 = async () => confirmAnswer;
globalThis.prompt2 = async () => null;
globalThis.showModal = async () => null;
globalThis.authed = true;
globalThis.showLogin = () => {};
globalThis._copyToClipboard = async () => {};
// 页面里的延时刷新不自动触发，由测试显式执行
const timers = [];
globalThis.setTimeout = (fn) => {
  timers.push(fn);
  return timers.length;
};

// ── 后端桩：记下每次请求 ──
const requests = [];
let sendResponder = null;
const query = (url) => new URLSearchParams(url.split("?")[1] || "");
const CAP = {
  platform: "SnowLuma",
  available: true,
  running: true,
  accounts: [{ name: "default", enabled: true }, { name: "backup", enabled: false }],
  send_methods: [
    { name: "Text", standard: true, args: [{ name: "text", type: "string", required: true }] },
    { name: "Image", standard: true, args: [{ name: "file", type: "string", required: true }] },
    {
      name: "Location",
      standard: true,
      args: [
        { name: "latitude", type: "number", required: true },
        { name: "longitude", type: "number", required: true },
        { name: "title", type: "string", required: false, default: "" },
      ],
    },
    { name: "Raw_ob12", standard: true, args: [{ name: "message", type: "json", required: true }] },
    { name: "Sticker", standard: false, args: [{ name: "file_id", type: "string", required: true }] },
  ],
  api_actions: [
    { name: "get_user_info", group: "user", danger: false, args: [{ name: "user_id", type: "string", required: true }] },
    { name: "get_group_info", group: "group", danger: false, args: [{ name: "group_id", type: "string", required: true }] },
    { name: "leave_group", group: "group", danger: true, args: [{ name: "group_id", type: "string", required: true }] },
    { name: "get_status", group: "meta", danger: false, args: [] },
  ],
};
const GROUP = "SnowLuma:group:630821131";
const PRIV = "SnowLuma:private:2954130853";
const EVENTS = [
  { timestamp: 100, type: "message", detail_type: "group", platform: "SnowLuma", self_id: "bot_001", user_id: "user_101", group_id: "630821131", alt_message: "今晚开黑吗" },
  { timestamp: 50, type: "notice", detail_type: "group_member_increase", platform: "SnowLuma", self_id: "bot_001", user_id: "user_303", group_id: "630821131", alt_message: "group_member_increase" },
  { timestamp: 120, type: "message", detail_type: "private", platform: "SnowLuma", user_id: "2954130853", alt_message: "在吗" },
];
globalThis.api = async (url, opts) => {
  const body = opts && opts.body ? JSON.parse(opts.body) : null;
  requests.push({ url, method: (opts && opts.method) || "GET", body });
  const p = url.split("?")[0];
  const key = query(url).get("session") || "";
  if (p === "/api/transcript/info") return { supported: true, enabled: true };
  if (p === "/api/transcript/sessions")
    return {
      supported: true,
      sessions: [
        { session_key: PRIV, platform: "SnowLuma", detail_type: "private", target_id: "2954130853", count: 1, last_ts: 200, summary: "在吗" },
        { session_key: GROUP, platform: "SnowLuma", detail_type: "group", target_id: "630821131", count: 2, last_ts: 100, summary: "/help" },
      ],
    };
  if (p === "/api/transcript")
    return {
      supported: true,
      messages:
        key === GROUP
          ? [
              { role: "user", sender: "u1", text: "/help", ts: 100, event_id: "evt_in_1", meta: { nickname: "小雪" } },
              { role: "bot", sender: "bot", text: "指令列表", ts: 101, event_id: "evt_out_1", meta: {} },
            ]
          : [],
    };
  if (p === "/api/transcript/trace") return { supported: true, messages: [] };
  if (p === "/api/transcript/names") {
    var keys = (query(url).get("sessions") || "").split(",").filter(Boolean);
    var fixed = { [GROUP]: "深夜开黑群", [PRIV]: "星野" };
    var out = {};
    keys.forEach((k) => { if (fixed[k]) out[k] = fixed[k]; });
    return { names: out };
  }
  if (p === "/api/dsl/capabilities") {
    const platform = query(url).get("platform");
    if (platform === "SnowLuma") return CAP;
    // Yunhu：适配器已加载但没有配置账号
    if (platform === "Yunhu") return Object.assign({}, CAP, { platform, accounts: [] });
    return { platform, available: false, send_methods: [], api_actions: [], accounts: [] };
  }
  if (p === "/api/dsl/send")
    return sendResponder
      ? sendResponder(body)
      : { success: true, method: body.method, result: { status: "ok", retcode: 0, data: null, message_id: "mid_1", message: "" } };
  if (p === "/api/dsl/api")
    return { success: true, action: body.action, result: { status: "ok", retcode: 0, data: { echo: body.action }, message_id: "", message: "" } };
  if (p === "/api/events")
    return { events: EVENTS.filter((e) => (e.group_id || e.user_id) === key.split(":")[2]).sort((a, b) => a.timestamp - b.timestamp) };
  if (p === "/api/adapters") return { adapters: [{ platform: "SnowLuma" }, { platform: "Yunhu" }] };
  if (p === "/api/bots") return { bots: [] };
  if (p === "/api/builder/segments")
    return { standard_segments: [{ type: "text", name: "文本", fields: [{ name: "text", type: "string", required: true }] }] };
  return {};
};

const mod = await import(pathToFileURL(path.join(staticJs, "pages", "transcript.js")).href);
Object.assign(globalThis, mod);
const list = () => el("transcriptMsgList");
const posts = (p) => requests.filter((r) => r.url.split("?")[0] === p && r.method === "POST");
const gets = (p) => requests.filter((r) => r.url.split("?")[0] === p && r.method === "GET");
const lastToast = () => toasts[toasts.length - 1];
const headText = () => el("transcriptCurHead").textContent;
const activeTab = () => (el("trTabEvents").classList.contains("active") ? "events" : "msgs");

// ════════════════ 进入页面：自动选中最近会话 ════════════════
await mod.loadTranscript();
await settle(12);
check("进入页面自动选中最近会话", headText().indexOf(PRIV) >= 0, headText());
check(
  "会话头部：平台 / 目标 / 完整会话键",
  same(
    el("transcriptCurHead").querySelectorAll("span").map((s) => s.textContent),
    ["SnowLuma", "星野", "private · " + PRIV]
  ),
  headText()
);
check("会话列表渲染两行", el("transcriptSessionList").querySelectorAll(".tr-session").length === 2);
const firstRow = el("transcriptSessionList").querySelector(".tr-session");
check("会话列表行带会话键供选中", !!firstRow && firstRow.getAttribute("data-key") === PRIV, el("transcriptSessionList").innerHTML.slice(0, 300));

// ════════════════ 发送区由能力清单驱动 ════════════════
const methodSel = el("trSendMethod");
check(
  "方法下拉 = 标准方法 + 平台扩展方法（按能力清单，不写死）",
  same(
    methodSel.children.map((o) => [o.value, o.textContent]),
    [
      // 未收录文案的方法回退为原名（t() 缺键时返回键名，按"未收录"处理）
      ["Text", "文本 · Text"],
      ["Image", "Image"],
      ["Location", "Location"],
      ["Raw_ob12", "Raw_ob12"],
      ["Sticker", "Sticker"],
    ]
  ),
  JSON.stringify(methodSel.children.map((o) => o.textContent))
);
check("账号下拉：自动 + 全部账号", same(el("trAccount").children.map((o) => o.value), ["", "default", "backup"]));
check("禁用账号在选项上标注", el("trAccount").children[2].textContent.indexOf("module_disabled") >= 0);
check("默认不指定账号", el("trAccount").value === "");
check("适配器在运行时不显示未运行提示", el("trRunHint").style.display === "none");
check("适配器可用时 API 按钮与发送按钮可点", el("trApiBtn").disabled === false && el("sendBtn").disabled === false);

const input = el("trComposerInput");
check("Text 方法：大输入框承载 text 参数", input.style.display === "" && input.getAttribute("data-arg") === "text" && input.disabled === false);

mod.onTranscriptMethodChange("Image");
check("单必填字符串参数的方法：大输入框承载该参数并带本地化占位", input.getAttribute("data-arg") === "file" && input.placeholder === "文件地址");

mod.onTranscriptMethodChange("Location");
const argInputs = () => el("trSendArgs").querySelectorAll("[data-arg]");
check(
  "多参数方法：渲染具名参数表单，数值参数用 number 输入",
  same(
    argInputs().map((i) => [i.getAttribute("data-arg"), i.attrs.type, i.value]),
    [
      ["latitude", "number", ""],
      ["longitude", "number", ""],
      ["title", "text", ""],
    ]
  ),
  JSON.stringify(argInputs().map((i) => [i.getAttribute("data-arg"), i.attrs.type]))
);
check("多参数方法：大输入框隐藏", input.style.display === "none" && input.hasAttr("data-arg") === false);

mod.onTranscriptMethodChange("Raw_ob12");
check(
  "JSON 方法：大输入框预置消息段模板并切换等宽字体",
  input.style.display === "" && input.getAttribute("data-arg") === "message" && input.value.indexOf('"type": "text"') >= 0 && input.classList.contains("tr-input-mono")
);

mod.onTranscriptMethodChange("Sticker");
check("平台扩展方法：未收录的参数回退为原名占位", input.getAttribute("data-arg") === "file_id" && input.placeholder === "file_id");

// 具名参数表单重渲染时保留已填内容
mod.onTranscriptMethodChange("Location");
argInputs()[0].value = "39.9";
mod.onTranscriptMethodChange("Location");
check("重渲染同一方法：已填参数不丢", argInputs()[0].value === "39.9");

// ════════════════ 发送：请求体 ════════════════
mod.onTranscriptMethodChange("Text");
input.value = "你好 <b>面板</b>";
el("trModAt").value = "user_1, user_2，user_3";
el("trModAtAll").checked = true;
el("trModReply").value = " mid_9 ";
el("trAccount").value = "default";
mod.onTranscriptAccountChange("default");
let sentBefore = posts("/api/dsl/send").length;
await mod.sendTranscriptMessage();
await settle();
check("发送只发一次请求", posts("/api/dsl/send").length === sentBefore + 1);
check(
  "发送请求体：会话 / 方法 / 具名参数 / 修饰器 / 账号",
  same(posts("/api/dsl/send").pop().body, {
    session: PRIV,
    method: "Text",
    args: { text: "你好 <b>面板</b>" },
    mods: { at: ["user_1", "user_2", "user_3"], at_all: true, reply: "mid_9" },
    account_id: "default",
  }),
  JSON.stringify(posts("/api/dsl/send").slice(-1)[0].body)
);
check("发送成功：提示带消息 ID", same(lastToast(), ["transcript_sent_with_id", "ok"]), JSON.stringify(lastToast()));
check("发送成功：文本输入框清空", input.value === "");
check(
  "结果条：绿色状态 + 成功文案",
  el("trSendResult").className.indexOf("is-ok") >= 0 && el("trSendResult").textContent.indexOf("transcript_call_ok") >= 0,
  el("trSendResult").className + " | " + el("trSendResult").textContent.slice(0, 60)
);
check("结果条：可点开详情 + 关闭按钮", el("trSendResult").querySelector(".tr-result-open") && el("trSendResult").querySelector(".tr-result-close"));
const fetchBefore = gets("/api/transcript").length;
timers.pop()();
await settle(8);
check("发送后稍后刷新消息流（平台回显后可见）", gets("/api/transcript").length === fetchBefore + 1);

// 未填修饰器 / 账号时请求体不带这两个字段
el("trModAt").value = "";
el("trModAtAll").checked = false;
el("trModReply").value = "";
el("trAccount").value = "";
mod.onTranscriptAccountChange("");
input.value = "纯文本";
await mod.sendTranscriptMessage();
await settle();
check("无修饰器与账号：请求体不带 mods / account_id", same(posts("/api/dsl/send").pop().body, { session: PRIV, method: "Text", args: { text: "纯文本" } }));
timers.length = 0;

// 未填必填参数：不发请求
mod.onTranscriptMethodChange("Location");
sentBefore = posts("/api/dsl/send").length;
await mod.sendTranscriptMessage();
await settle();
check("缺必填参数：不发请求并提示缺哪一项", posts("/api/dsl/send").length === sentBefore && same(lastToast(), ["transcript_missing_args", "er"]), JSON.stringify(lastToast()));

// 适配器调用失败：200 + success:false → 展示原因，不报"已发送"
sendResponder = () => ({ success: false, error: "account offline" });
mod.onTranscriptMethodChange("Text");
input.value = "x";
toasts.length = 0;
await mod.sendTranscriptMessage();
await settle();
check(
  "适配器失败：展示失败原因且不提示已发送",
  toasts.some((x) => x[0] === "account offline" && x[1] === "er") && !toasts.some((x) => x[0] === "transcript_sent_with_id"),
  JSON.stringify(toasts)
);
check("适配器失败：结果框展示原因", el("trSendResult").textContent.indexOf("account offline") >= 0 && el("trSendResult").textContent.indexOf("transcript_call_failed") >= 0, el("trSendResult").innerHTML.slice(0, 400));
check("适配器失败：输入内容保留以便重发", input.value === "x");

// 平台返回 status=failed
sendResponder = () => ({ success: true, method: "Text", result: { status: "failed", retcode: 1400, message: "removed from group", message_id: "" } });
toasts.length = 0;
await mod.sendTranscriptMessage();
await settle();
check("平台返回 failed：提示平台给出的原因", toasts.some((x) => x[0] === "transcript_send_failed" && x[1] === "er"), JSON.stringify(toasts));
check("平台返回 failed：结果条带原因并标红", el("trSendResult").className.indexOf("is-err") >= 0 && el("trSendResult").textContent.indexOf("removed from group") >= 0, el("trSendResult").textContent);
sendResponder = null;
input.value = "";
timers.length = 0;
mod.dismissTranscriptResult();
check("结果框可关闭", el("trSendResult").style.display === "none");

// ════════════════ 会话切换与消息流 ════════════════
mod.switchTranscriptTab("events");
mod.selectTranscriptSession(GROUP);
await settle(12);
check("选中会话：进入详情态", el("transcriptLayout").classList.contains("show-detail"));
check("选中会话：头部换成该会话", headText().indexOf(GROUP) >= 0 && headText().indexOf("630821131") >= 0, headText());
check("切换会话后回到「消息」标签", activeTab() === "msgs");
check(
  "消息流：user / bot 两种气泡，事件 ID 收进元数据按钮",
  same(
    list().querySelectorAll(".tr-msg").map((m) => m.classList.contains("bot")),
    [false, true]
  ) &&
    same(
      list().querySelectorAll(".tr-meta-btn").map((b) => b.getAttribute("data-eid")),
      ["evt_in_1", "evt_out_1"]
    ),
  list().textContent
);
check("消息流：发送者昵称取自 meta.nickname", list().textContent.indexOf("小雪") >= 0, list().innerHTML.slice(0, 300) + " || " + list().textContent);
check(
  "消息流：动作胶囊挂在各自气泡内（回复 / @ 发言者）",
  list()
    .querySelectorAll(".tr-msg")
    .every((m) => !!m.querySelector(".tr-bubble .tr-actions")) &&
    list().querySelectorAll(".tr-act").length > 0 &&
    list().querySelectorAll(".tr-bubble .tr-act").length === list().querySelectorAll(".tr-act").length,
  list().innerHTML.slice(0, 400)
);
{
  // 触屏：点按气泡展开动作，点别处收起；鼠标环境点按不展开
  const mq = globalThis.matchMedia;
  const firstMsg = list().querySelectorAll(".tr-msg")[0];
  const textEl = firstMsg.querySelector(".tr-text");
  globalThis.matchMedia = (q) => ({ matches: q === "(hover: none)" });
  docClickListeners.forEach((fn) => fn({ target: textEl }));
  const shown = firstMsg.classList.contains("is-active");
  docClickListeners.forEach((fn) => fn({ target: el("transcriptSessionList") }));
  const hidden = !firstMsg.classList.contains("is-active");
  globalThis.matchMedia = () => ({ matches: false });
  docClickListeners.forEach((fn) => fn({ target: textEl }));
  const mouseIgnored = !firstMsg.classList.contains("is-active");
  globalThis.matchMedia = mq;
  check("触屏：点按气泡展开动作，点别处收起；鼠标环境点按不展开", shown && hidden && mouseIgnored);
}
check("标签计数 = 消息条数", el("trTabMsgCount").textContent === "2");

// 元数据按钮 → 按链路查看
const beforeTrace = gets("/api/transcript/trace").length;
// 通过元数据按钮的「按链路查看」入口进入链路模式（模态桩直接返回 trace）
globalThis.showModal = async () => "trace";
const metaBtn = list().querySelector('.tr-meta-btn[data-eid="evt_in_1"]');
mod.openTranscriptMeta(metaBtn);
await settle(6);
await settle(8);
check("点事件 ID 进入链路回放：回到消息标签并请求 /api/transcript/trace", activeTab() === "msgs" && gets("/api/transcript/trace").length === beforeTrace + 1);
check("链路回放：横幅展示并保留会话头部", el("transcriptTraceBanner").style.display === "" && el("transcriptTraceBanner").textContent.indexOf("evt_in_1") >= 0 && headText().indexOf(GROUP) >= 0);
mod.exitTranscriptTrace();
await settle(8);
check("退出链路回放：横幅收起", el("transcriptTraceBanner").style.display === "none");

// ════════════════ 事件标签 ════════════════
const evBefore = gets("/api/events").length;
mod.switchTranscriptTab("events");
await settle(12);
check("事件标签复用 /api/events，按会话键过滤", gets("/api/events").pop().url === "/api/events?session=" + encodeURIComponent(GROUP) + "&limit=200", gets("/api/events").pop().url);
check("标签高亮切到事件", activeTab() === "events");
const evRows = list().querySelectorAll(".tr-ev");
check("只渲染本会话的事件", evRows.length === 2, String(evRows.length));
check(
  "事件按时间升序（最新沉底），类型本地化",
  evRows[0].querySelector(".tr-ev-title").textContent === "group_member_increase" && evRows[0].querySelector(".tr-ev-type").textContent === "通知" && evRows[1].querySelector(".tr-ev-title").textContent === "今晚开黑吗",
  evRows.map((r) => r.textContent).join(" | ")
);
check("事件计数写入标签", el("trTabEvCount").textContent === "2");
check("通知事件副标题不重复 detail_type", evRows[0].querySelector(".tr-ev-sub").textContent.split("group_member_increase").length === 1, evRows[0].querySelector(".tr-ev-sub").textContent);
check("事件行默认收起", evRows[1].classList.contains("open") === false && evRows[1].querySelector(".tr-ev-raw").textContent.length > 0);
mod.toggleTranscriptEvent(evRows[1]);
check("事件行点击后展开", evRows[1].classList.contains("open"));

privacy = true;
mod.switchTranscriptTab("msgs");
await settle(6);
mod.switchTranscriptTab("events");
await settle(12);
const raw = list().querySelectorAll(".tr-ev-raw")[1].textContent;
check("隐私模式：原始 JSON 里的 ID 类字段打码", raw.indexOf('"user_id": "••••••••"') >= 0 && raw.indexOf("user_101") < 0 && raw.indexOf("bot_001") < 0, raw);
check("隐私模式：消息内容不打码", raw.indexOf("今晚开黑吗") >= 0);
privacy = false;
mod.switchTranscriptTab("msgs");
await settle(8);

// ════════════════ 没有记录的会话也能直接发送；会话键不合法不跳转 ════════════════
navigations.length = 0;
mod.transcriptOpenSession("SnowLuma:group");
check("会话键不是三段：提示且不跳转", navigations.length === 0 && lastToast()[0] === "transcript_invalid_session", JSON.stringify([navigations, lastToast()]));
mod.transcriptOpenSession("Yunhu:private:777");
check("跨页跳转：进入收件箱页", same(navigations, ["transcript"]));
await mod.loadTranscript();
await settle(12);
check("时间窗内没有记录的会话也被选中", headText().indexOf("Yunhu:private:777") >= 0, headText());
check("无记录会话：空态文案 + 发送区可用", list().textContent.indexOf("transcript_msg_empty") >= 0 && el("transcriptMsgsCard").style.display === "" && input.disabled === false, list().textContent);
check(
  "其它平台：账号下拉按该平台能力重建",
  same(el("trAccount").children.map((o) => o.value), [""]) && el("trAccountWrap").style.display === "none"
);
await mod.loadTranscript();
await settle(12);
check("再次进入页面：保持上次选中的会话（不在列表里也不跳走）", headText().indexOf("Yunhu:private:777") >= 0, headText());

// 适配器未加载
mod.transcriptOpenSession("Ghost:group:1");
await mod.loadTranscript();
await settle(12);
check(
  "适配器未加载：方法下拉隐藏、输入框置灰并说明原因、API 按钮禁用",
  el("trSendMethodWrap").style.display === "none" && input.disabled === true && input.placeholder === "transcript_adapter_unavailable" && el("trApiBtn").disabled === true,
  JSON.stringify([el("trSendMethodWrap").style.display, input.disabled, input.placeholder])
);
const ghostBefore = posts("/api/dsl/send").length;
await mod.sendTranscriptMessage();
check("适配器未加载：不发请求", posts("/api/dsl/send").length === ghostBefore);

// ════════════════ 标准动作面板（ApiDSL） ════════════════
mod.selectTranscriptSession(GROUP);
await settle(12);
await mod.openTranscriptApiPanel();
check("动作面板打开并锁定背景滚动", !!document.querySelector(".tr-api-ov") && body.classList.contains("modal-open"));
const ov = document.querySelector(".tr-api-ov");
const apiPosts = () => posts("/api/dsl/api");
check(
  "动作清单按分组渲染，破坏性动作带标记",
  same(
    ov.querySelector("[data-api-list]").querySelectorAll(".tr-api-item").map((b) => [b.getAttribute("data-api-name"), b.querySelector(".tr-api-danger-dot") ? 1 : 0]),
    [
      ["get_user_info", 0],
      ["get_group_info", 0],
      ["leave_group", 1],
      ["get_status", 0],
      ["__custom__", 0],
    ]
  ),
  JSON.stringify(ov.querySelector("[data-api-list]").querySelectorAll(".tr-api-item").map((b) => b.getAttribute("data-api-name")))
);
check("清单按分组加了小标题", same(ov.querySelector("[data-api-list]").querySelectorAll(".tr-api-group-title").map((g) => g.textContent), ["transcript_ag_user", "transcript_ag_group", "transcript_ag_meta", "transcript_ag_ext"]));
check("默认选中与会话对应的无破坏性动作", ov.querySelector("[data-api-action] .chip-pr").textContent === "get_group_info");
check(
  "参数表单由动作签名生成，群 ID 按会话预填",
  same(
    ov.querySelector("[data-api-params]").querySelectorAll("[data-arg]").map((i) => [i.getAttribute("data-arg"), i.value]),
    [["group_id", "630821131"]]
  )
);
ov.querySelector("[data-api-account]").value = "default";
await mod.runTranscriptApi();
await settle();
check(
  "调用动作：POST /api/dsl/api，带平台 / 动作 / 参数 / 账号",
  same(apiPosts().pop().body, { platform: "SnowLuma", action: "get_group_info", params: { group_id: "630821131" }, account_id: "default" })
);
check("调用成功：结果区展示标准响应、带复制按钮", ov.querySelector("[data-api-result]").classList.contains("show") && ov.querySelector("[data-api-result]").querySelector("[data-api-copy]") && ov.querySelector("[data-api-hint]").textContent === "transcript_call_ok");

mod.selectTranscriptApi("get_user_info");
const missBefore = apiPosts().length;
await mod.runTranscriptApi();
check("缺必填参数：不发请求并在面板内提示", apiPosts().length === missBefore && ov.querySelector("[data-api-hint]").textContent.indexOf("transcript_missing_args") === 0);

mod.selectTranscriptApi("get_status");
const noArgBefore = apiPosts().length;
await mod.runTranscriptApi();
await settle();
check("无参数动作：直接调用", apiPosts().length === noArgBefore + 1 && same(apiPosts().pop().body.params, {}));

mod.selectTranscriptApi("leave_group");
ov.querySelector("[data-api-params] [data-arg]").value = "630821131";
confirmAnswer = false;
let dangerBefore = apiPosts().length;
await mod.runTranscriptApi();
await settle();
check("破坏性动作：取消确认则不调用", apiPosts().length === dangerBefore);
confirmAnswer = true;
await mod.runTranscriptApi();
await settle();
check("破坏性动作：确认后调用", apiPosts().length === dangerBefore + 1 && apiPosts().pop().body.action === "leave_group");
confirmAnswer = false;

mod.selectTranscriptApi("");
const customBefore = apiPosts().length;
ov.querySelector("[data-api-custom-name]").value = " snowluma.poke ";
ov.querySelector("[data-api-custom-params]").value = "[1, 2]";
await mod.runTranscriptApi();
check("自定义动作：参数不是 JSON 对象 → 不调用", apiPosts().length === customBefore && ov.querySelector("[data-api-hint]").textContent === "transcript_api_params_invalid");
ov.querySelector("[data-api-custom-params]").value = '{"user_id": "42", "times": 2}';
await mod.runTranscriptApi();
await settle();
check("自定义动作：动作名去空格、参数解析为对象后调用", same(apiPosts().pop().body, { platform: "SnowLuma", action: "snowluma.poke", params: { user_id: "42", times: 2 }, account_id: "default" }));
ov.querySelector("[data-api-custom-name]").value = "   ";
const nameBefore = apiPosts().length;
await mod.runTranscriptApi();
check("自定义动作：动作名为空 → 不调用", apiPosts().length === nameBefore && ov.querySelector("[data-api-hint]").textContent === "transcript_api_custom_name_required");

ov.querySelector("[data-api-custom-name]").value = "snowluma.poke";
ov.querySelector("[data-api-custom-params]").value = "";
await mod.runTranscriptApi();
await settle();
check("自定义动作：参数留空 → 传空对象", same(apiPosts().pop().body.params, {}), JSON.stringify(apiPosts().slice(-1)[0].body));

const search = ov.querySelector("[data-api-search]");
search.value = "leave";
search.oninput.call(search);
check(
  "搜索：清单按动作名过滤（自定义入口常驻）",
  ov.querySelector("[data-api-list]").querySelectorAll(".tr-api-item[data-api-name]").map((b) => b.getAttribute("data-api-name")).join() === "leave_group,__custom__"
);
mod.closeTranscriptApiPanel();
check("关闭面板：移除浮层并解除滚动锁", document.querySelector(".tr-api-ov") === null && body.classList.contains("modal-open") === false);

// feedback.js（组件求值时执行，EP 挂在 window）
await import(pathToFileURL(path.join(staticJs, "components", "feedback.js")).href);
const EP = globalThis.EP;

// ════════════════ 发送快捷键：桌面 Enter 发送，窄屏 Enter 换行 ════════════════
mod.selectTranscriptSession(GROUP);
await settle(12);
mod.onTranscriptMethodChange("Text");
input.value = "多行\n文本";
let prevented = 0;
const keyEvt = (over) =>
  Object.assign({ key: "Enter", shiftKey: false, isComposing: false, preventDefault() { prevented++; } }, over);
const enterBefore = posts("/api/dsl/send").length;
globalThis.matchMedia = () => ({ matches: true }); // 桌面宽度
mod.onTranscriptComposerKey(keyEvt({}));
check("桌面：Enter 发送并拦掉默认换行", prevented === 1 && posts("/api/dsl/send").length === enterBefore + 1);
prevented = 0;
mod.onTranscriptComposerKey(keyEvt({ shiftKey: true }));
mod.onTranscriptComposerKey(keyEvt({ isComposing: true }));
check("桌面：Shift+Enter 与输入法组合中的 Enter 不发送", prevented === 0 && posts("/api/dsl/send").length === enterBefore + 1);
globalThis.matchMedia = () => ({ matches: false }); // 窄屏：软键盘没有 Shift
mod.onTranscriptComposerKey(keyEvt({}));
check("窄屏：Enter 不拦截（换行），发送点按钮", prevented === 0 && posts("/api/dsl/send").length === enterBefore + 1);
input.value = "";
timers.length = 0;

// ════════════════ 与事件构建器互跳（入站 ⇄ 出站） ════════════════
const eventsMod = await import(pathToFileURL(path.join(staticJs, "pages", "events.js")).href);
Object.assign(globalThis, eventsMod);
globalThis.builderState = { eventType: "message", detailType: "", platform: "", botId: "", customPlatform: false, customBot: false, messageSegments: [] };
el("platformSelect").innerHTML = '<option value="">请选择平台</option>';
el("sessionType").innerHTML = '<option value="private">私聊</option><option value="group">群聊</option><option value="channel">频道</option>';
el("sessionId").value = "";
// 刚切到构建器页：平台下拉还没加载
window._builderPlatformsLoaded = false;
window._builderSegmentsLoaded = true;
window.messageSegmentTypes = await globalThis.api("/api/builder/segments");
window.builderPrefill = null;

navigations.length = 0;
mod.openBuilderForTranscriptSession();
await settle(14);
check("收件箱 → 构建器：切到事件流页并打开构建器标签", same(navigations, ["event-stream", "tab:ev-builder"]), JSON.stringify(navigations));
check(
  "收件箱 → 构建器：带着同一会话（群会话 → group / 群 ID / detail_type）",
  same(window.builderPrefill, { platform: "SnowLuma", sessionType: "group", sessionId: "630821131", detailType: "group" }),
  JSON.stringify(window.builderPrefill)
);
check("平台下拉未加载：预填先挂起，不写半截值", el("sessionId").value === "" && el("platformSelect").children.length === 1);
check("预填挂起时不提示已填充", toasts.every((x) => x[0] !== "builder_prefilled"));

// 平台下拉加载完（真实流程里由 loadPlatforms 收尾）：预填生效
toasts.length = 0;
await eventsMod.loadPlatforms();
await settle(10);
check(
  "预填：平台 / 会话类型 / 会话 ID / 详情类型",
  el("platformSelect").value === "SnowLuma" && el("sessionType").value === "group" && el("sessionId").value === "630821131" && el("detailType").value === "group" && builderState.detailType === "group" && builderState.platform === "SnowLuma",
  JSON.stringify([el("platformSelect").value, el("sessionType").value, el("sessionId").value, el("detailType").value])
);
check("预填：默认补一条文本段", el("messageSegments").querySelectorAll(".message-segment").length === 1 && builderState.messageSegments.length === 1);
check("预填：事件 JSON 预览带会话 ID", el("eventJsonPreview").textContent.indexOf('"group_id": "630821131"') >= 0, el("eventJsonPreview").textContent);
check("预填完成：待应用上下文清空并提示", window.builderPrefill === null && same(lastToast(), ["builder_prefilled", "ok"]), JSON.stringify(lastToast()));

// 平台下拉已加载时再预填：立即生效
eventsMod.builderPrefillSession({ platform: "Yunhu", sessionType: "private", sessionId: "555", detailType: "private" });
check(
  "平台下拉已加载：预填立即生效",
  el("platformSelect").value === "Yunhu" && el("sessionType").value === "private" && el("sessionId").value === "555" && el("detailType").value === "private" && window.builderPrefill === null,
  JSON.stringify([el("platformSelect").value, el("sessionId").value, el("detailType").value])
);
check("重复预填不重复加消息段", el("messageSegments").querySelectorAll(".message-segment").length === 1);

// 清单里没有的平台：走自定义平台输入
eventsMod.builderPrefillSession({ platform: "Matrix", sessionType: "channel", sessionId: "99", detailType: "channel" });
check(
  "清单外的平台：切到自定义平台输入",
  builderState.customPlatform === true && el("platformSelect").disabled === true && el("platformCustom").value === "Matrix" && el("customPlatformGroup").style.display === "block" && el("sessionType").value === "channel" && builderState.platform === "Matrix",
  JSON.stringify([builderState.customPlatform, el("platformSelect").disabled, el("platformCustom").value, el("customPlatformGroup").style.display, el("sessionType").value])
);

// 构建器 → 收件箱
eventsMod.builderPrefillSession({ platform: "SnowLuma", sessionType: "group", sessionId: "630821131", detailType: "group" });
check("回到清单内的平台：自定义平台输入收起", builderState.customPlatform === false && el("platformSelect").disabled === false && el("customPlatformGroup").style.display === "none");
mod.selectTranscriptSession(PRIV);
await settle(10);
navigations.length = 0;
eventsMod.builderOpenTranscript();
await settle(12);
check("构建器 → 收件箱：跳到收件箱页", same(navigations, ["transcript"]), JSON.stringify(navigations));
await mod.loadTranscript();
await settle(12);
check("构建器 → 收件箱：选中构建器里的那个会话", headText().indexOf(GROUP) >= 0, headText());

// 没填会话 ID：提示并留在构建器
el("sessionId").value = "  ";
navigations.length = 0;
toasts.length = 0;
eventsMod.builderOpenTranscript();
check("未填会话 ID：提示且不跳转", navigations.length === 0 && same(lastToast(), ["builder_need_session", "er"]), JSON.stringify([navigations, lastToast()]));

// ════════════════ 头部「更多」菜单 ════════════════
mod.toggleTranscriptMore();
check("更多菜单：点击展开", el("transcriptMoreWrap").classList.contains("open"));
mod.closeTranscriptMore();
check("更多菜单：可关闭", el("transcriptMoreWrap").classList.contains("open") === false);

// ════════════════ 本批新增：名称 / 搜索 / 过滤 / 重试 / 记忆 / WS 增量 / 面板先开后填 ════════════════
mod.selectTranscriptSession(GROUP);
await settle(14);
check(
  "会话名解析：列表与详情头显示群名",
  el("transcriptSessionList").textContent.indexOf("深夜开黑群") >= 0 && headText().indexOf("深夜开黑群") >= 0,
  headText()
);
const firstRowId = el("transcriptSessionList").querySelector(".tr-session-id");
check(
  "群名下方保留会话 ID",
  !!firstRowId && firstRowId.textContent === el("transcriptSessionList").querySelector(".tr-session").getAttribute("data-key").split(":")[2],
  firstRowId ? firstRowId.textContent : "none"
);
mod.onTranscriptSessionSearch("630");
await settle(6);
check("会话搜索：按 ID 过滤", el("transcriptSessionList").querySelectorAll(".tr-session").length === 1);
mod.onTranscriptSessionSearch("nomatch");
await settle(4);
check("会话搜索：无结果空态", el("transcriptSessionList").textContent.indexOf("transcript_no_match") > -1);
mod.onTranscriptSessionSearch("");
await settle(4);

// 事件类型过滤
mod.switchTranscriptTab("events");
await settle(14);
mod.setTranscriptEvFilter("notice");
await settle(6);
check(
  "事件过滤：只显示通知",
  list().querySelectorAll(".tr-ev").length === 1 && list().querySelectorAll(".tr-ev")[0].textContent.indexOf("group_member_increase") > -1,
  list().textContent
);
check("过滤芯片高亮", list().querySelector('[data-type="notice"]').classList.contains("active"));
mod.setTranscriptEvFilter("all");
await settle(4);
check("过滤恢复全部", list().querySelectorAll(".tr-ev").length === 2);
mod.switchTranscriptTab("msgs");
await settle(8);

// WS 增量：消息追加 + 事件追加
const wsBefore = list().querySelectorAll(".tr-msg").length;
const wsEv = { id: "evt_ws_1", time: Math.floor(Date.now() / 1000) + 200, type: "message", detail_type: "group", platform: "SnowLuma", group_id: "630821131", user_id: "user_777", alt_message: "实时来的消息" };
mod._trWsEvent(wsEv);
check(
  "WS 增量：消息追加到消息流",
  list().querySelectorAll(".tr-msg").length === wsBefore + 1 && list().textContent.indexOf("实时来的消息") >= 0,
  list().textContent.slice(-120)
);
const wsNode = [...list().querySelectorAll(".tr-msg")].pop();
check(
  "WS 增量：气泡带事件 ID 与元数据入口",
  wsNode.getAttribute("data-eid") === "evt_ws_1" && !!wsNode.querySelector(".tr-bubble .tr-meta-btn"),
  wsNode.getAttribute("data-eid")
);
check(
  "WS 增量：同样带动作胶囊（挂在气泡内）",
  !!wsNode.querySelector(".tr-bubble .tr-actions")
);
// 同一事件重复推送：不新增气泡
mod._trWsEvent(wsEv);
mod._trWsEvent(wsEv);
check(
  "WS 增量：重复事件不重复渲染",
  list().querySelectorAll(".tr-msg").length === wsBefore + 1,
  String(list().querySelectorAll(".tr-msg").length)
);
// 自己发出的消息（self_id == user_id）排在右侧 bot 气泡
mod._trWsEvent({ id: "evt_ws_bot", time: Math.floor(Date.now() / 1000) + 260, type: "message", detail_type: "group", platform: "SnowLuma", group_id: "630821131", self_id: "bot_001", user_id: "bot_001", alt_message: "机器人自己发的" });
const botNode = [...list().querySelectorAll(".tr-msg")].pop();
check(
  "WS 增量：机器人消息排在右侧",
  botNode.classList.contains("bot") && botNode.textContent.indexOf("机器人自己发的") >= 0,
  botNode.className
);
mod.switchTranscriptTab("events");
await settle(10);
const evBefore2 = list().querySelectorAll(".tr-ev").length;
const wsNotice = { id: "evt_ws_notice", time: Math.floor(Date.now() / 1000) + 200, type: "notice", detail_type: "group_member_decrease", platform: "SnowLuma", group_id: "630821131", user_id: "user_303", alt_message: "group_member_decrease" };
mod._trWsEvent(wsNotice);
check(
  "WS 增量：事件追加到事件流",
  list().querySelectorAll(".tr-ev").length === evBefore2 + 1 && list().textContent.indexOf("group_member_decrease") >= 0,
  String(evBefore2) + "/" + list().querySelectorAll(".tr-ev").length
);
mod._trWsEvent(wsNotice);
check(
  "WS 增量：重复事件不重复追加",
  list().querySelectorAll(".tr-ev").length === evBefore2 + 1,
  String(list().querySelectorAll(".tr-ev").length)
);
mod.switchTranscriptTab("msgs");
await settle(8);

// 失败重试
sendResponder = () => ({ success: false, error: "boom" });
mod.onTranscriptMethodChange("Text");
input.value = "要重试的";
toasts.length = 0;
await mod.sendTranscriptMessage();
await settle();
const retryBtn = el("trSendResult").querySelector(".tr-result-retry");
check("失败结果条带重试按钮", !!retryBtn && retryBtn.textContent === "transcript_retry", retryBtn ? retryBtn.textContent : "none");
const beforeRetry = posts("/api/dsl/send").length;
sendResponder = null;
await mod.retryTranscriptSend();
await settle();
check("重试：重发同一请求体并成功", posts("/api/dsl/send").length === beforeRetry + 1 && posts("/api/dsl/send").pop().body.args.text === "要重试的");
input.value = "";
timers.length = 0;

// 记住发送方法 / 账号
mod.onTranscriptMethodChange("Image");
check("方法记忆写入 localStorage", _lsStore["ep_tr_method"] === "Image");
mod.onTranscriptAccountChange("default");
check("账号记忆写入 localStorage", _lsStore["ep_tr_account"] === "default");
mod.selectTranscriptSession(GROUP);
await settle(14);
check("重开会话：恢复记忆的方法", el("trSendMethod").value === "Image", el("trSendMethod").value);
mod.onTranscriptMethodChange("Text");
mod.onTranscriptAccountChange("");
timers.length = 0;

// 日期分隔线（stub 消息跨两天）
mod.selectTranscriptSession(GROUP);
await settle(12);
check("消息流带日期分隔线", list().querySelectorAll(".tr-date").length >= 1, String(list().querySelectorAll(".tr-date").length));

// API 面板先开后填：不 await，先断言同步可见的浮层
const apiOpening = mod.openTranscriptApiPanel();
const ov2 = document.querySelector(".tr-api-ov");
check(
  "面板先开：浮层同步可见、清单仍为空",
  !!ov2 && ov2.querySelector("[data-api-list]").querySelectorAll(".tr-api-item").length === 0,
  ov2 ? String(ov2.querySelector("[data-api-list]").querySelectorAll(".tr-api-item").length) : "no-ov"
);
await apiOpening;
await settle(16);
check("能力到位：清单填充并选中默认动作", ov2.querySelector("[data-api-list]").querySelectorAll(".tr-api-item").length >= 4 && ov2.querySelector("[data-api-action] .chip-pr").textContent === "get_group_info");
// 调用计时：hint 在执行后显示耗时文本
ov2.querySelector("[data-api-account]").value = "";
await mod.runTranscriptApi();
await settle();
check("调用完成：hint 恢复成功文案", ov2.querySelector("[data-api-hint]").textContent === "transcript_call_ok");
mod.closeTranscriptApiPanel();

// 反馈组件：忙碌指示与错误详情
const fbBtn = makeEl("", "button");
fbBtn.className = "btn";
document.body.appendChild(fbBtn);
docClickListeners.forEach((fn) => fn({ target: fbBtn, key: "" }));
check("EP 反馈组件就绪", typeof EP._fbReqStart === "function" && typeof EP._fbHttpError === "function" && typeof EP.showErrorDetail === "function");
const rec = EP._fbReqStart();
check("点击归属：记录到被点击控件", !!rec && rec.owner === fbBtn, JSON.stringify({ has: !!rec, owner: rec && rec.owner === fbBtn }));
timers.splice(0).forEach((fn) => fn()); // 越过 80ms 显示阈值
check("点击归属：请求开始后标记忙碌", fbBtn.classList.contains("is-busy"));
EP._fbReqEnd(rec);
timers.splice(0).forEach((fn) => fn());
check("请求结束：忙碌解除", fbBtn.classList.contains("is-busy") === false);
const entry = EP._fbHttpError({ path: "/api/x", method: "GET", status: 502, body: { error: "disk full" } });
check("错误记录：带原因与状态", EP._fbErrorReason(entry) === "disk full" && entry.status === 502);
toasts.length = 0;
EP._fbErrorToast(entry, t("server_error"));
check("错误 toast：展示适配器原因", toasts.length === 1 && toasts[0][0].indexOf("disk full") > -1 && toasts[0][1] === "er", JSON.stringify(toasts));

console.log(JSON.stringify({ ok: failures.length === 0, checks, failures: failures.slice(0, 25) }));
process.exit(failures.length === 0 ? 0 : 1);
