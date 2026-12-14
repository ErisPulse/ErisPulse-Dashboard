// ErisPulse Dashboard – pages/framework

import { renderSchemaFields } from "../components/schema-form.js";

export async function restartFramework() {
  if (!authed) return showLogin();
  closeSettings();
  const ok = await confirm2(t("restart"), t("restart_confirm"));
  if (!ok) return;
  toast(t("restart_success"), "");
  const d = await api("/api/restart", { method: "POST" });
  if (!d || !d.success) {
    toast(t("restart_failed"), "er");
  }
}

// 保存后需重启框架才生效的配置键前缀（storage.backend 不支持热切换）
const RESTART_REQUIRED = [
  "ErisPulse.storage.backend",
  "ErisPulse.storage.sqlite",
  "ErisPulse.storage.use_global_db",
  "ErisPulse.server.",
];

function fwNeedsRestart(fk) {
  return RESTART_REQUIRED.some(function (p) {
    return fk.startsWith(p);
  });
}

// 重启生效键保存后的引导：立即重启走 restartFramework，稍后仅提示
export async function fwPromptRestart() {
  const choice = await showModal(
    t("fw_restart_needed_title"),
    t("fw_restart_needed_text"),
    [
      { label: t("fw_restart_later"), value: "later" },
      { label: t("fw_restart_now"), value: "restart", primary: true },
    ],
  );
  if (choice === "restart") {
    restartFramework();
    return;
  }
  toast(t("restart_required_hint"), "");
}

const _fwDefaults = {
  server: {
    host: "0.0.0.0",
    port: 8000,
    auto_start: true,
    ssl_certfile: null,
    ssl_keyfile: null,
    ssl_cert: null,
    ssl_key: null,
    proxy_headers: true,
    forwarded_allow_ips: "",
  },
  logger: {
    level: "INFO",
    format: "rich",
    log_files: [],
    log_dir: "",
    log_rotation: "size",
    log_max_size_mb: 10,
    log_backup_count: 5,
    log_rotation_when: "midnight",
    memory_limit: 1000,
    exclude_levels: [],
  },
  modules: {},
  adapters: {},
  event: {
    overrides: {
      message: {},
      notice: {},
      request: {},
      meta: {},
      command: {},
      acl: {},
      acl_default_allow: true,
    },
    message: { ignore_self: true },
    command: {
      prefix: "/",
      case_sensitive: true,
      allow_space_prefix: false,
      must_at_bot: false,
    },
    wait_reply: {
      block: true,
      cmdpass: false,
    },
  },
  master: { users: {} },
  framework: {
    enable_lazy_loading: true,
    plugins_dir: "plugins",
    uninit_timeout: 30,
    strict_mode: 0,
    strict_mode_exceptions: { modules: [], adapters: [] },
    handler_max_concurrency: 64,
    proactive_gc_interval: 300,
    proactive_gc_generation: 0,
    proactive_gc_full_every: 20,
    proactive_gc_memory_growth_mb: 32,
    proactive_gc_idle_only: false,
    proactive_gc_gen0_min: 500,
    offline_bot_expiry: 3600,
  },
  i18n: { language: "auto" },
  scope: {
    default_allow: true,
    cache_size: 1024,
    platforms: {},
    bots: {},
    sessions: {},
    identity: {
      adapters: {},
      bots: {},
      sessions: {},
      users: {},
    },
    actions: {},
  },
  interaction: { checkpoint_ttl: 86400 },
  transcript: {
    enabled: true,
    max_per_session: 50,
    ttl_hours: 168,
    self_echo: "bot",
  },
};;

// 设置页「框架行为」与本页共用同一份选项与默认值：两处各写一份曾漂移过
// （日志等级一边缺 TRACE / EVENT、多出不存在的 SUCCESS，默认值一边对不上）。
// 显示可以各不相同，定义只在这里维护。
export function fwFieldOptions(key) {
  const widget = _fwFieldWidgets[key];
  return widget && widget.widget === "select" ? widget.options.slice() : null;
}

export function fwFieldDefault(key) {
  var node = _fwDefaults;
  for (const part of String(key).split(".")) {
    if (node === null || typeof node !== "object" || !(part in node)) return undefined;
    node = node[part];
  }
  return node;
}

