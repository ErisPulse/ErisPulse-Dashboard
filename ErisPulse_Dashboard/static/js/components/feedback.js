// ErisPulse Dashboard – components/feedback
// 点击反馈：请求期间的控件忙碌指示、用户请求进度条、HTTP 错误记录与详情弹窗。
// api() 在请求开始 / 结束时调用 EP._fbReqStart / EP._fbReqEnd，
// 在非 2xx 响应与网络错误时调用 EP._fbHttpError。按下态样式见 feedback.css。

window.EP = window.EP || {};

var FB_ACT_SEL = "button, .btn, [role='button']";
var FB_LINK_MS = 600; // 点击后该时长内发起的请求归属于被点击的控件
var FB_SHOW_MS = 80; // 请求在途超过该时长才显示忙碌指示
var FB_MIN_SHOW_MS = 250; // 忙碌指示显示后的最短停留
var FB_BAR_SHOW_MS = 120; // 进度条显示延迟
var FB_BAR_HOLD_MS = 150; // 无在途请求后进度条的停留
var FB_ERR_MAX = 30; // 内存中保留的错误条数

EP._fbErrors = [];

(function () {
  var last = null; // { el, ts }
  var pending = 0; // 用户触发的在途请求数
  var busy = new Map(); // 控件 → { active, timer }
  var bar = null;
  var barShown = false;
  var barTimer = 0;

  function activate(e) {
    var t = e.target;
    var el = t && t.closest ? t.closest(FB_ACT_SEL) : null;
    if (!el || el.disabled || el.hasAttribute("data-no-busy")) {
      last = null;
      return;
    }
    if (el.closest(".modal-overlay")) el = null; // 模态内按钮随弹窗关闭，不标记
    last = el ? { el: el, ts: Date.now() } : null;
  }

  document.addEventListener("click", activate, true);
  document.addEventListener(
    "keydown",
    function (e) {
      if (e.key === "Enter" || e.key === " ") activate(e);
    },
    true,
  );

  function setBusy(el, on) {
    el.classList.toggle("is-busy", on);
    if (on) el.setAttribute("aria-busy", "true");
    else el.removeAttribute("aria-busy");
  }

  function ensureBar() {
    if (bar && bar.isConnected) return;
    bar = document.getElementById("epReqBar");
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "epReqBar";
      document.body.appendChild(bar);
    }
  }

  function barShow() {
    ensureBar();
    bar.className = "";
    bar.style.width = "0%";
    void bar.offsetWidth;
    bar.classList.add("ep-show");
    bar.style.width = "86%";
    barShown = true;
  }

  function barDone() {
    bar.classList.add("ep-done");
    bar.style.width = "100%";
    barShown = false;
    setTimeout(function () {
      if (barShown || pending > 0) return;
      bar.className = "";
      bar.style.width = "0%";
    }, FB_BAR_HOLD_MS + 300);
  }

  function barSync() {
    if (pending > 0) {
      if (barShown || barTimer) return;
      barTimer = setTimeout(function () {
        barTimer = 0;
        if (pending > 0 && !barShown) barShow();
      }, FB_BAR_SHOW_MS);
    } else {
      if (barTimer) {
        clearTimeout(barTimer);
        barTimer = 0;
      }
      if (barShown) barDone();
    }
  }

  EP._fbReqStart = function () {
    var now = Date.now();
    var rec = { owner: null, timer: 0, done: false, shown: false, shownAt: 0, user: false };
    if (last && last.el && now - last.ts < FB_LINK_MS) {
      rec.owner = last.el;
      rec.timer = setTimeout(function () {
        rec.timer = 0;
        if (rec.done) return;
        rec.shown = true;
        rec.shownAt = Date.now();
        var st = busy.get(rec.owner);
        if (!st) {
          st = { active: 0, timer: 0 };
          busy.set(rec.owner, st);
        }
        if (st.timer) {
          clearTimeout(st.timer);
          st.timer = 0;
        }
        st.active++;
        setBusy(rec.owner, true);
      }, FB_SHOW_MS);
    }
    if (last && now - last.ts < FB_LINK_MS) {
      rec.user = true;
      pending++;
      barSync();
    }
    return rec;
  };

  EP._fbReqEnd = function (rec) {
    if (!rec || rec.done) return;
    rec.done = true;
    if (rec.timer) {
      clearTimeout(rec.timer);
      rec.timer = 0;
    }
    if (rec.user) {
      pending = Math.max(0, pending - 1);
      barSync();
    }
    if (!rec.shown) return;
    var el = rec.owner;
    var st = busy.get(el);
    if (!st) return;
    st.active--;
    if (st.active > 0) return;
    var wait = Math.max(0, FB_MIN_SHOW_MS - (Date.now() - rec.shownAt));
    if (st.timer) clearTimeout(st.timer);
    st.timer = setTimeout(function () {
      st.timer = 0;
      if (st.active > 0) return;
      busy.delete(el);
      setBusy(el, false);
    }, wait);
  };
})();

