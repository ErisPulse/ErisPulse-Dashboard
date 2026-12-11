// ErisPulse Dashboard – core/api

const _realFetch = window.fetch;;

window.fetch = function (input, init) {
  if (
    currentNode !== "local" &&
    typeof input === "string" &&
    input.charAt(0) === "/" &&
    input.charAt(1) !== "/"
  ) {
    if (!input.startsWith(API + "/api/cluster/")) {
      input = API + "/api/cluster/proxy/" + currentNode + input;
    }
  }
  return _realFetch.call(this, input, init);
};;

// 反馈钩子：feedback.js 求值后存在（请求生命周期 / 错误记录）
function _fbStart() {
  return typeof EP !== "undefined" && EP._fbReqStart ? EP._fbReqStart() : null;
}

function _fbEnd(rec) {
  if (rec && typeof EP !== "undefined" && EP._fbReqEnd) EP._fbReqEnd(rec);
}

function _fbErr(status, body, path, opts, kind) {
  if (typeof EP === "undefined" || !EP._fbHttpError) return null;
  return EP._fbHttpError({
    path: path,
    method: (opts && opts.method) || "GET",
    status: status,
    body: body,
    kind: kind || "http",
  });
}

function _fbToast(entry, fallback) {
  if (entry && typeof EP !== "undefined" && EP._fbErrorToast) EP._fbErrorToast(entry, fallback);
  else toast(fallback, "er");
}

function _fbParse(text) {
  try {
    return JSON.parse(text);
  } catch (e) {
    return text;
  }
}

export function api(path, opts) {
  const tk = localStorage.getItem(TK);
  const headers = {
    ...(opts?.headers || {}),
    ...(tk ? { Authorization: "Bearer " + tk } : {}),
  };
  if (opts?.body && !(opts.body instanceof FormData))
    headers["Content-Type"] = "application/json";
  var rec = _fbStart();
  return fetch(API + path, { ...opts, headers })
    .then((r) => {
      _fbEnd(rec);
      if (r.status === 401) {
        authed = false;
        localStorage.removeItem(TK);
        document.querySelector(".app").classList.remove("authed");
        showLogin();
        return null;
      }
      if (r.status === 502) {
        return r.json().then((d) => {
          _fbErr(r.status, d, path, opts);
          if (
            d &&
            d.error === "remote_unauthorized" &&
            currentNode !== "local"
          ) {
            var now = Date.now();
            if (now - _remoteAuthToastTs > 5000) {
              _remoteAuthToastTs = now;
              toast(t("remote_unauthorized"), "er");
            }
          }
          return d;
        });
      }
      if (r.status >= 500) {
        return r.text()
          .catch(() => "")
          .then((text) => {
            var entry = _fbErr(r.status, _fbParse(text), path, opts);
            var now = Date.now();
            if (now - _lastErrorToast > 5000) {
              _lastErrorToast = now;
              _fbToast(entry, t("server_error"));
            }
            return null;
          });
      }
      return r.json().then((d) => {
        if (r.status >= 400) _fbErr(r.status, d, path, opts);
        return d;
      });
    })
    .catch((e) => {
      _fbEnd(rec);
      var entry = _fbErr(0, String((e && e.message) || e), path, opts, "network");
      var now = Date.now();
      if (now - _lastErrorToast > 5000) {
        _lastErrorToast = now;
        if (entry) EP._fbErrorToast(entry, t("connection_error"));
        else toast(t("connection_error"), "er");
      }
      return null;
    });
}

export async function fetchAdapterLogos() {
  const d = await api("/api/adapter-logos");
  if (d && d.logos) _adapterLogos = d.logos;
}

/** 登录后的全局预加载：适配器 logo 与商店索引 */
export async function preloadModuleAssets() {
  await Promise.all([fetchAdapterLogos(), ensureStoreIndex()]);
}

