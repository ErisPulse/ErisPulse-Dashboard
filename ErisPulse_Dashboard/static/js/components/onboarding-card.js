// ErisPulse Dashboard – components/onboarding-card
// 首页"快速开始"引导清单：安装适配器 → 配置账户 → 连接成功；
// 状态由 /api/status 的 adapters/bots 实时驱动；全部完成时先道声恭喜再收尾；
// 关闭支持 4 秒撤销（toastUndo），防误触永久隐藏

var ONBOARDING_KEY = "ep_onboarding_done";
var _onbLastAdapters = null;

var ONBOARDING_CHECK_SVG =
  '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
var ONBOARDING_PLUS_SVG =
  '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>';
var ONBOARDING_UNDO_SVG =
  '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>';
var ONBOARDING_CLOSE_SVG =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';

export function isOnboardingDismissed() {
  try {
    return localStorage.getItem(ONBOARDING_KEY) === "1";
  } catch (e) {
    return false;
  }
}

export function dismissOnboarding() {
  try {
    localStorage.setItem(ONBOARDING_KEY, "1");
  } catch (e) {}
  var el = document.getElementById("onboardingCard");
  if (el) el.innerHTML = "";
}

// 关闭后给 4 秒撤销窗口，误触不至于永久失去引导
export function dismissOnboardingWithUndo() {
  dismissOnboarding();
  toastUndo(t("onboarding_hidden"), function () {
    try {
      localStorage.removeItem(ONBOARDING_KEY);
    } catch (e) {}
    updateOnboardingCard(_onbLastAdapters || {});
  });
}

// 可选步骤的完成状态存 localStorage（用户跳过的检查项不再反复出现）
var ONB_SKIP_KEY = "ep_onboarding_optional_done";

function _onbOptionalDone() {
  try {
    return JSON.parse(localStorage.getItem(ONB_SKIP_KEY) || "{}") || {};
  } catch (e) {
    return {};
  }
}

function _onbMarkOptionalDone(key, done) {
  var state = _onbOptionalDone();
  if (done) state[key] = 1;
  else delete state[key];
  try {
    localStorage.setItem(ONB_SKIP_KEY, JSON.stringify(state));
  } catch (e) {}
}

