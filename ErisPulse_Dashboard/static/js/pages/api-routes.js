// ErisPulse Dashboard – pages/api-routes

import {
  refreshDashboard as _dashboardRefresh,
  loadPerformance,
} from "./dashboard.js";

var _routesGroups = null;
var _routesLoaded = false;
var _routeQuery = "";

// 路由搜索：按路径 / 方法过滤（自由输入，大小写不敏感）
export function setRouteQuery(value) {
  _routeQuery = String(value || "").toLowerCase();
  _renderRouteGroups();
}

function _routeMatch(text) {
  if (!_routeQuery) return true;
  return String(text || "").toLowerCase().indexOf(_routeQuery) !== -1;
}

export async function loadApiRoutes() {
  if (!_routesLoaded) uxSkeleton("routeModulesContainer", 5);
  _routesLoaded = true;
  const d = await api("/api/routes");
  if (!d) return;

  var groups = {};

  // 主路径：kind 分组数据（list_namespaces + get_module_routes/urls 派生）
  if (d.namespaces && typeof d.namespaces === "object") {
    Object.keys(d.namespaces).forEach(function (ns) {
      var kinds = d.namespaces[ns] || {};
      groups[ns] = {
        http: (kinds.http || []).map(function (row) {
          return {
            paths: [row.path || ""],
            methods: (row.methods || []).slice(),
            url: row.url || "",
          };
        }),
        websocket: (kinds.websocket || []).map(function (row) {
          return { path: row.path || "", url: row.url || "", auth: !!row.auth };
        }),
        sse: (kinds.sse || []).map(function (row) {
          return { path: row.path || "", url: row.url || "" };
        }),
      };
    });
  } else {
    // 回退：旧版扁平字段（集群旧节点 / demo mock 等旧数据源）
    const httpRoutes = d.http_routes || [];
    const wsRoutes = d.ws_routes || [];
    httpRoutes.forEach(function (r) {
      var m = r.module || "System";
      if (!groups[m]) groups[m] = { http: [], websocket: [], sse: [] };
      groups[m].http.push({
        paths: [r.full_path || r.path || ""],
        methods: [r.method || "GET"],
        url: "",
      });
    });
    wsRoutes.forEach(function (r) {
      var m = r.module || "System";
      if (!groups[m]) groups[m] = { http: [], websocket: [], sse: [] };
      groups[m].websocket.push({
        path: r.full_path || r.path || "",
        url: "",
        auth: !!r.has_auth,
      });
    });
  }

  // 头部计数（HTTP 按方法行计数，与表格行数一致）
  var httpCount = 0,
    wsCount = 0,
    sseCount = 0;
  Object.keys(groups).forEach(function (ns) {
    groups[ns].http.forEach(function (r) {
      httpCount += Math.max(r.methods.length, 1);
    });
    wsCount += groups[ns].websocket.length;
    sseCount += groups[ns].sse.length;
  });
  document.getElementById("httpRouteCount").textContent = httpCount;
  document.getElementById("wsRouteCount").textContent = wsCount;
  var sseEl = document.getElementById("sseRouteCount");
  if (sseEl) sseEl.textContent = sseCount;

  // 计数为全量；下方分组渲染按搜索词过滤
  _routesGroups = groups;
  _renderRouteGroups();
}

