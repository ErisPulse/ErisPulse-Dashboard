// ErisPulse Dashboard – core/router

export function toggleSidebar() {
  document.getElementById("sidebar").classList.toggle("open");
  document.getElementById("overlay").classList.toggle("show");
}

export function closeSidebar() {
  document.getElementById("sidebar").classList.remove("open");
  document.getElementById("overlay").classList.remove("show");
}

export function go(name, el, opts) {
  if (!authed) {
    showLogin();
    return;
  }
  // 离开设置页时清掉分区深链，避免下次刷新误跳设置
  if (
    (/^#s\//.test(location.hash) && name !== "settings") ||
    (/^#route=/.test(location.hash) && name !== "api-routes")
  ) {
    history.replaceState(null, "", location.pathname + location.search);
  }
  // 只读密钥页面白名单：无权页面直接拦截（导航项已被隐藏，此处为兜底）
  if (typeof canAccessPage === "function" && !canAccessPage(name) && !PAGE_REDIRECTS[name]) {
    if (typeof toast === "function") toast(t("viewer_no_access"), "wr");
    return;
  }
  // 未保存修改守卫：配置表单有脏字段时，任何离开/重载配置页的导航先确认
  if (
    !(opts && opts.force) &&
    window._cfgDirtyKeys &&
    _cfgDirtyKeys.size > 0
  ) {
    var adapterPage = document.getElementById("p-adapter");
    var onAdapter = adapterPage && adapterPage.classList.contains("active");
    // 目标不是配置页，或虽是配置页但会重载页面，都可能丢改动
    if (name !== "adapter" || onAdapter) {
      confirm2(t("unsaved_confirm_title"), t("unsaved_confirm_text")).then(
        function (ok) {
          if (!ok) return;
          _cfgDirtyKeys.clear();
          if (typeof _cfgUpdateSaveDot === "function") _cfgUpdateSaveDot();
          go(name, el, { force: true });
        },
      );
      return;
    }
  }
  // 处理重定向（合并后的页面）
  var redirect = PAGE_REDIRECTS[name];
  if (redirect) {
    var targetEl = el;
    // 如果传入的 el 是旧页面的 nav-item，找到宿主页的 nav-item
    if (el) {
      var hostNav = document.querySelector(
        '.nav-item[data-page="' + redirect.page + '"]',
      );
      if (hostNav) targetEl = hostNav;
    }
    go(redirect.page, targetEl, opts);
    // 激活对应 tab
    var tabBtn = document.querySelector(
      "#" +
        redirect.page.replace(/-/g, "") +
        'TabBar [data-tab="' +
        redirect.tab +
        '"]',
    );
    if (!tabBtn) {
      // 通用查找：在任何 tab bar 中找 data-tab
      tabBtn = document.querySelector('[data-tab="' + redirect.tab + '"]');
    }
    if (tabBtn) tabBtn.click();
    return;
  }
  var requiredCap = _PAGE_CAPABILITY_MAP[name];
  if (requiredCap && !isCapabilitySupported(requiredCap)) {
    toast(t("unsupported_on_node") + ": " + t(name), "wr");
    return;
  }
  document
    .querySelectorAll(".page")
    .forEach((p) => p.classList.remove("active"));
  document
    .querySelectorAll(".page-loader-strip")
    .forEach((o) => o.remove());
  document
    .querySelectorAll(".nav-item")
    .forEach((n) => n.classList.remove("active"));
  const page = document.getElementById("p-" + name);
  if (page) {
    _ensurePageBody(page);
    page.classList.add("active");
    // 入场标记只打在切页瞬间已存在的节点上；之后异步插入的节点不播入场
    page.querySelectorAll(".stat-card, .card, .list-row, .ev-item, .about-feature").forEach(function (n) {
      n.classList.add("anim-in");
    });
    setTimeout(function () {
      page.querySelectorAll(".anim-in").forEach(function (n) { n.classList.remove("anim-in"); });
    }, 700);
  }
  if (el) {
    el.classList.add("active");
  } else {
    const navMatch = document.querySelector(
      '.nav-item[data-page="' + name + '"]',
    );
    if (navMatch) navMatch.classList.add("active");
  }
  closeSidebar();

  // 加载指示条
  if (page) {
    var strip = document.createElement("div");
    strip.className = "page-loader-strip";
    var navItem = el || document.querySelector('.nav-item[data-page="' + name + '"]');
    var iconTitle = "";
    if (navItem) {
      // 跳过 .nav-ico 图标卡容器，取文字标签
      var spanEl = navItem.querySelector("span:not(.nav-ico)");
      if (spanEl) iconTitle = spanEl.textContent;
    }
    strip.innerHTML = '<span class="pl-label">' + (iconTitle || name) + "</span>";
    page.appendChild(strip);
  }
  var minDelay = new Promise(function (r) { setTimeout(r, 160); });

  const loaders = {
    dashboard: function () {
      window.refreshDashboard();
      // 性能环卡在首页上：进入即刷新
      loadPerformance();
    },
    bots: loadBots,
    "event-stream": function () {
      loadEvents();
    },
    transcript: function () {
      // 会话收件箱：动态加载页面模块并挂载到 window（拉取式页面，无 WS 推送）
      return import("../pages/transcript.js").then(function (m) {
        Object.assign(window, m);
        return m.loadTranscript();
      });
    },
    "module-mgmt": loadModules,
    adapter: loadAdapterConfigPage,
    store: function () {
      loadStore();
    },
    packages: function () {
      loadPackages();
      loadPackageUpdates();
    },
    logs: loadLogs,
    "api-routes": loadApiRoutes,
    commands: loadCommands,
    master: loadPermPage,
    topology: loadTopology,
    files: function () {
      fmBrowse(".");
    },
    config: loadConfig,
    settings: loadSettings,
    cluster: loadClusterPage,
  };
  // 首次进入：先铺骨架条，加载完成后由内容替换
  var skel = page && !page.dataset.loaded ? showPageSkeleton(page) : null;
  var finished = false;
  var finish = function (ok) {
    // 骨架随加载结束移除：失败/超时同样收起，避免与内容叠显
    if (skel) {
      hidePageSkeleton(skel);
      skel = null;
    }
    if (ok && page) page.dataset.loaded = "1";
    if (finished) return;
    finished = true;
    if (strip) {
      strip.classList.add("hide");
      setTimeout(function () { strip.remove(); }, 350);
    }
  };
  // 兜底：加载挂起超过 8 秒也撤掉骨架，页面保持可操作
  var guard = setTimeout(function () { finish(false); }, 8000);

  if (loaders[name]) {
    var ok = true;
    var result = loaders[name]();
    Promise.resolve(result)
      .catch(function (err) {
        ok = false;
        console.error("[router] " + name + " 页面加载失败", err);
      })
      .then(function () {
        return minDelay;
      })
      .then(function () {
        clearTimeout(guard);
        finish(ok);
      });
  } else if (_moduleViewLoaders && _moduleViewLoaders[name]) {
    var ok2 = true;
    var result2 = _runModuleViewLoader(name);
    Promise.resolve(result2 || minDelay)
      .catch(function (err) {
        ok2 = false;
        console.error("[router] " + name + " 页面加载失败", err);
      })
      .then(function () {
        return minDelay;
      })
      .then(function () {
        clearTimeout(guard);
        finish(ok2);
      });
  } else {
    minDelay.then(function () {
      clearTimeout(guard);
      finish(true);
    });
  }

  if (name !== "logs" && (_logAutoRefreshTimer || _logStreamActive)) {
    if (_logAutoRefreshTimer) {
      clearInterval(_logAutoRefreshTimer);
      _logAutoRefreshTimer = null;
    }
    _logStreamActive = false;
    _logStreamBuffer = [];
    if (_logStreamFlushTimer) {
      clearTimeout(_logStreamFlushTimer);
      _logStreamFlushTimer = null;
    }
    const btn = document.getElementById("logAutoRefreshBtn");
    if (btn) btn.style.opacity = "0.5";
  }
}

// 页面外壳固定：标题/描述留在外层，其余内容全部移入 .page-body（唯一滚动容器）。
// 幂等：同一页只包裹一次；动态创建的模块视图页在首次切到时也走这里。
// 不包裹的场景：页面还没有任何内容（避免空壳），以及已包裹过的页面。
export function _ensurePageBody(pageEl) {
  if (!pageEl) return;
  if (pageEl.querySelector(":scope > .page-body")) return;
  var movables = [];
  Array.prototype.forEach.call(pageEl.children, function (el) {
    if (el.classList.contains("page-title") || el.classList.contains("page-desc")) return;
    if (el.classList.contains("page-head-actions")) return; // 页头动作槽留在外壳
    if (el.classList.contains("page-loader-strip")) return; // 绝对定位装饰，留在外壳
    movables.push(el);
  });
  if (!movables.length) return;
  var body = document.createElement("div");
  body.className = "page-body";
  movables.forEach(function (el) {
    body.appendChild(el);
  });
  pageEl.appendChild(body);
  // 无页标题的页面：顶部留白由内容区承担（见 layout.css .page-no-title）
  if (!pageEl.querySelector(":scope > .page-title")) {
    pageEl.classList.add("page-no-title");
  }
}

// 页面骨架：插入到 .page-body 顶部；hide 接收 show 的返回值
export function showPageSkeleton(pageOrId) {
  var page =
    typeof pageOrId === "string" ? document.getElementById(pageOrId) : pageOrId;
  if (!page || page.dataset.loaded) return null;
  var body = page.querySelector(":scope > .page-body");
  if (!body) return null;
  // 上次加载中断（异常/超时）可能留下未移除的骨架，先清理再铺新骨架
  body.querySelectorAll(":scope > .page-skeleton").forEach(function (el) {
    el.remove();
  });
  var skel = document.createElement("div");
  skel.className = "page-skeleton";
  skel.innerHTML =
    '<div class="page-skeleton-row">' +
    '<div class="skeleton page-skeleton-block" style="height:56px"></div>' +
    '<div class="skeleton page-skeleton-block" style="height:56px"></div>' +
    '<div class="skeleton page-skeleton-block" style="height:56px"></div>' +
    "</div>" +
    '<div class="skeleton page-skeleton-bar" style="width:38%"></div>' +
    '<div class="skeleton page-skeleton-bar" style="width:72%"></div>' +
    '<div class="skeleton page-skeleton-bar" style="width:56%"></div>' +
    '<div class="skeleton page-skeleton-bar" style="width:64%"></div>';
  body.insertBefore(skel, body.firstChild);
  body.classList.add("has-skeleton");
  return skel;
}

export function hidePageSkeleton(skel, pageOrId) {
  var body = skel && skel.parentNode;
  if (skel && skel.parentNode) skel.parentNode.removeChild(skel);
  var page =
    typeof pageOrId === "string" ? document.getElementById(pageOrId) : pageOrId;
  if (page) page.dataset.loaded = "1";
  if (!body || !body.classList || !body.classList.contains("page-body")) {
    body = page ? page.querySelector(":scope > .page-body") : null;
  }
  if (body && !body.querySelector(":scope > .page-skeleton")) {
    body.classList.remove("has-skeleton");
  }
}

// 启动时给所有 .page 包上 .page-body（幂等）。HTML 自带 active 的默认首页不经过 go()。
export function ensureAllPageBodies() {
  document.querySelectorAll(".page").forEach(function (p) {
    _ensurePageBody(p);
  });
}

export function toggleNavGroup(titleEl) {
  titleEl.parentElement.classList.toggle("collapsed");
  // 保存状态
  saveNavGroupStates();
}

// ── 外壳自愈看门狗 ──
// 个别模块页面会破坏全局背景（移除 .bg-image 类 / body 背景图，整壳变白）。
// 这里周期性比对本地背景设置与 DOM 实际状态，发现被外部改动立即按用户设置重放，
// 模块侧无需逐个适配。函数经 window 全局可达（页面模块由 main.js 统一挂载）。
var _shellGuardTimer = null;
export function startShellGuard() {
  if (_shellGuardTimer) return;
  _shellGuardTimer = setInterval(function () {
    try {
      if (typeof window.getSetting !== "function" || typeof window.applyBgImage !== "function") return;
      var img = window.getSetting("bg_image", "");
      if (!img) return;
      var html = document.documentElement;
      var bodyHasImage = (document.body.style.backgroundImage || "").indexOf("url") !== -1;
      if (!html.classList.contains("bg-image") || !bodyHasImage) {
        window.applyBgImage(img);
      }
    } catch (e) { /* 静默：看门狗不干扰正常使用 */ }
  }, 2500);
}
startShellGuard();

export function saveNavGroupStates() {
  var enabled = localStorage.getItem("ep_remember_groups") !== "false";
  if (!enabled) return;
  var state = {};
  document.querySelectorAll(".sidebar-nav .nav-group").forEach(function (g) {
    var title = g.querySelector(".nav-group-title");
    if (!title) return;
    var key = title.getAttribute("data-i18n") || "";
    if (key) state[key] = g.classList.contains("collapsed");
  });
  localStorage.setItem("ep_nav_group_states", JSON.stringify(state));
}

export function restoreNavGroupStates() {
  var enabled = localStorage.getItem("ep_remember_groups") !== "false";
  if (!enabled) return;
  var raw = localStorage.getItem("ep_nav_group_states");
  if (!raw) return;
  try {
    var state = JSON.parse(raw);
    document.querySelectorAll(".sidebar-nav .nav-group").forEach(function (g) {
      var title = g.querySelector(".nav-group-title");
      if (!title) return;
      var key = title.getAttribute("data-i18n") || "";
      if (state[key]) g.classList.add("collapsed");
    });
  } catch (e) {}
}

export function applySettingRememberGroups(enabled) {
  localStorage.setItem("ep_remember_groups", enabled);
  if (!enabled) {
    localStorage.removeItem("ep_nav_group_states");
  } else {
    saveNavGroupStates();
  }
}

export function getHomePins() {
  var raw = localStorage.getItem("ep_home_pins");
  if (raw) {
    try {
      var arr = JSON.parse(raw);
      if (Array.isArray(arr)) return arr;
    } catch (e) {}
  }
  var pins = HOME_PIN_DEFAULTS.slice();
  document.querySelectorAll(".nav-item[data-module-view]").forEach(function (a) {
    var id = a.getAttribute("data-module-view");
    var pageId = "ext-" + id;
    if (id && pins.indexOf(pageId) < 0) pins.push(pageId);
  });
  return pins;
}

export function setHomePins(arr) {
  localStorage.setItem("ep_home_pins", JSON.stringify(arr));
}

export function navItemContent(pinId) {
  var parts = pinId.split(":");
  var page = parts[0];
  var tab = parts[1];
  var item = document.querySelector('.nav-item[data-page="' + page + '"]') ||
    document.querySelector('.nav-item[data-module-view="' + page + '"]');
  if (!item) return null;
  var svg = item.querySelector("svg");
  // 跳过 .nav-ico 图标卡容器，取文字标签
  var span = item.querySelector("span:not(.nav-ico)");
  var title = span ? span.textContent : page;
  // 如果有子 tab，只显示 tab 名称（不显示父页面名）
  if (tab) {
    var tabBtn = document.querySelector('[data-tab="' + tab + '"]');
    if (tabBtn) {
      var tabText = tabBtn.textContent.trim();
      if (tabText) title = tabText;
    }
  }
  return {
    svg: svg ? svg.outerHTML : "",
    title: title,
  };
}

export function renderHomePins() {
  var wrap = document.getElementById("homePins");
  if (!wrap) return;
  var pins = getHomePins();
  wrap.innerHTML = "";
  var found = 0;
  pins.forEach(function (pinId, idx) {
    var c = navItemContent(pinId);
    if (!c) return; // 该视图不存在（如动态视图已卸载），跳过
    found++;
    var card = document.createElement("div");
    card.className = "home-pin" + (_homePinsEditing ? " editing" : "");
    card.draggable = _homePinsEditing;
    card.setAttribute("data-page", pinId);
    card.setAttribute("data-idx", String(idx));
    if (!_homePinsEditing) {
      card.addEventListener("click", function () {
        var parts = pinId.split(":");
        if (parts[1]) {
          // page:tab 格式 — 先导航到页面再切换 tab
          go(parts[0]);
          var tabBtn = document.querySelector('[data-tab="' + parts[1] + '"]');
          if (tabBtn) tabBtn.click();
        } else {
          go(pinId);
        }
      });
    }

    var grip = document.createElement("span");
    grip.className = "home-pin-grip";
    grip.title = "Drag";
    grip.textContent = "⋮⋮";
    card.appendChild(grip);

    var icon = document.createElement("span");
    icon.innerHTML = c.svg;
    card.appendChild(icon.firstChild || icon);

    var label = document.createElement("span");
    label.className = "home-pin-label";
    label.textContent = c.title;
    card.appendChild(label);

    if (_homePinsEditing) {
      var rm = document.createElement("button");
      rm.className = "home-pin-remove";
      rm.textContent = "×";
      rm.addEventListener("click", function (e) {
        e.stopPropagation();
        removeHomePin(pinId);
      });
      card.appendChild(rm);
    }
    wrap.appendChild(card);
  });
  if (found === 0) {
    var empty = document.createElement("div");
    empty.className = "home-pin-empty";
    empty.style.cssText = "color:var(--tx-t);font-size:13px;padding:12px 0";
    empty.textContent = t("home_empty");
    wrap.appendChild(empty);
  }
  bindHomePinDnd();

  var addBar = document.getElementById("homePinAdd");
  if (addBar) addBar.style.display = _homePinsEditing ? "block" : "none";
}

export function toggleHomePinsEdit() {
  _homePinsEditing = !_homePinsEditing;
  var btn = document.getElementById("homePinsEditBtn");
  if (btn) btn.classList.toggle("active", _homePinsEditing);
  renderHomePins();
}

export function removeHomePin(page) {
  var pins = getHomePins().filter(function (p) {
    return p !== page;
  });
  setHomePins(pins);
  renderHomePins();
}

export function toggleHomePinPicker() {
  var picker = document.getElementById("homePinPicker");
  if (!picker) return;
  if (picker.style.display === "none") {
    var pinned = getHomePins();
    var all = Array.prototype.map.call(
      document.querySelectorAll(".nav-item[data-page], .nav-item[data-module-view]"),
      function (a) {
        return a.getAttribute("data-page") || a.getAttribute("data-module-view");
      },
    );
    picker.innerHTML = "";
    var count = 0;

    function addOption(label, svgHtml, onClick, isSub) {
      var opt = document.createElement("div");
      opt.className = isSub ? "home-pin-suboption" : "home-pin-option";
      opt.addEventListener("click", onClick);
      var icon = document.createElement("span");
      icon.innerHTML = svgHtml || "";
      opt.appendChild(icon.firstChild || icon);
      var span = document.createElement("span");
      span.textContent = label;
      opt.appendChild(span);
      picker.appendChild(opt);
      count++;
    }

    all.forEach(function (page) {
      var c = navItemContent(page);
      if (!c) return;

      var isPinned = pinned.indexOf(page) !== -1;

      // 整页 pin 选项（仅当该页面未被 pin 时显示）
      if (!isPinned) {
        addOption(c.title, c.svg, function () {
          addHomePin(page);
        });
      }

      // 子 tab 选项（仅当父页面未被 pin 时显示）
      if (!isPinned) {
        var tabs = MERGED_PAGE_TABS[page];
        if (tabs) {
          tabs.forEach(function (tabInfo) {
            var tabLabel = t(tabInfo.i18n) || tabInfo.label;
            // 与页面同名的 tab（如"事件流"页的"事件流"tab）不重复列出
            if (tabLabel === c.title) return;
            var pinId = page + ":" + tabInfo.id;
            if (pinned.indexOf(pinId) !== -1) return;
            addOption(
              tabLabel,
              c.svg,
              function () {
                addHomePin(pinId);
              },
              true,
            );
          });
        }
      }
    });
    if (count === 0) {
      var none = document.createElement("div");
      none.style.cssText = "padding:8px;color:var(--tx-t)";
      none.textContent = "—";
      picker.appendChild(none);
    }
    picker.style.display = "block";
  } else {
    picker.style.display = "none";
  }
}

export function addHomePin(page) {
  var pins = getHomePins();
  if (pins.indexOf(page) === -1) {
    pins.push(page);
    setHomePins(pins);
  }
  var picker = document.getElementById("homePinPicker");
  if (picker) picker.style.display = "none";
  renderHomePins();
}

export function bindHomePinDnd() {
  var pins = document.querySelectorAll(".home-pin");
  pins.forEach(function (el) {
    el.addEventListener("dragstart", function (e) {
      _dragPinIdx = parseInt(el.dataset.idx, 10);
      el.classList.add("dragging");
      e.dataTransfer.effectAllowed = "move";
    });
    el.addEventListener("dragend", function () {
      el.classList.remove("dragging");
    });
    el.addEventListener("dragover", function (e) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      el.classList.add("drag-over");
    });
    el.addEventListener("dragleave", function () {
      el.classList.remove("drag-over");
    });
    el.addEventListener("drop", function (e) {
      e.preventDefault();
      el.classList.remove("drag-over");
      var targetIdx = parseInt(el.dataset.idx, 10);
      if (_dragPinIdx === null || _dragPinIdx === targetIdx) return;
      var arr = getHomePins();
      var moved = arr.splice(_dragPinIdx, 1)[0];
      arr.splice(targetIdx, 0, moved);
      setHomePins(arr);
      _dragPinIdx = null;
      renderHomePins();
    });
  });
}

export function updateNodeSelectorVisibility() {
  var nodeSelector = document.getElementById("nodeSelector");
  if (!nodeSelector) return;
  var showSetting = localStorage.getItem("ep_show_node_selector") !== "false"; // 默认开启
  if (!showSetting) {
    nodeSelector.style.display = "none";
    return;
  }
  // 设置开启时：有远程节点才显示
  var hasRemote = Object.keys(nodeRuntimeInfo).some(function (id) {
    return id !== "local";
  });
  nodeSelector.style.display = hasRemote ? "" : "none";
}

export function restartRefreshTimer() {
  if (_refreshTimer) clearInterval(_refreshTimer);
  const interval = parseInt(getSetting("refresh_interval", "5000"));
  if (interval > 0 && authed) {
    _refreshTimer = setInterval(window.refreshDashboard, interval);
  }
}

// 侧栏桌面断点（px），与 CSS 抽屉断点 max-width: 1023px 互补
const SIDEBAR_DESKTOP_MIN = 1024;

// 抽屉模式（移动/平板）：侧栏浮层，无折叠态
export function isSidebarDrawer() {
  return window.innerWidth < SIDEBAR_DESKTOP_MIN;
}

// 折叠类与已存设置对齐；抽屉模式下不挂 collapsed
export function syncSidebarCollapse() {
  const sb = document.getElementById("sidebar");
  if (!sb) return;
  const saved = localStorage.getItem("ep_sidebar_collapsed");
  const collapsed = saved === null ? true : saved === "true";
  sb.classList.toggle("collapsed", collapsed && !isSidebarDrawer());
}

// 桌面/抽屉断点切换时重算折叠类
export function watchSidebarMode() {
  if (!window.matchMedia) return;
  const mq = window.matchMedia("(min-width: " + SIDEBAR_DESKTOP_MIN + "px)");
  mq.addEventListener("change", syncSidebarCollapse);
}

export function toggleSidebarCollapse() {
  if (isSidebarDrawer()) return; // 抽屉模式（移动/平板）：无收起态
  const sb = document.getElementById("sidebar");
  sb.classList.toggle("collapsed");
  localStorage.setItem(
    "ep_sidebar_collapsed",
    sb.classList.contains("collapsed"),
  );
  document.getElementById("settingsSidebar").checked =
    sb.classList.contains("collapsed");
}

