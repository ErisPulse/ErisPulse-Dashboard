import { friendlyError } from "../core/utils.js";
import { openAccountWizard } from "../components/account-wizard.js";
import {
  renderSchemaFields as renderAdapterSchemaFields,
  renderSchemaField as renderAdapterConfigField,
} from "../components/schema-form.js";
// ErisPulse Dashboard – pages/component-config

// ── 未保存修改跟踪 ──
// [data-ackey] 控件输入/变更即记入脏 key；各保存点按前缀清除；router.go 借此拦截意外丢失
document.addEventListener("input", _cfgMarkDirty);
document.addEventListener("change", _cfgMarkDirty);

function _cfgMarkDirty(e) {
  var el = e.target;
  if (!el || !el.matches || !el.matches("[data-ackey]")) return;
  var key = el.dataset && el.dataset.ackey;
  if (!key) return;
  _cfgDirtyKeys.add(key);
  _cfgUpdateSaveDot();
}

function _cfgClearDirtyPrefix(prefix) {
  var keys = [];
  _cfgDirtyKeys.forEach(function (k) {
    if (k === prefix || k.startsWith(prefix)) keys.push(k);
  });
  keys.forEach(function (k) {
    _cfgDirtyKeys.delete(k);
  });
  if (keys.length) _cfgUpdateSaveDot();
}

// 保存按钮脏点：该按钮负责的前缀下仍有未保存字段时点亮
export function _cfgUpdateSaveDot() {
  document.querySelectorAll(".cfg-save-btn").forEach(function (btn) {
    var prefix = btn.dataset.cfgPrefix;
    if (prefix == null) {
      var host = btn.closest("[data-cfg-prefix]");
      prefix = host ? host.dataset.cfgPrefix : "";
    }
    var dirty = false;
    _cfgDirtyKeys.forEach(function (k) {
      if (!dirty && k.startsWith(prefix)) dirty = true;
    });
    btn.classList.toggle("dirty", dirty);
  });
}

window.addEventListener("beforeunload", function (e) {
  if (_cfgDirtyKeys && _cfgDirtyKeys.size > 0) {
    e.preventDefault();
    e.returnValue = "";
  }
});

export async function loadAdapterConfigPage() {
  const d = await api("/api/adapters");
  if (!d) return;
  _adapterConfigPlatforms = d.adapters || [];

  const panel = document.getElementById("adapterConfigPanel");
  const empty = document.getElementById("adapterConfigEmpty");

  if (_adapterConfigPlatforms.length === 0) {
    // 没适配器 — 显示空状态 + 引导去商店安装
    if (empty) empty.style.display = "flex";
    panel.innerHTML = "";
    panel.appendChild(empty);
    var cta = document.createElement("button");
    cta.className = "empty-action";
    cta.textContent = t("store");
    cta.onclick = function () {
      go("store");
    };
    panel.appendChild(cta);
    return;
  }

  if (empty) empty.style.display = "none";

  // 创建水平适配器选择列表
  let selectorHtml = [
    '<div class="adapter-selector-bar">',
    '<div class="adapter-chip-list" id="adapterChipList">',
  ];

  _adapterConfigPlatforms.forEach((a) => {
    const isActive = a.platform === _adapterConfigCurrent;
    const cls = isActive ? " adapter-chip active" : " adapter-chip";
    const logo = adapterLogoImg(a.platform, 22) || "";
    const dotColor = a.running ? "var(--ok-c)" : "var(--tx-t)";
    const plat = esc(a.platform);
    var badge = "";
    if (a.config_status === "unconfigured")
      badge = '<span class="st-ind is-off cfg-chip">' + esc(t("adapter_status_unconfigured")) + "</span>";
    else if (a.config_status === "incomplete")
      badge = '<span class="st-ind is-warn cfg-chip">' + esc(t("adapter_status_incomplete")) + "</span>";
    selectorHtml.push(
      '<div class="' +
        cls +
        '" data-platform="' +
        plat +
        '" onclick="selectAdapter(\'' +
        plat +
        "')\">",
      logo,
      '<span class="adapter-chip-name">' + plat + "</span>",
      badge,
      '<span class="adapter-chip-dot" style="background:' +
        dotColor +
        '"></span>',
      "</div>",
    );
  });

  selectorHtml.push("</div></div>");
  selectorHtml = selectorHtml.join("");

  panel.innerHTML = selectorHtml;

  if (
    !_adapterConfigCurrent ||
    !_adapterConfigPlatforms.some((a) => a.platform === _adapterConfigCurrent)
  ) {
    _adapterConfigCurrent = _adapterConfigPlatforms[0].platform;
  }
  // 高亮当前选中
  document.querySelectorAll(".adapter-chip").forEach((el) => {
    el.classList.toggle(
      "active",
      el.dataset.platform === _adapterConfigCurrent,
    );
  });
  loadAdapterConfigDetail(_adapterConfigCurrent);
}

