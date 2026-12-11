// ErisPulse Dashboard – pages/transcript（会话收件箱）
// 依赖 SDK 的 sdk.transcript 能力（经 /api/transcript/* 暴露）；本页面为拉取式：
// 进入页面拉取一次 + 工具条手动刷新，不做 WebSocket 推送。
//
// 出站动作经 /api/dsl/* 直通 SendDSL / ApiDSL：发送方法与标准动作的参数表单
// 由能力清单（适配器类签名自省）生成，框架增删方法时这里不用跟改。
// 「事件」标签复用事件日志（/api/events?session=），transcript 表结构不变。

var _trInfo = null; // /api/transcript/info 结果（能力探测 + 保留策略）
var _trSessions = []; // 当前时间窗内的会话列表
var _trCurSession = ""; // 当前选中会话键（platform:detail_type:target_id）
var _trHours = 24; // 会话列表时间窗（小时）
var _trTraceId = ""; // 链路查看模式（非空时消息区展示 trace 结果）
var _trMsgSeq = 0; // 消息加载竞态令牌：发起加载前自增并捕获，返回后不一致即丢弃
var _trTab = "msgs"; // 当前标签：msgs（消息流）/ events（会话事件）
var _trPendingSession = ""; // 跨页跳转带来的待选会话（事件构建器「去收件箱发送」）
var _trCap = null; // 当前会话平台的出站能力（/api/dsl/capabilities）
var _trCapSeq = 0; // 能力加载竞态令牌
var _trMethod = "Text"; // 当前发送方法
var _trAccount = ""; // 指定发送账号（空 = 交由适配器决定）
var _trSending = false;
var _trApi = null; // 标准动作面板状态（打开期间非空）
var _trMoreBound = false; // 「更多」菜单的关闭监听只挂一次
var _trTypingBound = false; // 发送区聚焦态监听只挂一次
var _trLastDayKey = ""; // 消息流末条所属日期（WS 增量补日期分隔线）
var _trMsgTapBound = false; // 触屏点按气泡展开动作的监听只挂一次
var _trNames = {}; // 会话键 → 已解析的群名 / 用户名
var _trNamesSeq = 0; // 名称解析竞态令牌
var _trSessionQuery = ""; // 会话列表搜索词
var _trEvFilter = "all"; // 事件标签的类型过滤
var _trLastSendBody = null; // 最近一次发送请求体（失败重试用）
var _trApiElapsed = 0; // 动作调用计时器 id
var _TR_MAX_UPLOAD = 8 * 1024 * 1024; // 单文件上限（base64 后仍在请求体可接受范围）
var _trPendingScrollEid = ""; // 搜索跳转待定位的消息 event_id
var _trTypeFilter = ""; // 会话类型过滤（private / group / channel）
var _trPlatformFilter = ""; // 会话平台过滤

// Raw_ob12 的初始模板：一条文本段
var _TR_JSON_TEMPLATE = '[\n  { "type": "text", "data": { "text": "" } }\n]';

// 标准动作分组顺序（后端 _ACTION_META 的分组名）
var _TR_API_GROUPS = [
  ["user", "transcript_ag_user"],
  ["group", "transcript_ag_group"],
  ["guild", "transcript_ag_guild"],
  ["channel", "transcript_ag_channel"],
  ["message", "transcript_ag_message"],
  ["file", "transcript_ag_file"],
  ["meta", "transcript_ag_meta"],
  ["ext", "transcript_ag_ext"],
];

function _trEl(id) {
  return document.getElementById(id);
}

// 统一走面板组件库下拉（EP.enhanceSelect 幂等；未加载时保留原生 select）
function _trEnhanceSelect(sel) {
  if (!sel || !window.EP || typeof EP.enhanceSelect !== "function") return;
  try {
    EP.enhanceSelect(sel);
  } catch (e) {}
}

// 相对时间（复用全局 just_now / time_ago / never 文案）
function _trRelativeTime(ts) {
  if (!ts) return t("never");
  var diff = Math.floor(Date.now() / 1000 - ts);
  if (diff < 10) return t("just_now");
  if (diff < 60) return diff + "s " + t("time_ago");
  if (diff < 3600) return Math.floor(diff / 60) + "min " + t("time_ago");
  if (diff < 86400) return Math.floor(diff / 3600) + "h " + t("time_ago");
  if (diff < 604800) return Math.floor(diff / 86400) + "d " + t("time_ago");
  return new Date(ts * 1000).toLocaleDateString(getLocale());
}

// 三态切换：unsupported（SDK 无能力）/ disabled（未启用）/ main（正常主从视图）
function _trShowState(state) {
  var unsupported = _trEl("transcriptUnsupported");
  var disabled = _trEl("transcriptDisabled");
  var main = _trEl("transcriptMain");
  if (unsupported) unsupported.style.display = state === "unsupported" ? "" : "none";
  if (disabled) disabled.style.display = state === "disabled" ? "" : "none";
  if (main) main.style.display = state === "main" ? "" : "none";
}

// ════════════════ 页面入口（进入拉一次 + 手动刷新） ════════════════

export async function loadTranscript() {
  if (!authed) return showLogin();
  var d = await api("/api/transcript/info");
  if (!d || d.supported === false) {
    _trInfo = null;
    _trShowState("unsupported");
    return;
  }
  _trInfo = d;
  if (!d.enabled) {
    // 未启用：引导开启（附配置段提示与跳配置页入口）
    var hint = _trEl("transcriptDisabledHint");
    if (hint) {
      hint.innerHTML =
        esc(t("transcript_disabled_desc")) +
        '<code class="tr-cfg-hint">[ErisPulse.transcript]<br>enabled = true</code>';
    }
    _trShowState("disabled");
    return;
  }
  _trShowState("main");
  _trBindMoreDismiss();
  _trBindTyping();
  _trBindMsgTap();
  await loadTranscriptSessions();
  // 跨页跳转指定了会话：优先选中——时间窗内没有记录也能直接发送
  if (_trPendingSession) {
    var pending = _trPendingSession;
    _trPendingSession = "";
    selectTranscriptSession(pending);
    return;
  }
  // 上一次选中的会话保持选中：记录被清空或滑出时间窗也不跳到别的会话
  if (_trCurSession) {
    selectTranscriptSession(_trCurSession, true);
  } else if (_trSessions.length) {
    // 无上次会话可恢复时自动选中最近一个，省一次点击；空态仅在全无会话时出现
    selectTranscriptSession(_trSessions[0].session_key, true);
  } else {
    _trRenderDetailEmpty();
  }
}

// 事件构建器「去收件箱发送」入口：跳到收件箱并选中该会话
export function transcriptOpenSession(sessionKey) {
  var key = String(sessionKey || "").trim();
  if (key.split(":").length !== 3 || !key.split(":")[2]) {
    toast(t("transcript_invalid_session"), "er");
    return;
  }
  _trPendingSession = key;
  go("transcript");
}

// ════════════════ 会话列表（左栏） ════════════════

export function onTranscriptHoursChange(value) {
  var h = parseInt(value, 10);
  _trHours = isNaN(h) ? 24 : h;
  _trUpdateFilterDot();
  loadTranscriptSessions();
}

var _trSearchTimer = 0;

// 平台下拉：按已加载会话去重
function _trRenderPlatformFilter() {
  var sel = _trEl("trPlatformFilter");
  if (!sel) return;
  var seen = {};
  _trSessions.forEach(function (x) {
    if (x.platform) seen[x.platform] = 1;
  });
  var platforms = Object.keys(seen).sort();
  if (platforms.indexOf(_trPlatformFilter) === -1) _trPlatformFilter = "";
  sel.innerHTML =
    '<option value="">' + esc(t("transcript_filter_all_platform")) + "</option>" +
    platforms
      .map(function (p) {
        return (
          '<option value="' + esc(p) + '"' + (p === _trPlatformFilter ? " selected" : "") + ">" +
          esc(p) + "</option>"
        );
      })
      .join("");
  _trEnhanceSelect(sel);
}

export function toggleTranscriptFilters() {
  var box = _trEl("trFilters");
  if (!box) return;
  box.style.display = box.style.display === "none" ? "" : "none";
  _trUpdateFilterDot();
}

// 筛选按钮显示激活点（类型 / 平台 / 时间窗非默认）
function _trUpdateFilterDot() {
  var btn = _trEl("trFilterBtn");
  if (!btn) return;
  btn.classList.toggle(
    "has-filter",
    !!(_trTypeFilter || _trPlatformFilter) || _trHours !== 24
  );
}

export function onTranscriptTypeFilter(value) {
  _trTypeFilter = String(value || "");
  _trUpdateFilterDot();
  _trRenderSessionList();
}

export function onTranscriptPlatformFilter(value) {
  _trPlatformFilter = String(value || "");
  _trUpdateFilterDot();
  _trRenderSessionList();
}

export function onTranscriptSessionSearch(value) {
  _trSessionQuery = String(value || "");
  _trRenderSessionList();
  clearTimeout(_trSearchTimer);
  _trSearchTimer = setTimeout(function () {
    loadTranscriptSessions();
  }, 260);
}

export async function loadTranscriptSessions() {
  var listEl = _trEl("transcriptSessionList");
  if (!listEl) return;
  var url = "/api/transcript/sessions?hours=" + _trHours;
  if (_trSessionQuery.trim()) url += "&q=" + encodeURIComponent(_trSessionQuery.trim());
  var d = await api(url);
  if (!d || d.supported === false) {
    listEl.innerHTML =
      '<div class="empty-state"><p>' + esc(t("server_error")) + "</p></div>";
    return;
  }
  _trSessions = (d.sessions || []).map(function (s) {
    // 后端条目可能不带 session_key 字段，缺失时由三段拼回
    if (!s.session_key) {
      s.session_key = [s.platform, s.detail_type, s.target_id]
        .filter(function (p) {
          return !!p;
        })
        .join(":");
    }
    return s;
  });
  var countEl = _trEl("transcriptSessionCount");
  if (countEl) countEl.textContent = String(_trSessions.length);
  _trRenderPlatformFilter();
  if (!_trSessions.length) {
    listEl.innerHTML =
      '<div class="empty-state tr-session-empty"><p>' +
      esc(t("transcript_no_sessions")) +
      "</p></div>";
    return;
  }
  _trRenderSessionList();
}

// 会话列表渲染（搜索词过滤 + 已解析名称优先）
function _trRenderSessionList() {
  var listEl = _trEl("transcriptSessionList");
  if (!listEl) return;
  var kw = _trSessionQuery.trim().toLowerCase();
  var shown = _trSessions.filter(function (x) {
    if (_trTypeFilter) {
      var dt = String(x.detail_type || "").toLowerCase();
      var t = dt === "user" ? "private" : dt;
      if (t !== _trTypeFilter) return false;
    }
    if (_trPlatformFilter && String(x.platform || "") !== _trPlatformFilter) return false;
    if (!kw) return true;
    if (x.matches && x.matches.length) return true;
    var name = _trNameOf(x.session_key);
    return (x.session_key + " " + name + " " + (x.summary || "")).toLowerCase().indexOf(kw) !== -1;
  });
  if (!shown.length) {
    listEl.innerHTML =
      '<div class="empty-state tr-session-empty"><p>' + esc(t("transcript_no_match")) + "</p></div>";
    return;
  }
  var html = "";
  for (var i = 0; i < shown.length; i++) {
    var s = shown[i];
    var name = _trNameOf(s.session_key);
    html +=
      '<div class="tr-session' +
      (s.session_key === _trCurSession ? " active" : "") +
      '" data-key="' +
      esc(s.session_key) +
      '" onclick="selectTranscriptSession(\'' +
      _jsq(s.session_key) +
      "')\">" +
      '<div class="tr-session-top">' +
      '<span class="chip chip-pr tr-session-plat">' +
      esc(s.platform || "-") +
      "</span>" +
      '<span class="tr-session-type">' +
      esc(s.detail_type || "-") +
      "</span>" +
      '<span class="tr-session-time">' +
      esc(_trRelativeTime(s.last_ts)) +
      "</span>" +
      "</div>" +
      '<div class="tr-session-target">' +
      esc(name || s.target_id || "-") +
      "</div>" +
      (name ? '<div class="tr-session-id">' + esc(s.target_id || "-") + "</div>" : "") +
      '<div class="tr-session-summary">' +
      esc(s.summary || t("transcript_summary_empty")) +
      "</div>" +
      '<div class="tr-session-meta">' +
      t("transcript_msg_count") +
      " " +
      (s.count || 0) +
      (s.bot ? " · bot " + esc(s.bot) : "") +
      "</div>" +
      ((s.matches || [])
        .slice(0, 2)
        .map(function (mt) {
          return (
            '<button class="tr-session-match" onclick="event.stopPropagation();openTranscriptMatch(\'' +
            _jsq(s.session_key) +
            "','" +
            _jsq(mt.event_id || "") +
            "')\">" +
            '<span class="tr-session-match-id">' +
            esc(mt.message_id || mt.event_id || "") +
            "</span>" +
            '<span class="tr-session-match-text">' +
            esc(mt.preview || "") +
            "</span></button>"
          );
        })
        .join("")) +
      "</div>";
  }
  listEl.innerHTML = html;
  _trLoadNames(
    shown.map(function (x) {
      return x.session_key;
    })
  );
}