// adapters: refreshDashboard 中取到的 /api/status adapters 对象
export function updateOnboardingCard(adapters) {
  _onbLastAdapters = adapters || {};
  var host = document.getElementById("onboardingCard");
  if (!host) return;
  if (isOnboardingDismissed()) {
    host.innerHTML = "";
    return;
  }
  var list = Object.keys(adapters || {}).map(function (k) {
    return adapters[k];
  });
  var hasAdapter = list.length > 0;
  var hasAccount = list.some(function (a) {
    return Object.keys(a.bots || {}).length > 0;
  });
  var hasOnline = list.some(function (a) {
    return Object.keys(a.bots || {}).some(function (b) {
      return (a.bots[b] || {}).status === "online";
    });
  });
  // 配置完整度（/api/status 的 adapter_config_status；旧后端无此数据视为完成）
  var cfgStatus = window._adapterConfigStatus || {};
  var needCfg = Object.keys(cfgStatus).filter(function (p) {
    return cfgStatus[p] === "unconfigured" || cfgStatus[p] === "incomplete";
  });
  var cfgDone = hasAdapter ? needCfg.length === 0 : true;
  var optDone = _onbOptionalDone();
  // 可选步骤状态来源：主人数量由权限页回写（ep_master_onboard_done）；
  // 镜像由首次设置 / 商店写入（ep_default_mirror）；备份看自动备份的现有文件
  var hasMaster = (window._masterEntries || []).length > 0 ||
    (function () {
      try { return localStorage.getItem("ep_master_onboard_done") === "1"; } catch (e) { return false; }
    })();
  var hasMirror = !!optDone.mirror ||
    (function () { try { return !!localStorage.getItem("ep_default_mirror"); } catch (e) { return false; } })();
  var hasBackup = !!((window._autoBackupState || {}).files || []).length;

  var core = [
    { done: hasAdapter, label: t("onboarding_step1"), page: "store" },
    {
      done: hasAccount,
      // 还没装适配器时"去配置"只会看到空页，不显示 CTA
      label: t("onboarding_step2"),
      cta: hasAdapter ? t("goto_config") : "",
      page: "adapter",
    },
  ];
  if (hasAdapter) {
    core.push({
      done: cfgDone,
      label: needCfg.length
        ? t("onboarding_step_cfg").replace("{n}", String(needCfg.length))
        : t("onboarding_step_cfg"),
      page: "adapter",
    });
  }
  core.push({ done: hasOnline, label: t("onboarding_step3"), page: "" });

  // 可选步骤：机器人上线后才出现，完成或跳过即从卡上消失
  var optional = hasOnline
    ? [
        { key: "master", done: hasMaster, label: t("onboarding_step_master"), cta: t("onboarding_goto_master"), page: "master", optional: true },
        { key: "mirror", done: hasMirror, label: t("onboarding_step_mirror"), cta: t("onboarding_goto_mirror"), page: "store", optional: true },
        { key: "backup", done: hasBackup, label: t("onboarding_step_backup"), cta: t("onboarding_goto_backup"), page: "config", optional: true },
      ]
    : [];
  var steps = core.concat(optional);

  var remaining = steps.filter(function (s) {
    return !s.done;
  }).length;
  if (!remaining) {
    // 引导"毕业"：如果卡片正展示着，先道一声恭喜再收尾；持久化隐藏，之后不再出现
    if (host.querySelector(".onboarding-card"))
      toast(t("onboarding_congrats"), "ok");
    dismissOnboarding();
    return;
  }

  // 主 CTA：第一个未完成且可跳转的步骤，收敛到卡底单一按钮（替代行内散落小按钮）
  var firstTodo = null;
  for (var i = 0; i < steps.length; i++) {
    if (!steps[i].done && steps[i].cta) {
      firstTodo = steps[i];
      break;
    }
  }
  var stepsHtml = steps
    .map(function (s, i) {
      var check = s.done
        ? ONBOARDING_CHECK_SVG
        : s.optional
          ? ONBOARDING_PLUS_SVG
          : i + 1;
      return (
        '<div class="onboarding-step' +
        (s.done ? " done" : "") +
        '">' +
        '<span class="onboarding-check">' +
        check +
        "</span>" +
        '<span class="onboarding-step-label">' +
        esc(s.label) +
        "</span>" +
        (s.done && s.optional
          ? '<button class="onboarding-undo" data-opt="' + s.key + '" title="' + esc(t("onboarding_undo_optional")) + '">' + ONBOARDING_UNDO_SVG + "</button>"
          : "") +
        "</div>"
      );
    })
    .join("");
  var footHtml =
    '<div class="onboarding-foot">' +
    '<span class="onboarding-progress">' +
    esc(t("onboarding_progress").replace("{n}", remaining)) +
    "</span>" +
    (firstTodo
      ? '<button class="btn btn-primary btn-sm" onclick="' +
        "go('" + firstTodo.page + "')" +
        '">' +
        esc(firstTodo.cta) +
        "</button>"
      : "") +
    "</div>";

  host.innerHTML =
    '<div class="onboarding-card">' +
    '<div class="onboarding-head">' +
    '<div class="onboarding-head-texts">' +
    '<span class="onboarding-title">' +
    esc(t("onboarding_title")) +
    '</span><span class="onboarding-sub">' +
    esc(t("onboarding_subtitle")) +
    "</span>" +
    "</div>" +
    '<button class="btn-icon onboarding-close" data-i18n-title="onboarding_never" title="' +
    esc(t("onboarding_never")) +
    '" onclick="dismissOnboardingWithUndo()">' +
    ONBOARDING_CLOSE_SVG +
    "</button>" +
    "</div>" +
    '<div class="onboarding-steps">' +
    stepsHtml +
    "</div>" +
    footHtml +
    "</div>";

  // 可选步骤完成后的「撤销标记」：点一下恢复未完成态
  host.querySelectorAll(".onboarding-undo").forEach(function (btn) {
    btn.onclick = function () {
      _onbMarkOptionalDone(btn.getAttribute("data-opt"), false);
      if (btn.getAttribute("data-opt") === "master") {
        try {
          localStorage.setItem("ep_master_onboard_done", "0");
        } catch (e) {}
      }
      updateOnboardingCard(_onbLastAdapters || {});
    };
  });
}

// 「完成适配器配置」CTA：直达第一个未配置/不完整适配器的配置表单
export function gotoOnboardingConfig() {
  var cfgStatus = window._adapterConfigStatus || {};
  var need = Object.keys(cfgStatus).filter(function (p) {
    return cfgStatus[p] === "unconfigured" || cfgStatus[p] === "incomplete";
  });
  if (need.length && typeof gotoComponentConfig === "function") {
    gotoComponentConfig("adapter", need[0]);
    return;
  }
  go("adapter");
}
