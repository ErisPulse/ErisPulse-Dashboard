// 看板娘表情与连接状态图——node 侧冒烟。
//
// 用法: node emote_status_icon.mjs <static/js 目录>
//
// emote.js 是动图表情的统一入口：按「减少动态效果」偏好切换动图 / 静态首帧，
// 给空状态补图。status-icon.js 的三态图改为按状态懒加载。这里锁死：
// - 路径拼接（曾把 .webp 拼成 .webp.webp，状态图整张裂开）
// - 减少动态效果时整体切到 -static
// - 空状态补图规则：默认呆、none 关闭、首页紧凑空态不补、不重复补
// - 状态图只有初始态立即取图，其余状态切换到时才取

import path from "node:path";
import { pathToFileURL } from "node:url";

const staticJs = process.argv[2];
const failures = [];
let checks = 0;
const check = (name, cond, detail) => {
  checks += 1;
  if (!cond) failures.push(name + (detail ? "：" + detail : ""));
};

// ── 最小元素桩：属性 / dataset / class / 子节点 ──
const dataKey = (k) =>
  k.startsWith("data-") ? k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase()) : "";

const makeEl = (tag) => {
  const el = {
    tagName: tag,
    nodeType: 1,
    className: "",
    dataset: {},
    style: {},
    children: [],
    _cls: new Set(),
    _attrs: {},
    _props: {},
    inserted: [],
    classList: {
      add: (...c) => c.forEach((x) => el._cls.add(x)),
      remove: (...c) => c.forEach((x) => el._cls.delete(x)),
      contains: (c) => el._cls.has(c),
    },
    appendChild(child) {
      el.children.push(child);
      return child;
    },
    setAttribute(k, v) {
      el._attrs[k] = String(v);
      const key = dataKey(k);
      if (key) el.dataset[key] = String(v);
    },
    getAttribute(k) {
      // 真实 DOM 里 img.src = v 会同步到 src 特性；data-* 特性与 dataset 同源
      if (k in el._attrs) return el._attrs[k];
      if (k === "src") return el._props.src ?? null;
      const key = dataKey(k);
      return key ? (el.dataset[key] ?? null) : null;
    },
    insertAdjacentHTML(pos, html) {
      el.inserted.push([pos, html]);
    },
    querySelector(sel) {
      // 补图后空状态里能查到看板娘（组件据此避免重复补）
      return sel === ".empty-mascot" && el.inserted.length ? makeEl("img") : null;
    },
    querySelectorAll(sel) {
      if (sel === "img") return el.children.filter((c) => c.tagName === "img");
      if (sel === "img, .status-icon-glyph")
        return el.children.filter(
          (c) => c.tagName === "img" || String(c.className).split(/\s+/).includes("status-icon-glyph"),
        );
      return [];
    },
    matches(sel) {
      return sel === "img[data-emote]" && el.tagName === "img";
    },
  };
  Object.defineProperty(el, "src", {
    configurable: true,
    // 与真实 DOM 一致：setAttribute("src") 与 src 属性同步
    get: () => el._props.src ?? el._attrs.src ?? null,
    set: (v) => {
      el._props.src = v;
    },
  });
  return el;
};

const mq = { matches: false };
const store = {};
globalThis.localStorage = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => {
    store[k] = String(v);
  },
};
globalThis.window = { matchMedia: () => mq };
globalThis.document = {
  createElement: makeEl,
  documentElement: { dataset: {} },
  querySelectorAll: (sel) => (sel === ".empty-state" ? empties : []),
};

// 已在页面上的空状态（applyMascot 重新开启时要给它们补图）
const empties = [];

const mod = await import(pathToFileURL(path.join(staticJs, "components", "emote.js")).href);
const si = await import(pathToFileURL(path.join(staticJs, "components", "status-icon.js")).href);

// ── 路径与「减少动态效果」 ──
check("动图路径", mod.resMotionSrc("conn/connected") === "/Dashboard/static/res/conn/connected.webp", mod.resMotionSrc("conn/connected"));
check("表情路径", mod.emoteSrc("wave") === "/Dashboard/static/res/emote/wave.webp", mod.emoteSrc("wave"));
mq.matches = true;
check("减少动态效果→静态首帧", mod.emoteSrc("wave") === "/Dashboard/static/res/emote/wave-static.webp", mod.emoteSrc("wave"));
mq.matches = false;
check("恢复动图", mod.emoteSrc("wave") === "/Dashboard/static/res/emote/wave.webp", mod.emoteSrc("wave"));

