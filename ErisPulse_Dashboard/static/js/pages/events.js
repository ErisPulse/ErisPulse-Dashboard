import { fmtTime } from "../core/utils.js";
// ErisPulse Dashboard – pages/events

export function isHeartbeatEvent(e) {
  return (
    !!e &&
    e.type === "meta" &&
    (e.detail_type === "heartbeat" || e.alt_message === "heartbeat")
  );
}

export function evHtml(e, count) {
  const tm = fmtTime(e.time);
  var denseCls = getEventDensity() === "compact" ? " ev-dense" : "";
  var type = e.type || "meta";
  var ico = EV_TYPE_ICONS[type] || EV_TYPE_ICONS.meta;
  var hb = isHeartbeatEvent(e);
  // 悬停展开的详情字段（紧凑行 + hover 详情：密度分级）
  var details = [];
  if (e.detail_type) details.push(["detail_type", e.detail_type]);
  if (e.platform) details.push(["platform", e.platform]);
  if (e.user_id) details.push(["user_id", privText(e.user_id)]);
  if (e.group_id) details.push(["group_id", privText(e.group_id)]);
  if (e.channel_id) details.push(["channel_id", privText(e.channel_id)]);
  if (e.message_id) details.push(["message_id", e.message_id]);
  var detailHtml = "";
  if (details.length && !denseCls) {
    detailHtml =
      '<div class="ev-detail" aria-hidden="true">' +
      details
        .map(function (d) {
          return (
            '<span class="ev-detail-item"><i>' +
            esc(d[0]) +
            "</i>" +
            esc(String(d[1])) +
            "</span>"
          );
        })
        .join("") +
      "</div>";
  }
  return (
    '<div class="ev-item ev-' +
    esc(type) +
    denseCls +
    (hb ? ' ev-hb" data-platform="' + esc(e.platform || "") : "") +
    '" title="' +
    esc(t(type) || type) +
    '"><span class="ev-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    ico +
    '</svg></span><span class="ev-type-tag">' +
    esc(t(type) || type) +
    '</span><div class="ev-body"><div class="ev-title"><span class="ev-title-text">' +
    esc(privText(e.alt_message || e.detail_type || "-")) +
    "</span>" +
    (count > 1
      ? '<span class="ev-hb-count">&times;' + count + "</span>"
      : "") +
    "</div>" +
    (e.user_id
      ? '<div class="ev-sub">user: ' + esc(privText(e.user_id)) + "</div>"
      : "") +
    "</div>" +
    detailHtml +
    '<div class="ev-side"><span class="ev-plat">' +
    esc(e.platform || "-") +
    '</span><span class="ev-time">' +
    tm +
    "</span></div></div>"
  );
}

export function renderEventsHtml(events) {
  var html = "";
  var i = 0;
  while (i < events.length) {
    var e = events[i];
    if (isHeartbeatEvent(e)) {
      var n = 1;
      while (
        i + n < events.length &&
        isHeartbeatEvent(events[i + n]) &&
        events[i + n].platform === e.platform
      )
        n++;
      html += evHtml(e, n);
      i += n;
    } else {
      html += evHtml(e);
      i++;
    }
  }
  return html;
}

/* ═══ WS 事件渲染管线：入队 → 合帧 → 批量前插 → 容量裁剪 ═══
   core/ws.js 逐条调用 prependEventHtml（core 层不可改），合帧收敛在本层完成：
   事件风暴期每秒最多 4 次批量渲染，杜绝逐条插入与全量 innerHTML 重建 */
var _pendEvents = []; // [container, ev] 到达序
var _pendRAF = 0;
var _pendTimer = null;
var _pendLast = 0;
var _EVENT_FLUSH_MS = 250; // 合帧窗口：rAF 对齐 + 250ms 节流
var _EVENT_LIST_DOM_CAP = 300; // 事件流页 DOM 行数上限（超出从尾部移除）
var _DASH_EVENTS_DOM_CAP = 20; // 首页最近事件行数上限

