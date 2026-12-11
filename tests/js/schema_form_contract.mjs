// 统一配置表单契约——node 侧冒烟。
//
// 用法: node schema_form_contract.mjs <static/js 目录>
//
// 锁定三个配置面（组件/框架/驱动）共用同一声明式渲染器与 DOM 契约：
// .fw-row.sf-row > .fw-label(+fw-desc) + .fw-control，控件全宽（sf-input-wrap），
// required 标记、url/password 控件、select 选项来自 schema 且带 data-prev；
// 框架面走 data-fk/data-tp（不进组件脏键跟踪）并保留未知键徽标与重置按钮；
// 驱动面 backend 只列已注册驱动、schema 驱动字段、商店索引可安装条目。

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
const elements = {};
const makeElement = (id) =>
  (elements[id] = {
    id,
    innerHTML: "",
    dataset: {},
    style: {},
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    querySelector: () => null,
    querySelectorAll: () => [],
    scrollIntoView() {},
  });
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.t = (k) => k;
globalThis.esc = (s) => String(s);
globalThis.document = {
  addEventListener() {},
  querySelector: () => null,
  querySelectorAll: () => [],
  getElementById: (id) => elements[id] || makeElement(id),
  createElement: () => makeElement("tmp"),
  documentElement: { getAttribute: () => null },
};
globalThis.applyI18n = () => {};
globalThis.EYE_OPEN_SVG = "<svg></svg>";
globalThis.EYE_CLOSED_SVG = "<svg></svg>";
globalThis.cfgAttachFilter = () => {};
globalThis._cfgDirtyKeys = new Set();
globalThis.ensureStoreIndex = async () => storeIndex;
globalThis.api = async (url) => {
  if (url === "/api/drivers") return driversData;
  return {};
};

const sf = await import(
  pathToFileURL(path.join(staticJs, "components", "schema-form.js")).href
);
const fw = await import(
  pathToFileURL(path.join(staticJs, "pages", "framework.js")).href
);
const drv = await import(
  pathToFileURL(path.join(staticJs, "pages", "drivers.js")).href
);

