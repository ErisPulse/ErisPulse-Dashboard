// 作用域规则编辑（permissions.js）回归 —— node 侧。
//
// 用法: node scope_editor.mjs <static/js 目录> <dash.html 路径>
//
// 出过的问题：模块绑定编辑器的 Bot 级下拉，选中即被冲回「全部 Bot」——
// Bot 下拉的 onchange 误接到平台切换的处理上，选项被重建、选中值丢失，
// 界面上始终建不出 Bot 级规则。这里按浏览器的方式触发 dash.html 里的
// 内联 onchange（表达式取自 HTML，不写死函数名），连同编辑模态的开合 /
// 分发 / 校验与主人分组卡渲染一起锁住。

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [staticJs, dashHtml] = process.argv.slice(2);
const failures = [];
let checks = 0;
const check = (name, cond, detail) => {
  checks += 1;
  if (!cond) failures.push(name + (detail ? "：" + detail : ""));
};

// ── 浏览器环境桩 ──
class ClassList {
  constructor() {
    this.set = new Set();
  }
  add(...c) {
    c.forEach((x) => this.set.add(x));
  }
  remove(...c) {
    c.forEach((x) => this.set.delete(x));
  }
  contains(c) {
    return this.set.has(c);
  }
  toggle(c, on) {
    const next = on === undefined ? !this.set.has(c) : !!on;
    next ? this.set.add(c) : this.set.delete(c);
    return next;
  }
}

const escHtml = (s) =>
  String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
const unescHtml = (s) =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

let focused = 0;
const makeElement = (tag) => ({
  tagName: tag,
  className: "",
  innerHTML: "",
  textContent: "",
  value: "",
  checked: false,
  style: {},
  dataset: {},
  classList: new ClassList(),
  isConnected: true,
  focus() {
    focused += 1;
  },
  appendChild() {},
  remove() {},
  querySelector() {
    return null;
  },
  querySelectorAll() {
    return [];
  },
});

// select 桩：从 innerHTML 解析 option；选项被重建后选中值回到首项（同浏览器）
const makeSelect = () => {
  const el = makeElement("select");
  let html = "";
  el._options = [];
  let val = "";
  Object.defineProperty(el, "innerHTML", {
    get: () => html,
    set(v) {
      html = v;
      el._options = [];
      const re = /<option value="([^"]*)"[^>]*>([^<]*)<\/option>/g;
      let m;
      while ((m = re.exec(v))) el._options.push({ value: unescHtml(m[1]), text: m[2] });
      val = el._options.length ? el._options[0].value : "";
    },
  });
  Object.defineProperty(el, "value", {
    get: () => val,
    set(v) {
      val = v;
    },
  });
  el.appendChild = (opt) => {
    el._options.push({ value: opt.value, text: opt.textContent });
  };
  el.querySelector = (sel) => {
    const m = /^option\[value="(.*)"\]$/.exec(sel);
    if (!m) return null;
    return el._options.some((o) => o.value === unescHtml(m[1])) ? {} : null;
  };
  return el;
};

const elementsById = {};
const SELECT_IDS = [
  "scopeModulePlatform",
  "scopeModuleBot",
  "scopeIdnLevel",
  "scopeIdnPlatform",
  "scopeIdnBot",
  "scopeActionModule",
  "scopeActionType",
  "scopeTestPlatform",
  "scopeTestBot",
  "scopeTestModule",
  "scopeTestKind",
  "scopeTestAction",
  "masterAddPlatform",
];
SELECT_IDS.forEach((id) => {
  elementsById[id] = makeSelect();
});

const docListeners = [];
let openMenus = [];
const triggerFocus = {
  focus() {
    focused += 1;
  },
};
let bodyClassList = new ClassList();
const activeBefore = { focus() {}, isConnected: true };

globalThis.window = globalThis;
globalThis.lang = "zh";
globalThis.t = (key) => key; // 回键名便于断言
globalThis.esc = escHtml;
globalThis.applyI18n = () => {};
globalThis.confirm2 = async () => true;
globalThis.CSS = { escape: (s) => s };
globalThis.getAdapterLogo = (name) => (name === "Yunhu" ? "/res/adapter_logo/yunhu.png" : null);
const toasts = [];
globalThis.toast = (msg, type) => toasts.push([msg, type]);
globalThis.localStorage = { getItem: () => null, setItem() {} };

