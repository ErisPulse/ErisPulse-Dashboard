import { cmpVer } from "../core/utils.js";
import { moduleIcon, ensureStoreIndex, setStoreIndex } from "../core/api.js";
// ErisPulse Dashboard – pages/store

export function debounceStore() {
  clearTimeout(_storeTimer);
  _storeTimer = setTimeout(function () { if (_storeItems) renderStore(); else loadStore(); }, 300);
}

const STORE_CACHE_KEY = "__ep_store_v2__",
  STORE_CACHE_TTL = 4 * 3600 * 1000;;

export function mirrorOptionsHtml() {
  return (
    '<option value="">PyPI (Default)</option>' +
    '<option value="https://pypi.tuna.tsinghua.edu.cn/simple">Tsinghua</option>' +
    '<option value="https://mirrors.aliyun.com/pypi/simple/">Aliyun</option>' +
    '<option value="https://pypi.doubanio.com/simple/">Douban</option>' +
    '<option value="https://repo.huaweicloud.com/repository/pypi/simple">Huawei</option>'
  );
}

// 默认镜像源缓存：设置页修改后置 ep_dm_dirty 触发重拉
var _dmPromise = null;
function fetchDefaultMirror() {
  try {
    if (sessionStorage.getItem("ep_dm_dirty")) {
      sessionStorage.removeItem("ep_dm_dirty");
      _dmPromise = null;
    }
  } catch (e) {}
  if (!_dmPromise) {
    _dmPromise = api("/api/config")
      .then(function (d) {
        return (
          (d &&
            d.config &&
            d.config.ErisPulse_Dashboard &&
            d.config.ErisPulse_Dashboard.default_mirror) ||
          ""
        );
      })
      .catch(function () {
        return "";
      });
  }
  return _dmPromise;
}

export function initMirrorSelects() {
  ["uploadMirrorSelect", "detailMirrorSelect"].forEach((id) => {
    const el = document.getElementById(id);
    if (el && !el.children.length) el.innerHTML = mirrorOptionsHtml();
  });
  // 下拉初始选中默认镜像源（引导/设置写入），所见即安装实际所用
  fetchDefaultMirror().then(function (mirror) {
    if (!mirror) return;
    ["uploadMirrorSelect", "detailMirrorSelect"].forEach(function (id) {
      const el = document.getElementById(id);
      if (el && el.querySelector('option[value="' + mirror + '"]'))
        el.value = mirror;
    });
  });
}

// 分类体系：与官方市场 packages.json 的 category 编号契约一致
// （编号表见 erisdev.com 前端 config.js 的 MODULE_CATEGORIES）
const STORE_CATEGORIES = [
  { id: 1, key: "tool" },
  { id: 2, key: "fun" },
  { id: 3, key: "admin" },
  { id: 4, key: "notify" },
  { id: 5, key: "ai" },
  { id: 6, key: "platform" },
  { id: 7, key: "analytics" },
];

function _categoryName(item) {
  var id = parseInt(item.category, 10);
  for (var i = 0; i < STORE_CATEGORIES.length; i++) {
    if (STORE_CATEGORIES[i].id === id) return t("category_" + STORE_CATEGORIES[i].key);
  }
  return "";
}

// 分类 chips 行：全部 + 有条目的分类（带计数）+ 未分类（仅有未分类条目时）
export function _renderStoreCategories(pk) {
  var host = document.getElementById("storeCategoryChips");
  if (!host) return;
  var counts = {};
  var uncategorized = 0;
  var total = 0;
  ["modules", "adapters"].forEach(function (kind) {
    Object.keys(pk[kind] || {}).forEach(function (n) {
      var item = pk[kind][n];
      total++;
      var id = parseInt(item.category, 10);
      var known = STORE_CATEGORIES.some(function (c) {
        return c.id === id;
      });
      if (known) counts[id] = (counts[id] || 0) + 1;
      else uncategorized++;
    });
  });
  var chips = [
    { id: "all", label: t("store_category_all"), count: total },
  ];
  STORE_CATEGORIES.forEach(function (c) {
    if (counts[c.id]) chips.push({ id: c.id, label: t("category_" + c.key), count: counts[c.id] });
  });
  if (uncategorized) chips.push({ id: "none", label: t("store_category_uncategorized"), count: uncategorized });

  host.innerHTML = chips
    .map(function (c) {
      return (
        '<button class="store-cat-chip' +
        (_selectedStoreCategory == c.id ? " active" : "") +
        '" data-cat="' +
        c.id +
        '">' +
        esc(c.label) +
        '<span class="store-cat-count">' +
        c.count +
        "</span></button>"
      );
    })
    .join("");
  host.style.display = "flex";
  host.querySelectorAll(".store-cat-chip").forEach(function (btn) {
    btn.onclick = function () {
      _selectedStoreCategory = btn.getAttribute("data-cat");
      host.querySelectorAll(".store-cat-chip").forEach(function (b) {
        b.classList.toggle("active", b === btn);
      });
      renderStore();
    };
  });
}

