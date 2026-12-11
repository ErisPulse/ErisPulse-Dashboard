// ErisPulse Dashboard – pages/drivers
// 配置管理页「驱动」tab：按驱动类目分区（storage 现在可用；client/server 预留，
// SDK 注册表出现注册驱动后自动启用表单）。类目清单来自 GET /api/drivers
// （SDK DriverRegistry.categories ∪ Dashboard 预留类目）。
// 字段表单走共享声明式渲染器（components/schema-form.js），schema 来自
// GET /api/drivers 各驱动条目（已安装组件 ConfigClass 声明）；旧 SDK 无
// schema API 时回退 _drvDefaults/_drvFieldDescs 兜底描述表。
// backend 切换（切换前导出/直切/取消弹窗）、use_global_db、导入备份与
// 缺驱动安装询问保留；保存走 PUT /api/drivers/config（immediate=True）。
// 未安装但商店索引 drivers 容器有的驱动列为可安装条目（索引经
// /api/store/remote：erisdev.com/packages.json 主 + ModuleRepo raw 兜底）。

import {
  renderSchemaFields,
  renderSchemaField,
} from "../components/schema-form.js";

// 旧 SDK 无 schema API 时的存储字段兜底定义（迁自 framework.js _fwDefaults.storage）
const _drvDefaults = {
  storage: {
    backend: "sqlite",
    use_global_db: false,
    mysql: {
      host: "127.0.0.1",
      port: 3306,
      user: "erispulse",
      password: "",
      database: "erispulse",
      charset: "utf8mb4",
      pool_min: 1,
      pool_max: 10,
    },
    postgres: {
      host: "127.0.0.1",
      port: 5432,
      user: "erispulse",
      password: "",
      database: "erispulse",
      pool_min: 1,
      pool_max: 10,
    },
  },
};

// 中文兜底描述（迁自 framework.js _fwFieldDescs 的 storage.* 条目）
const _drvFieldDescs = {
  "storage.backend": "存储后端: sqlite（默认零配置）/ mysql / postgres（需安装可选驱动，参数变更需重启）",
  "storage.use_global_db": "仅 SQLite：使用包内全局数据库（跨模块共享），变更需重启",
  "storage.mysql.host": "MySQL 主机（backend = mysql 时生效，需安装 MySQL 存储驱动）",
  "storage.mysql.port": "MySQL 端口",
  "storage.mysql.user": "MySQL 用户名",
  "storage.mysql.password": "MySQL 密码",
  "storage.mysql.database": "MySQL 数据库名",
  "storage.mysql.charset": "MySQL 字符集",
  "storage.mysql.pool_min": "MySQL 连接池最小连接数",
  "storage.mysql.pool_max": "MySQL 连接池最大连接数",
  "storage.postgres.host": "PostgreSQL 主机（backend = postgres 时生效，需安装 PostgreSQL 存储驱动）",
  "storage.postgres.port": "PostgreSQL 端口",
  "storage.postgres.user": "PostgreSQL 用户名",
  "storage.postgres.password": "PostgreSQL 密码",
  "storage.postgres.database": "PostgreSQL 数据库名",
  "storage.postgres.pool_min": "PostgreSQL 连接池最小连接数",
  "storage.postgres.pool_max": "PostgreSQL 连接池最大连接数",
};

// 内置后端卡片元数据（图标 + 显示名；描述性文案不渲染，字段说明以 schema 为准）
const _DRV_STORAGE_CARDS = {
  sqlite: {
    icon:
      '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/>',
    labelKey: "fw_storage_card_sqlite",
  },
  mysql: {
    icon:
      '<rect x="2" y="2" width="20" height="8" rx="2"/><rect x="2" y="14" width="20" height="8" rx="2"/><line x1="6" y1="6" x2="6.01" y2="6"/><line x1="6" y1="18" x2="6.01" y2="18"/>',
    labelKey: "fw_storage_card_mysql",
  },
  postgres: {
    icon:
      '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
    labelKey: "fw_storage_card_postgres",
  },
};

const _DRV_GENERIC_ICON =
  '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>';
const _DRV_CHECK_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
const _DRV_WARN_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>';
const _DRV_IMPORT_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>';

