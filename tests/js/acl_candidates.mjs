// 主人 / 命令 ACL 的用户候选——node 侧冒烟。
//
// 用法: node acl_candidates.mjs <static/js 目录>
//
// openMasterCandidates / addCmdAclFromRecent 已统一到 candidate-picker：
// 这里用桩替换 openCandidatePicker，锁死候选构造（platform / user_id /
// nickname）、主人回填、ACL platform:uid 写入与去重、再点关闭。

import path from "node:path";
import { pathToFileURL } from "node:url";

const staticJs = process.argv[2];
const failures = [];
let checks = 0;
const check = (name, cond, detail) => {
  checks += 1;
  if (!cond) failures.push(name + (detail ? "：" + detail : ""));
};

const CANDS = [
  { platform: "OneBot11", user_id: "10001", nickname: "Airi", ts: 5000 },
  { platform: "OneBot11", user_id: "23333", nickname: "雪风", ts: 4000 },
  { platform: "Telegram", user_id: "u_spam", nickname: "", ts: 3000 },
  { platform: "Yunhu", user_id: "user_001", nickname: "管理员", ts: 2000 },
  { platform: "Kook", user_id: "kx_8899", nickname: "KxTalker", ts: 1000 },
];

const toasts = [];
const elementsById = {};

const makeElement = (tag) => ({
  tagName: tag,
  className: "",
  innerHTML: "",
  textContent: "",
  value: "",
  style: {},
  dataset: {},
  options: [],
  disabled: false,
  focus() {},
  appendChild() {},
  remove() {},
  querySelector() {
    return null;
  },
  querySelectorAll() {
    return [];
  },
});

globalThis.window = globalThis;
globalThis.lang = "zh";
globalThis.t = (key) => key; // 回键名便于断言
globalThis.esc = (s) => String(s);
globalThis.applyI18n = () => {};
globalThis.toast = (msg, type) => toasts.push([msg, type]);
globalThis.onMasterAddPlatformChange = () => {};
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.document = {
  createElement: makeElement,
  getElementById(id) {
    if (!elementsById[id]) elementsById[id] = makeElement("div");
    return elementsById[id];
  },
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener() {},
  removeEventListener() {},
};

globalThis._editAclAllow = [];
globalThis._editAclDeny = [];

// candidate-picker 桩：捕获入参；candidatePickerOpen/close 由测试控制
let pkOpts = null;
let pkOpen = false;
globalThis.openCandidatePicker = (opts) => {
  pkOpts = opts;
  pkOpen = true;
  return {
    close() {
      pkOpen = false;
    },
  };
};
globalThis.candidatePickerOpen = () => pkOpen;
globalThis.closeCandidatePicker = () => {
  pkOpen = false;
};

const pickerMod = await import(
  pathToFileURL(path.join(staticJs, "components", "candidate-picker.js")).href
);
Object.assign(globalThis, { userCandidates: pickerMod.userCandidates });

let candResponse = { candidates: CANDS };
globalThis.api = async () => candResponse;

const mod = await import(pathToFileURL(path.join(staticJs, "pages", "permissions.js")).href);
globalThis.openMasterCandidates = mod.openMasterCandidates;

// ── ACL allow：候选构造与写入 ──
await mod.addCmdAclFromRecent("allow");
check("打开候选弹窗", !!pkOpts && pkOpen);
check("标题用 ACL 专属键", pkOpts.title === "cmd_acl_pick_title", pkOpts && pkOpts.title);
check("单选模式", pkOpts.multi === false);
check("搜索占位复用用户搜索", pkOpts.searchPlaceholder === "user_pick_search");
check("渲染全部候选（5 行）", pkOpts.candidates.length === 5, String(pkOpts.candidates.length));
check(
  "昵称优先，无昵称回退 user_id",
  pkOpts.candidates[0].label === "Airi" && pkOpts.candidates[2].label === "u_spam",
  JSON.stringify(pkOpts.candidates.map((c) => c.label)),
);
check(
  "描述含平台与用户 ID",
  pkOpts.candidates[0].desc.includes("OneBot11") && pkOpts.candidates[0].desc.includes("10001"),
  pkOpts.candidates[0].desc,
);
check("按平台分组", pkOpts.candidates[0].group === "OneBot11" && pkOpts.candidates[2].group === "Telegram");

pkOpts.onPick(pkOpts.candidates[0]);
check("写入 allow（platform:uid）", globalThis._editAclAllow.join(",") === "OneBot11:10001", globalThis._editAclAllow.join(","));
check("写入后渲染 chips", (elementsById["cmdAclAllowTags"] || {}).innerHTML?.includes("OneBot11:10001") === true);
check("提示已添加", toasts.some(([msg]) => String(msg).indexOf("cmd_acl_pick_added") !== -1));

// ── 去重 ──
toasts.length = 0;
pkOpts.onPick(pkOpts.candidates[0]);
check("重复追加不写入", globalThis._editAclAllow.filter((t) => t === "OneBot11:10001").length === 1);
check("重复追加有提示", toasts.some(([msg]) => String(msg).indexOf("cmd_acl_pick_dup") !== -1));

// ── deny 路径 ──
toasts.length = 0;
await mod.addCmdAclFromRecent("deny");
pkOpts.onPick(pkOpts.candidates[2]); // Telegram u_spam（无昵称）
check("写入 deny", globalThis._editAclDeny.join(",") === "Telegram:u_spam", globalThis._editAclDeny.join(","));
check("deny chips 渲染", (elementsById["cmdAclDenyTags"] || {}).innerHTML?.includes("Telegram:u_spam") === true);

// ── 主人卡片入口：回填表单 ──
const platSel = makeElement("select");
platSel.options = [{ value: "OneBot11" }, { value: "Telegram" }, { value: "" }];
elementsById["masterAddPlatform"] = platSel;
const idInput = makeElement("input");
elementsById["masterAddId"] = idInput;
toasts.length = 0;
pkOpen = false;
await mod.openMasterCandidates();
check("主人入口：标题用主人键", pkOpts.title === "master_pick_recent");
const yunhu = pkOpts.candidates.find((c) => c.platform === "Yunhu");
pkOpts.onPick(yunhu);
check("回填平台下拉", platSel.value === "Yunhu", platSel.value);
check("回填用户 ID 输入框", idInput.value === "user_001", idInput.value);
check("提示已填入", toasts.some(([msg]) => String(msg).indexOf("master_pick_filled") !== -1));

// ── 再点一次 = 关闭 ──
pkOpen = true;
await mod.openMasterCandidates();
check("再次点击关闭弹窗", pkOpen === false);

console.log(JSON.stringify({ ok: failures.length === 0, checks, failures }));
process.exit(failures.length ? 1 : 0);
