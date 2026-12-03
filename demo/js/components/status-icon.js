// ErisPulse Dashboard – components/status-icon

import { mascotEnabled, resMotionSrc } from "./emote.js";

// 每个状态一张看板娘动图（透明底 WebP；显示 72px，资源 144px）。扩展名由 resMotionSrc 补
const STATUS_FRAMES = {
  conn: ["disconnected", "connected", "error"],
};;

const STATUS_STATE_KEYS = {
  conn: [
    "status_conn_disconnected",
    "status_conn_connected",
    "status_conn_error",
  ],
};;

// 关闭看板娘时的正式状态图标：电源（未连接）/ 对勾（已连接）/ 警示（连接异常）
const STATUS_GLYPHS = {
  conn: [
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v10"/><path d="M18.4 6.6a9 9 0 1 1-12.77.04"/></svg>',
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/></svg>',
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>',
  ],
};;

const _statusRegistry = {};;

// 状态位里的每一帧（看板娘是 <img>，正式样式是带线性图标的 <span>）
function _frameNodes(inst) {
  return inst.framesDiv.querySelectorAll("img, .status-icon-glyph");
}

export function createStatusIcon(container, config) {
  const group = config.group;
  const size = config.size || "lg";
  const showLabel = config.showLabel !== false;
  const frames = STATUS_FRAMES[group];
  if (!frames) return null;

  const wrapper = document.createElement("div");
  wrapper.className = "status-icon-container";

  const framesDiv = document.createElement("div");
  framesDiv.className = "status-icon-frames size-" + size;

  var useMascot = mascotEnabled();
  var glyphs = STATUS_GLYPHS[group] || [];
  frames.forEach(function (src, i) {
    var el;
    if (useMascot) {
      el = document.createElement("img");
      el.alt = src;
      el.dataset.src = resMotionSrc(group + "/" + src);
      // 只有初始态立即加载；其余状态切换到时再取（动图比静态图大，不与首屏抢带宽）
      if (i === 0) el.src = el.dataset.src;
    } else {
      el = document.createElement("span");
      el.className = "status-icon-glyph";
      el.setAttribute("aria-hidden", "true");
      el.innerHTML = glyphs[i] || "";
    }
    el.dataset.frame = String(i);
    if (i === 0) el.classList.add("active");
    framesDiv.appendChild(el);
  });

  wrapper.appendChild(framesDiv);

  var labelEl = null,
    stateEl = null;
  if (showLabel) {
    labelEl = document.createElement("div");
    labelEl.className = "status-icon-label";
    labelEl.textContent = t("status_icons_" + group) || group;
    wrapper.appendChild(labelEl);

    stateEl = document.createElement("div");
    stateEl.className = "status-icon-state";
    stateEl.textContent = t(STATUS_STATE_KEYS[group][0]) || "";
    wrapper.appendChild(stateEl);
  }

  container.appendChild(wrapper);

  var instance = {
    id: "si_" + group + "_" + Math.random().toString(36).substr(2, 6),
    group: group,
    container: container,
    wrapper: wrapper,
    framesDiv: framesDiv,
    stateEl: stateEl,
    currentFrame: 0,
    animating: false,
    _timers: [],
    destroy: function () {
      instance._timers.forEach(clearTimeout);
      instance._timers = [];
      if (wrapper.parentNode) wrapper.parentNode.removeChild(wrapper);
      delete _statusRegistry[instance.id];
    },
    setState: function (frameIndex, animate) {
      if (frameIndex < 0 || frameIndex >= frames.length) return;
      if (frameIndex === instance.currentFrame && !instance.animating) return;
      instance._timers.forEach(clearTimeout);
      instance._timers = [];
      instance.animating = false;

      if (animate) {
        _crtTransition(instance, frameIndex);
      } else {
        _setFrameDirect(instance, frameIndex);
      }
    },
  };

  _statusRegistry[instance.id] = instance;
  return instance;
}

// 显示某一帧；看板娘图首次显示时才真正去取（正式图标是内联 SVG，无需取图）
function _activate(el) {
  if (!el) return;
  if (el.dataset.src && !el.getAttribute("src")) el.src = el.dataset.src;
  el.classList.add("active");
}