var _drvData = null;
var _drvCategory = "storage";
// 商店索引（packages.json 四容器）：未安装驱动的可安装条目来源
var _drvStoreIndex = null;
// 安装引导预选：{category, name}，渲染后定位对应驱动卡片
var _drvPending = null;

export function drvFieldDesc(key) {
  var i18nKey = "drv_field_" + key.replace(/\./g, "_");
  var tr = t(i18nKey);
  if (tr !== i18nKey) return tr;
  return _drvFieldDescs[key] || "";
}

function _drvCatLabel(cat) {
  var key = "drv_cat_" + cat;
  var tr = t(key);
  return tr !== key ? tr : cat;
}

// 旧 SDK 兜底 schema：由内置默认值合成（widget 口径与组件配置渲染器一致）
function _drvLegacySchema(cat, name) {
  if (cat !== "storage") return null;
  var sub = (_drvDefaults.storage || {})[name];
  if (!sub || typeof sub !== "object") return null;
  var fields = {};
  var order = 1;
  for (var f in sub) {
    var v = sub[f];
    var tp =
      typeof v === "boolean"
        ? "boolean"
        : typeof v === "number"
          ? "integer"
          : "string";
    var fs = {
      type: tp,
      default: v,
      description: drvFieldDesc("storage." + name + "." + f),
      order: order++,
    };
    if (f === "password") fs.secret = true;
    fields[f] = fs;
  }
  return { fields: fields };
}

export async function loadDriverConfig() {
  var body = document.getElementById("drvConfigBody");
  if (!body) return;
  if (!_drvData) {
    body.innerHTML =
      '<div class="cfg-skeleton">' +
      '<div class="skeleton skeleton-text" style="width:38%"></div>' +
      '<div class="skeleton skeleton-text" style="width:72%"></div>' +
      '<div class="skeleton skeleton-text" style="width:56%"></div>' +
      "</div>";
  }
  var d = await api("/api/drivers");
  if (!d || !d.categories) {
    body.innerHTML =
      '<div class="empty-state"><p>' +
      esc(t("drv_load_failed")) +
      "</p></div>";
    return;
  }
  _drvData = d;
  // 商店索引失败不阻塞驱动表单（可安装条目缺席而已）
  try {
    _drvStoreIndex = await ensureStoreIndex();
  } catch (e) {
    _drvStoreIndex = null;
  }
  if (_drvPending && _drvData.categories[_drvPending.category]) {
    _drvCategory = _drvPending.category;
  }
  if (!_drvData.categories[_drvCategory]) _drvCategory = "storage";
  _drvRender();
}

function _drvRender() {
  var body = document.getElementById("drvConfigBody");
  if (!body || !_drvData) return;
  var cats = Object.keys(_drvData.categories);
  var html =
    '<div class="view-toggle pkg-tabs drv-cats">' +
    cats
      .map(function (cat) {
        return (
          '<button class="view-btn pkg-tab' +
          (cat === _drvCategory ? " active" : "") +
          '" data-drv-cat="' +
          esc(cat) +
          '" onclick="switchDrvCategory(\'' +
          esc(cat) +
          "', this)\">" +
          "<span>" +
          esc(_drvCatLabel(cat)) +
          "</span></button>"
        );
      })
      .join("") +
    "</div>" +
    '<div id="drvCatBody">' +
    _drvCategoryHtml(_drvCategory) +
    "</div>";
  body.innerHTML = html;
  _drvAfterRender();
}

function _drvAfterRender() {
  var container = document.getElementById("drvCatBody");
  var hasDrivers =
    ((_drvData.categories[_drvCategory] || {}).drivers || []).length > 0;
  if (container && hasDrivers && typeof cfgAttachFilter === "function") {
    cfgAttachFilter(container, "drivers:" + _drvCategory);
  }
  // backend 选择器（统一渲染器行）：记录切换前值，供切换弹窗与回滚
  var sel = document.querySelector(
    '#drvConfigBody [data-ackey="ErisPulse.storage.backend"]',
  );
  if (sel) sel.dataset.prev = _drvData.backend || "sqlite";
  drvRefreshDriverStatus();
  if (_drvPending) {
    var pending = _drvPending;
    _drvPending = null;
    if (pending.name) {
      var card = document.getElementById("drvCard_" + pending.name);
      if (card) {
        card.classList.add("drv-card-focus");
        card.scrollIntoView({ block: "center", behavior: "smooth" });
        setTimeout(function () {
          card.classList.remove("drv-card-focus");
        }, 2400);
      }
    }
  }
}