export function selectAdapter(platform) {
  _adapterConfigCurrent = platform;
  document.querySelectorAll(".adapter-chip").forEach((el) => {
    el.classList.toggle("active", el.dataset.platform === platform);
  });
  loadAdapterConfigDetail(platform);
}

export async function loadAdapterConfigDetail(platform) {
  const panel = document.getElementById("adapterConfigPanel");
  if (!panel) return;

  // 保留选择器，只替换内容区
  let container = document.getElementById("adapterConfigContent");
  if (!container) {
    container = document.createElement("div");
    container.id = "adapterConfigContent";
    panel.appendChild(container);
  }
  container.innerHTML =
    '<div class="cfg-skeleton">' +
    '<div class="skeleton skeleton-text" style="width: 38%"></div>' +
    '<div class="skeleton skeleton-text" style="width: 72%"></div>' +
    '<div class="skeleton skeleton-text" style="width: 56%"></div>' +
    '<div class="skeleton skeleton-text" style="width: 64%"></div>' +
    "</div>";

  const d = await api(
    "/api/adapter/" + encodeURIComponent(platform) + "/config",
  );
  if (!d || d.error) {
    container.innerHTML =
      '<div class="empty-state"><p>' +
      esc(d ? d.error : t("unknown_error")) +
      "</p></div>";
    return;
  }

  var html = '<div class="adapter-config-detail">';

  // 全局配置卡片：仅在适配器声明了可用配置项时渲染
  if (
    d.has_config &&
    d.schema &&
    d.schema.fields &&
    Object.keys(d.schema.fields).length > 0
  ) {
    var globalFieldsHtml = renderAdapterSchemaFields(
      d.schema.fields,
      d.values || {},
      d.config_key,
      { groupLabels: d.schema.group_labels },
    );
    html +=
      '<div class="fw-section"><div class="fw-section-title">' +
      t("adapter_global_config") +
      '</div><div class="fw-section-body">';
    html +=
      '<div id="adapterGlobalConfigFields" data-cfg-prefix="' +
      esc(d.config_key) +
      '" data-cfgbind-root data-cfgbind-prefix="' +
      esc(d.config_key) +
      '">' +
      globalFieldsHtml +
      "</div>";
    html +=
      '<div class="cfg-fields-footer"><button class="btn btn-primary btn-sm cfg-save-btn" data-cfg-prefix="' +
      esc(d.config_key) +
      '." onclick="saveAdapterConfigAll(\'' +
      esc(platform) +
      "')\">" +
      t("save_adapter_config") +
      "</button>" +
      '<span class="cfg-save-hint">' +
      t("adapter_save_hint") +
      "</span></div>";
    html += "</div></div>";
  }

  html += "</div>";

  container.innerHTML = html;
  cfgAttachFilter(
    container,
    "adapter:" + platform,
    '<div class="fw-section"><div class="fw-section-title">' + t("adapter_global_config") + "</div>",
  );

  if (d.has_accounts) {
    loadAdapterAccounts(platform);
  }
}

// 配置字段筛选：输入框插入到第一个 section 之前，行按 label / 描述 / 键名过滤；
// 输入与各 section 折叠态分别记忆在 localStorage
export function cfgAttachFilter(container, storeKey, firstSectionHtml) {
  if (!container) return;
  var saved = "";
  var collapsed = [];
  try {
    saved = localStorage.getItem("ep_cfg_filter_" + storeKey) || "";
    collapsed = JSON.parse(localStorage.getItem("ep_cfg_collapsed_" + storeKey) || "[]");
  } catch (e) {}
  var input = document.createElement("input");
  input.type = "text";
  input.className = "ep-search cfg-filter";
  input.placeholder = t("cfg_search_ph");
  input.value = saved;
  input.oninput = function () {
    try {
      localStorage.setItem("ep_cfg_filter_" + storeKey, this.value);
    } catch (e) {}
    cfgApplyFilter(container, this.value);
  };
  // 右对齐紧凑筛选条，避免全宽裸输入框割裂版面
  var bar = document.createElement("div");
  bar.className = "cfg-filter-bar";
  bar.appendChild(input);
  var empty = document.createElement("div");
  empty.className = "cfg-filter-empty";
  empty.style.display = "none";
  empty.textContent = t("cfg_filter_empty");
  var first = container.querySelector(".fw-section");
  if (first) {
    container.insertBefore(bar, first);
    container.insertBefore(empty, first);
  } else {
    container.appendChild(bar);
    container.appendChild(empty);
  }
  cfgApplyFilter(container, saved);
  container.querySelectorAll(".fw-section").forEach(function (sec) {
    var title = sec.querySelector(".fw-section-title");
    if (!title) return;
    var key = title.textContent.trim();
    if (collapsed.indexOf(key) !== -1) sec.classList.add("fw-collapsed");
    title.style.cursor = "pointer";
    title.onclick = function () {
      sec.classList.toggle("fw-collapsed");
      var set = [];
      container.querySelectorAll(".fw-section.fw-collapsed").forEach(function (x) {
        var k = x.querySelector(".fw-section-title");
        if (k) set.push(k.textContent.trim());
      });
      try {
        localStorage.setItem("ep_cfg_collapsed_" + storeKey, JSON.stringify(set));
      } catch (e) {}
    };
  });
}

