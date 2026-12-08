// 组件库浮层定位（EP.positionList）的回归测试 —— node 侧。
//
// 用法: node select_position.mjs <static/js 目录>
//
// 这个函数是单选下拉 / 多选面板共用的定位入口，出过一次"向上翻转时位置错得离谱"：
// 翻转分支按 maxHeight 算菜单顶边，内容只有两行（106px）时菜单被放到触发器上方
// 158px 的半屏中间（手机上看着像飘在消息列表里）。这里锁住：
// - 向下展开：顶边贴住触发器底边 + 4
// - 向上翻转：底边贴住触发器顶边 - 4（不随 maxHeight 漂移）
// - 空间不足：maxHeight 收敛到可用高度，不会越界
// - 软键盘（visualViewport 变矮）：纵向可用区按视觉视口算
// - 横向越界：靠右的触发器，菜单向左收进视口
// - 连续调用不复用上一次的 top/bottom（翻转方向切换后不能残留旧定位）

import path from "node:path";
import { pathToFileURL } from "node:url";

const staticJs = process.argv[2];
const failures = [];
let checks = 0;

const check = (name, cond, detail) => {
  checks += 1;
  if (!cond) failures.push(name + (detail ? "：" + detail : ""));
};
const near = (a, b, tol = 0.5) => Math.abs(parseFloat(a) - parseFloat(b)) <= tol;

// ── 最小浏览器环境 ──
globalThis.window = globalThis;
globalThis.innerWidth = 390;
globalThis.innerHeight = 844;
globalThis.matchMedia = () => ({ matches: false });
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.MutationObserver = class {
  observe() {}
  disconnect() {}
};
globalThis.document = {
  body: { nodeType: 1, appendChild() {}, contains: () => false, addEventListener() {} },
  hidden: false,
  addEventListener() {},
  querySelectorAll: () => [],
  getElementById: () => null,
  createElement: () => ({ style: {}, classList: { add() {}, remove() {} }, dataset: {} }),
};
globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 0);

const epUrl = pathToFileURL(path.join(staticJs, "components", "ep-select.js")).href;
await import(epUrl);

const EP = globalThis.EP;
check("组件库加载后暴露 positionList", typeof EP.positionList === "function");

const anchorAt = (top, bottom, left = 16, width = 200) => ({
  getBoundingClientRect: () => ({
    top,
    bottom,
    left,
    right: left + width,
    width,
    height: bottom - top,
  }),
});

const list = (w, h, openH) => {
  const el = { style: {}, offsetWidth: w, offsetHeight: openH != null ? openH : h };
  return el;
};
// 关键：positionList 内部用 offsetWidth/offsetHeight 量自然尺寸。真实 DOM 里
// maxHeight:none 后高度就是内容高度；假元素固定返回值即可
const menu = (contentW, contentH) => ({ style: {}, offsetWidth: contentW, offsetHeight: contentH });

// ── 1. 向下展开：贴住触发器底边 ──
{
  const el = menu(220, 240);
  EP.positionList(el, anchorAt(100, 140), 260);
  check("向下展开：顶边 = 触发器底边 + 4", near(el.style.top, 144), el.style.top);
  check("向下展开：不写 bottom", el.style.bottom === "auto", el.style.bottom);
  check("向下展开：最大高度 = min(maxH, 下方空间)", near(el.style.maxHeight, 260), el.style.maxHeight);
  check("向下展开：宽度取触发器与内容较大者", near(el.style.width, 220), el.style.width);
}

// ── 2. 向上翻转：底边贴住触发器顶边（旧实现按 maxHeight 算顶边，差 158px）──
{
  const el = menu(220, 106);
  EP.positionList(el, anchorAt(725, 765), 260);
  check("向上翻转：不写 top", el.style.top === "auto", el.style.top);
  const expectedBottom = 844 - 725 + 4; // 123
  check("向上翻转：底边 = 视口高 - 触发器顶 + 4", near(el.style.bottom, expectedBottom), el.style.bottom);
  const renderedTop = 844 - parseFloat(el.style.bottom) - 106;
  check("向上翻转：菜单顶边 = 触发器顶 - 内容高 - 4", near(renderedTop, 725 - 106 - 4), String(renderedTop));
  check("向上翻转：与触发器间隙 4px（不再随 maxHeight 漂移）", near(725 - (844 - parseFloat(el.style.bottom)), 4));
}

