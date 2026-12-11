// ErisPulse Dashboard – pages/settings

export function applySettingUiStyle(val) {
  applyUiStyle(val);
  if (typeof syncSettingsUI === "function") syncSettingsUI();
}

export function applySettingFont(id) {
  localStorage.setItem("ep_font", id);
  applyFont(id);
  syncFontCards();
}

export function initFontSelector() {
  var container = document.getElementById("fontSelector");
  if (!container) return;
  container.innerHTML = "";

  // 系统默认卡片
  var sys = document.createElement("div");
  sys.className = "font-card";
  sys.dataset.font = "system";
  sys.onclick = function() { applySettingFont("system"); };
  var sysPreview = document.createElement("div");
  sysPreview.className = "font-card-preview";
  sysPreview.style.fontWeight = "600";
  sysPreview.textContent = "Aa";
  var sysLabel = document.createElement("div");
  sysLabel.className = "font-card-label";
  sysLabel.textContent = t("font_system");
  sys.appendChild(sysPreview);
  sys.appendChild(sysLabel);
  container.appendChild(sys);

  // 用户上传的字体卡片（可删除）
  (window._customFonts || []).forEach(function(f) {
    var card = document.createElement("div");
    card.className = "font-card";
    card.dataset.font = f.url;
    card.onclick = function() { applySettingFont("custom:" + f.url); };
    var preview = document.createElement("div");
    preview.className = "font-card-preview";
    preview.style.fontFamily = '"' + f.name + '"';
    preview.textContent = "Aa";
    var label = document.createElement("div");
    label.className = "font-card-label";
    label.textContent = f.name;
    label.style.fontFamily = '"' + f.name + '"';
    var del = document.createElement("button");
    del.className = "font-card-del";
    del.title = t("font_delete");
    del.textContent = "×";
    del.onclick = function(e) {
      e.stopPropagation();
      _deleteCustomFont(f.url);
    };
    card.appendChild(preview);
    card.appendChild(label);
    card.appendChild(del);
    container.appendChild(card);
  });

  // 上传入口卡片
  var up = document.createElement("div");
  up.className = "font-card font-card-upload";
  up.title = t("font_upload");
  up.onclick = function() {
    document.getElementById("fontUploadInput").click();
  };
  up.textContent = "＋";
  container.appendChild(up);
  syncFontCards();
}

// 上传字体：保存到服务端 → 记入外观 custom_fonts → 应用
export async function _uploadFontFile(input) {
  if (!input.files || !input.files[0]) return;
  var file = input.files[0];
  var fd = new FormData();
  fd.append("file", file);
  var d = await api("/api/fonts/upload", { method: "POST", body: fd });
  if (d && d.success) {
    var entry = { name: file.name.replace(/\.[^.]+$/, ""), url: d.url };
    var list = (window._customFonts || []).slice();
    if (!list.some(function(f) { return f.url === entry.url; })) list.push(entry);
    window._customFonts = list;
    await api("/api/appearance", {
      method: "PUT",
      body: JSON.stringify({ custom_fonts: list }),
    });
    initFontSelector();
    applySettingFont("custom:" + entry.url);
    toast(t("font_uploaded"), "ok");
  } else {
    toast((d && d.error) || t("font_upload_failed"), "er");
  }
  input.value = "";
}

export async function _deleteCustomFont(url) {
  var ok = await confirm2(t("font_delete"), url.split("/").pop());
  if (!ok) return;
  await api("/api/fonts/delete", {
    method: "POST",
    body: JSON.stringify({ url: url }),
  });
  var list = (window._customFonts || []).filter(function(f) {
    return f.url !== url;
  });
  window._customFonts = list;
  await api("/api/appearance", {
    method: "PUT",
    body: JSON.stringify({ custom_fonts: list }),
  });
  if (getFont().replace(/^custom:/, "") === url) applySettingFont("system");
  initFontSelector();
}

export function syncFontCards() {
  var cur = getFont();
  document.querySelectorAll(".font-card").forEach(function(c) {
    c.classList.toggle("active", c.dataset.font === cur);
  });
}

export function applySettingOled(on) {
  localStorage.setItem("ep_oled", on ? "on" : "off");
  applyOled(on);
}

// ════════════════ 背景与透感设置卡（所见即所得） ════════════════

// 平铺开关：仅改变背景铺设方式，透感档位与遮罩不受影响
export function applySettingBgTile(on) {
  setSetting("bg_tile", on ? "1" : "0");
  var img = getSetting("bg_image", "");
  if (img) applyBgImage(img);
  syncBgCardUI();
}

// 透感三档选择器（bgLevelSeg）激活态同步
export function syncBgLevelSeg() {
  var seg = document.getElementById("bgLevelSeg");
  if (!seg) return;
  var cur = getBgTrans();
  seg.querySelectorAll("button").forEach(function (b) {
    b.classList.toggle("active", b.dataset.level === cur);
  });
}

// 背景卡整体回显：预览缩略图 / 平铺开关 / 透感档位 / 效果档 / 自动取色 / 清除按钮 / OLED 提示
export function syncBgCardUI() {
  var img = getSetting("bg_image", "");
  var bgColor = getSetting("bg_color", "");
  var has = !!img;
  var tile = getSetting("bg_tile", "0") === "1";
  var box = document.getElementById("bgPreviewBox");
  var im = document.getElementById("bgPreviewImg");
  var empty = document.getElementById("bgPreviewEmpty");
  if (im) {
    if (has) {
      im.style.backgroundImage = 'url("' + img + '")';
      // 预览与实际铺设方式一致：图案平铺 / 照片封面
      im.style.backgroundRepeat = tile ? "repeat" : "no-repeat";
      im.style.backgroundSize = tile ? "64px auto" : "cover";
    } else {
      im.style.removeProperty("background-image");
      im.style.removeProperty("background-repeat");
      im.style.removeProperty("background-size");
    }
  }
  if (box) {
    box.classList.toggle("has-bg", has);
    // 纯色背景也进预览（WYSIWYG）
    if (!has && bgColor) box.style.background = bgColor;
    else box.style.removeProperty("background");
  }
  if (empty) empty.style.display = has || bgColor ? "none" : "flex";
  var tileEl = document.getElementById("settingsBgTile");
  if (tileEl) tileEl.checked = tile;
  syncBgLevelSeg();
  // 效果档激活态
  var beSeg = document.getElementById("bgEffectSeg");
  if (beSeg) {
    var cur = typeof getBgEffect === "function" ? getBgEffect() : "none";
    beSeg.querySelectorAll("button").forEach(function (b) {
      b.classList.toggle("active", b.dataset.be === cur);
    });
  }
  // 透感档位/效果档仅在有背景图时生效（表面 token 挂在 .bg-image 下）：无图置灰并提示
  var fxUsable = has;
  [document.getElementById("bgLevelSeg"), beSeg].forEach(function (seg) {
    if (!seg) return;
    seg.classList.toggle("is-disabled", !fxUsable);
    seg.querySelectorAll("button").forEach(function (b) { b.disabled = !fxUsable; });
  });
  var fxHint = document.getElementById("bgFxHint");
  if (fxHint) fxHint.style.display = fxUsable ? "none" : "block";
  showBgAutoThemeRow(has);
  var autoChk = document.getElementById("settingsBgAutoTheme");
  if (autoChk) autoChk.checked = bgAutoThemeEnabled();
  var clearBtn = document.getElementById("bgClearBtn");
  // 纯色背景也可"清除"（清除后回到空态）
  if (clearBtn) clearBtn.style.display = has || bgColor ? "inline-flex" : "none";
  // 「我上传的背景」里当前生效的缩略图高亮
  var curBg = getSetting("bg_image", "");
  document.querySelectorAll("#bgUploadGrid .bg-thumb").forEach(function (b) {
    b.classList.toggle("active", !!curBg && b.getAttribute("data-url") === curBg);
  });
  updateOledHint();
}

// OLED + 背景图同时开启时给出提示
export function updateOledHint() {
  var hint = document.getElementById("bgOledHint");
  if (!hint) return;
  var show = !!getSetting("bg_image", "") && getOled();
  hint.style.display = show ? "block" : "none";
}

// 我上传的背景：从 bg_upload 目录读取，支持设为背景与删除
export async function renderBgUploads() {
  var grid = document.getElementById("bgUploadGrid");
  if (!grid) return;
  var block = document.getElementById("bgUploadBlock");
  var d = await api("/api/appearance/uploads");
  var files = (d && d.files) || [];
  grid.innerHTML = "";
  if (!files.length) {
    grid.style.display = "none";
    if (block) block.style.display = "none";
    return;
  }
  grid.style.display = "";
  if (block) block.style.display = "";
  files.forEach(function (f) {
    var wrap = document.createElement("div");
    wrap.className = "bg-upload-item";
    var b = document.createElement("button");
    b.type = "button";
    b.className = "bg-thumb";
    b.setAttribute("data-url", f.url);
    b.style.backgroundImage = 'url("' + f.url + '")';
    b.onclick = function () {
      applyBgImage(f.url);
      syncBgCardUI();
    };
    var del = document.createElement("button");
    del.type = "button";
    del.className = "bg-upload-del";
    del.innerHTML = "&times;";
    del.title = t("settings_bg_upload_delete");
    del.onclick = async function (ev) {
      ev.stopPropagation();
      var ok = await confirm2(t("settings_bg_upload_delete"), f.name);
      if (!ok) return;
      var d2 = await api("/api/appearance/upload/delete", {
        method: "POST",
        body: JSON.stringify({ name: f.name }),
      });
      if (d2 && d2.success) {
        if (getSetting("bg_image", "") === f.url) clearBgFromCard();
        renderBgUploads();
      } else {
        toast((d2 && d2.error) || t("install_failed"), "er");
      }
    };
    wrap.appendChild(b);
    wrap.appendChild(del);
    grid.appendChild(wrap);
  });
}

// 预览卡「清除背景」：移除图片与纯色，保留透感档位偏好
export function clearBgFromCard() {
  resetBg();
  syncBgCardUI();
}

// ── 每卡局部重置（设置卡右上角 ↺）──
export async function resetSettingsGroup(group) {
  var key = "settings_reset_group_" + group;
  var ok = await confirm2(t("settings_card_reset"), t(key));
  if (!ok) return;
  switch (group) {
    case "theme":
      localStorage.removeItem("ep_theme");
      applyTheme("auto");
      localStorage.setItem("ep_ui_style", "eris");
      applyUiStyle("eris");
      break;
    case "bg":
      localStorage.removeItem("ep_setting_bg_tile");
      localStorage.removeItem("ep_setting_bg_trans");
      localStorage.removeItem("ep_setting_bg_effect");
      localStorage.removeItem("ep_setting_bg_auto_theme");
      resetBg();
      applyBgTransClass();
      applyBgEffectClass();
      break;
    case "accent":
      resetAccent();
      break;
    case "density":
      localStorage.removeItem("ep_setting_density");
      applySettingDensity("comfortable");
      localStorage.removeItem("ep_oled");
      applySettingOled(false);
      localStorage.removeItem("ep_anim_style");
      applySettingAnimStyle("mix");
      applySettingMascot(true);
      break;
    case "font":
      localStorage.removeItem("ep_font");
      applyFont("system");
      initFontSelector();
      break;
    case "advanced":
      themepackRemoveAll();
      resetFullCustomTheme();
      localStorage.removeItem("ep_setting_custom_css");
      var cssEl = document.getElementById("epCustomCss");
      if (cssEl) cssEl.textContent = "";
      var ta = document.getElementById("settingsCustomCss");
      if (ta) ta.value = "";
      break;
  }
  syncSettingsUI();
  syncBgCardUI();
  toast(t("settings_reset_group_done"), "ok");
}

export function alert2(title, text) {
  return showModal(title, text, [
    { label: t("ok"), value: true, primary: true },
  ]);
}

export function getSetting(key, def) {
  const v = localStorage.getItem("ep_setting_" + key);
  return v !== null ? v : def;
}

export function setSetting(key, val) {
  localStorage.setItem("ep_setting_" + key, val);
}

export function showSettings() {
  go("settings");
}

export function closeSettings() {}

// ════════════════ 分区导航（索引 + 详情两栏） ════════════════
// 面板懒加载器：进入分区时按需拉取数据
var SETTINGS_SEC_LOADERS = {
  "sec-update": function () { loadFrameworkVersions(); },
  "sec-about": function () { loadAbout(); },
  "sec-security": function () { loadGeneralTab(); },
  "sec-fwbehavior": function () { loadFwBehaviorPane(); },
  "sec-system": function () { loadDefaultMirror(); },
};

function _selectSettingsPane(paneId, remember) {
  var pane = document.querySelector('.settings-pane[data-pane="' + paneId + '"]');
  if (!pane) pane = document.querySelector('.settings-pane[data-pane="sec-appearance"]');
  if (!pane) return;
  paneId = pane.dataset.pane;
  document.querySelectorAll("#settingsDetail .settings-pane").forEach(function (p) {
    p.classList.toggle("active", p === pane);
  });
  // 子面板归属父分区：导航高亮跟随父项
  var navSec = pane.dataset.parent || paneId;
  var activeBtn = null;
  document.querySelectorAll("#settingsNav .settings-nav-item").forEach(function (b) {
    b.classList.toggle("active", b.dataset.sec === navSec);
    if (b.dataset.sec === navSec) activeBtn = b;
  });
  // 移动端 chips 行：激活项滚入可视范围
  if (activeBtn && _settingsMobileMQ.matches) _scrollNavChipIntoView(activeBtn);
  if (remember && !pane.dataset.parent) {
    setSetting("settings_section", paneId);
    // URL 即状态：分区可深链分享
    history.replaceState(null, "", "#s/" + paneId);
  }
  var loader = SETTINGS_SEC_LOADERS[paneId];
  if (loader) loader();
  if (paneId === "sec-update") {
    var el = document.getElementById("settingsUpdateTab");
    if (el) el.classList.remove("show-update");
  }
  syncSettingsSectionUI();
}

// ── 断点形态：桌面 ≥1101px 索引+详情两栏；移动 ≤1100px 顶部 tab（chips 行）+ 常驻详情 ──
var _settingsMobileMQ = window.matchMedia("(max-width: 1100px)");

// 移动端无滑入式二级视图；旧 class 残留会在断点切换时统一清理
function _clearMobileDetailView() {
  var shell = document.getElementById("settingsShell");
  if (shell) shell.classList.remove("show-detail");
}

// chips 行激活项水平滚入可视范围（仅调 scrollLeft，不触发页面纵向滚动）
function _scrollNavChipIntoView(btn) {
  var nav = document.getElementById("settingsNav");
  if (!nav) return;
  var nr = nav.getBoundingClientRect();
  var br = btn.getBoundingClientRect();
  if (br.left < nr.left + 8) nav.scrollLeft += br.left - nr.left - 8;
  else if (br.right > nr.right - 8) nav.scrollLeft += br.right - nr.right + 8;
}

// 用户点击入口（导航项 / 值行）：移动端 tab 等价于桌面选分区，详情面板常驻
export function switchSettingsSection(sec) {
  _selectSettingsPane(sec, true);
  // 仅桌面存在二级视图状态；移动端直接切换分区即可
  if (_settingsMobileMQ.matches) return;
  _clearMobileDetailView();
}