export function _setFrameDirect(inst, frameIndex) {
  var imgs = _frameNodes(inst);
  imgs.forEach(function (img) {
    img.classList.remove("active", "crt-out", "crt-in");
    img.style.clipPath = "";
  });
  _activate(imgs[frameIndex]);

  var beam = inst.framesDiv.querySelector(".scanline-beam");
  if (beam) beam.remove();
  inst.framesDiv.classList.remove("scanning");

  inst.currentFrame = frameIndex;
  if (inst.stateEl) {
    var key =
      STATUS_STATE_KEYS[inst.group] &&
      STATUS_STATE_KEYS[inst.group][frameIndex];
    if (key) inst.stateEl.textContent = t(key) || "";
  }
}

export function _crtTransition(inst, newFrame) {
  if (inst.animating) {
    inst._timers.forEach(clearTimeout);
    inst._timers = [];
    _frameNodes(inst).forEach(function (img) {
      img.classList.remove("active", "crt-out", "crt-in");
      img.style.clipPath = "";
    });
    var oldBeam = inst.framesDiv.querySelector(".scanline-beam");
    if (oldBeam) oldBeam.remove();
    inst.framesDiv.classList.remove("scanning");
  }

  inst.animating = true;
  inst.framesDiv.classList.add("scanning");

  var imgs = _frameNodes(inst);
  var oldFrame = inst.currentFrame;
  var oldImg = imgs[oldFrame];
  var newImg = imgs[newFrame];

  // 过场开始就取新状态的图，扫描线扫完时一般已就绪
  if (newImg && newImg.dataset.src && !newImg.getAttribute("src"))
    newImg.src = newImg.dataset.src;

  var sameFrame = oldImg === newImg;

  if (oldImg && !sameFrame) {
    oldImg.classList.remove("active", "crt-in");
    oldImg.classList.add("crt-out");
  }

  var beamOut = document.createElement("div");
  beamOut.className = "scanline-beam sweep-up";
  inst.framesDiv.appendChild(beamOut);

  inst._timers.push(
    setTimeout(function () {
      if (oldImg && !sameFrame) {
        oldImg.classList.remove("crt-out");
        oldImg.style.clipPath = "inset(100% 0 0 0)";
      }
      beamOut.remove();

      if (newImg) {
        newImg.classList.remove("crt-out");
        newImg.style.clipPath = "";
        _activate(newImg);
        newImg.classList.add("crt-in");
      }

      var beamIn = document.createElement("div");
      beamIn.className = "scanline-beam sweep-down";
      inst.framesDiv.appendChild(beamIn);

      inst._timers.push(
        setTimeout(function () {
          imgs.forEach(function (img) {
            img.classList.remove("crt-out", "crt-in", "active");
            img.style.clipPath = "";
          });
          _activate(imgs[newFrame]);

          beamIn.remove();
          inst.framesDiv.classList.remove("scanning");
          inst.currentFrame = newFrame;
          inst.animating = false;

          if (inst.stateEl) {
            var key =
              STATUS_STATE_KEYS[inst.group] &&
              STATUS_STATE_KEYS[inst.group][newFrame];
            if (key) inst.stateEl.textContent = t(key) || "";
          }
        }, 280),
      );
    }, 280),
  );
}

export function updateStatusGroup(group, frameIndex, animate) {
  Object.keys(_statusRegistry).forEach(function (id) {
    var inst = _statusRegistry[id];
    if (inst.group === group) {
      inst.setState(frameIndex, animate !== false);
    }
  });
}

export function initHeaderStatusIcon() {
  var badgeContainer = document.getElementById("status-badge-icon");
  var panelContainer = document.getElementById("status-panel-icon");
  if (!badgeContainer || !panelContainer || badgeContainer.dataset.init === "1")
    return;
  badgeContainer.dataset.init = "1";

  _badgeInst = createStatusIcon(badgeContainer, {
    group: "conn",
    size: "custom",
    showLabel: false,
  });
  _panelInst = createStatusIcon(panelContainer, {
    group: "conn",
    size: "custom",
    showLabel: false,
  });

  _badgeInst.setState(0, false);
  _panelInst.setState(0, false);
}