export function switchDrvCategory(cat, btn) {
  if (!_drvData || !_drvData.categories[cat]) return;
  _drvCategory = cat;
  var bar = btn.closest(".view-toggle");
  if (bar) {
    bar.querySelectorAll(".view-btn").forEach(function (b) {
      b.classList.remove("active");
    });
  }
  btn.classList.add("active");
  var container = document.getElementById("drvCatBody");
  if (container) container.innerHTML = _drvCategoryHtml(cat);
  _drvAfterRender();
}

function _drvCategoryHtml(cat) {
  var drivers = (_drvData.categories[cat] || {}).drivers || [];
  var installable = cat === "storage" ? _drvInstallableHtml() : "";
  if (!drivers.length && !installable) {
    // 预留类目（client/server）与空类目：规划中文案，不报错
    var reserved = cat === "client" || cat === "server";
    return (
      '<div class="empty-state"><p>' +
      esc(t(reserved ? "drv_cat_planned" : "drv_empty")) +
      "</p></div>"
    );
  }
  var html = "";
  if (cat === "storage") html += _drvBackendBarHtml();
  html += drivers
    .map(function (drv) {
      return _drvCardHtml(cat, drv);
    })
    .join("");
  html += installable;
  return html;
}

// 未安装但商店索引 drivers 容器有的驱动：可检索行 + 安装按钮
//（包名与已列驱动条目去重；安装复用通用 pip 通道与驱动就位轮询）
function _drvInstallableHtml() {
  var idx = _drvStoreIndex;
  if (!idx || !idx.drivers || !_drvData) return "";
  var known = {};
  for (var cat in _drvData.categories) {
    var list = (_drvData.categories[cat] || {}).drivers || [];
    list.forEach(function (d) {
      if (d.package) known[String(d.package).toLowerCase()] = 1;
      (d.packages || []).forEach(function (p) {
        known[String(p).toLowerCase()] = 1;
      });
    });
  }
  var rows = "";
  for (var name in idx.drivers) {
    var it = idx.drivers[name] || {};
    var pkg = String(it.package || "");
    if (!pkg || known[pkg.toLowerCase()]) continue;
    var regName = String(name).toLowerCase();
    rows +=
      '<div class="fw-row sf-row"><div class="fw-label sf-label">' +
      esc(name) +
      '<div class="fw-desc">' +
      esc(pkg) +
      '</div></div><div class="fw-control sf-control">' +
      '<div class="fw-storage-drv" id="drvInstallStatus_' +
      esc(regName) +
      '" data-backend="' +
      esc(regName) +
      '" data-packages="' +
      esc(pkg) +
      '"><span class="fw-storage-drv-text">' +
      esc(t("fw_storage_drv_checking")) +
      "</span></div></div></div>";
  }
  if (!rows) return "";
  return (
    '<div class="fw-section drv-card"><div class="fw-section-title">' +
    esc(t("drv_installable")) +
    '</div><div class="fw-section-body">' +
    rows +
    "</div></div>"
  );
}

// backend 选择器：统一渲染器规范 label 行，只列已注册驱动
//（注册信息不可得的旧 SDK 回退全量条目）；生效后端静态色点在卡片头
function _drvBackendBarHtml() {
  var drivers = _drvData.categories.storage.drivers || [];
  var backend = _drvData.backend || "sqlite";
  var registered = drivers.filter(function (drv) {
    return drv.registered;
  });
  var opts = (registered.length ? registered : drivers).map(function (drv) {
    return drv.name;
  });
  if (opts.indexOf(backend) === -1) opts.unshift(backend);
  var row = renderSchemaField(
    "backend",
    {
      type: "string",
      widget: "select",
      options: opts,
      description: t("drv_backend_desc"),
    },
    backend,
    "ErisPulse.storage",
    { saveFn: "saveDrvBackend", saveTitle: t("save") },
  );
  return (
    '<div class="fw-section drv-card drv-backend-card">' +
    '<div class="fw-section-title drv-card-title">' +
    '<span class="fw-storage-card-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></svg></span>' +
    '<span class="fw-storage-card-name">' +
    esc(t("drv_backend_label")) +
    '</span><span class="st-ind drv-backend-ind">' +
    esc(t("drv_backend_active").replace("{backend}", backend)) +
    "</span></div>" +
    '<div class="fw-section-body drv-card-body">' +
    row +
    "</div></div>"
  );
}