const _fwFieldDescs = {
  "server.host": "监听地址",
  "server.port": "监听端口",
  "server.auto_start": "初始化时自动启动 HTTP 路由服务器",
  "server.ssl_certfile": "SSL 证书文件路径，设为 null 则不使用 SSL；建议在 设置 › 安全 页管理",
  "server.ssl_keyfile": "SSL 密钥文件路径；建议在 设置 › 安全 页管理",
  "server.ssl_cert": "内联 PEM 证书内容（优先于 ssl_certfile，适合容器/无文件系统场景）；建议在 设置 › 安全 页管理",
  "server.ssl_key": "内联 PEM 密钥内容（优先于 ssl_keyfile）；建议在 设置 › 安全 页管理",
  "server.proxy_headers":
    "信任反向代理转发头（X-Forwarded-*）: HTTPS 反代后重定向地址借此还原真实协议；改动需重启",
  "server.forwarded_allow_ips":
    '信任转发头的对端 IP（逗号分隔）；留空沿用默认（环境变量 FORWARDED_ALLOW_IPS，否则仅本机回环），隧道/远端代理直连需配置（如 "*"）',
  "logger.level": "日志级别: TRACE / DEBUG / INFO / EVENT / WARNING / ERROR / CRITICAL",
  "logger.log_files": '日志文件列表（显式路径，不分段），如 ["logs/app.log"]；与 log_dir 互斥且优先',
  "logger.log_dir": "日志输出目录（自动创建），写入 erispulse.log 并按 log_rotation 自动分段",
  "logger.log_rotation": "分段方式: size（按大小）/ date（按时间）/ none（不分段）",
  "logger.log_max_size_mb": "size 模式单文件大小上限（MB），超过后轮转为备份",
  "logger.log_backup_count": "保留的历史日志文件数，超出最旧的自动删除",
  "logger.log_rotation_when": "date 模式轮转周期: S / M / H / D / midnight（每天零点）",
  "logger.memory_limit": "内存日志条数上限",
  "logger.exclude_levels": '屏蔽指定日志等级（完全丢弃），如 ["EVENT"] 隐藏消息收发内容保护隐私',
  "event.overrides.acl_default_allow": "ACL 兜底：true = 未配置 ACL 的命令放行；false = 严格模式（无 ACL 即拒）",
  "event.message.ignore_self": "忽略机器人自身发出的消息",
  "event.command.prefix": "命令触发前缀",
  "event.command.case_sensitive": "命令是否区分大小写",
  "event.command.allow_space_prefix": "是否允许命令前缀前有空格",
  "event.command.must_at_bot": "是否必须 @Bot 才能触发命令",
  "master.users": "框架主人：dict 按平台指定，list 为全局主人（所有平台生效）；支持热更新",
  "framework.enable_lazy_loading": "是否启用模块懒加载（按需加载）",
  "framework.plugins_dir": "本地插件文件夹（相对项目根目录，字符串或列表）",
  "framework.uninit_timeout": "优雅关闭总超时时间（秒），超过后强制终止；0 表示不设超时",
  "framework.strict_mode":
    "严格模式：0=宽松（仅警告，默认）/ 1=严格-跳过不合规组件 / 2=严格-致命（中止启动）",
  "framework.strict_mode_exceptions.modules": "严格模式豁免的模块名列表",
  "framework.strict_mode_exceptions.adapters": "严格模式豁免的适配器名列表",
  "framework.handler_max_concurrency": "事件处理器最大并发数（同时运行的 Task 数量，0 表示无限制），支持热更新",
  "framework.proactive_gc_interval": "主动 GC 间隔（秒，支持小数），0 表示禁用；变更即时重启任务",
  "framework.proactive_gc_generation": "常规轮次回收分代（0/1/2），0 保持轻量；深度回收由 full_every 周期触发",
  "framework.proactive_gc_full_every": "每 N 轮做一次全量回收，0 表示禁用；受内存增长门限约束",
  "framework.proactive_gc_memory_growth_mb": "全量回收的内存增长门限（MB），0 表示不设门限",
  "framework.proactive_gc_idle_only": "开启后事件洪峰时跳过 Python GC，避免停顿与消息处理竞争",
  "framework.proactive_gc_gen0_min": "gen0 垃圾量低于此值直接跳过回收（空转近乎零开销），0 表示始终回收",
  "framework.offline_bot_expiry": "离线 Bot 过期时间（秒），超过自动清除，0 表示不过期",
  "i18n.language": "语言设置（auto 为自动检测）",
  "scope.default_allow": "作用域全局兜底：false = 隐式拒绝严格模式（不影响出站维度）",
  "scope.cache_size": "作用域判定 LRU 缓存大小",
  "interaction.checkpoint_ttl": "对话自动检查点过期秒数，重启恢复时超期存档被丢弃",
  "transcript.enabled": "是否启用会话收件箱自动记录",
  "transcript.max_per_session": "每会话保留消息条数上限",
  "transcript.ttl_hours": "记录全局过期时间（小时），过期惰性清理",
  "transcript.self_echo":
    "入站 bot 自发消息的记录方式: bot（记为 bot，默认）/ skip（不记录）/ user（记为用户）",
  "event.wait_reply.block":
    "wait_reply 命中用户回复后是否阻断向低优先级处理器传播（默认开）",
  "event.wait_reply.cmdpass":
    "wait_reply 等待期间是否跳过命令匹配: true 时等待吞掉一切文本、命令不执行；默认 false，命中已注册命令会放行执行",
};;

const _fwFieldWidgets = {
  "logger.level": {
    widget: "select",
    options: ["TRACE", "DEBUG", "INFO", "EVENT", "WARNING", "ERROR", "CRITICAL"],
  },
  "logger.format": { widget: "select", options: ["rich", "plain", "json"] },
  "logger.log_rotation": {
    widget: "select",
    options: ["size", "date", "none"],
  },
  "logger.log_rotation_when": {
    widget: "select",
    options: ["midnight", "S", "M", "H", "D"],
  },
  "transcript.self_echo": {
    widget: "select",
    options: ["bot", "skip", "user"],
  },
  "framework.strict_mode": {
    widget: "select",
    options: [0, 1, 2],
  },
  "i18n.language": {
    widget: "select",
    // 取值跟随界面的支持语言列表（core/i18n.js），另加 auto。渲染时才取：
    // 页面模块的导出要等 main.js 全部导入完才挂到 window
    get options() {
      return ["auto"].concat(SUPPORTED_LANGS);
    },
  },
};;

export function _buildFwKnownKeys() {
  if (_fwKnownKeys) return _fwKnownKeys;
  _fwKnownKeys = {};
  (function walk(obj, prefix) {
    for (var k in obj) {
      var key = prefix ? prefix + "." + k : k;
      var v = obj[k];
      if (v !== null && typeof v === "object" && !Array.isArray(v)) {
        walk(v, key);
      } else {
        _fwKnownKeys[key] = true;
      }
    }
  })(_fwDefaults, "");
  return _fwKnownKeys;
}

export function fwFieldDesc(fullKey) {
  const enKey = "fw_field_" + fullKey.replace(/\./g, "_");
  const en = t(enKey);
  if (en !== enKey) return en;
  const desc = _fwFieldDescs[fullKey];
  return desc || "";
}

export function fwSectionI18nKey(key) {
  const i18nKey = "fw_section_" + key.replace(/\./g, "_");
  const label = t(i18nKey);
  return label !== i18nKey ? label : key.replace(/\./g, " › ");
}

let _fwCfgLoaded = false;

// 框架节声明式 schema（SDK FrameworkConfig，经 /api/framework/schema）；
// 旧 SDK 无此 API 时为 null，回退 _fwDefaults/_fwFieldDescs 兜底描述表
var _fwSchema = null;