// 断点跨越时清理移动端残留的 show-detail
if (typeof _settingsMobileMQ.addEventListener === "function") {
  _settingsMobileMQ.addEventListener("change", function (e) {
    if (!e.matches) _clearMobileDetailView();
  });
} else if (typeof _settingsMobileMQ.addListener === "function") {
  _settingsMobileMQ.addListener(function (e) {
    if (!e.matches) _clearMobileDetailView();
  });
}

// 返回：子面板回到父分区（顶级分区在两端均由导航/tab 直达，无返回键）
export function settingsGoBack() {
  var pane = document.querySelector(".settings-pane.active");
  var parent = pane && pane.dataset.parent;
  if (parent) {
    _selectSettingsPane(parent, true);
    return;
  }
  _clearMobileDetailView();
}

// 设置索引搜索：全文匹配分区内所有行标题/描述，空分组一并隐藏
export function filterSettingsNav(value) {
  var kw = String(value || "").trim().toLowerCase();
  var hitSecs = {};
  document.querySelectorAll("#settingsDetail .settings-pane").forEach(function (p) {
    var sec = p.dataset.parent || p.dataset.pane;
    if (!kw || p.textContent.toLowerCase().indexOf(kw) !== -1) hitSecs[sec] = 1;
  });
  document.querySelectorAll("#settingsNav .settings-nav-item").forEach(function (b) {
    var hit =
      !kw ||
      !!hitSecs[b.dataset.sec] ||
      b.textContent.toLowerCase().indexOf(kw) !== -1;
    b.style.display = hit ? "" : "none";
  });
  document.querySelectorAll("#settingsNav .settings-nav-group").forEach(function (g) {
    var el = g.nextElementSibling;
    var visible = false;
    while (el && !el.classList.contains("settings-nav-group")) {
      if (el.classList.contains("settings-nav-item") && el.style.display !== "none") {
        visible = true;
        break;
      }
      el = el.nextElementSibling;
    }
    g.style.display = visible ? "" : "none";
  });
}

// 兼容旧 tab 入口（PAGE_REDIRECTS / 活动中心 / 默认起始页均按旧 tab id 调用）
export function switchSettingsTab(tab, btn) {
  var map = {
    "settings-appearance": "sec-appearance",
    "settings-behavior": "sec-interface",
    "settings-interface": "sec-interface",
    "settings-editor": "sec-editor",
    "settings-shortcuts": "sec-shortcuts",
    "settings-general": "sec-language",
    "settings-update": "sec-update",
    "settings-about": "sec-about",
  };
  switchSettingsSection(map[tab] || "sec-appearance");
}

// 分区行条目回显：行内分段选择器与值行副标题
export function syncSettingsSectionUI() {
  var themeSeg = document.getElementById("themeModeSeg");
  if (themeSeg) {
    var th = getTheme();
    themeSeg.querySelectorAll("button").forEach(function (b) {
      b.classList.toggle("active", b.dataset.theme === th);
    });
  }
  var styleSeg = document.getElementById("uiStyleSeg");
  if (styleSeg) {
    var st = getUiStyle();
    styleSeg.querySelectorAll("button").forEach(function (b) {
      b.classList.toggle("active", b.dataset.style === st);
    });
  }
  var accentVal = document.getElementById("accentRowValue");
  if (accentVal) {
    var ac = getSetting("accent_color", "");
    if (ac) accentVal.style.background = ac;
    else accentVal.style.removeProperty("background");
  }
  var bgVal = document.getElementById("bgRowValue");
  if (bgVal) {
    var hasBg = !!getSetting("bg_image", "");
    bgVal.textContent = hasBg ? "" : t("settings_bg_empty");
  }
  var fontVal = document.getElementById("fontRowValue");
  if (fontVal) {
    var fid = getFont();
    var label = t("font_system");
    if (fid && fid !== "system") {
      var hit = (window._customFonts || []).find(function (f) { return fid.replace(/^custom:/, "") === f.url; });
      if (hit) label = hit.name;
      else {
        var pre = FONT_PRESETS.find(function (p) { return p.id === fid; });
        if (pre && pre.name) label = pre.name;
      }
    }
    fontVal.textContent = label;
  }
  // 行内分段控件激活态回显（语言 / 时间格式 / 编辑器缩进·主题·字号）
  var langSeg = document.getElementById("langSeg");
  if (langSeg) {
    langSeg.querySelectorAll("button").forEach(function (b) {
      b.classList.toggle("active", b.dataset.lang === lang);
    });
  }
  var tfSeg = document.getElementById("timeFmtSeg");
  if (tfSeg) {
    tfSeg.querySelectorAll("button").forEach(function (b) {
      b.classList.toggle("active", b.dataset.tf === getTimeFormat());
    });
  }
  var tsSeg = document.getElementById("tabSizeSeg");
  if (tsSeg) {
    tsSeg.querySelectorAll("button").forEach(function (b) {
      b.classList.toggle("active", b.dataset.ts === String(getEditorTabSize()));
    });
  }
  var etSeg = document.getElementById("editorThemeSeg");
  if (etSeg) {
    etSeg.querySelectorAll("button").forEach(function (b) {
      b.classList.toggle("active", b.dataset.et === getEditorTheme());
    });
  }
  var efsSeg = document.getElementById("editorFontSizeSeg");
  if (efsSeg) {
    efsSeg.querySelectorAll("button").forEach(function (b) {
      b.classList.toggle("active", b.dataset.efs === getEditorFontSize());
    });
  }
  // 触屏滚动 / 滚动条档位 / 自动检查更新
  var tssSeg = document.getElementById("touchScrollSeg");
  if (tssSeg) {
    // 默认开启；历史 auto 值按开启回显
    var tsm = localStorage.getItem("ep_touch_scroll") || "on";
    if (tsm === "auto") tsm = "on";
    tssSeg.querySelectorAll("button").forEach(function (b) {
      b.classList.toggle("active", b.dataset.ts === tsm);
    });
  }
  var sbSeg = document.getElementById("scrollbarSeg");
  if (sbSeg) {
    sbSeg.querySelectorAll("button").forEach(function (b) {
      b.classList.toggle("active", b.dataset.sb === getScrollbarMode());
    });
  }
  var acuEl = document.getElementById("settingsAutoCheckUpdates");
  if (acuEl) {
    acuEl.checked = getSetting("auto_check_updates", "1") === "1";
  }
  // 主题子界面：进入时刷新缩略图（iframe 仅在面板可见时渲染）
  if (_themePaneActive()) renderThemeCards();
}

export async function loadSettings() {
  _hookThemePackReady();
  var hashPane = (location.hash.match(/^#s\/([\w-]+)$/) || [])[1];
  _selectSettingsPane(hashPane || getSetting("settings_section", "sec-appearance"), false);
  updateAboutCard();
  syncSettingsUI();
  initAccentSwatches();
  initCustomThemeEditor();
  initFontSelector();
  renderBgUploads();
  syncBgCardUI();
  await loadGlobalAppearance();
}

export async function loadGlobalAppearance() {
  try {
    var d = await api("/api/appearance");
    if (!d || !d.appearance) return;
    var app = d.appearance;
    var scopeEl = document.getElementById("settingsGlobalScope");
    if (scopeEl) scopeEl.checked = !!app._global_enabled;
    window._globalSyncEnabled = !!app._global_enabled;
    // 用户上传的自定义字体清单（先注册 @font-face 再应用字体）
    window._customFonts = Array.isArray(app.custom_fonts) ? app.custom_fonts : [];
    (window._customFonts || []).forEach(function (f) {
      _ensureFontFace(f.name, f.url);
    });
    // 清单就位后重放当前选择：启动时 applyFont 先于本请求执行，
    // custom: 字体在清单为空时会被静默回退为默认字体
    applyFont(getFont());
    if (window._globalSyncEnabled) {
      if (app._device && app._device === _syncDeviceId) {
        // 本机推送的广播回声：跳过应用并解除静音，
        // 打断 "异步尾部写回 → 推送 → 广播 → 应用" 的自激回环
        window._syncMuted = false;
      } else {
        // 其它设备变更：本机静音，应用远端快照（设置 + 字体），并同步开关 UI。
        // 静音窗 2s：覆盖应用器异步尾部（自动取色回写等）的落盘窗口
        window._syncMuted = true;
        if (app.font) {
          localStorage.setItem("ep_font", app.font);
          applyFont(app.font);
        }
        await _applySyncedSettings(app.settings || {});
        applyGlobalAppearanceData(app);
        setTimeout(function () { window._syncMuted = false; }, 2000);
      }
    }
  } catch (e) {
    console.debug("Appearance API unavailable, using local settings");
  }
}

var APPEARANCE_BACKUP_KEY = "ep_appearance_backup";

export async function onSettingsScopeChange(checked) {
  try {
    if (checked) {
      // 开启前快照本地外观，关闭时可恢复到开启前的样子
      try {
        localStorage.setItem(APPEARANCE_BACKUP_KEY, JSON.stringify(collectAppearanceData()));
      } catch (e) {}
    }
    var d = await api("/api/appearance", {
      method: "PUT",
      body: JSON.stringify({ _global_enabled: checked }),
    });
    if (d && d.success) {
      window._globalSyncEnabled = checked;
      if (checked) {
        await loadGlobalAppearance(); // 立即套用全局外观，而非等下次加载
        toast(t("settings_sync_on_applied"), "ok");
      } else {
        _restoreAppearanceBackup();
        toast(t("settings_sync_off_restored"), "ok");
      }
    } else {
      toast(t("save_failed") + ": " + (d?.error || t("unknown_error")), "er");
    }
  } catch (e) {
    toast(t("save_failed"), "er");
  }
}

function _restoreAppearanceBackup() {
  var raw = null;
  try {
    raw = localStorage.getItem(APPEARANCE_BACKUP_KEY);
  } catch (e) {}
  if (!raw) return;
  try {
    applyGlobalAppearanceData(JSON.parse(raw));
  } catch (e) {}
  try {
    localStorage.removeItem(APPEARANCE_BACKUP_KEY);
  } catch (e) {}
}

export function applyDashTitle(title) {
  if (!title) title = "ErisPulse Dashboard";
  setSetting("dash_title", title);
  var el = document.getElementById("appTitle");
  if (el) el.textContent = title;
  document.title = title;
  // 联动：侧边栏头部（移动端抽屉顶部）同步仪表盘标题
  var sbTitle = document.getElementById("sidebarPageTitle");
  if (sbTitle) sbTitle.textContent = title;
}

export function applyGlobalAppearanceData(app) {
  if (app.dash_title) {
    setSetting("dash_title", app.dash_title);
    applyDashTitle(app.dash_title);
  }
  if (app.theme) {
    localStorage.setItem("ep_theme", app.theme);
    applyTheme(app.theme);
    syncSettingsUI();
  }
  if (app.ui_style) {
    applyUiStyle(app.ui_style);
  }
  if (app.font) {
    localStorage.setItem("ep_font", app.font);
    applyFont(app.font);
    syncFontCards();
  }
  if (app.oled !== undefined) {
    localStorage.setItem("ep_oled", app.oled ? "on" : "off");
    applyOled(app.oled);
    var oledEl = document.getElementById("settingsOled");
    if (oledEl) oledEl.checked = app.oled;
  }
  if (app.mascot !== undefined) applySettingMascot(!!app.mascot);
  if (app.bg_color) {
    applyBgColor(app.bg_color);
  }
  // 壁纸只做「有则覆盖」：远端快照缺壁纸不等于要求本机清除（主题与壁纸是两套独立设置）
  if (app.bg_image) {
    setSetting("bg_image", app.bg_image);
    applyBgImage(app.bg_image);
  }
  if (app.bg_tile !== undefined) {
    setSetting("bg_tile", app.bg_tile ? "1" : "0");
  }
  if (app.bg_trans) {
    applySettingBgLevel(app.bg_trans);
  }
  if (app.accent_color) {
    applyAccentColor(app.accent_color);
  }
  if (app.bg_auto_theme !== undefined) {
    localStorage.setItem("ep_setting_bg_auto_theme", app.bg_auto_theme);
    var autoEl = document.getElementById("settingsBgAutoTheme");
    if (autoEl) autoEl.checked = app.bg_auto_theme;
  }
}

export function collectAppearanceData() {
  return {
    dash_title: getSetting("dash_title", "ErisPulse Dashboard"),
    theme: getTheme(),
    ui_style: getUiStyle(),
    font: getFont(),
    oled: getOled(),
    mascot: mascotEnabled(),
    bg_color: getSetting("bg_color", ""),
    bg_image: getSetting("bg_image", ""),
    bg_tile: getSetting("bg_tile", "0") === "1",
    bg_trans: getBgTrans(),
    accent_color: getSetting("accent_color", ""),
    bg_auto_theme: bgAutoThemeEnabled(),
  };
}

export async function uploadGlobalAppearance() {
  var ok = await confirm2(t("settings_upload_global"), t("settings_upload_confirm"));
  if (!ok) return;
  await _pushSyncSnapshot();
  toast(t("settings_upload_global_ok"), "ok");
}

export function _availableNavPages() {
  var out = [];
  var seen = {};
  Array.prototype.forEach.call(
    document.querySelectorAll(".nav-item[data-page]"),
    function (a) {
      var page = a.getAttribute("data-page");
      if (!page || seen[page]) return;
      seen[page] = 1;
      var c = navItemContent(page);
      var pageLabel = (c && c.title) || page;
      out.push({ value: page, label: pageLabel, icon: (c && c.svg) || "", isSub: false });
      // 子 tab 变体（同主页 pin 逻辑；与页面同名的 tab 跳过）
      var tabs = MERGED_PAGE_TABS[page];
      if (tabs) {
        tabs.forEach(function (tabInfo) {
          var tabLabel = t(tabInfo.i18n) || tabInfo.label;
          if (tabLabel === pageLabel) return;
          out.push({
            value: page + ":" + tabInfo.id,
            label: tabLabel,
            icon: (c && c.svg) || "",
            isSub: true,
          });
        });
      }
    },
  );
  return out;
}

// 默认起始页选择器：原生 <select> + EP 组件库自动增强（触发器在容器内，菜单挂 body）。
export function _renderDefaultPagePicker() {
  var host = document.getElementById("defaultPagePicker");
  if (!host) return;
  var cur = getDefaultPage();
  var pages = _availableNavPages();
  var known = pages.some(function (p) {
    return p.value === cur;
  });

  var sel = document.getElementById("defaultPageSelect");
  if (!sel || !sel.isConnected) {
    host.innerHTML = "";
    sel = document.createElement("select");
    sel.id = "defaultPageSelect";
    sel.className = "settings-select ep-select";
    // change 挂既有持久化函数：增强/降级为原生两种形态下均触发同一持久化路径
    sel.addEventListener("change", function () {
      applySettingDefaultPage(sel.value);
    });
    host.appendChild(sel);
  }
  sel.setAttribute("aria-label", t("settings_default_page"));
  // options 同既有数据源：导航页 + 子 tab（“└ ” 标识层级）+ 自定义入口
  var html = pages
    .map(function (p) {
      return (
        '<option value="' +
        esc(p.value) +
        '">' +
        esc((p.isSub ? "\u2514 " : "") + p.label) +
        "</option>"
      );
    })
    .join("");
  html += '<option value="__custom__">' + esc(t("settings_default_custom")) + "</option>";
  // 当前值不在已知页（历史自定义 id）：补一个回显项
  if (!known && cur && cur !== "dashboard") {
    html = '<option value="' + esc(cur) + '">' + esc(cur) + "</option>" + html;
  }
  sel.innerHTML = html;
  sel.value = cur || "dashboard";
  if (sel.selectedIndex === -1) sel.value = "dashboard";
}

export function applySettingDefaultPage(val) {
  if (val === "__custom__") {
    var cur = getDefaultPage();
    prompt2(t("settings_default_custom"), t("settings_default_custom_desc"), cur && cur !== "dashboard" ? cur : "dashboard").then(function (id) {
      if (!id) {
        _renderDefaultPagePicker();
        return;
      }
      setSetting("default_page", id);
      _renderDefaultPagePicker();
    });
    return;
  }
  setSetting("default_page", val);
  _renderDefaultPagePicker();
}

export function getDefaultPage() {
  return getSetting("default_page", "dashboard");
}

export function applyDefaultPageOnLogin() {
  var p = getDefaultPage();
  if (!p || p === "dashboard") return;
  // "page:tab" 形式：先切页再点 tab（nav-item 上没有 tab 后缀，直接查会永远找不到）
  var parts = p.split(":");
  var page = parts[0];
  var tab = parts[1];
  var openTarget = function () {
    go(page);
    if (tab) {
      var tabBtn = document.querySelector('[data-tab="' + tab + '"]');
      if (tabBtn) tabBtn.click();
    }
  };
  // 模块视图异步渲染，轮询等待 nav-item 出现后跳转
  var attempts = 0;
  var timer = setInterval(function () {
    attempts++;
    if (document.querySelector('.nav-item[data-page="' + page + '"]')) {
      clearInterval(timer);
      openTarget();
    } else if (attempts > 30) {
      clearInterval(timer);
      openTarget();
    }
  }, 100);
}

export function applySettingDensity(val) {
  setSetting("density", val);
  document.documentElement.setAttribute("data-density", val);
}

export function getDensity() {
  return getSetting("density", "comfortable");
}

export function applySettingTabSize(val) {
  setSetting("editor_tab_size", val);
  _applyEditorOptions();
  syncSettingsSectionUI();
}

export function applySettingLineWrap(on) {
  setSetting("editor_line_wrap", on ? "1" : "0");
  _applyEditorOptions();
}

export function getEditorTabSize() {
  return parseInt(getSetting("editor_tab_size", "4"), 10) || 4;
}

export function getEditorLineWrap() {
  return getSetting("editor_line_wrap", "1") !== "0";
}

// ── CodeMirror 主题（ep_setting_editor_theme：auto 跟随明暗 / default / dracula）──
// 已 vendor 的主题样式仅 dracula.min.css，选项以实测可用项为准
export function getEditorTheme() {
  var v = getSetting("editor_theme", "auto");
  return v === "dracula" || v === "default" ? v : "auto";
}

export function _editorAutoTheme() {
  return getEffectiveTheme() === "dark" ? "dracula" : "default";
}

// 归纳实例应使用的主题：auto 保留页面侧写入的明暗联动值，显式偏好强制覆盖
function _resolveEditorTheme(current) {
  var pref = getEditorTheme();
  if (pref === "auto") return current || _editorAutoTheme();
  return pref;
}

export function applySettingEditorTheme(v) {
  setSetting("editor_theme", v === "dracula" || v === "default" ? v : "auto");
  _applyEditorOptions();
  syncSettingsSectionUI();
}

// ── 编辑器字号（ep_setting_editor_font_size：s/m/l；m 为默认，等价当前继承字号）──
var EDITOR_FONT_SIZES = { s: "12px", m: "", l: "16px" };

export function getEditorFontSize() {
  var v = getSetting("editor_font_size", "m");
  return EDITOR_FONT_SIZES[v] !== undefined ? v : "m";
}

// 字号经 CSS 变量全局下发（settings.css 统一规则），已打开实例仅 refresh 重排
// 编辑器实例归 files.js / config.js 模块私有，经 window 暴露（见各页创建处）
function _applyEditorFontSize() {
  var px = EDITOR_FONT_SIZES[getEditorFontSize()];
  if (px) document.documentElement.style.setProperty("--ep-cm-font-size", px);
  else document.documentElement.style.removeProperty("--ep-cm-font-size");
  [window._cfgSourceCM, window._fmEditor].forEach(function (cm) {
    if (cm && cm.refresh) cm.refresh();
  });
}

export function applySettingEditorFontSize(v) {
  setSetting("editor_font_size", EDITOR_FONT_SIZES[v] !== undefined ? v : "m");
  _applyEditorFontSize();
  syncSettingsSectionUI();
}

// CodeMirror 实例分散在文件管理器 / 配置源码两处且每次打开重建：
// 在工厂与 setOption 两层注入用户偏好
(function _patchCodeMirrorEditorPrefs() {
  if (typeof CodeMirror === "undefined") {
    // CodeMirror 按需加载：挂回调，由加载器在就位后触发，不主动拉取
    window._epPatchEditorPrefs = _patchCodeMirrorEditorPrefs;
    return;
  }
  if (CodeMirror.__epEditorPrefs) return;
  CodeMirror.__epEditorPrefs = true;
  var _fromTextArea = CodeMirror.fromTextArea;
  CodeMirror.fromTextArea = function () {
    var cm = _fromTextArea.apply(this, arguments);
    try {
      cm.setOption("theme", _resolveEditorTheme(cm.getOption("theme")));
      if (getEditorFontSize() !== "m") cm.refresh();
    } catch (e) {}
    return cm;
  };
  var _setOption = CodeMirror.prototype.setOption;
  CodeMirror.prototype.setOption = function (opt, val) {
    // 用户强制指定主题时，页面侧的明暗联动写入一并改写为偏好值
    if (opt === "theme") val = _resolveEditorTheme(val);
    return _setOption.call(this, opt, val);
  };
})();

export function _applyEditorOptions() {
  var tab = getEditorTabSize(),
    wrap = getEditorLineWrap();
  [window._cfgSourceCM, window._fmEditor].forEach(function (cm) {
    if (!cm) return;
    cm.setOption("tabSize", tab);
    cm.setOption("indentUnit", tab);
    cm.setOption("lineWrapping", wrap);
    cm.setOption("theme", _resolveEditorTheme(cm.getOption("theme")));
  });
  _applyEditorFontSize();
}

export function applySettingCustomCss() {
  var css = document.getElementById("settingsCustomCss")?.value || "";
  setSetting("custom_css", css);
  var style = document.getElementById("epCustomCss");
  if (!style) {
    style = document.createElement("style");
    style.id = "epCustomCss";
    document.head.appendChild(style);
  }
  style.textContent = css;
  toast(t("config_saved"), "ok");
}

export function initCustomCss() {
  var css = getSetting("custom_css", "");
  var el = document.getElementById("settingsCustomCss");
  if (el) el.value = css;
  if (css) {
    var style = document.getElementById("epCustomCss");
    if (!style) {
      style = document.createElement("style");
      style.id = "epCustomCss";
      document.head.appendChild(style);
    }
    style.textContent = css;
  }
}

export function exportAppearancePrefs() {
  var data = {
    version: 1,
    exported: Date.now(),
    theme: getTheme(),
    ui_style: getUiStyle(),
    font: getFont(),
    oled: getOled(),
    mascot: mascotEnabled(),
    bg_color: getSetting("bg_color", ""),
    bg_image: getSetting("bg_image", ""),
    bg_tile: getSetting("bg_tile", "0") === "1",
    bg_trans: getBgTrans(),
    accent_color: getSetting("accent_color", ""),
    bg_auto_theme: bgAutoThemeEnabled(),
    dash_title: getSetting("dash_title", "ErisPulse Dashboard"),
  };
  var blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json",
  });
  var a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "erispulse-appearance.json";
  a.click();
  URL.revokeObjectURL(a.href);
  toast(t("settings_export_ok"), "ok");
}