function _drvCardHtml(cat, drv) {
  var name = drv.name;
  var def = cat === "storage" ? _DRV_STORAGE_CARDS[name] : null;
  var label = def ? t(def.labelKey) : name;
  var icon = def ? def.icon : _DRV_GENERIC_ICON;
  var status = "";
  if (drv.active) {
    status =
      '<span class="st-ind drv-card-active">' + esc(t("drv_active")) + "</span>";
  } else if (!drv.registered) {
    status =
      '<span class="st-ind is-off">' + esc(t("drv_unregistered")) + "</span>";
  }
  // storage 沿用已发布配置契约；其余类目走 ErisPulse.drivers.<类目>.<注册名>
  var keyPrefix =
    (cat === "storage" ? "ErisPulse.storage." : "ErisPulse.drivers." + cat + ".") +
    name;
  var schema =
    drv.schema && drv.schema.fields ? drv.schema : _drvLegacySchema(cat, name);
  var fieldsHtml = "";
  if (schema && schema.fields && Object.keys(schema.fields).length) {
    fieldsHtml =
      '<div class="fw-storage-card-fields" data-cfgbind-root data-cfgbind-prefix="' +
      esc(keyPrefix) +
      '">' +
      renderSchemaFields(schema.fields, drv.values || {}, keyPrefix, {
        saveFn: "saveDrvField",
        saveTitle: t("save"),
        groupLabels: schema.group_labels,
      }) +
      "</div>";
  }
  // use_global_db 为 storage 级键，仅 SQLite 卡片展示
  var globalRow = "";
  if (cat === "storage" && name === "sqlite") {
    globalRow = renderSchemaField(
      "use_global_db",
      {
        type: "boolean",
        widget: "switch",
        description: drvFieldDesc("storage.use_global_db"),
      },
      !!_drvData.use_global_db,
      "ErisPulse.storage",
      { saveFn: "saveDrvField", saveTitle: t("save") },
    );
  }
  var statusRow =
    '<div class="fw-storage-drv" id="drvStatus_' +
    esc(name) +
    '" data-backend="' +
    esc(name) +
    '" data-packages="' +
    esc((drv.packages || []).join(",")) +
    '"><span class="fw-storage-drv-text">' +
    esc(t("fw_storage_drv_checking")) +
    "</span></div>";
  // 导入备份作用于当前运行后端：仅在生效卡片提供
  var actions = drv.active
    ? '<div class="fw-storage-actions"><button class="btn btn-secondary btn-sm" onclick="drvImportBackup()">' +
      _DRV_IMPORT_SVG +
      esc(t("fw_storage_import")) +
      "</button></div>"
    : "";
  // 卡片即 fw-section：标题栏可折叠，字段行接入配置筛选（与其余配置分区同口径）
  return (
    '<div class="fw-section drv-card" id="drvCard_' +
    esc(name) +
    '" data-driver="' +
    esc(name) +
    '"><div class="fw-section-title drv-card-title">' +
    '<span class="fw-storage-card-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    icon +
    "</svg></span>" +
    '<span class="fw-storage-card-name">' +
    esc(label) +
    "</span>" +
    status +
    "</div>" +
    '<div class="fw-section-body drv-card-body">' +
    fieldsHtml +
    globalRow +
    statusRow +
    actions +
    "</div></div>"
  );
}

