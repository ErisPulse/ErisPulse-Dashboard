// 主题包 JS 入口点示例。
// 约定：挂载 window.ErisPulseThemePack 对象，提供 apply / onConfigChange / remove 钩子
//（缺失的钩子自动跳过）。重复应用（配置变更）不会重新执行脚本本体，
// 配置变化经 onConfigChange 通知。

window.ErisPulseThemePack = window.ErisPulseThemePack || {};

(function () {
  var tagEl = null;

  function renderTag(text) {
    if (!text) {
      removeTag();
      return;
    }
    if (!tagEl) {
      tagEl = document.createElement("div");
      tagEl.className = "ep-tagline";
      document.body.appendChild(tagEl);
    }
    tagEl.textContent = text;
  }

  function removeTag() {
    if (tagEl && tagEl.parentNode) tagEl.parentNode.removeChild(tagEl);
    tagEl = null;
  }

  window.ErisPulseThemePack.apply = function (ctx) {
    var cfg = ctx.config || {};
    // select 型配置：切换字体族（CSS 未消费的键由 JS 处理）
    if (cfg.font === "serif") {
      document.documentElement.style.setProperty("--font-body", 'Georgia, "Times New Roman", serif');
    } else if (cfg.font === "mono") {
      document.documentElement.style.setProperty("--font-body", 'Consolas, "Courier New", monospace');
    } else {
      document.documentElement.style.removeProperty("--font-body");
    }
    // boolean 型配置：落为根属性供 CSS 分支（CSS 变量无法按 true/false 分支）
    document.documentElement.setAttribute("data-tp-dither", cfg.dither ? "1" : "0");
    renderTag(cfg.greeting || "");
  };

  window.ErisPulseThemePack.onConfigChange = function (config) {
    if ("font" in config) {
      if (config.font === "serif") {
        document.documentElement.style.setProperty("--font-body", 'Georgia, "Times New Roman", serif');
      } else if (config.font === "mono") {
        document.documentElement.style.setProperty("--font-body", 'Consolas, "Courier New", monospace');
      } else {
        document.documentElement.style.removeProperty("--font-body");
      }
    }
    if ("greeting" in config) renderTag(config.greeting || "");
    if ("dither" in config)
      document.documentElement.setAttribute("data-tp-dither", config.dither ? "1" : "0");
  };

  window.ErisPulseThemePack.remove = function () {
    document.documentElement.style.removeProperty("--font-body");
    document.documentElement.removeAttribute("data-tp-dither");
    removeTag();
  };
})();