export function _renderStoreTags(data) {
  var tagSet = new Set();
  for (var key in data.modules || {}) {
    var tg = data.modules[key].tags;
    if (Array.isArray(tg))
      tg.forEach(function (tag) {
        tagSet.add(tag);
      });
  }
  for (var key in data.adapters || {}) {
    var tg = data.adapters[key].tags;
    if (Array.isArray(tg))
      tg.forEach(function (tag) {
        tagSet.add(tag);
      });
  }
  var container = document.getElementById("storeTags");
  if (!container) return;
  if (tagSet.size === 0) {
    container.style.display = "none";
    return;
  }
  container.style.display = "block";
  var tags = Array.from(tagSet).sort();
  if (!_storeTagMulti) {
    _storeTagMulti = EP.createMultiSelect({
      host: container,
      items: tags,
      selected: _selectedStoreTags,
      placeholder: t("store_tag_filter"),
      searchPlaceholder: t("search_packages"),
      selectAll: t("select_all"),
      clear: t("clear_all"),
      emptyText: t("no_matches"),
      countLabel: t("ep_selected"),
      onChange: function () {
        renderStore();
      },
    });
  } else {
    _storeTagMulti.setItems(tags);
  }
}

let _storeLoaded = false;
/** 新上架判定窗口（天） */
const STORE_NEW_WINDOW_DAYS = 30;
/** 归一化后的商店条目缓存（hidden 已剔除）；null = 尚未加载 */
let _storeItems = null;
/** 已安装版本快照（包名小写 → 版本） */
let _storeInstalled = {};

/** 条目是否处于新上架窗口内 */
function _storeIsNew(item) {
  var ts = Date.parse(item.submitted_at || "") || 0;
  return ts > 0 && Date.now() - ts <= STORE_NEW_WINDOW_DAYS * 86400000;
}

/** 索引条目归一化：合并 modules/adapters，补 type 与 name，剔除 hidden */
function _storeNormalize(pk) {
  var out = [];
  ["modules", "adapters"].forEach(function (kind) {
    Object.keys((pk && pk[kind]) || {}).forEach(function (n) {
      var item = pk[kind][n];
      if (!item || item.hidden) return;
      out.push(Object.assign({}, item, { name: n, type: kind === "adapters" ? "adapter" : "module" }));
    });
  });
  return out;
}

/** 从已安装列表构建版本快照 */
function _storeInstalledFrom(instResp) {
  var m = {};
  if (instResp && Array.isArray(instResp.packages))
    instResp.packages.forEach(function (p) {
      if (p.name) m[p.name.toLowerCase()] = p.version || "";
    });
  return m;
}

/**
 * 取数层：远程索引（localStorage 缓存）+ 已安装版本（实时）。
 */
async function _storeFetch(forceRefresh) {
  var remotePackages = null;
  if (forceRefresh) {
    // 带 ?force=true 穿透后端缓存，并同步全局单例
    var resp = await api("/api/store/remote?force=true");
    if (resp && resp.packages) {
      remotePackages = resp.packages;
      setStoreIndex(remotePackages);
      localStorage.setItem(STORE_CACHE_KEY, JSON.stringify({ ts: Date.now(), packages: remotePackages }));
    }
  } else {
    remotePackages = await ensureStoreIndex();
  }
  var instResp = await api("/api/packages");
  if (!remotePackages) return null;
  return { packages: remotePackages, installed_versions: _storeInstalledFrom(instResp) };
}

/**
 * 渲染层：纯内存，不触网。筛选控件变化、搜索输入都只走这里。
 */
export function renderStore() {
  if (!_storeItems) return;
  var q = (document.getElementById("storeSearch")?.value || "").toLowerCase();
  var typeFilter = document.getElementById("storeTypeFilter")?.value || "all";
  var sortMode = document.getElementById("storeSort")?.value || "default";

  var f = _storeItems.filter(function (i) {
    if (typeFilter !== "all" && i.type !== typeFilter) return false;
    if (_selectedStoreAuthor && i.author !== _selectedStoreAuthor) return false;
    if (_selectedStoreCategory !== "all") {
      var id = parseInt(i.category, 10);
      var known = STORE_CATEGORIES.some(function (c) { return c.id === id; });
      if (_selectedStoreCategory === "none") { if (known) return false; }
      else if (id !== parseInt(_selectedStoreCategory, 10)) return false;
    }
    if (q && (i.name + (i.description || "") + (i.package || "")).toLowerCase().indexOf(q) < 0) return false;
    if (_selectedStoreTags.size > 0) {
      var tags = Array.isArray(i.tags) ? i.tags : [];
      var hit = false;
      for (var ti = 0; ti < tags.length; ti++) if (_selectedStoreTags.has(tags[ti])) { hit = true; break; }
      if (!hit) return false;
    }
    return true;
  });

  if (sortMode === "name") {
    f.sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); });
  } else if (sortMode === "newest") {
    f.sort(function (a, b) { return (b.submitted_at || "").localeCompare(a.submitted_at || ""); });
  } else {
    // 默认排序三层：推荐置顶 → 新上架（按上架时间倒序）→ 其余保持索引顺序
    var rank = function (i) { return i.featured ? 0 : _storeIsNew(i) ? 1 : 2; };
    f.sort(function (a, b) {
      var ra = rank(a), rb = rank(b);
      if (ra !== rb) return ra - rb;
      if (ra === 1) return (b.submitted_at || "").localeCompare(a.submitted_at || "");
      return 0;
    });
  }

  var grid = document.getElementById("storeGrid");
  grid.innerHTML = f.length
    ? f.map(_storeCardHtml).join("")
    : _storeItems.length
      ? _storeEmptyHtml(t("store_no_match"), t("store_clear_filters"), true)
      : _storeEmptyHtml(t("no_packages"), "", false);
  var clearBtn = grid.querySelector("[data-store-clear]");
  if (clearBtn) clearBtn.onclick = _storeClearFilters;
  _renderStoreSummary(f.length);
  _renderStoreAuthorChip();
  updateBatchBar();
}

