// ErisPulse Dashboard – core/uptime
// 在线历史采样（Uptime Kuma 式心跳条）：客户端按固定间隔记录 up/down，
// 环形保留最近 N 格；localStorage 持久化，跨刷新累积。

var SLOTS = 30;
var BUCKET = 60 * 1000;

// entries: [{ key, up }]；返回 { key: { slots, last } }
export function recordUptime(storeKey, entries) {
  var store = {};
  try {
    store = JSON.parse(localStorage.getItem(storeKey) || "{}") || {};
  } catch (e) {
    store = {};
  }
  var now = Date.now();
  var changed = false;
  (entries || []).forEach(function (en) {
    if (!en || !en.key) return;
    var rec = store[en.key] || { slots: [], last: 0 };
    if (!rec.last || now - rec.last >= BUCKET) {
      rec.slots.push(en.up ? 1 : 0);
      if (rec.slots.length > SLOTS) rec.slots = rec.slots.slice(-SLOTS);
      rec.last = now;
      store[en.key] = rec;
      changed = true;
    }
  });
  if (changed) {
    try {
      localStorage.setItem(storeKey, JSON.stringify(store));
    } catch (e) {}
  }
  return store;
}

export function uptimeHtml(rec) {
  if (!rec || !Array.isArray(rec.slots) || !rec.slots.length) return "";
  var slots = rec.slots;
  var up = 0;
  slots.forEach(function (v) {
    if (v) up++;
  });
  var pct = Math.round((up / slots.length) * 100);
  var cells = slots
    .map(function (v) {
      return '<i class="uptime-cell' + (v ? "" : " down") + '"></i>';
    })
    .join("");
  var tip = t("uptime_summary").replace("{pct}", pct).replace("{n}", slots.length);
  return (
    '<span class="uptime-strip" title="' +
    esc(tip) +
    '">' +
    cells +
    '<span class="uptime-pct">' +
    pct +
    "%</span></span>"
  );
}