export function prependEventHtml(container, ev) {
  // 首条事件到达时清掉首载骨架（dash.html 内置 .skeleton 占位）
  var skels = container.querySelectorAll(":scope > .skeleton");
  if (skels.length) skels.forEach(function (n) { n.remove(); });
  _pendEvents.push([container, ev]);
  _scheduleEventFlush();
}

function _scheduleEventFlush() {
  if (_pendRAF || _pendTimer) return;
  var wait = _EVENT_FLUSH_MS - (Date.now() - _pendLast);
  if (wait <= 0) {
    _pendRAF = requestAnimationFrame(_flushPendEvents);
  } else {
    _pendTimer = setTimeout(function () {
      _pendTimer = null;
      _pendRAF = requestAnimationFrame(_flushPendEvents);
    }, wait);
  }
}

function _flushPendEvents() {
  if (_pendTimer) {
    clearTimeout(_pendTimer);
    _pendTimer = null;
  }
  _pendRAF = 0;
  _pendLast = Date.now();
  var batch = _pendEvents;
  _pendEvents = [];
  if (!batch.length) return;
  // 按容器分组（首页/事件流两视口互不干扰），保持到达顺序
  var byContainer = new Map();
  batch.forEach(function (it) {
    if (!byContainer.has(it[0])) byContainer.set(it[0], []);
    byContainer.get(it[0]).push(it[1]);
  });
  byContainer.forEach(function (evs, c) {
    _prependBatch(c, evs);
  });
}

function _clearPendingEvents() {
  _pendEvents = [];
  if (_pendRAF) {
    cancelAnimationFrame(_pendRAF);
    _pendRAF = 0;
  }
  if (_pendTimer) {
    clearTimeout(_pendTimer);
    _pendTimer = null;
  }
}

/* 批量前插：evs 为到达序（旧→新）。语义与逐条版等价——
   同平台心跳并入当前逻辑首行（DOM 直改计数/时间），其余拼串后一次 insertAdjacentHTML（新在上） */
function _prependBatch(container, evs) {
  var items = []; // [{ev, count}]
  var headEl = container.firstElementChild; // 逻辑首行（DOM 引用）
  var headIdx = -1; // 或批内虚拟首行（items 下标）
  var tmFmt = {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  };
  evs.forEach(function (ev) {
    var hb = isHeartbeatEvent(ev);
    var plat = ev.platform || "";
    // 与逻辑首行同平台心跳：只更新计数与时间（0-2 个节点级改动）
    if (hb && headEl && headEl.classList.contains("ev-hb") && headEl.dataset.platform === plat) {
      var c = (parseInt(headEl.dataset.count || "1", 10) || 1) + 1;
      headEl.dataset.count = c;
      var cnt = headEl.querySelector(".ev-hb-count");
      if (cnt) cnt.textContent = "\u00d7" + c;
      var tmEl = headEl.querySelector(".ev-time");
      if (tmEl)
        tmEl.textContent = new Date(ev.time * 1000).toLocaleTimeString(
          getLocale(),
          tmFmt,
        );
      return;
    }
    if (hb && headIdx >= 0 && isHeartbeatEvent(items[headIdx].ev) && items[headIdx].ev.platform === plat) {
      items[headIdx].count++;
      return;
    }
    headEl = null;
    headIdx = items.length;
    items.push({ ev: ev, count: 1 });
  });
  if (items.length) {
    // 最新在最上：一次批量插入
    var html = "";
    for (var i = items.length - 1; i >= 0; i--)
      html += evHtml(items[i].ev, items[i].count);
    container.insertAdjacentHTML("afterbegin", html);
    // 容量裁剪：超出上限从尾部移除
    var cap =
      container.id === "dashEvents" ? _DASH_EVENTS_DOM_CAP : _EVENT_LIST_DOM_CAP;
    while (container.children.length > cap)
      container.removeChild(container.lastChild);
  }
  // 搜索过滤激活时，同步本容器各行可见性（仅当事件流列表）
  var input = document.getElementById("eSearchFilter");
  if (container.id === "eventList" && input && input.value.trim()) {
    filterEventRows();
  }
}