// ── 1. 共享渲染器字段行契约 ──
{
  const html = sf.renderSchemaField(
    "endpoint",
    { type: "string", widget: "url", description: "服务地址", required: true },
    "https://example.com/hook",
    "T",
    { saveFn: "save" },
  );
  check("字段行双类名 fw-row sf-row", /class="fw-row sf-row/.test(html));
  check("label 组 fw-label sf-label", /class="fw-label sf-label"/.test(html));
  check("描述在 label 组内", /fw-desc/.test(html) && html.indexOf("fw-desc") < html.indexOf("fw-control"));
  check("控件组 fw-control sf-control", /class="fw-control sf-control"/.test(html));
  check("url 控件 type=url", /type="url"/.test(html));
  check("required 标记", /fw-req/.test(html));
  check("保存按钮走全局图标按钮", /btn-icon sf-save-btn/.test(html));
  check("控件全宽包裹 sf-input-wrap", /sf-input-wrap/.test(html));
  check("键属性 data-ackey", /data-ackey="T\.endpoint"/.test(html));
}
{
  const html = sf.renderSchemaField(
    "token",
    { type: "string", secret: true, description: "d" },
    "***",
    "T",
    {},
  );
  check("secret 走 password 掩码控件", /type="password"/.test(html) && /data-secret="1"/.test(html));
  check("掩码值原样回显", /value="\*\*\*"/.test(html));
}
{
  const html = sf.renderSchemaField(
    "mode",
    { type: "string", widget: "select", options: ["a", "b"], description: "d" },
    "b",
    "T",
    { saveFn: "save" },
  );
  check("select 选项来自 schema", /<option value="a"/.test(html) && /<option value="b" selected/.test(html));
  check("select 带 data-prev", /data-prev="b"/.test(html));
}
{
  const html = sf.renderSchemaFields(
    {
      x: { type: "string", description: "d", group: "g1", order: 1 },
      y: { type: "string", description: "d", group: "g2", order: 1 },
    },
    {},
    "T",
    { groupLabels: { g1: "组一" } },
  );
  check("多分组出分组头（仅 section 名）", /sf-group-title/.test(html) && /组一/.test(html) && /g2/.test(html));
}

// ── 2. 框架面：兜底描述表与声明式 schema 都走统一行 ──
{
  const html = fw.renderFwSection({
    key: "server",
    values: {
      host: { value: "0.0.0.0", known: true },
      port: { value: 8000, known: true },
      auto_start: { value: true, known: true },
      weird: { value: 1, known: false },
    },
  });
  check("框架行 sf-row", /sf-row/.test(html));
  check("框架键属性 data-fk", /data-fk="ErisPulse\.server\.host"/.test(html));
  check("框架不进组件脏键跟踪（无 data-ackey）", !/data-ackey/.test(html));
  check("未知键徽标保留", /fw-row-unknown/.test(html) && /fw-unknown-badge/.test(html));
  check("重置按钮保留", /sf-reset-btn/.test(html) && /resetFwField/.test(html));
  check("布尔走 switch 即时保存", /type="checkbox"[^>]*onchange="saveFwConfig/.test(html));
}
{
  const html = fw.renderFwSection({
    key: "framework",
    values: {},
    schema: {
      fields: {
        enable_lazy_loading: { type: "boolean", widget: "switch", default: true, description: "懒加载", order: 1 },
        strict_mode: { type: "integer", widget: "select", options: [0, 1, 2], default: 0, description: "严格模式", order: 2 },
      },
    },
  });
  check("框架 schema 字段渲染", /data-fk="ErisPulse\.framework\.enable_lazy_loading"/.test(html));
  check("schema 默认值生效（switch 开）", /\schecked/.test(html));
  check("schema select 数字类型透传", /data-fk="ErisPulse\.framework\.strict_mode"[^>]*data-tp="integer"/.test(html));
}

// ── 3. 驱动面：schema 驱动 + 旧 SDK 兜底 + backend 只列已注册 + 可安装条目 ──
var driversData = {
  success: true,
  backend: "sqlite",
  use_global_db: false,
  categories: {
    storage: {
      drivers: [
        {
          name: "sqlite",
          schema: { fields: { busy_timeout: { type: "integer", default: 5000, description: "锁等待超时", order: 1 } } },
          values: {},
          active: true,
          registered: true,
          packages: [],
          package: "erispulse",
        },
        {
          name: "mysql",
          schema: null,
          values: { host: "db.local" },
          active: false,
          registered: false,
          packages: ["ErisPulse-Storage-MySQL"],
          package: "ErisPulse-Storage-MySQL",
        },
      ],
    },
    client: { drivers: [] },
    server: { drivers: [] },
  },
};
var storeIndex = {
  drivers: {
    MySQL: { package: "ErisPulse-Storage-MySQL" },
    Redis: { package: "ErisPulse-Storage-Redis" },
  },
};
{
  makeElement("drvConfigBody");
  await drv.loadDriverConfig();
  const html = elements.drvConfigBody.innerHTML;
  check("驱动 schema 字段走统一行", /data-ackey="ErisPulse\.storage\.sqlite\.busy_timeout"/.test(html) && /sf-row/.test(html));
  check("schema 默认值回显", /value="5000"/.test(html));
  check("旧 SDK 兜底字段渲染", /data-ackey="ErisPulse\.storage\.mysql\.host"/.test(html) && /value="db\.local"/.test(html));
  const sel = /<select[^>]*data-ackey="ErisPulse\.storage\.backend"[^>]*>([\s\S]*?)<\/select>/.exec(html);
  check("backend 渲染成统一 label 行下拉", !!sel);
  if (sel) {
    const values = [...sel[1].matchAll(/<option value="([^"]*)"/g)].map((m) => m[1]);
    check("backend 只列已注册驱动", JSON.stringify(values) === JSON.stringify(["sqlite"]), JSON.stringify(values));
  }
  check("商店索引可安装条目（未列驱动）", /drv_installable/.test(html) && /data-packages="ErisPulse-Storage-Redis"/.test(html));
  check("已列驱动不重复进可安装区", !/data-packages="ErisPulse-Storage-MySQL"[^>]*id="drvInstallStatus/.test(html) && !/id="drvInstallStatus_mysql"/.test(html));
  check("描述性 prose 已移除", !html.includes("fw_storage_card_mysql_desc") && !html.includes("fw_storage_card_sqlite_desc"));
  check("use_global_db 行保留", /data-ackey="ErisPulse\.storage\.use_global_db"/.test(html));
}

console.log(JSON.stringify({ ok: failures.length === 0, checks, failures }));
process.exit(failures.length ? 1 : 0);