// ── 表情 img 片段 ──
const html = mod.emoteImgHtml("question", 56, "palette-empty-mascot");
check("img 片段带 data-emote", html.includes('data-emote="question"'), html);
check("img 片段带 src", html.includes('src="/Dashboard/static/res/emote/question.webp"'), html);
// 刻意不用 loading="lazy"：src 由脚本按需填，懒加载会被浏览器替换成占位符
check("img 片段不带 lazy（自行控制取图时机）", !html.includes('loading="lazy"'), html);
check("img 片段异步解码", html.includes('decoding="async"'), html);
check("img 片段装饰性（空 alt + aria-hidden）", html.includes('alt=""') && html.includes('aria-hidden="true"'), html);
check("img 片段尺寸", html.includes('width="56"') && html.includes('class="palette-empty-mascot"'), html);

// ── <img data-emote> 填源 ──
const imgs = [Object.assign(makeEl("img"), { dataset: { emote: "blank" } }), Object.assign(makeEl("img"), { dataset: { emote: "blank" } })];
const root = { nodeType: 1, matches: () => false, querySelectorAll: (sel) => (sel === "img[data-emote]" ? imgs : []) };
mod.applyEmoteImages(root);
check("填源：动图", imgs[0].src === "/Dashboard/static/res/emote/blank.webp" && imgs[1].src === imgs[0].src, imgs[0].src);
let sets = 0;
const src0 = imgs[0].src;
Object.defineProperty(imgs[0], "src", { get: () => src0, set: () => { sets += 1; } });
mod.applyEmoteImages(root);
check("已在位的源不重设（不重启动画）", sets === 0, String(sets));
mq.matches = true;
mod.applyEmoteImages(imgs[1]);
check("填源：偏好变化后换静态", imgs[1].src === "/Dashboard/static/res/emote/blank-static.webp", imgs[1].src);
mq.matches = false;

// ── 空状态补图 ──
const mkEmpty = (classes, emote) => {
  const el = makeEl("div");
  classes.forEach((c) => el._cls.add(c));
  if (emote) el.dataset.emote = emote;
  return el;
};
const e1 = mkEmpty(["empty-state"]);
mod.decorateEmptyState(e1);
check("默认补「呆」", e1.inserted.length === 1 && e1.inserted[0][0] === "afterbegin" && e1.inserted[0][1].includes('data-emote="blank"'), JSON.stringify(e1.inserted));
mod.decorateEmptyState(e1);
check("不重复补", e1.inserted.length === 1, String(e1.inserted.length));
const e2 = mkEmpty(["empty-state"], "question");
mod.decorateEmptyState(e2);
check("data-emote 指定表情", e2.inserted.length === 1 && e2.inserted[0][1].includes('data-emote="question"'), JSON.stringify(e2.inserted));
const e3 = mkEmpty(["empty-state"], "none");
mod.decorateEmptyState(e3);
check("none 关闭", e3.inserted.length === 0, JSON.stringify(e3.inserted));
const e4 = mkEmpty(["empty-state", "ev-empty-mini"]);
mod.decorateEmptyState(e4);
check("首页紧凑空态不补", e4.inserted.length === 0, JSON.stringify(e4.inserted));

// ── 连接状态图：懒加载 ──
const container = makeEl("div");
const inst = si.createStatusIcon(container, { group: "conn", size: "custom", showLabel: false });
const framesDiv = inst.framesDiv;
const get = () => framesDiv.querySelectorAll("img");
check("三态图各一张", get().length === 3, String(get().length));
check("初始态立即取图", get()[0].src === "/Dashboard/static/res/conn/disconnected.webp" && get()[0].classList.contains("active"), get()[0].src);
check("其余状态先不取图", !get()[1].src && !get()[2].src, [get()[1].src, get()[2].src]);
si._setFrameDirect(inst, 1);
check("切到已连接才取图", get()[1].src === "/Dashboard/static/res/conn/connected.webp", get()[1].src);
check("已连接激活、未连接熄灭", get()[1].classList.contains("active") && !get()[0].classList.contains("active"));
check("连接错误仍未取图", !get()[2].src, get()[2].src);
si._setFrameDirect(inst, 2);
check("切到错误才取图", get()[2].src === "/Dashboard/static/res/conn/error.webp" && get()[2].classList.contains("active"), get()[2].src);
mq.matches = true;
const inst2 = si.createStatusIcon(container, { group: "conn", size: "custom", showLabel: false });
check("减少动态效果下状态图用静态首帧", inst2.framesDiv.querySelectorAll("img")[0].src === "/Dashboard/static/res/conn/disconnected-static.webp", inst2.framesDiv.querySelectorAll("img")[0].src);
mq.matches = false;