function _storeEmptyHtml(text, actionText, showAction) {
  return (
    '<div class="empty-state" style="grid-column: 1 / -1">' +
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>' +
    "<p>" + esc(text) + "</p>" +
    (showAction ? '<button class="btn btn-secondary btn-sm" data-store-clear>' + esc(actionText) + "</button>" : "") +
    "</div>"
  );
}

/** 清空商店全部筛选条件 */
function _storeClearFilters() {
  var search = document.getElementById("storeSearch");
  if (search) search.value = "";
  var typeSel = document.getElementById("storeTypeFilter");
  if (typeSel) typeSel.value = "all";
  _selectedStoreCategory = "all";
  _selectedStoreTags.clear();
  _selectedStoreAuthor = "";
  document.querySelectorAll("#storeCategoryChips .store-cat-chip").forEach(function (b) {
    b.classList.toggle("active", b.getAttribute("data-cat") === "all");
  });
  renderStore();
}

/** 作者筛选 chip：仅在按作者筛选时出现，点击移除 */
function _renderStoreAuthorChip() {
  var el = document.getElementById("storeAuthorChip");
  if (!el) return;
  el.hidden = !_selectedStoreAuthor;
  var nm = document.getElementById("storeAuthorChipName");
  if (nm) nm.textContent = _selectedStoreAuthor || "";
}

/** 结果计数摘要行 */
function _renderStoreSummary(n) {
  var el = document.getElementById("storeSummary");
  if (el) el.textContent = t("store_summary").replace("{n}", String(n));
}

/**
 * 图标回退：索引 logo / 适配器 logo / 分类图标 / 首字母。
 * 外链图带 onerror 自毁，露出下层占位（面板可能运行在访问不了 GitHub 的网络）。
 */
/** 卡片图标：走公共回退链 moduleIcon（与模块管理页同源） */
function _storeIconHtml(i) {
  return moduleIcon(i, { tile: "store-ico-tile", initial: "store-ico-initial" });
}