export async function loadFrameworkConfig() {
  if (!_fwCfgLoaded) uxSkeleton("fwConfigBody", 5);
  _fwCfgLoaded = true;
  const [c, s] = await Promise.all([
    api("/api/config"),
    api("/api/framework/schema"),
  ]);
  if (!c || !c.config) return;
  _fwSchema = s && s.schema && s.schema.fields ? s.schema : null;
  const live = c.config["ErisPulse"] || {};
  const merged = deepMerge(live, _fwDefaults);
  window._fwData = merged;
  const body = document.getElementById("fwConfigBody");
  if (!body) return;
  // 存储分区归配置管理页「驱动」tab（pages/drivers.js），本页不再渲染
  var sections = flattenFwSections(merged).filter(function (s) {
    return s.key !== "storage" && s.key.indexOf("storage.") !== 0;
  });
  if (_fwSchema) {
    // framework 节整节走声明式 schema（含嵌套 dataclass 子树），
    // 不再按 flatten 的叶子分区渲染；默认值取 schema.default
    var fwIdx = sections.findIndex(function (s) {
      return s.key === "framework";
    });
    sections = sections.filter(function (s) {
      return s.key !== "framework" && s.key.indexOf("framework.") !== 0;
    });
    var fwSec = { key: "framework", values: live.framework || {}, schema: _fwSchema };
    if (fwIdx >= 0) sections.splice(Math.min(fwIdx, sections.length), 0, fwSec);
    else sections.push(fwSec);
  }
  body.innerHTML =
    '<div class="fw-add-field-bar"><button class="btn btn-secondary btn-sm" onclick="addFwField()">+ ' +
    t("fw_add_field") +
    "</button></div>" +
    sections.map((s) => renderFwSection(s)).join("");
  if (typeof cfgAttachFilter === "function") cfgAttachFilter(body, "framework");
  loadFrameworkVersions();
}

export async function addFwField() {
  // 已知 section 下拉直选（手滑写错键名会静默写出错误嵌套），自定义仍可手输
  var sections = Object.keys(_buildFwKnownKeys())
    .map(function (k) {
      return k.split(".")[0];
    })
    .filter(function (v, i, arr) {
      return arr.indexOf(v) === i;
    })
    .sort();
  var html =
    '<select class="fw-input" id="fwAddSection" style="width:100%">' +
    sections
      .map(function (s) {
        return '<option value="' + esc(s) + '">' + esc(s) + "</option>";
      })
      .join("") +
    '<option value="__custom__">' + esc(t("fw_add_field_custom_section")) + "</option>" +
    "</select>" +
    '<input class="fw-input" id="fwAddSectionCustom" style="width:100%;margin-top:8px;display:none" placeholder="' +
    esc(t("fw_add_field_section_hint")) +
    '"/>';
  var pending = showModal(t("fw_add_field"), html, [
    { label: t("cancel"), value: null },
    { label: t("ok"), value: true, primary: true },
  ]);
  var selEl = document.getElementById("fwAddSection");
  if (selEl) {
    selEl.onchange = function () {
      var custom = document.getElementById("fwAddSectionCustom");
      if (custom) custom.style.display = this.value === "__custom__" ? "" : "none";
    };
  }
  var choice = await pending;
  if (!choice) return;
  var sectionKey =
    selEl && selEl.value === "__custom__"
      ? ((document.getElementById("fwAddSectionCustom") || {}).value || "").trim()
      : selEl
        ? selEl.value
        : "";
  if (!sectionKey) return;
  var fieldName = await prompt2(
    t("fw_add_field"),
    t("fw_add_field_name_hint"),
    "",
  );
  if (!fieldName) return;
  fieldName = fieldName.trim();
  var fullKey = "ErisPulse." + sectionKey + "." + fieldName;
  var value = await prompt2(
    t("fw_add_field"),
    t("fw_add_field_value_hint"),
    "",
  );
  if (value === null) return;
  var parsedValue = value;
  try {
    parsedValue = JSON.parse(value);
  } catch (e) {
    // keep as string
  }
  var d = await api("/api/config", {
    method: "PUT",
    body: JSON.stringify({ key: fullKey, value: parsedValue }),
  });
  if (d && d.success) {
    toast(t("config_saved"), "ok");
    loadFrameworkConfig();
  } else {
    toast(t("save_failed") + ": " + (d ? d.error : t("unknown_error")), "er");
  }
}

const _FW_SCOPE_TREE_KEYS = [
  "scope.platforms",
  "scope.bots",
  "scope.sessions",
  "scope.identity",
  "scope.actions",
];

function _countScopeLeaves(node) {
  var keys = Object.keys(node || {});
  if (!keys.length) return 0;
  var children = 0;
  var hasChild = false;
  keys.forEach(function (k) {
    var v = node[k];
    if (v && typeof v === "object" && !Array.isArray(v)) {
      hasChild = true;
      children += _countScopeLeaves(v);
    }
  });
  return hasChild ? children : 1;
}

export function flattenFwSections(obj, prefix) {
  prefix = prefix || "";
  var knownKeys = _buildFwKnownKeys();
  const sections = [];
  for (const [k, v] of Object.entries(obj)) {
    if (k === "ErisPulse") continue;
    const key = prefix ? prefix + "." + k : k;
    if (
      v !== null &&
      typeof v === "object" &&
      !Array.isArray(v) &&
      _FW_SCOPE_TREE_KEYS.indexOf(key) !== -1
    ) {
      sections.push({ key, scopeTree: v });
      continue;
    }
    if (v !== null && typeof v === "object" && !Array.isArray(v)) {
      const allLeaf = Object.values(v).every(
        (x) => x === null || typeof x !== "object" || Array.isArray(x),
      );
      if (allLeaf) {
        var annotated = {};
        for (var fk in v) {
          var fullKey = key + "." + fk;
          var isKnown =
            !!knownKeys[fullKey] ||
            fullKey.startsWith("adapters.") ||
            fullKey.startsWith("modules.");
          annotated[fk] = { value: v[fk], known: isKnown };
        }
        sections.push({ key, values: annotated });
      } else {
        // 混合类型：先收集原始值（boolean/number/string/array）为当前 section
        var annotated = {};
        for (var fk in v) {
          var fv = v[fk];
          if (fv === null || typeof fv !== "object" || Array.isArray(fv)) {
            var fullKey = key + "." + fk;
            var isKnown =
              !!knownKeys[fullKey] ||
              fullKey.startsWith("adapters.") ||
              fullKey.startsWith("modules.");
            annotated[fk] = { value: fv, known: isKnown };
          }
        }
        if (Object.keys(annotated).length > 0) {
          sections.push({ key, values: annotated });
        }
        sections.push(...flattenFwSections(v, key));
      }
    }
  }
  return sections;
}

