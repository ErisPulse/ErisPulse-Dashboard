// ErisPulse Dashboard – pages/packages

export function debouncePkgs() {
  clearTimeout(_pkgDebounceTimer);
  _pkgDebounceTimer = setTimeout(renderPkgInstalled, 300);
}

export async function loadPackages(forceRefresh) {
  await ensureStoreIndex();
  const force = forceRefresh === true;
  // 首次进入渲染骨架占位
  if (!_pkgCache) {
    document.getElementById("pkgInstalledList").innerHTML =
      '<div class="pkg-skeleton">' +
      '<div class="skeleton skeleton-text" style="width: 42%"></div>' +
      '<div class="skeleton skeleton-text" style="width: 68%"></div>' +
      '<div class="skeleton skeleton-text" style="width: 55%"></div>' +
      '<div class="skeleton skeleton-text" style="width: 61%"></div>' +
      "</div>";
  }
  const params = force ? "?force=true" : "";
  const d = await api("/api/packages" + params);
  if (!d || d.error) return;
  _pkgCache = d.packages || [];
  document.getElementById("pkgInstalledCount").textContent = _pkgCache.length;
  renderPkgInstalled();
}

export function renderPkgInstalled() {
  if (!_pkgCache) return;
  const search = (
    document.getElementById("pkgSearch")?.value || ""
  ).toLowerCase();
  const filtered = search
    ? _pkgCache.filter(
        (p) =>
          p.name.toLowerCase().includes(search) ||
          (p.summary || "").toLowerCase().includes(search),
      )
    : _pkgCache;

  if (filtered.length === 0) {
    document.getElementById("pkgInstalledList").innerHTML =
      '<div class="empty-state"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M22 19a2 2 0 01-2 2H4a2 2 0 01-2-2V5a2 2 0 012-2h5l2 3h9a2 2 0 012 2z"/></svg><p>' +
      t("pkg_no_installed") +
      "</p></div>";
    return;
  }

  const html = filtered
    .map((p) => {
      // 类型徽标胶囊：模块 / 适配器 / 驱动 / CLI 扩展 / 依赖库，语义色
      let typeBadges = "";
      const PKG_TYPE_BADGES = [
        ["is_module", "chip-pr", "pkg_type_module"],
        ["is_adapter", "chip-sc", "pkg_type_adapter"],
        ["is_driver", "chip-wr", "pkg_type_driver"],
        ["is_cli", "chip-ok", "pkg_type_cli"],
      ];
      PKG_TYPE_BADGES.forEach(function (b) {
        if (p[b[0]])
          typeBadges +=
            '<span class="chip ' + b[1] + ' pkg-type-chip">' +
            t(b[2]) +
            "</span>";
      });
      if (!typeBadges)
        typeBadges +=
          '<span class="chip chip-muted pkg-type-chip">' +
          t("pkg_type_library") +
          "</span>";

      const isProtected =
        p.name.toLowerCase().replace(/[-_]/g, "") === "erispulse" ||
        p.name.toLowerCase().replace(/[-_]/g, "") === "erispulsedashboard";
      let actions = "";
      if (!isProtected) {
        actions +=
          '<button class="btn btn-secondary btn-xs" onclick="upgradePkg(\'' +
          esc(p.name) +
          "')\">" +
          t("pkg_upgrade") +
          "</button> ";
        actions +=
          '<button class="btn btn-danger btn-xs" onclick="uninstallPkg(\'' +
          esc(p.name) +
          "')\">" +
          t("uninstall_module") +
          "</button>";
      }

      return (
        '<div class="pkg-row">' +
        '<div class="pkg-ico">' + moduleIconByName(p.name, { type: p.type }, { tile: "pkg-ico-tile", initial: "pkg-ico-initial" }) + '</div>' +
        '<div class="pkg-info">' +
        '<div class="pkg-name-row">' +
        '<span class="pkg-name">' +
        esc(p.name) +
        "</span>" +
        typeBadges +
        "</div>" +
        '<div class="pkg-summary">' +
        esc(p.summary || "") +
        "</div>" +
        "</div>" +
        '<div class="pkg-row-side">' +
        '<span class="pkg-version">v' +
        esc(p.version) +
        "</span>" +
        actions +
        "</div>" +
        "</div>"
      );
    })
    .join("");

  document.getElementById("pkgInstalledList").innerHTML = html;
}