// 多选组件桩：记录选中集合与关闭次数
const msInstances = [];
globalThis.EP = {
  _openMenus: () => openMenus,
  createMultiSelect(opts) {
    const inst = {
      host: opts.host,
      selected: new Set(),
      closed: 0,
      setItems() {},
      getSelected() {
        return this.selected;
      },
      close() {
        this.closed += 1;
      },
    };
    msInstances.push(inst);
    return inst;
  },
};

globalThis.document = {
  activeElement: activeBefore,
  body: { classList: bodyClassList, appendChild() {} },
  createElement: makeElement,
  getElementById(id) {
    if (!elementsById[id]) {
      elementsById[id] = makeElement("div");
      // 模态容器：能定位到当前可见视图的首个控件
      if (id === "scopeEditorOv") {
        elementsById[id].querySelector = () => ({ querySelector: () => triggerFocus });
      }
    }
    return elementsById[id];
  },
  querySelector(sel) {
    return sel === ".modal-overlay.show" && byId("scopeEditorOv").classList.contains("show")
      ? byId("scopeEditorOv")
      : null;
  },
  querySelectorAll() {
    return [];
  },
  addEventListener(type, fn, capture) {
    docListeners.push({ type, fn, capture });
  },
  removeEventListener(type, fn, capture) {
    const i = docListeners.findIndex((l) => l.type === type && l.fn === fn && l.capture === capture);
    if (i >= 0) docListeners.splice(i, 1);
  },
};
// 未登记的 id 按需建通用元素桩
const byId = (id) => document.getElementById(id);
const fireKey = (key) => {
  docListeners
    .filter((l) => l.type === "keydown")
    .forEach((l) =>
      l.fn({ key, preventDefault() {}, stopPropagation() {} }),
    );
};

// state.js 挂在 window 上的页面状态
Object.assign(globalThis, {
  _scopeData: null,
  _scopePlatformBots: {},
  _scopeRegisteredModules: [],
  _scopeEditorTarget: null,
  _scopeMsWhite: null,
  _scopeMsBlock: null,
  _scopeIdnPolicy: "allow",
  _scopeTransferData: null,
  _scopeImportParsed: null,
  _scopeImportMode: "merge",
  _masterEntries: [],
  _masterProviders: [],
  _masterFilter: "",
  _masterPlatforms: [],
  _masterGlobalKeySupported: true,
});

const calls = [];
const scopeResp = {
  supported: true,
  default_allow: true,
  topology: {
    platforms: { matrix: { modules: ["Chat"], blocked: [] } },
    bots: {},
    sessions: {},
    identity: {},
    actions: {},
  },
  stats: {},
  runtime_bindings: [
    { path: "bots.matrix.b1.modules", owner: "DemoScheduler", value: { modules: ["Cron"] } },
  ],
};
globalThis.api = async (url, opts) => {
  calls.push({ url, opts });
  if (url === "/api/scope") return scopeResp;
  if (url === "/api/adapters")
    return {
      adapters: [
        { platform: "matrix", bots: [{ bot_id: "@meta_bot:x.io" }, { bot_id: "@united_bot:x.io" }] },
        { platform: "yunhu", bots: [{ bot_id: "bot_y" }] },
      ],
    };
  if (url === "/api/modules") return { modules: [{ name: "Chat", type: "module" }] };
  return { success: true };
};
const lastCallTo = (url) => calls.filter((c) => c.url === url).pop();
const bodyOf = (c) => JSON.parse(c.opts.body);

const mod = await import(pathToFileURL(path.join(staticJs, "pages", "permissions.js")).href);
const pickerMod = await import(pathToFileURL(path.join(staticJs, "components", "candidate-picker.js")).href);
// main.js 把各模块的全部导出挂到 window，内联 onclick 才找得到；
// 页面代码里的裸全局（如 _jsq）同样来自这条挂载
const utils = await import(pathToFileURL(path.join(staticJs, "core", "utils.js")).href);
Object.assign(globalThis, utils, mod);