export function renderFwSection(s) {
  const displayName = fwSectionI18nKey(s.key);
  var built = _fwSectionFields(s);
  // 统一声明式渲染器（components/schema-form.js）：与组件配置/驱动配置同构
  const rows = Object.keys(built.fields).length
    ? renderSchemaFields(
        built.fields,
        built.values,
        "ErisPulse." + s.key,
        _fwRenderOpts(),
      )
    : "";
  // 作用域动态子树：只给绑定计数与入口，不逐字段展开（避免未知字段噪声）
  var body;
  if (s.scopeTree) {
    var scopeCount = _countScopeLeaves(s.scopeTree);
    body =
      '<div class="fw-section-empty"><span>' +
      esc(
        scopeCount > 0
          ? t("fw_scope_bindings").replace("{n}", scopeCount)
          : t("fw_scope_empty"),
      ) +
      '</span><button class="btn btn-secondary btn-sm" onclick="goScopeAdd()">' +
      esc(t("fw_scope_go_add")) +
      "</button></div>";
  } else if (!rows) {
    var isScopeTable = s.key.indexOf("scope.") === 0;
    if (isScopeTable) {
      body =
        '<div class="fw-section-empty"><span>' +
        esc(t("fw_scope_empty")) +
        '</span><button class="btn btn-secondary btn-sm" onclick="goScopeAdd()">' +
        esc(t("fw_scope_go_add")) +
        "</button></div>";
    } else {
      body =
        '<div class="fw-section-empty"><span>' +
        esc(t("fw_section_empty")) +
        "</span></div>";
    }
  } else {
    body = rows;
  }
  return (
    '<div class="fw-section"><div class="fw-section-title">' +
    esc(displayName) +
    '</div><div class="fw-section-body">' +
    body +
    "</div></div>"
  );
}

// 分区字段表：framework 节优先声明式 schema（SDK FrameworkConfig），
// 其余分区与旧 SDK 回退由值类型 + 兜底描述表合成同形状描述
function _fwSectionFields(s) {
  var fields = {};
  var values = {};
  var order = 1;
  var schemaFields = s.schema && s.schema.fields ? s.schema.fields : null;
  for (var fk in s.values) {
    var info = s.values[fk];
    var val =
      info && typeof info === "object" && "value" in info ? info.value : info;
    var known =
      info && typeof info === "object" && "known" in info ? info.known : true;
    values[fk] = val;
    if (schemaFields && schemaFields[fk]) {
      fields[fk] = schemaFields[fk];
    } else {
      fields[fk] = _fwFallbackField(
        s.key + "." + fk,
        val,
        schemaFields ? false : known,
        order++,
      );
    }
  }
  if (schemaFields) {
    for (var sk in schemaFields) {
      if (!(sk in fields)) fields[sk] = schemaFields[sk];
    }
  }
  return { fields: fields, values: values };
}

// 旧 SDK 兜底字段描述（值类型推断控件；描述取 i18n / _fwFieldDescs）
function _fwFallbackField(descKey, val, known, order) {
  var tp = val === null ? "null" : Array.isArray(val) ? "list" : typeof val;
  var fs = { description: fwFieldDesc(descKey), order: order || 100 };
  var widgetDef = _fwFieldWidgets[descKey];
  if (widgetDef && widgetDef.widget === "select") {
    fs.type = typeof val === "number" ? "number" : "string";
    fs.widget = "select";
    fs.options = widgetDef.options;
  } else if (tp === "boolean") {
    fs.type = "boolean";
    fs.widget = "switch";
  } else if (tp === "number") {
    fs.type = "number";
    fs.widget = "number";
  } else if (tp === "list") {
    fs.type = "array";
    fs.widget = "list";
  } else if (tp === "object") {
    fs.type = "object";
    fs.widget = "textarea";
    fs.rows = 2;
  } else {
    fs.type = "string";
    fs.widget = "text";
    if (val === null) fs.placeholder = "null";
  }
  if (!known) fs._unknown = true;
  return fs;
}

// 框架面渲染选项：键属性 data-fk / 类型属性 data-tp（不进组件配置脏键跟踪），
// 行级扩展保留未知键徽标与重置/删除按钮；list 沿用框架列表控件（单值存字符串）
function _fwRenderOpts() {
  return {
    saveFn: "saveFwConfig",
    saveTitle: t("save"),
    keyAttr: "data-fk",
    tpAttr: "data-tp",
    widgets: {
      list: function (name, schema, value, fullKey) {
        return renderFwListField(fullKey, value);
      },
    },
    rowClass: function (name, fullKey, fs) {
      return fs._unknown ? "fw-row-unknown" : "";
    },
    labelExtra: function (name, fullKey, fs) {
      if (!fs._unknown) return "";
      return (
        '<span class="fw-unknown-badge" title="' +
        esc(t("fw_unknown_field_desc")) +
        '">' +
        esc(t("fw_unknown_field")) +
        "</span>"
      );
    },
    rowExtra: function (name, fullKey, fs) {
      var known = !fs._unknown;
      return (
        '<button class="btn-icon sf-reset-btn" type="button" onclick="resetFwField(\'' +
        esc(fullKey) +
        '\')" title="' +
        esc(known ? t("fw_reset_default") : t("fw_delete_field")) +
        '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 11-2.12-9.36L23 10"/></svg></button>'
      );
    },
  };
}

// 空作用域表「去添加」：跳权限控制页 scope 分区（完整编辑器在那里）
export function goScopeAdd() {
  go("master");
  setTimeout(function () {
    if (typeof loadPermPage === "function") loadPermPage();
  }, 0);
}