export function cfgApplyFilter(container, query) {
  var q = String(query || "").trim().toLowerCase();
  var total = 0;
  container.querySelectorAll(".fw-section").forEach(function (sec) {
    var visible = 0;
    sec.querySelectorAll(".fw-row").forEach(function (rowEl) {
      var hit = !q || rowEl.textContent.toLowerCase().indexOf(q) !== -1;
      rowEl.style.display = hit ? "" : "none";
      if (hit) visible++;
    });
    var title = sec.querySelector(".fw-section-title");
    var show = !q || visible > 0;
    sec.style.display = show ? "" : "none";
    if (title) title.style.display = "";
    total += visible;
  });
  var empty = container.querySelector(".cfg-filter-empty");
  if (empty) empty.style.display = q && total === 0 ? "" : "none";
}

// 声明式表单渲染器迁至 components/schema-form.js（组件/框架/驱动三面共用）；
// 旧导出名保留，兼容既有引用与测试
export { renderAdapterSchemaFields, renderAdapterConfigField };

export async function saveAdapterConfigField(el) {
  var ackey = el.dataset.ackey;
  var tp = el.dataset.adapterTp || "string";
  var val = el.type === "checkbox" ? el.checked : el.value;
  if (tp === "number" || tp === "integer" || tp === "float") val = Number(val);
  else if (tp === "object") {
    try {
      val = JSON.parse(val);
    } catch (e) {
      return toast(t("validation_failed"), "er");
    }
  }

  var d = await api("/api/config", {
    method: "PUT",
    body: JSON.stringify({ key: ackey, value: val }),
  });
  if (d && d.success) {
    _cfgDirtyKeys.delete(ackey);
    _cfgUpdateSaveDot();
    el.style.border = "2px solid var(--ok-c)";
    setTimeout(function () {
      el.style.border = "";
    }, 1200);
    toast(t("adapter_config_saved"), "ok");
  } else {
    toast(t("save_failed") + ": " + (d?.error ? friendlyError(d.error) : t("unknown_error")), "er");
  }
}

export async function saveModuleConfigField(el) {
  var ackey = el.dataset.ackey;
  var tp = el.dataset.adapterTp || "string";
  var val = el.type === "checkbox" ? el.checked : el.value;
  if (tp === "number" || tp === "integer" || tp === "float") val = Number(val);
  else if (tp === "object") {
    try {
      val = JSON.parse(val);
    } catch (e) {
      return toast(t("validation_failed"), "er");
    }
  }

  var d = await api("/api/config", {
    method: "PUT",
    body: JSON.stringify({ key: ackey, value: val }),
  });
  if (d && d.success) {
    _cfgDirtyKeys.delete(ackey);
    _cfgUpdateSaveDot();
    el.style.border = "2px solid var(--ok-c)";
    setTimeout(function () {
      el.style.border = "";
    }, 1200);
    toast(t("module_config_saved"), "ok");
  } else {
    toast(t("save_failed") + ": " + (d?.error ? friendlyError(d.error) : t("unknown_error")), "er");
  }
}