// 批量解析会话名；返回后重绘列表与详情头
async function _trLoadNames(keys) {
  // 名称按基础会话键解析：同一会话的多个 bot 共用一个名字
  var bases = [];
  keys.forEach(function (k) {
    var base = _trSplitKey(k).key;
    if (base && bases.indexOf(base) === -1) bases.push(base);
  });
  var todo = bases.filter(function (k) {
    return !_trNames.hasOwnProperty(k) && !_trNames["_pending_" + k];
  });
  if (!todo.length) return;
  todo.forEach(function (k) {
    _trNames["_pending_" + k] = 1;
  });
  var seq = ++_trNamesSeq;
  var d = await api("/api/transcript/names?sessions=" + encodeURIComponent(todo.join(",")));
  if (seq !== _trNamesSeq) return;
  todo.forEach(function (k) {
    delete _trNames["_pending_" + k];
  });
  var names = d && d.names ? d.names : {};
  var changed = false;
  Object.keys(names).forEach(function (k) {
    if (_trNames[k] !== names[k]) {
      _trNames[k] = names[k];
      changed = true;
    }
  });
  if (!changed) return;
  _trRenderSessionList();
  if (_trCurSession && _trNames[_trCurSession]) _trSessionHeader(_trCurSession);
}

export function selectTranscriptSession(key, keepMobile) {
  if (!key) return;
  _trCurSession = key;
  _trTraceId = ""; // 选中会话即退出链路查看模式
  _trMsgSeq++; // 立即失效在途请求
  _trSetTyping(false); // 换会话即结束上一段输入态
  _trSetTab("msgs");
  // 移动端单栏切换：进入详情
  if (!keepMobile) {
    var layout = _trEl("transcriptLayout");
    if (layout) layout.classList.add("show-detail");
  }
  var listEl = _trEl("transcriptSessionList");
  if (listEl) {
    listEl.querySelectorAll(".tr-session").forEach(function (el) {
      el.classList.toggle("active", el.getAttribute("data-key") === key);
    });
  }
  loadTranscriptMessages();
}

// 点搜索命中的消息：进入会话并滚动到该条（带高亮）
export function openTranscriptMatch(sessionKey, eventId) {
  _trPendingScrollEid = eventId || "";
  selectTranscriptSession(sessionKey);
}

export function showTranscriptList() {
  var layout = _trEl("transcriptLayout");
  if (layout) layout.classList.remove("show-detail");
}

// ════════════════ 消息文本渲染管线（媒体消息友好化） ════════════════
// SDK 存储侧的 text 有四种形态：① Python bytes repr（b'...'，媒体二进制被
// str() 化的产物）② OneBot 消息段 JSON 数组字符串 ③ CQ 码混排文本 ④ 纯文本。
// 这里按形态归一解析后输出转义的安全 HTML：媒体 → [图片] 等占位符，图片段
// 可渲染缩略图；url 仅放行 http(s)/data，javascript: 等一律拒绝。

function _trPh(label) {
  return '<span class="tr-ph">[' + esc(label) + "]</span>";
}

// 链接 url 白名单：仅 http(s)（其余降级为纯文本，javascript: 被拒绝）
function _trSafeLinkUrl(u) {
  var s = String(u || "").trim();
  return /^https?:\/\//i.test(s) ? s : "";
}

// base64:// 图片转 data URI（按解码后头部魔数推断 MIME，非图片字节返回空）
function _trBase64ToDataUri(u) {
  var b64 = String(u || "").slice(9).replace(/\s+/g, "");
  if (!b64) return "";
  var probe = b64.slice(0, 32);
  probe = probe.slice(0, probe.length - (probe.length % 4));
  var head = "";
  try {
    head = atob(probe);
  } catch (e) {
    return "";
  }
  var mime = "";
  if (head.indexOf("\x89PNG") === 0) mime = "image/png";
  else if (head.indexOf("\xff\xd8") === 0) mime = "image/jpeg";
  else if (head.indexOf("GIF8") === 0) mime = "image/gif";
  else if (head.indexOf("RIFF") === 0 && head.indexOf("WEBP") === 8)
    mime = "image/webp";
  else if (head.indexOf("BM") === 0) mime = "image/bmp";
  return mime ? "data:" + mime + ";base64," + b64 : "";
}