export function importAppearancePrefs() {
  var input = document.createElement("input");
  input.type = "file";
  input.accept = "application/json";
  input.onchange = function () {
    var f = input.files && input.files[0];
    if (!f) return;
    var reader = new FileReader();
    reader.onload = function (e) {
      try {
        var d = JSON.parse(e.target.result);
        if (d.theme) {
          localStorage.setItem("ep_theme", d.theme);
          applyTheme(d.theme);
        }
        if (d.ui_style) {
          applyUiStyle(d.ui_style);
        }
        if (d.font) {
          localStorage.setItem("ep_font", d.font);
          applyFont(d.font);
        }
        if (d.oled !== undefined) {
          localStorage.setItem("ep_oled", d.oled ? "on" : "off");
          applyOled(d.oled);
        }
        if (d.mascot !== undefined) applySettingMascot(!!d.mascot);
        if (d.bg_color) applyBgColor(d.bg_color);
        if (d.bg_image) {
          setSetting("bg_image", d.bg_image);
          applyBgImage(d.bg_image);
        } else {
          clearBgImage();
        }
        if (d.bg_tile !== undefined) setSetting("bg_tile", d.bg_tile ? "1" : "0");
        if (d.bg_trans) applySettingBgLevel(d.bg_trans);
        if (d.accent_color) applyAccentColor(d.accent_color);
        if (d.bg_auto_theme !== undefined) {
          localStorage.setItem("ep_setting_bg_auto_theme", d.bg_auto_theme);
        }
        if (d.dash_title) applyDashTitle(d.dash_title);
        syncSettingsUI();
        toast(t("settings_import_ok"), "ok");
      } catch (err) {
        toast(t("validation_failed"), "er");
      }
    };
    reader.readAsText(f);
  };
  input.click();
}

export function showShortcutsHelp() {
  var rows =
    '<div class="list-row" style="font-size:13px"><span style="flex:1">' +
    esc(t("kb_focus_search")) +
    '</span><code style="background:var(--bg-s);padding:2px 8px;border-radius:4px;border:1px solid var(--bd)">Ctrl K / /</code></div>' +
    '<div class="list-row" style="font-size:13px"><span style="flex:1">' +
    esc(t("kb_close_modal")) +
    '</span><code style="background:var(--bg-s);padding:2px 8px;border-radius:4px;border:1px solid var(--bd)">Esc</code></div>' +
    '<div class="list-row" style="font-size:13px"><span style="flex:1">' +
    esc(t("kb_show_help")) +
    '</span><code style="background:var(--bg-s);padding:2px 8px;border-radius:4px;border:1px solid var(--bd)">?</code></div>';
  showModal(t("kb_title"), rows, [
    { label: t("ok"), value: true, primary: true },
  ]);
}

document.addEventListener(
  "touchstart",
  function (e) {
    _swipeX = e.changedTouches[0].clientX;
    _swipeT = Date.now();
  },
  { passive: true },
);;

document.addEventListener(
  "touchend",
  function (e) {
    if (window.innerWidth > 768) return;
    var sb = document.getElementById("sidebar");
    if (!sb) return;
    var dx = e.changedTouches[0].clientX - _swipeX;
    var dt = Date.now() - _swipeT;
    if (Math.abs(dx) < 60 || dt > 400) return;
    if (dx > 0 && !sb.classList.contains("open") && _swipeX < 40) {
      toggleSidebar();
    } else if (dx < 0 && sb.classList.contains("open")) {
  closeSidebar();
    }
  },
  { passive: true },
);;

export function syncSettingsUI() {
  // Theme cards (Light / Dark / Auto)
  var curTheme = getTheme();
  document.querySelectorAll(".theme-card").forEach(function(card) {
    card.classList.toggle("active", card.dataset.themeCard === curTheme);
  });
  var oledEl = document.getElementById("settingsOled");
  if (oledEl) oledEl.checked = getOled();
  var mascotEl = document.getElementById("settingsMascot");
  if (mascotEl) mascotEl.checked = mascotEnabled();
  var autoCard = document.querySelector('.theme-card[data-theme-card="auto"]');
  if (autoCard) {
    var eff = getEffectiveTheme();
    var label = autoCard.querySelector(".theme-card-label-sm");
    if (label)
      label.textContent =
        eff === "dark" ? t("theme_auto_dark") : t("theme_auto_light");
  }
  var sbEl = document.getElementById("settingsSidebar");
  if (sbEl) {
    var _sidebarColl = localStorage.getItem("ep_sidebar_collapsed");
    sbEl.checked =
      _sidebarColl === null ? true : _sidebarColl === "true";
  }
  var nsEl = document.getElementById("settingsNodeSelector");
  if (nsEl)
    nsEl.checked = localStorage.getItem("ep_show_node_selector") !== "false";
  var rgEl = document.getElementById("settingsRememberGroups");
  if (rgEl)
    rgEl.checked = localStorage.getItem("ep_remember_groups") !== "false";
  var rfEl = document.getElementById("settingsRefresh");
  if (rfEl) rfEl.value = getSetting("refresh_interval", "5000");
  var elEl = document.getElementById("settingsEventLimit");
  if (elEl) elEl.value = getSetting("event_limit", "100") || "100";
  var animEl = document.getElementById("settingsAnimStyle");
  if (animEl) animEl.value = getAnimStyle();
  var dtEl = document.getElementById("settingsDashTitle");
  if (dtEl) dtEl.value = getSetting("dash_title", "ErisPulse Dashboard");
  // Apply saved accent color to CSS variables (not just sync UI)
  var savedAccent = getSetting("accent_color", "");
  if (savedAccent) applyAccentColor(savedAccent);
  else syncAccentUI("#4fa6de");
  var bgInput = document.getElementById("settingsBg");
  if (bgInput) bgInput.value = getSetting("bg_color", "") || "#f4f7fb";
  // 背景与透感卡整体回显（预览/平铺/档位/自动取色/OLED 提示）
  syncBgCardUI();
  // 偏好设置回显
  _renderDefaultPagePicker();
  // 主题回显（外观行值 / 操作区 / 缩略图）
  syncThemePackUI();
  var dnEl = document.getElementById("settingsDensity");
  if (dnEl) dnEl.value = getDensity();
  var lwEl = document.getElementById("settingsLineWrap");
  if (lwEl) lwEl.checked = getEditorLineWrap();
  // 行内分段控件（语言/时间格式/编辑器缩进·主题·字号）的激活态统一在 syncSettingsSectionUI 回显
  // 桌面通知：开关状态 + 权限被拒/能力缺失时置灰
  var ntEl = document.getElementById("settingsDesktopNotify");
  if (ntEl) {
    ntEl.checked = getDesktopNotify();
    ntEl.disabled = _desktopNotifyBlocked();
  }
  var nvEl = document.getElementById("notifyRowValue");
  if (nvEl) nvEl.textContent = _notifyStateText();
  var ccEl = document.getElementById("settingsCustomCss");
  if (ccEl) ccEl.value = getSetting("custom_css", "");
  var pmEl = document.getElementById("settingsPrivacyMode");
  if (pmEl) pmEl.checked = getPrivacyMode();
  var evDenEl = document.getElementById("settingsEventDensity");
  if (evDenEl) evDenEl.value = getEventDensity();
  var atEl = document.getElementById("settingsEventAutoTop");
  if (atEl) atEl.checked = getEventAutoTop();
  document.body.classList.toggle("privacy-on", getPrivacyMode());
  // 分区行条目（分段选择器/值行副标题）随设置变化同步
  syncSettingsSectionUI();
}