export async function saveAdapterConfigAll(platform) {
  var d = await api("/api/adapter/" + encodeURIComponent(platform) + "/config");
  if (!d || !d.schema) return;

  var values = {};
  var inputs = document.querySelectorAll(
    "#adapterGlobalConfigFields [data-ackey]",
  );
  for (var i = 0; i < inputs.length; i++) {
    var el = inputs[i];
    var ackey = el.dataset.ackey;
    var parts = ackey.split(".");
    var keyName = parts[parts.length - 1];
    var tp = el.dataset.adapterTp || "string";
    var val = el.type === "checkbox" ? el.checked : el.value;
    if (tp === "number" || tp === "integer" || tp === "float")
      val = Number(val);
    else if (tp === "object") {
      try {
        val = JSON.parse(val);
      } catch (e) {
        continue;
      }
    }
    values[keyName] = val;
  }

  var result = await api(
    "/api/adapter/" + encodeURIComponent(platform) + "/config",
    {
      method: "PUT",
      body: JSON.stringify({ values: values }),
    },
  );

  if (result && result.success) {
    _cfgClearDirtyPrefix(d.config_key + ".");
    toast(t("adapter_config_saved"), "ok");
    if (result.adapter_running) promptAdapterRestart(platform);
    if (result.errors && result.errors.length > 0) {
      toast(
        t("config_validation_failed") + ": " + result.errors.join(", "),
        "er",
      );
    }
  } else {
    toast(
      t("save_failed") + ": " + (result?.error ? friendlyError(result.error) : t("unknown_error")),
      "er",
    );
    if (result?.errors) toast(result.errors.join(", "), "er");
  }
}

export async function loadAdapterAccounts(platform) {
  var panel = document.getElementById("adapterConfigPanel");
  if (!panel) return;

  var d = await api(
    "/api/adapter/" + encodeURIComponent(platform) + "/accounts",
  );
  if (!d || d.error) return;

  var oldSection = document.getElementById("adapterAccountsSection");
  if (oldSection) oldSection.remove();

  var html =
    '<div id="adapterAccountsSection" class="adapter-accounts-section">' +
    '<div class="adapter-section-head">' +
    '<div class="adapter-section-heading">' +
    t("adapter_accounts") +
    "</div>" +
    '<button class="btn btn-primary btn-sm" onclick="addAdapterAccount(\'' +
    esc(platform) +
    "')\">+ " +
    t("add_account") +
    "</button>" +
    "</div>" +
    '<div class="adapter-account-list">';

  var accounts = d.accounts || {};
  var schema = d.schema;

  // 首配置引导（通用推断）：唯一账户且声明为必填的字段存在空值 →
  // 提示用户完成配置（扫码扩展区若注册则一并给出）。适配器无需任何额外声明。
  var setupGuide = _accountNeedsSetup(accounts, schema);
  if (setupGuide) {
    html +=
      '<div class="account-setup-guide">' +
      '<div class="account-setup-icon"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg></div>' +
      '<div class="account-setup-texts">' +
      '<div class="account-setup-title">' +
      esc(t("account_setup_guide_title")) +
      "</div>" +
      '<div class="account-setup-desc">' +
      esc(t("account_setup_guide_desc")) +
      " · " +
      esc(setupGuide) +
      "</div></div>" +
      '<div style="display:flex;gap:8px;flex:none">' +
      '<button class="btn btn-primary btn-sm" onclick="openAccountWizard(\'' +
      esc(platform) +
      "', {editAccount:'" +
      esc(setupGuide) +
      "'})\">" +
      esc(t("account_setup_guide_btn")) +
      "</button></div></div>";
  }

  for (var aname in accounts) {
    var adata = accounts[aname] || {};
    html += renderAdapterAccountCard(platform, aname, adata, schema);
  }

  html += "</div>";

  if (Object.keys(accounts).length === 0) {
    // 账户空状态引导：说明账户的作用并引导添加第一个账户
    html +=
      '<div class="account-empty-guide">' +
      '<div class="account-empty-icon"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z"/></svg></div>' +
      '<div class="account-empty-texts">' +
      '<div class="account-empty-title">' +
      t("accounts_empty_title") +
      "</div>" +
      '<div class="account-empty-desc">' +
      t("accounts_empty_desc") +
      "</div>" +
      "</div>" +
      '<button class="btn btn-primary btn-sm" onclick="addAdapterAccount(\'' +
      esc(platform) +
      "')\">" +
      t("add_first_account") +
      "</button>" +
      "</div>";
  }
  html += "</div>";

  // 追加到内容区
  var container = document.getElementById("adapterConfigContent");
  if (container) {
    container.insertAdjacentHTML("beforeend", html);
  } else {
    panel.innerHTML += html;
  }

  // 新增账户后自动定位并高亮新卡片，引导用户"去填这里"
  if (window._cfgNewAccountFlash) {
    _cfgNewAccountFlash = false;
    var cards = document.querySelectorAll(
      "#adapterAccountsSection .account-card",
    );
    var card = cards[cards.length - 1];
    if (card) {
      card.scrollIntoView({ behavior: "smooth", block: "center" });
      card.classList.add("account-card-new");
      setTimeout(function () {
        card.classList.remove("account-card-new");
      }, 2600);
    }
  }
}