// 图片段渲染：base64:// → data URI 直接显示；http(s)/data: 显示缩略图；
// file:// 等本地路径浏览器不可读 → 仅占位。点击新窗口看原图。
function _trImgHtml(url) {
  var u = String(url || "").trim();
  var src = "";
  if (/^base64:\/\//i.test(u)) src = _trBase64ToDataUri(u);
  else if (_trIsRenderableUrl(u)) src = u;
  if (!src) return _trPh("图片");
  return (
    '<img class="tr-img" src="' +
    esc(src) +
    '" alt="' +
    esc("图片") +
    '" loading="lazy" onclick="openTranscriptImage(this.src)">'
  );
}

// 可点链接（http(s) 才渲染为 <a target=_blank>，其余转义为纯文本）
function _trLinkHtml(url, label) {
  var u = _trSafeLinkUrl(url);
  if (!u) return esc(String(label == null ? url : label));
  return (
    '<a href="' +
    esc(u) +
    '" target="_blank" rel="noopener noreferrer">' +
    esc(String(label || u)) +
    "</a>"
  );
}

// 从 bytes repr 内提取可打印文本中的 url（字符集已排除 repr 转义反斜杠/引号）
function _trExtractUrl(text) {
  var m = String(text || "").match(/https?:\/\/[^\s"'\\<>]+/);
  if (!m) return "";
  return m[0].replace(/[)\]}>,.!?'"]+$/, "");
}

// bytes repr 魔数 → 媒体类型占位（repr 中控制字节表现为 \xNN 转义文本，
// 个别实现也可能存 latin-1 解码后的原始字节，两种形态都匹配）
var _trBytesMagic = [
  [/\\x89PNG|\x89PNG/, "图片"],
  [/\\xff\\xd8|JFIF|\xff\xd8/, "图片"],
  [/GIF8/, "图片"],
  [/RIFF/, "视频"],
  [/OggS/, "音频"],
  [/ftyp/, "视频"],
  [/ID3/, "音频"],
  [/PK\\x03\\x04|PK\x03\x04/, "文件"],
];

// bytes repr 形态检测：b'/b" 开头，且含 repr 转义（\xNN、\n 等）或已知
// 魔数（避免把恰好以 b' 开头的普通文本误判）。结尾引号不作要求——存储侧
// 2000 字符截断可能把 repr 截在中途。
function _trLooksLikeBytesRepr(text) {
  var t = text.trim();
  if (t.length < 4) return false;
  var q = t.charAt(1);
  if (t.charAt(0) !== "b" || (q !== "'" && q !== '"')) return false;
  if (t.indexOf("\\") >= 0) return true;
  for (var i = 0; i < _trBytesMagic.length; i++) {
    if (_trBytesMagic[i][0].test(t)) return true;
  }
  return false;
}

function _trRenderBytesRepr(text) {
  var label = "二进制数据";
  for (var i = 0; i < _trBytesMagic.length; i++) {
    if (_trBytesMagic[i][0].test(text)) {
      label = _trBytesMagic[i][1];
      break;
    }
  }
  var html = _trPh(label);
  // repr 内嵌可打印文本（如 JSON 里含 url）→ 占位符附可点链接
  var url = _trExtractUrl(text);
  if (url) html += " " + _trLinkHtml(url, url);
  return html;
}

// CQ 码参数反转义（OneBot 转义规则：&#44; &#91; &#93; &amp;）
function _trCqUnescape(s) {
  return String(s || "")
    .replace(/&#44;/g, ",")
    .replace(/&#91;/g, "[")
    .replace(/&#93;/g, "]")
    .replace(/&amp;/g, "&");
}

function _trCqParams(raw) {
  var data = {};
  var parts = String(raw || "").split(",");
  for (var i = 0; i < parts.length; i++) {
    var p = parts[i];
    if (!p) continue;
    var eq = p.indexOf("=");
    if (eq < 0) continue;
    data[p.slice(0, eq).trim()] = _trCqUnescape(p.slice(eq + 1));
  }
  return data;
}

// CQ 码混排：CQ 码替换为占位/富媒体，普通文本段转义保留
//（CQ 参数键与 OneBot 段 data 键一致，复用 _trRenderSegment 的类型分派）
function _trRenderCq(text) {
  var re = /\[CQ:([^\],\s]+)((?:,[^\]]*)?)\]/g;
  var out = "";
  var last = 0;
  var m;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out += esc(text.slice(last, m.index));
    out += _trRenderSegment({ type: m[1], data: _trCqParams(m[2]) });
    last = m.index + m[0].length;
  }
  if (last < text.length) out += esc(text.slice(last));
  return out;
}

// OneBot 消息段 JSON 数组检测：trim 后以 [ 开头、JSON.parse 成功、为非空
// 数组且全部元素含字符串 type 字段（避免把普通 JSON 文本误判为段数组）
function _trTryParseSegments(text) {
  var t = text.replace(/^\s+|\s+$/g, "");
  if (t.charAt(0) !== "[") return null;
  var arr;
  try {
    arr = JSON.parse(t);
  } catch (e) {
    return null;
  }
  if (!Array.isArray(arr) || !arr.length) return null;
  for (var i = 0; i < arr.length; i++) {
    var seg = arr[i];
    if (
      !seg ||
      typeof seg !== "object" ||
      Array.isArray(seg) ||
      typeof seg.type !== "string"
    )
      return null;
  }
  return arr;
}

// json/xml 卡片段 → 摘要卡片（尽力提取标题/描述，失败仅显示 [卡片]）
function _trCardHtml(data) {
  var raw = data.data != null ? data.data : data;
  var title = "";
  var desc = "";
  if (typeof raw === "string") {
    try {
      var obj = JSON.parse(raw);
      if (obj && typeof obj === "object") {
        title = obj.title || obj.prompt || "";
        desc = obj.desc || obj.text || "";
      }
    } catch (e) {
      title = "";
    }
  } else if (raw && typeof raw === "object") {
    title = raw.title || raw.prompt || "";
    desc = raw.desc || raw.text || "";
  }
  var body = title ? esc(String(title)) : "";
  if (desc && desc !== title) body += (body ? " · " : "") + esc(String(desc));
  var raw = typeof raw === "string" ? raw : JSON.stringify(raw, null, 2);
  return (
    '<div class="tr-card tr-card-x" onclick="toggleTranscriptCard(this)">' +
    _trPh("卡片") +
    (body ? " " + body : "") +
    '<span class="tr-card-chev">▾</span>' +
    '<pre class="tr-card-raw">' +
    esc(raw) +
    "</pre>" +
    "</div>"
  );
}

export function toggleTranscriptCard(el) {
  if (el) el.classList.toggle("open");
}

// 音视频段：http(s) 地址渲染播放器，其余回落占位
function _trMediaHtml(data, tag, label) {
  var u = _trSafeLinkUrl(data.url || data.file);
  if (!u) return _trPh(label);
  return (
    "<" + tag + ' class="tr-media" src="' + esc(u) + '" controls preload="none"></' + tag + ">"
  );
}

// 单个 OneBot 11 标准消息段渲染（未知类型 → [type 名]）
function _trRenderSegment(seg) {
  var type = String(seg.type || "");
  var data = seg.data && typeof seg.data === "object" ? seg.data : {};
  switch (type) {
    case "text":
      return esc(String(data.text == null ? "" : data.text));
    case "image":
      return _trImgHtml(data.url || data.file);
    case "record":
    case "voice":
      return _trMediaHtml(data, "audio", "语音");
    case "video":
      return _trMediaHtml(data, "video", "视频");
    case "file": {
      var name = String(data.name || data.file_name || data.file || "");
      return _trPh(name ? "文件 " + name : "文件");
    }
    case "at":
    case "mention":
      return "@" + esc(String(data.qq == null ? data.user_id == null ? "" : data.user_id : data.qq));
    case "mention_all":
      return "@全体";
    case "face":
      return _trPh("表情");
    case "reply": {
      // 引用回复：淡样式前缀，若段内携带被引消息则附其文本摘要
      var quoted = "";
      var content = data.content != null ? data.content : data.message;
      if (Array.isArray(content)) {
        for (var i = 0; i < content.length; i++) {
          var c = content[i];
          if (c && c.type === "text" && c.data && c.data.text)
            quoted += String(c.data.text);
        }
      } else if (typeof content === "string") {
        quoted = content;
      }
      return (
        '<div class="tr-reply">' +
        esc("回复：" + (quoted ? " " + quoted : "")) +
        "</div>"
      );
    }
    case "forward":
    case "node":
      return _trPh("合并转发");
    case "json":
    case "xml":
      return _trCardHtml(data);
    case "share":
      return (
        _trPh("链接") +
        (data.url ? " " + _trLinkHtml(data.url, String(data.title || data.url)) : "")
      );
    case "location":
      return _trPh("位置") + (data.title ? " " + esc(String(data.title)) : "");
    case "music":
      return _trPh("音乐") + (data.title ? " " + esc(String(data.title)) : "");
    case "contact":
      return _trPh("联系人卡片");
    case "rps":
      return _trPh("猜拳");
    case "dice":
      return _trPh("骰子");
    case "shake":
      return _trPh("窗口抖动");
    case "poke":
      return _trPh("戳一戳");
    case "anonymous":
      return _trPh("匿名消息");
    default:
      return _trPh(type || "未知消息");
  }
}

function _trRenderSegments(arr) {
  var out = "";
  for (var i = 0; i < arr.length; i++) out += _trRenderSegment(arr[i]);
  return out;
}

// meta.media 描述（框架可选提供）：[{type, url, name, size}]，仅渲染 http(s)/data 地址
function _trRenderMediaList(list, platform) {
  var out = "";
  for (var i = 0; i < list.length; i++) {
    var m = list[i];
    if (!m || typeof m !== "object") continue;
    var type = String(m.type || "").toLowerCase();
    var kind =
      type === "audio" || type === "voice" || type === "record"
        ? "audio"
        : type === "video"
          ? "video"
          : type === "image" || type === "sticker" || type === "emoji"
            ? "image"
            : "file";
    var src = String(m.url || m.file || "");
    var hasSrc = _trIsRenderableUrl(src);
    if (hasSrc) {
      out +=
        kind === "image"
          ? _trImgHtml(src)
          : kind === "file"
            ? _trMediaFileHtml(m)
            : _trMediaHtml({ url: src }, kind, kind === "audio" ? "语音" : "视频");
      continue;
    }
    if (m.file_id) {
      // 仅给 file_id：先占位，渲染结束后按需向适配器解析
      out +=
        '<span class="tr-media-ref" data-file-id="' +
        esc(String(m.file_id)) +
        '" data-kind="' +
        kind +
        '" data-platform="' +
        esc(platform || "") +
        '" data-name="' +
        esc(String(m.name || "")) +
        '">' +
        esc(kind === "image" ? "[图片]" : kind === "audio" ? "[语音]" : kind === "video" ? "[视频]" : "[文件]") +
        "</span>";
      continue;
    }
    out += kind === "file" ? _trMediaFileHtml(m) : _trPh(kind === "image" ? "图片" : kind === "audio" ? "语音" : "视频");
  }
  return out;
}

// 可渲染地址：http(s)/data:image 或同源相对路径；其余带 scheme 的一律拒绝
function _trIsRenderableUrl(u) {
  var s = String(u || "").trim();
  if (!s) return false;
  var scheme = s.match(/^([a-z][a-z0-9+.-]*):/i);
  if (!scheme) return !s.startsWith("//");
  var name = scheme[1].toLowerCase();
  if (name === "http" || name === "https") return true;
  return name === "data" && /^data:image\//i.test(s);
}

function _trMediaFileHtml(m) {
  var name = String(m.name || m.filename || "");
  return _trPh(name ? "文件 " + name : "文件");
}

// file_id → url/path（适配器实现 get_file 时可用，否则保留占位）
async function _trResolveMediaRefs(rootEl) {
  if (!rootEl) return;
  var refs = rootEl.querySelectorAll(".tr-media-ref");
  for (var i = 0; i < refs.length; i++) {
    var el = refs[i];
    var fid = el.getAttribute("data-file-id");
    var platform = el.getAttribute("data-platform") || _trSplitKey(_trCurSession).platform;
    if (!fid || !platform) continue;
    var d = await api(
      "/api/dsl/file?platform=" +
        encodeURIComponent(platform) +
        "&file_id=" +
        encodeURIComponent(fid) +
        "&type=url"
    );
    if (!d || !d.success || !d.url || !_trIsRenderableUrl(d.url)) continue;
    var kind = el.getAttribute("data-kind");
    var html =
      kind === "image"
        ? _trImgHtml(d.url)
        : kind === "file"
          ? '<a class="tr-file-link" href="' +
            esc(d.url) +
            '" target="_blank" rel="noopener noreferrer">' +
            esc(d.name || el.getAttribute("data-name") || d.url) +
            "</a>"
          : _trMediaHtml({ url: d.url }, kind, kind === "audio" ? "语音" : "视频");
    el.outerHTML = html;
  }
}

// 主入口：meta.media 描述优先；否则按形态归一渲染消息文本
export function _trFormatMessageText(raw, meta, platform) {
  if (meta && Array.isArray(meta.media) && meta.media.length) {
    return _trRenderMediaList(meta.media, platform);
  }
  var text = raw == null ? "" : String(raw);
  if (!text) return "";
  if (_trLooksLikeBytesRepr(text)) return _trRenderBytesRepr(text);
  var segs = _trTryParseSegments(text);
  if (segs) return _trRenderSegments(segs);
  if (text.indexOf("[CQ:") >= 0) return _trRenderCq(text);
  return _trRenderTokens(esc(text));
}

// 纯文本中的占位符（alt_message 形态：[图片] [表情:318] 等）渲染为芯片；
// 输入已转义，这里只匹配转义后的方括号文本
function _trRenderTokens(escaped) {
  return String(escaped).replace(
    /\[(图片|语音|视频|文件|合并转发|卡片|位置|链接|音乐|猜拳|骰子|戳一戳|窗口抖动|匿名消息|表情:[^\]]{1,16})\]/g,
    function (m, name) {
      return '<span class="tr-token">' + m + "</span>";
    }
  );
}

// 原图查看：http(s) 直接新窗口打开；data: URI 不允许顶层导航，
// 写入空白文档展示。导出供内联 onclick 经 window 挂载调用。
export function openTranscriptImage(src) {
  src = String(src || "");
  var w = window.open("", "_blank");
  if (!w) return;
  if (/^https?:\/\//i.test(src)) {
    w.location.href = src;
    return;
  }
  var doc = w.document;
  doc.open();
  doc.write(
    '<!doctype html><meta charset="utf-8"><title>' +
      esc("图片") +
      "</title>" +
      '<body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#000">' +
      '<img src="' +
      src.replace(/"/g, "&quot;") +
      '" style="max-width:100%;max-height:100%;object-fit:contain">' +
      "</body>"
  );
  doc.close();
}

// ════════════════ 详情：头部 / 标签 / 横幅 ════════════════

function _trRenderDetailEmpty() {
  var emptyEl = _trEl("transcriptDetailEmpty");
  var card = _trEl("transcriptMsgsCard");
  if (emptyEl) emptyEl.style.display = "";
  if (card) card.style.display = "none";
}

// 会话键：platform:detail_type:target_id[#bot]；同一会话多个 bot 各自一个会话
function _trSplitKey(key) {
  var raw = String(key || "");
  var bot = "";
  var h = raw.indexOf("#");
  if (h >= 0) {
    bot = raw.slice(h + 1);
    raw = raw.slice(0, h);
  }
  var parts = raw.split(":");
  return {
    key: raw,
    bot: bot,
    platform: parts[0] || "-",
    detailType: parts[1] || "-",
    targetId: parts[2] || "-",
  };
}

// 会话名按基础键缓存（不含 bot）
function _trNameOf(sessionKey) {
  return _trNames[_trSplitKey(sessionKey).key] || "";
}

function _trSessionHeader(sessionKey) {
  var k = _trSplitKey(sessionKey);
  var head = _trEl("transcriptCurHead");
  if (!head) return;
  var name = _trNameOf(sessionKey);
  head.innerHTML =
    '<span class="chip chip-pr tr-session-plat" title="' +
    esc(k.platform) +
    '">' +
    esc(k.platform) +
    "</span>" +
    '<span class="tr-detail-title" title="' +
    esc(name || k.targetId) +
    '">' +
    esc(name || k.targetId) +
    "</span>" +
    '<span class="tr-detail-sub">' +
    esc(k.detailType) +
    " · " +
    esc(k.key) +
    (k.bot ? " · bot " + esc(k.bot) : "") +
    "</span>";
}

function _trRenderTraceBanner() {
  var banner = _trEl("transcriptTraceBanner");
  if (!banner) return;
  if (_trTraceId) {
    banner.style.display = "";
    banner.innerHTML =
      '<span class="chip chip-pr">' +
      esc(t("transcript_trace_banner")) +
      "</span>" +
      '<span class="tr-trace-id">' +
      esc(_trTraceId) +
      "</span>" +
      '<button class="btn btn-secondary btn-xs" onclick="exitTranscriptTrace()">' +
      esc(t("transcript_trace_close")) +
      "</button>";
  } else {
    banner.style.display = "none";
    banner.innerHTML = "";
  }
}

export function exitTranscriptTrace() {
  _trTraceId = "";
  loadTranscriptMessages();
}

// 标签切换：只改状态与高亮，是否重载由调用方决定
function _trSetTab(tab) {
  _trTab = tab === "events" ? "events" : "msgs";
  var tabs = _trEl("transcriptTabs");
  if (!tabs) return;
  tabs.querySelectorAll(".tr-tab").forEach(function (btn) {
    btn.classList.toggle("active", btn.getAttribute("data-tab") === _trTab);
  });
}

export function switchTranscriptTab(tab) {
  if (_trTab === tab) return;
  _trTraceId = ""; // 事件标签不承载链路回放
  _trSetTab(tab);
  loadTranscriptMessages();
}

function _trSetTabCount(id, n) {
  var el = _trEl(id);
  if (el) el.textContent = n ? String(n) : "";
}

// 头部「更多」菜单（窄屏）
export function toggleTranscriptMore() {
  var wrap = _trEl("transcriptMoreWrap");
  if (wrap) wrap.classList.toggle("open");
}

export function closeTranscriptMore() {
  var wrap = _trEl("transcriptMoreWrap");
  if (wrap) wrap.classList.remove("open");
}

function _trBindMoreDismiss() {
  if (_trMoreBound) return;
  _trMoreBound = true;
  document.addEventListener("click", function (e) {
    var wrap = _trEl("transcriptMoreWrap");
    if (wrap && wrap.classList.contains("open") && !wrap.contains(e.target)) {
      closeTranscriptMore();
    }
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") closeTranscriptMore();
  });
}

// 键盘态：正文输入框 focus/blur 置态；点发送区以外与切换会话时清除
function _trSetTyping(on) {
  var layout = _trEl("transcriptLayout");
  if (layout) layout.classList.toggle("tr-typing", !!on);
}

function _trBindTyping() {
  if (_trTypingBound) return;
  _trTypingBound = true;
  var input = _trEl("trComposerInput");
  if (!input) return;
  input.addEventListener("focus", function () {
    _trSetTyping(true);
  });
  input.addEventListener("blur", function () {
    _trSetTyping(false);
  });
  // 戳发送区以外的任何位置都算结束输入（软键盘被系统收起时不一定有 blur）
  document.addEventListener(
    "pointerdown",
    function (e) {
      var composer = _trEl("transcriptComposer");
      if (composer && e.target && composer.contains(e.target)) return;
      _trSetTyping(false);
    },
    true
  );
}

// 触屏无悬停：点按气泡展开「回复 / @ 发言者」，点别处收起
function _trBindMsgTap() {
  if (_trMsgTapBound) return;
  _trMsgTapBound = true;
  document.addEventListener("click", function (e) {
    if (!window.matchMedia || !window.matchMedia("(hover: none)").matches) return;
    var target = e.target;
    var bubble = target && target.closest ? target.closest(".tr-bubble") : null;
    var msg = bubble && bubble.closest ? bubble.closest(".tr-msg") : null;
    var active = document.querySelectorAll(".tr-msg.is-active");
    for (var i = 0; i < active.length; i++) {
      if (active[i] !== msg) active[i].classList.remove("is-active");
    }
    var acts = msg ? msg.querySelector(".tr-actions") : null;
    if (!acts || !acts.children.length) return;
    if (target.closest("button") || target.closest("a")) return;
    msg.classList.toggle("is-active");
  });
}

// 消息区加载骨架（三行 skeleton）：切换会话/链路时清空并立即给反馈
function _trShowListSkeleton(listEl) {
  var row = function (width, right) {
    return (
      '<div class="tr-skel' +
      (right ? " right" : "") +
      '"><div class="skeleton skeleton-text" style="width:' +
      width +
      '%"></div></div>'
    );
  };
  listEl.innerHTML = row(58, false) + row(76, true) + row(42, false);
}

// ════════════════ 消息流 / 事件流（右栏） ════════════════

export async function loadTranscriptMessages() {
  var card = _trEl("transcriptMsgsCard");
  var emptyEl = _trEl("transcriptDetailEmpty");
  var listEl = _trEl("transcriptMsgList");
  if (!card || !listEl) return;
  closeTranscriptMore();

  // 竞态防护：发起请求前捕获令牌，await 返回后不一致即为过期响应
  var seq = ++_trMsgSeq;

  if (_trTraceId) {
    // 链路查看模式：消息区展示按 trace_id 查询的出站记录
    if (emptyEl) emptyEl.style.display = "none";
    card.style.display = "";
    _trRenderTraceBanner();
    // 链路回放保留会话头部
    _trSessionHeader(_trCurSession);
    _trShowListSkeleton(listEl);
    var dTrace = await api(
      "/api/transcript/trace?trace_id=" + encodeURIComponent(_trTraceId)
    );
    if (seq !== _trMsgSeq) return; // 过期响应：已有更新的加载，丢弃
    var traceMsgs =
      dTrace && dTrace.supported !== false ? dTrace.messages || [] : [];
    if (!traceMsgs.length) {
      listEl.innerHTML =
        '<div class="empty-state"><p>' + esc(t("transcript_trace_empty")) + "</p></div>";
      return;
    }
    _trRenderMsgList(listEl, traceMsgs);
    return;
  }

  if (!_trCurSession) {
    _trRenderDetailEmpty();
    return;
  }
  if (emptyEl) emptyEl.style.display = "none";
  card.style.display = "";
  _trRenderTraceBanner();
  _trSessionHeader(_trCurSession);
  _trShowListSkeleton(listEl); // 即时反馈：先清空并显示骨架
  _trLoadCapabilities(_trCurSession); // 发送区能力（不阻塞消息渲染）

  if (_trTab === "events") {
    await _trLoadEvents(seq);
    return;
  }

  var d = await api(
    "/api/transcript?session=" +
      encodeURIComponent(_trCurSession) +
      "&n=100"
  );
  if (seq !== _trMsgSeq) return; // 过期响应：会话已切换，丢弃本次渲染
  var msgs = d && d.supported !== false ? d.messages || [] : [];
  _trSetTabCount("trTabMsgCount", msgs.length);
  if (!msgs.length) {
    listEl.innerHTML =
      '<div class="empty-state"><p>' + esc(t("transcript_msg_empty")) + "</p></div>";
    return;
  }
  _trRenderMsgList(listEl, msgs);
}

function _trDateLabel(ts) {
  var d = new Date(ts * 1000);
  var days = ["日", "一", "二", "三", "四", "五", "六"];
  var today = new Date();
  var yest = new Date(today.getTime() - 86400000);
  var md = d.getMonth() + 1 + "月" + d.getDate() + "日";
  if (d.toDateString() === today.toDateString()) return t("today") + " " + md;
  if (d.toDateString() === yest.toDateString()) return t("yesterday") + " " + md;
  return md + " 周" + days[d.getDay()];
}

// 单条消息 HTML：整表渲染与 WS 增量共用，气泡结构与入口保持一致
function _trMsgHtml(m) {
  var k = _trSplitKey(_trCurSession);
  var isBot = String(m.role || "") === "bot";
  var ts = Number(m.ts) || 0;
  var eid = String(m.event_id || "");
  var meta = m.meta;
  var sender = "";
  if (meta && typeof meta === "object" && meta.nickname) {
    sender = String(meta.nickname);
  } else if (m.sender) {
    sender = String(m.sender);
  }
  // 私聊会话：发送者 ID 与会话目标一致时显示已解析的会话名
  if (sender && sender === k.targetId && _trNames[_trCurSession])
    sender = _trNames[_trCurSession];
  var mid = "";
  if (meta && typeof meta === "object" && meta.message_id)
    mid = String(meta.message_id);
  var actions =
    '<div class="tr-actions">' +
    (mid
      ? '<button class="tr-act" onclick="quoteTranscriptMessage(\'' +
        _jsq(mid) +
        "')\">" +
        esc(t("transcript_reply")) +
        "</button>"
      : "") +
    (!isBot && m.sender
      ? '<button class="tr-act" onclick="mentionTranscriptSender(\'' +
        _jsq(String(m.sender)) +
        "')\">" +
        esc(t("transcript_mention")) +
        "</button>"
      : "") +
    "</div>";
  return (
    '<div class="tr-msg ' +
    (isBot ? "bot" : "user") +
    '" data-eid="' +
    esc(eid) +
    '" data-mid="' +
    esc(mid) +
    '">' +
    '<div class="tr-bubble">' +
    (sender ? '<div class="tr-sender">' + esc(sender) + "</div>" : "") +
    '<div class="tr-text">' +
    _trFormatMessageText(m.text, meta, k.platform) +
    "</div>" +
    '<div class="tr-meta">' +
    "<span>" +
    esc(formatTime(ts)) +
    "</span>" +
    (m.received_by && m.received_by.length > 1
      ? '<span class="tr-multi-bot" title="' +
        esc(m.received_by.join(", ")) +
        '">' +
        esc(t("transcript_multi_bot")) +
        "</span>"
      : "") +
    '<button class="tr-meta-btn" onclick="openTranscriptMeta(this)" data-eid="' +
    esc(eid) +
    '" data-meta="' +
    esc(
      JSON.stringify(
        m.received_by
          ? Object.assign({}, meta || {}, { received_by: m.received_by })
          : meta || {},
      ),
    ) +
    '" title="' +
    esc(t("transcript_meta_action")) +
    '" aria-label="' +
    esc(t("transcript_meta_action")) +
    '">' +
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>' +
    "</button>" +
    "</div>" +
    actions +
    "</div>" +
    "</div>"
  );
}

// 消息流里是否已有该事件（重复推送 / 重连重放时跳过）
function _trHasEid(listEl, eid) {
  if (!eid) return false;
  var nodes = listEl.querySelectorAll(".tr-msg");
  for (var i = 0; i < nodes.length; i++) {
    if (nodes[i].getAttribute("data-eid") === eid) return true;
  }
  return false;
}

function _trRenderMsgList(listEl, msgs) {
  var html = "";
  var lastDay = "";
  for (var i = 0; i < msgs.length; i++) {
    var m = msgs[i];
    var ts = Number(m.ts) || 0;
    var day = ts ? new Date(ts * 1000).toDateString() : "";
    if (day && day !== lastDay) {
      lastDay = day;
      html += '<div class="tr-date">' + esc(_trDateLabel(ts)) + "</div>";
    }
    html += _trMsgHtml(m);
  }
  _trLastDayKey = lastDay;
  listEl.innerHTML = html;
  _trResolveMediaRefs(listEl);
  // 聊天语义：新消息沉底；搜索跳转时定位到目标并高亮
  if (_trPendingScrollEid) {
    var target = null;
    var all = listEl.querySelectorAll(".tr-msg");
    for (var j = 0; j < all.length; j++) {
      if (all[j].getAttribute("data-eid") === _trPendingScrollEid) {
        target = all[j];
        break;
      }
    }
    _trPendingScrollEid = "";
    if (target) {
      target.classList.add("tr-msg-hit");
      target.scrollIntoView({ block: "center" });
      setTimeout(function () {
        target.classList.remove("tr-msg-hit");
      }, 1600);
      return;
    }
  }
  listEl.scrollTop = listEl.scrollHeight;
}

// 气泡元数据：消息 ID / 事件 ID / 发送者 / 原始 meta
export function openTranscriptMeta(btn) {
  if (!btn) return;
  var eid = btn.getAttribute("data-eid") || "";
  var raw = btn.getAttribute("data-meta") || "{}";
  var meta = {};
  try {
    meta = JSON.parse(raw);
  } catch (e) {}
  var rows = [];
  var add = function (k, v) {
    if (v == null || v === "") return;
    rows.push(
      '<div class="fb-err-row"><span>' +
        esc(k) +
        "</span><code>" +
        esc(privText(String(v))) +
        "</code></div>"
    );
  };
  add("message_id", meta.message_id);
  add("event_id", eid);
  add("sender", meta.sender || "");
  add("self_id", meta.self_id);
  add("nickname", meta.nickname);
  add("sub_type", meta.sub_type);
  var json = JSON.stringify(meta, null, 2);
  var html =
    '<div class="fb-err">' +
    (rows.join("") || '<div class="fb-err-row"><span>' + esc(t("no_data")) + "</span></div>") +
    '<pre class="fb-err-body">' + esc(json) + "</pre></div>";
  showModal(t("transcript_meta_title"), html, [
    eid ? { label: t("transcript_trace_action"), value: "trace" } : null,
    { label: t("copy"), value: "copy" },
    { label: t("close"), value: null, primary: true },
  ].filter(Boolean)).then(function (choice) {
    if (choice === "trace") {
      _trTraceId = eid;
      _trSetTab("msgs");
      loadTranscriptMessages();
      return;
    }
    if (choice === "copy" && typeof _copyToClipboard === "function") {
      _copyToClipboard(json).then(
        function () {
          toast(t("copied_to_clipboard"), "ok");
        },
        function () {
          toast(t("copy_failed"), "er");
        }
      );
    }
  });
}

// 回复消息：填入回复目标并聚焦输入框
export function quoteTranscriptMessage(messageId) {
  var row = _trEl("trModsRow");
  if (row) row.style.display = "";
  var reply = _trEl("trModReply");
  if (reply) reply.value = messageId;
  var input = _trEl("trComposerInput");
  if (input) {
    input.focus({ preventScroll: true });
    input.scrollIntoView({ block: "nearest" });
  }
}

// @ 发言者：追加到 @ 列表并聚焦输入框
export function mentionTranscriptSender(userId) {
  if (!userId) return;
  var row = _trEl("trModsRow");
  if (row) row.style.display = "";
  var at = _trEl("trModAt");
  if (at) {
    var cur = at.value
      .split(/[,，\s]+/)
      .map(function (x) {
        return x.trim();
      })
      .filter(Boolean);
    if (cur.indexOf(String(userId)) === -1) cur.push(String(userId));
    at.value = cur.join(", ");
  }
  var input = _trEl("trComposerInput");
  if (input) {
    input.focus({ preventScroll: true });
    input.scrollIntoView({ block: "nearest" });
  }
}

// @ 目标：从最近消息发送者多选，追加进现有列表
export async function pickTranscriptAt() {
  var at = _trEl("trModAt");
  if (!at) return;
  var platform = _trSplitKey(_trCurSession).platform;
  var current = String(at.value || "")
    .split(/[,，\s]+/)
    .map(function (x) {
      return x.trim();
    })
    .filter(Boolean);
  var list = [];
  try {
    var d = await api("/api/master/candidates");
    list = (d && d.candidates) || [];
  } catch (e) {}
  openCandidatePicker({
    title: t("pick_title_users"),
    hint: t("pick_hint_users"),
    emptyText: t("pick_empty_users"),
    multi: true,
    allowCustom: true,
    customPlaceholder: t("pick_add_custom"),
    selected: current,
    candidates: userCandidates(list, platform),
    onConfirm: function (values) {
      at.value = mergePickEntries(current, values).join(", ");
      var input = _trEl("trComposerInput");
      if (input) input.focus({ preventScroll: true });
    },
  });
}

// 回复目标：从当前会话已渲染消息中选择（取平台 message_id）
export function pickTranscriptReply() {
  var reply = _trEl("trModReply");
  if (!reply) return;
  var rows = [];
  var list = _trEl("transcriptMsgList");
  if (list) {
    list.querySelectorAll(".tr-msg").forEach(function (row) {
      var mid = row.getAttribute("data-mid") || "";
      if (!mid) return;
      var senderEl = row.querySelector(".tr-sender");
      var textEl = row.querySelector(".tr-text");
      var text = textEl ? String(textEl.textContent || "").trim() : "";
      rows.push({
        value: mid,
        label: (senderEl ? String(senderEl.textContent || "") : "") || mid,
        desc: text.slice(0, 70),
        keywords: text,
      });
    });
  }
  rows.reverse();
  openCandidatePicker({
    title: t("pick_title_messages"),
    hint: t("pick_hint_messages"),
    emptyText: t("pick_empty_messages"),
    multi: false,
    allowCustom: true,
    customPlaceholder: t("pick_add_custom"),
    candidates: rows,
    onPick: function (cand) {
      reply.value = cand.value;
      var input = _trEl("trComposerInput");
      if (input) input.focus({ preventScroll: true });
    },
  });
}

// 复制文本（消息 ID 等）
export function copyTranscriptText(el) {
  var v = el ? el.getAttribute("data-copy") : "";
  if (!v || typeof _copyToClipboard !== "function") return;
  _copyToClipboard(v).then(
    function () {
      toast(t("copied_to_clipboard"), "ok");
    },
    function () {
      toast(t("copy_failed"), "er");
    }
  );
}

export function copyTranscriptTraceId(el) {
  var eid = el ? el.getAttribute("data-eid") : "";
  if (!eid) return;
  _trTraceId = eid;
  _trSetTab("msgs");
  loadTranscriptMessages();
}

// ---- 事件标签：会话内事件时间线（复用 /api/events?session=） ----

// 事件日志的时间字段：真实后端为 timestamp，演示 mock 为 time
function _trEvTs(e) {
  var v = Number(e && e.timestamp != null ? e.timestamp : e && e.time);
  return isFinite(v) && v > 0 ? v : 0;
}

// 原始 JSON：隐私模式下 ID 类字段（*_id）打码后再展示
function _trEvRaw(e) {
  var raw = {};
  for (var k in e) {
    if (!Object.prototype.hasOwnProperty.call(e, k)) continue;
    raw[k] = typeof e[k] === "string" && /_id$/.test(k) ? privText(e[k]) : e[k];
  }
  return JSON.stringify(raw, null, 2);
}

function _trEventHtml(e) {
  var type = String(e.type || "meta");
  var cls =
    type === "message" ? "chip-pr" : type === "notice" ? "chip-wr" : type === "request" ? "chip-sc" : "";
  var parts = [];
  var title = e.alt_message || e.detail_type || "";
  if (typeof title !== "string") title = JSON.stringify(title);
  if (e.detail_type && title !== e.detail_type) parts.push(esc(String(e.detail_type)));
  if (e.sub_type) parts.push(esc(String(e.sub_type)));
  if (e.self_id) parts.push("bot " + esc(privText(String(e.self_id))));
  if (e.user_id) parts.push("user " + esc(privText(String(e.user_id))));
  if (e.group_id) parts.push("group " + esc(privText(String(e.group_id))));
  if (e.channel_id) parts.push("channel " + esc(privText(String(e.channel_id))));
  return (
    '<div class="tr-ev" onclick="toggleTranscriptEvent(this)">' +
    '<div class="tr-ev-head">' +
    '<span class="tr-ev-time">' +
    esc(formatTime(_trEvTs(e))) +
    "</span>" +
    '<span class="chip tr-ev-type ' +
    cls +
    '">' +
    esc(t(type) || type) +
    "</span>" +
    '<div class="tr-ev-body"><div class="tr-ev-title">' +
    (title ? esc(title) : '<span class="tr-ph">-</span>') +
    "</div>" +
    (parts.length ? '<div class="tr-ev-sub">' + parts.join(" · ") + "</div>" : "") +
    "</div>" +
    '<svg class="tr-ev-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>' +
    "</div>" +
    '<pre class="tr-ev-raw">' +
    esc(_trEvRaw(e)) +
    "</pre>" +
    "</div>"
  );
}

export function toggleTranscriptEvent(el) {
  if (el) el.classList.toggle("open");
}

var _trEvCache = []; // 当前会话的事件（时间升序）

function _trEvFilterBarHtml() {
  var types = ["all", "message", "notice", "request", "meta"];
  var html = '<div class="tr-ev-filter" id="trEvFilterBar">';
  for (var i = 0; i < types.length; i++) {
    var tp = types[i];
    html +=
      '<button class="tr-ev-chip' + (_trEvFilter === tp ? " active" : "") +
      '" data-type="' + tp + '" onclick="setTranscriptEvFilter(\'' + tp + '\')">' +
      esc(tp === "all" ? t("transcript_filter_all") : t(tp) || tp) +
      "</button>";
  }
  return html + "</div>";
}

export function setTranscriptEvFilter(type) {
  _trEvFilter = type;
  _trRenderEvents();
}

function _trRenderEvents() {
  var listEl = _trEl("transcriptMsgList");
  if (!listEl) return;
  var evts = _trEvCache.filter(function (e) {
    return _trEvFilter === "all" || String(e.type || "meta") === _trEvFilter;
  });
  listEl.innerHTML =
    _trEvFilterBarHtml() +
    (evts.length
      ? evts.map(_trEventHtml).join("")
      : '<div class="empty-state"><p>' + esc(t("transcript_events_empty")) + "</p></div>");
  var bar = listEl.querySelector("#trEvFilterBar");
  if (bar) bar.onclick = null;
}

async function _trLoadEvents(seq) {
  var listEl = _trEl("transcriptMsgList");
  var d = await api(
    "/api/events?session=" +
      encodeURIComponent(_trSplitKey(_trCurSession).key) +
      "&limit=200"
  );
  if (seq !== _trMsgSeq) return;
  var evts = d && Array.isArray(d.events) ? d.events.slice() : [];
  evts.sort(function (a, b) {
    return _trEvTs(a) - _trEvTs(b);
  });
  _trEvCache = evts;
  _trSetTabCount("trTabEvCount", evts.length);
  if (!evts.length) {
    listEl.innerHTML =
      '<div class="empty-state"><p>' + esc(t("transcript_events_empty")) + "</p></div>";
    return;
  }
  _trRenderEvents();
}

// WS 事件增量：命中当前会话时把消息 / 事件追加到打开的标签（ws.js 转发）
var _trWsListTimer = 0;

function _trScheduleListRefresh() {
  clearTimeout(_trWsListTimer);
  _trWsListTimer = setTimeout(function () {
    if (document.querySelector(".page.active")?.id !== "p-transcript") return;
    loadTranscriptSessions();
  }, 1200);
}

export function _trWsEvent(ev) {
  if (!ev || !authed) return;
  if (document.querySelector(".page.active")?.id !== "p-transcript") return;
  if (!_trCurSession || _trTraceId) return;
  var type = String(ev.type || "");
  if (type !== "message" && type !== "notice" && type !== "request" && type !== "meta") return;
  _trScheduleListRefresh();
  var parts = _trCurSession.split(":");
  if (String(ev.platform || "") !== parts[0]) return;
  var target = parts[2] || "";
  var dt = (parts[1] || "").toLowerCase();
  var evTarget =
    dt === "private" || dt === "user"
      ? String(ev.user_id || "")
      : String(ev.group_id || ev.channel_id || "");
  if (!target || evTarget !== target) return;
  var curBot = _trSplitKey(_trCurSession).bot;
  if (curBot && String(ev.self_id || "") !== curBot) return;
  var ts = Number(ev.time != null ? ev.time : ev.timestamp) || Date.now() / 1000;
  if (_trTab === "events") {
    var evId = String(ev.id || "");
    if (evId) {
      for (var i = 0; i < _trEvCache.length; i++) {
        if (String(_trEvCache[i].id || "") === evId) return;
      }
    }
    _trEvCache.push(ev);
    _trSetTabCount("trTabEvCount", _trEvCache.length);
    if (_trEvFilter === "all" || _trEvFilter === type) {
      var listEl = _trEl("transcriptMsgList");
      if (listEl) {
        listEl.insertAdjacentHTML("beforeend", _trEventHtml(ev));
        while (listEl.querySelectorAll(".tr-ev").length > 300) {
          var firstEv = listEl.querySelector(".tr-ev");
          if (!firstEv) break;
          firstEv.remove();
        }
        listEl.scrollTop = listEl.scrollHeight;
      }
    }
    return;
  }
  if (type !== "message") return;
  var listEl = _trEl("transcriptMsgList");
  if (!listEl) return;
  var text = String(ev.alt_message || "");
  if (!text) return;
  var eid = String(ev.id || "");
  if (_trHasEid(listEl, eid)) return;
  var selfId = String(ev.self_id || "");
  var uid = String(ev.user_id || "");
  var html = "";
  var day = new Date(ts * 1000).toDateString();
  if (day !== _trLastDayKey) {
    _trLastDayKey = day;
    html += '<div class="tr-date">' + esc(_trDateLabel(ts)) + "</div>";
  }
  html += _trMsgHtml({
    role: selfId && uid === selfId ? "bot" : "user",
    ts: ts,
    event_id: eid,
    sender: uid,
    meta: ev.meta,
    text: text,
  });
  var empty = listEl.querySelector(".empty-state");
  if (empty) empty.remove();
  listEl.insertAdjacentHTML("beforeend", html);
  _trResolveMediaRefs(listEl);
  var count = listEl.querySelectorAll(".tr-msg").length;
  while (count > 300) {
    var firstMsg = listEl.querySelector(".tr-msg");
    if (!firstMsg) break;
    firstMsg.remove();
    count--;
  }
  _trSetTabCount("trTabMsgCount", count);
  listEl.scrollTop = listEl.scrollHeight;
}

// ════════════════ 发送区（SendDSL） ════════════════

// 按会话平台拉出站能力；会话已切换时丢弃过期结果
async function _trLoadCapabilities(session) {
  var platform = _trSplitKey(session).platform;
  var seq = ++_trCapSeq;
  var cap = null;
  try {
    cap = await api("/api/dsl/capabilities?platform=" + encodeURIComponent(platform));
  } catch (e) {
    cap = null;
  }
  if (seq !== _trCapSeq || _trCurSession !== session) return null;
  _trCap = cap && typeof cap === "object" ? cap : null;
  _trRenderComposer();
  return _trCap;
}

function _trSendMethods() {
  // 适配器未加载（available=false）时不给方法清单：旧后端可能仍返回基类签名
  if (!_trCap || _trCap.available === false) return [];
  return Array.isArray(_trCap.send_methods) ? _trCap.send_methods : [];
}

function _trMethodSchema(name) {
  var methods = _trSendMethods();
  for (var i = 0; i < methods.length; i++) {
    if (methods[i].name === name) return methods[i];
  }
  return null;
}

// 标准发送方法 / 参数的本地化名；平台扩展方法或未收录的参数回退为原名
function _trLabel(prefix, name) {
  var key = prefix + name;
  var s = t(key);
  return s && s !== key ? s : "";
}

function _trMethodLabel(m) {
  var label = _trLabel("transcript_m_", m.name);
  return label ? label + " · " + m.name : m.name;
}

function _trArgLabel(a) {
  return _trLabel("transcript_arg_", a.name) || a.name;
}

export function onTranscriptMethodChange(name) {
  var wasJson = _trComposerIsJson();
  _trMethod = name;
  try {
    localStorage.setItem("ep_tr_method", name);
  } catch (e) {}
  var input = _trEl("trComposerInput");
  if (input && _trComposerIsJson() !== wasJson) {
    // 文本 ↔ JSON 切换时重置内容
    input.value = _trComposerIsJson() ? _TR_JSON_TEMPLATE : "";
    autoGrowTranscriptComposer(input);
  }
  _trRenderSendArgs();
}

export function onTranscriptAccountChange(value) {
  _trAccount = value || "";
  try {
    localStorage.setItem("ep_tr_account", _trAccount);
  } catch (e) {}
}

function _trRenderComposer() {
  var cap = _trCap;
  var methods = _trSendMethods();
  var usable = !!cap && cap.available !== false;
  var sel = _trEl("trSendMethod");
  if (sel) {
    if (!_trMethodSchema(_trMethod)) {
      var saved = "";
      try {
        saved = localStorage.getItem("ep_tr_method") || "";
      } catch (e) {}
      _trMethod = _trMethodSchema(saved) ? saved : methods.length ? methods[0].name : "";
    }
    sel.innerHTML = methods
      .map(function (m) {
        return (
          '<option value="' + esc(m.name) + '"' + (m.name === _trMethod ? " selected" : "") + ">" +
          esc(_trMethodLabel(m)) +
          "</option>"
        );
      })
      .join("");
    // 显隐打在容器上；原生 select 由组件库替换
    _trEnhanceSelect(sel);
    var selWrap = _trEl("trSendMethodWrap");
    if (selWrap) selWrap.style.display = methods.length ? "" : "none";
  }
  var accts = (cap && Array.isArray(cap.accounts) ? cap.accounts : []).filter(function (a) {
    return a && a.name;
  });
  var acc = _trEl("trAccount");
  if (acc) {
    var has = accts.some(function (a) {
      return a.name === _trAccount;
    });
    if (!has && _trAccount) {
      try {
        _trAccount = localStorage.getItem("ep_tr_account") || "";
      } catch (e) {}
      has = accts.some(function (a) {
        return a.name === _trAccount;
      });
    }
    if (!has) _trAccount = "";
    acc.innerHTML =
      '<option value="">' + esc(t("transcript_account_auto")) + "</option>" +
      accts
        .map(function (a) {
          var on = a.enabled !== false;
          return (
            '<option value="' + esc(a.name) + '"' + (a.name === _trAccount ? " selected" : "") +
            (on ? "" : " disabled") + ">" + esc(a.name) + (on ? "" : " (" + esc(t("module_disabled")) + ")") + "</option>"
          );
        })
        .join("");
    _trEnhanceSelect(acc);
    var accWrap = _trEl("trAccountWrap");
    if (accWrap) accWrap.style.display = accts.length ? "" : "none";
  }
  var apiBtn = document.querySelector(".tr-api-btn");
  if (apiBtn) apiBtn.disabled = !usable;
  var input = _trEl("trComposerInput");
  if (input) input.disabled = !usable;
  // 适配器未运行的提示
  var runHint = _trEl("trRunHint");
  if (runHint) runHint.style.display = cap && cap.running === false ? "" : "none";
  var sendBtn = document.querySelector("#transcriptComposer .tr-send-btn");
  if (sendBtn) sendBtn.disabled = !usable || _trSending;
  _trRenderSendArgs();
}

// 当前方法是否落在大输入框里填 JSON（Raw_ob12）
function _trComposerIsJson() {
  var m = _trMethodSchema(_trMethod);
  if (!m || !m.args.length) return false;
  return m.args.every(function (a) {
    return a.type === "json";
  });
}

// 大输入框承载哪个参数：Text 的正文、单必填字符串参数（图片/语音等），
// 以及 JSON 类参数；其余走具名参数表单
function _trComposerArg() {
  var m = _trMethodSchema(_trMethod);
  if (!m) {
    // 适配器未加载：保留置灰输入框显示不可用原因
    return _trCap && _trCap.available === false
      ? { name: "text", type: "string", required: true }
      : null;
  }
  var args = m.args || [];
  if (_trComposerIsJson()) return args[0];
  if (_trMethod === "Text") return args[0] || { name: "text", type: "string", required: true };
  if (args.length === 1 && args[0].required && args[0].type === "string") return args[0];
  return null;
}

function _trArgInputHtml(a, value) {
  // 值一律按字符串提交，由后端按声明的类型还原
  if (a.type === "stream") {
    return (
      '<textarea class="fw-input tr-arg-stream" data-arg="' +
      esc(a.name) +
      '" placeholder="' +
      esc(_trArgLabel(a)) +
      '">' +
      esc(value == null ? "" : value) +
      "</textarea>"
    );
  }
  var isFile = _trIsFileArg(a);
  return (
    '<span class="tr-arg-row">' +
    '<input class="fw-input" type="' + (a.type === "number" ? "number" : "text") + '"' +
    ' step="any" data-arg="' + esc(a.name) + '" value="' + esc(value == null ? "" : value) + '"' +
    ' placeholder="' + esc(_trArgLabel(a)) + '">' +
    (isFile
      ? '<button type="button" class="btn btn-secondary btn-xs tr-arg-file" onclick="pickTranscriptFile(\'' +
        esc(a.name) +
        "')\">" +
        esc(t("transcript_pick_file")) +
        "</button>"
      : "") +
    "</span>"
  );
}

// 文件类参数：文件/图片/语音/视频方法的地址参数
function _trIsFileArg(a) {
  if (a.type !== "string") return false;
  if (a.name === "file" || a.name === "url" || a.name === "path") return true;
  return ["Image", "Voice", "Video", "File"].indexOf(_trMethod) !== -1 && a.required;
}

// 大输入框承载文件参数时的上传入口
export function pickTranscriptBigFile() {
  var input = _trEl("trComposerInput");
  var arg = input ? input.getAttribute("data-arg") : "";
  if (arg) pickTranscriptFile(arg);
}

// 选择本地文件 → base64:// 填入参数（OneBot12 file 字段支持 base64 前缀）
export function pickTranscriptFile(argName) {
  var inp = document.createElement("input");
  inp.type = "file";
  inp.onchange = function () {
    var f = inp.files && inp.files[0];
    if (!f) return;
    if (f.size > _TR_MAX_UPLOAD) {
      toast(t("transcript_file_too_large").replace("{x}", Math.round(_TR_MAX_UPLOAD / 1048576)), "er");
      return;
    }
    var fd = new FormData();
    fd.append("file", f, f.name);
    api("/api/dsl/upload", { method: "POST", body: fd }).then(function (d) {
      if (!d || !d.path) {
        toast((d && d.error) || t("server_error"), "er");
        return;
      }
      var box = _trEl("transcriptComposer");
      var target = box.querySelector('[data-arg="' + argName + '"]');
      if (target) target.value = d.path;
      var chip = _trEl("trFileChip");
      if (chip) {
        chip.style.display = "";
        chip.textContent = f.name + " · " + Math.round(f.size / 1024) + "KB";
      }
      toast(t("transcript_file_ready").replace("{x}", f.name), "ok");
    });
  };
  inp.click();
}

function _trRenderSendArgs() {
  var box = _trEl("trSendArgs");
  var input = _trEl("trComposerInput");
  if (!box || !input) return;
  var m = _trMethodSchema(_trMethod);
  var big = _trComposerArg();
  var usable = !!_trCap && _trCap.available !== false;
  input.classList.toggle("tr-input-mono", !!big && big.type === "json");
  if (big) {
    box.innerHTML = "";
    input.style.display = "";
    input.setAttribute("data-arg", big.name);
    var upBtn = _trEl("trUploadBtn");
    if (upBtn) upBtn.style.display = _trIsFileArg(big) ? "" : "none";
    input.placeholder = usable
      ? big.type === "json"
        ? t("transcript_json_ph")
        : _trMethod === "Text"
          ? t("transcript_composer_ph")
          : _trArgLabel(big)
      : t("transcript_adapter_unavailable");
  } else {
    input.style.display = "none";
    input.removeAttribute("data-arg");
    var upBtn2 = _trEl("trUploadBtn");
    if (upBtn2) upBtn2.style.display = "none";
    // 同一方法重渲染（刷新 / 发送后能力重载）时保留已填内容，不冲掉正在输入的值
    var keep = {};
    box.querySelectorAll("[data-arg]").forEach(function (el) {
      keep[el.getAttribute("data-arg")] = el.value;
    });
    box.innerHTML = (m ? m.args : [])
      .map(function (a) {
        var val = Object.prototype.hasOwnProperty.call(keep, a.name) ? keep[a.name] : _trArgDefault(a);
        return (
          '<label class="tr-arg"><span class="tr-arg-name">' +
          esc(_trArgLabel(a)) +
          (a.required ? ' <i class="tr-req">*</i>' : "") +
          "</span>" +
          _trArgInputHtml(a, val) +
          "</label>"
        );
      })
      .join("");
  }
  autoGrowTranscriptComposer(input);
}

// 参数初始值：会话目标 ID 预填到同义的 ID 参数（群会话 → group_id 等）
function _trArgDefault(a) {
  if (a.name === "text" || a.name === "message" || a.name === "file") return "";
  var k = _trSplitKey(_trCurSession);
  var dt = String(_trCurSession ? k.detailType : "").toLowerCase();
  if (a.name === "group_id" && dt === "group") return k.targetId;
  if (a.name === "channel_id" && dt === "channel") return k.targetId;
  if (a.name === "user_id" && dt === "private") return k.targetId;
  return a["default"] != null ? a["default"] : "";
}

// 从容器里的 [data-arg] 收集参数；返回 { args, missing }
function _trCollectArgs(container, schema) {
  var out = {};
  var missing = [];
  (schema || []).forEach(function (a) {
    var el = container.querySelector('[data-arg="' + a.name + '"]');
    if (!el) return;
    var v = el.value.trim();
    if (v === "") {
      if (a.required) missing.push(_trArgLabel(a));
      return;
    }
    out[a.name] = v;
  });
  return { args: out, missing: missing };
}

export function toggleTranscriptMods() {
  var row = _trEl("trModsRow");
  if (row) row.style.display = row.style.display === "none" ? "" : "none";
}

// 桌面 Enter 发送、Shift+Enter 换行；窄屏 Enter 换行。输入法组合中的 Enter 不触发
function _trEnterToSend() {
  return window.matchMedia("(min-width: 861px)").matches;
}

export function onTranscriptComposerKey(e) {
  if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
  if (!_trEnterToSend()) return;
  if (_trComposerIsJson() && !(e.ctrlKey || e.metaKey)) return; // JSON 多行编辑：Ctrl+Enter 才发
  e.preventDefault();
  sendTranscriptMessage();
}

export function autoGrowTranscriptComposer(el) {
  if (!el) return;
  el.style.height = "auto";
  el.style.height = Math.min(el.scrollHeight, 160) + "px";
}

// 发送相关错误：toast 带详情入口（记录到 EP 错误列表）
function _trToastErr(msg) {
  var entry =
    typeof EP !== "undefined" && EP._fbHttpError
      ? EP._fbHttpError({ path: "/api/dsl/send", method: "POST", status: 200, body: { error: msg } })
      : null;
  if (entry && typeof EP !== "undefined" && EP._fbErrorToast) EP._fbErrorToast(entry, msg);
  else toast(msg, "er");
}

function _trSetSending(on) {
  _trSending = on;
  var btn = document.querySelector("#transcriptComposer .tr-send-btn");
  if (btn) btn.disabled = on || !_trCap || _trCap.available === false;
}

export async function sendTranscriptMessage() {
  if (!_trCurSession || _trSending) return;
  var m = _trMethodSchema(_trMethod);
  if (!m) {
    toast(t("transcript_adapter_unavailable"), "er");
    return;
  }
  var collected = _trCollectArgs(_trEl("transcriptComposer"), m.args);
  if (collected.missing.length) {
    toast(t("transcript_missing_args").replace("{x}", collected.missing.join(", ")), "er");
    return;
  }
  var curKey = _trSplitKey(_trCurSession);
  var body = { session: curKey.key, method: _trMethod, args: collected.args };
  var mods = {};
  var atEl = _trEl("trModAt");
  var at = atEl
    ? atEl.value.split(/[,，\s]+/).map(function (s) {
        return s.trim();
      }).filter(Boolean)
    : [];
  if (at.length) mods.at = at;
  var allEl = _trEl("trModAtAll");
  if (allEl && allEl.checked) mods.at_all = true;
  var replyEl = _trEl("trModReply");
  if (replyEl && replyEl.value.trim()) mods.reply = replyEl.value.trim();
  if (Object.keys(mods).length) body.mods = mods;
  if (_trAccount) body.account_id = _trAccount;
  else if (curKey.bot) body.account_id = curKey.bot;
  _trSendBody(body);
}

async function _trSendBody(body) {
  _trLastSendBody = body;
  _trSetSending(true);
  var d = await api("/api/dsl/send", {
    method: "POST",
    body: JSON.stringify(body),
  });
  _trSetSending(false);
  if (!d || d.error) {
    _trShowResult((d && d.error) || t("server_error"), null);
    _trToastErr((d && d.error) || t("server_error"));
    return;
  }
  var res = d.result && typeof d.result === "object" ? d.result : {};
  var ok = res.status === "ok" || res.status === "async" || (!res.status && !res.retcode);
  _trShowResult(ok ? "" : res.message || String(res.retcode || "failed"), res);
  if (!ok) {
    _trToastErr(t("transcript_send_failed").replace("{x}", res.message || res.retcode || "-"));
    return;
  }
  toast(
    res.message_id
      ? t("transcript_sent_with_id").replace("{x}", res.message_id)
      : t("transcript_sent"),
    "ok"
  );
  if (!_trComposerIsJson()) {
    var input = _trEl("trComposerInput");
    if (input) {
      input.value = "";
      autoGrowTranscriptComposer(input);
    }
    _trClearFileArgs();
  }
  // 发送后延迟刷新消息流
  setTimeout(loadTranscriptMessages, 600);
}

// 最近一次调用的结果：一行状态条，点击打开详情模态
var _trLastResult = null;

function _trShowResult(errText, res) {
  var box = _trEl("trSendResult");
  if (!box) return;
  var status = errText ? "failed" : String((res && res.status) || "ok");
  var ok = !errText && (status === "ok" || status === "async");
  var reason = errText || (res && !ok ? res.message || "" : "");
  _trLastResult = { ok: ok, status: status, reason: reason, res: res || null };
  box.className = "tr-result-bar" + (ok ? " is-ok" : " is-err");
  box.innerHTML =
    '<button class="tr-result-open" onclick="openTranscriptResultDetail()">' +
    '<span class="tr-result-dot"></span>' +
    esc(ok ? t("transcript_call_ok") : t("transcript_call_failed")) +
    (reason ? '<span class="tr-result-reason">' + esc(reason) + "</span>" : "") +
    "</button>" +
    (ok || !_trLastSendBody
      ? ""
      : '<button class="btn-link tr-result-retry" onclick="retryTranscriptSend()">' +
        esc(t("transcript_retry")) +
        "</button>") +
    '<button class="tr-result-close" onclick="dismissTranscriptResult()" title="' + esc(t("close")) + '">' +
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>' +
    "</button>";
  box.style.display = "";
}

// 结果详情模态：状态 / 原因 / 原始响应
export function openTranscriptResultDetail() {
  if (!_trLastResult) return;
  var r = _trLastResult;
  var html =
    '<div class="fb-err">' +
    '<div class="fb-err-row"><span>' +
    esc(t("transcript_result_status")) +
    "</span><code>" +
    esc(r.status) +
    "</code></div>" +
    (r.reason
      ? '<div class="fb-err-row"><span>' +
        esc(t("transcript_result_reason")) +
        "</span><code>" +
        esc(r.reason) +
        "</code></div>"
      : "") +
    '<pre class="fb-err-body">' +
    esc(r.res ? JSON.stringify(r.res, null, 2) : "") +
    "</pre></div>";
  window._trResultCopy = r.res ? JSON.stringify(r.res, null, 2) : "";
  showModal(t("transcript_result_detail"), html, [
    { label: t("copy"), value: "copy" },
    { label: t("close"), value: null, primary: true },
  ]).then(function (choice) {
    if (choice !== "copy" || typeof _copyToClipboard !== "function") return;
    _copyToClipboard(window._trResultCopy).then(
      function () {
        toast(t("copied_to_clipboard"), "ok");
      },
      function () {
        toast(t("copy_failed"), "er");
      }
    );
  });
}

function _trClearFileArgs() {
  var box = _trEl("transcriptComposer");
  if (box) {
    box.querySelectorAll("[data-arg]").forEach(function (el) {
      var v = el.value || "";
      if (v.indexOf("erispulse-dashboard-uploads") !== -1) el.value = "";
    });
  }
  var chip = _trEl("trFileChip");
  if (chip) {
    chip.style.display = "none";
    chip.textContent = "";
  }
}

export function retryTranscriptSend() {
  if (_trLastSendBody) _trSendBody(_trLastSendBody);
}

export function dismissTranscriptResult() {
  var box = _trEl("trSendResult");
  if (box) {
    box.style.display = "none";
    box.innerHTML = "";
  }
}

// ════════════════ 标准动作面板（ApiDSL） ════════════════

export async function openTranscriptApiPanel() {
  if (_trApi || !_trCurSession) return;
  var platform = _trSplitKey(_trCurSession).platform;
  var st = { ov: null, platform: platform, action: "", custom: false, query: "", busy: false };
  var prevFocus = document.activeElement;
  var ov = document.createElement("div");
  ov.className = "modal-overlay show tr-api-ov";
  st.ov = ov;
  ov.innerHTML =
    '<div class="modal-box tr-api-box" role="dialog" aria-modal="true">' +
    '<div class="tr-api-head"><div class="tr-api-title">' +
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>' +
    "<span>" + esc(t("transcript_call_api")) + "</span>" +
    '<span class="chip chip-pr">' + esc(platform) + "</span>" +
    '<span class="tr-sel-wrap" data-api-account-wrap><select class="tr-select" data-api-account></select></span>' +
    '</div><button class="btn-icon" data-api-close title="' + esc(t("close")) + '">' +
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>' +
    "</button></div>" +
    '<div class="tr-api-body">' +
    '<div class="tr-api-side">' +
    '<input type="text" class="ep-search tr-api-search" data-api-search placeholder="' + esc(t("transcript_api_search") + "…") + '">' +
    '<div class="tr-api-select-wrap"><select class="tr-select tr-api-select" data-api-select></select></div>' +
    '<div class="tr-api-list" data-api-list></div>' +
    "</div>" +
    '<div class="tr-api-main">' +
    '<div class="tr-api-action" data-api-action></div>' +
    '<div class="tr-api-params" data-api-params></div>' +
    '<div class="tr-api-run">' +
    '<button class="btn btn-primary btn-sm" data-api-run>' + esc(t("transcript_api_run")) + "</button>" +
    '<span class="tr-api-hint" data-api-hint></span>' +
    "</div>" +
    '<div class="tr-api-result" data-api-result></div>' +
    "</div></div></div>";
  document.body.appendChild(ov);
  document.body.classList.add("modal-open");
  _trApi = st;

  function onKey(e) {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeTranscriptApiPanel();
    }
  }
  st.onKey = onKey;
  st.prevFocus = prevFocus;
  document.addEventListener("keydown", onKey, true);
  ov.onclick = function (e) {
    if (e.target === ov) closeTranscriptApiPanel();
  };
  ov.querySelector("[data-api-close]").onclick = closeTranscriptApiPanel;


  // 能力清单后填：面板先开（骨架），数据到了再选默认动作
  var cap = await _trLoadCapabilities(_trCurSession);
  if (_trApi !== st) return;
  var accWrap = ov.querySelector("[data-api-account-wrap]");
  if (!cap || cap.available === false) {
    st.ready = false;
    ov.querySelector("[data-api-list]").innerHTML =
      '<div class="tr-api-empty">' + esc(t("transcript_adapter_unavailable")) + "</div>";
    ov.querySelector("[data-api-run]").disabled = true;
    if (accWrap) accWrap.style.display = "none";
    return;
  }
  st.ready = true;
  fillTranscriptApiPanel(cap);
}

// 用能力清单填充已打开的面板（账号 / 动作清单 / 默认动作）
export function fillTranscriptApiPanel(cap) {
  var st = _trApi;
  if (!st || !st.ov) return;
  var ov = st.ov;
  var accts = (cap.accounts || []).filter(function (a) {
    return a && a.name;
  });
  var accSel = ov.querySelector("[data-api-account]");
  accSel.innerHTML =
    '<option value="">' + esc(t("transcript_account_auto")) + "</option>" +
    accts
      .map(function (a) {
        return (
          '<option value="' + esc(a.name) + '"' + (a.name === _trAccount ? " selected" : "") +
          (a.enabled === false ? " disabled" : "") + ">" + esc(a.name) + "</option>"
        );
      })
      .join("");
  _trEnhanceSelect(accSel);
  var accWrap = ov.querySelector("[data-api-account-wrap]");
  if (accWrap) accWrap.style.display = accts.length ? "" : "none";

  var search = ov.querySelector("[data-api-search]");
  search.oninput = function () {
    st.query = this.value;
    renderTranscriptApiList();
  };
  var select = ov.querySelector("[data-api-select]");
  select.onchange = function () {
    selectTranscriptApi(this.value);
  };
  ov.querySelector("[data-api-run]").onclick = runTranscriptApi;
  ov.querySelector("[data-api-run]").disabled = false;

  var preferred = _trCurSession.indexOf(":private:") > 0 ? "get_user_info" : "get_group_info";
  var names = (cap.api_actions || []).map(function (a) {
    return a.name;
  });
  selectTranscriptApi(names.indexOf(preferred) >= 0 ? preferred : names[0] || "");
}

export function closeTranscriptApiPanel() {
  var st = _trApi;
  if (!st) return;
  _trApi = null;
  document.removeEventListener("keydown", st.onKey, true);
  document.body.classList.remove("modal-open");
  st.ov.remove();
  if (st.prevFocus && st.prevFocus.focus) st.prevFocus.focus();
}

function _trApiActions() {
  if (!_trCap || _trCap.available === false) return [];
  return (Array.isArray(_trCap.api_actions) ? _trCap.api_actions : []).filter(function (a) {
    return a && a.name;
  });
}

function _trApiGroupLabel(group) {
  for (var i = 0; i < _TR_API_GROUPS.length; i++) {
    if (_TR_API_GROUPS[i][0] === group) return t(_TR_API_GROUPS[i][1]);
  }
  return group;
}

// 窄屏：动作折成分组下拉
function _trRenderApiSelect(st, actions) {
  var select = st.ov.querySelector("[data-api-select]");
  var html = "";
  _TR_API_GROUPS.forEach(function (g) {
    var items = actions.filter(function (a) {
      return a.group === g[0];
    });
    if (!items.length) return;
    html +=
      '<optgroup label="' + esc(t(g[1])) + '">' +
      items
        .map(function (a) {
          return '<option value="' + esc(a.name) + '"' + (a.name === st.action ? " selected" : "") + ">" + esc(a.name) + "</option>";
        })
        .join("") +
      "</optgroup>";
  });
  if (select) {
    select.innerHTML =
      html || '<option value="">' + esc(t("transcript_api_select_action")) + "</option>";
    _trEnhanceSelect(select);
  }
}

export function renderTranscriptApiList() {
  var st = _trApi;
  if (!st) return;
  var list = st.ov.querySelector("[data-api-list]");
  if (!list) return;
  var kw = st.query.trim().toLowerCase();
  var actions = _trApiActions().filter(function (a) {
    return !kw || a.name.toLowerCase().indexOf(kw) !== -1;
  });
  var html = "";
  _TR_API_GROUPS.forEach(function (g) {
    var items = actions.filter(function (a) {
      return a.group === g[0];
    });
    if (!items.length) return;
    html += '<div class="tr-api-group-title">' + esc(t(g[1])) + "</div>";
    html += items
      .map(function (a) {
        return (
          '<button type="button" class="tr-api-item' + (a.name === st.action && !st.custom ? " active" : "") +
          '" data-api-name="' + esc(a.name) + '"><span>' + esc(a.name) + "</span>" +
          (a.danger ? '<i class="tr-api-danger-dot" title="' + esc(t("transcript_api_danger")) + '"></i>' : "") +
          "</button>"
        );
      })
      .join("");
  });
  html +=
    '<div class="tr-api-group-title">' + esc(t("transcript_ag_ext")) + "</div>" +
    '<button type="button" class="tr-api-item' + (st.custom ? " active" : "") + '" data-api-name="__custom__"><span>' + esc(t("transcript_api_custom")) + "</span></button>";
  list.innerHTML = html;
  list.querySelectorAll("[data-api-name]").forEach(function (b) {
    b.onclick = function () {
      var name = b.getAttribute("data-api-name");
      selectTranscriptApi(name === "__custom__" ? "" : name);
    };
  });
  if (!kw) _trRenderApiSelect(st, _trApiActions());
}

// 选中动作：name 为空 = 自定义（平台扩展）动作
export function selectTranscriptApi(name) {
  var st = _trApi;
  if (!st) return;
  st.action = String(name || "");
  st.custom = !st.action;
  var action = null;
  var actions = _trApiActions();
  for (var i = 0; i < actions.length; i++) {
    if (actions[i].name === st.action) action = actions[i];
  }
  st.def = action;
  st.ov.querySelector("[data-api-result]").className = "tr-api-result";
  st.ov.querySelector("[data-api-result]").innerHTML = "";
  var head = st.ov.querySelector("[data-api-action]");
  head.innerHTML =
    '<span class="chip chip-pr">' + esc(st.action || t("transcript_api_custom")) + "</span>" +
    (action && action.danger ? '<span class="chip chip-wr">' + esc(t("transcript_api_danger")) + "</span>" : "") +
    '<span class="tr-api-desc">' + esc(action ? _trApiGroupLabel(action.group) : t("transcript_api_custom_desc")) + "</span>";
  var box = st.ov.querySelector("[data-api-params]");
  if (st.custom) {
    box.innerHTML =
      '<div class="tr-api-field"><label>' + esc(t("transcript_api_custom_name")) + '<i class="tr-req">*</i></label>' +
      '<input type="text" data-api-custom-name placeholder="' + esc(t("transcript_api_custom_ph")) + '"></div>' +
      '<div class="tr-api-field"><label>' + esc(t("transcript_api_custom_params")) + "</label>" +
      '<textarea data-api-custom-params spellcheck="false" placeholder=\'{"key": "value"}\'></textarea></div>';
    var nameInput = box.querySelector("[data-api-custom-name]");
    var paramsInput = box.querySelector("[data-api-custom-params]");
    nameInput.oninput = function () {
      st.ov.querySelector("[data-api-action] .chip-pr").textContent = this.value.trim() || t("transcript_api_custom");
    };
    nameInput.onkeydown = paramsInput.onkeydown = function (e) {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) runTranscriptApi();
    };
    setTimeout(function () {
      nameInput.focus();
    }, 30);
  } else if (!action) {
    box.innerHTML = '<div class="tr-api-hint">' + esc(t("transcript_api_select_action")) + "</div>";
  } else if (!(action.args || []).length) {
    box.innerHTML = '<div class="tr-api-hint">' + esc(t("transcript_api_no_params")) + "</div>";
  } else {
    box.innerHTML = action.args
      .map(function (a) {
        return (
          '<div class="tr-api-field"><label>' + esc(_trArgLabel(a)) + (a.required ? '<i class="tr-req">*</i>' : "") +
          ' <span class="tr-arg-raw">' + esc(a.name) + "</span></label>" + _trArgInputHtml(a, _trArgDefault(a)) + "</div>"
        );
      })
      .join("");
    var first = box.querySelector("input");
    if (first) setTimeout(function () {
      first.focus();
      first.select();
    }, 30);
  }
  renderTranscriptApiList();
}

