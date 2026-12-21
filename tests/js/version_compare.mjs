// 版本号比较（PEP 440，含 post 段）—— node 侧回归。
//
// 用法: node version_compare.mjs <static/js 目录>
//
// 商店更新标记 / 版本列表排序依赖 cmpVer：旧实现把 post 版本排在正式版之前
// （rank: 正式版 Infinity > post 1），已安装 0.9.1 无法识别 0.9.1.post3 更新。

import path from "node:path";
import { pathToFileURL } from "node:url";

const staticJs = process.argv[2];
const failures = [];
let checks = 0;
const check = (name, cond, detail) => {
  checks += 1;
  if (!cond) failures.push(name + (detail ? "：" + detail : ""));
};

globalThis.window = globalThis;
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.document = {
  documentElement: { lang: "" },
  querySelector: () => null,
  querySelectorAll: () => [],
};

const { cmpVer } = await import(pathToFileURL(path.join(staticJs, "core", "utils.js")).href);

const cases = [
  ["0.9.1.post3", "0.9.1", 1],
  ["0.9.1", "0.9.1.post3", -1],
  ["0.9.1.post3", "0.9.1.post3", 0],
  ["0.9.1.post1", "0.9.1.post3", -1],
  ["0.9.1.post1", "0.9.1.post10", -1],
  ["0.9.1.post3", "0.9.2", -1],
  ["0.9.1.post1", "0.9.1.post1.dev0", 1],
  ["0.9.1.dev0", "0.9.1", -1],
  ["0.9.1a1", "0.9.1", -1],
  ["0.9.1.post1", "0.9.1-1", 0],
  ["0.9.1-1", "0.9.1", 1],
  ["1.0.post1", "1.0.1", -1],
  ["2.12.1-dev.1", "2.12.1", -1],
  ["2.12.1-dev.1", "2.12.1.dev1", 0],
  ["1.0", "1.0.0", 0],
  ["01.02", "1.2", 0],
  ["1.0.dev1", "1.0a1", -1],
  ["1.0a1.dev1", "1.0a1", -1],
  ["1.0a1.post1", "1.0a1", 1],
  ["1.0a1.post1", "1.0", -1],
  ["1.0.post1.dev0", "1.0", 1],
  ["1.0.post1.dev0", "1.0.post1", -1],
  ["1.0.alpha.1", "1.0a1", 0],
  ["1.0-rc-1", "1.0rc1", 0],
  ["1.0_preview2", "1.0rc2", 0],
  ["1.0.post-1", "1.0.post1", 0],
  ["1.0a-post2-dev3", "1.0a0.post2.dev3", 0],
  ["1.0+abc", "1.0", 1],
  ["1.0+abc", "1.0+ABC", 0],
  ["1.0+1", "1.0+abc", 1],
  ["1.0+abc.1", "1.0+abc", 1],
  ["1.0+abc.10", "1.0+abc.2", 1],
  ["1!1.0", "2.0", 1],
  ["1!1.0", "1!1.0.post1", -1],
  ["v1.0", "1.0.0", 0],
  ["", "1.0", -1],
  ["1.0", "not-a-version", 1],
];
for (const [a, b, want] of cases) {
  const got = cmpVer(a, b);
  check(`cmpVer(${a}, ${b}) = ${want}`, got === want, String(got));
}
const input = [
  "0.9.1",
  "0.9.1.post3",
  "0.9.1.post1",
  "0.9.1.dev0",
  "0.9.2",
  "0.9.1a1",
  "0.9.1.post1.dev0",
];
const wantOrder = "0.9.1.dev0|0.9.1a1|0.9.1|0.9.1.post1.dev0|0.9.1.post1|0.9.1.post3|0.9.2";
const sorted = input.slice().sort(cmpVer).join("|");
check("排序符合 PEP 440", sorted === wantOrder, sorted);

console.log(JSON.stringify({ ok: failures.length === 0, checks, failures }));
process.exit(failures.length ? 1 : 0);