// 唯一账户且必填字段存在空值 → 返回该账户名（否则 null）。纯 schema 推断，零适配器声明。
function _accountNeedsSetup(accounts, schema) {
  var keys = Object.keys(accounts || {});
  if (keys.length !== 1) return null;
  var name = keys[0];
  var adata = accounts[name] || {};
  if (!schema || !schema.fields) return null;
  for (var fname in schema.fields) {
    var fs = schema.fields[fname] || {};
    if (!fs.required) continue;
    var v = adata[fname];
    if (v === undefined || v === null || v === "") return name;
  }
  return null;
}

// 向导入口包装（全局）：供内联 onclick 使用
export function openAccountWizardEntry(platform, opts) {
  openAccountWizard(platform, opts).then(function (done) {
    if (done) {
      window._cfgNewAccountFlash = true;
      loadAdapterConfigDetail(platform);
    }
  });
}

export function renderAdapterAccountCard(platform, accountName, accountData, schema) {
  var fieldsHtml = "";
  if (schema && schema.fields) {
    var items = Object.entries(schema.fields).sort(function (a, b) {
      var oa = a[1].order || 100,
        ob = b[1].order || 100;
      return oa - ob;
    });
    for (var i = 0; i < items.length; i++) {
      var fname = items[i][0],
        fschema = items[i][1];
      if (fname === "enabled" || fname === "name") continue;
      var fval =
        accountData[fname] !== undefined ? accountData[fname] : fschema.default;
      fieldsHtml += renderAdapterConfigField(
        fname,
        fschema,
        fval,
        "accounts." + accountName + "." + platform,
        { fieldSave: false, bindValues: accountData },
      );
    }
  }

  var isEnabled = accountData.enabled !== false;
  return (
    '<div class="account-card"><div class="account-card-header">' +
    '<label class="switch" style="margin-right:8px"><input type="checkbox" ' +
    (isEnabled ? "checked" : "") +
    " onchange=\"saveAdapterAccountField('" +
    esc(platform) +
    "','" +
    esc(accountName) +
    "','enabled',this.checked)\"><span class=\"switch-slider\"></span></label>" +
    '<span class="account-card-name">' +
    esc(accountName) +
    "</span>" +
    '<button class="btn-icon account-icon-btn account-icon-rename" onclick="startRenameAccount(\'' +
    esc(platform) +
    "','" +
    esc(accountName) +
    '\', this)" title="' +
    esc(t("account_rename_action")) +
    '" aria-label="' +
    esc(t("account_rename_action")) +
    '"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z"/></svg></button>' +
    '<div style="flex:1"></div>' +
    '<button class="btn-icon cfg-save-btn account-icon-btn account-icon-save" data-cfg-prefix="accounts.' +
    esc(accountName) +
    "." +
    esc(platform) +
    '." onclick="saveAdapterAccount(\'' +
    esc(platform) +
    "','" +
    esc(accountName) +
    '\')" title="' +
    esc(t("save_adapter_config")) +
    '" aria-label="' +
    esc(t("save_adapter_config")) +
    '"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg></button>' +
    '<button class="btn-icon account-icon-btn account-icon-delete" onclick="removeAdapterAccount(\'' +
    esc(platform) +
    "','" +
    esc(accountName) +
    '\')" title="' +
    esc(t("remove_account")) +
    '" aria-label="' +
    esc(t("remove_account")) +
    '"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg></button>' +
    "</div>" +
    '<div class="account-card-body" data-cfgbind-root data-cfgbind-prefix="accounts.' +
    esc(accountName) +
    "." +
    esc(platform) +
    '">' +
    fieldsHtml +
    "</div>" +
    "</div>"
  );
}

export async function saveAdapterAccountField(
  platform,
  accountName,
  fieldName,
  value,
) {
  var d = await api(
    "/api/adapter/" + encodeURIComponent(platform) + "/accounts",
  );
  if (!d || !d.accounts) return;
  var accounts = d.accounts;
  if (!accounts[accountName]) accounts[accountName] = {};
  accounts[accountName][fieldName] = value;
  var result = await api(
    "/api/adapter/" + encodeURIComponent(platform) + "/accounts",
    {
      method: "PUT",
      body: JSON.stringify({ accounts: accounts }),
    },
  );
  if (result && result.success) {
    _cfgDirtyKeys.delete("accounts." + accountName + "." + platform + "." + fieldName);
    _cfgUpdateSaveDot();
    toast(t("adapter_config_saved"), "ok");
  } else {
    toast(t("save_failed"), "er");
  }
}