/* 工具条即时搜索：客户端按行文本过滤（不动数据源） */
export function filterEventRows() {
  var input = document.getElementById("eSearchFilter");
  var list = document.getElementById("eventList");
  if (!list) return;
  var q = (input && input.value ? input.value : "").trim().toLowerCase();
  var rows = list.querySelectorAll(":scope > .ev-item");
  var shown = 0;
  rows.forEach(function (r) {
    var hit = !q || (r.textContent || "").toLowerCase().indexOf(q) >= 0;
    r.style.display = hit ? "" : "none";
    if (hit) shown++;
  });
  var hint = list.querySelector(":scope > .ev-filter-empty");
  if (q && rows.length && shown === 0) {
    if (!hint) {
      var d = document.createElement("div");
      d.className = "empty-state ev-filter-empty";
      d.innerHTML = "<p>" + esc(t("no_data")) + "</p>";
      list.appendChild(d);
    }
  } else if (hint) {
    hint.remove();
  }
}

export async function loadEvents() {
  const tf = document.getElementById("eTypeFilter")?.value || "";
  const pf = document.getElementById("ePlatFilter")?.value || "";
  const limit = getSetting("event_limit", "100") || "100";
  const u = new URLSearchParams({ limit });
  if (tf) u.set("type", tf);
  if (pf) u.set("platform", pf);
  const d = await api("/api/events?" + u);
  if (!d) return;
  // 全量重建路径（过滤器/切页/清空/重连）：先丢弃在途增量，防止重建后陈旧前插
  _clearPendingEvents();
  allEvents = d.events || [];
  if (d.total_count !== undefined) _totalEventCount = d.total_count;
  document.getElementById("eventList").innerHTML = allEvents.length
    ? renderEventsHtml(allEvents.slice().reverse())
    : '<div class="empty-state"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 01-3.46 0"/></svg><p>' +
      t("no_events") +
      "</p></div>";
  document.getElementById("dashEvents").innerHTML =
    renderEventsHtml(allEvents.slice(-20).reverse()) ||
    '<div class="empty-state ev-empty-mini"><p>' +
      t("waiting_events") +
      "</p></div>";
  filterEventRows();
  const ps = document.getElementById("ePlatFilter");
  if (ps && platforms.length) {
    const ex = new Set([...ps.options].map((o) => o.value));
    platforms.forEach((p) => {
      if (!ex.has(p)) {
        const o = document.createElement("option");
        o.value = p;
        o.textContent = p;
        ps.appendChild(o);
      }
    });
  }
}

export async function clearEvents() {
  if (!authed) return showLogin();
  const ok = await confirm2(t("clear_events"), t("clear_confirm"));
  if (!ok) return;
  await api("/api/events/clear", { method: "POST" });
  allEvents = [];
  _totalEventCount = 0;
  loadEvents();
}

export function _relativeTime(ts) {
  if (!ts) return t("never");
  var now = Date.now() / 1000;
  var diff = Math.floor(now - ts);
  if (diff < 10) return t("just_now");
  if (diff < 60) return diff + "s " + t("time_ago");
  if (diff < 3600) return Math.floor(diff / 60) + "min " + t("time_ago");
  if (diff < 86400) return Math.floor(diff / 3600) + "h " + t("time_ago");
  if (diff < 604800) return Math.floor(diff / 86400) + "d " + t("time_ago");
  return new Date(ts * 1000).toLocaleDateString(getLocale());
}

export function refreshEventViews() {
  // 全量重建路径（设置项变更：隐私模式/行密度）：清在途增量后按最新呈现重绘
  _clearPendingEvents();
  var evl = document.getElementById("eventList");
  var dh = document.getElementById("dashEvents");
  var all = typeof allEvents !== "undefined" ? allEvents : [];
  if (evl && all.length) {
    var active = document.querySelector(".page.active");
    if (!active || active.id === "p-event-stream") {
      evl.innerHTML = renderEventsHtml(all.slice().reverse());
    }
  }
  if (dh) {
    var s = document.querySelector(".page.active");
    if (!s || s.id === "p-dashboard") {
      dh.innerHTML =
        renderEventsHtml(all.slice(-20).reverse()) ||
        '<div class="empty-state ev-empty-mini"><p>' +
          t("waiting_events") +
          "</p></div>";
    }
  }
}

