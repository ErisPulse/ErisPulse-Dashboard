// ErisPulse Dashboard – components/schema-form
// 声明式配置表单共享渲染器：组件配置（适配器/模块）、框架配置、驱动配置
// 三面共用同一 DOM/CSS 契约（.fw-row.sf-row > .fw-label + .fw-control）。
//
// 输入：SDK get_config_schema / resolve_config_schema 产出的 fields 树
//（{type, widget, description, options, required, secret, group, order,
//   show_if, disabled_if, fields(嵌套), item(list 成员)}），或调用方合成的
// 旧 SDK 兜底描述表（同形状）。
//
// 控件：text / url / textarea（type=object 时为 JSON textarea）/ password
//（secret 掩码）/ number / slider / color / date / time / datetime /
// switch(bool) / select / multiselect / kv / list / json(=kv 别名)。
// enum 选项来自 schema.options；required 字段带 * 标记。
// 掩码语义与 SDK 一致：secret 值 "***"（SECRET_REDACTED）/ "******" 原样
// 回传时后端视为未修改，跳过写入与校验。
//
// 值收集约定：单一原生控件直接带 data-ackey；复合控件（多选/键值/列表）用
// hidden input 承载序列化值（tp=object → JSON.parse，tp=number → Number()），
// 编辑器操作经 msSync / kvSync / listSync 同步 hidden 后按需触发保存。
//
// opts 契约：
//   fieldSave   逐字段即时保存（默认 true）；saveFn/saveTitle 保存函数与提示
//   keyAttr     控件键属性名（默认 "data-ackey"；框架面用 "data-fk"）
//   tpAttr      控件类型属性名（默认 "data-adapter-tp"；框架面用 "data-tp"）
//   widgets     控件渲染覆盖表 {widget: fn(name, schema, value, fullKey, ctx)}
//   noSaveWidgets  不渲染 ✓ 按钮的控件名列表（select/switch 恒不带 ✓）
//   rowClass / labelExtra / rowExtra  行级扩展钩子（未知键徽标、重置按钮等）
//   groupLabels 分组显示名（schema.group_labels）
//   bindValues  show_if/disabled_if 渲染期取值来源

// ── 控件公共属性 ──

function _cfgAttrs(fullKey, tp, widget, ctx) {
  var keyAttr = (ctx && ctx.keyAttr) || "data-ackey";
  var tpAttr = (ctx && ctx.tpAttr) || "data-adapter-tp";
  return (
    " " +
    keyAttr +
    '="' +
    esc(fullKey) +
    '" ' +
    tpAttr +
    '="' +
    esc(tp || "string") +
    '"' +
    (widget ? ' data-adapter-widget="' + esc(widget) + '"' : "")
  );
}

function _cfgNumAttrs(schema) {
  var a = "";
  if (schema.min != null) a += ' min="' + esc(String(schema.min)) + '"';
  if (schema.max != null) a += ' max="' + esc(String(schema.max)) + '"';
  if (schema.step != null) a += ' step="' + esc(String(schema.step)) + '"';
  return a;
}

// schema 文本解析：i18n 字典 {i18n, default} 取 default 兜底串
function _sfText(v) {
  if (v && typeof v === "object") {
    return v.default != null ? String(v.default) : "";
  }
  return v == null ? "" : String(v);
}

// ── 字段绑定条件 ──
// {field, op, value}；op: eq/ne/in/nin/gt/lt/gte/lte/truthy
function _cfgEvalBind(cond, getVal) {
  if (!cond || !cond.field) return true;
  var v = getVal(cond.field);
  var op = cond.op || "eq";
  var target = cond.value;
  var arr = Array.isArray(target) ? target : [target];
  switch (op) {
    case "eq":
      return String(v) === String(target);
    case "ne":
      return String(v) !== String(target);
    case "in":
      return arr.some(function (x) {
        return String(x) === String(v);
      });
    case "nin":
      return !arr.some(function (x) {
        return String(x) === String(v);
      });
    case "gt":
      return Number(v) > Number(target);
    case "gte":
      return Number(v) >= Number(target);
    case "lt":
      return Number(v) < Number(target);
    case "lte":
      return Number(v) <= Number(target);
    case "truthy":
      return (
        v === true || (v !== "" && v != null && v !== "false" && v !== "0")
      );
    default:
      return true;
  }
}

// 运行时按 DOM 重算全部绑定行（change 事件驱动）
function _cfgFieldValue(root, field) {
  if (!root || !field) return undefined;
  var el = null;
  try {
    el =
      root.querySelector('[data-ackey="' + field + '"]') ||
      root.querySelector('[data-fk="' + field + '"]');
    if (!el && root.dataset && root.dataset.cfgbindPrefix) {
      var full = root.dataset.cfgbindPrefix + "." + field;
      el =
        root.querySelector('[data-ackey="' + full + '"]') ||
        root.querySelector('[data-fk="' + full + '"]');
    }
  } catch (e) {}
  if (!el) return undefined;
  if (el.type === "checkbox") return el.checked;
  return el.value;
}