export async function saveAdapterAccount(platform, accountName) {
  var accountData = {};
  var inputs = document.querySelectorAll("#adapterConfigPanel [data-ackey]");
  var prefix = "accounts." + accountName + "." + platform + ".";
  for (var i = 0; i < inputs.length; i++) {
    var el = inputs[i];
    var ackey = el.dataset.ackey;
    if (!ackey.startsWith(prefix)) continue;
    var keyName = ackey.substring(prefix.length);
    var tp = el.dataset.adapterTp || "string";
    var val = el.type === "checkbox" ? el.checked : el.value;
    if (tp === "number" || tp === "integer" || tp === "float")
      val = Number(val);
    else if (tp === "object") {
      try {
        val = JSON.parse(val);
      } catch (e) {
        continue;
      }
    }
    accountData[keyName] = val;
  }

  var d = await api(
    "/api/adapter/" + encodeURIComponent(platform) + "/accounts",
  );
  if (!d || !d.accounts) return;
  var accounts = d.accounts;
  accounts[accountName] = accountData;

  var result = await api(
    "/api/adapter/" + encodeURIComponent(platform) + "/accounts",
    {
      method: "PUT",
      body: JSON.stringify({ accounts: accounts }),
    },
  );
  if (result && result.success) {
    _cfgClearDirtyPrefix("accounts." + accountName + "." + platform + ".");
    toast(t("adapter_config_saved"), "ok");
    if (result.message) {
      toast(result.message);
      showAdapterReloadLog(result.module || platform, platform);
    }
    if (result.errors && result.errors.length > 0) {
      toast(
        t("config_validation_failed") + ": " + result.errors.join(", "),
        "er",
      );
    }
  } else {
    toast(
      t("save_failed") + ": " + (result?.error ? friendlyError(result.error) : t("unknown_error")),
      "er",
    );
    if (result?.errors) toast(result.errors.join(", "), "er");
  }
}

export async function addAdapterAccount(platform) {
  // 分步向导：手动配置 / 适配器注册的扩展接入方式（如扫码）
  var done = await openAccountWizard(platform);
  if (!done) return;
  window._cfgNewAccountFlash = true;
  loadAdapterConfigDetail(platform);
  return;
}

async function _addAdapterAccountLegacy(platform) {
  var name = await prompt2(
    t("add_account"),
    t("account_name"),
    t("new_account_default_name"),
  );
  if (!name) return;
  var result = await api(
    "/api/adapter/" + encodeURIComponent(platform) + "/accounts/add",
    {
      method: "POST",
      body: JSON.stringify({ name: name }),
    },
  );
  if (result && result.success) {
    toast(t("account_added"), "ok");
    if (result.message) toast(result.message);
    // 重渲后自动滚动到新账户卡片
    window._cfgNewAccountFlash = true;
    loadAdapterConfigDetail(platform);
  } else {
    toast(
      t("save_failed") + ": " + (result?.error ? friendlyError(result.error) : t("unknown_error")),
      "er",
    );
  }
}

export async function removeAdapterAccount(platform, accountName) {
  var ok = await confirm2(
    t("confirm_remove_account"),
    t("remove_account") + ": " + esc(accountName),
  );
  if (!ok) return;
  var result = await api(
    "/api/adapter/" +
      encodeURIComponent(platform) +
      "/accounts/" +
      encodeURIComponent(accountName),
    {
      method: "DELETE",
    },
  );
  if (result && result.success) {
    toast(t("account_removed"), "ok");
    if (result.message) {
      toast(result.message);
      showAdapterReloadLog(result.module || platform, platform);
    }
    loadAdapterConfigDetail(platform);
  } else {
    toast(
      t("save_failed") + ": " + (result?.error ? friendlyError(result.error) : t("unknown_error")),
      "er",
    );
  }
}