export async function runTranscriptApi() {
  var st = _trApi;
  if (!st || st.busy) return;
  var action = st.action;
  var params = {};
  var hint = st.ov.querySelector("[data-api-hint]");
  var result = st.ov.querySelector("[data-api-result]");
  var fail = function (msg) {
    if (hint) hint.textContent = msg;
  };
  if (st.custom) {
    var nameEl = st.ov.querySelector("[data-api-custom-name]");
    var paramsEl = st.ov.querySelector("[data-api-custom-params]");
    action = nameEl ? nameEl.value.trim() : "";
    if (!action) return fail(t("transcript_api_custom_name_required"));
    var raw = paramsEl ? paramsEl.value.trim() : "";
    if (raw) {
      try {
        params = JSON.parse(raw);
      } catch (e) {
        return fail(t("transcript_api_params_invalid"));
      }
      if (!params || typeof params !== "object" || Array.isArray(params)) {
        return fail(t("transcript_api_params_invalid"));
      }
    }
  } else {
    var def = st.def;
    if (!def) return fail(t("transcript_api_select_action"));
    var collected = _trCollectArgs(st.ov.querySelector("[data-api-params]"), def.args);
    if (collected.missing.length) return fail(t("transcript_missing_args").replace("{x}", collected.missing.join(", ")));
    params = collected.args;
    if (def.danger) {
      // 退群 / 改名 / 撤回等不可撤销操作：二次确认
      var ok = await confirm2(t("transcript_api_danger_title"), t("transcript_api_danger_confirm").replace("{x}", def.name));
      if (!ok || _trApi !== st) return;
    }
  }
  var body = { platform: st.platform, action: action, params: params };
  var accSel = st.ov.querySelector("[data-api-account]");
  if (accSel && accSel.value) body.account_id = accSel.value;
  st.busy = true;
  var runBtn = st.ov.querySelector("[data-api-run]");
  runBtn.disabled = true;
  var baseHint = hint ? hint.textContent : "";
  var t0 = Date.now();
  if (hint) hint.textContent = "0.0s";
  _trApiElapsed = setInterval(function () {
    if (!hint) return;
    hint.textContent = ((Date.now() - t0) / 1000).toFixed(1) + "s";
  }, 100);
  var d = await api("/api/dsl/api", { method: "POST", body: JSON.stringify(body) });
  st.busy = false;
  runBtn.disabled = false;
  if (_trApiElapsed) {
    clearInterval(_trApiElapsed);
    _trApiElapsed = 0;
  }
  if (_trApi !== st) return;
  if (hint) hint.textContent = baseHint;
  if (!d || d.error) {
    if (hint) hint.textContent = (d && d.error) || t("server_error");
    result.className = "tr-api-result show";
    result.innerHTML = '<pre>' + esc(JSON.stringify(d, null, 2)) + "</pre>";
    return;
  }

  var res = d.result && typeof d.result === "object" ? d.result : {};
  var okRes = res.status === "ok" || res.status === "async";
  if (hint) {
    hint.textContent = okRes ? t("transcript_call_ok") : t("transcript_send_failed").replace("{x}", res.message || res.retcode || "-");
  }
  result.className = "tr-api-result show";
  result.innerHTML =
    '<div class="tr-result-head"><span class="chip ' + (okRes ? "chip-ok" : "chip-er") + '">' + esc(res.status || "-") + "</span>" +
    (res.retcode != null ? "<span>" + esc("retcode: " + res.retcode) + "</span>" : "") +
    '<button class="btn-link" data-api-copy>' + esc(t("copy")) + "</button></div>" +
    '<pre>' + esc(JSON.stringify(res, null, 2)) + "</pre>";
  result.querySelector("[data-api-copy]").onclick = function () {
    _copyToClipboard(JSON.stringify(res, null, 2)).then(
      function () {
        toast(t("copied_to_clipboard"), "ok");
      },
      function () {
        toast(t("copy_failed"), "er");
      }
    );
  };
}

