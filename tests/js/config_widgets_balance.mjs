// 配置控件 HTML 结构完整性——node 侧冒烟。
//
// 用法: node config_widgets_balance.mjs <static/js 目录>
//
// 回归背景：list / kv 控件的返回值漏了收尾的 </div>，浏览器会把后续字段
// 全部吞进该 div 里（QvQChat 这类字段多的模块表现为所有字段横向挤成一排、
// 卡片背景消失）。这里对每个控件做两层检查：单字段渲染后 div 必须完全闭合；
// 与后续字段拼接后，后续字段不能被吞进前一个字段内部。

import path from "node:path";
import { pathToFileURL } from "node:url";

const staticJs = process.argv[2];
const failures = [];
let checks = 0;
const check = (name, cond, detail) => {
  checks += 1;
  if (!cond) failures.push(name + (detail ? "：" + detail : ""));
};

// ── 最小浏览器环境桩 ──
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.t = (k) => k;
globalThis.esc = (s) => String(s);
globalThis.document = {
  addEventListener() {},
  querySelector: () => null,
  querySelectorAll: () => [],
  getElementById: () => null,
  documentElement: { getAttribute: () => null },
};
globalThis.applyI18n = () => {};
globalThis.EP = { createMultiSelect: () => ({}) };
// core/state.js 挂在 window 上的图标常量（密码控件用）
globalThis.EYE_OPEN_SVG = "<svg></svg>";
globalThis.EYE_CLOSED_SVG = "<svg></svg>";

const cc = await import(
  pathToFileURL(path.join(staticJs, "pages", "component-config.js")).href
);
const render = (fields, values) =>
  cc.renderAdapterSchemaFields(fields, values || {}, "T", { saveFn: "save" });

// div 深度：结束时必须回到 0（负数说明多关了，正数说明没闭合）
const divDepth = (html) => {
  let depth = 0;
  for (const m of html.matchAll(/<\/?div\b[^>]*>/g)) {
    depth += m[0][1] === "/" ? -1 : 1;
  }
  return depth;
};
// 一个 fw-row 是否完整包含（开闭次数一致且内部不残留）
const rowBalanced = (rowHtml) =>
  (rowHtml.match(/<div\b/g) || []).length ===
  (rowHtml.match(/<\/div>/g) || []).length;

const KINDS = [
  "text",
  "textarea",
  "password",
  "number",
  "slider",
  "color",
  "date",
  "time",
  "datetime",
  "switch",
  "select",
  "multiselect",
  "kv",
  "list",
];

const valueFor = (w) =>
  w === "kv"
    ? { k: "v" }
    : w === "list"
      ? ["a", "b"]
      : w === "multiselect"
        ? ["a"]
        : w === "switch"
          ? true
          : w === "number" || w === "slider"
            ? 1
            : "x";

// ── 1. 单控件：div 必须闭合 ──
for (const w of KINDS) {
  const html = render(
    { f: { type: "string", widget: w, description: "d", options: ["a", "b"] } },
    { f: valueFor(w) },
  );
  check(`单字段 ${w}：div 闭合`, divDepth(html) === 0, "深度=" + divDepth(html));
  check(`单字段 ${w}：只有一个 fw-row`, (html.match(/class="fw-row/g) || []).length === 1);
}

// ── 2. list / kv 在前，后续字段不能被吞 ──
for (const w of ["list", "kv", "multiselect"]) {
  const html = render(
    {
      a: { widget: w, order: 1, options: ["a", "b"], description: "d" },
      b: { widget: "text", order: 2, description: "d2" },
    },
    { a: valueFor(w), b: "y" },
  );
  check(`两字段 ${w}+text：div 闭合`, divDepth(html) === 0, "深度=" + divDepth(html));
  // 每个 fw-row 片段自身必须配平 —— 第二个字段若被吞进第一个，第一个片段
  // 的 div 数会包含两份
  const rows = html.split('<div class="fw-row').slice(1);
  check(`两字段 ${w}+text：字段未被吞`, rows.length === 2, "fw-row 数=" + rows.length);
  if (rows.length === 2) {
    // split 吃掉了开标签，补回来再数
    check(`两字段 ${w}+text：首字段自身配平`, rowBalanced('<div class="fw-row' + rows[0]), "首段 div 不平衡");
  }
}

// ── 2.5 对象类型字段：json 别名 / 未声明控件 / text 兜底都不得出现 [object Object] ──
{
  const schema = {
    declared: { type: "object", widget: "json", description: "TTS 声明的 json 控件" },
    undeclared: { type: "object", description: "未声明控件的对象字段" },
    asText: { type: "object", widget: "text", description: "声明成 text 的对象字段" },
  };
  const html = render(schema, {
    declared: { timeout: 30 },
    undeclared: { host: "x" },
    asText: { nested: { a: 1 } },
  });
  check("对象字段不出现 [object Object]", !html.includes("[object Object]"), "出现了");
  check("json 别名渲染成 kv 编辑器", html.includes('data-kvgroup="T.declared"'), "");
  check("未声明控件的对象字段也走 kv", html.includes('data-kvgroup="T.undeclared"'), "");
  check("声明 text 的对象字段渲染为 JSON 文本", html.includes("\"nested\"") || html.includes("nested"), "值被 String() 了");
  check("kv 值列按 JSON 还原类型", html.includes('value="30"'), "数字值变成了字符串");
}

// ── 3. 多字段混合（复刻文档里字段多的模块）──
{
  const fields = {};
  const values = {};
  for (let i = 0; i < 40; i++) {
    const w = KINDS[i % KINDS.length];
    fields["f" + i] = {
      type: "string",
      widget: w,
      description: "描述 " + i,
      group: "chat",
      order: i,
      options: w === "select" ? ["a", "b"] : undefined,
    };
    values["f" + i] = valueFor(w);
  }
  const html = render(fields, values);
  check("40 字段混合：div 闭合", divDepth(html) === 0, "深度=" + divDepth(html));
  check(
    "40 字段混合：每个字段一个 fw-row",
    (html.match(/class="fw-row/g) || []).length === 40,
    String((html.match(/class="fw-row/g) || []).length),
  );
}

console.log(JSON.stringify({ ok: failures.length === 0, checks, failures }));
process.exit(failures.length ? 1 : 0);