export function applySettingTheme(theme) {
  if (theme !== "light" && theme !== "dark" && theme !== "auto") return;
  localStorage.setItem("ep_theme", theme);
  applyTheme(theme);
  syncSettingsUI();
}

export function applySettingLang(v) {
  // 归一化：zh-CN/zh_CN/zh-Hans 等变体收敛到字典键；非法值保持当前语言，
  // 防止把非法语言码写进 ep_lang（会导致整站显示原始 i18n key、语言分段无高亮）
  var norm = typeof normalizeLang === "function" ? normalizeLang(v) : "";
  if (!norm) return;
  lang = norm;
  localStorage.setItem("ep_lang", lang);
  applyI18n();
  // 行内语言分段激活态随语言切换回显
  syncSettingsSectionUI();
  loadAll();
}

export async function syncFrameworkLang() {
  const d = await api("/api/i18n/language", {
    method: "POST",
    body: JSON.stringify({ lang: lang }),
  });
  if (d && d.success) {
    toast(t("settings_sync_framework_done"), "ok");
  } else {
    toast(d?.error || t("settings_sync_framework_fail"), "er");
  }
}

export function applySettingSidebar(collapsed) {
  localStorage.setItem("ep_sidebar_collapsed", collapsed);
  syncSidebarCollapse();
}

export function applySettingRefresh(val) {
  setSetting("refresh_interval", val);
  restartRefreshTimer();
}

export function applySettingEventLimit(val) {
  setSetting("event_limit", val);
}

export function applyPrivacyMode(on) {
  setSetting("privacy_mode", on ? "1" : "0");
  document.body.classList.toggle("privacy-on", on);
  refreshEventViews();
  syncSettingsUI();
}

export function getEventDensity() {
  return getSetting("event_density", "comfy");
}

// ── 时间显示格式（getTimeFormat/formatTime 定义在 core/state.js）──
export function applySettingTimeFormat(v) {
  setSetting("time_format", v === "12" ? "12" : "24");
  // 已渲染的时间戳随事件流重绘即时生效；日志/审计在下次加载时应用
  refreshEventViews();
  syncSettingsUI();
}

export function applySettingEventDensity(val) {
  setSetting("event_density", val === "compact" ? "compact" : "comfy");
  refreshEventViews();
  syncSettingsUI();
}

export function getEventAutoTop() {
  return getSetting("event_auto_top", "1") !== "0";
}

export function applySettingEventAutoTop(on) {
  setSetting("event_auto_top", on ? "1" : "0");
}

// ════════════════ 桌面通知（页面隐藏时经系统通知提示关键 WS 消息） ════════════════

export function getDesktopNotify() {
  return getSetting("desktop_notify", "0") === "1";
}

// 权限不可用/被拒时开关置灰：能力缺失或 Notification.permission === "denied"
export function _desktopNotifyBlocked() {
  return (
    typeof Notification === "undefined" || Notification.permission === "denied"
  );
}

export function applySettingDesktopNotify(on) {
  if (!on) {
    setSetting("desktop_notify", "0");
    syncSettingsUI();
    return;
  }
  if (typeof Notification === "undefined") {
    toast(t("settings_notify_unsupported"), "er");
    syncSettingsUI();
    return;
  }
  if (Notification.permission === "denied") {
    toast(t("settings_notify_denied"), "er");
    syncSettingsUI();
    return;
  }
  setSetting("desktop_notify", "1");
  if (Notification.permission === "default") {
    Notification.requestPermission().then(function (p) {
      if (p !== "granted") {
        // 授权被拒：回落关闭
        setSetting("desktop_notify", "0");
        toast(t("settings_notify_denied"), "er");
      } else {
        toast(t("settings_notify_enabled"), "ok");
      }
      syncSettingsUI();
    });
  }
  syncSettingsUI();
}

// 行内状态副标题：描述文案 / 已开启 / 权限被拒
function _notifyStateText() {
  if (_desktopNotifyBlocked()) return t("settings_notify_denied");
  if (getDesktopNotify()) return t("settings_notify_enabled");
  return t("settings_notify_desc");
}

var _notifyLastTs = 0;
var _notifySuppressed = 0;

// 关键消息筛选：事件流消息节流聚合，安装/模块变更即时提示
function _maybeDesktopNotify(type, raw) {
  if (!getDesktopNotify()) return;
  if (!document.hidden) return;
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  var m = null;
  try {
    m = JSON.parse(raw);
  } catch (e) {
    return;
  }
  if (!m || typeof m !== "object") return;
  var title = document.title || "ErisPulse Dashboard";
  var body = "";
  if (type === "event") {
    // 高频流节流：10s 窗口内仅提示一次，其余折算进条数
    var now = Date.now();
    if (now - _notifyLastTs < 10000) {
      _notifySuppressed++;
      return;
    }
    _notifyLastTs = now;
    var d = m.data || {};
    body =
      t(d.type || "meta") +
      " · " +
      String(d.alt_message || d.detail_type || "-") +
      (d.platform ? " · " + d.platform : "");
    if (_notifySuppressed > 0) {
      body += " (+" + _notifySuppressed + ")";
      _notifySuppressed = 0;
    }
  } else if (type === "install_progress" && (m.status === "success" || m.status === "error")) {
    body =
      (m.packages || []).join(", ") +
      " · " +
      (m.status === "success" ? t("install_success") : t("install_failed"));
  } else if (type === "module_changed" && m.data && m.data.action === "installed") {
    body = m.data.name + " · " + t("module_loaded_dynamic");
  } else {
    return;
  }
  try {
    var n = new Notification(title, { body: body, tag: "ep-dashboard" });
    n.onclick = function () {
      // 点击通知聚焦窗口
      try {
        window.focus();
      } catch (e) {}
      n.close();
    };
  } catch (e) {}
}

// WS 帧统一经 wsLogPush 上报（先于各消息分支处理），在此单点挂钩即可覆盖全部消息；
// main.js 在模块求值后才把各导出挂到 window，故推迟到 DOMContentLoaded 再包一层
function _installDesktopNotifyHook() {
  if (window.__epNotifyHooked) return;
  window.__epNotifyHooked = true;
  var orig = window.wsLogPush;
  if (typeof orig !== "function") return;
  window.wsLogPush = function (type, raw) {
    try {
      _maybeDesktopNotify(type, raw);
    } catch (e) {}
    return orig.apply(this, arguments);
  };
}
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", _installDesktopNotifyHook);
} else {
  _installDesktopNotifyHook();
}

export function resetAppearanceSettings() {
  confirm2(
    t("settings_reset_appearance"),
    t("settings_reset_appearance_desc") + "？",
  ).then(function (ok) {
    if (!ok) return;
    [
      "ep_theme",
      "ep_oled",
      "ep_font",
      "ep_ui_style",
      "ep_anim_style",
      "ep_setting_accent_color",
      "ep_setting_bg_color",
      "ep_setting_bg_image",
      "ep_setting_bg_tile",
      "ep_setting_bg_trans",
      "ep_setting_bg_auto_theme",
      "ep_setting_custom_css",
      "ep_setting_density",
    ].forEach(function (k) {
      localStorage.removeItem(k);
    });
    location.reload();
  });
}

export function resetAllSettings() {
  confirm2(
    t("settings_reset_all"),
    t("settings_reset_all_desc") + "？",
  ).then(function (ok) {
    if (!ok) return;
    var keep = {};
    var keepKeys = ["ep_lang", TK];
    keepKeys.forEach(function (k) {
      try {
        keep[k] = localStorage.getItem(k);
      } catch (e) {}
    });
    try {
      localStorage.clear();
    } catch (e) {}
    keepKeys.forEach(function (k) {
      if (keep[k] !== undefined && keep[k] !== null)
        try {
          localStorage.setItem(k, keep[k]);
        } catch (e) {}
    });
    location.reload();
  });
}

export function applySettingNodeSelector(show) {
  localStorage.setItem("ep_show_node_selector", show);
  // 重新应用显隐逻辑
  updateNodeSelectorVisibility();
}

export function getAnimStyle() {
  return localStorage.getItem("ep_anim_style") || "mix";
}

export function applyAnimStyle(style) {
  document.documentElement.setAttribute("data-anim", style);
}

export function applySettingAnimStyle(val) {
  localStorage.setItem("ep_anim_style", val);
  applyAnimStyle(val);
}

// 看板娘表情总开关：默认开启；关闭后界面回到正式样式（线性图标 / 字标）
export function applySettingMascot(on) {
  setSetting("mascot", on ? "on" : "off");
  applyMascot(on);
  // 顶栏状态位是看板娘动图还是正式图标，在创建时就定了，切换后重建
  if (typeof rebuildHeaderStatusIcon === "function") rebuildHeaderStatusIcon();
  var el = document.getElementById("settingsMascot");
  if (el) el.checked = on;
}

// 滚动条显隐档位：always / hover / hidden（默认 hidden，滚动时才浮现的细条不占空间）
export function getScrollbarMode() {
  var v = localStorage.getItem("ep_scrollbar");
  return v === "always" || v === "hover" ? v : "hidden";
}

// 默认 PyPI 镜像源：读后端配置回填下拉（安装/更新未显式选源时后端回落此值）
export async function loadDefaultMirror() {
  try {
    const d = await api("/api/config");
    const mirror =
      (d && d.config && d.config.ErisPulse_Dashboard &&
        d.config.ErisPulse_Dashboard.default_mirror) ||
      "";
    const el = document.getElementById("settingsDefaultMirror");
    if (el) el.value = mirror;
  } catch (e) {}
}

export async function applySettingDefaultMirror(v) {
  try { sessionStorage.setItem("ep_dm_dirty", "1"); } catch (e) {}
  const d = await api("/api/config", {
    method: "PUT",
    body: JSON.stringify({
      key: "ErisPulse_Dashboard.default_mirror",
      value: v || "",
    }),
  });
  if (d && d.success) toast(t("settings_default_mirror_done"), "ok");
  else toast(t("restart_failed"), "er");
}

export function applyScrollbarMode(mode) {
  if (mode !== "always" && mode !== "hover") mode = "hidden";
  document.documentElement.setAttribute("data-scrollbar", mode);
}

export function applySettingScrollbar(mode) {
  localStorage.setItem("ep_scrollbar", mode);
  applyScrollbarMode(mode);
  syncSettingsUI();
}

// 触屏拖拽滚动：默认开启，off 恢复原生拖选
export function applySettingTouchScroll(val) {
  localStorage.setItem("ep_touch_scroll", val);
  // 翻译逻辑按次按下实时读档，切档只需立即同步 user-select 锁
  if (typeof applyTouchScrollMode === "function") applyTouchScrollMode();
  syncSettingsUI();
}

// 自动检查更新（框架 + 包，含启动延迟检查与徽标）
export function applySettingAutoCheckUpdates(on) {
  setSetting("auto_check_updates", on ? "1" : "0");
  syncSettingsUI();
  if (!on) {
    // 关闭即清提示；缓存也一并清掉
    var nav = document.querySelector('.nav-item[data-page="packages"]');
    if (nav) nav.classList.remove("show-update");
    removeTask("pkg-update-available");
    try {
      localStorage.removeItem("ep_pkg_updates_cache");
    } catch (e) {}
  } else {
    // 打开后 3s 内静默补一次检查
    setTimeout(function () {
      checkFwUpdateBadge();
      checkPkgUpdateBadge();
    }, 3000);
  }
}

export async function exportBackup() {
  if (!authed) {
    showLogin();
    return false;
  }
  // 全表导出可能要几秒，先给个反馈
  toast(t("backup_exporting"));
  const d = await api("/api/backup/export");
  if (!d || d.error) {
    toast(t("backup_failed"), "er");
    return false;
  }
  const blob = new Blob([JSON.stringify(d, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  a.download = "erispulse-backup-" + ts + ".json";
  a.click();
  URL.revokeObjectURL(url);
  toast(
    t("backup_export_success") +
      " (" +
      t("backup_result_summary")
        .replace("{config}", d.config ? Object.keys(d.config).length : 0)
        .replace("{storage}", d.storage ? Object.keys(d.storage).length : 0)
        .replace("{tables}", (d.tables || []).length) +
      ")",
    "ok",
  );
  return true;
}

// 导入结果：全部成功只弹一条；有表失败时逐表列出来
function showBackupResult(result) {
  const tables = result.tables || [];
  const summary =
    t("import_success") +
    " (" +
    t("backup_result_summary")
      .replace("{config}", result.config_restored || 0)
      .replace("{storage}", result.storage_restored || 0)
      .replace("{tables}", tables.length) +
    ")";
  if (result.success) {
    toast(summary, "ok");
    return;
  }
  // 表全部成功却没成功，只能是 KV 写入失败（服务端只在表全部成功时才写配置与 KV 的回执）
  const failed = tables.some((table) => !table.ok);
  alert2(
    failed ? t("backup_tables_failed") : t("import_failed"),
    esc(summary) +
      "<br><br>" +
      (tables.length
        ? tables
            .map((table) =>
              table.ok
                ? esc(table.name) + " — " + table.rows
                : esc(
                    t("backup_table_failed")
                      .replace("{table}", table.name)
                      .replace("{error}", table.error || ""),
                  ),
            )
            .join("<br>")
        : esc(t("backup_storage_failed"))),
  );
}

export async function importBackup(input) {
  if (!authed) return showLogin();
  const file = input.files && input.files[0];
  if (!file) return;
  const ok = await confirm2(t("backup_import"), t("backup_import_confirm"));
  if (!ok) {
    input.value = "";
    return;
  }
  input.value = "";
  try {
    await _importBackupData(JSON.parse(await file.text()));
  } catch (e) {
    toast(t("import_failed") + ": " + e.message, "er");
  }
}

// 备份数据 → 导入接口（上传文件与自动备份的恢复共用）
async function _importBackupData(data) {
  let result = await api("/api/backup/import", {
    method: "POST",
    body: JSON.stringify(data),
  });
  // 目标表已有数据时服务端已中止（配置与 KV 都还没动）：问清楚才清空重导
  if (result && result.error === "tables_not_empty") {
    const yes = await confirm2(
      t("backup_overwrite_title"),
      t("backup_overwrite_text").replace(
        "{tables}",
        esc((result.tables || []).join(", ")),
      ),
    );
    if (!yes) return;
    result = await api("/api/backup/import?overwrite=true", {
      method: "POST",
      body: JSON.stringify(data),
    });
  }
  if (result && result.success !== undefined) {
    showBackupResult(result);
    loadConfig();
    loadFrameworkConfig();
  } else {
    toast(t("import_failed") + ": " + (result?.error || ""), "er");
  }
}

// ════════════════ 自动备份（配置与存储定时落盘；备份卡可下载 / 恢复 / 删除） ════════════════
var _autoBackupHooked = false;

export async function loadAutoBackup() {
  if (!authed) return;
  const box = document.getElementById("autoBackupFiles");
  if (box && !_autoBackupHooked) {
    _autoBackupHooked = true;
    box.addEventListener("click", function (ev) {
      const btn = ev.target.closest ? ev.target.closest("[data-ab]") : null;
      if (!btn) return;
      const name = btn.closest(".auto-backup-file").getAttribute("data-name");
      const act = btn.getAttribute("data-ab");
      if (act === "download") downloadAutoBackup(name);
      else if (act === "restore") restoreAutoBackup(name);
      else if (act === "delete") deleteAutoBackup(name);
    });
  }
  const st = await api("/api/backup/auto");
  if (!st || st.error) return;
  // 引导卡的可选步骤（开启自动备份）据此判定完成
  window._autoBackupState = st;
  _applyAutoBackupState(st, false);
}

function _applyAutoBackupState(st, dirty) {
  const inputs = { autoBackupInterval: st.interval_hours, autoBackupKeep: st.keep };
  Object.keys(inputs).forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.value = inputs[id];
  });
  const en = document.getElementById("autoBackupEnabled");
  if (en) en.checked = !!st.enabled;
  const dir = document.getElementById("autoBackupDir");
  if (dir) dir.textContent = st.dir || "-";
  _renderAutoBackupStatus(st);
  _renderAutoBackupFiles(st.files);
  autoBackupDirty(dirty);
}

function _renderAutoBackupStatus(st) {
  const el = document.getElementById("autoBackupStatus");
  if (!el) return;
  if (st.last_error) {
    el.textContent = t("auto_backup_failed") + " " + st.last_error;
    el.classList.add("is-error");
    return;
  }
  el.classList.remove("is-error");
  const last = st.last_backup || (st.files && st.files[0] && st.files[0].mtime);
  el.textContent =
    t("auto_backup_last") +
    " " +
    (last ? new Date(last * 1000).toLocaleString() : t("auto_backup_never"));
}

function _fmtBackupSize(bytes) {
  if (bytes == null) return "-";
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / 1024 / 1024).toFixed(1) + " MB";
}