export async function loadPackageUpdates(forceRefresh) {
  const countEl = document.getElementById("pkgUpdateCount");
  const countInnerEl = document.getElementById("pkgUpdateCountInner");

  if (!_pkgUpdateCache || forceRefresh) {
    document.getElementById("pkgUpdateList").innerHTML =
      '<div class="pkg-skeleton">' +
      '<div class="skeleton skeleton-text" style="width: 50%"></div>' +
      '<div class="skeleton skeleton-text" style="width: 64%"></div>' +
      "</div>";
    const force = forceRefresh === true;
    const params = force ? "?force=true" : "";
    const d = await api("/api/packages/updates" + params);
    if (!d || d.error) {
      document.getElementById("pkgUpdateList").innerHTML =
        '<div class="empty-state"><p>' +
        (d?.error || t("action_failed")) +
        "</p></div>";
      return;
    }
    _pkgUpdateCache = d.updates || [];
  }

  const updates = _pkgUpdateCache;
  countEl.textContent = updates.length;
  countEl.style.display = updates.length > 0 ? "inline-flex" : "none";
  countInnerEl.textContent = updates.length;

  if (updates.length === 0) {
    document.getElementById("pkgUpdateList").innerHTML =
      '<div class="empty-state"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><polyline points="20 6 9 17 4 12"/></svg><p>' +
      t("pkg_no_updates") +
      "</p></div>";
    return;
  }

  const html = updates
    .map((u) => {
      return (
        '<div class="pkg-row pkg-row-update">' +
        '<div class="pkg-ico">' + moduleIconByName(u.name, { type: u.type }, { tile: "pkg-ico-tile", initial: "pkg-ico-initial" }) + '</div>' +
        '<div class="pkg-info">' +
        '<span class="pkg-name">' +
        esc(u.name) +
        "</span>" +
        "</div>" +
        '<div class="pkg-row-side">' +
        '<span class="pkg-version-old">v' +
        esc(u.current) +
        "</span>" +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="pkg-arrow"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>' +
        '<span class="pkg-version-new">v' +
        esc(u.latest) +
        "</span>" +
        '<button class="btn btn-primary btn-xs" onclick="upgradePkg(\'' +
        esc(u.name) +
        "')\">" +
        t("pkg_upgrade") +
        "</button>" +
        "</div>" +
        "</div>"
      );
    })
    .join("");

  document.getElementById("pkgUpdateList").innerHTML = html;
}

// 有可用更新时的安静提示：包管理导航红点 + 活动中心可点击条目（不弹气泡）
// 结果缓存 30 分钟（localStorage）
var _PKG_BADGE_TTL = 30 * 60 * 1000;

function _readPkgBadgeCache() {
  try {
    var raw = localStorage.getItem("ep_pkg_updates_cache");
    if (!raw) return null;
    var o = JSON.parse(raw);
    if (!o || Date.now() - o.ts > _PKG_BADGE_TTL) return null;
    return o;
  } catch (e) {
    return null;
  }
}

export async function checkPkgUpdateBadge(forceRefresh) {
  try {
    const force = forceRefresh === true;
    var cached = !force && _readPkgBadgeCache();
    let updates;
    if (cached) {
      updates = cached.updates || [];
    } else {
      const d = await api("/api/packages/updates" + (force ? "?force=true" : ""));
      updates = (d && d.updates) || [];
      try {
        localStorage.setItem(
          "ep_pkg_updates_cache",
          JSON.stringify({ ts: Date.now(), updates: updates }),
        );
      } catch (e) {}
    }
    const nav = document.querySelector('.nav-item[data-page="packages"]');
    if (updates.length > 0) {
      if (nav) nav.classList.add("show-update");
      addOrUpdateTask(
        "pkg-update-available",
        t("pkg_update_available_msg").replace("{count}", updates.length),
        "info",
        [],
      );
    } else {
      if (nav) nav.classList.remove("show-update");
      removeTask("pkg-update-available");
    }
  } catch (e) {
    /* 静默失败 */
  }
}

