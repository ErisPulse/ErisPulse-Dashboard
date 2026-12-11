// ErisPulse Dashboard – components/candidate-picker
// 通用候选选择弹窗：搜索 + 分组 + 单选/多选 + 保留自定义输入。
// 候选由调用方准备；按平台切换数据源时传 source.load(platform)。

var _pkActive = null;

export function candidatePickerOpen() {
  return !!_pkActive;
}

export function closeCandidatePicker() {
  if (_pkActive) _pkActive.close();
}

function _pkT(key, fallback) {
  var s = typeof t === "function" ? t(key) : key;
  return s && s !== key ? s : fallback != null ? fallback : key;
}

// ── 纯函数（供调用方与测试复用） ──

export function splitPickEntries(text) {
  return String(text || "")
    .split(",")
    .map(function (s) {
      return s.trim();
    })
    .filter(Boolean);
}

export function mergePickEntries(current, picked) {
  var out = [];
  (current || []).concat(picked || []).forEach(function (v) {
    var s = String(v == null ? "" : v).trim();
    if (s && out.indexOf(s) === -1) out.push(s);
  });
  return out;
}

export function pickerFilter(candidates, query) {
  var kw = String(query || "").trim().toLowerCase();
  if (!kw) return (candidates || []).slice();
  return (candidates || []).filter(function (c) {
    return [c.label, c.value, c.desc, c.group]
      .join(" ")
      .toLowerCase()
      .indexOf(kw) !== -1;
  });
}

// 分组保持候选首次出现的顺序；无分组的候选归入空组（不渲染标题）
export function pickerGroups(candidates) {
  var order = [];
  var map = {};
  (candidates || []).forEach(function (c) {
    var g = c.group == null ? "" : String(c.group);
    if (!map[g]) {
      map[g] = [];
      order.push(g);
    }
    map[g].push(c);
  });
  return order.map(function (g) {
    return { group: g, items: map[g] };
  });
}

// 会话收件箱行 → 候选。默认 value 为会话目标 ID（作用域绑定用），
// fullKey 时保留完整 platform:detail_type:target（事件构建器用）。
export function sessionCandidates(rows, opts) {
  opts = opts || {};
  var platform = opts.platform || "";
  var fullKey = !!opts.fullKey;
  var unit = _pkT("pick_msg_unit", "");
  var out = [];
  var seen = {};
  (rows || []).forEach(function (r) {
    if (!r) return;
    var key = String(r.session_key || "");
    var parts = key.split(":");
    var pf = String(r.platform || parts[0] || "");
    var dt = String(r.detail_type || parts[1] || "");
    var target = String(r.target_id || parts.slice(2).join(":") || "");
    if (!target || (platform && pf !== platform)) return;
    var dedupe = pf + ":" + (fullKey ? dt + ":" : "") + target;
    var count = Number(r.count) || 0;
    var lastTs = Number(r.last_ts) || 0;
    var summary = String(r.summary || r.last_text || "").slice(0, 60);
    var prev = seen[dedupe];
    if (prev) {
      if (lastTs > prev.lastTs) {
        prev.desc = _pkCandidateDesc(pf, dt, count, summary, unit);
        prev.lastTs = lastTs;
      }
      return;
    }
    var cand = {
      value: fullKey ? [pf, dt, target].filter(Boolean).join(":") : target,
      label: target,
      desc: _pkCandidateDesc(pf, dt, count, summary, unit),
      group: platform ? "" : pf,
      platform: pf,
      detailType: dt,
      keywords: summary,
      count: count,
      lastTs: lastTs,
    };
    seen[dedupe] = cand;
    out.push(cand);
  });
  out.sort(function (a, b) {
    return b.lastTs - a.lastTs || b.count - a.count;
  });
  return out;
}

function _pkCandidateDesc(pf, dt, count, summary, unit) {
  var bits = [pf];
  if (dt) bits.push(dt);
  if (count) bits.push(String(count) + (unit ? " " + unit : ""));
  var head = bits.filter(Boolean).join(" · ");
  return summary ? head + " · " + summary : head;
}

// 最近消息发送者 → 候选（value 为用户 ID）
export function userCandidates(list, platform) {
  var out = [];
  var seen = {};
  (list || []).forEach(function (c) {
    if (!c) return;
    var pf = String(c.platform || "");
    if (platform && pf !== platform) return;
    var uid = String(c.user_id || "");
    if (!uid) return;
    var dedupe = pf + ":" + uid;
    if (seen[dedupe]) return;
    var nickname = String(c.nickname || "");
    var cand = {
      value: uid,
      label: nickname || uid,
      desc: [pf, uid].filter(Boolean).join(" · "),
      group: platform ? "" : pf,
      platform: pf,
      keywords: nickname,
    };
    seen[dedupe] = 1;
    out.push(cand);
  });
  return out;
}

// ── 弹窗 ──

