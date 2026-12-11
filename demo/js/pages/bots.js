// ErisPulse Dashboard – pages/bots

import { recordUptime, uptimeHtml } from "../core/uptime.js";

export function _capabilityBadges(caps) {
  if (!caps || !caps.length) return "";
  var popular = ["Text", "Image", "Voice", "Markdown", "Video"];
  var shown = caps.filter(function (c) {
    return popular.indexOf(c) >= 0;
  });
  var rest = caps.length - shown.length;
  var html = shown
    .map(function (c) {
      return '<span class="bot-cap-tag">' + esc(c) + "</span>";
    })
    .join("");
  if (rest > 0)
    html += '<span class="bot-cap-tag bot-cap-more">+' + rest + "</span>";
  return '<div class="bot-caps">' + html + "</div>";
}

export function _adapterStatusBadge(status) {
  var map = {
    started: { cls: "", label: t("adapter_st_started") },
    starting: { cls: "is-warn", label: t("adapter_st_starting") },
    stopping: { cls: "is-warn", label: t("adapter_st_stopping") },
    stopped: { cls: "is-off", label: t("adapter_st_stopped") },
    unknown: { cls: "is-mute", label: t("adapter_st_unknown") },
  };
  var s = map[status] || map.unknown;
  return (
    '<span class="st-ind ' +
    s.cls +
    ' adapter-status-chip">' +
    esc(s.label) +
    "</span>"
  );
}

var _botsData = [];
var _botsLoaded = false;
var _botQuery = "";
var _botStatus = "all";

// 列表过滤：搜索（昵称 / 平台 / bot_id）+ 在线状态（多适配器下唯一没有过滤的主列表）
export function setBotFilter(kind, value) {
  if (kind === "q") _botQuery = String(value || "").toLowerCase();
  else _botStatus = value || "all";
  renderBots();
}

function _botMatches(x) {
  if (_botStatus !== "all" && (x.status === "online") !== (_botStatus === "online"))
    return false;
  if (!_botQuery) return true;
  const i = x.info || {};
  return (
    ((i.user_name || "") + " " + (i.nickname || "") + " " + x.platform + " " + x.bot_id)
      .toLowerCase()
      .indexOf(_botQuery) !== -1
  );
}

export async function loadBots() {
  const d = await api("/api/bots");
  if (!d) return;
  if (!_botsLoaded) uxSkeleton("botGrid", 3);
  _botsLoaded = true;
  _botsData = d.bots || [];
  renderBots();
}

function renderBots() {
  const grid = document.getElementById("botGrid");
  if (!grid) return;
  const list = _botsData.filter(_botMatches);
  const uptime = recordUptime(
    "ep_bot_uptime",
    _botsData.map((x) => ({ key: x.platform + ":" + x.bot_id, up: x.status === "online" })),
  );
  const sumEl = document.getElementById("botsSummary");
  if (sumEl) {
    const onCount = _botsData.filter((x) => x.status === "online").length;
    sumEl.textContent = t("bots_online_summary")
      .replace("{on}", onCount)
      .replace("{total}", _botsData.length);
  }
  grid.innerHTML = list.length
    ? list
        .map((x) => {
          const i = x.info || {},
            nm = i.user_name || i.nickname || x.bot_id,
            av = i.avatar;
          const la = _relativeTime(x.last_active);
          const on = x.status === "online";
          // 适配器图标与商店同源：索引 logo → 适配器 logo → 分类默认
          var _adMeta = storeItemByName(x.platform) || {};
          const logoSrc = _adMeta.logo || getAdapterLogo(x.platform);
          const useLogo = !av && logoSrc;
          const avCls = useLogo ? "bot-avatar has-logo" : "bot-avatar";
          const capsHtml = _capabilityBadges(x.capabilities);
          const adStatusHtml = _adapterStatusBadge(x.adapter_status);
          let avatarHtml;
          if (av) {
            avatarHtml =
              '<img src="' +
              esc(av) +
              '" data-logo="' +
              (logoSrc ? esc(logoSrc) : "") +
              '" alt="" onerror="_botAvatarFallback(this)">';
          } else if (logoSrc) {
            avatarHtml =
              '<img src="' + esc(logoSrc) + '" alt="" onerror="_botAvatarFallback(this)">';
          } else {
            avatarHtml =
              '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="5" y="8" width="14" height="10" rx="2"/><circle cx="9" cy="13" r="1" fill="currentColor"/><circle cx="15" cy="13" r="1" fill="currentColor"/></svg>';
          }
          // 卡片结构：头部（logo+状态点 / 名称 / 连接 chip）+ 卡底元信息收纳
          return (
            '<div class="bot-card" data-bot-status="' +
            (on ? "online" : "offline") +
            '">' +
            '<div class="bot-head">' +
            '<span class="' +
            avCls +
            '">' +
            avatarHtml +
            '<i class="bot-status-dot" aria-hidden="true"></i></span>' +
            '<div class="bot-card-body">' +
            '<span class="bot-name">' +
            esc(nm) +
            "</span>" +
            '<span class="bot-platform-row">' +
            esc(x.platform) +
            ' <code class="bot-id-code">' +
            esc(x.bot_id) +
            "</code></span>" +
            "</div>" +
            // 连接状态由头像角标（bot-status-dot）表达，运行状态由底部
            // adapter-status-chip 表达：去掉重复的"在线/离线" pill，降低卡片 pill 密度
            "</div>" +
            '<div class="bot-uptime">' +
            uptimeHtml(uptime[x.platform + ":" + x.bot_id]) +
            "</div>" +
            '<div class="bot-foot">' +
            (capsHtml ||
              '<span class="bot-caps-empty" aria-hidden="true"></span>') +
            '<span class="bot-foot-meta">' +
            '<span class="bot-last-active">' +
            esc(la) +
            "</span>" +
            adStatusHtml +
            "</span>" +
            "</div>" +
            "</div>"
          );
        })
        .join("")
    : _botsData.length
      ? '<div class="empty-state" data-emote="question"><p>' + esc(t("no_matches")) + "</p></div>"
      : '<div class="empty-state"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="8" width="14" height="10" rx="2"/><circle cx="9" cy="13" r="1" fill="currentColor"/><circle cx="15" cy="13" r="1" fill="currentColor"/><line x1="12" y1="4" x2="12" y2="8"/><circle cx="9" cy="4" r="1.5" fill="currentColor"/><circle cx="15" cy="4" r="1.5" fill="currentColor"/></svg><h3>' +
        t("no_bots") +
        '</h3><button class="empty-action" onclick="go(\'adapter\')">' +
        t("adapter_config") +
        "</button></div>";
}

