// 天蓝飘带 · JS 入口点
// 只做两件事：挂装饰层（飘带 + 四角星）、把 config 落到根节点供 CSS 分支。
// 约定：window.ErisPulseThemePack 提供 apply / onConfigChange / remove。

window.ErisPulseThemePack = window.ErisPulseThemePack || {};

(function () {
  var DECOR_CLASS = "tp-sky-decor";
  var ROOT_ATTRS = ["data-tp-decor", "data-tp-ribbon", "data-tp-stars", "data-tp-font"];

  function ensureDecor() {
    var el = document.querySelector("." + DECOR_CLASS);
    if (el) return el;
    el = document.createElement("div");
    el.className = DECOR_CLASS;
    el.setAttribute("aria-hidden", "true");
    var html = "";
    for (var r = 1; r <= 4; r++) html += '<i class="tp-ribbon r' + r + '"></i>';
    for (var s = 1; s <= 4; s++) html += '<i class="tp-star t' + s + '"></i>';
    el.innerHTML = html;
    // 装饰层压在最底层：挂到 body 开头，样式里再抬 .app
    document.body.insertBefore(el, document.body.firstChild);
    return el;
  }

  function removeDecor() {
    var el = document.querySelector("." + DECOR_CLASS);
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }

  function applyConfig(cfg) {
    var root = document.documentElement;
    cfg = cfg || {};
    var ribbon = cfg.ribbon || "soft";
    var stars = cfg.stars !== false;
    root.setAttribute("data-tp-ribbon", ribbon);
    root.setAttribute("data-tp-stars", stars ? "1" : "0");
    root.setAttribute("data-tp-font", cfg.font === "system" ? "system" : "rounded");
    // 飘带与星星全关时不挂装饰层，省一层合成
    if (ribbon === "none" && !stars) {
      removeDecor();
      root.removeAttribute("data-tp-decor");
    } else {
      ensureDecor();
      root.setAttribute("data-tp-decor", "1");
    }
  }

  window.ErisPulseThemePack.apply = function (ctx) {
    applyConfig(ctx && ctx.config);
  };

  window.ErisPulseThemePack.onConfigChange = function (config) {
    applyConfig(config);
  };

  window.ErisPulseThemePack.remove = function () {
    removeDecor();
    var root = document.documentElement;
    ROOT_ATTRS.forEach(function (a) {
      root.removeAttribute(a);
    });
  };
})();