export function _flushEventStream() {
  if (!_wsEventBuffer.length) return;
  if (!_eventStreamLive) {
    _wsEventBuffer = [];
    return;
  }
  const el = document.getElementById("eventList");
  if (!el) {
    _wsEventBuffer = [];
    return;
  }
  const active = document.querySelector(".page.active");
  if (!active || active.id !== "p-event-stream") {
    _wsEventBuffer = [];
    return;
  }
  const em = el.querySelector(".empty-state");
  if (em) em.remove();
  // 缓冲并入统一管线后同步落盘（调用方已是 500ms 节流，此处无需再等帧）
  var buf = _wsEventBuffer;
  _wsEventBuffer = [];
  buf.forEach(function (ev) {
    _pendEvents.push([el, ev]);
  });
  _flushPendEvents();
  if (getEventAutoTop()) {
    try {
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      window.scrollTo(0, 0);
    }
  }
}

export function toggleEventLive() {
  _eventStreamLive = !_eventStreamLive;
  const btn = document.getElementById("eventLiveBtn");
  if (btn) {
    btn.style.opacity = _eventStreamLive ? "" : "0.5";
    btn.title = _eventStreamLive
      ? t("live_events")
      : t("live_events") + " (" + t("module_disabled") + ")";
  }
}

const EVENT_TYPES = {
  message: {
    detail_types: ["private", "group", "channel", "guild", "thread", "user"],
    required_fields: ["message", "alt_message", "user_id"],
    optional_fields: [
      "group_id",
      "channel_id",
      "guild_id",
      "user_nickname",
      "message_id",
    ],
  },
  notice: {
    detail_types: [
      "friend_increase",
      "friend_decrease",
      "group_member_increase",
      "group_member_decrease",
    ],
    required_fields: ["user_id"],
    optional_fields: [
      "user_nickname",
      "group_id",
      "operator_id",
      "operator_nickname",
    ],
  },
  request: {
    detail_types: ["friend", "group"],
    required_fields: ["user_id", "comment"],
    optional_fields: ["user_nickname", "group_id"],
  },
  meta: {
    detail_types: ["connect", "disconnect", "heartbeat"],
    required_fields: [],
    optional_fields: [],
  },
};;

export async function initEventBuilder() {
  await loadPlatforms();
  updateDetailTypeOptions();
  updateEventPreview();
  await loadMessageSegmentTypes();
  applyBuilderPrefill(); // 默认文本段要等消息段类型就位才能补
}

export async function loadPlatforms() {
  const d = await api("/api/adapters");
  if (!d) return;

  const platforms = d.adapters || [];
  const select = document.getElementById("platformSelect");
  select.innerHTML = '<option value="">' + t("select_platform") + "</option>";

  platforms.forEach((p) => {
    const opt = document.createElement("option");
    opt.value = p.platform;
    opt.textContent = p.platform;
    select.appendChild(opt);
  });
  window._builderPlatformsLoaded = true;
  applyBuilderPrefill(); // 收件箱带来的会话预填：平台下拉填完才能落值
}

export async function loadBotsForPlatform(platform) {
  const select = document.getElementById("botSelect");
  select.innerHTML = '<option value="">' + t("select_bot") + "</option>";

  if (!platform) return;

  const bots = await api("/api/bots");
  if (bots && bots.bots) {
    const platformBots = bots.bots.filter((b) => b.platform === platform);
    platformBots.forEach((b) => {
      const opt = document.createElement("option");
      opt.value = b.bot_id;
      opt.textContent =
        b.bot_id +
        (b.info?.user_name ? ` (${b.info.user_name})` : "") +
        " (" +
        (b.status === "online" ? t("online") : t("offline")) +
        ")";
      select.appendChild(opt);
    });
  }
}