// 取 dash.html 中某 id 元素的内联事件属性，按浏览器方式在全局作用域执行
const inlineAttr = (id, attr) => {
  const html = fs.readFileSync(dashHtml, "utf8");
  const tag = new RegExp("<[a-z]+\\b[^<>]*\\bid=\"" + id + "\"[^<>]*>", "s").exec(html);
  if (!tag) return null;
  const am = new RegExp("\\s" + attr + "=\"([^\"]*)\"").exec(tag[0]);
  return am ? am[1] : null;
};
const fireInline = (expr) => new Function(expr)();

const ov = byId("scopeEditorOv");
const view = (v) => byId("scopeEditorView" + v);
const isOpen = () => ov.classList.contains("show");
const botValues = () => byId("scopeModuleBot")._options.map((o) => o.value).join("|");

// ── 1. 模块绑定：选 Bot 后选中值保持（回归点） ──
await mod._loadScopeContexts();
mod.openScopeModuleEditor(null);
check("新建绑定：模态打开", isOpen());
check("打开时锁定背景滚动", bodyClassList.contains("modal-open"));
check("只显示模块视图", view("Mod").style.display === "" && view("Idn").style.display === "none" && view("Act").style.display === "none");
check("新建标题", byId("scopeEditorTitle").textContent === "scope_editor_new");
check("打开时 Esc 监听已挂上", docListeners.some((l) => l.type === "keydown" && l.capture === true));
check("焦点移入首个控件", focused > 0, String(focused));

const platSel = byId("scopeModulePlatform");
check("平台候选来自适配器列表", platSel._options.some((o) => o.value === "matrix") && platSel._options.some((o) => o.value === "yunhu"), botValues());
platSel.value = "matrix";
fireInline(inlineAttr("scopeModulePlatform", "onchange"));
check("平台切换后重建 Bot 候选", botValues() === "|@meta_bot:x.io|@united_bot:x.io", botValues());

const botSel = byId("scopeModuleBot");
botSel.value = "@meta_bot:x.io";
fireInline(inlineAttr("scopeModuleBot", "onchange"));
check("选中 Bot 后值保持", botSel.value === "@meta_bot:x.io", botSel.value);
check("选中 Bot 后选项未被重建", botValues() === "|@meta_bot:x.io|@united_bot:x.io", botValues());
check("面包屑带出所选 Bot", byId("scopeModuleCrumbs").innerHTML.includes("@meta_bot:x.io"), byId("scopeModuleCrumbs").innerHTML);

platSel.value = "yunhu";
fireInline(inlineAttr("scopeModulePlatform", "onchange"));
check("再切平台：Bot 候选与选中值一并重置", botValues() === "|bot_y" && botSel.value === "", botValues());

// ── 2. 保存模块绑定：提交所选 Bot，成功后关闭 ──
platSel.value = "matrix";
fireInline(inlineAttr("scopeModulePlatform", "onchange"));
botSel.value = "@united_bot:x.io";
fireInline(inlineAttr("scopeModuleBot", "onchange"));
byId("scopeModuleSession").value = "";
await mod.saveScopeEditor();
const modCall = lastCallTo("/api/scope/module");
check("保存模块绑定", !!modCall && modCall.opts.method === "POST");
check("提交的 bot_id 是所选 Bot", bodyOf(modCall).bot_id === "@united_bot:x.io", modCall && modCall.opts.body);
check("提交的平台正确", bodyOf(modCall).platform === "matrix");
check("保存成功后模态关闭", !isOpen());
check("关闭后解除滚动锁", !bodyClassList.contains("modal-open"));
check("关闭后移除 Esc 监听", !docListeners.some((l) => l.type === "keydown" && l.capture === true));
mod.closeScopeEditor();
check("未打开时关闭是空操作", !isOpen());