export async function loadModuleConfigPage() {
  await ensureStoreIndex();
  const d = await api("/api/modules");
  if (!d) return;

  // 只保留有配置 schema 的模块
  _moduleConfigNames = (d.modules || []).filter(function (m) {
    return m.type === "module" && m.has_config;
  });

  const panel = document.getElementById("moduleConfigPanel");
  const empty = document.getElementById("moduleConfigEmpty");

  if (_moduleConfigNames.length === 0) {
    if (empty) empty.style.display = "flex";
    let container = document.getElementById("moduleConfigContent");
    if (container) container.remove();
    return;
  }

  if (empty) empty.style.display = "none";

  // 构建选择器（与适配器配置一致的芯片式布局）
  var selectorHtml = [
    '<div class="adapter-selector-bar">',
    '<div class="adapter-chip-list" id="moduleChipList">',
  ];
  _moduleConfigNames.forEach(function (m) {
    var isActive = m.name === _moduleConfigCurrent;
    var cls = isActive ? " adapter-chip active" : " adapter-chip";
    var dotColor = m.loaded ? "var(--ok-c)" : m.enabled ? "var(--wr-c)" : "var(--tx-t)";
    var iconSvg = moduleIconByName(m.name, { type: "adapter" }, { tile: "cfg-tab-ico", initial: "cfg-tab-initial" });
    selectorHtml.push(
      '<div class="' +
        cls +
        '" data-module="' +
        esc(m.name) +
        '" onclick="selectModuleConfig(\'' +
        esc(m.name) +
        '\')">',
      iconSvg,
      '<span class="adapter-chip-name">' + esc(m.name) + "</span>",
      '<span class="adapter-chip-dot" style="background:' +
        dotColor +
        '"></span>',
      "</div>",
    );
  });
  selectorHtml.push("</div></div>");

  // 保留内容区
  var existingContent = document.getElementById("moduleConfigContent");
  panel.innerHTML = selectorHtml.join("");
  if (existingContent) {
    panel.appendChild(existingContent);
  } else {
    var c = document.createElement("div");
    c.id = "moduleConfigContent";
    panel.appendChild(c);
  }

  if (
    !_moduleConfigCurrent ||
    !_moduleConfigNames.some(function (m) {
      return m.name === _moduleConfigCurrent;
    })
  ) {
    _moduleConfigCurrent = _moduleConfigNames[0].name;
  }

  // 高亮当前
  var chips = panel.querySelectorAll(".adapter-chip[data-module]");
  chips.forEach(function (el) {
    el.classList.toggle("active", el.dataset.module === _moduleConfigCurrent);
  });

  loadModuleConfigDetail(_moduleConfigCurrent);
}

export function selectModuleConfig(name) {
  _moduleConfigCurrent = name;
  var panel = document.getElementById("moduleConfigPanel");
  if (panel) {
    var chips = panel.querySelectorAll(".adapter-chip[data-module]");
    chips.forEach(function (el) {
      el.classList.toggle("active", el.dataset.module === name);
    });
  }
  loadModuleConfigDetail(name);
}

export async function loadModuleConfigDetail(moduleName) {
  let container = document.getElementById("moduleConfigContent");
  if (!container) {
    var panel = document.getElementById("moduleConfigPanel");
    if (!panel) return;
    container = document.createElement("div");
    container.id = "moduleConfigContent";
    panel.appendChild(container);
  }
  container.innerHTML =
    '<div class="cfg-skeleton">' +
    '<div class="skeleton skeleton-text" style="width: 38%"></div>' +
    '<div class="skeleton skeleton-text" style="width: 72%"></div>' +
    '<div class="skeleton skeleton-text" style="width: 56%"></div>' +
    '<div class="skeleton skeleton-text" style="width: 64%"></div>' +
    "</div>";

  const d = await api(
    "/api/module/" + encodeURIComponent(moduleName) + "/config",
  );
  if (!d || d.error) {
    container.innerHTML =
      '<div class="empty-state"><p>' +
      esc(d ? d.error : t("unknown_error")) +
      "</p></div>";
    return;
  }

  var html = '<div class="adapter-config-detail">';

  if (d.has_config && d.schema) {
    html +=
      '<div class="fw-section"><div class="fw-section-title">' +
      esc(moduleName) +
      '</div><div class="fw-section-body">';
    html +=
      '<div id="moduleConfigFields" data-cfg-prefix="' +
      esc(d.config_key) +
      '" data-cfgbind-root data-cfgbind-prefix="' +
      esc(d.config_key) +
      '.">' +
      renderAdapterSchemaFields(d.schema.fields, d.values || {}, d.config_key, { saveFn: "saveModuleConfigField", saveTitle: t("save_module_config"), groupLabels: d.schema.group_labels }) +
      "</div>";
    html +=
      '<div class="cfg-fields-footer"><button class="btn btn-primary btn-sm cfg-save-btn" data-cfg-prefix="' +
      esc(d.config_key) +
      '." onclick="saveModuleConfigAll(\'' +
      esc(moduleName) +
      '\')">' +
      t("save_module_config") +
      "</button></div>";
    html += "</div></div>";
  } else {
    html +=
      '<div class="empty-state"><p>' +
      t("no_config_schema") +
      "</p></div>";
  }

  html += "</div>";
  container.innerHTML = html;
}