export function selectEventType(type) {
  builderState.eventType = type;

  document.querySelectorAll(".type-btn").forEach((btn) => {
    btn.classList.remove("active");
    if (btn.dataset.type === type) btn.classList.add("active");
  });

  updateDetailTypeOptions();

  updateRequiredFields();

  const msgCard = document.getElementById("messageBuilderCard");
  if (msgCard) {
    msgCard.style.display = type === "message" ? "block" : "none";
  }

  updateEventPreview();
}

export function updateDetailTypeOptions() {
  const select = document.getElementById("detailType");
  const types = EVENT_TYPES[builderState.eventType]?.detail_types || [];

  select.innerHTML =
    '<option value="">' + t("select_detail_type") + "</option>";
  types.forEach((t) => {
    const opt = document.createElement("option");
    opt.value = t;
    opt.textContent = t;
    select.appendChild(opt);
  });
}

export function onDetailTypeChange() {
  builderState.detailType = document.getElementById("detailType").value;
  updateEventPreview();
}

export function onPlatformChange() {
  const select = document.getElementById("platformSelect");
  builderState.platform = select.value;
  builderState.customPlatform = false;
  loadBotsForPlatform(builderState.platform);
  updateEventPreview();
}

export function onBotChange() {
  const select = document.getElementById("botSelect");
  builderState.botId = select.value;
  builderState.customBot = false;
  updateEventPreview();
}

export function toggleCustomPlatform() {
  const group = document.getElementById("customPlatformGroup");
  const select = document.getElementById("platformSelect");

  builderState.customPlatform = !builderState.customPlatform;
  group.style.display = builderState.customPlatform ? "block" : "none";
  select.disabled = builderState.customPlatform;

  if (builderState.customPlatform) {
    builderState.platform = "";
  }

  updateEventPreview();
}

export function toggleCustomBot() {
  const group = document.getElementById("customBotGroup");
  const select = document.getElementById("botSelect");

  builderState.customBot = !builderState.customBot;
  group.style.display = builderState.customBot ? "block" : "none";
  select.disabled = builderState.customBot;

  if (builderState.customBot) {
    builderState.botId = "";
  }

  updateEventPreview();
}

export function updateRequiredFields() {
  // 清空附加字段区域（user_id 和 alt_message 已自动处理）
  const container = document.getElementById("optionalFields");
  container.innerHTML = "";
}

export function addOptionalField(key = "", value = "", label = "") {
  const container = document.getElementById("optionalFields");

  const div = document.createElement("div");
  div.className = "optional-field";
  div.dataset.key = key;
  // 确定 placeholder
  var ph = t("field_value_placeholder");
  if (label) {
    ph = t(label) || label;
  }
  div.innerHTML = `
        <input type="text" placeholder="${t("field_name_placeholder")}" value="${esc(key)}" onchange="updateOptionalFieldKey(this.parentElement)">
        <input type="text" placeholder="${esc(ph)}" value="${esc(value)}" onchange="updateOptionalFieldValue(this)">
        <button class="optional-field-remove" onclick="removeOptionalField(this)">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
        </button>
    `;

  container.appendChild(div);
  updateEventPreview();
}

export function updateOptionalFieldKey(div) {
  var keyInput = div.querySelector("input:first-child");
  if (keyInput) div.dataset.key = keyInput.value;
  updateEventPreview();
}

export function updateOptionalFieldValue(input) {
  updateEventPreview();
}

export function removeOptionalField(btn) {
  btn.closest(".optional-field").remove();
  updateEventPreview();
}

export async function loadMessageSegmentTypes() {
  const d = await api("/api/builder/segments");
  window._builderSegmentsLoaded = true;
  if (!d) return;

  window.messageSegmentTypes = d;
}

/* ═══ 与收件箱互跳：入站构建 ↔ 出站发送 ═══
   构建器造一条"发进事件总线"的入站事件，收件箱用 SendDSL / ApiDSL 向同一会话发出站动作；
   两边带着同一个会话键互跳，凑成联调闭环。 */

// 收件箱「构建入站事件」入口：按会话预填平台 / 会话类型 / 会话 ID / 详情类型。
// 平台下拉与消息段类型是异步加载的，loadPlatforms 与 initEventBuilder 加载完会各调一次
// applyBuilderPrefill，值不会被后续重填冲掉。
export function builderPrefillSession(ctx) {
  window.builderPrefill = ctx ? Object.assign({}, ctx) : null;
  applyBuilderPrefill();
}