/** 单条卡片 HTML（事件走 data-* 委托，不拼内联 JS 串） */
function _storeCardHtml(i) {
  var pkgLower = (i.package || "").toLowerCase();
  var installedVer = _storeInstalled[pkgLower] || "";
  var isInstalled = !!installedVer;
  var hasUpdate = isInstalled && cmpVer(i.version, installedVer) > 0;
  var statusBadge = "";
  var actionBtn = "";
  if (hasUpdate) {
    statusBadge = '<span class="chip chip-wr store-status-chip">' + t("store_update_available") + "</span>";
    actionBtn = '<button class="btn btn-primary btn-sm" data-store-act="upgrade" data-package="' + esc(i.package) + '">' + t("pkg_upgrade") + "</button>";
  } else if (isInstalled) {
    statusBadge = '<span class="chip chip-ok store-status-chip">v' + esc(installedVer) + "</span>";
    actionBtn = '<span class="store-installed-flag"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>' + t("store_installed") + "</span>";
  } else {
    actionBtn = '<button class="btn btn-primary btn-sm" data-store-act="install" data-package="' + esc(i.package) + '">' + t("install") + "</button>";
  }
  var catName = _categoryName(i);
  var catBadge = catName ? '<span class="chip chip-cat">' + esc(catName) + "</span>" : "";
  var typeBadge = '<span class="chip ' + (i.type === "adapter" ? "chip-wr" : "chip-pr") + ' store-type-chip">' + (i.type === "adapter" ? t("category_platform") : t("store_type_module")) + "</span>";
  // 推荐与新上架角标
  var rankBadge = "";
  if (i.featured) rankBadge = '<span class="chip chip-featured">★ ' + t("store_featured") + "</span>";
  else if (_storeIsNew(i)) rankBadge = '<span class="chip chip-new">● ' + t("store_badge_new") + "</span>";
  // 标签：最多 3 个，其余折为 +N（单行固定高度，卡片等高）
  var tags = Array.isArray(i.tags) ? i.tags : [];
  var shownTags = tags.slice(0, 3);
  var restTags = tags.length - shownTags.length;
  var tagBadges = tags.length
    ? '<div class="store-card-tags">' +
      shownTags.map(function (tg) { return '<span class="store-card-tag">' + esc(tg) + "</span>"; }).join("") +
      (restTags > 0 ? '<span class="store-card-tag store-card-tag-more">+' + restTags + "</span>" : "") +
      "</div>"
    : "";
  // 作者行：文字 + GitHub 头像（由仓库地址推导；加载失败自毁）
  var author = esc(i.author || "");
  var repo = String(i.repository || "");
  var ghOwner = (repo.match(/^https?:\/\/github\.com\/([^/]+)\//i) || [])[1];
  var authorHtml = author
    ? '<div class="store-card-author' + (_selectedStoreAuthor && i.author === _selectedStoreAuthor ? " is-active" : "") + '" data-store-author="' + author + '" title="' + esc(t("store_filter_by_author")) + '">' +
      (ghOwner ? '<img class="store-author-ava" src="https://github.com/' + esc(ghOwner) + '.png?size=64" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">' : "") +
      "<span>" + author + "</span></div>"
    : "";
  return (
    '<div class="store-card' + (hasUpdate ? " store-card-update" : "") + '" data-package="' + esc(i.package) + '" data-type="' + esc(i.type) + '">' +
    '<div class="store-card-head">' +
    '<input type="checkbox" class="store-card-check" data-pkg="' + esc(i.package) + '">' +
    '<span class="store-ico' + (i.type === "adapter" ? " is-adapter" : "") + '">' + _storeIconHtml(i) + "</span>" +
    '<div class="store-card-title">' +
    '<span class="store-name" title="' + esc(i.name) + '">' + esc(i.name) + "</span>" +
    '<span class="store-pkg" title="' + esc(i.package) + '">' + esc(i.package) + "</span>" +
    '<div class="store-card-badges">' + typeBadge + catBadge + rankBadge + statusBadge + "</div>" +
    "</div></div>" +
    '<div class="store-card-desc">' + esc(i.description || "-") + "</div>" +
    tagBadges + authorHtml +
    '<div class="store-card-foot">' +
    '<span class="store-ver">v' + esc(i.version || "?") +
    (hasUpdate ? ' <span class="store-ver-old">v' + esc(installedVer) + "</span>" : "") + "</span>" +
    '<div class="store-card-foot-actions">' + actionBtn +
    '<button class="store-card-detail-btn" data-store-act="detail" data-package="' + esc(i.package) + '" title="' + t("view_detail") + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg></button>' +
    "</div></div></div>"
  );
}

/** 网格事件委托：卡片点击开详情；安装/升级/复选框各自处理 */
function _storeBindGrid() {
  var grid = document.getElementById("storeGrid");
  if (!grid || grid.dataset.storeBound) return;
  grid.dataset.storeBound = "1";
  grid.addEventListener("click", function (e) {
    var act = e.target.closest("[data-store-act]");
    if (act) {
      e.stopPropagation();
      var pkg = act.getAttribute("data-package");
      var kind = act.getAttribute("data-store-act");
      if (kind === "install") installPkg(pkg);
      else if (kind === "upgrade") upgradePkg(pkg);
      else if (kind === "detail") {
        var item = _storeItems.find(function (x) { return x.package === pkg; });
        if (item) openPkgDetail(item.name, pkg, item.type);
      }
      return;
    }
    var authorEl = e.target.closest(".store-card-author");
    if (authorEl) {
      e.stopPropagation();
      var a = authorEl.getAttribute("data-store-author");
      _selectedStoreAuthor = _selectedStoreAuthor === a ? "" : a;
      renderStore();
      return;
    }
    if (e.target.closest(".store-card-check")) { updateBatchBar(); return; }
    var card = e.target.closest(".store-card");
    if (card) {
      var it = _storeItems.find(function (x) { return x.package === card.getAttribute("data-package"); });
      if (it) openPkgDetail(it.name, it.package, it.type);
    }
  });
}

/** 清除全部卡片的安装中状态（安装任务结束时调用） */
export function clearStoreBusy() {
  document.querySelectorAll(".store-card.is-busy").forEach(function (c) { c.classList.remove("is-busy"); });
}

/** 入口：取数（首次/强制）→ 重建控件（数据变化时）→ 渲染 */
export async function loadStore(forceRefresh) {
  if (!_storeLoaded) { uxSkeleton("storeGrid", 6); _storeLoaded = true; }
  _storeBindGrid();
  if (forceRefresh || !_storeItems) {
    var data = await _storeFetch(forceRefresh);
    if (data && data.packages) {
      _storeItems = _storeNormalize(data.packages);
      _storeInstalled = data.installed_versions || {};
      _renderStoreCategories(data.packages);
      _renderStoreTags(data.packages);
    }
  } else {
    // 已有索引：只刷新已安装版本（安装完成后状态会变）
    _storeInstalled = _storeInstalledFrom(await api("/api/packages"));
  }
  if (!_storeItems) {
    document.getElementById("storeGrid").innerHTML = _storeEmptyHtml(t("failed_registry"), "", false);
    return;
  }
  renderStore();
}

export function showInstallConfirm(pkg, isBatch) {
  return new Promise((r) => {
    const ov = document.getElementById("modalOv");
    document.getElementById("modalTitle").textContent = t("install");
    const label = isBatch
      ? esc(pkg)
      : t("install_confirm").replace("{name}", esc(pkg));
    document.getElementById("modalText").innerHTML =
      label +
      '<div class="install-confirm-options">' +
      '<div class="install-confirm-option"><div><div class="install-confirm-option-label">' +
      t("force_install") +
      '</div><div style="font-size:11px;color:var(--tx-t)">' +
      t("force_install_desc") +
      '</div></div><label class="switch"><input type="checkbox" id="installConfirmForce"><span class="switch-slider"></span></label></div>' +
      '<div class="install-confirm-option"><div class="install-confirm-option-label">' +
      t("pip_mirror") +
      '</div><select class="upload-select" id="installConfirmMirror" style="width:160px">' +
      mirrorOptionsHtml() +
      "</select></div>" +
      '<details class="adv-opts"><summary>' +
      t("advanced_options") +
      '</summary><div class="adv-opts-body"><div class="install-confirm-option-label">' +
      t("pip_extra_args") +
      '</div><input type="text" class="ep-input" id="installConfirmExtra" placeholder="' +
      esc(t("pip_extra_args_desc")) +
      '" style="width:100%"/></div></details>' +
      "</div>";
    const ac = document.getElementById("modalActions");
    ac.innerHTML = "";
    const b1 = document.createElement("button");
    b1.className = "btn btn-secondary";
    b1.textContent = t("cancel");
    b1.onclick = () => {
      ov.classList.remove("show");
      r(null);
    };
    const b2 = document.createElement("button");
    b2.className = "btn btn-primary";
    b2.textContent = t("install");
    b2.onclick = () => {
      const force =
        document.getElementById("installConfirmForce")?.checked || false;
      const mirror =
        document.getElementById("installConfirmMirror")?.value || "";
      const extra_args = (
        document.getElementById("installConfirmExtra")?.value || ""
      ).trim();
      ov.classList.remove("show");
      r({ force, index_url: mirror, extra_args });
    };
    ac.append(b1, b2);
    ov.classList.add("show");
  });
}

function _isInstallBusy(pkg) {
  var busy = false;
  _installTaskIds.forEach(function (p) {
    if (p === pkg) busy = true;
  });
  return busy;
}

export async function installPkg(pkg) {
  if (!authed) return showLogin();
  // 同包已在安装中：不重复起任务（pip 并发装同包会互相干扰）
  if (_isInstallBusy(pkg)) {
    toast(pkg + ": " + t("installing"), "wr");
    return;
  }
  const opts = await showInstallConfirm(pkg);
  if (!opts) return;
  const body = { packages: [pkg] };
  if (opts.force) body.force = true;
  if (opts.index_url) body.index_url = opts.index_url;
  if (opts.extra_args) body.extra_args = opts.extra_args;
  const d = await api("/api/store/install", {
    method: "POST",
    body: JSON.stringify(body),
  });
  if (d && d.success && d.task_id) {
    _installTaskIds.set(d.task_id, pkg);
    var busyCard = document.querySelector('.store-card[data-package="' + esc(pkg) + '"]');
    if (busyCard) busyCard.classList.add("is-busy");
    toast(t("installing"), "");
  } else {
    toast(t("install_failed"), "er");
  }
}

export function openUploadModal() {
  if (!authed) return showLogin();
  _uploadState = { file: null, token: null, uploaded: false };
  initMirrorSelects();
  const ov = document.getElementById("uploadOv");
  document.getElementById("uploadProgressSection").style.display = "none";
  document.getElementById("uploadProgressFill").style.width = "0%";
  document.getElementById("uploadProgressText").textContent = "0%";
  document.getElementById("uploadFileInfo").textContent = "";
  document.getElementById("uploadInstallBtn").disabled = true;
  document.getElementById("uploadForceInstall").checked = false;
  const ms = document.getElementById("uploadMirrorSelect");
  if (ms) ms.value = "";
  const ex = document.getElementById("uploadExtraArgs");
  if (ex) ex.value = "";
  document.getElementById("uploadDropZone").classList.remove("drag-over");
  ov.classList.add("show");
}

export function closeUploadModal() {
  document.getElementById("uploadOv").classList.remove("show");
}

export function handleUploadDragOver(e) {
  e.preventDefault();
  e.currentTarget.classList.add("drag-over");
}

export function handleUploadDragLeave(e) {
  e.currentTarget.classList.remove("drag-over");
}

export function handleUploadDrop(e) {
  e.preventDefault();
  e.currentTarget.classList.remove("drag-over");
  const file = e.dataTransfer.files[0];
  if (file) processUploadFile(file);
}

export function handleUploadFileSelect(input) {
  const file = input.files && input.files[0];
  if (file) processUploadFile(file);
  input.value = "";
}

export function processUploadFile(file) {
  const ext = file.name.split(".").pop().toLowerCase();
  if (ext !== "whl" && ext !== "zip") {
    toast(t("upload_failed"), "er");
    return;
  }
  if (file.size > 50 * 1024 * 1024) {
    toast(t("upload_file_too_large"), "er");
    return;
  }
  _uploadState.file = file;
  _uploadState.uploaded = false;
  document.getElementById("uploadFileInfo").textContent =
    file.name + " (" + formatFileSize(file.size) + ")";
  doUpload(file);
}

export function formatFileSize(bytes) {
  if (bytes === 0) return "0 B";
  const u = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return (bytes / Math.pow(1024, i)).toFixed(i > 0 ? 1 : 0) + " " + u[i];
}

export function doUpload(file) {
  // 两段式第一阶段：仅上传保存，返回 token；点"开始安装"才真正安装
  const fd = new FormData();
  fd.append("file", file);
  const xhr = new XMLHttpRequest();
  document.getElementById("uploadProgressSection").style.display = "flex";
  document.getElementById("uploadInstallBtn").disabled = true;
  xhr.upload.onprogress = (e) => {
    if (e.lengthComputable) {
      const pct = Math.round((e.loaded / e.total) * 100);
      document.getElementById("uploadProgressFill").style.width = pct + "%";
      document.getElementById("uploadProgressText").textContent = pct + "%";
    }
  };
  xhr.onload = () => {
    try {
      const d = JSON.parse(xhr.responseText);
      if (d && d.success && d.token) {
        _uploadState.token = d.token;
        _uploadState.uploaded = true;
        document.getElementById("uploadProgressFill").style.width = "100%";
        document.getElementById("uploadProgressText").textContent =
          t("upload_complete");
        document.getElementById("uploadInstallBtn").disabled = false;
      } else {
        toast(d?.error || t("upload_failed"), "er");
        closeUploadModal();
      }
    } catch (err) {
      toast(t("upload_failed"), "er");
      closeUploadModal();
    }
  };
  xhr.onerror = () => {
    toast(t("upload_failed"), "er");
    closeUploadModal();
  };
  xhr.open("POST", API + "/api/store/upload");
  xhr.setRequestHeader("Authorization", "Bearer " + localStorage.getItem(TK));
  xhr.send(fd);
}

export async function startUploadInstall() {
  // 两段式第二阶段：此刻才读选项并发起安装
  if (!_uploadState.token) return;
  const body = {
    token: _uploadState.token,
    force: document.getElementById("uploadForceInstall")?.checked || false,
    index_url: document.getElementById("uploadMirrorSelect")?.value || undefined,
    extra_args:
      (document.getElementById("uploadExtraArgs")?.value || "").trim() ||
      undefined,
  };
  const d = await api("/api/store/upload/install", {
    method: "POST",
    body: JSON.stringify(body),
  });
  if (d && d.success && d.task_id) {
    _installTaskIds.set(d.task_id, _uploadState.file?.name || "");
    closeUploadModal();
    toast(t("installing"), "");
  } else {
    toast(t("install_failed") + ": " + (d?.error || ""), "er");
  }
}

export async function openPkgDetail(name, pkg, type) {
  if (!authed) return showLogin();
  initMirrorSelects();
  const ov = document.getElementById("pkgDetailOv");
  document.getElementById("pkgDetailTitle").textContent = name;
  document.getElementById("pkgDetailType").textContent = type;
  document.getElementById("pkgDetailVersion").innerHTML = "";
  document.getElementById("pkgDetailDesc").innerHTML =
    '<p style="color:var(--tx-t)">' + t("pkg_detail_loading") + "</p>";
  document.getElementById("pkgDetailInfoGrid").innerHTML = "";
  document.getElementById("pkgDetailDepsSection").style.display = "none";
  document.getElementById("pkgDetailVersionsSection").style.display = "none";
  document.getElementById("detailForceInstall").checked = false;
  const ms = document.getElementById("detailMirrorSelect");
  if (ms) ms.value = "";
  const dex = document.getElementById("detailExtraArgs");
  if (dex) dex.value = "";
  const vs = document.getElementById("detailVersionSelect");
  vs.innerHTML = '<option value="">' + t("latest_version") + "</option>";
  const ac = document.getElementById("pkgDetailActions");
  ac.innerHTML = "";
  ov.classList.add("show");

  const cacheKey = pkg.toLowerCase();
  let d = _pkgDetailCache[cacheKey];
  if (!d) {
    d = await api(
      "/api/store/package/detail?package=" + encodeURIComponent(pkg),
    );
    if (d && !d.error) _pkgDetailCache[cacheKey] = d;
  }
  if (!d || d.error) {
    document.getElementById("pkgDetailDesc").innerHTML =
      '<p style="color:var(--er-c)">' + t("pkg_detail_failed") + "</p>";
    return;
  }

  let verHtml = "";
  if (d.installed_version)
    verHtml +=
      '<span class="chip chip-ok" style="font-size:11px">v' +
      esc(d.installed_version) +
      " " +
      t("store_version_current") +
      "</span> ";
  if (d.latest_version)
    verHtml +=
      '<span class="chip chip-pr" style="font-size:11px">v' +
      esc(d.latest_version) +
      " " +
      t("store_version_latest") +
      "</span>";
  document.getElementById("pkgDetailVersion").innerHTML = verHtml;

  const descText = d.description || d.summary || "";
  if (descText && typeof marked !== "undefined") {
    document.getElementById("pkgDetailDesc").innerHTML = window.DOMPurify ? DOMPurify.sanitize(marked.parse(descText)) : marked.parse(descText);
  } else if (descText) {
    const cleanDesc = descText.replace(/<[^>]*>/g, "").substring(0, 2000);
    document.getElementById("pkgDetailDesc").innerHTML =
      '<p style="white-space:pre-wrap">' + esc(cleanDesc) + "</p>";
  } else {
    document.getElementById("pkgDetailDesc").innerHTML =
      '<p style="color:var(--tx-t)">-</p>';
  }

  let infoHtml = "";
  if (d.author)
    infoHtml +=
      '<dt style="color:var(--tx-t);font-weight:500">Author</dt><dd style="color:var(--tx-s);margin:0">' +
      esc(d.author) +
      "</dd>";
  if (d.license)
    infoHtml +=
      '<dt style="color:var(--tx-t);font-weight:500">License</dt><dd style="color:var(--tx-s);margin:0">' +
      esc(d.license) +
      "</dd>";
  if (d.home_page)
    infoHtml +=
      '<dt style="color:var(--tx-t);font-weight:500">Homepage</dt><dd style="color:var(--tx-s);margin:0"><a href="' +
      esc(d.home_page) +
      '" target="_blank" style="color:var(--accent)">' +
      esc(d.home_page) +
      "</a></dd>";
  if (infoHtml)
    document.getElementById("pkgDetailInfoGrid").innerHTML = infoHtml;

  const deps = (d.requires_dist || []).filter(
    (dep) => !dep.includes("; extra ==") && !dep.includes(":"),
  );
  if (deps.length) {
    document.getElementById("pkgDetailDepsSection").style.display = "";
    document.getElementById("pkgDetailDeps").innerHTML = deps
      .map(
        (dep) =>
          '<span class="chip" style="margin:2px;font-size:11px;padding:2px 8px">' +
          esc(dep) +
          "</span>",
      )
      .join("");
  }

  const versions = (d.versions || []).slice().sort(function (a, b) {
    return cmpVer(b, a); // 语义版本降序：最新在前
  });
  if (versions.length) {
    document.getElementById("pkgDetailVersionsSection").style.display = "";
    // 版本多时默认只展示最新 8 个，避免几十个 chip 淹没弹层；点击「显示全部」展开
    const verEl = document.getElementById("pkgDetailVersions");
    let showingAll = false;
    const renderVerChips = () => {
      const list = showingAll ? versions : versions.slice(0, 8);
      verEl.innerHTML =
        list
          .map(
            (v) =>
              '<span class="pkg-ver-chip" data-ver="' +
              esc(v) +
              '">' +
              esc(v) +
              "</span>",
          )
          .join("") +
        (versions.length > 8
          ? '<span class="pkg-ver-toggle">' +
            (showingAll
              ? t("show_less")
              : t("show_all_versions").replace("{n}", versions.length)) +
            "</span>"
          : "");
    };
    verEl.onclick = (e) => {
      const chip = e.target.closest(".pkg-ver-chip");
      if (chip) {
        document.getElementById("detailVersionSelect").value = chip.dataset.ver;
        return;
      }
      if (e.target.closest(".pkg-ver-toggle")) {
        showingAll = !showingAll;
        renderVerChips();
      }
    };
    renderVerChips();
    vs.innerHTML =
      '<option value="">' +
      t("latest_version") +
      " (" +
      esc(d.latest_version || "") +
      ")</option>" +
      versions
        .map((v) => '<option value="' + esc(v) + '">' + esc(v) + "</option>")
        .join("");
  }

  ac.innerHTML = "";
  const closeBtn = document.createElement("button");
  closeBtn.className = "btn btn-secondary";
  closeBtn.textContent = t("cancel");
  closeBtn.onclick = () => ov.classList.remove("show");

  const actionBtn = document.createElement("button");
  actionBtn.className = "btn btn-primary";
  if (
    d.installed_version &&
    d.latest_version &&
    cmpVer(d.latest_version, d.installed_version) > 0
  ) {
    actionBtn.textContent = t("pkg_upgrade");
    actionBtn.onclick = () => {
      ov.classList.remove("show");
      doInstallWithOptions(pkg, false, true);
    };
  } else if (!d.installed_version) {
    actionBtn.textContent = t("install");
    actionBtn.onclick = () => {
      ov.classList.remove("show");
      doInstallWithOptions(pkg);
    };
  } else {
    // 同版本已安装：真正的语义是"重新安装"（底层 -‐‐force-reinstall），比"强制安装"更准确
    actionBtn.textContent = t("pkg_reinstall");
    actionBtn.onclick = () => {
      ov.classList.remove("show");
      doInstallWithOptions(pkg, true);
    };
  }
  ac.append(closeBtn, actionBtn);
}

export function closePkgDetail() {
  document.getElementById("pkgDetailOv").classList.remove("show");
}

export async function doInstallWithOptions(pkg, defaultForce, isUpgrade) {
  if (_isInstallBusy(pkg)) {
    toast(pkg + ": " + t("installing"), "wr");
    return;
  }
  const force =
    defaultForce !== undefined
      ? defaultForce
      : document.getElementById("detailForceInstall")?.checked || false;
  const mirror = document.getElementById("detailMirrorSelect")?.value || "";
  const version = document.getElementById("detailVersionSelect")?.value || "";
  const extra = (
    document.getElementById("detailExtraArgs")?.value || ""
  ).trim();
  const pkgSpec = version ? pkg + "==" + version : pkg;
  const body = { packages: [pkgSpec] };
  if (force) body.force = true;
  if (mirror) body.index_url = mirror;
  if (extra) body.extra_args = extra;
  if (isUpgrade) {
    const d = await api("/api/packages/upgrade", {
      method: "POST",
      body: JSON.stringify({
        packages: [pkgSpec],
        index_url: mirror || undefined,
        extra_args: extra || undefined,
      }),
    });
    if (d && d.success && d.task_id) {
      _installTaskIds.set(d.task_id, pkg);
      toast(t("installing"), "");
    } else toast(t("install_failed"), "er");
  } else {
    const d = await api("/api/store/install", {
      method: "POST",
      body: JSON.stringify(body),
    });
    if (d && d.success && d.task_id) {
      _installTaskIds.set(d.task_id, pkg);
      toast(t("installing"), "");
    } else toast(t("install_failed"), "er");
  }
}

export function updateBatchBar() {
  // 多选模式（html.store-selecting）下底栏常驻；非模式严格按勾选数显隐
  const selecting = document.documentElement.classList.contains(
    "store-selecting",
  );
  const checked = document.querySelectorAll(".store-card-check:checked");
  const bar = document.getElementById("storeBatchBar");
  if (!bar) return;
  if (selecting || checked.length > 0) {
    bar.style.display = "flex";
    document.getElementById("storeBatchCount").textContent = t(
      "batch_install_count",
    ).replace("{n}", checked.length);
  } else {
    bar.style.display = "none";
  }
}

// ── 多选模式：点击工具条"多选"进入（复选框浮现），"完成"或再点按钮退出 ──
export function toggleStoreSelecting(force) {
  const on =
    typeof force === "boolean"
      ? force
      : !document.documentElement.classList.contains("store-selecting");
  document.documentElement.classList.toggle("store-selecting", on);
  const btn = document.getElementById("storeSelectBtn");
  if (btn) {
    btn.classList.toggle("btn-primary", on);
    btn.classList.toggle("btn-secondary", !on);
    btn.textContent = t(on ? "store_done" : "store_select");
  }
  if (!on) {
    document
      .querySelectorAll(".store-card-check")
      .forEach((c) => (c.checked = false));
  }
  updateBatchBar();
}

export function toggleStoreSelectAll() {
  const boxes = document.querySelectorAll(".store-card-check");
  const allChecked =
    boxes.length > 0 && Array.from(boxes).every((c) => c.checked);
  boxes.forEach((c) => (c.checked = !allChecked));
  updateBatchBar();
}

export async function batchInstall() {
  if (!authed) return showLogin();
  const checked = document.querySelectorAll(".store-card-check:checked");
  // 已安装且为最新版的包不重复安装
  const pkgs = Array.from(checked)
    .map((c) => c.dataset.pkg)
    .filter(function (p) {
      var it = _storeItems.find(function (x) { return x.package === p; });
      var v = _storeInstalled[p.toLowerCase()] || "";
      return !(v && it && cmpVer(it.version, v) <= 0);
    });
  if (!pkgs.length) {
    toast(t("batch_up_to_date"), "wr");
    return;
  }
  const opts = await showInstallConfirm(pkgs.join(", "), true);
  if (!opts) return;
  const body = { packages: pkgs };
  if (opts.force) body.force = true;
  if (opts.index_url) body.index_url = opts.index_url;
  if (opts.extra_args) body.extra_args = opts.extra_args;
  const d = await api("/api/store/install", {
    method: "POST",
    body: JSON.stringify(body),
  });
  if (d && d.success && d.task_id) {
    _installTaskIds.set(d.task_id, pkgs.join(", "));
    pkgs.forEach(function (p) {
      var bc = document.querySelector('.store-card[data-package="' + esc(p) + '"]');
      if (bc) bc.classList.add("is-busy");
    });
    toast(t("installing"), "");
  } else {
    toast(t("install_failed"), "er");
  }
  document
    .querySelectorAll(".store-card-check")
    .forEach((c) => (c.checked = false));
  updateBatchBar();
}