function _renderAutoBackupFiles(files) {
  const box = document.getElementById("autoBackupFiles");
  if (!box) return;
  files = files || [];
  if (!files.length) {
    box.innerHTML = '<div class="auto-backup-empty">' + esc(t("auto_backup_empty")) + "</div>";
    return;
  }
  box.innerHTML = files
    .map(function (f) {
      const name = esc(f.name);
      return (
        '<div class="auto-backup-file" data-name="' + name + '">' +
        '<span class="auto-backup-file-name" title="' + name + '">' + name + "</span>" +
        '<span class="auto-backup-file-meta">' + _fmtBackupSize(f.size) + " · " +
        new Date(f.mtime * 1000).toLocaleString() + "</span>" +
        '<span class="auto-backup-file-actions">' +
        '<button class="btn btn-secondary btn-xs" data-ab="download">' + esc(t("download")) + "</button>" +
        '<button class="btn btn-secondary btn-xs" data-ab="restore">' + esc(t("auto_backup_restore")) + "</button>" +
        '<button class="btn btn-secondary btn-xs" data-ab="delete">' + esc(t("delete")) + "</button>" +
        "</span></div>"
      );
    })
    .join("");
}

// 有未保存改动时才可点保存
export function autoBackupDirty(dirty = true) {
  const btn = document.getElementById("autoBackupSaveBtn");
  if (btn) btn.disabled = !dirty;
}

export async function saveAutoBackupSettings() {
  if (!authed) return showLogin();
  const d = await api("/api/backup/auto", {
    method: "POST",
    body: JSON.stringify({
      enabled: document.getElementById("autoBackupEnabled").checked,
      interval_hours: parseInt(document.getElementById("autoBackupInterval").value, 10),
      keep: parseInt(document.getElementById("autoBackupKeep").value, 10),
    }),
  });
  if (d && d.success) {
    _applyAutoBackupState(d, false);
    toast(t("config_saved"), "ok");
  } else {
    toast(t("backup_failed") + ": " + (d?.error || ""), "er");
  }
}

export async function runAutoBackupNow() {
  if (!authed) return showLogin();
  toast(t("backup_exporting"));
  const d = await api("/api/backup/auto/run", { method: "POST" });
  if (d && d.success) {
    _applyAutoBackupState(d, false);
    toast(t("auto_backup_done") + " · " + d.name, "ok");
  } else {
    toast(t("backup_failed") + ": " + (d?.error || ""), "er");
  }
}

async function _fetchAutoBackup(name) {
  const data = await api("/api/backup/auto/file?name=" + encodeURIComponent(name));
  if (!data || data.error) toast(t("backup_failed"), "er");
  return data && !data.error ? data : null;
}