// 驱动就绪状态：按端点给出的依赖包清单比对已装包（包名小写）；零依赖直接就绪
export async function drvRefreshDriverStatus() {
  var els = document.querySelectorAll("#drvConfigBody .fw-storage-drv");
  if (!els.length) return;
  var installed = null;
  for (var i = 0; i < els.length; i++) {
    var el = els[i];
    var pkgs = (el.dataset.packages || "").split(",").filter(Boolean);
    if (!pkgs.length) {
      el.className = "fw-storage-drv ok";
      el.innerHTML =
        _DRV_CHECK_SVG +
        '<span class="fw-storage-drv-text">' +
        esc(t("fw_storage_drv_none")) +
        "</span>";
      continue;
    }
    if (!installed) {
      installed = {};
      try {
        var d = await api("/api/packages");
        (d && d.packages ? d.packages : []).forEach(function (p) {
          installed[String(p.name || "").toLowerCase()] = 1;
        });
      } catch (e) {}
    }
    var missing = pkgs.filter(function (p) {
      return !installed[p.toLowerCase()];
    });
    el.dataset.missing = missing.join(",");
    if (!missing.length) {
      el.className = "fw-storage-drv ok";
      el.innerHTML =
        _DRV_CHECK_SVG +
        '<span class="fw-storage-drv-text">' +
        esc(t("fw_storage_drv_ok")) +
        "</span>";
    } else {
      el.className = "fw-storage-drv warn";
      el.innerHTML =
        _DRV_WARN_SVG +
        '<span class="fw-storage-drv-text">' +
        esc(t("fw_storage_drv_missing").replace("{pkgs}", missing.join(", "))) +
        '</span><button class="btn btn-primary btn-sm" onclick="drvInstallDriver(this)">' +
        esc(t("fw_storage_drv_install")) +
        "</button>";
    }
  }
}

// 经通用 pip 安装通道装缺失驱动；任务进度照常走 install_progress 活动中心
export async function drvInstallDriver(btn) {
  var el = btn.closest(".fw-storage-drv");
  if (!el) return;
  var backend = el.dataset.backend || "";
  var missing = (el.dataset.missing || "").split(",").filter(Boolean);
  var pkgs = (el.dataset.packages || "").split(",").filter(Boolean);
  if (!missing.length) return;
  btn.disabled = true;
  btn.textContent = t("installing");
  var d = await api("/api/packages/install", {
    method: "POST",
    body: JSON.stringify({ packages: missing }),
  });
  if (d && d.success && d.task_id) {
    _installTaskIds.set(d.task_id, t("fw_storage_drv_task"));
    _pollDrvDriver(backend, pkgs, 60);
  } else {
    btn.disabled = false;
    btn.textContent = t("fw_storage_drv_install");
    toast(
      t("install_failed") + ": " + ((d && d.error) || t("unknown_error")),
      "er",
    );
  }
}

// ws 的 install_progress 只喂活动面板，不回本卡片——轮询已装包等驱动就位后刷新
async function _pollDrvDriver(backend, pkgs, tries) {
  for (var i = 0; i < tries; i++) {
    await new Promise(function (r) {
      setTimeout(r, 3000);
    });
    var d = await api("/api/packages");
    var installed = {};
    (d && d.packages ? d.packages : []).forEach(function (p) {
      installed[String(p.name || "").toLowerCase()] = 1;
    });
    var missing = pkgs.filter(function (p) {
      return !installed[p.toLowerCase()];
    });
    if (!missing.length) {
      toast(t("fw_storage_drv_done"), "ok");
      loadDriverConfig();
      return;
    }
  }
  toast(t("install_failed"), "er");
}

// 字段保存：PUT /api/drivers/config（后端 immediate=True）；存储键保存后串联重启引导
export async function saveDrvField(el) {
  if (!el) return;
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
  var d = await api("/api/drivers/config", {
    method: "PUT",
    body: JSON.stringify({ key: ackey, value: val }),
  });
  if (d && d.success) {
    el.style.border = "2px solid var(--ok-c)";
    setTimeout(function () {
      el.style.border = "";
    }, 1200);
    toast(t("config_saved"), "ok");
    if (window._cfgDirtyKeys) {
      _cfgDirtyKeys.delete(ackey);
      if (typeof _cfgUpdateSaveDot === "function") _cfgUpdateSaveDot();
    }
    _drvCacheValue(ackey, val);
    if (ackey.indexOf("ErisPulse.storage.") === 0 && typeof fwPromptRestart === "function") {
      fwPromptRestart();
    }
  } else {
    toast(
      t("save_failed") + ": " + ((d && d.error) || t("unknown_error")),
      "er",
    );
  }
}