// ════════════════ 与事件构建器互跳（入站 ↔ 出站闭环） ════════════════

// 去事件构建器为当前会话构造一条入站事件
export function openBuilderForTranscriptSession() {
  if (!_trCurSession) return;
  var k = _trSplitKey(_trCurSession);
  // 构建器的会话类型只有 private / group / channel 三类，其余（guild / thread）按 group 归并
  var sessionType =
    k.detailType === "private" ? "private" : k.detailType === "channel" ? "channel" : "group";
  var ctx = {
    platform: k.platform,
    sessionType: sessionType,
    sessionId: k.targetId,
    detailType: k.detailType,
  };
  go("event-stream");
  var btn = document.querySelector('#p-event-stream .pkg-tab[data-tab="ev-builder"]');
  if (btn && typeof switchEventTab === "function") switchEventTab("ev-builder", btn);
  import("../pages/events.js").then(function (m) {
    Object.assign(window, m);
    if (typeof m.builderPrefillSession === "function") m.builderPrefillSession(ctx);
  });
}

// ════════════════ 工具条动作 ════════════════

export function openTranscriptTrace() {
  var rows = [];
  var list = _trEl("transcriptMsgList");
  if (list) {
    list.querySelectorAll(".tr-msg").forEach(function (row) {
      var eid = row.getAttribute("data-eid") || "";
      if (!eid) return;
      var senderEl = row.querySelector(".tr-sender");
      var textEl = row.querySelector(".tr-text");
      var text = textEl ? String(textEl.textContent || "").trim() : "";
      rows.push({
        value: eid,
        label: (senderEl ? String(senderEl.textContent || "") : "") || eid,
        desc: text.slice(0, 70),
        keywords: eid + " " + text,
      });
    });
  }
  rows.reverse();
  openCandidatePicker({
    title: t("transcript_trace_title"),
    hint: t("pick_hint_trace"),
    emptyText: t("pick_empty_messages"),
    multi: false,
    allowCustom: true,
    customPlaceholder: t("transcript_trace_ph"),
    candidates: rows,
    onPick: function (cand) {
      var tid = String(cand.value || "").trim();
      if (!tid) return;
      _trTraceId = tid;
      _trSetTab("msgs");
      loadTranscriptMessages();
    },
  });
}