function _builderHasOption(sel, value) {
  return !!sel && Array.prototype.some.call(sel.options, (o) => o.value === value);
}

function applyBuilderPrefill() {
  var ctx = window.builderPrefill;
  var platformSel = document.getElementById("platformSelect");
  if (!ctx || !platformSel || ctx.applied) return;
  var platform = String(ctx.platform || "");
  if (!window._builderPlatformsLoaded) return; // 平台清单还没回来：等 loadPlatforms 再应用

  if (platform) {
    var customGroup = document.getElementById("customPlatformGroup");
    if (_builderHasOption(platformSel, platform)) {
      platformSel.value = platform;
      platformSel.disabled = false;
      builderState.customPlatform = false;
      if (customGroup) customGroup.style.display = "none";
      loadBotsForPlatform(platform);
    } else {
      // 清单里没有的平台：走自定义平台输入
      platformSel.disabled = true;
      builderState.customPlatform = true;
      if (customGroup) customGroup.style.display = "block";
      var customInput = document.getElementById("platformCustom");
      if (customInput) customInput.value = platform;
    }
    builderState.platform = platform;
  }
  var sessionType = document.getElementById("sessionType");
  if (sessionType && ctx.sessionType && _builderHasOption(sessionType, ctx.sessionType)) {
    sessionType.value = ctx.sessionType;
  }
  var sessionId = document.getElementById("sessionId");
  if (sessionId) sessionId.value = ctx.sessionId || "";
  selectEventType("message");
  var want = String(ctx.detailType || ctx.sessionType || "");
  var detailSel = document.getElementById("detailType");
  if (_builderHasOption(detailSel, want)) {
    detailSel.value = want;
    builderState.detailType = want;
  }
  // 默认补一条文本段：桌面聚焦文本框，窄屏滚动到文本框
  var segBox = document.getElementById("messageSegments");
  var segTypes =
    (window.messageSegmentTypes && window.messageSegmentTypes.standard_segments) || [];
  if (segBox && !segBox.children.length && segTypes.length) {
    addMessageSegment();
    var firstInput = segBox.querySelector("input");
    if (window.matchMedia("(min-width: 861px)").matches) {
      if (firstInput) firstInput.focus({ preventScroll: true });
    } else if (firstInput) {
      firstInput.scrollIntoView({ block: "center" });
    }
  }
  updateEventPreview();
  if (!window._builderSegmentsLoaded) return; // 消息段类型未就位：稍后再应用
  ctx.applied = true;
  window.builderPrefill = null;
  toast(t("builder_prefilled"), "ok");
}

// 闭环另一半：把构建器里的会话带到收件箱，用 SendDSL 向同一会话发出站消息
export function builderOpenTranscript() {
  var platform = builderState.customPlatform
    ? document.getElementById("platformCustom").value.trim()
    : builderState.platform;
  var sessionType = document.getElementById("sessionType").value || "private";
  var sessionId = document.getElementById("sessionId").value.trim();
  if (!platform) {
    toast(t("builder_need_platform"), "er");
    return;
  }
  if (!sessionId) {
    toast(t("builder_need_session"), "er");
    document.getElementById("sessionId").focus();
    return;
  }
  import("../pages/transcript.js").then(function (m) {
    Object.assign(window, m);
    m.transcriptOpenSession(platform + ":" + sessionType + ":" + sessionId);
  });
}

