// ErisPulse Dashboard – core/themepack
// 主题包库：可导入多个主题包（zip：theme.json 清单 + theme.css + 可选 theme.js + assets/；
// 或单个 .css 文件，清单写在文件顶部注释内），叠加在内置界面之上，一次启用一个。
// 主题包拥有完整的 JS/CSS 执行权限——导入前必须经用户确认来源。
// 纯前端解压：手工解析 zip 中央目录 + DecompressionStream("deflate-raw")。

var TP_STYLE_ID = "epThemePack";
var TP_SCRIPT_ID = "epThemePackScript";
var TP_VARS_ID = "epThemePackVars";
var TP_LIST_KEY = "ep_theme_packs"; // [{id, name, meta, zip(包体字节 base64), config(当前值), added_at}]
var TP_ACTIVE_KEY = "ep_theme_pack_active"; // 启用中的主题包 id；空串 = 经典
var TP_LEGACY_STORE_KEY = "ep_theme_pack"; // 旧版单主题记录（启动时迁移进主题库）
var TP_LEGACY_ENABLED_KEY = "ep_theme_pack_enabled";
var TP_ASSET_PREFIX = "assets/";

// 已解包的运行时对象：{id: pack}（配置表单与缩略图依赖）
var _tpRuntime = {};

function _tpB64FromBytes(bytes) {
  var bin = "";
  var chunk = 0x8000;
  for (var i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(
      null,
      bytes.subarray(i, i + chunk),
    );
  }
  return btoa(bin);
}

