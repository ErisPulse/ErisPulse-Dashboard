// ErisPulse Dashboard – core/ws

import { promptDashboardRefresh } from "../components/update-hint.js";

// 是否为 Dashboard 自身的包名
function isDashboardPkg(s) {
  return /erispulse[-_]dashboard/i.test(s || "");
}
// 是否为框架自身的包名（erispulse，精确匹配，不含 dashboard 等衍生包）
function isFrameworkPkg(s) {
  var v = (s || "").trim().toLowerCase();
  return v === "erispulse" || v.indexOf("erispulse==") === 0;
}
// 框架更新意图（doFrameworkUpdate 发起时落盘）：安装中刷新页面会丢掉
// 内存里的 _installTaskIds 映射，靠它仍能在 success 时辨认框架更新
function getFwUpdateIntent(taskId) {
  try {
    var raw = localStorage.getItem("ep_fw_task");
    if (!raw) return null;
    var intent = JSON.parse(raw);
    if (!intent || !intent.task_id) return null;
    if (taskId && intent.task_id !== taskId) return null;
    return intent;
  } catch (e) {
    return null;
  }
}

function clearFwUpdateIntent() {
  try {
    localStorage.removeItem("ep_fw_task");
  } catch (e) {}
}
// promptDashboardRefresh：实现见 components/update-hint.js（升级确认流共用）
// requestDashboardReload：同为 update-hint.js 导出（按钮点击入口，经 window 挂载共用）