// 看板娘开关切换后重建顶栏状态位（动图 ⇄ 正式图标），并保持当前状态
export function rebuildHeaderStatusIcon() {
  var badgeContainer = document.getElementById("status-badge-icon");
  var panelContainer = document.getElementById("status-panel-icon");
  if (!badgeContainer || !panelContainer) return;
  var state = _panelInst
    ? _panelInst.currentFrame
    : _badgeInst
      ? _badgeInst.currentFrame
      : 0;
  if (_badgeInst) _badgeInst.destroy();
  if (_panelInst) _panelInst.destroy();
  delete badgeContainer.dataset.init;
  initHeaderStatusIcon();
  if (!_badgeInst || !_panelInst) return;
  _badgeInst.setState(state, false);
  _panelInst.setState(state, false);
}

// 连接状态卡片停留时长：看板娘一轮动画 1.5–2.6 秒，过场再占 0.56 秒——
// 够完整看一轮最长的「睡觉」再多一点；2.6 秒太短只扫一眼，5 秒以上又挡页面
const CONN_PANEL_HOLD = 3600;

function _scheduleConnPanelCollapse(panel) {
  if (_collapseTimer) clearTimeout(_collapseTimer);
  _collapseTimer = setTimeout(function () {
    _collapseTimer = null;
    if (panel) panel.classList.remove("expanded");
  }, CONN_PANEL_HOLD);
}

export function showConnPanel(title, desc) {
  var panel = document.getElementById("connPanel");
  var titleEl = document.getElementById("connPanelTitle");
  var descEl = document.getElementById("connPanelDesc");
  if (titleEl) titleEl.textContent = title || "";
  if (descEl) descEl.textContent = desc || "";
  if (!panel) return;
  panel.classList.add("expanded");

  // 鼠标停在卡片上（比如正在看动图）时不收起，移开后再重新计时
  if (!panel.dataset.holdHooked) {
    panel.dataset.holdHooked = "1";
    panel.addEventListener("mouseenter", function () {
      if (_collapseTimer) {
        clearTimeout(_collapseTimer);
        _collapseTimer = null;
      }
    });
    panel.addEventListener("mouseleave", function () {
      if (panel.classList.contains("expanded")) _scheduleConnPanelCollapse(panel);
    });
  }
  _scheduleConnPanelCollapse(panel);
}

export function updateConnBadge(state) {
  var badge = document.getElementById("connBadge");
  var text = document.getElementById("connBadgeText");
  if (badge) {
    badge.classList.remove("connected", "disconnected");
    if (state === 1) badge.classList.add("connected");
    else if (state === 0) badge.classList.add("disconnected");
  }
  if (text) {
    var labels = [
      t("status_conn_disconnected"),
      t("status_conn_connected"),
      t("status_conn_error"),
    ];
    text.textContent = labels[state] || "";
  }
}

export function connStateChange(state, animate) {
  if (_badgeInst) _badgeInst.setState(state, false);
  updateConnBadge(state);

  if (animate) {
    var titleKey = STATUS_STATE_KEYS.conn[state];
    showConnPanel(t(titleKey), t("status_icons_conn"));

    if (_panelInst) {
      _panelInst.setState(_panelInst.currentFrame, false);
      setTimeout(function () {
        if (_panelInst) _panelInst.setState(state, true);
      }, 400);
    }
  } else {
    if (_panelInst) _panelInst.setState(state, false);
  }
}

export function createBotStatusIcon(botCard) {
  var container = document.createElement("div");
  container.className = "bot-card-status";
  botCard.appendChild(container);
  return createStatusIcon(container, {
    group: "conn",
    size: "bot",
    showLabel: false,
  });
}

export function refreshConnBadgeText() {
  var badge = document.getElementById("connBadge");
  var text = document.getElementById("connBadgeText");
  if (!badge || !text) return;
  var state = 0;
  if (badge.classList.contains("connected")) state = 1;
  else if (badge.classList.contains("disconnected")) state = 0;
  text.textContent = t(STATUS_STATE_KEYS.conn[state]);
}