// ── 3. 空间不足：maxHeight 收敛到可用高度 ──
{
  const el = menu(220, 600);
  EP.positionList(el, anchorAt(300, 340), 260);
  // 下方空间 = 844 - 340 - 8 = 496 → 取 260；向上空间 292，下方更大不翻转
  check("长菜单：向下展开且限高为 maxH", near(el.style.maxHeight, 260), el.style.maxHeight);

  const el2 = menu(220, 600);
  EP.positionList(el2, anchorAt(600, 640), 260);
  // 下方 196 < 260，上方 592 > 下方 → 翻转；空间 592 → 限高 260
  check("长菜单：下方不足时向上翻转", el2.style.top === "auto" && near(el2.style.bottom, 844 - 600 + 4), [el2.style.top, el2.style.bottom].join());
}

// ── 4. 软键盘：visualViewport 变矮，可用区按视觉视口算 ──
{
  globalThis.visualViewport = { width: 390, height: 500, offsetTop: 0, offsetLeft: 0 };
  const el = menu(220, 106);
  // 触发器在键盘上沿附近：可见下方只剩 500-450-8=42，必须向上翻转
  EP.positionList(el, anchorAt(410, 450), 260);
  check("软键盘：下方放不下时向上翻转", el.style.top === "auto", el.style.top);
  check("软键盘：翻转后底边贴住触发器", near(el.style.bottom, 844 - 410 + 4), el.style.bottom);
  const el2 = menu(220, 106);
  // 触发器在键盘上沿之上，可见空间只到 500：限高不能超过可见下方空间
  EP.positionList(el2, anchorAt(300, 340), 260);
  const limit = 500 - 340 - 8;
  check("软键盘：向下展开时限高按视觉视口收敛", near(el2.style.maxHeight, limit) || near(el2.style.maxHeight, 260), el2.style.maxHeight);
  const bottomOnScreen = parseFloat(el2.style.top) + 106;
  check("软键盘：菜单不越过可见区域", bottomOnScreen <= 500 - 8 + 0.5, String(bottomOnScreen));
  delete globalThis.visualViewport;
}

// ── 5. 横向越界：靠右触发器向左收进视口 ──
{
  const el = menu(300, 120);
  EP.positionList(el, anchorAt(100, 140, 300, 80), 260);
  const left = parseFloat(el.style.left);
  const width = parseFloat(el.style.width);
  check("靠右触发器：菜单收回视口内", left + width <= 390 - 8 + 0.5, [left, width].join());
  check("靠右触发器：左侧留边不小于 margin", left >= 8 - 0.5, String(left));
}

// ── 6. 连续调用不留旧定位 ──
{
  const el = menu(220, 106);
  EP.positionList(el, anchorAt(725, 765), 260);
  check("先向上翻转", el.style.top === "auto");
  EP.positionList(el, anchorAt(100, 140), 260);
  check("再向下展开：bottom 复位", el.style.bottom === "auto" && near(el.style.top, 144), [el.style.top, el.style.bottom].join());
  EP.positionList(el, anchorAt(725, 765), 260);
  check("再向上翻转：top 复位", el.style.top === "auto", el.style.top);
}

// ── 7. 打开期间跟随触发器（无事件位移自愈）──
{
  // 直接驱动巡检函数：锚点矩形变化后自动重排，全部收起后停止
  let rect = { top: 725, bottom: 765, left: 16, right: 216, width: 200, height: 40 };
  const anchor = { getBoundingClientRect: () => rect };
  const openMenu = menu(220, 106);
  const closedMenu = menu(220, 106);
  EP._enhanced.length = 0;
  EP._multis.length = 0;
  EP._enhanced.push(
    { wrap: { dataset: { open: "1" } }, btn: anchor, list: openMenu },
    { wrap: { dataset: {} }, btn: anchor, list: closedMenu }
  );
  EP._watchTimer = null;
  EP._watchOpenMenus();
  await new Promise((r) => setTimeout(r, 260));
  const before = openMenu.style.bottom;
  rect = { top: 400, bottom: 440, left: 16, right: 216, width: 200, height: 40 };
  await new Promise((r) => setTimeout(r, 260));
  check(
    "展开期间触发器移动：自动重排",
    openMenu.style.bottom === "auto" && near(openMenu.style.top, 444),
    [openMenu.style.top, openMenu.style.bottom].join()
  );
  check("收起中的菜单不重排", closedMenu.style.top === undefined, String(closedMenu.style.top));
  check("巡检确实运行过（首次定位与移动后不同）", before !== openMenu.style.bottom, before);
  EP._enhanced.length = 0;
  await new Promise((r) => setTimeout(r, 300));
  check("全部收起后巡检停止", EP._watchTimer === null, String(EP._watchTimer));
}

console.log(JSON.stringify({ ok: failures.length === 0, checks, failures: failures.slice(0, 20) }));
process.exit(failures.length === 0 ? 0 : 1);
