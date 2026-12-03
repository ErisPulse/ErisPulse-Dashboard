// ErisPulse Dashboard – components/emote
// 看板娘表情：透明底动图 WebP（无限循环）的统一入口。
// - resMotionSrc("emote/wave")：按系统「减少动态效果」偏好返回动图或静态首帧
// - <img data-emote="wave">：启动与偏好变化时自动填 src
// - 空状态：.empty-state 出现时自动补一张表情（data-emote 指定其它表情，"none" 关闭）
// - 看板娘总开关（默认开启）：关闭后不出图、不下载，界面回到正式样式（线性图标 / 字标）

var _motionQuery = null;
var _loginReactTimer = null;

function _reduceMotion() {
  try {
    if (!_motionQuery && typeof window !== "undefined" && window.matchMedia)
      _motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    return !!(_motionQuery && _motionQuery.matches);
  } catch (e) {
    return false;
  }
}

// ── 看板娘总开关：存于 ep_setting_mascot，缺省即开启 ──
export function mascotEnabled() {
  try {
    return localStorage.getItem("ep_setting_mascot") !== "off";
  } catch (e) {
    return true;
  }
}

// 根节点挂 data-mascot，由样式统一隐藏表情、放回线性图标；重新开启时补齐期间漏掉的图
export function applyMascot(on) {
  var root = document.documentElement;
  if (on) delete root.dataset.mascot;
  else root.dataset.mascot = "off";
  if (!on) return;
  applyEmoteImages();
  document.querySelectorAll(".empty-state").forEach(decorateEmptyState);
}

// rel 为相对 res/ 的路径（不带扩展名），如 "conn/connected"、"emote/wave"
export function resMotionSrc(rel) {
  var path = String(rel)
    .split("/")
    .map(encodeURIComponent)
    .join("/");
  return "/Dashboard/static/res/" + path + (_reduceMotion() ? "-static.webp" : ".webp");
}

export function emoteSrc(name) {
  return resMotionSrc("emote/" + name);
}

export function emoteImgHtml(name, size, cls) {
  if (!mascotEnabled()) return "";
  var s = size || 76;
  return (
    '<img class="' +
    (cls || "empty-mascot") +
    '" data-emote="' +
    name +
    '" src="' +
    emoteSrc(name) +
    '" width="' +
    s +
    '" height="' +
    s +
    // 不加 loading="lazy"：src 由脚本按需填，浏览器会对离屏懒加载图替换成占位符
    //（控制台会有 "[Intervention] Images loaded lazily..."），自己控制取图时机更稳
    '" alt="" aria-hidden="true" decoding="async">'
  );
}

function _setEmoteSrc(img) {
  var want = emoteSrc(img.getAttribute("data-emote"));
  if (img.getAttribute("src") !== want) img.setAttribute("src", want);
}

// 给 <img data-emote> 填 src；已在位的跳过（避免重启动画）。看板娘关闭时不取图
export function applyEmoteImages(root) {
  if (!mascotEnabled()) return;
  if (root && root.nodeType === 1 && root.matches("img[data-emote]"))
    _setEmoteSrc(root);
  var list = (root || document).querySelectorAll("img[data-emote]");
  for (var k = 0; k < list.length; k++) _setEmoteSrc(list[k]);
}

// 首页实时卡里的紧凑空态保持纯文字，不让首屏同时闪好几张动图
var _SKIP_EMPTY = { "ev-empty-mini": 1, "ev-filter-empty": 1 };

// 贴纸卡台面上的三颗四角星（参考部署视频的立牌）
export var MASCOT_SPARKS_HTML = [1, 2, 3]
  .map(function (n) {
    return (
      '<svg class="mascot-spark s' +
      n +
      '" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 0c.9 6.9 4.3 10.1 12 12-7.7 1.9-11.1 5.1-12 12-.9-6.9-4.3-10.1-12-12C7.7 10.1 11.1 6.9 12 0z"/></svg>'
    );
  })
  .join("");

// 贴纸卡：粗框 + 粉晕圈 + 斜纹台 + 星星，里面放一张表情。
// 表情包是半身像，单独摆在页面上显得孤零，放进卡里才有“舞台”
export function mascotCardHtml(name, cls) {
  if (!mascotEnabled()) return "";
  return (
    '<span class="mascot-card ' +
    (cls || "mascot-card-sm") +
    '"><span class="mascot-card-stage">' +
    MASCOT_SPARKS_HTML +
    emoteImgHtml(name, 96) +
    "</span></span>"
  );
}

export function decorateEmptyState(el) {
  if (!el || el.querySelector(".empty-mascot")) return;
  var name = el.getAttribute("data-emote") || "blank";
  if (name === "none" || !mascotEnabled()) return;
  for (var cls in _SKIP_EMPTY) if (el.classList.contains(cls)) return;
  el.insertAdjacentHTML("afterbegin", mascotCardHtml(name));
}

var _observer = null;

export function initEmotes() {
  if (_observer) return;
  applyMascot(mascotEnabled());
  applyEmoteImages();
  document.querySelectorAll(".empty-state").forEach(decorateEmptyState);
  if (!window.MutationObserver) return;
  _observer = new MutationObserver(function (muts) {
    for (var k = 0; k < muts.length; k++) {
      var nodes = muts[k].addedNodes;
      for (var j = 0; j < nodes.length; j++) {
        var n = nodes[j];
        if (n.nodeType !== 1 || !n.querySelectorAll) continue;
        if (n.classList.contains("empty-state")) decorateEmptyState(n);
        n.querySelectorAll(".empty-state").forEach(decorateEmptyState);
        if (n.matches("img[data-emote]") || n.querySelector("img[data-emote]"))
          applyEmoteImages(n);
      }
    }
  });
  _observer.observe(document.body, { childList: true, subtree: true });
  // 系统偏好变化时整体换源
  var onChange = function () {
    applyEmoteImages();
  };
  if (_motionQuery && _motionQuery.addEventListener)
    _motionQuery.addEventListener("change", onChange);
}

// 登录失败：看板娘哭一会儿再回到挥手
export function loginMascotReact() {
  var img = document.getElementById("loginMascot");
  if (!img || !mascotEnabled()) return;
  clearTimeout(_loginReactTimer);
  img.setAttribute("data-emote", "cry");
  applyEmoteImages(img);
  _loginReactTimer = setTimeout(function () {
    img.setAttribute("data-emote", "wave");
    applyEmoteImages(img);
  }, 2400);
}