function _renderRouteGroups() {
  var groups = _routesGroups || {};
  var methodColor = {
    GET: "method-get",
    POST: "method-post",
    PUT: "method-put",
    DELETE: "method-delete",
    PATCH: "method-patch",
    OPTIONS: "method-options",
    HEAD: "method-head",
  };

  var moduleNames = Object.keys(groups).filter(function (ns) {
    var g = groups[ns];
    if (!(g.http.length + g.websocket.length + g.sse.length)) return false;
    if (!_routeQuery) return true;
    // 搜索时只保留有命中的分组
    return (
      g.http.some(function (r) {
        return (
          _routeMatch(r.paths && r.paths[0]) ||
          (r.methods || []).some(_routeMatch)
        );
      }) ||
      g.websocket.some(function (r) {
        return _routeMatch(r.path);
      }) ||
      g.sse.some(function (r) {
        return _routeMatch(r.path);
      })
    );
  });
  moduleNames.sort(function (a, b) {
    if (a === "System") return 1;
    if (b === "System") return -1;
    return a.toLowerCase().localeCompare(b.toLowerCase());
  });

  var html = "";

  moduleNames.forEach(function (mod) {
    var g = groups[mod];
    var totalRoutes = g.http.length + g.websocket.length + g.sse.length;

    html += '<div class="card route-group-card collapsed">';
    html += '<div class="card-header" onclick="toggleRouteGroup(this)">';
    html +=
      '<svg class="route-group-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg>';
    html += '<span class="route-group-name">' + esc(mod) + "</span>";
    var nSegs = t("routes_n").split("{n}");
    html +=
      '<span class="route-stat">' +
      esc(nSegs[0] || "") +
      "<b>" +
      totalRoutes +
      "</b>" +
      esc(nSegs[1] || "") +
      "</span>";
    if (g.http.length > 0)
      html +=
        '<span class="route-stat"><b class="is-http">' + g.http.length + "</b> HTTP</span>";
    if (g.websocket.length > 0)
      html +=
        '<span class="route-stat"><b class="is-ws">' + g.websocket.length + "</b> WS</span>";
    if (g.sse.length > 0)
      html +=
        '<span class="route-stat"><b class="is-sse">' + g.sse.length + "</b> SSE</span>";
    html += "</div>";

    // 表格化：sticky 表头 + 行 hover + 方法徽标胶囊
    html += '<div class="route-group-body" style="display:none">';
    html +=
      '<table class="route-table"><thead><tr>' +
      '<th class="th-method">' +
      t("routes_method") +
      '</th><th>' +
      t("routes_path") +
      '</th><th class="th-action"></th>' +
      "</tr></thead><tbody>";

    g.http.forEach(function (r) {
      var path = r.paths[0] || "";
      r.methods.forEach(function (method, mi) {
        // 搜索过滤：命中路径或方法
        if (!_routeMatch(path) && !_routeMatch(method)) return;
        var mc = methodColor[method] || "method-get";
        html += '<tr class="route-row">';
        html +=
          '<td class="td-method"><span class="method-badge ' +
          mc +
          '">' +
          esc(method) +
          "</span></td>";
        html +=
          '<td class="td-path"><code class="route-path">' +
          esc(path) +
          "</code>" +
          (mi === 0 && r.url
            ? '<span class="route-url" title="' + esc(r.url) + '">' + esc(r.url) + "</span>"
            : "") +
          "</td>";
        html +=
          '<td class="td-action"><button class="btn btn-secondary btn-xs" onclick="openRouteTest(\'' +
          esc(method) +
          "','" +
          esc(path) +
          "')\">" +
          t("test") +
          "</button>" +
          '<button class="btn-icon" title="' + esc(t("route_copy_link")) + '" onclick="copyRouteLink(\'' + esc(method) + '\',\'' + esc(path) + '\')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:14px;height:14px"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg></button>' +
          "</td>";
        html += "</tr>";
      });
    });

    g.websocket.forEach(function (r) {
      if (!_routeMatch(r.path)) return;
      var authBadge = r.auth
        ? '<span class="route-flag">' + t("requires_auth") + "</span>"
        : "";
      html += '<tr class="route-row">';
      html +=
        '<td class="td-method"><span class="method-badge method-ws">WS</span></td>';
      html +=
        '<td class="td-path"><code class="route-path">' +
        esc(r.path) +
        "</code>" +
        authBadge +
        "</td>";
      html +=
        '<td class="td-action"><button class="btn-icon" title="' + esc(t("route_copy_link")) + '" onclick="copyRouteLink(\'WS\',\'' + esc(r.path) + '\')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:14px;height:14px"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg></button></td>';
      html += "</tr>";
    });

    g.sse.forEach(function (r) {
      if (!_routeMatch(r.path)) return;
      html += '<tr class="route-row">';
      html +=
        '<td class="td-method"><span class="method-badge method-sse">SSE</span></td>';
      html +=
        '<td class="td-path"><code class="route-path">' + esc(r.path) + "</code></td>";
      html +=
        '<td class="td-action"><button class="btn-icon" title="' + esc(t("route_copy_link")) + '" onclick="copyRouteLink(\'SSE\',\'' + esc(r.path) + '\')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:14px;height:14px"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg></button></td>';
      html += "</tr>";
    });

    html += "</tbody></table></div></div>";
  });

  var container = document.getElementById("routeModulesContainer");
  container.innerHTML =
    html ||
    '<div class="empty-state"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5"/><path d="M5 12l7-7 7 7"/></svg><p>' +
      t("no_data") +
      "</p></div>";
  _openRouteFromHash();
}