export function getAdapterLogo(name) {
  if (!name) return null;
  var low = name.toLowerCase(),
    best = null,
    bestLen = 0;
  for (var k in _adapterLogos) {
    if (low.indexOf(k.toLowerCase()) !== -1 && k.length > bestLen) {
      best = _adapterLogos[k];
      bestLen = k.length;
    }
  }
  return best;
}

export function adapterLogoImg(name, size) {
  var s = size || 20;
  var src = getAdapterLogo(name);
  if (!src) return '<span style="width:' + s + 'px;height:' + s + 'px;display:inline-block;flex-shrink:0"></span>';
  return (
    '<img src="' +
    esc(src) +
    '" style="width:' +
    s +
    "px;height:" +
    s +
    'px;border-radius:4px;object-fit:contain;flex-shrink:0" onerror="this.replaceWith(Object.assign(document.createElement(\'span\'),{style:{width:\'' +
    s +
    "px',height:'" +
    s +
    "px',display:'inline-block',flexShrink:'0'}}))\">"
  );
}

export function _botAvatarFallback(el) {
  var logo = el.getAttribute("data-logo");
  if (logo && el.src !== logo) {
    el.removeAttribute("data-logo");
    el.src = logo;
    var container = el.parentElement;
    if (container) {
      container.classList.add("has-logo");
      container.classList.remove("bot-avatar");
      container.classList.add("bot-avatar");
    }
    return;
  }
  var container = el.parentElement;
  if (container) {
    container.classList.remove("has-logo");
  }
  el.outerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="5" y="8" width="14" height="10" rx="2"/><circle cx="9" cy="13" r="1" fill="currentColor"/><circle cx="15" cy="13" r="1" fill="currentColor"/></svg>';
}

// 分类线性图标（索引 category 编号 → 内联 SVG），与官网市场的占位图标同一套语义
const _CATEGORY_ICONS = {
  0: '<path d="M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/>',
  1: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-2.4z"/>',
  2: '<rect x="2" y="7" width="20" height="10" rx="4"/><path d="M7 11v3M5.5 12.5h3M15.5 11.5h.01M18 13.5h.01"/>',
  3: '<path d="M4 6h10M18 6h2M4 12h2M10 12h10M4 18h10M18 18h2"/><circle cx="16" cy="6" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="16" cy="18" r="2"/>',
  4: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10.3 21a2 2 0 0 0 3.4 0"/>',
  5: '<rect x="4" y="7" width="16" height="12" rx="3"/><circle cx="9" cy="13" r="1.2" fill="currentColor"/><circle cx="15" cy="13" r="1.2" fill="currentColor"/><path d="M12 7V4M9 17h6"/>',
  6: '<path d="M9 7V3M15 7V3M7 7h10v5a5 5 0 0 1-10 0zM12 17v4"/>',
  7: '<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>',
};

/** 模块图标占位：索引 category 对应的线性图标；适配器无分类时用插头 */
export function moduleIcon(m, cls) {
  m = m || {};
  var name = String(m.name || "");
  var tileCls = (cls && cls.tile) || "module-ico";
  var initCls = (cls && cls.initial) || "module-ico-initial";
  var isAd = m.type === "adapter" || /adapter$/i.test(name);
  var cat = parseInt(m.category, 10);
  var glyph = _CATEGORY_ICONS[cat] || (isAd ? _CATEGORY_ICONS[6] : _CATEGORY_ICONS[0]);
  var placeholder = '<span class="' + initCls + ' ' + initCls + '-cat"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + glyph + '</svg></span>';
  var lg = m.logo;
  if (lg && _sharedLogoUrls && _sharedLogoUrls[lg]) lg = "";
  var src = lg || (isAd ? getAdapterLogo(name) : "") || "";
  if (!src) return '<span class="' + tileCls + '">' + placeholder + "</span>";
  return (
    '<span class="' + tileCls + '">' +
    placeholder +
    '<img src="' + esc(src) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">' +
    "</span>"
  );
}


