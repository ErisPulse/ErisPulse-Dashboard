import { t } from "./i18n.js";

// ErisPulse Dashboard – core/utils

/**
 * 统一时间格式化：全站时间/日期展示的唯一实现
 * @param {number} ts 秒级时间戳
 * @param {"time"|"datetime"} mode time=HH:mm:ss；datetime=MM/DD HH:mm
 * @returns {string}
 */
/**
 * 错误信息用户友好化：后端裸抛的 str(e) 常是英文异常文本，
 * 按常见模式映射为一句话提示；无法识别时保留首行并截断到 120 字
 * @param {string} raw 后端 error 字段原文
 * @returns {string}
 */
export function friendlyError(raw) {
  const s = String(raw || "").trim();
  if (!s) return t("unknown_error");
  const firstLine = s.split("\n")[0].replace(/^(?:Error|Exception|HTTPError)?:?\s*/i, "").trim();
  const rules = [
    [/timed?\s*out|timeout/i, "err_timeout"],
    [/network|failed to fetch|connection/i, "err_network"],
    [/403|forbidden|permission|denied/i, "err_forbidden"],
    [/404|not found/i, "err_not_found"],
    [/500|internal|traceback/i, "err_server"],
    [/quota|storage|413|too large/i, "err_quota"],
  ];
  for (const [re, key] of rules) {
    if (re.test(firstLine)) return t(key) !== key ? t(key) : firstLine.slice(0, 120);
  }
  return firstLine.length > 120 ? firstLine.slice(0, 120) + "…" : firstLine;
}

export function fmtTime(ts, mode = "time") {
  if (!ts) return "--";
  const d = new Date(ts * 1000);
  const pad = (n) => String(n).padStart(2, "0");
  const hm = pad(d.getHours()) + ":" + pad(d.getMinutes());
  if (mode === "datetime") return pad(d.getMonth() + 1) + "/" + pad(d.getDate()) + " " + hm;
  return hm + ":" + pad(d.getSeconds());
}

export function cmpVer(a, b) {
  var parseVer = function (v) {
    var m = v
      .replace(/^v/, "")
      .toLowerCase()
      .match(/^(\d+(?:\.\d+)*)(?:[-.]?(dev|a|alpha|b|beta|c|rc|pre|post)(?:[-.]?(\d+))?)?/);
    var nums = m && m[1] ? m[1].split(".").map(Number) : [];
    var tag = m && m[2] ? m[2] : "";
    var pnum = m && m[3] ? parseInt(m[3], 10) : 0;
    var rank;
    if (!tag) rank = Infinity;
    else if (tag === "dev") rank = -3;
    else if (tag === "a" || tag === "alpha") rank = -2;
    else if (tag === "b" || tag === "beta") rank = -1;
    else if (tag === "c" || tag === "rc" || tag === "pre") rank = 0;
    else if (tag === "post") rank = 1;
    else rank = Infinity;
    return { nums: nums, rank: rank, pnum: pnum };
  };
  var va = parseVer(a),
    vb = parseVer(b);
  var len = Math.max(va.nums.length, vb.nums.length);
  for (var i = 0; i < len; i++) {
    var na = va.nums[i] || 0,
      nb = vb.nums[i] || 0;
    if (na !== nb) return na > nb ? 1 : -1;
  }
  if (va.rank !== vb.rank) return va.rank > vb.rank ? 1 : -1;
  if (va.pnum !== vb.pnum) return va.pnum > vb.pnum ? 1 : -1;
  return 0;
}

export function esc(s) {
  if (s == null) return "";
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function _jsq(s) {
  if (s == null) return "";
  return esc(
    String(s)
      .replace(/\\/g, "\\\\")
      .replace(/'/g, "\\'")
  );
}

export function getPrivacyMode() {
  return getSetting("privacy_mode", "0") !== "0";
}

export function privText(txt) {
  if (!getPrivacyMode() || txt == null) return txt;
  var n = Math.max(4, Math.min(String(txt).length, 20));
  return "\u2022".repeat(n);
}

export function deepMerge(target, source) {
  const r = {};
  for (const k of Object.keys(source)) {
    if (
      k in target &&
      target[k] !== null &&
      typeof target[k] === "object" &&
      !Array.isArray(target[k]) &&
      typeof source[k] === "object" &&
      !Array.isArray(source[k])
    ) {
      r[k] = deepMerge(target[k], source[k]);
    } else {
      r[k] = k in target ? target[k] : source[k];
    }
  }
  for (const k of Object.keys(target)) {
    if (!(k in source)) r[k] = target[k];
  }
  return r;
}

export function escRegex(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }


// 骨架占位（列表首次加载期间）：统一 pkg-skeleton 视觉
export function uxSkeleton(targetId, rows) {
  const el = document.getElementById(targetId);
  if (!el || el.childElementCount) return;
  const widths = ["42%", "68%", "55%", "61%"];
  let html = '<div class="pkg-skeleton">';
  const n = rows || 4;
  for (let i = 0; i < n; i++) {
    html +=
      '<div class="skeleton skeleton-text" style="width:' +
      widths[i % widths.length] +
      '"></div>';
  }
  html += "</div>";
  el.innerHTML = html;
}