// 从收件箱近期会话回填平台 / 会话类型 / 会话 ID
export function pickBuilderSession() {
  var platform = builderState.customPlatform
    ? String((document.getElementById("platformCustom") || {}).value || "").trim()
    : String(builderState.platform || "");
  api("/api/transcript/sessions?hours=720").then(function (d) {
    var rows = d && d.supported !== false ? d.sessions || [] : [];
    openCandidatePicker({
      title: t("pick_title_sessions"),
      hint: t("pick_hint_sessions"),
      emptyText: t("pick_empty_sessions"),
      multi: false,
      allowCustom: true,
      customPlaceholder: t("pick_add_custom"),
      source: {
        load: function () {
          return sessionCandidates(rows, { platform: platform, fullKey: true });
        },
      },
      onPick: function (cand) {
        var parts = String(cand.value || "").split(":");
        var typeSel = document.getElementById("sessionType");
        var idInput = document.getElementById("sessionId");
        if (parts.length < 3) {
          // 自定义输入只有目标 ID：沿用当前会话类型
          if (idInput) idInput.value = parts[0] || "";
          updateEventPreview();
          return;
        }
        var pf = parts[0];
        var dt = parts[1];
        var target = parts.slice(2).join(":");
        if (!builderState.customPlatform && pf) {
          var pSel = document.getElementById("platformSelect");
          var has = false;
          if (pSel) {
            has = Array.prototype.some.call(pSel.options, function (o) {
              return o.value === pf;
            });
          }
          if (has) {
            pSel.value = pf;
            builderState.platform = pf;
            loadBotsForPlatform(pf);
          }
        }
        if (typeSel && ["private", "group", "channel"].indexOf(dt) !== -1) {
          typeSel.value = dt;
        }
        if (idInput) idInput.value = target;
        updateEventPreview();
      },
    });
  });
}

export function addMessageSegment() {
  if (!window.messageSegmentTypes) {
    toast(t("load_segments_first"), "er");
    return;
  }

  const types = window.messageSegmentTypes.standard_segments || [];

  if (types.length === 0) return;

  const container = document.getElementById("messageSegments");
  const segment = {
    type: types[0].type,
    fields: {},
  };

  const div = document.createElement("div");
  div.className = "message-segment";

  let fieldsHtml = "";
  types[0].fields.forEach((f) => {
    fieldsHtml += `
            <input type="text" placeholder="${f.name}"
                   data-field="${f.name}"
                   oninput="updateMessageSegment(this)"
                   ${f.required ? "required" : ""}>
        `;
  });

  div.innerHTML = `
        <select class="segment-type" onchange="changeSegmentType(this)">
            ${types.map((t) => `<option value="${t.type}">${t.name}</option>`).join("")}
        </select>
        <div class="segment-fields">${fieldsHtml}</div>
        <button class="segment-remove" onclick="removeMessageSegment(this)">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
        </button>
    `;

  container.appendChild(div);

  builderState.messageSegments.push(segment);
  updateEventPreview();
}

export function changeSegmentType(select) {
  const segmentDiv = select.closest(".message-segment");
  const index = Array.from(segmentDiv.parentElement.children).indexOf(
    segmentDiv,
  );
  const type = select.value;

  builderState.messageSegments[index].type = type;
  builderState.messageSegments[index].fields = {};

  const segmentType = (window.messageSegmentTypes.standard_segments || []).find(
    (s) => s.type === type,
  );
  if (segmentType) {
    const fieldsDiv = segmentDiv.querySelector(".segment-fields");
    let fieldsHtml = "";
    segmentType.fields.forEach((f) => {
      fieldsHtml += `
                <input type="text" placeholder="${f.name}"
                       data-field="${f.name}"
                       oninput="updateMessageSegment(this)"
                       ${f.required ? "required" : ""}>
            `;
    });
    fieldsDiv.innerHTML = fieldsHtml;
  }

  updateEventPreview();
}

export function updateMessageSegment(input) {
  const segmentDiv = input.closest(".message-segment");
  const index = Array.from(segmentDiv.parentElement.children).indexOf(
    segmentDiv,
  );
  const fieldName = input.dataset.field;
  const value = input.value;

  builderState.messageSegments[index].fields[fieldName] = value;
  updateEventPreview();
}

export function removeMessageSegment(btn) {
  const segmentDiv = btn.closest(".message-segment");
  const index = Array.from(segmentDiv.parentElement.children).indexOf(
    segmentDiv,
  );

  segmentDiv.remove();
  builderState.messageSegments.splice(index, 1);
  updateEventPreview();
}

