// ErisPulse Dashboard 按需资源加载：CodeMirror 与 i18n 字典移出启动关键路径
(function () {
  var VV = "183";
  try {
    var cur = document.currentScript;
    if (cur && cur.src) {
      var m = cur.src.match(/v=(\d+)/);
      if (m) VV = m[1];
    }
  } catch (e) {}

  // 字典挂载宿主：须先于 main.js 模块图建立，core/i18n.js 捕获的引用
  // 与后续动态加载的字典指向同一对象
  window.__EP_I18N__ = window.__EP_I18N__ || {};

  var CM_BASE = "/Dashboard/static/res/vendor/codemirror/";
  var CM_FILES = [
    "lib/codemirror.min.js",
    "mode/javascript/javascript.min.js",
    "mode/python/python.min.js",
    "mode/xml/xml.min.js",
    "mode/htmlmixed/htmlmixed.min.js",
    "mode/css/css.min.js",
    "mode/markdown/markdown.min.js",
    "mode/toml/toml.min.js",
    "mode/yaml/yaml.min.js",
    "mode/shell/shell.min.js",
    "addon/edit/closebrackets.min.js",
    "addon/edit/matchbrackets.min.js",
    "addon/hint/show-hint.min.js",
    "addon/hint/anyword-hint.min.js",
    "addon/selection/active-line.min.js",
  ];
  var _cmPromise = null;

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = src;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error("load failed: " + src)); };
      document.head.appendChild(s);
    });
  }

  // 首次调用顺序加载核心 + 模式 + 插件；就位后回调编辑器偏好补丁
  window.ensureCodeMirror = function () {
    if (window.CodeMirror) return Promise.resolve();
    if (_cmPromise) return _cmPromise;
    _cmPromise = CM_FILES.reduce(function (p, f) {
      return p.then(function () {
        return loadScript(CM_BASE + f + "?v=" + VV);
      });
    }, Promise.resolve()).then(function () {
      if (window._epPatchEditorPrefs) window._epPatchEditorPrefs();
    }).catch(function () {
      _cmPromise = null;
      throw new Error("codemirror load failed");
    });
    return _cmPromise;
  };

  var LANG_FILES = {
    zh: "/Dashboard/static/res/i18n/zh.js",
    en: "/Dashboard/static/res/i18n/en.js",
    "zh-TW": "/Dashboard/static/res/i18n/zh-TW.js",
    ja: "/Dashboard/static/res/i18n/ja.js",
    ru: "/Dashboard/static/res/i18n/ru.js",
  };
  var loadedLangs = {};

  // 按语言加载 i18n 字典；已加载或已存在则直接返回
  window.ensureI18nDict = function (lang) {
    if (loadedLangs[lang] || (window.__EP_I18N__ && window.__EP_I18N__[lang])) {
      return Promise.resolve();
    }
    var src = (LANG_FILES[lang] || LANG_FILES.zh) + "?v=" + VV;
    return loadScript(src).then(function () {
      loadedLangs[lang] = true;
    }).catch(function () {
      // 加载失败不影响启动：t() 回退键名
    });
  };
})();