export async function upgradePkg(pkgName) {
  if (!authed) return showLogin();
  const ok = await confirm2(
    t("pkg_upgrade"),
    t("pkg_upgrade_confirm") + " <strong>" + esc(pkgName) + "</strong>?",
  );
  if (!ok) return;
  const d = await api("/api/packages/upgrade", {
    method: "POST",
    body: JSON.stringify({ packages: [pkgName] }),
  });
  if (d && d.success && d.task_id) {
    _installTaskIds.set(d.task_id, pkgName);
    toast(t("pkg_upgrading"), "");
  } else {
    toast(t("pkg_upgrade_failed") + ": " + (d?.error || ""), "er");
  }
}

export async function upgradeAllPkgs() {
  if (!authed) return showLogin();
  if (!_pkgUpdateCache || _pkgUpdateCache.length === 0) {
    toast(t("pkg_no_updates"), "");
    return;
  }
  const ok = await confirm2(t("upgrade_all"), t("pkg_upgrade_all_confirm"));
  if (!ok) return;
  const packages = _pkgUpdateCache.map((u) => u.name);
  const d = await api("/api/packages/upgrade", {
    method: "POST",
    body: JSON.stringify({ packages }),
  });
  if (d && d.success && d.task_id) {
    _installTaskIds.set(d.task_id, packages.join(", "));
    toast(t("pkg_upgrading"), "");
  } else {
    toast(t("pkg_upgrade_failed") + ": " + (d?.error || ""), "er");
  }
}

export async function installNewPkg() {
  if (!authed) return showLogin();
  const input = document.getElementById("pkgInstallInput");
  const val = input.value.trim();
  if (!val) return;
  const packages = val.split(/\s+/).filter((s) => s.length > 0);
  const ok = await confirm2(
    t("install"),
    t("install") + " <strong>" + esc(packages.join(", ")) + "</strong>?",
  );
  if (!ok) return;
  const body = { packages };
  const extra = (
    document.getElementById("pkgInstallExtraArgs")?.value || ""
  ).trim();
  if (extra) body.extra_args = extra;
  const d = await api("/api/packages/install", {
    method: "POST",
    body: JSON.stringify(body),
  });
  if (d && d.success && d.task_id) {
    _installTaskIds.set(d.task_id, packages.join(", "));
    toast(t("installing"), "");
    input.value = "";
  } else {
    toast(t("install_failed") + ": " + (d?.error || ""), "er");
  }
}