export function openCandidatePicker(opts) {
  opts = opts || {};
  if (_pkActive) _pkActive.close();

  var state = {
    query: "",
    platform: opts.source && opts.source.value != null ? String(opts.source.value) : "",
    selection: new Set((opts.selected || []).map(String)),
    candidates: Array.isArray(opts.candidates) ? opts.candidates.slice() : [],
    custom: [],
    loading: false,
    seq: 0,
  };
  var cache = {};
  var prevFocus = document.activeElement;
  var list = []; // 当前过滤后的候选（事件委托按序取）
  var multi = !!opts.multi;

  var ov = document.createElement("div");
  ov.className = "modal-overlay show pk-ov";
  ov.innerHTML =
    '<div class="modal-box pk-box">' +
    '<div class="pk-head"><h3 class="pk-title" data-pk-title></h3>' +
    '<button type="button" class="btn-icon" data-pk-close data-i18n-title="close" title="">' +
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>' +
    "</button></div>" +
    '<div class="pk-hint" data-pk-hint style="display:none"></div>' +
    '<div class="pk-platforms" data-pk-platforms style="display:none"></div>' +
    '<input type="text" class="fw-input pk-search" data-pk-search/>' +
    '<div class="pk-list" data-pk-list></div>' +
    '<div class="pk-custom" data-pk-custom style="display:none">' +
    '<input type="text" class="fw-input" data-pk-custom-input/>' +
    '<button type="button" class="btn btn-secondary btn-sm" data-pk-custom-add></button>' +
    "</div>" +
    '<div class="pk-foot"><button type="button" class="btn btn-secondary btn-sm" data-pk-cancel></button>' +
    '<button type="button" class="btn btn-primary btn-sm" data-pk-ok style="display:none"></button></div>' +
    "</div>";
  ov.style.zIndex = "1300";

  var titleEl = ov.querySelector("[data-pk-title]");
  if (titleEl) titleEl.textContent = opts.title || "";
  var hintEl = ov.querySelector("[data-pk-hint]");
  if (hintEl && opts.hint) {
    hintEl.textContent = opts.hint;
    hintEl.style.display = "";
  }
  var searchEl = ov.querySelector("[data-pk-search]");
  if (searchEl) {
    searchEl.placeholder = opts.searchPlaceholder || _pkT("pick_search");
    searchEl.oninput = function () {
      state.query = this.value;
      renderList();
    };
    searchEl.onkeydown = function (e) {
      if (e.key !== "Enter") return;
      var rows = ov.querySelectorAll("[data-pk-row]");
      if (rows.length === 1) rows[0].click();
    };
  }

  var customWrap = ov.querySelector("[data-pk-custom]");
  var customInput = ov.querySelector("[data-pk-custom-input]");
  var customAdd = ov.querySelector("[data-pk-custom-add]");
  if (opts.allowCustom && customWrap && customInput && customAdd) {
    customWrap.style.display = "";
    customInput.placeholder = opts.customPlaceholder || _pkT("pick_add_custom");
    customAdd.textContent = multi ? _pkT("pick_add") : _pkT("pick_use_value");
    var commitCustom = function () {
      var v = String(customInput.value || "").trim();
      if (!v) return;
      if (!multi) {
        close();
        if (typeof opts.onPick === "function") opts.onPick({ value: v, label: v, custom: true });
        return;
      }
      if (!state.selection.has(v)) {
        state.selection.add(v);
        if (!state.candidates.some(function (c) { return c.value === v; })) {
          state.custom.push({ value: v, label: v, desc: _pkT("pick_add_custom"), custom: true });
        }
      }
      customInput.value = "";
      renderList();
      updateOk();
    };
    customAdd.onclick = commitCustom;
    customInput.onkeydown = function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        commitCustom();
      }
    };
  }

  var okBtn = ov.querySelector("[data-pk-ok]");
  if (okBtn) {
    okBtn.textContent = opts.confirmLabel || _pkT("pick_add_selected");
    okBtn.style.display = multi ? "" : "none";
    okBtn.onclick = function () {
      var values = [];
      state.selection.forEach(function (v) {
        values.push(v);
      });
      close();
      if (typeof opts.onConfirm === "function") opts.onConfirm(values);
    };
  }
  var cancelBtn = ov.querySelector("[data-pk-cancel]");
  if (cancelBtn) {
    cancelBtn.textContent = _pkT("cancel", "Cancel");
    cancelBtn.onclick = function () {
      close();
    };
  }
  ov.querySelector("[data-pk-close]").onclick = function () {
    close();
  };
  ov.onclick = function (e) {
    if (e.target === ov) close();
  };

  // 平台筛选：chips + 懒加载（按平台缓存本次弹窗内的结果）
  var platWrap = ov.querySelector("[data-pk-platforms]");
  function renderPlatforms() {
    var src = opts.source;
    if (!platWrap || !src || !Array.isArray(src.platforms) || src.platforms.length <= 1) return;
    platWrap.style.display = "";
    platWrap.innerHTML = src.platforms
      .map(function (p) {
        return (
          '<button type="button" class="pk-chip' +
          (p.value === state.platform ? " active" : "") +
          '" data-pk-plat="' +
          esc(String(p.value)) +
          '">' +
          esc(p.label || p.value) +
          "</button>"
        );
      })
      .join("");
    platWrap.querySelectorAll("[data-pk-plat]").forEach(function (b) {
      b.onclick = function () {
        var v = b.getAttribute("data-pk-plat") || "";
        if (v === state.platform) return;
        state.platform = v;
        renderPlatforms();
        loadCandidates();
      };
    });
  }

  function allCandidates() {
    return state.candidates.concat(state.custom);
  }

  function renderList() {
    var box = ov.querySelector("[data-pk-list]");
    if (!box) return;
    if (state.loading) {
      box.innerHTML = '<div class="pk-empty">' + esc(_pkT("pick_loading")) + "</div>";
      return;
    }
    list = pickerFilter(allCandidates(), state.query);
    var groups = pickerGroups(list);
    var html = "";
    var idx = 0;
    groups.forEach(function (g) {
      if (g.group) html += '<div class="pk-group">' + esc(g.group) + "</div>";
      g.items.forEach(function (c) {
        html += rowHtml(c, idx++);
      });
    });
    box.innerHTML =
      html ||
      '<div class="pk-empty">' + esc(opts.emptyText || _pkT("pick_empty")) + "</div>";
    box.scrollTop = 0;
  }

  function rowHtml(c, i) {
    var on = state.selection.has(String(c.value));
    var added = on && multi;
    var badges = "";
    if (c.danger) badges += '<span class="pk-flag er">' + esc(_pkT("pick_danger")) + "</span>";
    if (added) badges += '<span class="pk-flag ok">' + esc(_pkT("pick_added")) + "</span>";
    return (
      '<button type="button" class="pk-row' +
      (on ? " on" : "") +
      '" data-pk-row data-i="' +
      i +
      '"' +
      (added ? " disabled" : "") +
      ">" +
      (multi
        ? '<span class="pk-check"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></span>'
        : "") +
      '<span class="pk-main"><span class="pk-label">' +
      esc(c.label || c.value) +
      "</span>" +
      (c.desc ? '<span class="pk-desc">' + esc(c.desc) + "</span>" : "") +
      "</span>" +
      badges +
      "</button>"
    );
  }

  ov.querySelector("[data-pk-list]").onclick = function (e) {
    var row = e.target.closest("[data-pk-row]");
    if (!row || row.disabled) return;
    var c = list[Number(row.getAttribute("data-i"))];
    if (!c) return;
    if (!multi) {
      close();
      if (typeof opts.onPick === "function") opts.onPick(c);
      return;
    }
    // 追加语义：已存在的条目不允许在浮层内取消，避免误删手写规则
    state.selection.add(String(c.value));
    renderList();
    updateOk();
  };

  function updateOk() {
    if (okBtn) okBtn.textContent = _pkT("pick_add_selected") + " (" + state.selection.size + ")";
  }

  async function loadCandidates() {
    var src = opts.source;
    if (!src || typeof src.load !== "function") {
      renderList();
      return;
    }
    var pf = state.platform;
    if (cache[pf]) {
      state.candidates = cache[pf];
      state.loading = false;
      renderList();
      return;
    }
    var seq = ++state.seq;
    state.loading = true;
    renderList();
    var rows = [];
    var failed = false;
    try {
      rows = (await src.load(pf)) || [];
    } catch (e) {
      rows = [];
      failed = true;
    }
    if (seq !== state.seq) return;
    // 失败不缓存：切换平台或重开可重试
    if (!failed) cache[pf] = rows;
    state.candidates = rows;
    state.loading = false;
    renderList();
  }

  function onKeydown(e) {
    if (e.key !== "Escape") return;
    if (typeof EP !== "undefined" && EP._openMenus && EP._openMenus().length) return;
    e.preventDefault();
    e.stopPropagation();
    close();
  }

  function close() {
    if (_pkActive === pickerApi) _pkActive = null;
    document.removeEventListener("keydown", onKeydown, true);
    ov.remove();
    if (!document.querySelector(".modal-overlay.show")) {
      document.body.classList.remove("modal-open");
    }
    if (prevFocus && prevFocus.focus && prevFocus.isConnected) {
      prevFocus.focus({ preventScroll: true });
    }
    if (typeof opts.onClose === "function") opts.onClose();
  }

  var pickerApi = {
    close: close,
    setCandidates: function (arr) {
      state.candidates = (arr || []).slice();
      renderList();
    },
    getSelection: function () {
      return Array.from(state.selection);
    },
  };
  _pkActive = pickerApi;

  document.body.classList.add("modal-open");
  document.body.appendChild(ov);
  if (typeof applyI18n === "function") applyI18n();
  document.addEventListener("keydown", onKeydown, true);
  renderPlatforms();
  updateOk();
  if (opts.source) loadCandidates();
  else renderList();
  if (searchEl && typeof EP !== "undefined" && EP._finePointer) {
    searchEl.focus({ preventScroll: true });
  }
  return pickerApi;
}