export async function saveModuleConfigAll(moduleName) {
  var d = await api(
    "/api/module/" + encodeURIComponent(moduleName) + "/config",
  );
  if (!d || !d.schema) return;

  var values = {};
  var inputs = document.querySelectorAll(
    "#moduleConfigFields [data-ackey]",
  );
  for (var i = 0; i < inputs.length; i++) {
    var el = inputs[i];
    var ackey = el.dataset.ackey;
    var parts = ackey.split(".");
    var keyName = parts[parts.length - 1];
    var tp = el.dataset.adapterTp || "string";
    var val = el.type === "checkbox" ? el.checked : el.value;
    if (tp === "number" || tp === "integer" || tp === "float")
      val = Number(val);
    else if (tp === "object") {
      try {
        val = JSON.parse(val);
      } catch (e) {
        continue;
      }
    }
    values[keyName] = val;
  }

  var result = await api(
    "/api/module/" + encodeURIComponent(moduleName) + "/config",
    {
      method: "PUT",
      body: JSON.stringify({ values: values }),
    },
  );

  if (result && result.success) {
    _cfgClearDirtyPrefix(d.config_key + ".");
    toast(t("module_config_saved"), "ok");
  } else {
    toast(
      t("save_failed") + ": " + (result?.error ? friendlyError(result.error) : t("unknown_error")),
      "er",
    );
    if (result?.errors) toast(result.errors.join(", "), "er");
  }
}


// ── 保存后重启引导（适配器运行中且可能需要重启才能完全生效） ──
export async function promptAdapterRestart(platform) {
  const choice = await showModal(
    t("adapter_restart_title"),
    t("adapter_restart_desc"),
    [
      { label: t("adapter_restart_later"), value: "later" },
      { label: t("adapter_restart_now"), value: "restart", primary: true },
    ],
  );
  if (choice !== "restart") return;
  const r = await api("/api/modules/action", {
    method: "POST",
    body: JSON.stringify({ action: "reload", name: platform, type: "adapter" }),
  });
  if (r && r.success) {
    toast(t("adapter_restarted"), "ok");
  } else {
    toast(t("save_failed") + ": " + (r?.error || t("unknown_error")), "er");
  }
}


// 账户重命名：内联编辑；保存为整字典迁移（复制数据到新键、删除旧键后 PUT）
export function startRenameAccount(platform, accountName, el) {
  var header = el.closest(".account-card-header");
  var span = header && header.querySelector(".account-card-name");
  if (!span || span.querySelector("input")) return;
  var oldName = span.textContent;
  span.innerHTML = '<input class="fw-input account-rename-input">';
  var input = span.querySelector("input");
  input.value = oldName;
  input.focus();
  input.select();
  var finished = false;
  var done = async function (commit) {
    if (finished) return;
    finished = true;
    input.onkeydown = null;
    input.onblur = null;
    var newName = (input.value || "").trim();
    if (!commit || !newName || newName === oldName) {
      span.textContent = oldName;
      return;
    }
    var d = await api(
      "/api/adapter/" + encodeURIComponent(platform) + "/accounts"
    );
    if (d && d.accounts && d.accounts[newName] !== undefined) {
      toast(t("account_wizard_name_exists"), "er");
      span.textContent = oldName;
      return;
    }
    var accounts = (d && d.accounts) || {};
    accounts[newName] = accounts[oldName] || { enabled: true, name: "" };
    delete accounts[oldName];
    var r = await api(
      "/api/adapter/" + encodeURIComponent(platform) + "/accounts",
      { method: "PUT", body: JSON.stringify({ accounts: accounts }) }
    );
    if (r && r.success) {
      toast(t("account_renamed") + ": " + newName, "ok");
      if (typeof loadAdapterAccounts === "function")
        loadAdapterAccounts(platform);
      else span.textContent = newName;
    } else {
      toast(t("save_failed") + ": " + ((r && r.error) || ""), "er");
      span.textContent = oldName;
    }
  };
  input.onkeydown = function (e) {
    if (e.key === "Enter") done(true);
    if (e.key === "Escape") done(false);
  };
  input.onblur = function () {
    setTimeout(function () {
      done(true);
    }, 120);
  }
}
