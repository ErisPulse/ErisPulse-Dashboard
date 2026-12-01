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

export function api(path, opts) {
  const tk = localStorage.getItem(TK);
  const headers = {
    ...(opts?.headers || {}),
    ...(tk ? { Authorization: "Bearer " + tk } : {}),
  };
  if (opts?.body && !(opts.body instanceof FormData))
    headers["Content-Type"] = "application/json";
  return fetch(API + path, { ...opts, headers })
    .then((r) => {
      if (r.status === 401) {
        authed = false;
        localStorage.removeItem(TK);
        document.querySelector(".app").classList.remove("authed");
        showLogin();
        return null;
      }
      if (r.status === 502) {
        return r.json().then((d) => {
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
        var now = Date.now();
        if (now - _lastErrorToast > 5000) {
          _lastErrorToast = now;
          toast(t("server_error") + " (" + r.status + ")", "er");
        }
        return null;
      }
      return r.json();
    })
    .catch((e) => {
      var now = Date.now();
      if (now - _lastErrorToast > 5000) {
        _lastErrorToast = now;
        toast(t("connection_error"), "er");
      }
      return null;
    });
}

export async function fetchAdapterLogos() {
  const d = await api("/api/adapter-logos");
  if (d && d.logos) _adapterLogos = d.logos;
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
  1: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-2.4z"/>',
  2: '<rect x="2" y="7" width="20" height="10" rx="4"/><path d="M7 11v3M5.5 12.5h3M15.5 11.5h.01M18 13.5h.01"/>',
  3: '<path d="M4 6h10M18 6h2M4 12h2M10 12h10M4 18h10M18 18h2"/><circle cx="16" cy="6" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="16" cy="18" r="2"/>',
  4: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10.3 21a2 2 0 0 0 3.4 0"/>',
  5: '<rect x="4" y="7" width="16" height="12" rx="3"/><circle cx="9" cy="13" r="1.2" fill="currentColor"/><circle cx="15" cy="13" r="1.2" fill="currentColor"/><path d="M12 7V4M9 17h6"/>',
  6: '<path d="M9 7V3M15 7V3M7 7h10v5a5 5 0 0 1-10 0zM12 17v4"/>',
  7: '<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>',
};

/**
 * 模块图标统一回退链（商店与模块管理共用）：
 *   ① 索引 logo → ② 适配器品牌 logo → ③ 仓库拥有者 GitHub 头像 → ④ 分类线性图标 → ⑤ 首字母。
 * 外链图 onerror 自毁后露出下层占位（面板可能运行在访问不了 GitHub 的网络）。
 * @param {object} m 条目：{ name, logo?, repository?, category?, type? }
 * @param {object} [cls] 类名覆盖：{ tile, initial, img }
 * @returns {string} HTML 片段
 */
export function moduleIcon(m, cls) {
  m = m || {};
  var name = String(m.name || "?");
  var tileCls = (cls && cls.tile) || "module-ico";
  var initCls = (cls && cls.initial) || "module-ico-initial";
  var isAd = m.type === "adapter" || /adapter$/i.test(name);
  var initial = '<span class="' + initCls + '">' + String(name.trim().charAt(0) || "?").toUpperCase() + "</span>";
  var catIcon = "";
  var cat = parseInt(m.category, 10);
  if (_CATEGORY_ICONS[cat]) {
    catIcon = '<span class="' + initCls + ' ' + initCls + '-cat"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + _CATEGORY_ICONS[cat] + "</svg></span>";
  }
  var src = "";
  var onerr = "";
  if (m.logo) {
    src = m.logo;
  } else {
    var brand = isAd ? getAdapterLogo(name) : null;
    if (brand) {
      src = brand;
    } else {
      var repo = String(m.repository || "");
      var owner = (repo.match(/^https?:\/\/github\.com\/([^/]+)\//i) || [])[1];
      if (owner) {
        src = "https://github.com/" + owner + ".png?size=96";
        onerr = ' onerror="this.remove()"';
      }
    }
  }
  // 占位链：分类图标优先于首字母；图片层在占位之上
  var placeholder = catIcon || initial;
  if (!src) return '<span class="' + tileCls + '">' + placeholder + "</span>";
  return (
    '<span class="' + tileCls + '">' +
    placeholder +
    '<img src="' + esc(src) + '" alt="" loading="lazy" referrerpolicy="no-referrer"' + onerr + ">" +
    "</span>"
  );
}
