// ErisPulse Dashboard – core/auth

import { maybeShowFirstRunSetup } from "../components/first-run-setup.js";

export function showLogin() {
  document.querySelector(".app").classList.remove("authed");
  document.getElementById("loginOv").classList.add("show");
  const ls = document.getElementById("loginLangSelect");
  if (ls) ls.value = lang;
  document.getElementById("loginInput").focus();
}

export function closeLogin() {
  document.getElementById("loginOv").classList.remove("show");
}

export async function doLogin() {
  if (_loginLock) return;
  _loginLock = true;
  const inp = document.getElementById("loginInput");
  const btn = inp.closest(".login-card").querySelector(".btn-primary");
  btn.disabled = true;
  btn.classList.add("btn-loading");
  const v = inp.value.trim();
  if (!v) {
    _loginLock = false;
    btn.disabled = false;
    btn.classList.remove("btn-loading");
    return;
  }
  const d = await api("/api/auth", {
    method: "POST",
    body: JSON.stringify({ token: v }),
  });
  if (d && d.success) {
    localStorage.setItem(TK, v);
    authed = true;
    closeLogin();
    document.querySelector(".app").classList.add("authed");
    // 页面外壳：与启动路径一致，给每页包上唯一的滚动容器
    if (typeof ensureAllPageBodies === "function") ensureAllPageBodies();
    loadAll();
    // 恢复上次更新重载引导（如更新后刷新了页面）
    restoreUpdateHint();
    if (typeof checkFrameworkLangSync === "function") checkFrameworkLangSync();
    wsConnect();
    restartRefreshTimer();
    loadClusterNodes();
    loadGlobalAppearance();
    applyDefaultPageOnLogin();
    // 全新设备登录成功同样走首次设置检查（启动路径只覆盖已有会话）
    setTimeout(maybeShowFirstRunSetup, 1500);
    toast(t("logged_in"), "ok");
  } else {
    if (!authed) localStorage.removeItem(TK);
    if (d && d.error_code === "login_locked") {
      // 429：触发登录失败锁定，提示剩余等待秒数而非误报令牌无效
      toast(
        t("login_lockout_locked").replace("{s}", d.retry_after || 60),
        "er",
      );
    } else {
      toast(t("invalid_token"), "er");
    }
    // 看板娘跟着撇嘴一会儿，再回到挥手
    if (typeof loginMascotReact === "function") loginMascotReact();
    inp.select();
  }
  btn.disabled = false;
  btn.classList.remove("btn-loading");
  btn.style.opacity = "";
  _loginLock = false;
}

export function doLogout() {
  localStorage.removeItem(TK);
  authed = false;
  closeSettings();
  document.querySelector(".app").classList.remove("authed");
  showLogin();
}