// 保存成功后同步本地缓存，重渲染不回显旧值
function _drvCacheValue(ackey, val) {
  if (!_drvData) return;
  var parts = String(ackey).split(".");
  if (parts[0] !== "ErisPulse" || parts.length < 3) return;
  var cat = parts[1];
  var nameIdx = 2;
  if (cat === "drivers") {
    cat = parts[2];
    nameIdx = 3;
    if (parts.length < 4) return;
  }
  if (cat === "storage" && parts[2] === "use_global_db") {
    _drvData.use_global_db = !!val;
    return;
  }
  if (cat === "storage" && parts[2] === "backend") {
    _drvData.backend = String(val);
    return;
  }
  var drivers = ((_drvData.categories || {})[cat] || {}).drivers || [];
  for (var i = 0; i < drivers.length; i++) {
    if (drivers[i].name === parts[nameIdx]) {
      drivers[i].values = drivers[i].values || {};
      var node = drivers[i].values;
      var path = parts.slice(nameIdx + 1);
      for (var j = 0; j < path.length - 1; j++) {
        if (!node[path[j]] || typeof node[path[j]] !== "object") node[path[j]] = {};
        node = node[path[j]];
      }
      node[path[path.length - 1]] = val;
      return;
    }
  }
}

// backend 选择器脏键清除：切换完成/取消/失败都不留未保存标记
function _drvClearBackendDirty() {
  if (!window._cfgDirtyKeys) return;
  _cfgDirtyKeys.delete("ErisPulse.storage.backend");
  if (typeof _cfgUpdateSaveDot === "function") _cfgUpdateSaveDot();
}

// backend 切换：保留切换前弹窗（导出原后端/直切/取消）。导出读的是此刻仍在
// 运行的原后端（新后端要重启才生效），所以导出必须排在保存之前
export async function saveDrvBackend(el) {
  var prev = String(el.dataset.prev || "");
  var next = String(el.value);
  if (next === prev) return;
  var choice = await showModal(
    t("fw_storage_switch_title"),
    t("fw_storage_switch_text")
      .replace("{from}", esc(prev))
      .replace("{to}", esc(next)),
    [
      { label: t("fw_storage_switch_export"), value: "export", primary: true },
      { label: t("fw_storage_switch_direct"), value: "direct" },
      { label: t("cancel"), value: null },
    ],
  );
  if (!choice) {
    el.value = prev;
    _drvClearBackendDirty();
    return;
  }
  if (choice === "export" && !(await exportBackup())) {
    // 没导出成功就先不切：真要切，再选一次后端走「直接切换」
    el.value = prev;
    _drvClearBackendDirty();
    return;
  }
  var d = await api("/api/drivers/config", {
    method: "PUT",
    body: JSON.stringify({ key: "ErisPulse.storage.backend", value: next }),
  });
  if (d && d.success) {
    el.dataset.prev = next;
    _drvClearBackendDirty();
    toast(t("config_saved"), "ok");
    await drvAfterBackendSwitch(next);
  } else {
    el.value = prev;
    _drvClearBackendDirty();
    toast(
      t("save_failed") + ": " + ((d && d.error) || t("unknown_error")),
      "er",
    );
  }
}

// 切换存储后端：重渲染出对应卡片；缺驱动时主动询问是否立即安装；
// 驱动询问结束后串联重启引导（后端切换需重启生效）
export async function drvAfterBackendSwitch(backend) {
  await loadDriverConfig();
  var el = document.getElementById("drvStatus_" + backend);
  var missing = ((el && el.dataset.missing) || "").split(",").filter(Boolean);
  if (missing.length) {
    var ok = await confirm2(
      t("fw_storage_drv_ask_title"),
      t("fw_storage_drv_ask_text")
        .replace("{backend}", backend)
        .replace("{pkgs}", missing.join(", ")),
    );
    if (ok) {
      var btn = el.querySelector("button");
      if (btn) drvInstallDriver(btn);
    }
  }
  if (typeof fwPromptRestart === "function") fwPromptRestart();
}

// 存储卡片的「导入备份」：选备份文件，交给设置页的通用导入流程
export function drvImportBackup() {
  if (!authed) return showLogin();
  var input = document.createElement("input");
  input.type = "file";
  input.accept = ".json,application/json";
  input.onchange = function () {
    importBackup(input);
  };
  input.click();
}

// 安装引导跳转：配置管理页驱动 tab，选中对应类目并定位驱动卡片
export function gotoDriverConfig(category, name) {
  if (!authed) return showLogin();
  _drvPending = { category: category || "storage", name: name || "" };
  go("config");
  var btn = document.querySelector('#p-config [data-tab="cfg-drivers"]');
  if (btn) btn.click();
}