// ── 3. 编辑现有绑定（列表按钮传 JSON 串） ──
mod.openScopeModuleEditor(JSON.stringify({ platform: "matrix", bot: "@meta_bot:x.io" }));
check("编辑标题", byId("scopeEditorTitle").textContent === "scope_editor_edit");
check("回填平台与 Bot", platSel.value === "matrix" && botSel.value === "@meta_bot:x.io", [platSel.value, botSel.value].join());
check("回填白名单（落到平台级配置）", msInstances[0].selected.has("Chat"));
check("merge 未勾选", byId("scopeModuleMerge").checked === false);

// Esc：有下拉 / 多选面板展开时只收面板，不关模态
openMenus = [{}];
fireKey("Escape");
check("面板展开时 Esc 不关模态", isOpen());
openMenus = [];
fireKey("Escape");
check("面板收起后 Esc 关闭模态", !isOpen());

// ── 4. 身份准入：每次打开重置 + 层级与目标校验 ──
byId("scopeIdnLevel").value = "user";
byId("scopeIdnPlatform").value = "matrix";
byId("scopeIdnTarget").value = "leftover";
mod.openScopeIdentityEditor();
check("身份准入：只显示身份视图", view("Idn").style.display === "" && view("Mod").style.display === "none");
check("身份准入：打开即重置表单", byId("scopeIdnLevel").value === "adapter" && byId("scopeIdnPlatform").value === "" && byId("scopeIdnTarget").value === "");

byId("scopeIdnPlatform").value = "matrix";
byId("scopeIdnLevel").value = "bot";
byId("scopeIdnBot").value = "";
await mod.saveScopeEditor();
check("Bot 级未选 Bot 不提交", !calls.some((c) => c.url === "/api/scope/identity"));
check("Bot 级未选 Bot 有提示", toasts.some(([m, k]) => m === "scope_err_bot_required" && k === "er"));
check("校验未过时模态保持打开", isOpen());

byId("scopeIdnLevel").value = "user";
byId("scopeIdnTarget").value = "  ";
await mod.saveScopeEditor();
check("用户级未填目标不提交", !calls.some((c) => c.url === "/api/scope/identity"));
check("用户级未填目标有提示", toasts.some(([m]) => m === "scope_err_target_required"));

byId("scopeIdnTarget").value = "u_1";
mod.setScopeIdnPolicy("deny");
await mod.saveScopeEditor();
const idnCall = lastCallTo("/api/scope/identity");
check("身份准入提交", !!idnCall);
const idnBody = bodyOf(idnCall);
check(
  "提交体：用户级拒绝",
  idnBody.platform === "matrix" && idnBody.user_id === "u_1" && idnBody.allow === false && idnBody.deny === true,
  JSON.stringify(idnBody),
);
check("身份准入保存后关闭", !isOpen());

// ── 5. 出站限制：每次打开重置 ──
byId("scopeActionModule").value = "Chat";
byId("scopeActionType").value = "call";
byId("scopeActionAllow").value = "stale";
byId("scopeActionDeny").value = "re:^x";
byId("scopeActionDenyAll").checked = true;
mod.openScopeActionEditor();
check("出站限制：只显示出站视图", view("Act").style.display === "" && view("Idn").style.display === "none");
check(
  "出站限制：打开即重置表单",
  byId("scopeActionModule").value === "" &&
    byId("scopeActionType").value === "send" &&
    byId("scopeActionAllow").value === "" &&
    byId("scopeActionDeny").value === "" &&
    byId("scopeActionDenyAll").checked === false,
);
byId("scopeActionModule").value = "Chat";
byId("scopeActionAllow").value = "get_*, send_*";
await mod.saveScopeEditor();
const actBody = bodyOf(lastCallTo("/api/scope/action"));
check(
  "出站限制提交体",
  actBody.module === "Chat" && actBody.action === "send" && actBody.allow.join(",") === "get_*,send_*" && actBody.deny === null,
  JSON.stringify(actBody),
);
check("出站限制保存后关闭", !isOpen());

// ── 6. 主人分组卡 ──
const groupOrder = () =>
  [...byId("masterListBody").innerHTML.matchAll(/data-platform="([^"]*)"/g)].map((m) => m[1]);
