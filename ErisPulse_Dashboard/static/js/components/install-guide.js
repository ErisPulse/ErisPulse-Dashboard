// ErisPulse Dashboard – components/install-guide
// 安装完成后的配置引导：聚合新装的适配器/模块/驱动/CLI，弹窗询问是否立即配置；
// 同时提供 gotoComponentConfig 供模块管理页"去配置"按钮复用（跨页预选跳转）。
// 驱动 → 配置管理页驱动 tab 对应类目；CLI → 配置管理页 CLI tab；
// 模块/适配器 → 组件配置页对应 tab。

import { ensureStoreIndex } from "../core/api.js";

var IG_DEBOUNCE_MS = 2000;
var _igQueue = [];
var _igTimer = null;

// ws 收到安装广播后调用：kind "adapter" | "module" | "driver" | "cli"
export function queueInstallGuide(name, kind) {
  if (!name || !authed) return;
  var key = kind + ":" + name;
  for (var i = 0; i < _igQueue.length; i++) if (_igQueue[i].key === key) return;
  _igQueue.push({ key: key, name: name, kind: kind });
  if (_igTimer) clearTimeout(_igTimer);
  _igTimer = setTimeout(_flushInstallGuide, IG_DEBOUNCE_MS);
}

// pip 安装成功（store.js / packages.js 共用 ws install_progress 通道）后按包类型
// 引导：驱动/CLI 查商店索引与已装包类型标志；模块/适配器走 module_changed 广播
export async function queuePkgInstallGuide(pkgs) {
  if (!authed || !pkgs || !pkgs.length) return;
  var idx = await ensureStoreIndex();
  var installed = null;
  for (var i = 0; i < pkgs.length; i++) {
    var pkg = String(pkgs[i] || "").split("==")[0].trim();
    if (!pkg) continue;
    var kind = _storePkgKind(idx, pkg);
    if (!kind) {
      if (!installed) installed = await api("/api/packages");
      var lower = pkg.toLowerCase();
      var p = ((installed && installed.packages) || []).find(function (x) {
        return String(x.name || "").toLowerCase() === lower;
      });
      if (p && p.is_driver) kind = "driver";
      else if (p && p.is_cli) kind = "cli";
    }
    if (kind === "driver" || kind === "cli") queueInstallGuide(pkg, kind);
  }
}

function _storePkgKind(idx, pkg) {
  if (!idx) return "";
  var lower = pkg.toLowerCase();
  var containers = [
    ["drivers", "driver"],
    ["clis", "cli"],
  ];
  for (var i = 0; i < containers.length; i++) {
    var group = idx[containers[i][0]] || {};
    for (var k in group) {
      if (String(group[k].package || "").toLowerCase() === lower) {
        return containers[i][1];
      }
    }
  }
  return "";
}

async function _flushInstallGuide() {
  _igTimer = null;
  var pending = _igQueue.splice(0, _igQueue.length);
  if (!pending.length) return;

  // 适配器/模块逐个检查是否声明了配置（ConfigClass / AccountConfigClass）；
  // 驱动/CLI 安装即引导（驱动表单按注册表渲染，CLI 为只读命令清单）
  var configurable = [];
  for (var i = 0; i < pending.length; i++) {
    var it = pending[i];
    if (it.kind === "driver" || it.kind === "cli") {
      configurable.push(it);
      continue;
    }
    var ok = false;
    if (it.kind === "adapter") {
      var d = await api(
        "/api/adapter/" + encodeURIComponent(it.name) + "/config",
      );
      ok = !!(d && !d.error && (d.has_config || d.has_accounts));
    } else {
      var d2 = await api(
        "/api/module/" + encodeURIComponent(it.name) + "/config",
      );
      ok = !!(d2 && !d2.error && d2.has_config);
    }
    if (ok) {
      configurable.push(it);
    } else if (it.kind === "adapter") {
      // 无配置项时补一条 toast
      toast(t("adapter_installed_toast").replace("{name}", it.name), "ok");
    }
    // 无配置的模块：ws.js 已 toast 动态加载提示
  }
  if (!configurable.length) return;

  var title = t("install_guide_title");
  var text;
  if (configurable.length === 1) {
    var only = configurable[0];
    if (only.kind === "driver") {
      title = t("install_drv_title");
      text = t("install_drv_text").replace("{pkg}", esc(only.name));
    } else if (only.kind === "cli") {
      title = t("install_cli_title");
      text = t("install_cli_text").replace("{pkg}", esc(only.name));
    } else {
      text = t("install_guide_single").replace("{name}", esc(only.name));
    }
  } else {
    // 分隔符按语言习惯：中日文用顿号，其余用逗号
    var igLang = localStorage.getItem("ep_lang") || "zh";
    var joiner = igLang === "en" || igLang === "ru" ? ", " : "、";
    var names = configurable
      .map(function (c) {
        return "<strong>" + esc(c.name) + "</strong>";
      })
      .join(joiner);
    text = t("install_guide_multi") + "<br>" + names;
  }
  var actions = [{ label: t("install_guide_later"), value: null }];
  configurable.forEach(function (c, idx) {
    var label =
      c.kind === "driver" || c.kind === "cli"
        ? t("install_goto_config")
        : t("install_guide_config_btn").replace("{name}", c.name);
    actions.push({ label: label, value: idx, primary: idx === 0 });
  });
  var pick = await showModal(title, text, actions);
  if (pick == null) {
    toast(t("install_guide_later_hint"), "");
    return;
  }
  var target = configurable[pick];
  if (!target) return;
  if (target.kind === "driver") _gotoDriverByPackage(target.name);
  else if (target.kind === "cli") gotoCliConfig();
  else gotoComponentConfig(target.kind, target.name);
}

// 驱动包名 → 注册表类目/注册名（/api/drivers 会重扫入口点，新装驱动即可命中）；
// 未命中时回退 storage 类目
async function _gotoDriverByPackage(pkg) {
  var cat = "storage";
  var name = "";
  var d = await api("/api/drivers");
  if (d && d.categories) {
    var lower = String(pkg).toLowerCase();
    for (var c in d.categories) {
      var drv = (d.categories[c].drivers || []).find(function (x) {
        return String(x.package || "").toLowerCase() === lower;
      });
      if (drv) {
        cat = c;
        name = drv.name;
        break;
      }
    }
  }
  gotoDriverConfig(cat, name);
}

// 预选并跳转到组件配置页（安装引导与模块管理页"去配置"共用入口）
export function gotoComponentConfig(kind, name) {
  if (!authed) return showLogin();
  _igQueue = _igQueue.filter(function (q) {
    return !(q.kind === kind && q.name === name);
  });
  if (kind === "module") _moduleConfigCurrent = name;
  else _adapterConfigCurrent = name;
  go("adapter");
  var btn = document.querySelector(
    '[data-tab="' + (kind === "module" ? "cfg-module" : "cfg-adapter") + '"]',
  );
  if (btn) btn.click();
}