// 可分享深链：#route=<METHOD> <path>，打开即弹出该路由测试窗
export function copyRouteLink(method, path) {
  var url =
    location.origin +
    location.pathname +
    "#route=" +
    encodeURIComponent(method + " " + path);
  if (typeof _copyToClipboard === "function") {
    _copyToClipboard(url).then(
      function () { toast(t("route_link_copied"), "ok"); },
      function () { toast(t("copy_failed"), "er"); },
    );
  }
}

function _openRouteFromHash() {
  var m = location.hash.match(/^#route=(.+)$/);
  if (!m) return;
  var dec = decodeURIComponent(m[1]);
  var sp = dec.indexOf(" ");
  if (sp > 0) openRouteTest(dec.slice(0, sp), dec.slice(sp + 1));
}

export function toggleRouteGroup(hd) {
  var card = hd.parentElement;
  var body = card.querySelector(".route-group-body");
  var chevron = card.querySelector(".route-group-chevron");
  var hint = card.querySelector(".route-expand-hint");
  var collapsed = card.classList.contains("collapsed");

  if (collapsed) {
    body.style.display = "block";
    chevron.style.transform = "rotate(180deg)";
    card.classList.remove("collapsed");
    if (hint) hint.style.display = "none";
  } else {
    body.style.display = "none";
    chevron.style.transform = "rotate(0deg)";
    card.classList.add("collapsed");
    if (hint) hint.style.display = "";
  }
}

export function expandAllRouteGroups() {
  var cards = document.querySelectorAll(".route-group-card");
  cards.forEach(function (card) {
    card.classList.remove("collapsed");
    card.querySelector(".route-group-body").style.display = "block";
    card.querySelector(".route-group-chevron").style.transform =
      "rotate(180deg)";
    var hint = card.querySelector(".route-expand-hint");
    if (hint) hint.style.display = "none";
  });
}

export function collapseAllRouteGroups() {
  var cards = document.querySelectorAll(".route-group-card");
  cards.forEach(function (card) {
    card.classList.add("collapsed");
    card.querySelector(".route-group-body").style.display = "none";
    card.querySelector(".route-group-chevron").style.transform = "rotate(0deg)";
    var hint = card.querySelector(".route-expand-hint");
    if (hint) hint.style.display = "";
  });
}

export async function loadMessageStats() {
  const d = await api("/api/message-stats");
  if (!d) return;

  const typeStats = d.by_type || {};
  const platformStats = d.by_platform || {};
  const hourlyStats = d.hourly || {};
  const hasData =
    (d.total_events || 0) > 0 ||
    Object.keys(typeStats).length > 0 ||
    Object.keys(platformStats).length > 0 ||
    Object.keys(hourlyStats).length > 0;
  // 无数据时收起柱状与趋势，只留一条干净的空态
  var gridEl = document.getElementById("msgStatsGrid");
  var trendEl = document.getElementById("msgTrendBlock");
  var emptyEl = document.getElementById("msgStatsEmpty");
  if (gridEl) gridEl.style.display = hasData ? "" : "none";
  if (trendEl) trendEl.style.display = hasData ? "" : "none";
  if (emptyEl) emptyEl.style.display = hasData ? "none" : "";
  if (!hasData) return;

  // 消息类型分布
  var ti = 0;
  const typeHtml = Object.entries(typeStats)
    .map(([type, count]) => {
      const total = d.total_events || 1;
      const percent = ((count / total) * 100).toFixed(1);
      return (
        '<div class="stat-bar-chart">' +
        '<span class="stat-bar-label">' +
        esc(type) +
        "</span>" +
        '<div class="stat-bar-track"><div class="stat-bar-fill" style="width:' +
        percent +
        '%"></div></div>' +
        '<span class="stat-bar-value">' +
        count +
        "</span></div>"
      );
    })
    .join("");
  document.getElementById("msgTypeStats").innerHTML =
    typeHtml ||
    '<div style="color:var(--tx-s);font-size:13px">' + t("no_data") + "</div>";

  // 平台分布
  const platformHtml = Object.entries(platformStats)
    .map(([platform, count]) => {
      const total = d.total_events || 1;
      const percent = ((count / total) * 100).toFixed(1);
      return (
        '<div class="stat-bar-chart">' +
        '<span class="stat-bar-label">' +
        esc(platform) +
        "</span>" +
        '<div class="stat-bar-track"><div class="stat-bar-fill" style="width:' +
        percent +
        '%"></div></div>' +
        '<span class="stat-bar-value">' +
        count +
        "</span></div>"
      );
    })
    .join("");
  document.getElementById("msgPlatformStats").innerHTML =
    platformHtml ||
    '<div style="color:var(--tx-s);font-size:13px">' + t("no_data") + "</div>";

  // 每小时趋势（12h / 24h 可选窗口）
  const range = getMsgRange();
  const now = Date.now() / 1000;
  const bars = [];
  var maxCount = Math.max(...Object.values(hourlyStats), 1);

  for (let i = range - 1; i >= 0; i--) {
    const hourKey = Math.floor((now - i * 3600) / 3600) * 3600;
    const count = hourlyStats[hourKey] || 0;
    const height = maxCount > 0 ? Math.max((count / maxCount) * 100, 1) : 1;
    bars.push(
      '<div class="hourly-bar-wrap"><div class="hourly-bar" style="height:' +
        height +
        '%"></div></div>',
    );
  }

  // 相对时间刻度：跨午夜时绝对小时会倒序，改用相对刻度
  var midLabel = range === 12 ? "-6h" : "-12h";
  var startLabel = range === 12 ? "-12h" : "-24h";
  document.getElementById("msgHourlyTrend").innerHTML =
    '<div class="hourly-chart">' +
    bars.join("") +
    "</div>" +
    '<div class="hourly-labels"><span class="hourly-label">' +
    startLabel +
    '</span><span class="hourly-label">' +
    midLabel +
    '</span><span class="hourly-label">' +
    esc(t("msg_trend_now")) +
    "</span></div>";
  var trendLabel = document.getElementById("msgTrendLabel");
  if (trendLabel) {
    trendLabel.textContent = t(range === 12 ? "last_12h_trend" : "last_24h_trend");
  }
  var rangeSeg = document.getElementById("msgRangeSeg");
  if (rangeSeg) {
    rangeSeg.querySelectorAll("button").forEach(function (b) {
      b.classList.toggle("active", Number(b.dataset.range) === range);
    });
  }
}

// 趋势窗口：12h / 24h，localStorage 记忆
export function getMsgRange() {
  var v = parseInt(localStorage.getItem("ep_msg_range") || "24", 10);
  return v === 12 ? 12 : 24;
}

export function setMsgRange(n) {
  try {
    localStorage.setItem("ep_msg_range", String(n === 12 ? 12 : 24));
  } catch (e) {}
  loadMessageStats();
}

// ════════════════ 首页系统状态区（/api/health 健康行） ════════════════

var _lastStorageOk = null;

// 健康项 = 与指标格同语言的小格（label 上 / 状态值下），语义色仅用于状态字与异常点缀，
function _healthCell(name, ok, sub, err) {
  var okText = esc(t("health_ok"));
  var badText = esc(t("health_abnormal"));
  var stateVal = ok ? okText : badText;
  var titleAttr = err ? ' title="' + esc(err) + '"' : "";
  var subHtml = sub
    ? '<div class="perf-extra-label"' + titleAttr + ">" + esc(sub) + "</div>"
    : "";
  return (
    '<div class="perf-extra-cell health-cell' +
    (ok ? "" : " is-abnormal") +
    '">' +
    '<div class="perf-extra-label">' +
    esc(name) +
    "</div>" +
    '<div class="perf-extra-val health-state' +
    (ok ? " is-ok" : " is-warn") +
    '"' +
    titleAttr +
    ">" +
    stateVal +
    "</div>" +
    subHtml +
    "</div>"
  );
}

export async function loadHealthStatus() {
  const el = document.getElementById("dashHealthRows");
  if (!el) return;
  const d = await api("/api/health");
  if (!d || typeof d.storage === "undefined") {
    el.innerHTML =
      '<div class="empty-state"><p>' + esc(t("health_unknown")) + "</p></div>";
    _lastStorageOk = null;
    return;
  }

  // 断连检测：存储状态翻转时 toast（事件流同时经 WS 广播，桌面通知链路自动生效）
  if (_lastStorageOk === true && !d.storage) {
    toast(t("health_storage_lost"), "er");
  } else if (_lastStorageOk === false && d.storage) {
    toast(t("health_storage_recovered"), "ok");
  }
  _lastStorageOk = !!d.storage;

  const detail = d.detail || {};
  const storageDetail = detail.storage || {};

  var storageSub = storageDetail.backend || "";
  if (!d.storage && storageDetail.error) {
    storageSub = (storageSub ? storageSub + " · " : "") + storageDetail.error;
  }

  // 适配器/模块只显示正常与否
  el.innerHTML =
    _healthCell(t("health_storage"), d.storage, storageSub, storageDetail.error || "") +
    _healthCell(t("health_adapters"), d.adapters, "", "") +
    _healthCell(t("health_modules"), d.modules, "", "") +
    _healthCell(t("health_router"), d.router, "", "");
}

// ── refreshDashboard 包装链（首页性能环 / 消息统计 / 系统状态健康行）──
// 时序契约：main.js 在全部页面模块求值完成后，按 __namespaces 顺序
// Object.assign(window, ns) 挂载各页面导出，且 m_pages_dashboard 先于
export async function refreshDashboard() {
  await _dashboardRefresh();
  // 性能环 / 消息统计 / 健康行只属于仪表盘：其它页面或后台标签页不采
  var active = document.querySelector(".page.active");
  if (!active || active.id !== "p-dashboard") return;
  if (document.hidden) return;
  await loadPerformance();
  await loadMessageStats();
  await loadHealthStatus();
}

export function openRouteTest(method, fullPath) {
  _rtMethod = method;
  _rtFullPath = fullPath;
  const methodColor =
    {
      GET: "method-get",
      POST: "method-post",
      PUT: "method-put",
      DELETE: "method-delete",
      PATCH: "method-patch",
    }[method] || "method-get";
  const mb = document.getElementById("rtMethod");
  mb.textContent = method;
  mb.className = "method-badge " + methodColor;
  document.getElementById("rtPath").textContent = fullPath;
  document.getElementById("rtBodySection").style.display = [
    "POST",
    "PUT",
    "PATCH",
  ].includes(method)
    ? "block"
    : "none";
  document.getElementById("rtParams").innerHTML = "";
  // 路径占位符（{name}）预置为待填行：发送时替换进路径，不拼进 query
  (fullPath.match(/\{[^}/]+\}/g) || []).forEach(function (token) {
    addRouteParam(token.slice(1, -1), "");
  });
  document.getElementById("rtBody").value = "";
  document.getElementById("rtResponse").textContent = "";
  document.getElementById("rtResponseStatus").style.display = "none";
  document.getElementById("routeTestOverlay").style.display = "flex";
}