export async function clearTranscriptSession() {
  if (!_trCurSession) return;
  var ok = await confirm2(t("transcript_clear_title"), t("transcript_clear_confirm"));
  if (!ok) return;
  var d = await api("/api/transcript/clear", {
    method: "POST",
    body: JSON.stringify({ session: _trCurSession }),
  });
  if (d && d.success) {
    toast(t("transcript_cleared"), "ok");
    _trTraceId = "";
    await loadTranscriptSessions();
    loadTranscriptMessages();
  } else {
    toast((d && d.error) || t("server_error"), "er");
  }
}

// ════════════════ 保留策略（模态表单） ════════════════

export async function openTranscriptRetention() {
  var d = await api("/api/transcript/retention");
  var ret = d && d.retention ? d.retention : {};
  var maxV = ret.max_per_session != null ? ret.max_per_session : 50;
  var ttlV = ret.ttl_hours != null ? ret.ttl_hours : 168;
  var overridden = ret.overridden || [];
  var html =
    '<div class="tr-retention-form">' +
    '<div class="tr-retention-field">' +
    "<label>" +
    esc(t("transcript_retention_max")) +
    "</label>" +
    '<input class="fw-input" id="trRetMax" type="number" min="0" step="1" value="' +
    esc(String(maxV)) +
    '">' +
    '<span class="tr-retention-hint">' +
    esc(t("transcript_retention_max_hint")) +
    "</span>" +
    "</div>" +
    '<div class="tr-retention-field">' +
    "<label>" +
    esc(t("transcript_retention_ttl")) +
    "</label>" +
    '<input class="fw-input" id="trRetTtl" type="number" min="0" step="1" value="' +
    esc(String(ttlV)) +
    '">' +
    '<span class="tr-retention-hint">' +
    esc(t("transcript_retention_ttl_hint")) +
    "</span>" +
    "</div>" +
    (overridden.length
      ? '<div class="tr-retention-note">' +
        esc(t("transcript_retention_overridden")) +
        "</div>"
      : "") +
    "</div>";
  var choice = await showModal(t("transcript_retention_title"), html, [
    { label: t("transcript_retention_reset"), value: "reset" },
    { label: t("cancel"), value: null },
    { label: t("ok"), value: "save", primary: true },
  ]);
  if (choice === null) return;

  if (choice === "reset") {
    var rr = await api("/api/transcript/retention", {
      method: "PUT",
      body: JSON.stringify({ reset: true }),
    });
    if (rr && rr.success) {
      toast(t("transcript_retention_saved"), "ok");
      loadTranscript();
    } else {
      toast((rr && rr.error) || t("server_error"), "er");
    }
    return;
  }

  var maxEl = _trEl("trRetMax");
  var ttlEl = _trEl("trRetTtl");
  var maxNum = parseInt(maxEl ? maxEl.value : "0", 10);
  var ttlNum = parseFloat(ttlEl ? ttlEl.value : "0");
  if (isNaN(maxNum) || maxNum < 0) maxNum = 0;
  if (isNaN(ttlNum) || ttlNum < 0) ttlNum = 0;
  var body = { max_per_session: maxNum, ttl_hours: ttlNum };
  var rs = await api("/api/transcript/retention", {
    method: "PUT",
    body: JSON.stringify(body),
  });
  if (rs && rs.success) {
    toast(t("transcript_retention_saved"), "ok");
    loadTranscript();
  } else {
    toast((rs && rs.error) || t("server_error"), "er");
  }
}