_masterEntries = [
  { platform: "", userId: "root" },
  { platform: "Telegram", userId: "u2" },
  { platform: "Yunhu", userId: "u1" },
];
_masterProviders = [
  { name: "vip_provider", owner: "DemoVIP" },
  { name: "builtin_admins", owner: "" },
];
_masterFilter = "";
mod.renderMasterConfig();
let masterHtml = byId("masterListBody").innerHTML;
check("分组卡网格容器", masterHtml.includes('class="master-groups"'));
check("全局在前、平台按名排序", groupOrder().join(",") === ",Telegram,Yunhu", groupOrder().join());
check("全局卡带 is-global", masterHtml.includes('master-group is-global" data-platform=""'));
check("成员落在各自的分组卡内", masterHtml.includes("root") && masterHtml.includes("u1") && masterHtml.includes("u2"));
check("数量徽标为主人总数", byId("masterCount").textContent === 3);
check("有 logo 的平台带图片", masterHtml.includes("/res/adapter_logo/yunhu.png"));
check("Provider 收成标签：名称与归属", masterHtml.includes("master-providers") && masterHtml.includes("vip_provider") && masterHtml.includes("DemoVIP"));

_masterFilter = "u2";
mod.renderMasterConfig();
check("筛选时只留命中的分组", groupOrder().join(",") === "Telegram", groupOrder().join());
check("筛选时数量为 命中/总数", byId("masterCount").textContent === "1/3");

_masterEntries = _masterEntries.filter((e) => e.platform);
_masterFilter = "";
mod.renderMasterConfig();
check("无全局主人且未筛选：全局卡常驻", groupOrder().join(",") === ",Telegram,Yunhu", groupOrder().join());
check("空的全局卡给出提示", byId("masterListBody").innerHTML.includes("master_group_empty"));

_masterEntries = [];
mod.renderMasterConfig();
check("无主人时显示空状态", byId("masterListBody").innerHTML.includes("empty-state") && byId("masterListBody").innerHTML.includes("master_empty"));

// ── 7. 图标：emoji 位置换成线性 SVG ──
mod.renderScopeRuntimeList();
const rtHtml = byId("scopeRuntimeListBody").innerHTML;
check("归属模块用线性图标", rtHtml.includes("<svg") && rtHtml.includes("DemoScheduler") && !/\p{Extended_Pictographic}/u.test(rtHtml));

await mod.onScopeImportFilePicked({
  files: [{ name: "<b>x</b>.json", text: async () => JSON.stringify({ config: { platforms: { a: {} } } }) }],
});
const fileHtml = byId("scopeFileSummary").innerHTML;
check("导入文件名经过转义", !fileHtml.includes("<b>x</b>") && fileHtml.includes("&lt;b&gt;x&lt;/b&gt;.json"), fileHtml);
check("导入文件用线性图标", fileHtml.includes("<svg") && !/\p{Extended_Pictographic}/u.test(fileHtml));

const allRendered = [masterHtml, rtHtml, fileHtml].join("");
check("渲染结果不含 emoji", !/\p{Extended_Pictographic}/u.test(allRendered));

// ── 8. 候选选择：系统已知清单替代手记调用名 ──
["openCandidatePicker", "sessionCandidates", "userCandidates", "pickerFilter", "pickerGroups", "mergePickEntries", "splitPickEntries"].forEach((name) => {
  check("候选组件导出 " + name, typeof pickerMod[name] === "function");
});

const capFixture = {
  send_methods: [
    { name: "Text", standard: true, args: [] },
    { name: "Sticker", standard: false, args: [] },
  ],
  api_actions: [
    { name: "get_group_info", group: "group", danger: false },
    { name: "set_group_name", group: "group", danger: true },
    { name: "get_user_info", group: "user", danger: false },
    { name: "custom_act", group: "ext", danger: false },
  ],
};
const sendCands = mod._scopeActionCandidates(capFixture, "send");
check("send 候选：标准与扩展分组", sendCands.map((c) => c.value).join(",") === "Text,Sticker", sendCands.map((c) => c.value).join());
check(
  "send 候选：分组标签",
  sendCands[0].group === "pick_group_std" && sendCands[1].group === "pick_group_ext",
  sendCands.map((c) => c.group).join(),
);
check("request 无候选清单", mod._scopeActionCandidates(capFixture, "request").length === 0);