// 商店索引（packages.json）的全局单例：模块图标在商店/模块管理/组件配置/包管理各页共用同一份数据
var _storeIndex = null;
var _sharedLogoUrls = null;

// 被 2+ 个条目共用的 logo 是类目默认占位图：回退链跳过它，让专属 logo / 分类图标接管
function _markSharedLogos(pk) {
  if (!pk) { _sharedLogoUrls = null; return; }
  var seen = {};
  var groups = STORE_KINDS.map(function (kind) { return pk[kind] || {}; });
  for (var g = 0; g < groups.length; g++) {
    for (var k in groups[g]) {
      var lg = groups[g][k] && groups[g][k].logo;
      if (lg) seen[lg] = (seen[lg] || 0) + 1;
    }
  }
  _sharedLogoUrls = {};
  for (var u in seen) if (seen[u] > 1) _sharedLogoUrls[u] = true;
}
var _storeIndexPromise = null;
var _storeIndexCacheKey = "__ep_store_v2__";
var _storeIndexTtl = 4 * 3600 * 1000;

/**
 * 取商店索引（内存优先，其次 localStorage，最后请求远端）；并发调用共用同一个请求
 * @returns {Promise<object|null>} { modules: {...}, adapters: {...}, drivers: {...}, clis: {...} }
 */
export async function ensureStoreIndex() {
  if (_storeIndex) return _storeIndex;
  if (_storeIndexPromise) return _storeIndexPromise;
  _storeIndexPromise = (async function () {
    try {
      var c = JSON.parse(localStorage.getItem(_storeIndexCacheKey) || "null");
      if (c && c.packages && Date.now() - c.ts < _storeIndexTtl) {
        _storeIndex = c.packages;
        _markSharedLogos(_storeIndex);
        return _storeIndex;
      }
    } catch (e) {}
    var resp = await api("/api/store/remote");
    if (resp && resp.packages) {
      _storeIndex = resp.packages;
      _markSharedLogos(_storeIndex);
      try {
        localStorage.setItem(_storeIndexCacheKey, JSON.stringify({ ts: Date.now(), packages: _storeIndex }));
      } catch (e) {}
    }
    return _storeIndex;
  })();
  return _storeIndexPromise;
}

/** 当前已加载的商店索引（未加载时为 null，不触发请求） */
export function getStoreIndex() {
  return _storeIndex;
}

/** 用新数据覆盖内存中的索引（store 页强制刷新后同步） */
export function setStoreIndex(pk) {
  _storeIndex = pk || null;
  _markSharedLogos(_storeIndex);
}

/**
 * 按模块名查商店索引条目（大小写不敏感；模块名与 PyPI 包名都可命中）
 * @param {string} name 模块名
 * @returns {object|null} 条目，附带 name 与 type
 */
export function storeItemByName(name) {
  if (!_storeIndex || !name) return null;
  var low = String(name).toLowerCase();
  var kinds = STORE_KINDS;
  for (var i = 0; i < kinds.length; i++) {
    var g = _storeIndex[kinds[i]] || {};
    for (var k in g) {
      var it = g[k];
      if (k.toLowerCase() === low || String((it && it.package) || "").toLowerCase() === low) {
        return Object.assign({}, it, { name: k, type: STORE_KIND_TYPE[kinds[i]] });
      }
    }
  }
  return null;
}

/**
 * 模块图标（按名）：合并商店索引条目后走 moduleIcon；索引未命中时仅凭名称回退
 * @param {string} name 模块名
 * @param {object} [extra] 附加字段（type 等）
 * @param {object} [cls] 类名覆盖
 * @returns {string} HTML
 */
export function moduleIconByName(name, extra, cls) {
  var meta = storeItemByName(name) || {};
  return moduleIcon(Object.assign({}, meta, extra || {}, { name: name }), cls);
}