// ── 看板娘总开关：默认开启；关闭后不出图、状态位换成正式图标 ──
check("缺省开启", mod.mascotEnabled() === true);
// 设置页的 applySettingMascot = 写存储 + applyMascot；这里分两步模拟
localStorage.setItem("ep_setting_mascot", "off");
mod.applyMascot(false);
check("关闭：根节点标记", document.documentElement.dataset.mascot === "off");
check("关闭：img 片段为空", mod.emoteImgHtml("blank", 76) === "", mod.emoteImgHtml("blank", 76));
const e5 = mkEmpty(["empty-state"]);
mod.decorateEmptyState(e5);
check("关闭：空状态不补图", e5.inserted.length === 0, JSON.stringify(e5.inserted));
const offImg = Object.assign(makeEl("img"), { dataset: { emote: "wave" } });
mod.applyEmoteImages(offImg);
check("关闭：不取图", !offImg.src, String(offImg.src));
const instOff = si.createStatusIcon(container, { group: "conn", size: "custom", showLabel: false });
const glyphs = instOff.framesDiv.querySelectorAll("img, .status-icon-glyph");
check("关闭：三态各一枚正式图标", glyphs.length === 3 && glyphs.every((g) => g.tagName === "span" && g.className === "status-icon-glyph"), String(glyphs.length));
check("关闭：图标是内联 SVG", glyphs.every((g) => g.innerHTML.includes("<svg")), glyphs.map((g) => g.innerHTML.slice(0, 12)).join("|"));
check("关闭：初始态激活", glyphs[0].classList.contains("active") && !glyphs[1].classList.contains("active"));
si._setFrameDirect(instOff, 1);
check("关闭：切到已连接", glyphs[1].classList.contains("active") && !glyphs[0].classList.contains("active"));
check("关闭：状态位不取图", glyphs.every((g) => !g.dataset.src), JSON.stringify(glyphs.map((g) => g.dataset)));

// 关闭期间出现的空状态没有表情；重新开启后补齐
empties.push(e5);
localStorage.setItem("ep_setting_mascot", "on");
mod.applyMascot(true);
check("重新开启：根节点标记清除", !("mascot" in document.documentElement.dataset));
check("重新开启：补上空状态表情", e5.inserted.length === 1 && e5.inserted[0][1].includes('data-emote="blank"'), JSON.stringify(e5.inserted));
check("重新开启：恢复出图", mod.emoteImgHtml("blank", 76).includes('src="/Dashboard/static/res/emote/blank.webp"'));
const instOn = si.createStatusIcon(container, { group: "conn", size: "custom", showLabel: false });
const onImgs = instOn.framesDiv.querySelectorAll("img");
check("重新开启：状态位回到看板娘动图", onImgs.length === 3 && onImgs[0].src === "/Dashboard/static/res/conn/disconnected.webp", String(onImgs.length) + " " + onImgs[0].src);

// 存储值优先：显式关闭后新建的状态位也是正式图标
localStorage.setItem("ep_setting_mascot", "off");
check("存储为 off → 关闭", mod.mascotEnabled() === false);
const instOff2 = si.createStatusIcon(container, { group: "conn", size: "custom", showLabel: false });
check("存储为 off → 新建状态位用正式图标", instOff2.framesDiv.querySelectorAll("img, .status-icon-glyph").every((g) => g.tagName === "span"));
localStorage.setItem("ep_setting_mascot", "on");
check("存储为 on → 开启", mod.mascotEnabled() === true);

console.log(JSON.stringify({ ok: failures.length === 0, checks, failures }));
process.exit(failures.length ? 1 : 0);