export function closeRouteTest() {
  document.getElementById("routeTestOverlay").style.display = "none";
}

// ── 路由导出（Markdown）：头部总导出（可勾选项目）+ 分组快捷导出 ──

function _routesCount(g) {
  return g.http.length + g.websocket.length + g.sse.length;
}

// 单项目 → Markdown 小节（方法 / 路径 / 备注）
function _groupToMd(ns, g, opts) {
  opts = opts || {};
  var head = ["方法", "路径"];
  if (opts.url) head.push("URL");
  head.push("备注");
  var lines = [
    "## " + ns,
    "",
    "| " + head.join(" | ") + " |",
    "| " + head.map(function () { return "---"; }).join(" | ") + " |",
  ];
  var n = 0;
  var match = function (p, m) {
    return !opts.search || _routeMatch(p) || _routeMatch(m || "");
  };
  var push = function (method, path, url, auth) {
    var row = [method, path];
    if (opts.url) row.push(url || "");
    row.push(opts.auth && auth ? t("requires_auth") : "");
    lines.push("| " + row.join(" | ") + " |");
    n++;
  };
  g.http.forEach(function (r) {
    var p = (r.paths && r.paths[0]) || "";
    (r.methods || []).forEach(function (m) {
      if (!match(p, m)) return;
      push(m, p, r.url, r.auth);
    });
  });
  g.websocket.forEach(function (r) {
    if (!match(r.path, "WS")) return;
    push("WS", r.path || "", r.url, r.auth);
  });
  g.sse.forEach(function (r) {
    if (!match(r.path, "SSE")) return;
    push("SSE", r.path || "", r.url, r.auth);
  });
  lines.push("");
  return { text: lines.join("\n"), n: n };
}

