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
    html +=
      '<span class="chip chip-sc" style="margin:0">' +
      t("routes_n").replace("{n}", totalRoutes) +
      "</span>";
    if (g.http.length > 0)
      html +=
        '<span class="chip chip-pr" style="margin:0">' +
        g.http.length +
        " HTTP</span>";
    if (g.websocket.length > 0)
      html +=
        '<span class="chip chip-sc" style="margin:0">' +
        g.websocket.length +
        " WS</span>";
    if (g.sse.length > 0)
      html +=
        '<span class="chip chip-ok" style="margin:0">' +
        g.sse.length +
        " SSE</span>";
    html +=
      '<button class="btn-icon" style="margin-left:auto" data-ns="' +
      esc(mod) +
      '" onclick="event.stopPropagation();exportRouteGroupMd(this.dataset.ns)" title="Markdown">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:14px;height:14px"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg></button>';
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
          "</button></td>";
        html += "</tr>";
      });
    });

    g.websocket.forEach(function (r) {
      if (!_routeMatch(r.path)) return;
      var authBadge = r.auth
        ? '<span class="chip chip-wr">' + t("requires_auth") + "</span>"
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
      html += '<td class="td-action"></td>';
      html += "</tr>";
    });

    g.sse.forEach(function (r) {
      if (!_routeMatch(r.path)) return;
      html += '<tr class="route-row">';
      html +=
        '<td class="td-method"><span class="method-badge method-sse">SSE</span></td>';
      html +=
        '<td class="td-path"><code class="route-path">' + esc(r.path) + "</code></td>";
      html += '<td class="td-action"></td>';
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

  // 消息类型分布
  const typeStats = d.by_type || {};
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
  const platformStats = d.by_platform || {};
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

  // 每小时趋势（最近24小时）
  const hourlyStats = d.hourly || {};
  const now = Date.now() / 1000;
  const bars = [];
  var maxCount = Math.max(...Object.values(hourlyStats), 1);

  for (let i = 23; i >= 0; i--) {
    const hourKey = Math.floor((now - i * 3600) / 3600) * 3600;
    const count = hourlyStats[hourKey] || 0;
    const height = maxCount > 0 ? Math.max((count / maxCount) * 100, 1) : 1;
    bars.push(
      '<div class="hourly-bar-wrap"><div class="hourly-bar" style="height:' +
        height +
        '%"></div></div>',
    );
  }

  // 只显示首尾和中间时间
  const firstHour = new Date((now - 23 * 3600) * 1000).getHours();
  const midHour = new Date((now - 12 * 3600) * 1000).getHours();
  const lastHour = new Date(now * 1000).getHours();

  document.getElementById("msgHourlyTrend").innerHTML =
    '<div class="hourly-chart">' +
    bars.join("") +
    "</div>" +
    '<div class="hourly-labels"><span class="hourly-label">' +
    firstHour +
    ':00</span><span class="hourly-label">' +
    midHour +
    ':00</span><span class="hourly-label">' +
    lastHour +
    ":00</span></div>";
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
function _groupToMd(ns, g) {
  var lines = ["## " + ns, "", "| 方法 | 路径 | 备注 |", "| --- | --- | --- |"];
  g.http.forEach(function (r) {
    var p = (r.paths && r.paths[0]) || "";
    (r.methods || []).forEach(function (m) {
      lines.push("| " + m + " | " + p + " | |");
    });
  });
  g.websocket.forEach(function (r) {
    lines.push("| WS | " + (r.path || "") + " | " + (r.auth ? t("requires_auth") : "") + " |");
  });
  g.sse.forEach(function (r) {
    lines.push("| SSE | " + (r.path || "") + " | |");
  });
  lines.push("");
  return lines.join("\n");
}

function _buildRoutesMd(selected) {
  var groups = _routesGroups || {};
  var total = 0;
  var body = selected
    .filter(function (ns) { return groups[ns]; })
    .map(function (ns) {
      total += _routesCount(groups[ns]);
      return _groupToMd(ns, groups[ns]);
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
  _downloadMd("dashboard-api-routes.md", _buildRoutesMd(sel));
  closeRouteExport();
}

// 分组头快捷导出：仅该项目
export function exportRouteGroupMd(ns) {
  var g = (_routesGroups || {})[ns];
  if (!g) return;
  _downloadMd("api-routes-" + ns + ".md", _buildRoutesMd([ns]));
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
    if (k) params.push(encodeURIComponent(k) + "=" + encodeURIComponent(v));
  });
  const qs = params.length ? "?" + params.join("&") : "";
  const url = _rtFullPath + qs;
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