// info: { path, method, status, body, kind }，kind 为 "http" 或 "network"
EP._fbHttpError = function (info) {
  var entry = {
    ts: Date.now(),
    path: info.path || "",
    method: info.method || "GET",
    status: info.status || 0,
    body: info.body == null ? "" : info.body,
    kind: info.kind || "http",
  };
  EP._fbErrors.push(entry);
  if (EP._fbErrors.length > FB_ERR_MAX) EP._fbErrors.splice(0, EP._fbErrors.length - FB_ERR_MAX);
  return entry;
};

EP._fbErrorReason = function (entry) {
  var b = entry && entry.body;
  if (b && typeof b === "object") {
    var r = b.error || b.detail || b.message;
    if (r != null && r !== "") return String(r);
    return "";
  }
  return typeof b === "string" ? b.trim() : "";
};

// 错误 toast：带可点击的详情入口
EP._fbErrorToast = function (entry, fallbackMsg) {
  var reason = EP._fbErrorReason(entry);
  var msg = reason ? reason : fallbackMsg;
  if (msg.length > 90) msg = msg.slice(0, 90) + "…";
  if (entry.status) msg += " (HTTP " + entry.status + ")";
  toast(msg, "er", {
    title: t("fb_error_hint"),
    onClick: function () {
      EP.showErrorDetail(entry);
    },
  });
};

EP.showErrorDetail = function (entry) {
  if (!entry) return;
  var body =
    typeof entry.body === "string"
      ? entry.body
      : JSON.stringify(entry.body, null, 2);
  if (!body) body = entry.kind === "network" ? t("fb_error_network") : "";
  var d = new Date(entry.ts);
  var pad = function (n) {
    return (n < 10 ? "0" : "") + n;
  };
  var time =
    pad(d.getHours()) +
    ":" +
    pad(d.getMinutes()) +
    ":" +
    pad(d.getSeconds());
  var html =
    '<div class="fb-err">' +
    '<div class="fb-err-row"><span>' + esc(t("fb_error_request")) + "</span><code>" + esc(entry.method + " " + entry.path) + "</code></div>" +
    '<div class="fb-err-row"><span>' + esc(t("fb_error_status")) + "</span><code>" + esc(entry.status ? "HTTP " + entry.status : t("fb_error_network")) + "</code></div>" +
    '<div class="fb-err-row"><span>' + esc(t("fb_error_time")) + "</span><code>" + esc(time) + "</code></div>" +
    '<pre class="fb-err-body">' + esc(body) + "</pre>" +
    "</div>";
  showModal(t("fb_error_detail"), html, [
    {
      label: t("copy"),
      value: "copy",
    },
    { label: t("close"), value: null, primary: true },
  ]).then(function (choice) {
    if (choice !== "copy" || typeof _copyToClipboard !== "function") return;
    _copyToClipboard(body).then(
      function () {
        toast(t("copied_to_clipboard"), "ok");
      },
      function () {
        toast(t("copy_failed"), "er");
      },
    );
    EP.showErrorDetail(entry);
  });
};