const apiCands = mod._scopeActionCandidates(capFixture, "api");
check(
  "api 候选：按动作分组排序",
  apiCands.map((c) => c.value).join(",") === "get_user_info,get_group_info,set_group_name,custom_act",
  apiCands.map((c) => c.value).join(),
);
check("api 候选：破坏性标记", apiCands.some((c) => c.value === "set_group_name" && c.danger));

const sessRows = [
  { session_key: "matrix:group:!room1", count: 5, last_ts: 100, summary: "hi" },
  { platform: "matrix", detail_type: "private", target_id: "@u1", count: 2, last_ts: 200 },
  { platform: "yunhu", detail_type: "group", target_id: "g1", count: 9, last_ts: 300 },
  { session_key: "matrix:group:!room1", count: 6, last_ts: 150 },
];
const sCands = pickerMod.sessionCandidates(sessRows, { platform: "matrix" });
check("会话候选：平台过滤 + 去重 + 最近优先", sCands.map((c) => c.value).join(",") === "@u1,!room1", sCands.map((c) => c.value).join());
const sFull = pickerMod.sessionCandidates(sessRows, { fullKey: true });
check(
  "会话候选：全键保留平台与类型",
  sFull.some((c) => c.value === "matrix:group:!room1") && sFull.some((c) => c.value === "yunhu:group:g1"),
  sFull.map((c) => c.value).join(),
);

const uCands = pickerMod.userCandidates(
  [
    { platform: "matrix", user_id: "@u1", nickname: "N1" },
    { platform: "yunhu", user_id: "u2" },
    { platform: "matrix", user_id: "@u1", nickname: "dup" },
  ],
  "matrix",
);
check("用户候选：平台过滤 + 去重 + 昵称优先", uCands.length === 1 && uCands[0].label === "N1", JSON.stringify(uCands));

check("候选搜索过滤", pickerMod.pickerFilter([{ value: "a", label: "Alpha" }, { value: "b", label: "Beta" }], "al").length === 1);
check(
  "候选分组保持出现顺序",
  pickerMod.pickerGroups([{ value: "a", group: "G1" }, { value: "b", group: "G2" }, { value: "c", group: "G1" }]).map((g) => g.group + ":" + g.items.length).join(",") === "G1:2,G2:1",
);
check("条目合并去重", pickerMod.mergePickEntries(["a", "b"], ["b", "c"]).join(",") === "a,b,c");
check("条目拆分", pickerMod.splitPickEntries(" a, b ,, ").join("|") === "a|b");

const dashSrc = fs.readFileSync(dashHtml, "utf8");
check("出站 allow 选择入口", dashSrc.includes('onclick="pickScopeActionEntries(\'allow\')"'));
check("出站 deny 选择入口", dashSrc.includes('onclick="pickScopeActionEntries(\'deny\')"'));
check("模块会话选择入口", dashSrc.includes('onclick="pickScopeSession(\'scopeModuleSession\')"'));
check("身份目标选择入口", dashSrc.includes('onclick="pickScopeIdentityTarget()"'));
check("测试器会话/用户/调用名入口", dashSrc.includes('pickScopeSession(\'scopeTestSession\')') && dashSrc.includes('pickScopeUser(\'scopeTestUser\')') && dashSrc.includes('onclick="pickScopeTestName()"'));
check("事件构建器会话入口", dashSrc.includes('onclick="pickBuilderSession()"'));
check("收件箱 @/回复入口", dashSrc.includes('onclick="pickTranscriptAt()"') && dashSrc.includes('onclick="pickTranscriptReply()"'));
check("活跃统计文案收口", dashSrc.includes('data-i18n="active"') && !dashSrc.includes("active_combined"));