function _buildRoutesMd(selected, opts) {
  var groups = _routesGroups || {};
  var total = 0;
  var body = selected
    .filter(function (ns) { return groups[ns]; })
    .map(function (ns) {
      var r = _groupToMd(ns, groups[ns], opts);
      total += r.n;
      return r.text;
    })
    .join("\n");
  var now = new Date();
  var pad = function (x) { return (x < 10 ? "0" : "") + x; };
  var ts =
    now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate()) +
    " " + pad(now.getHours()) + ":" + pad(now.getMinutes());
  return (
    "# ErisPulse Dashboard · API 路由\n\n" +
    "> 导出时间：" + ts + " · " + selected.length + " 个项目 · " + total + " 条路由\n\n" +
    body
  );
}

function _downloadMd(filename, text) {
  var blob = new Blob([text], { type: "text/markdown;charset=utf-8" });
  var a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(function () {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 200);
}

// 头部总导出：弹项目勾选框，确认后生成
export function exportRoutesMd() {
  var groups = _routesGroups || {};
  var names = Object.keys(groups).filter(function (ns) {
    return _routesCount(groups[ns]);
  });
  if (!names.length) return;
  document.getElementById("routeExportList").innerHTML = names
    .map(function (ns) {
      return (
        '<label style="display:flex;align-items:center;gap:8px;padding:4px 2px">' +
        '<input type="checkbox" class="rt-exp-item" value="' + esc(ns) + '" checked/>' +
        "<span>" + esc(ns) + "（" + _routesCount(groups[ns]) + "）</span></label>"
      );
    })
    .join("");
  document.getElementById("routeExportOverlay").style.display = "flex";
}

export function closeRouteExport() {
  document.getElementById("routeExportOverlay").style.display = "none";
}

export function exportRoutesSelectAll(on) {
  document.querySelectorAll(".rt-exp-item").forEach(function (c) {
    c.checked = on;
  });
}

export function doExportRoutesMd() {
  var sel = Array.prototype.slice
    .call(document.querySelectorAll(".rt-exp-item:checked"))
    .map(function (c) { return c.value; });
  if (!sel.length) return;
  var opts = {
    url: !!(document.getElementById("rtExpUrl") || {}).checked,
    auth: !!(document.getElementById("rtExpAuth") || {}).checked,
    search: !!(document.getElementById("rtExpSearch") || {}).checked,
  };
  _downloadMd("dashboard-api-routes.md", _buildRoutesMd(sel, opts));
  closeRouteExport();
}

// 复制当前测试配置为 cURL 命令（token 以占位符表示，不落明文）
export function copyRouteCurl() {
  var params = [];
  document.querySelectorAll("#rtParams > div").forEach(function (row) {
    var k = row.querySelector(".rt-pk").value.trim();
    var v = row.querySelector(".rt-pv").value.trim();
    if (k) params.push(encodeURIComponent(k) + "=" + encodeURIComponent(v));
  });
  var url = location.origin + _rtFullPath + (params.length ? "?" + params.join("&") : "");
  var cmd = "curl -X " + _rtMethod + " '" + url + "'";
  cmd += " -H 'Authorization: Bearer <token>'";
  var body = ((document.getElementById("rtBody") || {}).value || "").trim();
  if (body && ["POST", "PUT", "PATCH"].indexOf(_rtMethod) >= 0) {
    cmd += " -H 'Content-Type: application/json' -d '" + body.replace(/'/g, "'\''") + "'";
  }
  if (typeof _copyToClipboard === "function") {
    _copyToClipboard(cmd).then(
      function () { toast(t("route_curl_copied"), "ok"); },
      function () { toast(t("copy_failed"), "er"); },
    );
  }
}

export function addRouteParam(k, v) {
  const c = document.getElementById("rtParams");
  const d = document.createElement("div");
  d.style.cssText = "display:flex;gap:6px;margin-bottom:4px";
  d.innerHTML =
    '<input class="rt-pk" style="flex:1;padding:4px 8px;border:1px solid var(--bd);border-radius:4px;font-size:12px;background:var(--bg-s);color:var(--tx-p)" placeholder="Key" value="' +
    esc(k || "") +
    '">' +
    '<input class="rt-pv" style="flex:2;padding:4px 8px;border:1px solid var(--bd);border-radius:4px;font-size:12px;background:var(--bg-s);color:var(--tx-p)" placeholder="Value" value="' +
    esc(v || "") +
    '">' +
    '<button class="btn-icon" onclick="this.parentElement.remove()" style="flex-shrink:0"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:14px;height:14px"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>';
  c.appendChild(d);
}

export async function sendRouteTest() {
  const params = [];
  document.querySelectorAll("#rtParams > div").forEach((row) => {
    const k = row.querySelector(".rt-pk").value.trim();
    const v = row.querySelector(".rt-pv").value.trim();
    if (k) params.push([k, v]);
  });
  // 路径参数替换：{name} → 对应行的值；缺值时不发送
  var path = _rtFullPath;
  var missing = [];
  var used = {};
  (path.match(/\{[^}/]+\}/g) || []).forEach(function (token) {
    var name = token.slice(1, -1);
    var hit = null;
    for (var i = 0; i < params.length; i++) {
      if (params[i][0] === name) {
        hit = params[i];
        break;
      }
    }
    if (!hit || !hit[1]) {
      missing.push(name);
      return;
    }
    used[name] = 1;
    path = path.split(token).join(encodeURIComponent(hit[1]));
  });
  if (missing.length) {
    toast(t("route_param_required").replace("{name}", missing[0]), "er");
    return;
  }
  var query = params
    .filter(function (p) {
      return !used[p[0]];
    })
    .map(function (p) {
      return encodeURIComponent(p[0]) + "=" + encodeURIComponent(p[1]);
    });
  const qs = query.length ? "?" + query.join("&") : "";
  const url = path + qs;
  const tk = localStorage.getItem(TK);
  const headers = { Authorization: "Bearer " + tk };
  const bodyArea = document.getElementById("rtBody");
  const hasBody =
    ["POST", "PUT", "PATCH"].includes(_rtMethod) && bodyArea.value.trim();
  if (hasBody) headers["Content-Type"] = "application/json";
  var rtBtn = document.querySelector('[onclick*="sendRouteTest"]');
  if (rtBtn && rtBtn.dataset.testing === "1") return;
  if (rtBtn) { rtBtn.dataset.testing = "1"; rtBtn.disabled = true; rtBtn.style.opacity = ".55"; }
  document.getElementById("rtResponse").textContent = t("loading");
  document.getElementById("rtResponseStatus").style.display = "none";
  try {
    const opts = { method: _rtMethod, headers };
    if (hasBody) opts.body = bodyArea.value.trim();
    const resp = await fetch(url, opts);
    const statusEl = document.getElementById("rtResponseStatus");
    const isOk = resp.status >= 200 && resp.status < 300;
    statusEl.innerHTML =
      '<span class="chip ' +
      (isOk ? "chip-ok" : "chip-er") +
      '">' +
      resp.status +
      " " +
      esc(resp.statusText) +
      "</span>";
    statusEl.style.display = "block";
    const ct = resp.headers.get("content-type") || "";
    let text;
    if (ct.includes("json")) {
      const json = await resp.json();
      text = JSON.stringify(json, null, 2);
    } else {
      text = await resp.text();
      try {
        text = JSON.stringify(JSON.parse(text), null, 2);
      } catch (e) {}
    }
    document.getElementById("rtResponse").textContent = text;
  } catch (e) {
    document.getElementById("rtResponse").textContent = "Error: " + e.message;
  } finally {
    if (rtBtn) { rtBtn.dataset.testing = ""; rtBtn.disabled = false; rtBtn.style.opacity = ""; }
  }
}