export function wsConnect() {
  if (ws) {
    ws.onclose = null;
    ws.onerror = null;
    try {
      ws.close();
    } catch (e) {}
    ws = null;
  }
  var u;
  if (currentNode === "local") {
    const p = location.protocol === "https:" ? "wss:" : "ws:";
    u =
      p +
      "//" +
      location.host +
      API +
      "/ws?token=" +
      encodeURIComponent(localStorage.getItem(TK) || "");
  } else {
    var info = nodeRuntimeInfo[currentNode] || {};
    var nodeUrl = info.url || "";
    if (!nodeUrl) {
      connStateChange(0, false);
      return;
    }
    var wsProto = nodeUrl.startsWith("https") ? "wss:" : "ws:";
    var wsHost = nodeUrl.replace(/^https?:\/\//, "");
    u =
      wsProto +
      "//" +
      wsHost +
      "/Dashboard/ws?token=" +
      encodeURIComponent(info.token || "");
  }
  ws = new WebSocket(u);
  _wsMeta.url = u;
  ws.onopen = () => {
    _wsMeta.connectedAt = Date.now();
    connStateChange(1, true);
    // 框架硬重启后的首次回连：强刷加载新版前端（标记由 update-hint 写入）
    try {
      if (sessionStorage.getItem("ep_fw_restarting")) {
        sessionStorage.removeItem("ep_fw_restarting");
        location.reload();
        return;
      }
    } catch (e) {}
  };
  ws.onclose = () => {
    if (_wsMeta.connectedAt) _wsMeta.reconnects++;
    _wsMeta.connectedAt = 0;
    connStateChange(0, true);
    setTimeout(wsConnect, 3000);
  };
  ws.onerror = () => ws.close();
  ws.onmessage = (e) => {
    try {
      const m = JSON.parse(e.data);
      wsLogPush(m.type, e.data);
      if (m.type === "event") {
        _wsMeta.events++;
        allEvents.push(m.data);
        _totalEventCount++;
        if (typeof window._trWsEvent === "function") window._trWsEvent(m.data);
        if (typeof window._botsWsEvent === "function") window._botsWsEvent(m.data);
        if (allEvents.length > 500) allEvents.shift();
        const sv = document.getElementById("statGrid");
        const statCards = sv?.querySelectorAll(".stat-val");
        if (statCards && statCards[3]) {
          if (window.EP && EP.countUp) EP.countUp(statCards[3], _totalEventCount);
          else statCards[3].textContent = _totalEventCount;
          if (window.EP && EP._statPrev && EP._statPrev.statGrid)
            EP._statPrev.statGrid[3] = _totalEventCount;
        }
        if (document.querySelector(".page.active")?.id === "p-dashboard") {
          const dh = document.getElementById("dashEvents");
          const em = dh?.querySelector(".empty-state");
          if (em) em.remove();
          if (dh) prependEventHtml(dh, m.data);
          while (dh && dh.children.length > 20) dh.removeChild(dh.lastChild);
        }
        if (
          document.querySelector(".page.active")?.id === "p-event-stream" &&
          _eventStreamLive
        ) {
          _wsEventBuffer.push(m.data);
          if (!_wsFlushTimer) {
            _wsFlushTimer = setTimeout(() => {
              _wsFlushTimer = null;
              _flushEventStream();
            }, 500);
          }
        }
      } else if (m.type === "install_progress") {
        const pkg =
          _installTaskIds.get(m.task_id) ||
          (m.packages ? m.packages.join(", ") : "") ||
          (_tasks.find((t) => t.id === m.task_id) || {}).name ||
          "";
        if (m.status === "running") {
          // 心跳消息不带 output：undefined 让 addOrUpdateTask 保留已有输出
          addOrUpdateTask(
            m.task_id,
            pkg,
            "running",
            m.output && m.output.length ? m.output : undefined,
          );
        } else if (m.status === "success") {
          _installTaskIds.delete(m.task_id);
          addOrUpdateTask(m.task_id, pkg, "success", m.output || []);
          // 升级的是 Dashboard 自身：后端即将自重载，前端随后强制刷新拿到新资源
          if (
            isDashboardPkg(pkg) ||
            (m.packages || []).some((p) => isDashboardPkg(p))
          ) {
            promptDashboardRefresh();
          } else if (
            isFrameworkPkg(pkg) ||
            (m.packages || []).some((p) => isFrameworkPkg(p))
          ) {
            // 升级的是框架：新代码需重启才能生效，给出重启引导
            var fwSpec =
              (m.packages || []).find((p) => isFrameworkPkg(p)) || pkg;
            clearFwUpdateIntent();
            onFrameworkUpdateSuccess(fwSpec.split("==")[1] || "");
          } else if (getFwUpdateIntent(m.task_id)) {
            var fwIntent = getFwUpdateIntent(m.task_id);
            clearFwUpdateIntent();
            onFrameworkUpdateSuccess(fwIntent.version || "");
          } else {
            loadModules();
            loadPackages(true);
            loadStore(true);
            checkPkgUpdateBadge(true);
            // 驱动/CLI 包安装成功：按类型弹配置引导（模块/适配器走 module_changed）
            if (typeof queuePkgInstallGuide === "function") {
              queuePkgInstallGuide(
                m.packages && m.packages.length ? m.packages : [pkg],
              );
            }
          }
        } else if (m.status === "error") {
          _installTaskIds.delete(m.task_id);
          if (typeof clearStoreBusy === "function") clearStoreBusy();
          if (getFwUpdateIntent(m.task_id)) clearFwUpdateIntent();
          addOrUpdateTask(
            m.task_id,
            pkg,
            "error",
            m.output || [],
            m.message || t("install_failed"),
          );
        }
      } else if (m.type === "module_changed") {
        if (m.data && m.data.action === "installed") {
          toast(m.data.name + ": " + t("module_loaded_dynamic"), "ok");
          // 活动中心：安装完成落一条成功记录
          addOrUpdateTask(
            "mod:installed:" + m.data.name,
            m.data.name + " · " + t("module_loaded_dynamic"),
            "success",
            [],
          );
          // 新装模块若声明了配置，稍后聚合弹窗引导配置
          queueInstallGuide(m.data.name, "module");
        }
        if (m.data && m.data.action === "installed_adapter") {
          // 新适配器注册并启动完成：有配置则弹窗引导，无配置补安装成功 toast
          queueInstallGuide(m.data.name, "adapter");
          addOrUpdateTask(
            "mod:adapter:" + m.data.name,
            m.data.name + " · " + t("module_loaded_dynamic"),
            "success",
            [],
          );
        }
        if (m.data && m.data.action === "upgraded") {
          toast(t("pkg_upgrade_success"), "ok");
          addOrUpdateTask(
            "mod:upgraded",
            t("pkg_upgrade_success"),
            "success",
            [],
          );
          loadPackages(true);
          checkPkgUpdateBadge(true);
        }
        loadModules();
      } else if (m.type === "dashboard_reloaded") {
        // 用户确认触发的重载完成：直接强刷拿到新版（意图已在标记里确认过）
        var userInitiated = false;
        try {
          userInitiated = sessionStorage.getItem("ep_dash_reloading") === "1";
          sessionStorage.removeItem("ep_dash_reloading");
        } catch (e) {}
        if (userInitiated) {
          try { sessionStorage.setItem("ep_dash_updated", "1"); } catch (e) {}
          clearUpdateHint();
          location.href =
            location.pathname + "?_r=" + Date.now() + (location.hash || "");
        } else {
          promptDashboardRefresh();
        }
      } else if (m.type === "modules_hot_reloaded") {
        // 升级后的自动热重载结果：成功项轻提示；失败项醒目提示需重启框架
        var hr = m.data || {};
        var okNames = (hr.reloaded || []).join("、");
        var badNames = (hr.failed || []).join("、");
        if (okNames) toast(t("modules_hot_reloaded_ok").replace("{n}", okNames), "ok");
        if (badNames)
          toast(
            t("modules_hot_reloaded_failed").replace("{n}", badNames),
            "er",
          );
      } else if (m.type === "ping") {
        ws.send(JSON.stringify({ type: "pong" }));
      } else if (m.type === "views_changed") {
        if (m.data && m.data.action === "unregister" && m.data.id) {
          _removeModuleView(m.data.id);
        } else {
          loadModuleViews();
        }
      } else if (m.type === "appearance_changed") {
        loadGlobalAppearance();
      } else if (m.type === "cert_files_changed") {
        // SSL 管理已随安全页移除；保留分支避免旧后端消息导致未处理告警
      } else if (m.type === "config_updated") {
        // 配置文件被外部（编辑器/其他进程）修改
        toast(t("config_changed_externally"), "");
        const fwBody = document.getElementById("fwConfigBody");
        if (
          fwBody &&
          document.querySelector("#p-settings.page.active") &&
          typeof loadFrameworkConfig === "function"
        ) {
          loadFrameworkConfig();
        }
      } else if (m.type === "log_entry") {
        _onWebSocketLog(m.data);
      }
    } catch (err) {}
  };
}

export function loadAll() {
  initMirrorSelects();
  // SDK 能力表（前端按能力显隐/降级的统一数据源）
  api("/api/capabilities")
    .then(function (c) {
      window.CAPS = (c && c.capabilities) || {};
    })
    .catch(function () {});
  loadGlobalAppearance();
  initHeaderStatusIcon();
  applySettingDensity(getDensity());
  initCustomCss();
  _applyEditorOptions();
  preloadModuleAssets();
  document.body.classList.toggle("privacy-on", getPrivacyMode());
  // 登录只加载首屏（仪表盘状态 + 事件卡）与全局性数据；
  // 各页面数据由路由 loaders 在首次进入时拉取
  // 默认页为 dashboard 时 applyDefaultPageOnLogin 不走 go()，首屏数据在此直取
  window.refreshDashboard();
  loadPerformance();
  loadEvents();
  loadModuleViews();
  restartRefreshTimer();
  // 更新检查（PyPI 网络请求，冷缓存可达数十秒）延迟 3s
  // 受设置"自动检查更新"开关控制
  setTimeout(function () {
    if (getSetting("auto_check_updates", "1") !== "1") return;
    checkFwUpdateBadge();
    checkPkgUpdateBadge();
  }, 3000);
}