export async function installNewGitPkg() {
  if (!authed) return showLogin();
  const input = document.getElementById("pkgGitInput");
  let val = input.value.trim();
  if (!val) return;
  // 用户直接贴 https 地址：自动补 git+ 前缀（pip 需要 PEP 508 形态）
  if (/^https?:\/\//i.test(val)) val = "git+" + val;
  if (!val.startsWith("git+")) {
    toast(t("install_failed") + ": " + t("pkg_git_bad_url"), "er");
    return;
  }
  const ok = await confirm2(
    t("install"),
    t("install") + " <strong>" + esc(val) + "</strong>?",
  );
  if (!ok) return;
  const body = { packages: [val] };
  const extra = (document.getElementById("pkgGitExtraArgs")?.value || "").trim();
  if (extra) body.extra_args = extra;
  const d = await api("/api/packages/install", {
    method: "POST",
    body: JSON.stringify(body),
  });
  if (d && d.success && d.task_id) {
    _installTaskIds.set(d.task_id, val);
    toast(t("installing"), "");
    input.value = "";
  } else {
    toast(t("install_failed") + ": " + (d?.error || ""), "er");
  }
}

export async function loadGitPackages() {
  if (!authed) return;
  loadGitAutoSettings();
  const d = await api("/api/packages/git");
  if (!d) return;
  const container = document.getElementById("pkgGitList");
  const pkgs = d.packages || [];
  const updates = d.updates || [];
  const updateMap = {};
  updates.forEach((u) => {
    updateMap[u.git_url] = u;
  });
  if (pkgs.length === 0) {
    container.innerHTML =
      '<div class="empty-state">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="4"/><line x1="1.05" y1="12" x2="7" y2="12"/><line x1="17.01" y1="12" x2="22.96" y2="12"/></svg>' +
      "<p>" +
      t("pkg_git_no_packages") +
      "</p>" +
      "</div>";
    return;
  }
  const html = pkgs
    .map((p) => {
      const isUpdatable = updateMap[p.git_url];
      const urlEsc = esc(p.git_url);
      const label = isUpdatable
        ? `<span class="st-ind is-warn">${t("pkg_git_update_available")}</span>`
        : `<span class="st-ind">${t("latest_version")}</span>`;
      const btn = isUpdatable
        ? `<button class="btn btn-primary btn-xs" onclick="upgradeGitPkg('${urlEsc}')">${t("pkg_git_upgrade")}</button>`
        : "";
      // 管理按钮：有发行名可卸载 pip 包；否则仅移除记录
      const canUninstall = !!p.dist_name;
      const manageBtn = canUninstall
        ? `<button class="btn btn-secondary btn-xs" onclick="uninstallGitPkg('${urlEsc}', '${esc(p.dist_name)}')">${t("uninstall_module")}</button>`
        : `<button class="btn btn-secondary btn-xs" onclick="removeGitRecord('${urlEsc}')">${t("pkg_git_remove_record")}</button>`;
      // 安装时间 + commit（记录里存在才展示）
      let metaExtra = "";
      if (p.installed_version)
        metaExtra += ` · commit ${esc(String(p.installed_version).slice(0, 7))}`;
      if (p.installed_at)
        metaExtra +=
          ` · ${esc(t("pkg_git_installed_at"))} ` +
          new Date(p.installed_at * 1000).toLocaleString();
      return `
        <div class="pkg-row">
          <div class="pkg-info">
            <div class="pkg-git-url">${urlEsc}</div>
            <div class="pkg-git-meta">${label}${metaExtra}</div>
          </div>
          <div class="pkg-row-side">${btn}${manageBtn}</div>
        </div>`;
    })
    .join("");
  container.innerHTML = html;
}

// ── Git 自动更新设置：读取 / 保存（保存即生效，后端唤醒检查循环） ──
export async function loadGitAutoSettings() {
  if (!authed) return;
  const d = await api("/api/packages/git-auto");
  if (!d || d.error) return;
  const check = document.getElementById("gitAutoCheck");
  const upgrade = document.getElementById("gitAutoUpgrade");
  const sel = document.getElementById("gitAutoInterval");
  if (!check || !upgrade || !sel) return;
  check.checked = !!d.auto_check;
  upgrade.checked = !!d.auto_upgrade;
  // 配置文件里的任意小时数都能回显（不在预设档位时临时补一项）
  const val = String(d.interval || 6);
  if (![...sel.options].some((o) => o.value === val)) {
    const o = document.createElement("option");
    o.value = o.textContent = val;
    sel.appendChild(o);
  }
  sel.value = val;
  _renderGitAutoStatus(d.last_check);
  gitAutoDirty(false);
}

function _renderGitAutoStatus(ts) {
  const el = document.getElementById("gitAutoStatus");
  if (!el) return;
  el.textContent =
    t("pkg_git_auto_last_check") +
    " " +
    (ts ? new Date(ts * 1000).toLocaleString() : t("pkg_git_auto_never"));
}

// 自动升级依赖自动检查：关闭检查时同步禁用升级开关；有未保存改动时才可点保存
export function gitAutoDirty(dirty = true) {
  const check = document.getElementById("gitAutoCheck");
  const upgrade = document.getElementById("gitAutoUpgrade");
  if (check && upgrade) {
    upgrade.disabled = !check.checked;
    if (!check.checked) upgrade.checked = false;
  }
  const btn = document.getElementById("gitAutoSaveBtn");
  if (btn) btn.disabled = !dirty;
}

export async function saveGitAutoSettings() {
  if (!authed) return showLogin();
  const d = await api("/api/packages/git-auto", {
    method: "POST",
    body: JSON.stringify({
      auto_check: document.getElementById("gitAutoCheck").checked,
      auto_upgrade: document.getElementById("gitAutoUpgrade").checked,
      interval: parseInt(document.getElementById("gitAutoInterval").value, 10),
    }),
  });
  if (d && d.success) {
    _renderGitAutoStatus(d.last_check);
    gitAutoDirty(false);
    toast(t("config_saved"), "ok");
    // 后端被唤醒后会立即检查一次，稍后回读「上次检查」时间
    setTimeout(async () => {
      const latest = await api("/api/packages/git-auto");
      if (latest && !latest.error) _renderGitAutoStatus(latest.last_check);
    }, 3000);
  } else {
    toast(t("install_failed") + ": " + (d?.error || ""), "er");
  }
}

// 卸载 Git 安装的模块：pip 卸载发行名后移除记录
export async function uninstallGitPkg(gitUrl, distName) {
  if (!authed) return showLogin();
  const ok = await confirm2(
    t("uninstall_module"),
    t("pkg_upgrade_confirm") + " <strong>" + esc(distName) + "</strong>?",
  );
  if (!ok) return;
  const d = await api("/api/packages/uninstall", {
    method: "POST",
    body: JSON.stringify({ packages: [distName] }),
  });
  if (d && d.success) {
    await api("/api/packages/git-remove", {
      method: "POST",
      body: JSON.stringify({ git_url: gitUrl }),
    });
    toast(t("module_uninstalling"), "");
    loadGitPackages();
  } else {
    toast(t("install_failed") + ": " + (d?.error || ""), "er");
  }
}

// 移除 Git 记录（无发行名的旧记录/失效来源；不卸载 pip 包）
export async function removeGitRecord(gitUrl) {
  if (!authed) return showLogin();
  const ok = await confirm2(
    t("pkg_git_remove_record"),
    t("pkg_upgrade_confirm") + " <strong>" + esc(gitUrl) + "</strong>?",
  );
  if (!ok) return;
  const d = await api("/api/packages/git-remove", {
    method: "POST",
    body: JSON.stringify({ git_url: gitUrl }),
  });
  if (d && d.success) {
    toast(t("delete_success"), "ok");
    loadGitPackages();
  } else {
    toast(t("install_failed") + ": " + (d?.error || ""), "er");
  }
}

export async function upgradeGitPkg(gitUrl) {
  if (!authed) return showLogin();
  const ok = await confirm2(
    t("pkg_git_upgrade"),
    t("pkg_upgrade_confirm") + " <strong>" + esc(gitUrl) + "</strong>?",
  );
  if (!ok) return;
  const d = await api("/api/packages/git-upgrade", {
    method: "POST",
    body: JSON.stringify({ git_url: gitUrl }),
  });
  if (d && d.success && d.task_id) {
    _installTaskIds.set(d.task_id, gitUrl);
    toast(t("pkg_upgrading"), "");
  } else {
    toast(t("pkg_upgrade_failed") + ": " + (d?.error || ""), "er");
  }
}

export async function uninstallPkg(pkgName) {
  if (!authed) return showLogin();
  const ok = await confirm2(
    t("uninstall_module"),
    t("pkg_uninstall_confirm") + " <strong>" + esc(pkgName) + "</strong>",
  );
  if (!ok) return;
  const d = await api("/api/packages/uninstall", {
    method: "POST",
    body: JSON.stringify({ package: pkgName }),
  });
  if (d && d.success && d.task_id) {
    _installTaskIds.set(d.task_id, pkgName);
    toast(t("module_uninstalling"), "");
  } else if (d && d.error === "Cannot uninstall core package") {
    toast(t("pkg_cannot_uninstall"), "er");
  } else {
    toast(d?.error || t("action_failed"), "er");
  }
}