export async function downloadAutoBackup(name) {
  if (!authed) return showLogin();
  const data = await _fetchAutoBackup(name);
  if (!data) return;
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

// 恢复：与上传导入走同一流程（含「目标表非空」二次确认）
export async function restoreAutoBackup(name) {
  if (!authed) return showLogin();
  const ok = await confirm2(
    t("auto_backup_restore"),
    t("auto_backup_restore_confirm") + "<br><br><strong>" + esc(name) + "</strong>",
  );
  if (!ok) return;
  const data = await _fetchAutoBackup(name);
  if (!data) return;
  try {
    await _importBackupData(data);
  } catch (e) {
    toast(t("import_failed") + ": " + e.message, "er");
  }
}

export async function deleteAutoBackup(name) {
  if (!authed) return showLogin();
  const ok = await confirm2(t("auto_backup_delete"), esc(name));
  if (!ok) return;
  const d = await api("/api/backup/auto/delete", {
    method: "POST",
    body: JSON.stringify({ name }),
  });
  if (d && d.success) {
    _applyAutoBackupState(d, false);
    toast(t("delete_success"), "ok");
  } else {
    toast(t("backup_failed") + ": " + (d?.error || ""), "er");
  }
}

// ════════════════ 全局同步（一开全开，全量同步）════════════════
// 同步范围：外观 + 行为 + 语言 + 布局（下列 localStorage 键）
var SYNC_LOCAL_KEYS = [
  "ep_theme", "ep_oled", "ep_font", "ep_lang", "ep_anim_style", "ep_ui_style",
  "ep_home_pins", "ep_nav_group_states", "ep_sidebar_collapsed",
  "ep_show_node_selector", "ep_remember_groups",
  "ep_setting_dash_title", "ep_setting_bg_color", "ep_setting_bg_image",
  "ep_setting_bg_tile", "ep_setting_bg_trans",
  "ep_setting_accent_color", "ep_setting_bg_auto_theme", "ep_setting_custom_css",
  "ep_setting_privacy_mode", "ep_setting_density", "ep_setting_default_page",
  "ep_setting_editor_tab_size", "ep_setting_editor_line_wrap",
  "ep_setting_editor_theme", "ep_setting_editor_font_size",
  "ep_setting_time_format", "ep_setting_desktop_notify",
  "ep_setting_refresh_interval", "ep_setting_event_limit",
  "ep_setting_event_density", "ep_setting_event_auto_top",
];
var _syncPushTimer = null;
// 本机同步会话标识：随快照上行，广播回声按此跳过——打断 push→broadcast→apply→push 回环
var _syncDeviceId =
  Math.random().toString(36).slice(2) + Date.now().toString(36);

export function _globalSyncEnabled() {
  return !!window._globalSyncEnabled;
}

// 同步快照推送（同步开启时，任意同步设置变更 → 推送 → 广播到全部设备）
export async function _pushSyncSnapshot() {
  if (!_globalSyncEnabled() || !authed) return;
  var settings = {};
  SYNC_LOCAL_KEYS.forEach(function (k) {
    settings[k] = localStorage.getItem(k) || "";
  });
  var payload = {
    _global_enabled: true,
    _device: _syncDeviceId,
    settings: settings,
    custom_fonts: window._customFonts || [],
    font: getFont(),
  };
  await api("/api/appearance", { method: "PUT", body: JSON.stringify(payload) });
}

// 拦截同步键的写入（同步开启时自动推送；应用远端快照期间静音）
var _origSetItem = Storage.prototype.setItem;
Storage.prototype.setItem = function (k, v) {
  _origSetItem.call(this, k, v);
  try {
    if (
      window._globalSyncEnabled &&
      !window._syncMuted &&
      typeof k === "string" &&
      (k.indexOf("ep_setting_") === 0 || SYNC_LOCAL_KEYS.indexOf(k) !== -1)
    ) {
      if (_syncPushTimer) clearTimeout(_syncPushTimer);
      _syncPushTimer = setTimeout(_pushSyncSnapshot, 2000);
    }
  } catch (e) {}
};

// 同步键 → 应用函数（收到广播/快照后恢复到本机）
var SYNC_APPLIERS = {
  ep_theme: function (v) { applyTheme(v); },
  ep_oled: function (v) { applyOled(v === "on"); },
  ep_font: function (v) { applyFont(v); },
  ep_lang: function (v) { applySettingLang(v); },
  ep_anim_style: function (v) { applyAnimStyle(v); },
  ep_ui_style: function (v) { applyUiStyle(v); },
  ep_home_pins: function () { renderHomePins(); },
  ep_nav_group_states: function () { restoreNavGroupStates(); },
  ep_sidebar_collapsed: function () {
    syncSidebarCollapse();
  },
  ep_show_node_selector: function () { updateNodeSelectorVisibility(); },
  ep_remember_groups: function () { restoreNavGroupStates(); },
  ep_setting_dash_title: function (v) { applyDashTitle(v); },
  ep_setting_bg_color: function (v) { applyBgColor(v); },
  ep_setting_bg_image: function (v) { v ? applyBgImage(v) : clearBgImage(); },
  ep_setting_bg_tile: function (v) { applySettingBgTile(v === "1"); },
  ep_setting_bg_trans: function (v) { applySettingBgLevel(v); },
  ep_setting_accent_color: function (v) { applyAccentColor(v); },
  ep_setting_bg_auto_theme: function (v) {
    localStorage.setItem("ep_setting_bg_auto_theme", v);
    onThemeChanged();
  },
  ep_setting_custom_css: function (v) {
    // 远端应用：直接注入同步值，静默——不读 textarea、不 toast
    var style = document.getElementById("epCustomCss");
    if (!style) {
      style = document.createElement("style");
      style.id = "epCustomCss";
      document.head.appendChild(style);
    }
    style.textContent = v || "";
  },
  ep_setting_privacy_mode: function (v) { applyPrivacyMode(v === "1"); },
  ep_setting_density: function (v) { applySettingDensity(v); },
  ep_setting_default_page: function (v) { setSetting("default_page", v); },
  ep_setting_editor_tab_size: function (v) { applySettingTabSize(parseInt(v, 10) || 4); },
  ep_setting_editor_line_wrap: function (v) { applySettingLineWrap(v === "1"); },
  ep_setting_editor_theme: function (v) { applySettingEditorTheme(v); },
  ep_setting_editor_font_size: function (v) { applySettingEditorFontSize(v); },
  ep_setting_time_format: function (v) { applySettingTimeFormat(v); },
  // 通知权限是浏览器级每设备状态，不随同步开关翻转，仅回写本地偏好
  ep_setting_desktop_notify: function (v) { setSetting("desktop_notify", v === "1" ? "1" : "0"); syncSettingsUI(); },
  ep_setting_refresh_interval: function (v) { applySettingRefresh(v); },
  ep_setting_event_limit: function (v) { applySettingEventLimit(v); },
  ep_setting_event_density: function (v) { applySettingEventDensity(v); },
  ep_setting_event_auto_top: function (v) { applySettingEventAutoTop(v === "1"); },
};

// 应用远端设置快照（静音本机推送
export async function _applySyncedSettings(st) {
  window._syncMuted = true;
  try {
    Object.keys(st).forEach(function (k) {
      // 远端壁纸为空时不落盘也不清除：快照来自未设壁纸的设备 / 刷新后的自己，都会带空值
      if (k === "ep_setting_bg_image" && !st[k]) return;
      localStorage.setItem(k, st[k]);
      var fn = SYNC_APPLIERS[k];
      if (fn) {
        try { fn(st[k]); } catch (e) {}
      }
    });
    syncSettingsUI();
  } finally {
    setTimeout(function () { window._syncMuted = false; }, 800);
  }
}

// ── 背景：图片链接自定义 ──
export async function applyBgImageUrl() {
  var url = await prompt2(
    t("bg_custom_url"),
    "https://example.com/bg.jpg",
    getSetting("bg_image", "").indexOf("http") === 0
      ? getSetting("bg_image", "")
      : "",
  );
  if (!url) return;
  url = url.trim();
  if (!/^https?:\/\//.test(url)) return toast(t("invalid_url"), "er");
  setSetting("bg_image", url);
  setSetting("bg_tile", "0");
  applyBgImage(url);
  toast(t("config_saved"), "ok");
}
// ── 主题：导入 zip 包或单个 .css 文件（清单与配置声明见 docs/theme-pack.md） ──
export async function applyThemePackFile(input) {
  var f = input.files && input.files[0];
  if (!f) return;
  input.value = '';
  try {
    var buf = await f.arrayBuffer();
    var pack = await themepackBuild(buf, f.name.replace(/\.(zip|css)$/i, ''));
    var meta = pack.meta || {};
    var who = '';
    if (meta.author) who += t('theme_pack_author') + ': ' + meta.author;
    if (meta.version) who += (who ? ' · ' : '') + 'v' + meta.version;
    var choice = await showModal(
      t('theme_pack_warn_title'),
      '<div class="settings-item-desc" style="margin-bottom:10px">' +
        esc(t('theme_pack_warn_desc')) +
        '</div><div class="settings-item"><div><div class="settings-item-label">' +
        esc(pack.name) +
        '</div><div class="settings-item-desc">' +
        esc((who ? who + ' · ' : '') + (pack.js ? t('theme_pack_has_js') : t('theme_pack_css_only'))) +
        '</div></div></div>',
      [
        { label: t('cancel'), value: 'cancel' },
        { label: t('theme_pack_apply'), value: 'apply', primary: true },
      ],
    );
    if (choice !== 'apply') return;
    // 入库并启用：同一包体已在库中时不重复入库，只切换过去
    var record = themepackAdd(buf, pack);
    var exists = !!themepackRuntime(record.id);
    if (!exists) themepackRegisterRuntime(record.id, pack);
    // 旧主题的 remove() 钩子在应用时执行；配置按库里的记录取
    themepackSetActive(record.id);
    syncThemePackUI();
    toast(t(exists ? 'theme_pack_exists' : 'theme_pack_done'), 'ok');
  } catch (e) {
    toast(t('theme_pack_invalid') + ': ' + e.message, 'er');
  }
}

// 主题配置表单：按清单的 config 声明渲染为设置行；保存写回该主题的记录，正在启用时即时生效
var _tpConfigTarget = "";

export async function openThemePackConfig(id) {
  var target = id || themepackActiveId();
  if (!target) return;
  if (!themepackRuntime(target)) await themepackRestore();
  var pack = themepackRuntime(target);
  var schema = (pack && pack.config) || {};
  if (!Object.keys(schema).length) return;
  _tpConfigTarget = target;
  var stored = themepackGet(target);
  var values = (stored && stored.config) || {};
  var row = function (title, control, block) {
    return (
      '<div class="set-row' + (block ? ' set-row--block' : ' set-row--wrap') + '"><span class="set-main"><span class="set-title">' +
      title + '</span></span>' + (block ? '' : '<span class="set-end">') + control + (block ? '' : '</span>') + '</div>'
    );
  };
  var fields = '';
  Object.keys(schema).forEach(function (key) {
    var def = schema[key] || {};
    var val = values[key] !== undefined ? values[key] : def.default;
    var ctl = ' data-k="' + esc(key) + '"';
    var title = esc(def.label || key);
    if (def.type === 'boolean') {
      fields += row(title, '<label class="switch"><input type="checkbox" class="tp-cfg"' + ctl + (val ? ' checked' : '') + '/><span class="switch-slider"></span></label>');
    } else if (def.type === 'color') {
      fields += row(title, '<input type="color" class="tp-cfg"' + ctl + ' value="' + esc(String(val || '#000000')) + '" style="width:44px;height:30px;padding:0;border:0;background:none;cursor:pointer"/>');
    } else if (def.type === 'select') {
      var opts = (def.options || []).map(function (o) {
        return '<option value="' + esc(o) + '"' + (o === val ? ' selected' : '') + '>' + esc(o) + '</option>';
      }).join('');
      fields += row(title, '<select class="ep-input tp-cfg"' + ctl + ' style="width:auto;min-width:120px">' + opts + '</select>');
    } else if (def.type === 'number') {
      fields += row(
        title,
        '<span style="display:inline-flex;align-items:center;gap:6px"><input type="number" class="ep-input tp-cfg"' + ctl + ' value="' + esc(String(val)) + '"' +
          (def.min !== undefined ? ' min="' + def.min + '"' : '') + (def.max !== undefined ? ' max="' + def.max + '"' : '') +
          ' style="width:88px"/>' + (def.unit ? '<span style="font-size:12px;color:var(--tx-s)">' + esc(def.unit) + '</span>' : '') + '</span>',
      );
    } else {
      fields += row(title, '<input type="text" class="ep-input tp-cfg"' + ctl + ' value="' + esc(String(val)) + '" style="width:100%;margin-top:4px"/>', true);
    }
  });
  closeThemePackConfig();
  var wrap = document.createElement('div');
  wrap.className = 'modal-overlay show';
  wrap.id = 'themePackConfigOverlay';
  wrap.innerHTML =
    '<div class="modal-box">' +
    '<div style="font-size:16px;font-weight:600;margin-bottom:8px">' + esc(t('theme_pack_config')) + '</div>' +
    fields +
    '<div style="margin-top:16px;display:flex;justify-content:flex-end;gap:8px">' +
    '<button class="btn btn-secondary" onclick="closeThemePackConfig()">' + esc(t('cancel')) + '</button>' +
    '<button class="btn btn-primary" onclick="saveThemePackConfig()">' + esc(t('save')) + '</button>' +
    '</div></div>';
  wrap.onclick = function (e) { if (e.target === wrap) closeThemePackConfig(); };
  document.body.appendChild(wrap);
}

export function closeThemePackConfig() {
  var el = document.getElementById('themePackConfigOverlay');
  if (el) el.remove();
}

export function saveThemePackConfig() {
  var pack = themepackRuntime(_tpConfigTarget);
  var schema = (pack && pack.config) || {};
  var values = {};
  document.querySelectorAll('#themePackConfigOverlay .tp-cfg').forEach(function (el) {
    var k = el.getAttribute('data-k');
    var type = (schema[k] || {}).type;
    if (type === 'boolean') values[k] = el.checked;
    else if (type === 'number') values[k] = parseFloat(el.value) || 0;
    else values[k] = el.value;
  });
  themepackConfigSave(_tpConfigTarget, values);
  closeThemePackConfig();
  syncThemePackUI();
  toast(t('theme_pack_done'), 'ok');
}

// 从主题库移除主题（启用中的主题被移除时回落经典）
export async function removeThemePack(id) {
  var stored = themepackGet(id);
  if (!stored) return;
  if (!(await confirm2(t('theme_pack_remove'), esc(stored.name)))) return;
  themepackDelete(id);
  syncThemePackUI();
  toast(t('theme_pack_cleared'), 'ok');
}

// ── 主题缩略图：与真实界面同构的 mini 仪表盘（.sidebar/.nav-item/.stat-card/.card），
//    基础 token 取自当前页面，主题卡再叠加该主题的配置变量与样式 ──
var _MINI_TOKENS = [
  "--bg-p", "--bg-s", "--bg-t", "--tx-p", "--tx-s", "--tx-t", "--bd", "--bd-h",
  "--accent", "--accent-h", "--accent-rgb", "--accent-fill", "--accent-fill-h",
  "--ok-bg", "--ok-c", "--er-bg", "--er-c", "--wr-bg", "--wr-c", "--pr-bg", "--pr-c", "--sc-bg", "--sc-c",
  "--sh", "--shadow-card", "--shadow-hover", "--shadow-soft", "--shadow-float",
  "--radius-xs", "--radius-sm", "--radius-md", "--radius-lg", "--radius-xl", "--radius-2xl",
  "--font-body",
];
// 缩略图按真实桌面尺寸渲染后整体缩放到容器宽度：主题包里的绝对 px 值与真实界面同比例生效
var _MINI_W = 1200;
var _MINI_BASE_CSS =
  "html,body{height:100%;margin:0;background:var(--bg-p);color:var(--tx-p);font-family:var(--font-body);font-size:14px;overflow:hidden}" +
  ".mini-stage{display:flex;width:" + _MINI_W + "px;height:720px;transform-origin:0 0}" +
  ".sidebar{width:232px;flex:none;display:flex;flex-direction:column;gap:6px;padding:14px 12px;background:var(--bg-s);border-right:1px solid var(--bd)}" +
  ".sidebar-header{padding:4px 8px 14px;font-size:16px;font-weight:700}" +
  '.nav-item{display:flex;align-items:center;gap:10px;height:42px;padding:0 12px;border-radius:var(--radius-md);color:var(--tx-s)}' +
  ".nav-ico{width:18px;height:18px;border-radius:5px;background:currentColor;opacity:.5;flex:none}" +
  ".nav-item.active{background:var(--accent-soft);color:var(--accent);font-weight:600}" +
  ".main{flex:1;min-width:0;display:flex;flex-direction:column}" +
  ".topbar{height:58px;flex:none;display:flex;align-items:center;justify-content:space-between;padding:0 24px;border-bottom:1px solid var(--bd)}" +
  ".page-title{font-size:18px;font-weight:700}" +
  ".top-actions{display:flex;align-items:center;gap:10px}" +
  ".content{flex:1;min-height:0;padding:22px 24px;display:flex;flex-direction:column;gap:16px}" +
  ".stats{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}" +
  ".stat-card{display:flex;flex-direction:column;gap:6px;padding:16px 18px;background:var(--bg-t);border:1px solid var(--bd);border-radius:var(--radius-md);box-shadow:var(--shadow-card)}" +
  ".stat-card-icon{width:28px;height:28px;border-radius:8px;background:var(--accent-soft)}" +
  ".stat-label{font-size:13px;color:var(--tx-s)}" +
  ".stat-val{font-size:26px;font-weight:700;line-height:1.1;letter-spacing:-0.01em}" +
  ".grid2{flex:1;min-height:0;display:grid;grid-template-columns:1.3fr 1fr;gap:16px}" +
  ".card{display:flex;flex-direction:column;min-height:0;overflow:hidden;background:var(--bg-t);border:1px solid var(--bd);border-radius:var(--radius-md);box-shadow:var(--shadow-card)}" +
  ".card-header{display:flex;align-items:center;flex:none;height:50px;padding:0 18px;border-bottom:1px solid var(--bd);font-size:15px;font-weight:600}" +
  ".card-body{padding:16px 18px;display:flex;flex-direction:column;gap:12px}" +
  ".bar{height:12px;border-radius:6px;background:var(--bg-s)}" +
  ".bar.acc{background:var(--accent)}" +
  ".list-row{display:flex;align-items:center;gap:12px;height:44px;padding:0 12px;border:1px solid var(--bd);border-radius:var(--radius-sm)}" +
  ".list-row i{width:10px;height:10px;border-radius:50%;background:var(--ok-c);flex:none}" +
  ".list-row span{flex:1;height:8px;border-radius:4px;background:var(--tx-t);opacity:.4}" +
  ".chip{display:inline-flex;align-items:center;height:28px;padding:0 12px;border-radius:var(--radius-sm);background:var(--accent-soft);color:var(--accent);font-size:13px;font-weight:600}" +
  ".btn{display:inline-flex;align-items:center;justify-content:center;height:34px;padding:0 14px;border-radius:var(--radius-sm);background:var(--bg-s);color:var(--tx-p);font-size:13px;font-weight:600}" +
  ".btn-primary{background:var(--accent-fill);color:#fff}";
var _MINI_SCRIPT =
  "(function(){var s=document.querySelector('.mini-stage');function f(){s.style.transform='scale('+(document.documentElement.clientWidth/" +
  _MINI_W +
  ")+')'}f();addEventListener('resize',f)})();";

// 文案取当前界面语言；字典未就位时留空（以色块代替）
function _miniLabel(key) {
  var v = t(key);
  return v === key ? "" : esc(v);
}

function _miniBody() {
  var nav = "";
  ["group_overview", "events_stream", "module_mgmt", "store"].forEach(function (k, i) {
    nav +=
      '<div class="nav-item' + (i === 0 ? " active" : "") + '"><span class="nav-ico"></span><span>' +
      _miniLabel(k) +
      "</span></div>";
  });
  var stats = "";
  [["adapters", "12"], ["online_bots", "3"], ["total_events", "1,284"]].forEach(function (it) {
    stats +=
      '<div class="stat-card"><div class="stat-card-icon"></div><div class="stat-label">' +
      _miniLabel(it[0]) +
      '</div><div class="stat-val">' +
      it[1] +
      "</div></div>";
  });
  var rows = "";
  [82, 56, 91].forEach(function (w) {
    rows += '<div class="list-row"><i></i><span style="width:' + w + '%"></span></div>';
  });
  return (
    '<aside class="sidebar"><div class="sidebar-header">ErisPulse</div>' +
    nav +
    "</aside>" +
    '<main class="main"><div class="topbar"><div class="page-title">' +
    _miniLabel("dashboard") +
    '</div><div class="top-actions"><span class="chip">' +
    _miniLabel("online_bots") +
    '</span><span class="btn btn-primary"></span></div></div>' +
    '<div class="content"><div class="stats">' +
    stats +
    "</div>" +
    '<div class="grid2"><div class="card"><div class="card-header">' +
    _miniLabel("last_24h_trend") +
    '</div><div class="card-body"><div class="bar" style="width:82%"></div><div class="bar acc" style="width:56%"></div><div class="bar" style="width:91%"></div><div class="bar" style="width:44%"></div></div></div>' +
    '<div class="card"><div class="card-header">' +
    _miniLabel("adapters") +
    '</div><div class="card-body">' +
    rows +
    "</div></div></div></div></main>"
  );
}

// 基础 token 取自当前页面：读取时临时停用主题包注入，经典卡与主题卡共用同一底座
function _miniTokenCss() {
  var layers = [document.getElementById("epThemePackVars"), document.getElementById("epThemePack")];
  var was = layers.map(function (el) { return el ? el.disabled : false; });
  layers.forEach(function (el) { if (el) el.disabled = true; });
  var cs = getComputedStyle(document.documentElement);
  var css = "";
  _MINI_TOKENS.forEach(function (k) {
    var v = cs.getPropertyValue(k).trim();
    if (v) css += k + ":" + v + ";";
  });
  layers.forEach(function (el, i) { if (el) el.disabled = was[i]; });
  // 派生 token 沿用 base.css 的公式，主题包改强调色后自动跟随
  return ":root{" + css + "--accent-soft:color-mix(in srgb,var(--accent),14%,transparent)}";
}

function _miniDashDoc(pack) {
  var attrs = "";
  Array.prototype.forEach.call(document.documentElement.attributes, function (a) {
    if (/^data-/.test(a.name)) attrs += " " + a.name + '="' + esc(a.value) + '"';
  });
  var css = _miniTokenCss();
  if (pack) {
    css += themepackConfigVars(pack.config, _themeConfigValues(pack.id)) + (pack.css || "");
  }
  return (
    '<!doctype html><html' + attrs + '><head><meta charset="utf-8"><style>' +
    (_MINI_BASE_CSS + css).replace(/<\/style/gi, "<\\/style") +
    '</style></head><body><div class="mini-stage">' +
    _miniBody() +
    "</div><script>" +
    _MINI_SCRIPT +
    "</script></body></html>"
  );
}

function _themeShot(pack) {
  var f = document.createElement("iframe");
  f.className = "theme-shot";
  f.setAttribute("tabindex", "-1");
  f.setAttribute("aria-hidden", "true");
  f.setAttribute("title", "");
  f.setAttribute("srcdoc", _miniDashDoc(pack));
  return f;
}

function _themePaneActive() {
  return !!document.querySelector('.settings-pane.active[data-pane="sub-advanced"]');
}

// 主题卡片网格 + 大预览：经典 + 主题库里的每个主题各一张卡，缩略图按各自样式实时渲染；内容未变时跳过
var _themeRenderSig = "";

function _themeMetaLine(meta) {
  return [meta.author, meta.version ? "v" + meta.version : ""].filter(Boolean).join(" · ");
}

function _themeConfigValues(id) {
  var stored = themepackGet(id);
  return (stored && stored.config) || {};
}

export function renderThemeCards() {
  var grid = document.getElementById("themeCardGrid");
  if (!grid) return;
  var activeId = themepackActiveId();
  var cards = [
    { id: "", name: t("settings_style_classic"), sub: "ErisPulse · " + t("theme_pack_builtin"), desc: "" },
  ];
  var docs = { "": _miniDashDoc(null) };
  themepackList().forEach(function (p) {
    var pack = themepackRuntime(p.id);
    var meta = (pack && pack.meta) || p.meta || {};
    cards.push({ id: p.id, name: p.name, sub: _themeMetaLine(meta), desc: meta.description || "" });
    docs[p.id] = _miniDashDoc(pack);
  });
  var sig = JSON.stringify([activeId, cards, docs]);
  if (sig === _themeRenderSig) return;
  _themeRenderSig = sig;

  grid.innerHTML = "";
  cards.forEach(function (c) {
    var card = document.createElement("button");
    card.type = "button";
    card.className = "theme-pick-card" + (c.id === activeId ? " active" : "");
    card.title = c.name;
    card.onclick = function () { selectThemeSelection(c.id); };
    card.appendChild(_themeShot(c.id ? themepackRuntime(c.id) : null));
    var metaBox = document.createElement("div");
    metaBox.className = "theme-pick-meta";
    metaBox.innerHTML = '<div class="theme-pick-name"></div><div class="theme-pick-sub"></div>';
    metaBox.children[0].textContent = c.name;
    metaBox.children[1].textContent = c.sub;
    card.appendChild(metaBox);
    if (c.id) card.appendChild(_themeCardTools(c.id));
    grid.appendChild(card);
  });

  // 大预览 = 当前生效的主题
  var act = cards.filter(function (c) { return c.id === activeId; })[0] || cards[0];
  var shot = document.getElementById("themePreviewShot");
  if (shot) shot.setAttribute("srcdoc", docs[act.id]);
  var nameEl = document.getElementById("themePreviewName");
  if (nameEl) nameEl.textContent = act.name;
  var subEl = document.getElementById("themePreviewSub");
  if (subEl) subEl.textContent = act.sub;
  var descEl = document.getElementById("themePreviewDesc");
  if (descEl) {
    descEl.textContent = act.desc;
    descEl.style.display = act.desc ? "" : "none";
  }
}

// 卡面角落的操作：配置（有 config 声明时）/ 移除
function _themeCardTools(id) {
  var tools = document.createElement("span");
  tools.className = "theme-pick-tools";
  var pack = themepackRuntime(id);
  if (pack && pack.config && Object.keys(pack.config).length) {
    var cfg = document.createElement("button");
    cfg.type = "button";
    cfg.className = "cfg";
    cfg.title = t("theme_pack_config");
    cfg.textContent = "\u2699";
    cfg.onclick = function (ev) {
      ev.stopPropagation();
      openThemePackConfig(id);
    };
    tools.appendChild(cfg);
  }
  var del = document.createElement("button");
  del.type = "button";
  del.title = t("theme_pack_remove");
  del.textContent = "\u00d7";
  del.onclick = function (ev) {
    ev.stopPropagation();
    removeThemePack(id);
  };
  tools.appendChild(del);
  return tools;
}

// 主题选择：经典 = 不启用任何主题包（主题库保留）；主题包 = 启用
export function selectThemeSelection(id) {
  themepackSetActive(id);
  if (!id) {
    localStorage.setItem("ep_ui_style", "eris");
    applyUiStyle("eris");
  }
  syncThemePackUI();
}

// 开机解包完成后刷新（配置行与缩略图依赖运行时包对象）
var _themeReadyHooked = false;
function _hookThemePackReady() {
  if (_themeReadyHooked) return;
  _themeReadyHooked = true;
  window.addEventListener("ep-themepack-ready", function () { syncThemePackUI(); });
}

export function syncThemePackUI() {
  var activeId = themepackActiveId();
  var active = activeId ? themepackGet(activeId) : null;
  var rowVal = document.getElementById("themeRowValue");
  if (rowVal) rowVal.textContent = active ? active.name : t("settings_style_classic");
  // 「主题配置」行针对启用中的主题；副标题列出可调项
  var pack = activeId ? themepackRuntime(activeId) : null;
  var schema = (pack && pack.config) || {};
  var keys = Object.keys(schema);
  var cfgRow = document.getElementById("themePackConfigRow");
  if (cfgRow) cfgRow.style.display = active && keys.length ? "" : "none";
  var cfgSub = document.getElementById("themePackConfigSub");
  if (cfgSub)
    cfgSub.textContent = keys
      .map(function (k) { return (schema[k] || {}).label || k; })
      .join(" · ");
  // 缩略图只在主题子界面可见时渲染
  if (_themePaneActive()) renderThemeCards();
}

// ── 主题变量编辑器模态：打开时按已存主题重建表单，Esc/遮罩点击关闭 ──
var _customThemeEscHandler = null;

export function openCustomThemeModal() {
  var ov = document.getElementById('customThemeOv');
  if (!ov) return;
  initCustomThemeEditor(); // 按当前保存值重建变量表单与开关状态
  ov.classList.add('show');
  // 捕获阶段拦截 Esc
  _customThemeEscHandler = function (e) {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    closeCustomThemeModal();
  };
  document.addEventListener('keydown', _customThemeEscHandler, true);
}

export function closeCustomThemeModal() {
  var ov = document.getElementById('customThemeOv');
  if (ov) ov.classList.remove('show');
  if (_customThemeEscHandler) {
    document.removeEventListener('keydown', _customThemeEscHandler, true);
    _customThemeEscHandler = null;
  }
}

// ════════════════ 通用：访问令牌 ════════════════

export function loadGeneralTab() {
  loadAccessTokenCard();
  loadApiKeyCard();
  loadLoginLockout();
}

export function loadAccessTokenCard() {
  var host = document.getElementById("generalTokenCard");
  if (!host) return;
  // 单行：标题 + 掩码 + 复制 + 重新生成（按钮保持同行不换行）
  host.innerHTML =
    '<div class="card set-group">' +
    '<div class="set-row set-row--wrap"><span class="set-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/></svg></span>' +
    '<span class="set-main"><span class="set-title" data-i18n="sec_token_label"></span><span class="set-sub" data-i18n="sec_token_primary_desc"></span></span>' +
    '<span class="set-end" style="gap:8px;flex-wrap:nowrap">' +
    '<button class="btn btn-secondary btn-sm" onclick="copyAccessToken()"><span data-i18n="sec_copy"></span></button>' +
    '<button class="btn btn-danger btn-sm" onclick="regenAccessToken()"><span data-i18n="sec_token_regen"></span></button>' +
    "</span></div>" +
    "</div>";
  applyI18n();
}

// ════════════════ API 密钥（多密钥体系） ════════════════

function _fmtTime(ts) {
  if (!ts) return "-";
  try {
    var d = new Date(ts * 1000);
    return (
      d.getFullYear() +
      "-" +
      String(d.getMonth() + 1).padStart(2, "0") +
      "-" +
      String(d.getDate()).padStart(2, "0") +
      " " +
      String(d.getHours()).padStart(2, "0") +
      ":" +
      String(d.getMinutes()).padStart(2, "0")
    );
  } catch (e) {
    return "-";
  }
}

export async function loadApiKeyCard() {
  var host = document.getElementById("apiKeyCard");
  if (!host) return;
  var d;
  try {
    d = await api("/api/security/keys");
  } catch (e) {
    d = null;
  }
  var keys = (d && d.keys) || [];
  var html = "";
  // 添加密钥行（名称 + 角色 + 添加按钮）
  html +=
    '<div class="set-row set-row--wrap"><span class="set-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg></span>' +
    '<span class="set-main"><span class="set-title" data-i18n="sec_keys_add"></span><span class="set-sub" data-i18n="sec_keys_add_desc"></span></span>' +
    '<span class="set-end">' +
    '<input type="text" class="settings-input" id="newKeyName" placeholder="kiosk" style="width:120px"/> ' +
    '<select class="settings-select" id="newKeyRole"><option value="viewer" selected data-i18n-option="sec_key_role_viewer"></option><option value="admin" data-i18n-option="sec_key_role_admin"></option></select> ' +
    '<button class="btn btn-primary btn-sm" onclick="createApiKey()"><span data-i18n="sec_keys_create"></span></button>' +
    "</span></div>";
  // 密钥列表
  if (!keys.length) {
    html +=
      '<div class="set-row"><span class="set-main" style="justify-content:center"><span class="set-sub" data-i18n="sec_keys_empty"></span></span></div>';
  } else {
    keys.forEach(function (k) {
      html +=
        '<div class="set-row"><span class="set-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/></svg></span>' +
        '<span class="set-main"><span class="set-title">' +
        esc(k.name || k.id) +
        ' <span class="chip" style="font-size:10px">' +
        esc(k.role) +
        "</span>" +
        (k.enabled ? "" : ' <span class="chip" style="font-size:10px;opacity:.6">' + esc(t("sec_key_disabled")) + "</span>") +
        "</span>" +
        '<span class="set-sub"><code>' +
        esc(k.key_prefix || "") +
        "…</code> · " +
        (k.role === "viewer" && k.pages && k.pages.length
          ? esc(t("sec_key_pages_count").replace("{n}", k.pages.length)) + " · "
          : "") +
        esc(t("sec_key_created")) +
        " " +
        _fmtTime(k.created_at) +
        (k.last_used
          ? " · " + esc(t("sec_key_last_used")) + " " + _fmtTime(k.last_used)
          : "") +
        "</span></span>" +
        '<span class="set-end">' +
        (k.role === "viewer"
          ? '<button class="btn btn-secondary btn-sm" onclick="editKeyPages(\'' +
            esc(k.id) +
            '\')"><span data-i18n="sec_key_pages"></span></button> '
          : "") +
        '<label class="switch" title="' +
        esc(t("sec_key_toggle")) +
        '"><input type="checkbox" ' +
        (k.enabled ? "checked" : "") +
        ' onchange="toggleApiKey(\'' +
        esc(k.id) +
        '\', this.checked)"/><span class="switch-slider"></span></label> ' +
        '<button class="btn btn-secondary btn-sm" onclick="regenApiKey(\'' +
        esc(k.id) +
        '\')"><span data-i18n="sec_token_regen"></span></button> ' +
        '<button class="btn btn-danger btn-sm" onclick="deleteApiKey(\'' +
        esc(k.id) +
        '\')"><span data-i18n="delete"></span></button>' +
        "</span></div>";
    });
  }
  host.innerHTML = html;
  applyI18n();
}

function _showKeyOnce(key) {
  // 明文仅创建/重生成时一次性展示
  showModal(
    t("sec_key_created_ok"),
    '<div style="word-break:break-all"><code style="user-select:all;font-size:13px">' +
      esc(key) +
      "</code></div>" +
      '<div style="margin-top:10px;color:var(--tx-t);font-size:12px">' +
      esc(t("sec_key_onetime_hint")) +
      "</div>",
    [
      {
        label: t("sec_copy"),
        primary: true,
        value: "copy",
      },
      { label: t("close"), value: null },
    ],
  ).then(function (v) {
    if (v === "copy") {
      _copyToClipboard(key);
      toast(t("sec_copied"), "ok");
      _showKeyOnce(key);
    }
  });
}

export async function createApiKey() {
  var nameEl = document.getElementById("newKeyName");
  var roleEl = document.getElementById("newKeyRole");
  var name = (nameEl && nameEl.value.trim()) || "";
  var role = (roleEl && roleEl.value) || "viewer";
  if (!name) return toast(t("sec_key_name_required"), "wr");
  var d = await api("/api/security/keys", {
    method: "POST",
    body: JSON.stringify({ name: name, role: role }),
  });
  if (!d || d.error) return toast(t("unknown_error"), "er");
  if (nameEl) nameEl.value = "";
  loadApiKeyCard();
  if (d.key) _showKeyOnce(d.key);
}

// viewer 密钥的页面白名单编辑（空 = 全部只读页）
// 页面清单与"页面 → API 前缀"映射由后端 /api/security/pages 提供（单一数据源），
// 标签走前端 i18n 页面名（与侧栏同源）；键缺失时回退到下方中文表。
var _PAGE_I18N = {
  dashboard: "dashboard",
  "event-stream": "events_stream",
  transcript: "transcript",
  bots: "bots",
  "module-mgmt": "module_mgmt",
  store: "store",
  packages: "pkg_manager",
  config: "config",
  framework: "fw_update_title",
  logs: "sys_logs",
  "api-routes": "api_routes",
  permissions: "perm_control",
  files: "files",
  cluster: "cluster",
  topology: "topology",
  settings: "settings_title",
  about: "about",
};
var _PAGE_LABELS = {
  dashboard: "仪表盘",
  "event-stream": "事件流",
  transcript: "会话收件箱",
  bots: "机器人",
  "module-mgmt": "模块管理",
  store: "模块商店",
  packages: "包管理",
  config: "配置管理",
  framework: "框架更新",
  logs: "系统日志",
  "api-routes": "API 路由",
  permissions: "权限控制",
  files: "文件管理",
  cluster: "集群",
  topology: "拓扑图谱",
  settings: "仪表盘设置",
  about: "关于",
};

function _pageLabel(pid) {
  var key = _PAGE_I18N[pid];
  if (key) {
    var label = t(key);
    if (label !== key) return label;
  }
  return _PAGE_LABELS[pid] || pid;
}

async function _loadPagePermissionMap() {
  var d;
  try {
    d = await api("/api/security/pages");
  } catch (e) {
    d = null;
  }
  var pages = (d && d.pages) || null;
  if (!pages) {
    // 后端不支持时退回内置清单（旧版仅自护）
    pages = {};
    Object.keys(_PAGE_LABELS).forEach(function (k) { pages[k] = []; });
  }
  return { pages: pages, rbac: (d && d.rbac) || null };
}

export async function editKeyPages(id) {
  var d = await api("/api/security/keys");
  var keys = (d && d.keys) || [];
  var key = null;
  for (var i = 0; i < keys.length; i++) {
    if (keys[i].id === id) { key = keys[i]; break; }
  }
  if (!key) return;
  var cur = key.pages || [];
  var pmap = await _loadPagePermissionMap();
  var ids = Object.keys(pmap.pages);
  // 稳定的页面顺序：内置标签顺序优先，未知页面追加在后
  ids.sort(function (a, b) {
    var ia = Object.prototype.hasOwnProperty.call(_PAGE_LABELS, a) ? Object.keys(_PAGE_LABELS).indexOf(a) : 999;
    var ib = Object.prototype.hasOwnProperty.call(_PAGE_LABELS, b) ? Object.keys(_PAGE_LABELS).indexOf(b) : 999;
    return ia - ib;
  });

  var body =
    '<div style="font-size:12px;color:var(--tx-t);margin-bottom:10px">' +
    esc(t("sec_key_pages_hint")) +
    "</div><div style=\"display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:8px\">";
  ids.forEach(function (pid) {
    var apis = (pmap.pages[pid] || []).join("  ");
    body +=
      '<label style="display:flex;align-items:flex-start;gap:6px;cursor:pointer" title="' +
      esc(apis || t("sec_key_pages_no_api")) +
      '"><input type="checkbox" class="key-page-cb" value="' +
      esc(pid) + '"' + (cur.indexOf(pid) !== -1 ? " checked" : "") +
      '/><span><span>' + esc(_pageLabel(pid)) + "</span>" +
      (apis
        ? '<span style="display:block;font-size:11px;color:var(--tx-t);word-break:break-all">' +
          esc((pmap.pages[pid] || []).slice(0, 2).join(", ")) +
          ((pmap.pages[pid] || []).length > 2 ? " …" : "") +
          "</span>"
        : "") +
      "</span></label>";
  });
  body += "</div>";
  if (pmap.rbac && pmap.rbac.override_key) {
    body +=
      '<div style="margin-top:12px;font-size:11px;color:var(--tx-t)">' +
      esc(t("sec_key_pages_override_hint").replace("{k}", pmap.rbac.override_key)) +
      "</div>";
  }

  showModal(t("sec_key_pages"), body, [
    { label: t("save"), value: "save", primary: true },
    { label: t("cancel"), value: null },
  ]).then(async function (v) {
    if (v !== "save") return;
    var picked = [];
    document.querySelectorAll(".key-page-cb:checked").forEach(function (cb) {
      picked.push(cb.value);
    });
    var r = await api("/api/security/keys/" + encodeURIComponent(id), {
      method: "PUT",
      body: JSON.stringify({ pages: picked }),
    });
    if (!r || r.error)
      return toast(t("save_failed") + ": " + (r?.error || t("unknown_error")), "er");
    toast(t("saved"), "ok");
    loadApiKeyCard();
  });
}

export async function toggleApiKey(id, enabled) {
  var d = await api("/api/security/keys/" + encodeURIComponent(id), {
    method: "PUT",
    body: JSON.stringify({ enabled: enabled }),
  });
  if (!d || d.error) {
    toast(t("save_failed") + ": " + (d?.error || t("unknown_error")), "er");
    return loadApiKeyCard();
  }
  toast(t("saved"), "ok");
}

export async function regenApiKey(id) {
  var ok = await confirm2(t("sec_token_regen"), t("sec_key_regen_confirm"));
  if (!ok) return;
  var d = await api(
    "/api/security/keys/" + encodeURIComponent(id) + "/regenerate",
    { method: "POST" },
  );
  if (!d || d.error) return toast(t("unknown_error"), "er");
  loadApiKeyCard();
  if (d.key) _showKeyOnce(d.key);
}

export async function deleteApiKey(id) {
  var ok = await confirm2(t("delete"), t("sec_key_delete_confirm"));
  if (!ok) return;
  var d = await api("/api/security/keys/" + encodeURIComponent(id), {
    method: "DELETE",
  });
  if (!d || d.error) return toast(t("unknown_error"), "er");
  toast(t("deleted"), "ok");
  loadApiKeyCard();
}

export function copyAccessToken() {
  var tk = localStorage.getItem("__ep_tk__") || "";
  if (!tk) return toast(t("unknown_error"), "er");
  _copyToClipboard(tk);
  toast(t("sec_copied"), "ok");
}

export function copyAccessTokenPreview() {
  var el = document.getElementById("newTokenPreview");
  if (!el) return;
  _copyToClipboard(el.textContent);
  toast(t("sec_copied"), "ok");
}

// ── 令牌重生成：预览 → 复制 → 确认应用（应用前旧令牌始终有效） ──
function _randomAccessToken() {
  var bytes = new Uint8Array(32);
  if (window.crypto && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (var i = 0; i < 32; i++)
      bytes[i] = Math.floor(Math.random() * 256);
  }
  var s = btoa(String.fromCharCode.apply(null, bytes));
  return s.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function regenAccessToken() {
  if (!authed) return showLogin();
  // 步骤 1：本地生成新令牌并预览，用户复制确认前什么都不会发生
  var newToken = _randomAccessToken();
  var preview = await showModal(
    t("sec_token_preview_title"),
    '<div class="settings-item-desc" style="margin-bottom:10px">' +
      esc(t("sec_token_preview_desc")) +
      "</div>" +
      '<pre class="settings-token-code" id="newTokenPreview">' +
      esc(newToken) +
      "</pre>" +
      '<div style="margin-top:8px;text-align:right">' +
      '<button class="btn btn-secondary btn-xs" onclick="copyAccessTokenPreview()">' +
      esc(t("sec_copy")) +
      "</button></div>",
    [
      { label: t("cancel"), value: "cancel" },
      { label: t("sec_token_apply"), value: "apply", primary: true },
    ],
  );
  if (preview !== "apply") return; // 取消：旧令牌继续有效，本次生成作废
  // 步骤 2：应用（旧令牌立即失效）
  var d = await api("/api/security/token/regenerate", {
    method: "POST",
    body: JSON.stringify({ token: newToken }),
  });
  if (!d || !d.success) return toast(d && d.error ? d.error : t("unknown_error"), "er");
  localStorage.setItem("__ep_tk__", d.token);
  toast(t("sec_token_regen_ok"), "ok");
  loadAccessTokenCard();
}

// ════════════════ 通用：登录失败保护（配置存 Dashboard.login_lockout_*） ════════════════

export async function loadLoginLockout() {
  try {
    var d = await api("/api/config");
    var cfg = (d && d.config && d.config["Dashboard"]) || {};
    var enabled = cfg.login_lockout_enabled !== false;
    var maxFails = cfg.login_lockout_max_fails || 10;
    var win = cfg.login_lockout_window || 60;
    window._loginLockoutCfg = { max_fails: maxFails, window: win };
    var sw = document.getElementById("settingsLoginLockout");
    if (sw) sw.checked = enabled;
    var sum = document.getElementById("loginLockoutSummary");
    if (sum) {
      // 移除 data-i18n：否则后续 applyI18n 会用未替换的模板覆盖插值结果
      sum.removeAttribute("data-i18n");
      sum.textContent = t("login_lockout_params_desc")
        .replace("{n}", maxFails)
        .replace("{s}", win);
    }
  } catch (e) {}
}

export async function setLoginLockoutEnabled(on) {
  var d = await api("/api/config", {
    method: "PUT",
    body: JSON.stringify({ key: "Dashboard.login_lockout_enabled", value: !!on }),
  });
  if (!d || !d.success) return toast(t("save_failed"), "er");
  toast(on ? t("login_lockout_on") : t("login_lockout_off"), "ok");
}

export async function openLoginLockoutModal() {
  var cfg = window._loginLockoutCfg || { max_fails: 10, window: 60 };
  var html =
    '<div class="settings-item-desc" style="margin-bottom:12px">' +
    esc(t("login_lockout_modal_desc")) +
    "</div>" +
    '<div class="settings-item" style="margin-bottom:8px"><div>' +
    '<div class="settings-item-label">' +
    esc(t("login_lockout_max_fails")) +
    "</div></div>" +
    '<div class="settings-item-control">' +
    '<input type="number" class="settings-input" id="lockoutMaxFails" min="3" max="100" value="' +
    cfg.max_fails +
    '" style="width:110px"/>' +
    "</div></div>" +
    '<div class="settings-item"><div>' +
    '<div class="settings-item-label">' +
    esc(t("login_lockout_window")) +
    "</div></div>" +
    '<div class="settings-item-control">' +
    '<input type="number" class="settings-input" id="lockoutWindow" min="15" max="3600" value="' +
    cfg.window +
    '" style="width:110px"/>' +
    "</div></div>";
  var ok = await showModal(
    t("login_lockout_modal_title"),
    html,
    [
      { label: t("cancel"), value: false },
      { label: t("save"), value: true, primary: true },
    ],
  );
  if (!ok) return;
  var mf = parseInt(document.getElementById("lockoutMaxFails").value, 10);
  var win = parseInt(document.getElementById("lockoutWindow").value, 10);
  if (!mf || mf < 3) mf = 3;
  if (!win || win < 15) win = 15;
  var r1 = await api("/api/config", {
    method: "PUT",
    body: JSON.stringify({ key: "Dashboard.login_lockout_max_fails", value: mf }),
  });
  var r2 = await api("/api/config", {
    method: "PUT",
    body: JSON.stringify({ key: "Dashboard.login_lockout_window", value: win }),
  });
  if (!r1 || !r1.success || !r2 || !r2.success)
    return toast(t("save_failed"), "er");
  toast(t("login_lockout_saved"), "ok");
  loadLoginLockout();
}

// ════════════════ 框架行为（ErisPulse 段常用项，持久写 /api/config） ════════════════
// 完整配置仍在 配置管理 → 框架配置；此处只放高频项。
// 选项与默认值取自配置页的定义（framework.js 的 fwFieldOptions / fwFieldDefault）：
// 两页是同一份配置的两个入口，定义只维护一处，显示可以不同。

// 取配置值；未设置时回落到配置页的默认值表
function _fwbVal(section, leaf, sectionKey) {
  var value = section ? section[leaf] : undefined;
  return value === undefined ? fwFieldDefault(sectionKey + "." + leaf) : value;
}

// 把配置页的取值列表转成下拉选项；标签键按 "<prefix><取值>" 到语言字典里取
function _fwbOptions(key, labelPrefix) {
  return (fwFieldOptions(key) || []).map(function (value) {
    return [value, labelPrefix ? labelPrefix + value : value];
  });
}

function _fwbSwitch(id, titleKey, descKey, key, on) {
  return (
    '<div class="set-row"><span class="set-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 6H3"/><path d="M21 12H3"/><path d="M21 18H3"/></svg></span>' +
    '<span class="set-main"><span class="set-title" data-i18n="' + titleKey + '"></span>' +
    (descKey ? '<span class="set-sub" data-i18n="' + descKey + '"></span>' : "") +
    "</span>" +
    '<span class="set-end"><label class="switch"><input type="checkbox" id="' + id + '" data-fwb-key="' + key + '"' + (on ? " checked" : "") +
    ' onchange="saveFwBehaviorKey(this.dataset.fwbKey, this.checked)"/><span class="switch-slider"></span></label></span></div>'
  );
}

function _fwbNum(id, titleKey, descKey, key, val, min, max, step) {
  return (
    '<div class="set-row"><span class="set-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 21v-7"/><path d="M4 10V3"/><path d="M12 21v-9"/><path d="M12 8V3"/><path d="M20 21v-5"/><path d="M20 12V3"/><path d="M2 14h4"/><path d="M10 11h4"/><path d="M18 16h4"/></svg></span>' +
    '<span class="set-main"><span class="set-title" data-i18n="' + titleKey + '"></span>' +
    (descKey ? '<span class="set-sub" data-i18n="' + descKey + '"></span>' : "") +
    "</span>" +
    '<span class="set-end"><input type="number" class="settings-input" id="' + id + '" data-fwb-key="' + key + '" value="' + val + '"' +
    ' min="' + (min !== undefined ? min : 0) + '"' + (max !== undefined ? ' max="' + max + '"' : "") +
    (step ? ' step="' + step + '"' : "") +
    ' style="width:110px" onchange="saveFwBehaviorKey(this.dataset.fwbKey, Number(this.value))"/></span></div>'
  );
}

function _fwbSelect(id, titleKey, descKey, key, val, options) {
  var opts = options
    .map(function (o) {
      return (
        '<option value="' + o[0] + '"' + (String(val) === String(o[0]) ? " selected" : "") +
        // 文字先落取值本身：语言字典里没有对应文案时（如日志等级名）不至于显示成空白
        ' data-i18n-option="' + o[1] + '">' + esc(String(o[0])) + "</option>"
      );
    })
    .join("");
  return (
    '<div class="set-row"><span class="set-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="13.5" cy="6.5" r=".5"/><circle cx="17.5" cy="10.5" r=".5"/><circle cx="8.5" cy="7.5" r=".5"/><circle cx="6.5" cy="12.5" r=".5"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/></svg></span>' +
    '<span class="set-main"><span class="set-title" data-i18n="' + titleKey + '"></span>' +
    (descKey ? '<span class="set-sub" data-i18n="' + descKey + '"></span>' : "") +
    "</span>" +
    '<span class="set-end"><select class="settings-select" id="' + id + '" data-fwb-key="' + key + '" onchange="saveFwBehaviorKey(this.dataset.fwbKey, this.value)">' + opts + "</select></span></div>"
  );
}

export async function loadFwBehaviorPane() {
  var d = await api("/api/config");
  var cfg = (d && d.config && d.config.ErisPulse) || {};
  var tr = cfg.transcript || {};
  var ev = cfg.event || {};
  var msg = (ev && ev.message) || {};
  var wr = (ev && ev.wait_reply) || {};
  var ov = (ev && ev.overrides) || {};
  var itc = cfg.interaction || {};
  var lg = cfg.logger || {};

  var tEl = document.getElementById("fwbTranscriptCard");
  if (tEl) {
    tEl.innerHTML =
      _fwbSwitch("fwbTrEnabled", "fwb_tr_enabled", "fwb_tr_enabled_desc", "transcript.enabled", !!_fwbVal(tr, "enabled", "transcript")) +
      _fwbNum("fwbTrMax", "fwb_tr_max", "fwb_tr_max_desc", "transcript.max_per_session", _fwbVal(tr, "max_per_session", "transcript"), 1, 10000, 1) +
      _fwbNum("fwbTrTtl", "fwb_tr_ttl", "fwb_tr_ttl_desc", "transcript.ttl_hours", _fwbVal(tr, "ttl_hours", "transcript"), 1, 10000, 1) +
      _fwbSelect("fwbTrEcho", "fwb_tr_echo", "fwb_tr_echo_desc", "transcript.self_echo", _fwbVal(tr, "self_echo", "transcript"), _fwbOptions("transcript.self_echo", "fwb_tr_echo_"));
  }
  var eEl = document.getElementById("fwbEventCard");
  if (eEl) {
    eEl.innerHTML =
      _fwbSwitch("fwbIgnoreSelf", "fwb_ev_ignore_self", "fwb_ev_ignore_self_desc", "event.message.ignore_self", !!_fwbVal(msg, "ignore_self", "event.message")) +
      _fwbSwitch("fwbWrBlock", "fwb_ev_wr_block", "fwb_ev_wr_block_desc", "event.wait_reply.block", !!_fwbVal(wr, "block", "event.wait_reply")) +
      _fwbSwitch("fwbWrCmdpass", "fwb_ev_wr_cmdpass", "fwb_ev_wr_cmdpass_desc", "event.wait_reply.cmdpass", !!_fwbVal(wr, "cmdpass", "event.wait_reply")) +
      _fwbSwitch("fwbAclDefault", "fwb_ev_acl_default", "fwb_ev_acl_default_desc", "event.overrides.acl_default_allow", !!_fwbVal(ov, "acl_default_allow", "event.overrides")) +
      _fwbNum("fwbCkptTtl", "fwb_it_ckpt_ttl", "fwb_it_ckpt_ttl_desc", "interaction.checkpoint_ttl", _fwbVal(itc, "checkpoint_ttl", "interaction"), 60, 6048000, 60);
  }
  var lEl = document.getElementById("fwbLoggerCard");
  if (lEl) {
    var levels = _fwbOptions("logger.level");
    var cur = String(_fwbVal(lg, "level", "logger")).toUpperCase();
    // 当前值不在列表里（手改的配置）也保留为可选项，不让它凭空消失
    if (!levels.some(function (l) { return l[0] === cur; })) levels.unshift([cur, cur]);
    lEl.innerHTML =
      _fwbSelect("fwbLogLevel", "fwb_lg_level", "fwb_lg_level_desc", "logger.level", cur, levels) +
      _fwbSelect("fwbLogRotation", "fwb_lg_rotation", "fwb_lg_rotation_desc", "logger.log_rotation", _fwbVal(lg, "log_rotation", "logger"), _fwbOptions("logger.log_rotation", "fwb_lg_rotation_")) +
      _fwbNum("fwbLogMaxSize", "fwb_lg_max_size", "fwb_lg_max_size_desc", "logger.log_max_size_mb", _fwbVal(lg, "log_max_size_mb", "logger"), 1, 4096, 1) +
      _fwbNum("fwbLogBackup", "fwb_lg_backup", "fwb_lg_backup_desc", "logger.log_backup_count", _fwbVal(lg, "log_backup_count", "logger"), 0, 1000, 1) +
      _fwbNum("fwbLogMemory", "fwb_lg_memory", "fwb_lg_memory_desc", "logger.memory_limit", _fwbVal(lg, "memory_limit", "logger"), 0, 100000, 100);
  }
  applyI18n();
}

export async function saveFwBehaviorKey(key, value) {
  var d = await api("/api/config", {
    method: "PUT",
    body: JSON.stringify({ key: "ErisPulse." + key, value: value }),
  });
  if (!d || d.error) return toast(t("save_failed"), "er");
  toast(t("saved"), "ok");
}

export function goFwConfigPage() {
  go("config");
  // 激活 框架配置 tab（go() 不带 tab 参数，进页后点击目标 tab）
  setTimeout(function () {
    var tab = document.querySelector('[data-tab="cfg-framework"]');
    if (tab) tab.click();
  }, 60);
}