const eventsSrc = fs.readFileSync(path.join(staticJs, "pages", "events.js"), "utf8");
check("事件构建器导出会话选择", /export function pickBuilderSession\b/.test(eventsSrc));
const trSrc = fs.readFileSync(path.join(staticJs, "pages", "transcript.js"), "utf8");
check("收件箱导出 @/回复选择", /export async function pickTranscriptAt\b/.test(trSrc) && /export function pickTranscriptReply\b/.test(trSrc));
check("消息行携带平台消息 ID", trSrc.includes('" data-mid="'));
check("链路查看接消息候选", trSrc.includes("pick_hint_trace") && trSrc.includes("openCandidatePicker(") && !trSrc.includes("prompt2("));

const permSrc = fs.readFileSync(path.join(staticJs, "pages", "permissions.js"), "utf8");
check(
  "主人/ACL 统一候选弹窗",
  permSrc.includes('title: t("master_pick_recent")') && permSrc.includes('title: t("cmd_acl_pick_title")') && !permSrc.includes("_userCandOv"),
);

byId("scopeActionType").value = "send";
mod.onScopeActionTypeChange();
check("send/api 显示出站候选按钮", byId("scopeActionAllowPick").style.display === "" && byId("scopeActionDenyPick").style.display === "");
byId("scopeActionType").value = "request";
mod.onScopeActionTypeChange();
check("request/call 隐藏出站候选按钮", byId("scopeActionAllowPick").style.display === "none" && byId("scopeActionDenyPick").style.display === "none");
byId("scopeTestAction").value = "api";
mod.onScopeTestActionChange();
check("测试器 api 显示调用名选择", byId("scopeTestNamePick").style.display === "");
byId("scopeTestAction").value = "call";
mod.onScopeTestActionChange();
check("测试器 call 隐藏调用名选择", byId("scopeTestNamePick").style.display === "none");

// ── 9. 全禁联动 / 模块搜索防抖 / 路由路径参数 ──
byId("scopeActionType").value = "send";
byId("scopeActionDenyAll").checked = true;
mod.onScopeDenyAllChange();
check("全禁时禁用条目输入", byId("scopeActionAllow").disabled === true && byId("scopeActionDeny").disabled === true);
check("全禁时收起候选入口", byId("scopeActionAllowPick").style.display === "none" && byId("scopeActionDenyPick").style.display === "none");
byId("scopeActionDenyAll").checked = false;
mod.onScopeDenyAllChange();
check(
  "取消全禁后恢复编辑",
  byId("scopeActionAllow").disabled === false && byId("scopeActionDeny").disabled === false && byId("scopeActionAllowPick").style.display === "",
);

const modulesSrc = fs.readFileSync(path.join(staticJs, "pages", "modules.js"), "utf8");
check("模块搜索导出防抖入口", /export function onModuleSearchInput\b/.test(modulesSrc));
check("模块搜索接线防抖入口", dashSrc.includes('oninput="onModuleSearchInput()"') && !dashSrc.includes('<input type="text" id="moduleSearch" class="ep-search module-search" data-i18n-placeholder="search_modules" oninput="loadModules()"'));
check("筛选无结果用专属文案", modulesSrc.includes('t("no_matches")') && modulesSrc.includes("filtering"));

const routesSrc = fs.readFileSync(path.join(staticJs, "pages", "api-routes.js"), "utf8");
check("路由测试替换路径占位符", routesSrc.includes("route_param_required") && routesSrc.includes("路径占位符"));
check("路由测试预置路径参数行", routesSrc.includes("fullPath.match(/\\{[^}/]+\\}/g)"));

const dashPageSrc = fs.readFileSync(path.join(staticJs, "pages", "dashboard.js"), "utf8");
check("仪表盘状态改点+文案", dashPageSrc.includes("st-ind") && !dashPageSrc.includes("dash-list-chip") && !dashPageSrc.includes("dash-status"));
const dashCssSrc = fs.readFileSync(path.join(staticJs, "..", "css", "dashboard.css"), "utf8");
const compCssSrc = fs.readFileSync(path.join(staticJs, "..", "css", "components.css"), "utf8");
check("全局状态点样式落位", compCssSrc.includes(".st-ind::before") && dashCssSrc.includes(".list-row .st-ind"));
const evSrc = fs.readFileSync(path.join(staticJs, "pages", "events.js"), "utf8");
check("事件构建器 Bot 显示真实状态", evSrc.includes('b.status === "online" ? t("online") : t("offline")'));

