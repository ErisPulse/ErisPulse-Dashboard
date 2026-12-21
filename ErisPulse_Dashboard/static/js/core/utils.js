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

function _pep440PreRank(letter) {
  if (letter === "a" || letter === "alpha") return 0;
  if (letter === "b" || letter === "beta") return 1;
  return 2; // c / rc / pre / preview
}

// PEP 440：[N!]N(.N)*[{a|b|rc}N][.postN][.devN][+local]
// 兼容连字符/下划线分隔与 alpha/beta/pre/preview/rev/r 别名、隐式 post（1.0-1）
function _parsePep440(v) {
  var s = String(v == null ? "" : v).trim().replace(/^v/i, "").toLowerCase();
  if (!s) return null;
  var local = null;
  var plus = s.indexOf("+");
  if (plus >= 0) {
    local = s.slice(plus + 1);
    s = s.slice(0, plus);
    if (!/^[0-9a-z]+(?:[-_.][0-9a-z]+)*$/.test(local)) return null;
  }
  var m = s.match(/^(?:(\d+)!)?(\d+(?:\.\d+)*)/);
  if (!m) return null;
  var nums = m[2].split(".").map(function (n) {
    return parseInt(n, 10);
  });
  while (nums.length && nums[nums.length - 1] === 0) nums.pop();
  var rest = s.slice(m[0].length);
  var take = function (re) {
    var mm = rest.match(re);
    if (!mm) return null;
    rest = rest.slice(mm[0].length);
    return mm;
  };
  var pre = null;
  var post = null;
  var dev = null;
  var pm = take(/^[-_.]?(alpha|beta|preview|pre|a|b|c|rc)(?:[-_.]?(\d+))?/);
  if (pm) pre = [_pep440PreRank(pm[1]), pm[2] ? parseInt(pm[2], 10) : 0];
  var pom = take(/^[-_.]?(post|rev|r)(?:[-_.]?(\d+))?/);
  if (pom) post = pom[2] ? parseInt(pom[2], 10) : 0;
  else {
    var imp = take(/^-(\d+)/);
    if (imp) post = parseInt(imp[1], 10);
  }
  var dm = take(/^[-_.]?dev(?:[-_.]?(\d+))?/);
  if (dm) dev = dm[1] ? parseInt(dm[1], 10) : 0;
  if (rest) return null;
  var preKey;
  if (!pre && post === null && dev !== null) preKey = [-1, 0, 0];
  else if (!pre) preKey = [1, 0, 0];
  else preKey = [0, pre[0], pre[1]];
  var localKey = null;
  if (local !== null) {
    localKey = local.split(/[-_.]/).map(function (seg) {
      return /^\d+$/.test(seg) ? [1, parseInt(seg, 10)] : [0, seg];
    });
  }
  return {
    epoch: m[1] ? parseInt(m[1], 10) : 0,
    nums: nums,
    preKey: preKey,
    post: post === null ? -1 : post,
    dev: dev === null ? Infinity : dev,
    local: localKey,
  };
}

function _cmpNumList(a, b) {
  var len = Math.max(a.length, b.length);
  for (var i = 0; i < len; i++) {
    var x = i < a.length ? a[i] : 0;
    var y = i < b.length ? b[i] : 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

function _cmpPep440Local(a, b) {
  if (!a && !b) return 0;
  if (!a) return -1;
  if (!b) return 1;
  var len = Math.max(a.length, b.length);
  for (var i = 0; i < len; i++) {
    if (i >= a.length) return -1;
    if (i >= b.length) return 1;
    var x = a[i];
    var y = b[i];
    if (x[0] !== y[0]) return x[0] > y[0] ? 1 : -1;
    if (x[1] !== y[1]) return x[1] > y[1] ? 1 : -1;
  }
  return 0;
}

// PEP 440 版本比较（post/dev/预发布/epoch/本地段），不可解析的版本排在可解析版本之前
export function cmpVer(a, b) {
  var va = _parsePep440(a);
  var vb = _parsePep440(b);
  if (!va || !vb) {
    if (va || vb) return va ? 1 : -1;
    var sa = String(a == null ? "" : a).trim().toLowerCase();
    var sb = String(b == null ? "" : b).trim().toLowerCase();
    return sa === sb ? 0 : sa > sb ? 1 : -1;
  }
  var c;
  if (va.epoch !== vb.epoch) return va.epoch > vb.epoch ? 1 : -1;
  if ((c = _cmpNumList(va.nums, vb.nums))) return c;
  if ((c = _cmpNumList(va.preKey, vb.preKey))) return c;
  if (va.post !== vb.post) return va.post > vb.post ? 1 : -1;
  if (va.dev !== vb.dev) return va.dev > vb.dev ? 1 : -1;
  return _cmpPep440Local(va.local, vb.local);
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