function _cfgBindRescan() {
  document
    .querySelectorAll("[data-showif],[data-disabledif]")
    .forEach(function (row) {
      var root = (row.closest && row.closest("[data-cfgbind-root]")) || document;
      var getVal = function (f) {
        return _cfgFieldValue(root, f);
      };
      if (row.dataset.showif) {
        var showCond;
        try {
          showCond = JSON.parse(row.dataset.showif);
        } catch (e) {}
        if (showCond)
          row.style.display = _cfgEvalBind(showCond, getVal) ? "" : "none";
      }
      if (row.dataset.disabledif) {
        var disCond;
        try {
          disCond = JSON.parse(row.dataset.disabledif);
        } catch (e) {}
        if (disCond)
          row.classList.toggle(
            "cfg-bind-disabled",
            _cfgEvalBind(disCond, getVal),
          );
      }
    });
}

document.addEventListener("change", function (e) {
  if (
    e.target &&
    e.target.matches &&
    e.target.matches("[data-ackey],[data-fk]")
  )
    _cfgBindRescan();
});

// hidden input 同步后统一触发：脏键 + 按需逐字段保存
function _cfgCommitHidden(hidden) {
  hidden.dispatchEvent(new Event("input", { bubbles: true }));
  hidden.dispatchEvent(new Event("change", { bubbles: true }));
  var saveFnName = hidden.dataset.mssave;
  if (saveFnName && typeof window[saveFnName] === "function") {
    window[saveFnName](hidden);
  }
}

// 值形态推断：整数/数字字段且选项为数字 → mask（位掩码）；数组字段 → array；
// 其余按 JSON 字符串（旧版 SDK 未透传 value_type 时仍写入正确类型）
function _cfgMsInferType(schema) {
  var tp = String(schema.type || "").toLowerCase();
  var opts = schema.options || [];
  var numericOpts =
    opts.length > 0 &&
    opts.every(function (o) {
      var v = typeof o === "object" ? o.value : o;
      return typeof v === "number" || /^\d+$/.test(String(v));
    });
  if (
    (tp === "integer" || tp === "number" || tp === "int" || tp === "float") &&
    numericOpts
  )
    return "mask";
  if (tp === "array" || tp === "list") return "array";
  return "json";
}

// multiselect 值形态：json（默认）/ array（原生数组）/ mask（位掩码整数）
function _cfgMsRead(value, valueType) {
  var items = [];
  if (valueType === "mask") {
    var m = Number(value) || 0;
    for (var b = 0; b < 31; b++) if (m & (1 << b)) items.push(b);
    return items;
  }
  if (Array.isArray(value)) return value.slice();
  if (typeof value === "string" && value.trim()) {
    try {
      var p = JSON.parse(value);
      if (Array.isArray(p)) return p;
    } catch (e) {}
  }
  return [];
}

function _cfgMsSerialize(items, valueType) {
  if (valueType === "mask") {
    var m = 0;
    items.forEach(function (x) {
      m |= 1 << Number(x);
    });
    return { raw: String(m), tp: "number" };
  }
  if (valueType === "array") return { raw: JSON.stringify(items), tp: "object" };
  return { raw: JSON.stringify(items), tp: "string" };
}