// ── 10. 全局状态点 / 设置分组 / 路由计数 / 命令转换 / 编辑器主题 ──
const botsSrc = fs.readFileSync(path.join(staticJs, "pages", "bots.js"), "utf8");
check("机器人状态改用状态点", botsSrc.includes('class="st-ind ') && !botsSrc.includes("chip chip-ok"));
check("模块卡信息拆行", modulesSrc.includes("module-author") && modulesSrc.includes("module-desc") && modulesSrc.includes('class="st-ind '));
check("状态胶囊样式已替换", !modulesSrc.includes('"chip "') && !modulesSrc.includes("chip-ok\" shadow-state-chip"));
check("设置导航分组", (dashSrc.match(/settings-nav-group/g) || []).length === 4 && !dashSrc.includes("settings-nav-sep"));
check("路由分组计数改文字", routesSrc.includes("route-stat") && !routesSrc.includes("exportRouteGroupMd"));
check("命令转换接入候选弹窗", /export function pickCmdTransform\b/.test(permSrc) && dashSrc.includes('onclick="pickCmdTransform()"'));
check("模块页扁平面板列表", fs.readFileSync(path.join(staticJs, "..", "css", "modules.css"), "utf8").includes("扁平面板：整块一个圆角容器"));
check("页面骨架覆盖不占布局", /\.page-skeleton\s*\{[^}]*position:\s*absolute/.test(fs.readFileSync(path.join(staticJs, "..", "css", "layout.css"), "utf8")));
check("触屏拖拽滚动按最近滚动容器解析", fs.readFileSync(path.join(staticJs, "core", "drag-scroll.js"), "utf8").includes("_nearestScroller"));

// 设置页归类：条目回到真实分类
const secPane = (id) => {
  const i = dashSrc.indexOf('data-pane="' + id + '"');
  const j = dashSrc.indexOf("</section>", i);
  return i >= 0 ? dashSrc.slice(i, j) : "";
};
check("设置：时间格式归语言", secPane("sec-language").includes("settings_time_format"));
check("设置：自动更新归更新", secPane("sec-update").includes("settings_auto_check_updates"));
check("设置：重置全部归数据", secPane("sec-sync").includes("settings_reset_all"));
check("设置：登出归安全", secPane("sec-security").includes("settings_logout"));
check("设置：界面与编辑器拆分", secPane("sec-interface").includes("settings_default_page") && secPane("sec-editor").includes("settings_editor_tab"));
check("设置：编辑器偏好不留在界面", !secPane("sec-interface").includes("settings_editor_tab"));
check("设置：导航含界面与编辑器", dashSrc.includes('data-sec="sec-interface"') && dashSrc.includes('data-sec="sec-editor"') && dashSrc.includes('data-i18n="settings_maintenance"'));
check("设置：搜索入口", dashSrc.includes('id="settingsSearch"') && fs.readFileSync(path.join(staticJs, "pages", "settings.js"), "utf8").includes("export function filterSettingsNav"));
check("消息统计空态与相对刻度", dashSrc.includes("msgStatsEmpty") && routesSrc.includes("msg_trend_now"));
check("实时事件卡收口", dashSrc.includes('data-i18n="live_events"') && !dashSrc.includes("dash-events-foot") && !dashSrc.includes("dash-live-chip"));
const filesSrc = fs.readFileSync(path.join(staticJs, "pages", "files.js"), "utf8");
const filesCssSrc = fs.readFileSync(path.join(staticJs, "..", "css", "files.css"), "utf8");
check("编辑器跟随全局主题", filesSrc.includes('theme: "default"') && filesCssSrc.includes(".fm-editor-container .CodeMirror") && !dashSrc.includes("theme/dracula.min.css"));
check("无脉冲通知点", !fs.readFileSync(path.join(staticJs, "..", "css", "store.css"), "utf8").includes("animation: pulse"));

console.log(JSON.stringify({ ok: failures.length === 0, checks, failures: failures.slice(0, 30) }));
process.exit(failures.length ? 1 : 0);