export function renderFwListField(fk, val) {
  if (!Array.isArray(val)) val = [val];
  var itemsHtml = val
    .map(function (item, i) {
      return (
        '<div class="fw-list-item">' +
        '<input class="fw-input fw-list-input" type="text" value="' +
        esc(String(item)) +
        '" data-fk="' +
        esc(fk) +
        '" data-idx="' +
        i +
        '">' +
        '<button class="kv-btn kv-btn-del" onclick="removeFwListItem(this)" title="' + t("delete") + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>' +
        "</div>"
      );
    })
    .join("");
  return (
    '<div class="fw-list-field" data-fk="' +
    esc(fk) +
    '">' +
    itemsHtml +
    '<button class="btn btn-secondary btn-xs fw-list-add-btn" onclick="addFwListItem(this)" data-fk="' +
    esc(fk) +
    '">+ Add</button>' +
    '<button class="btn btn-primary btn-xs fw-list-save-btn" onclick="saveFwListField(this)" data-fk="' +
    esc(fk) +
    '">' +
    t("save_config") +
    "</button>" +
    "</div>"
  );
}

export function addFwListItem(btn) {
  var container = btn.parentElement;
  var addBtn = container.querySelector(".fw-list-add-btn");
  var newItem = document.createElement("div");
  newItem.className = "fw-list-item";
  newItem.innerHTML =
    '<input class="fw-input fw-list-input" type="text" value="" data-fk="' +
    esc(btn.dataset.fk) +
    '" data-idx="' +
    container.querySelectorAll(".fw-list-input").length +
    '">' +
    '<button class="kv-btn kv-btn-del" onclick="removeFwListItem(this)" title="' + t("delete") + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>';
  container.insertBefore(newItem, addBtn);
  newItem.querySelector("input").focus();
}

export function removeFwListItem(btn) {
  var item = btn.parentElement;
  item.remove();
}

export async function saveFwListField(btnOrContainer) {
  var container =
    btnOrContainer.classList &&
    btnOrContainer.classList.contains("fw-list-field")
      ? btnOrContainer
      : btnOrContainer.closest(".fw-list-field");
  if (!container) return;
  var fk = container.dataset.fk;
  var inputs = container.querySelectorAll(".fw-list-input");
  var values = [];
  inputs.forEach(function (inp) {
    var v = inp.value.trim();
    if (v) values.push(v);
  });
  if (fk.startsWith("ErisPulse.server.")) {
    var ok = await confirm2(
      t("fw_server_warn_title"),
      t("fw_server_warn_text"),
    );
    if (!ok) return;
  }
  // If single value, save as string; if multiple, save as list
  var saveValue = values.length === 1 ? values[0] : values;
  var d = await api("/api/config", {
    method: "PUT",
    body: JSON.stringify({ key: fk, value: saveValue }),
  });
  if (d && d.success) {
    toast(t("config_saved"), "ok");
    loadFrameworkConfig();
    if (fwNeedsRestart(fk)) fwPromptRestart();
  } else {
    toast(t("save_failed") + ": " + (d ? d.error : t("unknown_error")), "er");
  }
}

export async function saveFwConfig(el) {
  const fk = el.dataset.fk || el.dataset.ackey;
  if (fk.startsWith("ErisPulse.server.")) {
    const ok = await confirm2(
      t("fw_server_warn_title"),
      t("fw_server_warn_text"),
    );
    if (!ok) return;
  }
  const tp = el.dataset.tp || el.dataset.adapterTp;
  let v = el.type === "checkbox" ? el.checked : el.value;
  if (tp === "number" || tp === "integer" || tp === "float") v = Number(v);
  else if (tp === "object") {
    try {
      v = JSON.parse(v);
    } catch (e) {
      return toast(t("validation_failed"), "er");
    }
  }
  const d = await api("/api/config", {
    method: "PUT",
    body: JSON.stringify({ key: fk, value: v }),
  });
  el.style.border =
    d && d.success ? "2px solid var(--ok-c)" : "2px solid var(--er-c)";
  setTimeout(() => (el.style.border = ""), 1200);
  if (d && d.success) {
    toast(t("config_saved"), "ok");
    if (el.dataset.prev !== undefined) el.dataset.prev = String(v);
    if (fwNeedsRestart(fk)) fwPromptRestart();
  } else {
    toast(t("save_failed") + ": " + (d?.error || t("unknown_error")), "er");
  }
}

export async function resetFwField(fk) {
  var knownKeys = _buildFwKnownKeys();
  var plainKey = fk.replace("ErisPulse.", "");
  var isKnown = !!knownKeys[plainKey];
  var msg = isKnown
    ? t("fw_reset_confirm").replace("{key}", fk)
    : t("fw_delete_confirm").replace("{key}", fk);
  var ok = await confirm2(
    isKnown ? t("fw_reset_default") : t("fw_delete_field"),
    msg,
  );
  if (!ok) return;

  // 未知键优先真删除（delConfig）；旧 SDK 不支持时回退写 null
  if (!isKnown) {
    var del = await api("/api/config/delete", {
      method: "POST",
      body: JSON.stringify({ key: fk }),
    });
    if (del && del.success) {
      toast(t("fw_delete_done"), "ok");
      loadFrameworkConfig();
      return;
    }
    if (!del || del.error !== "sdk_unsupported") {
      toast(t("save_failed") + ": " + (del?.error || t("unknown_error")), "er");
      return;
    }
  }
  var d = await api("/api/config", {
    method: "PUT",
    body: JSON.stringify({ key: fk, value: null }),
  });
  if (d && d.success) {
    toast(
      isKnown
        ? t("fw_reset_done")
        : t("fw_delete_fallback") || t("fw_delete_done"),
      "ok",
    );
    loadFrameworkConfig();
  } else {
    toast(t("save_failed") + ": " + (d?.error || t("unknown_error")), "er");
  }
}

export function isServerWindows() {
  if (typeof window._serverIsWindows === "boolean") return window._serverIsWindows;
  var p = (window._serverPlatform || "").toLowerCase();
  return p === "windows";
}