// ── 控件注册表 ──
// renderer(name, schema, value, fullKey, ctx) → 控件 HTML 字符串
var _cfgWidgets = {
  text: function (name, schema, value, fullKey, ctx) {
    var shown =
      value == null
        ? ""
        : typeof value === "object"
          ? JSON.stringify(value)
          : String(value);
    return (
      '<div class="sf-input-wrap"><input class="fw-input" type="text" value="' +
      esc(shown) +
      '"' +
      _cfgAttrs(fullKey, ctx.tp, "", ctx) +
      (schema.placeholder
        ? ' placeholder="' + esc(_sfText(schema.placeholder)) + '"'
        : "") +
      ">" +
      ctx.saveBtn +
      "</div>"
    );
  },

  url: function (name, schema, value, fullKey, ctx) {
    var shown = value == null ? "" : String(value);
    return (
      '<div class="sf-input-wrap"><input class="fw-input" type="url" inputmode="url" spellcheck="false" value="' +
      esc(shown) +
      '"' +
      _cfgAttrs(fullKey, ctx.tp, "url", ctx) +
      (schema.placeholder
        ? ' placeholder="' + esc(_sfText(schema.placeholder)) + '"'
        : "") +
      ">" +
      ctx.saveBtn +
      "</div>"
    );
  },

  textarea: function (name, schema, value, fullKey, ctx) {
    var shown =
      value == null
        ? ""
        : typeof value === "object"
          ? JSON.stringify(value, null, 2)
          : String(value);
    return (
      '<div class="sf-input-wrap"><textarea class="fw-input fw-textarea" rows="' +
      (schema.rows || 2) +
      '"' +
      _cfgAttrs(fullKey, ctx.tp, "", ctx) +
      (schema.placeholder
        ? ' placeholder="' + esc(_sfText(schema.placeholder)) + '"'
        : "") +
      ">" +
      esc(shown) +
      "</textarea>" +
      ctx.saveBtn +
      "</div>"
    );
  },

  password: function (name, schema, value, fullKey, ctx) {
    var eyeBtn =
      '<button class="btn-icon sf-eye-btn" type="button" onclick="toggleSecretVisibility(this)" title="' +
      esc(t("show_secret")) +
      '">' +
      EYE_OPEN_SVG +
      "</button>";
    return (
      '<div class="sf-input-wrap"><input class="fw-input" type="password" value="' +
      esc(String(value != null ? value : "")) +
      '" autocomplete="new-password"' +
      _cfgAttrs(fullKey, "string", "", ctx) +
      ' data-secret="1">' +
      eyeBtn +
      ctx.saveBtn +
      "</div>"
    );
  },

  number: function (name, schema, value, fullKey, ctx) {
    return (
      '<div class="sf-input-wrap sf-input-num"><input class="fw-input" type="number" value="' +
      esc(String(value != null ? value : "")) +
      '"' +
      _cfgAttrs(fullKey, ctx.tp, "", ctx) +
      _cfgNumAttrs(schema) +
      ">" +
      ctx.saveBtn +
      "</div>"
    );
  },

  slider: function (name, schema, value, fullKey, ctx) {
    var v = value != null ? value : schema.min != null ? schema.min : 0;
    var sMin = schema.min != null ? Number(schema.min) : 0;
    var sMax = schema.max != null ? Number(schema.max) : 100;
    var pct = sMax > sMin ? ((v - sMin) / (sMax - sMin)) * 100 : 0;
    return (
      '<div class="cfg-slider"><input type="range" value="' +
      esc(String(v)) +
      '"' +
      _cfgAttrs(fullKey, ctx.tp, "slider", ctx) +
      _cfgNumAttrs(schema) +
      ' style="--pct:' +
      Math.max(0, Math.min(100, pct)) +
      '%" oninput="cfgSliderPaint(this)">' +
      '<span class="cfg-slider-val" data-sliderval>' +
      esc(String(v)) +
      "</span>" +
      ctx.saveBtn +
      "</div>"
    );
  },

  color: function (name, schema, value, fullKey, ctx) {
    var v = String(value != null ? value : "");
    if (!/^#[0-9a-fA-F]{6}$/.test(v)) v = "#4aa3dd";
    var presets = schema.presets || [
      "#4aa3dd",
      "#22c55e",
      "#f59e0b",
      "#ef4444",
      "#a855f7",
      "#ec4899",
      "#64748b",
      "#111418",
    ];
    var dots = presets
      .map(function (c) {
        return (
          '<button type="button" class="cfg-color-dot" style="background:' +
          esc(c) +
          '" data-colortarget="' +
          esc(fullKey) +
          '" data-colorval="' +
          esc(c) +
          '" onclick="colorPick(this)" title="' +
          esc(c) +
          '"></button>'
        );
      })
      .join("");
    return (
      '<div class="cfg-color"><input type="color" value="' +
      v +
      '"' +
      _cfgAttrs(fullKey, "string", "color", ctx) +
      ' oninput="colorPaint(this)">' +
      '<input type="text" class="fw-input cfg-color-hex" value="' +
      esc(v) +
      '" data-colorhex="' +
      esc(fullKey) +
      '" maxlength="7" spellcheck="false" oninput="colorHex(this)">' +
      '<div class="cfg-color-dots">' +
      dots +
      "</div>" +
      ctx.saveBtn +
      "</div>"
    );
  },

  date: function (name, schema, value, fullKey, ctx) {
    return (
      '<div class="cfg-native"><input class="fw-input" type="date" value="' +
      esc(String(value != null ? value : "")) +
      '"' +
      _cfgAttrs(fullKey, "string", "date", ctx) +
      ">" +
      ctx.saveBtn +
      "</div>"
    );
  },

  time: function (name, schema, value, fullKey, ctx) {
    return (
      '<div class="cfg-native"><input class="fw-input" type="time" value="' +
      esc(String(value != null ? value : "")) +
      '"' +
      _cfgAttrs(fullKey, "string", "time", ctx) +
      ">" +
      ctx.saveBtn +
      "</div>"
    );
  },

  datetime: function (name, schema, value, fullKey, ctx) {
    return (
      '<div class="cfg-native"><input class="fw-input" type="datetime-local" value="' +
      esc(String(value != null ? value : "")) +
      '"' +
      _cfgAttrs(fullKey, "string", "datetime", ctx) +
      ">" +
      ctx.saveBtn +
      "</div>"
    );
  },

  switch: function (name, schema, value, fullKey, ctx) {
    var checked = value === true || value === "true" || value === 1;
    return (
      '<label class="switch"><input type="checkbox" ' +
      (checked ? "checked" : "") +
      _cfgAttrs(fullKey, "boolean", "switch", ctx) +
      ctx.onChg +
      '><span class="switch-slider"></span></label>'
    );
  },

  select: function (name, schema, value, fullKey, ctx) {
    var options = schema.options || [];
    var optsHtml = options
      .map(function (o) {
        var optVal = typeof o === "object" ? o.value : o;
        var optLabel = typeof o === "object" ? o.label : o;
        optLabel = _sfText(optLabel);
        var sel =
          String(value).toLowerCase() === String(optVal).toLowerCase()
            ? " selected"
            : "";
        return (
          '<option value="' +
          esc(optVal) +
          '"' +
          sel +
          ">" +
          esc(optLabel) +
          "</option>"
        );
      })
      .join("");
    return (
      '<select class="settings-select"' +
      _cfgAttrs(fullKey, ctx.tp === "integer" || ctx.tp === "number" ? ctx.tp : "string", "", ctx) +
      ' data-prev="' +
      esc(String(value != null ? value : "")) +
      '"' +
      ctx.onChg +
      ">" +
      optsHtml +
      "</select>"
    );
  },

  multiselect: function (name, schema, value, fullKey, ctx) {
    // 值形态：显式 value_type 优先；缺省时按字段类型推断
    var valueType = schema.value_type || _cfgMsInferType(schema);
    var items = _cfgMsRead(value, valueType);
    var sel = items.map(String);
    var boxes = (schema.options || [])
      .map(function (o) {
        var ov = typeof o === "object" ? o.value : o;
        var ol = _sfText(typeof o === "object" ? o.label : o);
        var on = sel.indexOf(String(ov)) !== -1;
        return (
          '<label class="cfg-ms-chip' +
          (on ? " is-on" : "") +
          '"><input type="checkbox" data-msvalue="' +
          esc(String(ov)) +
          '" data-mskey="' +
          esc(fullKey) +
          '"' +
          (on ? " checked" : "") +
          ' onchange="msSync(this)"><span class="cfg-ms-box"><svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></span><span class="cfg-ms-label">' +
          esc(ol) +
          "</span></label>"
        );
      })
      .join("");
    var ser = _cfgMsSerialize(items, valueType);
    return (
      '<div class="cfg-ms" data-msgroup="' +
      esc(fullKey) +
      '">' +
      boxes +
      "</div>" +
      '<input type="hidden"' +
      _cfgAttrs(fullKey, ser.tp, "multiselect", ctx) +
      ' value="' +
      esc(ser.raw) +
      '"' +
      (ctx.fieldSave ? ' data-mssave="' + esc(ctx.saveFn) + '"' : "") +
      ' data-valuetype="' +
      esc(valueType) +
      '">'
    );
  },

  kv: function (name, schema, value, fullKey, ctx) {
    var obj = {};
    if (value && typeof value === "object" && !Array.isArray(value)) obj = value;
    else if (typeof value === "string" && value.trim()) {
      try {
        var p = JSON.parse(value);
        if (p && typeof p === "object" && !Array.isArray(p)) obj = p;
      } catch (e) {}
    }
    var rows = Object.keys(obj)
      .map(function (k) {
        return (
          '<div class="cfg-row">' +
          '<input class="fw-input cfg-row-key" type="text" value="' +
          esc(k) +
          '" data-kvkey placeholder="' +
          esc(t("cfg_kv_key")) +
          '">' +
          '<input class="fw-input cfg-row-val" type="text" value="' +
          esc(String(obj[k] != null ? obj[k] : "")) +
          '" data-kvval placeholder="' +
          esc(t("cfg_kv_value")) +
          '">' +
          '<button class="cfg-row-del" type="button" onclick="this.parentElement.remove();kvSync(this.closest(\'[data-kvgroup]\').querySelector(\'input[type=hidden]\'))" title="' +
          esc(t("cfg_remove_row")) +
          '">✕</button></div>'
        );
      })
      .join("");
    return (
      '<div class="cfg-ed" data-kvgroup="' +
      esc(fullKey) +
      '">' +
      (rows ||
        '<div class="cfg-empty-hint">' + esc(t("cfg_empty_list")) + "</div>") +
      '<button class="cfg-add-row" type="button" onclick="kvAddRow(this)">+ ' +
      esc(t("cfg_add_row")) +
      "</button>" +
      '<input type="hidden"' +
      _cfgAttrs(fullKey, "object", "kv", ctx) +
      ' value="' +
      esc(JSON.stringify(obj)) +
      '"' +
      (ctx.fieldSave ? ' data-mssave="' + esc(ctx.saveFn) + '"' : "") +
      "></div>"
    );
  },

  list: function (name, schema, value, fullKey, ctx) {
    var arr = [];
    if (Array.isArray(value)) arr = value;
    else if (typeof value === "string" && value.trim()) {
      try {
        var p = JSON.parse(value);
        if (Array.isArray(p)) arr = p;
      } catch (e) {}
    }
    var item = schema.item || {};
    var rows = arr
      .map(function (rv) {
        return _cfgListRow(fullKey, item, rv);
      })
      .join("");
    return (
      '<div class="cfg-ed cfg-ed-list" data-listgroup="' +
      esc(fullKey) +
      '">' +
      (rows ||
        '<div class="cfg-empty-hint">' + esc(t("cfg_empty_list")) + "</div>") +
      '<button class="cfg-add-row" type="button" onclick="listAddRow(this)">+ ' +
      esc(t("cfg_add_row")) +
      "</button>" +
      '<input type="hidden"' +
      _cfgAttrs(fullKey, "object", "list", ctx) +
      ' value="' +
      esc(JSON.stringify(arr)) +
      '"' +
      (ctx.fieldSave ? ' data-mssave="' + esc(ctx.saveFn) + '"' : "") +
      ' data-item-schema="' +
      esc(JSON.stringify(item)) +
      '"></div>'
    );
  },
};
// 别名：模块声明 widget="json"（如 TTS 的 provider_options）→ kv 编辑器。
// JSON textarea 形态由 widget="textarea" + type="object" 承载（保存 JSON.parse）
_cfgWidgets.json = _cfgWidgets.kv;

// list 行渲染：item.fields 存在时为对象行（行内控件带 data-itemfield），
// 否则为标量行（单个输入带 data-itemvalue）
function _cfgListRow(fullKey, item, rowValue) {
  var delBtn =
    '<button class="kv-btn" type="button" onclick="this.parentElement.remove();listSync(this.closest(\'[data-listgroup]\').querySelector(\'input[type=hidden]\'))" title="' +
    esc(t("cfg_remove_row")) +
    '">✕</button>';
  if (item.fields && typeof item.fields === "object") {
    var inner = "";
    for (var fname in item.fields) {
      var fs = item.fields[fname] || {};
      var fv =
        rowValue && typeof rowValue === "object" ? rowValue[fname] : undefined;
      var fwidget =
        fs.widget ||
        (fs.type === "boolean"
          ? "switch"
          : fs.type === "integer" || fs.type === "float"
            ? "number"
            : fs.options
              ? "select"
              : "text");
      if (fwidget === "multiselect") {
        inner += _cfgWidgets
          .multiselect(fname, fs, fv, fname, {
            fieldSave: false,
            saveFn: "",
            saveBtn: "",
            onChg: "",
            tp: "string",
          })
          .replace(/data-ackey="/g, 'data-itemfield="');
      } else {
        inner += _cfgWidgets[fwidget in _cfgWidgets ? fwidget : "text"](
          fname,
          fs,
          fv,
          fname,
          {
            fieldSave: false,
            saveFn: "",
            saveBtn: "",
            onChg: "",
            tp:
              fs.type === "integer" || fs.type === "float"
                ? "number"
                : "string",
          },
        ).replace(/data-ackey="/g, 'data-itemfield="');
      }
    }
    return (
      '<div class="cfg-row cfg-row-obj">' +
      '<div class="cfg-row-fields">' +
      inner +
      "</div>" +
      delBtn +
      "</div>"
    );
  }
  var w =
    item.widget ||
    (item.type === "integer" || item.type === "number" ? "number" : "text");
  var html = _cfgWidgets[w in _cfgWidgets ? w : "text"](
    "",
    item,
    rowValue,
    "",
    {
      fieldSave: false,
      saveFn: "",
      saveBtn: "",
      onChg: "",
      tp: w === "number" ? "number" : "string",
    },
  ).replace(/data-ackey="/g, 'data-itemvalue="');
  return '<div class="cfg-row">' + html + delBtn + "</div>";
}

// ── 单控件交互（全局函数，经 main.js Object.assign(window, ns) 暴露）──

export function toggleSecretVisibility(btn) {
  var input = btn.parentElement.querySelector("input");
  if (!input) return;
  if (input.type === "password") {
    input.type = "text";
    btn.innerHTML = EYE_CLOSED_SVG;
    btn.title = t("hide_secret");
  } else {
    input.type = "password";
    btn.innerHTML = EYE_OPEN_SVG;
    btn.title = t("show_secret");
  }
}

// slider 拖动：进度填充 + 数值徽标即时刷新
export function cfgSliderPaint(el) {
  var min = el.min !== "" ? Number(el.min) : 0;
  var max = el.max !== "" ? Number(el.max) : 100;
  var pct = max > min ? ((Number(el.value) - min) / (max - min)) * 100 : 0;
  el.style.setProperty("--pct", Math.max(0, Math.min(100, pct)) + "%");
  var val = el.parentElement.querySelector("[data-sliderval]");
  if (val) val.textContent = el.value;
}

// color 色板拖动 → 同步 hex 输入
export function colorPaint(el) {
  var hex = el.parentElement.querySelector("[data-colorhex]");
  if (hex && hex.value.toLowerCase() !== el.value.toLowerCase())
    hex.value = el.value;
}

// hex 文本输入 → 合法时同步色板
export function colorHex(el) {
  var v = el.value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(v)) {
    var picker = el.parentElement.querySelector('input[type="color"]');
    if (picker) picker.value = v.toLowerCase();
  }
}

// 预设色点选 → 设值并触发隐藏链保存
export function colorPick(dot) {
  var key = dot.dataset.colortarget;
  var v = dot.dataset.colorval;
  var wrap = dot.closest(".cfg-color");
  if (!wrap) return;
  var picker = wrap.querySelector('input[type="color"]');
  var hex = wrap.querySelector("[data-colorhex]");
  if (picker) picker.value = v;
  if (hex) hex.value = v;
  if (picker) _cfgCommitHidden(picker);
}

// ── 复合控件编辑操作 ──

// kv/list 增行统一构造（带删除按钮；group 为容器元素）
function _cfgNewRow(kind, itemHtml) {
  var row = document.createElement("div");
  row.className = "cfg-row";
  row.innerHTML =
    itemHtml +
    '<button class="cfg-row-del" type="button" onclick="this.parentElement.remove();var g=this.closest(\'[data-kvgroup],[data-listgroup]\');if(g){var h=g.querySelector(\'input[type=hidden]\');if(h){(typeof kvSync===\'function\'&&g.hasAttribute(\'data-kvgroup\')?kvSync(h):listSync(h));}}" title="' +
    esc(t("cfg_remove_row")) +
    '">✕</button>';
  return row;
}

export function msSync(box) {
  var key = box.dataset && box.dataset.mskey;
  if (!key) return;
  var group = box.closest("[data-msgroup]");
  if (!group) return;
  var hidden = group.parentElement.querySelector(
    'input[type="hidden"][data-ackey="' +
      key +
      '"], input[type="hidden"][data-itemfield="' +
      key +
      '"]',
  );
  if (!hidden) return;
  // 值形态优先读渲染时写入的 data-valuetype；缺失时按 hidden tp 推断兼容旧渲染
  var valueType = hidden.dataset.valuetype;
  if (!valueType) {
    var tpHint = hidden.dataset.adapterTp || hidden.dataset.tp;
    valueType =
      tpHint === "number" ? "mask" : tpHint === "object" ? "array" : "json";
  }
  var items = [];
  group.querySelectorAll('input[type="checkbox"]').forEach(function (cb) {
    if (!cb.checked) return;
    var raw = cb.dataset.msvalue;
    var n = Number(raw);
    items.push(raw.trim() !== "" && Number.isFinite(n) ? n : raw);
  });
  var ser = _cfgMsSerialize(items, valueType);
  hidden.dataset.adapterTp = ser.tp;
  hidden.value = ser.raw;
  _cfgCommitHidden(hidden);
}

export function kvAddRow(btn) {
  var group = btn.closest("[data-kvgroup]");
  if (!group) return;
  var hint = group.querySelector(".cfg-empty-hint");
  if (hint) hint.remove();
  group.insertBefore(_cfgNewRow("kv", ""), btn);
  var last = group.querySelectorAll("[data-kvkey]");
  if (last.length) last[last.length - 1].focus();
}

export function kvSync(hidden) {
  if (!hidden) return;
  var group = hidden.closest("[data-kvgroup]");
  if (!group) return;
  var obj = {};
  group.querySelectorAll(".cfg-row").forEach(function (r) {
    var k = r.querySelector("[data-kvkey]").value.trim();
    if (!k) return;
    var raw = r.querySelector("[data-kvval]").value;
    // 值尽量按 JSON 还原（数字 / 布尔 / 嵌套对象），纯文本保持字符串
    try {
      obj[k] = JSON.parse(raw);
    } catch (e) {
      obj[k] = raw;
    }
  });
  hidden.value = JSON.stringify(obj);
  _cfgCommitHidden(hidden);
}

export function listAddRow(btn) {
  var group = btn.closest("[data-listgroup]");
  if (!group) return;
  var hidden = group.querySelector("input[type=hidden]");
  if (!hidden) return;
  var item = {};
  try {
    item = JSON.parse(hidden.dataset.itemSchema || "{}");
  } catch (e) {}
  var hint = group.querySelector(".cfg-empty-hint");
  if (hint) hint.remove();
  var inner = _cfgListRow("", item, item.fields ? {} : "");
  // _cfgListRow 自带行壳（.cfg-row），抽出其 innerHTML 复用 _cfgNewRow 统一删除按钮
  var tmp = document.createElement("div");
  tmp.innerHTML = inner;
  var innerFields = tmp.querySelector(".cfg-row-fields");
  var payload = innerFields
    ? innerFields.innerHTML
    : tmp.querySelector(".cfg-row").innerHTML;
  group.insertBefore(_cfgNewRow("list", payload), btn);
}

export function listSync(hidden) {
  if (!hidden) return;
  var group = hidden.closest("[data-listgroup]");
  if (!group) return;
  var arr = [];
  group.querySelectorAll(".cfg-row").forEach(function (r) {
    if (r.querySelector("[data-itemvalue]")) {
      var el = r.querySelector("[data-itemvalue]");
      var v = el.type === "checkbox" ? el.checked : el.value;
      if ((el.dataset.adapterTp || el.dataset.tp) === "number") v = Number(v);
      arr.push(v);
    } else if (r.querySelector("[data-itemfield]")) {
      var obj = {};
      r.querySelectorAll("[data-itemfield]").forEach(function (h) {
        var fname = h.dataset.itemfield;
        var v = h.type === "checkbox" ? h.checked : h.value;
        var tp = h.dataset.adapterTp || h.dataset.tp;
        if (tp === "number") v = Number(v);
        else if (tp === "object") {
          try {
            v = JSON.parse(v);
          } catch (e) {}
        }
        obj[fname] = v;
      });
      arr.push(obj);
    }
  });
  hidden.value = JSON.stringify(arr);
  _cfgCommitHidden(hidden);
}

// ── 分组渲染入口 ──

export function renderSchemaFields(fields, values, keyPrefix, opts) {
  opts = opts || {};
  // 顶层字段绑定的取值来源（show_if/disabled_if 渲染期预计算）
  opts.bindValues = values;
  if (!fields || Object.keys(fields).length === 0)
    return (
      '<div class="sf-empty">' + esc(t("no_config_schema")) + "</div>"
    );

  var groups = {};
  for (const [name, fs] of Object.entries(fields)) {
    var g = fs.group || "_default";
    if (!groups[g]) groups[g] = [];
    groups[g].push({
      name: name,
      schema: fs,
      value: values[name] !== undefined ? values[name] : fs.default,
    });
  }

  var html = "";
  var sortedGroups = Object.keys(groups).sort(function (a, b) {
    return a.localeCompare(b);
  });
  // 分组头仅 section 名（schema group_labels 优先）；单一分组不出头
  var withHeaders = sortedGroups.length > 1;

  for (const g of sortedGroups) {
    var items = groups[g].sort(function (a, b) {
      var oa = a.schema.order || 100,
        ob = b.schema.order || 100;
      return oa - ob;
    });
    if (withHeaders && g !== "_default") {
      var gLabel = (opts.groupLabels || {})[g] || g;
      html += '<div class="sf-group-title">' + esc(_sfText(gLabel)) + "</div>";
    }
    for (const item of items) {
      html += renderSchemaField(
        item.name,
        item.schema,
        item.value,
        keyPrefix,
        opts,
      );
    }
  }
  return html;
}

// ── 单字段渲染入口（控件分发表驱动；未知 widget 回退 text）──

export function renderSchemaField(name, schema, value, keyPrefix, opts) {
  opts = opts || {};
  var fieldSave = opts.fieldSave !== false;
  var saveFn = opts.saveFn || "saveAdapterConfigField";
  var saveTitle = opts.saveTitle || t("save_adapter_config");
  var desc = _sfText(schema.description);
  var tp = schema.type || "string";
  var widget = schema.widget || "";
  var fullKey = (keyPrefix ? keyPrefix + "." : "") + name;
  var onChg = fieldSave ? ' onchange="' + saveFn + '(this)"' : "";
  var noSave =
    (opts.noSaveWidgets || []).indexOf(widget) !== -1 ||
    widget === "switch" ||
    widget === "select";
  var saveBtn =
    fieldSave && !noSave
      ? '<button class="btn-icon sf-save-btn" type="button" onclick="' +
        saveFn +
        "(this.parentElement.querySelector('input,textarea'))\" title=\"" +
        esc(saveTitle) +
        '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></button>'
      : "";
  var ctx = {
    fieldSave: fieldSave,
    saveFn: saveFn,
    saveBtn: saveBtn,
    onChg: onChg,
    tp: tp,
    keyAttr: opts.keyAttr,
    tpAttr: opts.tpAttr,
  };

  // 嵌套 dataclass 子树（schema 带 fields）：可折叠嵌套分组，递归渲染子字段
  if (
    schema.fields &&
    typeof schema.fields === "object" &&
    !Array.isArray(schema.fields)
  ) {
    var subValues =
      value && typeof value === "object" && !Array.isArray(value) ? value : {};
    var subOpts = Object.assign({}, opts, {
      bindValues: Object.assign({}, opts.bindValues, subValues),
    });
    var subHtml = renderSchemaFields(schema.fields, subValues, fullKey, subOpts);
    var bind0 = _cfgBindRowAttrs(schema, name, keyPrefix, opts);
    var ctrl =
      '<details class="fw-nested' +
      (bind0.disable ? " cfg-bind-disabled" : "") +
      '">' +
      '<summary class="fw-nested-summary">' +
      esc(name) +
      (schema.required
        ? '<span class="fw-req" title="' + esc(t("sf_required")) + '">*</span>'
        : "") +
      "</summary>" +
      (desc ? '<div class="fw-desc">' + esc(desc) + "</div>" : "") +
      '<div class="fw-nested-body">' +
      subHtml +
      "</div></details>";
    return (
      '<div class="fw-row sf-row sf-row-nested' +
      (bind0.disable ? " cfg-bind-disabled" : "") +
      '"' +
      bind0.attrs +
      (bind0.hide ? ' style="display:none"' : "") +
      '><div class="fw-control sf-control">' +
      ctrl +
      "</div></div>"
    );
  }

  // 控件分发：显式 widget → 类型/选项推断 → text 兜底
  var w = widget;
  if (!w) {
    if (tp === "boolean") w = "switch";
    else if (schema.secret) w = "password";
    else if (tp === "integer" || tp === "float" || tp === "number") w = "number";
    else if (schema.options && schema.options.length && tp === "string")
      w = "select";
    else if (tp === "object") w = "kv";
    else w = "text";
  }
  var overrides = opts.widgets || {};
  var renderer = overrides[w] || _cfgWidgets[w];
  if (!renderer) {
    // 声明了不存在的控件名：object 类型给 kv 编辑器，避免对象值被 String()
    // 渲染成 "[object Object]" 后保存写坏配置
    renderer = _cfgWidgets[tp === "object" ? "kv" : "text"];
  }
  var ctrlHtml = renderer(name, schema, value, fullKey, ctx);

  var bind = _cfgBindRowAttrs(schema, name, keyPrefix, opts);
  var descHtml = desc ? '<div class="fw-desc">' + esc(desc) + "</div>" : "";
  var reqHtml = schema.required
    ? '<span class="fw-req" title="' + esc(t("sf_required")) + '">*</span>'
    : "";
  var labelExtra =
    typeof opts.labelExtra === "function"
      ? opts.labelExtra(name, fullKey, schema)
      : "";
  var rowExtra =
    typeof opts.rowExtra === "function"
      ? opts.rowExtra(name, fullKey, schema)
      : "";
  var rowClass =
    typeof opts.rowClass === "function"
      ? opts.rowClass(name, fullKey, schema)
      : "";
  return (
    '<div class="fw-row sf-row' +
    (rowClass ? " " + rowClass : "") +
    (bind.disable ? " cfg-bind-disabled" : "") +
    '"' +
    bind.attrs +
    (bind.hide ? ' style="display:none"' : "") +
    '><div class="fw-label sf-label">' +
    esc(name) +
    reqHtml +
    labelExtra +
    descHtml +
    '</div><div class="fw-control sf-control">' +
    ctrlHtml +
    rowExtra +
    "</div></div>"
  );
}

// 字段绑定行属性：show_if / disabled_if（渲染期用 bindValues 预计算初始态）
function _cfgBindRowAttrs(schema, name, keyPrefix, opts) {
  var out = { attrs: "", hide: false, disable: false };
  var bindValues = (opts && opts.bindValues) || {};
  var getVal = function (field) {
    if (field in bindValues) return bindValues[field];
    if (keyPrefix) {
      // 逐级回溯完整键（a.b.c → a.b.c / a.c）
      var parts = keyPrefix.split(".");
      for (var i = parts.length; i >= 0; i--) {
        var k = parts.slice(0, i).concat(field).join(".");
        if (k in bindValues) return bindValues[k];
      }
    }
    return undefined;
  };
  ["show_if", "disabled_if"].forEach(function (key) {
    var raw = schema[key];
    if (!raw) return;
    var cond = raw;
    if (typeof raw === "string") {
      try {
        cond = JSON.parse(raw);
      } catch (e) {
        return;
      }
    }
    var ok = _cfgEvalBind(cond, getVal);
    var attr = key === "show_if" ? "data-showif" : "data-disabledif";
    out.attrs += " " + attr + '="' + esc(JSON.stringify(cond)) + '"';
    if (key === "show_if") out.hide = !ok;
    else out.disable = ok;
  });
  return out;
}