export function buildEventData() {
  const platform = builderState.customPlatform
    ? document.getElementById("platformCustom").value
    : builderState.platform;

  const botId = builderState.customBot
    ? document.getElementById("botCustom").value
    : builderState.botId;

  const event = {
    id: "builder_" + Date.now(),
    time: Math.floor(Date.now() / 1000),
    type: builderState.eventType,
    detail_type: builderState.detailType,
    platform: platform,
    self: {
      platform: platform,
      user_id: botId,
    },
  };

  // 添加消息段
  if (builderState.eventType === "message") {
    event.message = builderState.messageSegments.map((seg) => ({
      type: seg.type,
      data: seg.fields,
    }));
  }

  // 添加附加字段（用户手动添加的）
  const optionalFields = document.querySelectorAll(".optional-field");
  optionalFields.forEach((field) => {
    const inputs = field.querySelectorAll("input");
    if (inputs.length >= 2) {
      const key = inputs[0].value.trim();
      const value = inputs[1].value.trim();
      if (key && value) {
        event[key] = value;
      }
    }
  });

  // 添加会话信息
  const sessionType = document.getElementById("sessionType").value;
  const sessionId = document.getElementById("sessionId").value;

  if (sessionType === "private") {
    event.user_id = event.user_id || sessionId;
  } else if (sessionType === "group") {
    event.group_id = event.group_id || sessionId;
  } else if (sessionType === "channel") {
    event.channel_id = event.channel_id || sessionId;
  }

  // user_id 默认使用 bot 的 ID（OneBot12 标准字段）
  if (!event.user_id) {
    event.user_id = botId || "test_user";
  }

  // alt_message 自动从消息段生成
  if (builderState.eventType === "message") {
    if (!event.alt_message) {
      event.alt_message = (event.message || [])
        .filter((seg) => seg.type === "text" && seg.data && seg.data.text)
        .map((seg) => seg.data.text)
        .join("");
      // 没有文本段时给一个占位值
      if (!event.alt_message) event.alt_message = "[test message]";
    }
  }

  return event;
}

export function updateEventPreview() {
  const event = buildEventData();
  const preview = document.getElementById("eventJsonPreview");
  if (preview) {
    preview.textContent = JSON.stringify(event, null, 2);
  }
}

export function copyEventJson() {
  const event = buildEventData();
  const json = JSON.stringify(event, null, 2);

  _copyToClipboard(json)
    .then(() => {
      toast(t("copied_to_clipboard"), "ok");
    })
    .catch(() => {
      toast(t("copy_failed"), "er");
    });
}

export async function previewEvent() {
  const event = buildEventData();

  showOutputModal(
    t("event_preview"),
    [JSON.stringify(event, null, 2)],
    [{ label: t("ok"), value: true, primary: true }],
  );
}

export async function submitEvent() {
  const event = buildEventData();

  const result = await api("/api/builder/submit", {
    method: "POST",
    body: JSON.stringify(event),
  });

  if (result && result.success) {
    toast(t("submit_success"), "ok");
  } else {
    var errs = result?.errors || [result?.error || t("unknown_error")];
    showOutputModal(t("submit_failed"), errs, [
      { label: t("ok"), value: true, primary: true },
    ]);
  }
}

document.addEventListener("DOMContentLoaded", function () {
  // 监听平台自定义输入
  const platformCustom = document.getElementById("platformCustom");
  if (platformCustom) {
    platformCustom.addEventListener("input", function () {
      builderState.platform = this.value;
      updateEventPreview();
    });
  }

  // 监听 Bot 自定义输入
  const botCustom = document.getElementById("botCustom");
  if (botCustom) {
    botCustom.addEventListener("input", function () {
      builderState.botId = this.value;
      updateEventPreview();
    });
  }

  // 监听会话类型和 ID
  const sessionType = document.getElementById("sessionType");
  const sessionId = document.getElementById("sessionId");
  if (sessionType) {
    sessionType.addEventListener("change", updateEventPreview);
  }
  if (sessionId) {
    sessionId.addEventListener("input", updateEventPreview);
  }

  // 按钮涟漪效果
  initRippleEffects();
});;