export async function checkFwUpdateBadge() {
  if (_fwBadgeChecked) return;
  _fwBadgeChecked = true;
  try {
    var d = await api("/api/framework/versions");
    if (!d || !d.current) return;
    // 同步服务器平台
    if (d.platform) {
      window._serverPlatform = d.platform;
      window._serverIsWindows = /^win/i.test(d.platform);
    }
    var versions = d.versions || [];
    var latest = versions.length > 0 ? versions[0] : "";
    var hasUpdate = latest && cmpVer(latest, d.current) > 0;
    if (!hasUpdate) {
      removeTask("fw-update-available");
      return;
    }
    // 红点
    document.getElementById("settingsBtn")?.classList.add("show-update");
    document.getElementById("settingsUpdateTab")?.classList.add("show-update");
    // 任务面板常驻一条可点击条目（更新成功后在 onFrameworkUpdateSuccess 移除）
    addOrUpdateTask(
      "fw-update-available",
      t("fw_popup_msg").replace("{latest}", latest),
      "info",
      [],
    );
    // 弹出提示（延迟显示）
    var popupText = document.getElementById("fwUpdatePopupText");
    if (popupText) {
      popupText.textContent = t("fw_popup_msg").replace("{latest}", latest);
    }
    var popup = document.getElementById("fwUpdatePopup");
    if (popup) {
      setTimeout(function () {
        popup.classList.add("expanded");
        setTimeout(function () {
          popup.classList.remove("expanded");
        }, 4000);
      }, 3000);
    }
  } catch (e) { /* 静默失败 */ }
}

export async function loadFrameworkVersions() {
  var spinBtn = document.getElementById("fwRefreshBtn");
  if (spinBtn) spinBtn.classList.add("spinning");
  try {
    await _loadFrameworkVersions();
  } finally {
    if (spinBtn) spinBtn.classList.remove("spinning");
  }
}

async function _loadFrameworkVersions() {
  const d = await api(
    "/api/framework/versions?pre=" +
      (document.getElementById("fwPreRelease")?.checked || false),
  );
  if (!d) return;

  _fwCurrentVer = d.current;
  _fwVersions = d.versions || [];
  document.getElementById("fwCurrentVer").textContent = d.current;

  // 最新版本 + 状态徽章
  var latest = _fwVersions.length > 0 ? _fwVersions[0] : "-";
  var hasUpdate = latest !== "-" && cmpVer(latest, d.current) > 0;
  var latestEl = document.getElementById("fwLatestVer");
  if (latestEl) {
    latestEl.textContent = latest;
    latestEl.classList.toggle("has-update", hasUpdate);
  }
  var badge = document.getElementById("fwStatusBadge");
  if (badge) {
    badge.classList.toggle("ok", !hasUpdate);
    badge.classList.toggle("update", hasUpdate);
  }
  var badgeText = document.getElementById("fwStatusText");
  if (badgeText) {
    badgeText.textContent = t(
      hasUpdate ? "fw_update_available" : "fw_latest_already",
    );
  }

  // 服务器平台提示（点击安装时弹窗确认，此处不显横幅）
  if (d.platform) {
    window._serverPlatform = d.platform;
    window._serverIsWindows = /^win/i.test(d.platform);
  }
  var isWindows = isServerWindows();
  var winWarn = document.getElementById("fwWinWarn");
  if (winWarn) winWarn.style.display = isWindows ? "" : "none";

  // 更新按钮：所选版本 > 当前版本即可启用
  var updateBtn = document.getElementById("fwUpdateBtn");
  var sel = document.getElementById("fwVersionSelect");
  function refreshBtn() {
    if (!updateBtn || !sel) return;
    var sv = sel.value;
    if (!sv || sv === _fwCurrentVer) {
      updateBtn.disabled = true;
      updateBtn.style.opacity = "0.5";
    } else {
      updateBtn.disabled = false;
      updateBtn.style.opacity = "";
    }
  }
  sel.onchange = function () {
    refreshBtn();
    loadFwReleaseNotes();
  };

  // 填充版本选择器
  var versionRow = document.getElementById("fwVersionRow");
  if (sel && versionRow && _fwVersions.length > 0) {
    versionRow.style.display = "";
    sel.innerHTML = _fwVersions
      .map(function (v) {
        var isCurrent = v === d.current;
        return (
          '<option value="' +
          esc(v) +
          '"' +
          (v === latest ? " selected" : "") +
          ">" +
          esc(v) +
          (isCurrent ? " (" + t("fw_current") + ")" : "") +
          "</option>"
        );
      })
      .join("");
  }

  refreshBtn();
  if (sel && sel.value) loadFwReleaseNotes();
}

export async function fetchChangelog() {
  if (_changelogCache && Date.now() - _changelogCacheTs < 600000) return _changelogCache;
  for (var i = 0; i < CHANGELOG_PROXIES.length; i++) {
    try {
      var url = CHANGELOG_PROXIES[i] + CHANGELOG_BASE;
      var resp = await fetch(url);
      if (resp.ok) {
        _changelogCache = await resp.text();
        _changelogCacheTs = Date.now();
        return _changelogCache;
      }
    } catch (e) {}
  }
  return null;
}

export function findChangelogHead(text, version) {
  if (!text) return null;
  // CHANGELOG 用横杠，PyPI 用点号，都要试
  var variants = [version];
  if (version.indexOf(".dev") !== -1) variants.push(version.replace(/\.dev/, "-dev."));
  if (version.indexOf("-dev.") !== -1) variants.push(version.replace(/-dev\./, ".dev"));
  if (version.indexOf("-de.") !== -1) variants.push(version.replace(/-de\./, "-dev."));
  for (var i = 0; i < variants.length; i++) {
    var headRe = new RegExp("## \\[" + escRegex(variants[i]) + "\\][^\\n]*");
    var m = text.match(headRe);
    if (m) return m;
  }
  return null;
}