function _tpBytesFromB64(b64) {
  var bin = atob(b64);
  var bytes = new Uint8Array(bin.length);
  for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function _tpInflateRaw(data) {
  if (typeof DecompressionStream === "undefined")
    throw new Error("浏览器不支持解压（需现代浏览器）");
  var ds = new DecompressionStream("deflate-raw");
  var buf = await new Response(new Blob([data]).stream().pipeThrough(ds)).arrayBuffer();
  return new Uint8Array(buf);
}

// 解析 zip（存储方法 0 / deflate 8），返回 [{name, bytes}]
export async function themepackUnzip(buffer) {
  var dv = new DataView(buffer);
  var u8 = new Uint8Array(buffer);
  var eocd = -1;
  for (var i = u8.length - 22; i >= 0 && i > u8.length - 66000; i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("不是有效的 zip 文件");
  var count = dv.getUint16(eocd + 10, true);
  var ptr = dv.getUint32(eocd + 16, true);
  var entries = [];
  for (var n = 0; n < count; n++) {
    if (dv.getUint32(ptr, true) !== 0x02014b50) break;
    var method = dv.getUint16(ptr + 10, true);
    var csize = dv.getUint32(ptr + 20, true);
    var nameLen = dv.getUint16(ptr + 28, true);
    var extraLen = dv.getUint16(ptr + 30, true);
    var cmtLen = dv.getUint16(ptr + 32, true);
    var lho = dv.getUint32(ptr + 42, true);
    var name = new TextDecoder().decode(u8.slice(ptr + 46, ptr + 46 + nameLen));
    if (name.endsWith("/")) {
      ptr += 46 + nameLen + extraLen + cmtLen;
      continue;
    }
    var lnLen = dv.getUint16(lho + 26, true);
    var leLen = dv.getUint16(lho + 28, true);
    var dataStart = lho + 30 + lnLen + leLen;
    var raw = u8.slice(dataStart, dataStart + csize);
    var content = method === 0 ? raw : await _tpInflateRaw(raw);
    entries.push({ name: name, bytes: content });
    ptr += 46 + nameLen + extraLen + cmtLen;
  }
  if (!entries.length) throw new Error("压缩包为空");
  return entries;
}

// zip 魔数（PK\x03\x04 / 空包 PK\x05\x06 / 分卷 PK\x07\x08）；其余字节按单个 .css 文件处理
function _tpIsZip(u8) {
  return (
    u8.length > 3 &&
    u8[0] === 0x50 &&
    u8[1] === 0x4b &&
    (u8[2] === 0x03 || u8[2] === 0x05 || u8[2] === 0x07) &&
    (u8[3] === 0x04 || u8[3] === 0x06 || u8[3] === 0x08)
  );
}

// 单文件 CSS 的清单：文件顶部（首条规则之前的连续注释）内嵌与 theme.json 同构的 JSON
function _tpCssManifest(css) {
  var pos = 0;
  var skipWs = function () {
    while (pos < css.length && (css.charCodeAt(pos) === 0xfeff || /\s/.test(css.charAt(pos))))
      pos++;
  };
  skipWs();
  while (css.substr(pos, 2) === "/*") {
    var end = css.indexOf("*/", pos + 2);
    if (end < 0) break;
    var body = css.slice(pos + 2, end).trim();
    pos = end + 2;
    skipWs();
    if (body.charAt(0) === "!") body = body.slice(1).trim();
    try {
      var m = JSON.parse(body);
      if (m && typeof m === "object" && !Array.isArray(m)) return m;
    } catch (e) {}
  }
  return null;
}

// 整个目录压缩时条目带一级目录前缀：清单 / 样式不在根时剥掉公共前缀
function _tpStripRootDir(entries) {
  var names = entries.map(function (e) {
    return e.name;
  });
  if (names.indexOf("theme.json") >= 0 || names.indexOf("theme.css") >= 0)
    return entries;
  var root = names[0].split("/")[0] + "/";
  if (!names.every(function (n) { return n.indexOf(root) === 0; })) return entries;
  var inner = names.map(function (n) {
    return n.slice(root.length);
  });
  if (inner.indexOf("theme.json") < 0 && inner.indexOf("theme.css") < 0)
    return entries;
  entries.forEach(function (e) {
    e.name = e.name.slice(root.length);
  });
  return entries;
}

// 组装主题包运行时：清单 + css（assets 引用改写为 blob URL）+ 可选 js。
// 清单来源优先级：theme.json > 顶部注释 > 文件名
export async function themepackBuild(buffer, fallbackName) {
  var u8 = new Uint8Array(buffer);
  var entries = _tpIsZip(u8) ? _tpStripRootDir(await themepackUnzip(buffer)) : [];
  var byName = {};
  entries.forEach(function (e) {
    byName[e.name] = e.bytes;
  });
  var manifest = null;
  if (byName["theme.json"]) {
    try {
      var m = JSON.parse(new TextDecoder().decode(byName["theme.json"]));
      if (m && typeof m === "object" && !Array.isArray(m)) manifest = m;
    } catch (e) {}
  }
  var cssName = byName["theme.css"] ? "theme.css" : null;
  if (!cssName) {
    entries.forEach(function (e) {
      if (!cssName && e.name.endsWith(".css")) cssName = e.name;
    });
  }
  var css;
  if (cssName) css = new TextDecoder().decode(byName[cssName]);
  else if (entries.length) throw new Error("包内缺少 theme.css");
  else {
    css = new TextDecoder().decode(u8);
    if (css.indexOf("{") < 0) throw new Error("不是有效的主题文件（.zip 或 .css）");
  }
  if (!manifest) manifest = _tpCssManifest(css) || {};
  var name = manifest.name || fallbackName || "";
  var meta = { name: name };
  ["author", "version", "description"].forEach(function (k) {
    if (manifest[k] !== undefined) meta[k] = manifest[k];
  });

  // assets → blob URL，并改写 css 中的相对引用（url(assets/…)、src="assets/…"）
  var assets = {};
  entries.forEach(function (e) {
    if (e.name.indexOf(TP_ASSET_PREFIX) === 0 && e.bytes.length) {
      var type = /\.png$/i.test(e.name)
        ? "image/png"
        : /\.jpe?g$/i.test(e.name)
          ? "image/jpeg"
          : /\.webp$/i.test(e.name)
            ? "image/webp"
            : /\.gif$/i.test(e.name)
              ? "image/gif"
              : /\.svg$/i.test(e.name)
                ? "image/svg+xml"
                : /\.woff2$/i.test(e.name)
                  ? "font/woff2"
                  : "application/octet-stream";
      assets[e.name] = URL.createObjectURL(new Blob([e.bytes], { type: type }));
    }
  });
  Object.keys(assets).forEach(function (path) {
    var rel = path.slice(TP_ASSET_PREFIX.length);
    css = css.split("assets/" + rel).join(assets[path]);
  });

  var js = byName["theme.js"] ? new TextDecoder().decode(byName["theme.js"]) : "";
  return {
    name: name,
    css: css,
    js: js,
    assets: assets,
    meta: meta,
    config: manifest.config && typeof manifest.config === "object" ? manifest.config : null,
  };
}

// ════════════════ 主题库（localStorage） ════════════════

function _tpReadList() {
  try {
    var list = JSON.parse(localStorage.getItem(TP_LIST_KEY) || "[]");
    if (!Array.isArray(list)) return [];
    return list.filter(function (p) {
      return p && p.id && p.zip;
    });
  } catch (e) {
    return [];
  }
}

function _tpWriteList(list) {
  localStorage.setItem(TP_LIST_KEY, JSON.stringify(list));
}

function _tpNewId() {
  try {
    if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  } catch (e) {}
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// 旧版单主题记录 → 主题库（包体已在库中则只清旧键）
function _tpMigrateLegacy() {
  var raw = null;
  try { raw = localStorage.getItem(TP_LEGACY_STORE_KEY); } catch (e) {}
  if (raw) {
    try {
      var old = JSON.parse(raw);
      if (old && old.zip) {
        var list = _tpReadList();
        var same = list.filter(function (p) { return p.zip === old.zip; })[0];
        if (!same) {
          same = {
            id: _tpNewId(),
            name: old.name || "",
            meta: old.meta || {},
            zip: old.zip,
            config: old.config || {},
            added_at: Date.now(),
          };
          list.push(same);
          _tpWriteList(list);
        }
        if (!localStorage.getItem(TP_ACTIVE_KEY))
          localStorage.setItem(
            TP_ACTIVE_KEY,
            localStorage.getItem(TP_LEGACY_ENABLED_KEY) === "0" ? "" : same.id,
          );
      }
    } catch (e) {}
    localStorage.removeItem(TP_LEGACY_STORE_KEY);
    localStorage.removeItem(TP_LEGACY_ENABLED_KEY);
  }
}

// 登记运行时对象；同一 id 重建时释放旧包的资源 blob
function _tpSetRuntime(id, pack) {
  _tpDisposeRuntime(id);
  pack.id = id;
  _tpRuntime[id] = pack;
}

function _tpDisposeRuntime(id) {
  var old = _tpRuntime[id];
  if (!old) return;
  Object.keys(old.assets || {}).forEach(function (k) {
    try { URL.revokeObjectURL(old.assets[k]); } catch (e) {}
  });
  delete _tpRuntime[id];
}

// 主题库记录列表
export function themepackList() {
  return _tpReadList();
}

export function themepackGet(id) {
  return _tpReadList().filter(function (p) { return p.id === id; })[0] || null;
}

// 已解包的运行时对象（开机 / 导入后可用）
export function themepackRuntime(id) {
  return (id && _tpRuntime[id]) || null;
}

export function themepackRegisterRuntime(id, pack) {
  _tpSetRuntime(id, pack);
}

// 启用中的主题包 id；空串 = 经典
export function themepackActiveId() {
  try {
    return localStorage.getItem(TP_ACTIVE_KEY) || "";
  } catch (e) {
    return "";
  }
}

// 入库：单包 base64 ≤ 4MB；包体已在库中时直接返回已有记录（不重复占空间）
export function themepackAdd(buffer, pack) {
  var b64 = _tpB64FromBytes(new Uint8Array(buffer));
  if (b64.length > 4 * 1024 * 1024)
    throw new Error("主题包过大（base64 超过 4MB），请精简包内容");
  var list = _tpReadList();
  var existing = list.filter(function (p) { return p.zip === b64; })[0];
  if (existing) return existing;
  var record = {
    id: _tpNewId(),
    name: pack.name,
    meta: pack.meta || {},
    zip: b64,
    config: {},
    added_at: Date.now(),
  };
  list.push(record);
  try {
    _tpWriteList(list);
  } catch (e) {
    throw new Error("浏览器存储空间不足，请先移除不用的主题");
  }
  return record;
}

// 从主题库移除一个主题包；移除的是启用中的主题时回落经典
export function themepackDelete(id) {
  var list = _tpReadList();
  if (!list.some(function (p) { return p.id === id; })) return;
  _tpWriteList(
    list.filter(function (p) {
      return p.id !== id;
    }),
  );
  _tpDisposeRuntime(id);
  if (themepackActiveId() === id) themepackSetActive("");
}

export function themepackRemoveAll() {
  themepackList().forEach(function (p) {
    themepackDelete(p.id);
  });
}

// 启用指定主题包（空串 = 经典：移除注入，主题库保留）
export function themepackSetActive(id) {
  try {
    localStorage.setItem(TP_ACTIVE_KEY, id || "");
  } catch (e) {}
  var pack = themepackRuntime(id);
  if (!pack) {
    themepackRemove();
    if (id) themepackRestore();
    return;
  }
  var stored = themepackGet(id);
  themepackApply(pack, (stored && stored.config) || {});
}

// ════════════════ 应用 ════════════════

// 配置默认值：声明 schema → 用户未保存时的初始值对象
function _tpConfigDefaults(schema) {
  var vals = {};
  if (!schema) return vals;
  Object.keys(schema).forEach(function (key) {
    var def = schema[key] || {};
    vals[key] = def.default !== undefined ? def.default : "";
  });
  return vals;
}

// 配置值 → CSS 变量（number 拼 unit；缺省回落声明默认值；其余原样）
export function themepackConfigVars(schema, values) {
  var css = ":root {";
  Object.keys(schema || {}).forEach(function (key) {
    var def = schema[key] || {};
    var v = (values || {})[key];
    if (v === undefined || v === null) v = def.default !== undefined ? def.default : "";
    if (def.type === "number") v = v + (def.unit || "");
    css += "\n  --tp-" + key + ": " + v + ";";
  });
  return css + "\n}";
}

// 应用到页面：配置变量层 + 样式注入 + 可选脚本执行与入口点调用
//（调用方须已完成来源确认）。values 为当前配置值（缺省项回落声明默认值）。
export function themepackApply(pack, values) {
  var schema = pack.config || null;
  var vals = Object.assign(_tpConfigDefaults(schema), values || {});
  // 旧主题退场：remove 钩子 + 清掉旧入口点（纯样式主题不应沿用上一个包的脚本）
  themepackRemove();
  window.ErisPulseThemePack = undefined;
  var varsEl = document.getElementById(TP_VARS_ID);
  if (!varsEl) {
    varsEl = document.createElement("style");
    varsEl.id = TP_VARS_ID;
    document.head.appendChild(varsEl);
  }
  varsEl.textContent = schema ? themepackConfigVars(schema, vals) : "";
  var el = document.getElementById(TP_STYLE_ID);
  if (!el) {
    el = document.createElement("style");
    el.id = TP_STYLE_ID;
    document.head.appendChild(el);
  }
  el.textContent = pack.css || "";
  var oldScript = document.getElementById(TP_SCRIPT_ID);
  if (oldScript) oldScript.remove();
  if (pack.js) {
    var script = document.createElement("script");
    script.id = TP_SCRIPT_ID;
    script.textContent = pack.js + "\n//# sourceURL=themepack.js";
    document.body.appendChild(script);
  }
  var entry = window.ErisPulseThemePack;
  if (entry && typeof entry.apply === "function") {
    try { entry.apply({ config: vals, root: document.documentElement }); } catch (e) {}
  }
}

// 配置保存：写回主题库记录；该主题正在启用时更新变量层并通知 onConfigChange
export function themepackConfigSave(id, values) {
  var list = _tpReadList();
  var record = list.filter(function (p) { return p.id === id; })[0];
  if (!record) return;
  record.config = values;
  try {
    _tpWriteList(list);
  } catch (e) {}
  if (themepackActiveId() !== id) return;
  var varsEl = document.getElementById(TP_VARS_ID);
  var pack = themepackRuntime(id);
  if (varsEl && pack) varsEl.textContent = themepackConfigVars(pack.config, values);
  var entry = window.ErisPulseThemePack;
  if (entry && typeof entry.onConfigChange === "function") {
    try { entry.onConfigChange(values); } catch (e) {}
  }
}

// 移除页面上的主题注入（主题库不受影响）
export function themepackRemove() {
  var entry = window.ErisPulseThemePack;
  if (entry && typeof entry.remove === "function") {
    try { entry.remove(); } catch (e) {}
  }
  var varsEl = document.getElementById(TP_VARS_ID);
  if (varsEl) varsEl.remove();
  var el = document.getElementById(TP_STYLE_ID);
  if (el) el.remove();
  var script = document.getElementById(TP_SCRIPT_ID);
  if (script) script.remove();
}

// 开机恢复：旧记录迁移 → 逐个解包挂到运行时表（配置表单与缩略图依赖）→ 只注入启用中的；
// 记录缺元信息或名称仍是文件名时按清单回填
export async function themepackRestore() {
  _tpMigrateLegacy();
  var list = _tpReadList();
  var changed = false;
  for (var i = 0; i < list.length; i++) {
    var record = list[i];
    try {
      var pack = await themepackBuild(_tpBytesFromB64(record.zip).buffer, record.name);
      _tpSetRuntime(record.id, pack);
      if (!record.meta || !record.meta.name || record.name !== pack.name) {
        record.name = pack.name;
        record.meta = pack.meta;
        changed = true;
      }
    } catch (e) {
      console.debug("themepack restore failed:", e);
    }
  }
  if (changed) {
    try { _tpWriteList(list); } catch (e) {}
  }
  var active = themepackActiveId();
  if (active) {
    var current = themepackRuntime(active);
    if (current) {
      var stored = themepackGet(active);
      themepackApply(current, (stored && stored.config) || {});
    } else {
      // 记录损坏无法解包：回落经典，避免每次启动都卡在无效的启用项上
      try { localStorage.setItem(TP_ACTIVE_KEY, ""); } catch (e) {}
    }
  }
  window.dispatchEvent(new Event("ep-themepack-ready"));
}
