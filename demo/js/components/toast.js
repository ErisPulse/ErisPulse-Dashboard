// ErisPulse Dashboard – components/toast
// 显隐只切 .show 类；位移动画在 CSS

// opts.onClick：提供时 toast 可点击（opts.title 为悬停提示），点击后立即消失
export function toast(msg, type, opts) {
  const el = document.createElement("div");
  el.className =
    "toast" +
    (type === "ok"
      ? " toast-ok"
      : type === "er"
        ? " toast-er"
        : type === "wr"
          ? " toast-wr"
          : "");
  // 读屏播报：错误即时打断（alert），其余排队播报（status）
  el.setAttribute("role", type === "er" ? "alert" : "status");
  el.textContent = msg;
  var gone = false;
  var dismiss = function () {
    if (gone) return;
    gone = true;
    el.classList.remove("show");
    setTimeout(() => el.remove(), 250);
  };
  if (opts && typeof opts.onClick === "function") {
    el.classList.add("toast-clickable");
    el.title = opts.title || "";
    el.onclick = function () {
      opts.onClick();
      dismiss();
    };
  }
  document.body.appendChild(el);
  requestAnimationFrame(() => {
    if (!gone) el.classList.add("show");
  });
  // 错误停留 5s，其余 2.5s
  setTimeout(dismiss, type === "er" ? 5000 : 2500);
}

export function toastUndo(msg, undoFn) {
  var el = document.createElement("div");
  el.className = "toast toast-undo";
  var span = document.createElement("span");
  span.textContent = msg;
  el.appendChild(span);
  var btn = document.createElement("button");
  btn.className = "btn btn-secondary btn-xs";
  btn.textContent = t("undo");
  btn.onclick = function () {
    try {
      undoFn();
    } catch (e) {}
    el.remove();
  };
  el.appendChild(btn);
  document.body.appendChild(el);
  requestAnimationFrame(function () {
    el.classList.add("show");
  });
  setTimeout(function () {
    el.classList.remove("show");
    setTimeout(function () {
      el.remove();
    }, 250);
  }, 4000);
}