export function parseChangelogSection(text, version) {
  var m = findChangelogHead(text, version);
  if (!m) return null;
  // 正文：标题行之后到下一个版本标题之间
  var start = m.index + m[0].length;
  var rest = text.slice(start);
  var next = rest.search(/## \[/);
  var body = (next === -1 ? rest : rest.slice(0, next)).trim();
  // 日期取自标题行 "## [x] - 2026/08/28"
  var dm = m[0].match(/-\s*(\d{4}[-/.]\d{1,2}[-/.]\d{1,2})\s*$/);
  return { date: dm ? dm[1] : "", body: body };
}

export function aggregateDevGroups(text, version) {
  if (!text || /dev/i.test(version)) return null;
  var m = findChangelogHead(text, version);
  if (!m) return null;
  var rest = text.slice(m.index + m[0].length);
  var devs = 0;
  var merged = [];
  function mergeGroups(groups) {
    groups.forEach(function (g) {
      if (!g.lines.join("\n").trim()) return;
      var found = null;
      for (var i = 0; i < merged.length; i++) {
        if (merged[i].name === g.name) { found = merged[i]; break; }
      }
      if (found) found.lines = found.lines.concat(g.lines);
      else merged.push({ name: g.name, lines: g.lines.slice() });
    });
  }
  while (true) {
    var hm = rest.match(/^## \[([^\]]+)\][^\n]*/m);
    if (!hm) break;
    var vname = hm[1].trim();
    // 仅聚合属于该版本的开发段落，遇到其它版本（含上一个正式版）即停止
    if (
      vname.indexOf(version + "-dev") !== 0 &&
      vname.indexOf(version + ".dev") !== 0
    ) {
      break;
    }
    devs++;
    var start = hm.index + hm[0].length;
    var subRest = rest.slice(start);
    var next = subRest.search(/^## \[/m);
    var body = next === -1 ? subRest : subRest.slice(0, next);
    var sub = parseReleaseStructure(body);
    if (sub) mergeGroups(sub.groups);
    rest = subRest;
  }
  if (!devs || !merged.length) return null;
  merged.sort(function (a, b) {
    return fwCatOrder(a.name) - fwCatOrder(b.name);
  });
  return { count: devs, groups: merged };
}

export function fwCatMeta(name) {
  for (var i = 0; i < FW_CAT_MAP.length; i++) {
    if (FW_CAT_MAP[i][0].test(name)) {
      return { cls: FW_CAT_MAP[i][1], i18n: FW_CAT_MAP[i][2] };
    }
  }
  return { cls: "neutral", i18n: null };
}

export function fwCatOrder(name) {
  for (var i = 0; i < FW_CAT_MAP.length; i++) {
    if (FW_CAT_MAP[i][0].test(name)) return i;
  }
  return FW_CAT_MAP.length;
}

export function fwMdHtml(lines) {
  var md = (lines || []).join("\n").trim();
  if (!md) return "";
  return typeof marked !== "undefined" ? marked.parse(md) : md.replace(/</g, "&lt;");
}

export function fwCountItems(lines) {
  // 官方 CHANGELOG 顶层是贡献者、二级缩进才是变更条目；
  // 旧格式则顶层即变更。优先计二级，无二级时计顶层。
  var top = 0, nested = 0;
  for (var i = 0; i < (lines || []).length; i++) {
    if (/^([-*+]|\d+\.)\s+/.test(lines[i])) top++;
    else if (/^ {1,2}([-*+]|\d+\.)\s+/.test(lines[i])) nested++;
  }
  return nested > 0 ? nested : top;
}

export function parseReleaseStructure(md) {
  if (!md) return null;
  var res = {
    releaseType: "",
    summary: [],
    upgrade: [],
    notice: [],
    breaking: [],
    groups: [],
    summaryExplicit: false,
  };
  var bucket = null; // "summary" | "upgrade" | "notice" | 分组对象
  var sawContent = false;
  function push(s) {
    if (typeof bucket === "string") res[bucket].push(s);
    else bucket.lines.push(s);
  }
  var lines = md.split("\n");
  for (var i = 0; i < lines.length; i++) {
    var ln = lines[i].replace(/\s+$/, "");
    if (/^#{1,6}\s+\S/.test(ln)) {
      bucket = { type: "group", name: ln.replace(/^#{1,6}\s+/, "").trim(), lines: [] };
      res.groups.push(bucket);
      continue;
    }
    var mb = ln.match(/^\*\*([^*]+)\*\*\s*$/);
    if (mb) {
      var k = mb[1].trim();
      if (/摘要|summary/i.test(k)) {
        bucket = "summary";
        res.summaryExplicit = true;
        continue;
      }
      if (/升级|upgrade/i.test(k)) { bucket = "upgrade"; continue; }
      if (/注意|notice|caution/i.test(k)) { bucket = "notice"; continue; }
      if (/破坏|breaking|不兼容/i.test(k)) { bucket = "breaking"; continue; }
    }
    if (/^-{3,}\s*$/.test(ln)) continue;
    if (!sawContent && /^>\s?/.test(ln)) {
      var q = ln.replace(/^>\s?/, "").trim();
      if (q && !res.releaseType) { res.releaseType = q; continue; }
    }
    if (!ln.trim()) {
      if (bucket) push("");
      continue;
    }
    sawContent = true;
    if (!bucket) bucket = "summary";
    push(ln);
  }
  return res;
}

export function renderFwNotes(v, body, date, agg) {
  var notesEl = document.getElementById("fwReleaseNotes");
  if (!notesEl) return true;
  var s = parseReleaseStructure(body) || {
    releaseType: "",
    summary: [],
    upgrade: [],
    notice: [],
    breaking: [],
    groups: [],
    summaryExplicit: false,
  };
  var hasOwn =
    s.groups.length ||
    s.summaryExplicit ||
    s.upgrade.length ||
    s.notice.length ||
    s.breaking.length;
  // 正式版自身无分组时，合并其对应开发版本的分组
  var useAgg = !!(agg && agg.groups && agg.groups.length) && !s.groups.length;
  if (!hasOwn && !useAgg) {
    return false; // 无结构，交由调用方回退整段渲染
  }
  var h = '<div class="fw-notes-head"><span class="fw-notes-ver">v' + esc(v) + "</span>";
  if (date) h += '<span class="fw-notes-date">' + esc(date) + "</span>";
  if (s.releaseType) {
    var rt = s.releaseType;
    var kind = /正式|stable/i.test(rt)
      ? "stable"
      : /开发|dev/i.test(rt)
        ? "dev"
        : "";
    var label = kind === "stable"
      ? t("fw_release_stable")
      : kind === "dev"
        ? t("fw_release_dev")
        : esc(rt);
    h += '<span class="fw-notes-type' + (kind ? " " + kind : "") + '">' + label + "</span>";
  }
  h += "</div>";
  var summaryHtml = fwMdHtml(s.summary);
  if (summaryHtml) h += '<div class="fw-notes-summary">' + summaryHtml + "</div>";
  if (s.breaking.join("\n").trim()) {
    h +=
      '<div class="fw-notes-callout danger"><div class="fw-callout-label">' +
      esc(t("fw_notes_breaking")) +
      "</div>" +
      fwMdHtml(s.breaking) +
      "</div>";
  }
  if (s.upgrade.join("\n").trim()) {
    h +=
      '<div class="fw-notes-callout"><div class="fw-callout-label">' +
      esc(t("fw_notes_upgrade")) +
      "</div>" +
      fwMdHtml(s.upgrade) +
      "</div>";
  }
  if (s.notice.join("\n").trim()) {
    h +=
      '<div class="fw-notes-callout"><div class="fw-callout-label">' +
      esc(t("fw_notes_notice")) +
      "</div>" +
      fwMdHtml(s.notice) +
      "</div>";
  }
  var groups = s.groups;
  if (useAgg) {
    h +=
      '<div class="fw-notes-agg">' +
      esc(t("fw_notes_from_devs")).replace("{n}", agg.count) +
      "</div>";
    groups = agg.groups;
  }
  if (groups.length) {
    var total = 0;
    groups.forEach(function (g) { total += fwCountItems(g.lines); });
    var expandAll = total > 0 && total <= 6;
    h += '<div class="fw-notes-groups">';
    groups.forEach(function (g) {
      var meta = fwCatMeta(g.name);
      var name = meta.i18n ? t(meta.i18n) : esc(g.name);
      h +=
        '<details class="fw-notes-group fw-cat-' + meta.cls + '"' +
        (expandAll ? " open" : "") +
        '><summary><span class="fw-cat-dot"></span><span>' +
        name +
        '</span><span class="fw-cat-count">' +
        fwCountItems(g.lines) +
        "</span></summary>" +
        '<div class="fw-notes-group-body">' +
        fwMdHtml(g.lines) +
        "</div></details>";
    });
    h += "</div>";
  }
  notesEl.innerHTML = h;
  return true;
}

export async function loadFwReleaseNotes() {
  var sel = document.getElementById("fwVersionSelect");
  var notesEl = document.getElementById("fwReleaseNotes");
  if (!sel || !notesEl) return;
  var v = sel.value;
  if (!v) { notesEl.style.display = "none"; return; }
  notesEl.style.display = "";
  // 加载态：骨架占位（bg-s 呼吸块）
  notesEl.innerHTML =
    '<div class="fw-skel" aria-hidden="true">' +
    '<div class="fw-skel-line"></div>' +
    '<div class="fw-skel-line" style="width:82%"></div>' +
    '<div class="fw-skel-line" style="width:64%"></div>' +
    '<div class="fw-skel-line" style="width:74%"></div>' +
    "</div>";

  // 1. 尝试从 CHANGELOG.md 提取并结构化渲染（正式版聚合其 dev 分组）
  var changelog = await fetchChangelog();
  if (changelog) {
    var section = parseChangelogSection(changelog, v);
    if (section) {
      var agg = aggregateDevGroups(changelog, v);
      if (renderFwNotes(v, section.body, section.date, agg)) return;
    }
  }

  // 2. 回退后端
  var d = await api("/api/framework/versions?notes=" + encodeURIComponent(v));
  if (d && d.notes) {
    if (renderFwNotes(v, d.notes, "")) return;
    notesEl.innerHTML =
      '<div class="fw-notes-head"><span class="fw-notes-ver">v' + esc(v) + "</span></div>" +
      '<div class="fw-notes-summary">' +
      (typeof marked !== "undefined" ? marked.parse(d.notes) : d.notes.replace(/</g, "&lt;")) +
      "</div>";
    return;
  }

  // 3. 最后显示链接
  var releaseUrl = "https://github.com/ErisPulse/ErisPulse/releases/tag/v" + v;
  notesEl.innerHTML =
    '<div class="fw-notes-loading">' +
    '<p style="margin:0 0 8px">' + esc(t("release_notes_unavailable")) + "</p>" +
    '<a href="' + esc(releaseUrl) +
    '" target="_blank" rel="noopener">' +
    esc(releaseUrl) + "</a></div>";
}

// 框架更新任务成功后（WS install_progress success）调用：
// 复位更新按钮、刷新版本显示，并给出"建议重启框架"引导
export function onFrameworkUpdateSuccess(version) {
  var btn = document.getElementById("fwUpdateBtn");
  if (btn) {
    btn.disabled = false;
    btn.innerHTML =
      '<span data-i18n="fw_install_update">' +
      t("fw_install_update") +
      "</span>";
  }
  removeTask("fw-update-available");
  loadFrameworkVersions();
  showUpdateHint("framework", version);
  toast(t("fw_update_done"), "ok");
}

export async function doFrameworkUpdate() {
  const sel = document.getElementById("fwVersionSelect");
  const version = sel?.value;
  if (!version) return;

  if (_fwCurrentVer && cmpVer(version, _fwCurrentVer) < 0) {
    const ok = await confirm2(
      t("fw_downgrade_title"),
      t("fw_downgrade_text").replace("{v}", version),
    );
    if (!ok) return;
  }

  // Windows 特别提示（基于服务器平台而非客户端浏览器平台）
  var isWin = isServerWindows();
  if (isWin) {
    var ok = await confirm2(t("fw_win_confirm_title"), t("fw_win_confirm_text"));
    if (!ok) return;
  }

  const btn = document.getElementById("fwUpdateBtn");
  btn.disabled = true;
  btn.innerHTML = "<span>" + t("installing") + "</span>";

  const d = await api("/api/framework/update", {
    method: "POST",
    body: JSON.stringify({ version, lang }),
  });

  if (d && d.success && d.task_id) {
    _installTaskIds.set(d.task_id, "ErisPulse==" + version);
    // 落盘更新意图：安装中刷新页面丢失内存映射后，success 仍可辨认框架更新
    try {
      localStorage.setItem(
        "ep_fw_task",
        JSON.stringify({ task_id: d.task_id, version: version }),
      );
    } catch (e) {}
    if (isWin) {
      toast(t("fw_win_update_started"), "ok");
    } else {
      toast(t("installing"), "");
    }
  } else {
    toast(t("install_failed"), "er");
    btn.disabled = false;
    btn.innerHTML =
      '<span data-i18n="fw_install_update">' +
      t("fw_install_update") +
      "</span>";
  }
}

