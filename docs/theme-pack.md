# 主题包设计文档（Theme Pack）

> 主题包是一个 `.zip` 压缩包（或单个 `.css` 文件的简化形态），叠加在内置界面风格
> （`eris` 经典）之上，支持样式覆盖、资源引用、配置声明与 JS 入口点。
> 包内含可执行代码（theme.js），导入前必须经用户确认来源。

## 1. 定位与层级

| 层级 | 来源 | 说明 |
|---|---|---|
| 内置风格 | `data-ui-style="eris"` | 设置 › 外观 › 主题 ›「经典」；唯一内置风格（基础底座） |
| **主题包** | 用户导入的 `.zip` / `.css` | 叠加在内置风格之上，可整体换肤或微调 |
| 强调色 / 背景图 / 字体 | 设置 › 外观 | 内联覆盖（`ep_setting_*`） |
| 自定义 CSS | 设置 › 外观 › 自定义 CSS | 单用户就地微调，最高优先级 |

主题包**不替换**内置风格，而是后置覆盖——未命中选择器的规则完全继承当前风格。

主题包是**库**：可以同时保存多个，一次启用一个；「选择主题」中点选即切换，
卡面按钮可单独配置（有 config 声明时）或移除。

## 2. 包结构

### zip 形态

```
theme-pack.zip
├── theme.json        可选 · 清单与配置声明（缺省时读 theme.css 顶部注释）
├── theme.css         必需 · 样式覆盖
├── theme.js          可选 · JS 入口脚本
└── assets/           可选 · 图片 / 字体等资源（包内引用自动转 blob URL）
```

整个目录压缩（条目带一级目录前缀）同样可导入。

### 单文件 css 形态

一个 `.css` 文件即一个主题（无 theme.js / assets），清单写在文件顶部注释里，字段与
theme.json 相同：

```css
/*
{
  "name": "墨绿纸面",
  "author": "you",
  "version": "1.0.0",
  "description": "墨绿纸面风覆盖层",
  "config": { "radius": { "type": "number", "default": 12, "min": 0, "max": 20, "unit": "px", "label": "卡片圆角" } }
}
*/
:root { … }
```

清单须位于首条规则之前。名称取值顺序：theme.json > 顶部注释 > 文件名。

## 3. theme.json 清单

```json
{
  "name": "赛璐璐动画",
  "author": "you",
  "version": "1.0.0",
  "description": "赛璐璐动画风覆盖层",
  "config": {
    "accent":   { "type": "color",   "default": "#e63946", "label": "强调色" },
    "border":   { "type": "number",  "default": 3, "min": 1, "max": 8, "unit": "px", "label": "描边宽度" },
    "dither":   { "type": "boolean", "default": true, "label": "悬停斜纹高光" },
    "speed":    { "type": "select",  "default": "fast", "options": ["fast", "normal"], "label": "动效速度" },
    "greeting": { "type": "text",    "default": "", "label": "自定义欢迎语" }
  }
}
```

### config 字段类型

| type | 表单控件 | 额外字段 |
|---|---|---|
| `text` | 文本输入 | — |
| `number` | 数字输入 | `min` / `max` / `unit`（单位后缀，注入时拼接） |
| `color` | 颜色选择器 | — |
| `boolean` | 开关 | — |
| `select` | 下拉选择 | `options`（字符串数组） |

### 配置的两种消费方式

1. **CSS（推荐）**：每个配置项自动注入为根级 CSS 变量 `--tp-<key>`（number 类型
   自动拼接 `unit`），theme.css 直接写 `border: var(--tp-border) solid var(--tp-accent)`。
2. **JS**：`theme.js` 入口点收到的 `ctx.config` 为当前配置值对象（number 为数字、
   boolean 为布尔，不带 unit）。

用户在 设置 › 外观 › 主题 ›「主题配置」中修改，保存即生效（CSS 变量即时更新，
JS 收到 `onConfigChange`），并持久化到本机（`ep_theme_pack.config`）。

## 4. theme.js 入口点

theme.js 在样式注入后执行。约定入口对象（缺失的钩子自动跳过）：

```js
window.ErisPulseThemePack = {
  // 主题应用后调用（首次导入 / 开机恢复 / 换包）。ctx.config 为当前配置值。
  apply: function (ctx) {
    document.body.classList.add("my-pack");
  },

  // 用户修改配置并保存后调用
  onConfigChange: function (config) {},

  // 清除主题 / 切换其它主题前调用：移除事件监听、定时器与注入的 DOM
  remove: function () {
    document.body.classList.remove("my-pack");
  }
};
```

执行环境约束：无沙箱，theme.js 拥有页面完整权限；`sourceURL` 标记为
`themepack.js` 便于调试。重复应用（配置变更）不会重新执行脚本本体——
重新注入的只有 CSS 变量层，配置变化经 `onConfigChange` 通知。

## 5. 加载机制

1. 导入：读入文件 → 解包校验 → 确认对话框（显示名称 / 作者 / 版本 / 是否含 JS）
   → 追加进主题库 `localStorage["ep_theme_packs"]`
   （`[{id, name, meta, zip(包体字节 base64), config(当前值), added_at}]`，单包 base64 ≤ 4MB），
   启用中的主题记在 `localStorage["ep_theme_pack_active"]`。
2. 应用：`#epThemePackVars`（配置变量层）→ `#epThemePack`（theme.css）注入
   `<head>` 末尾；theme.js 注入 `<body>` 并调用 `apply(ctx)`。
3. 开机：`main.js` 启动序列 `themepackRestore()` 解包主题库并按启用项注入，配置一并恢复；
   旧版单主题记录（`ep_theme_pack`）自动迁移进库。
4. 选择「经典」= 停用主题包（移除注入，主题库保留）；移除单个主题包时若它正在启用则回落经典；
   同一包体重复导入不产生第二条记录。

## 6. 编写指南

### 6.1 用 CSS 变量做主题（推荐）

内置风格的全部颜色 / 圆角 / 阴影走 design token，改变量即可整体换肤：

```css
/* 例：把界面染成墨绿纸面 */
:root {
  --bg-p: #0f1f17;
  --bg-t: #16291f;
  --tx-p: #e6f2ea;
  --accent: #4ade80;
}
```

常用 Token（完整列表见 `css/base.css`）：`--bg-p / --bg-s / --bg-t`、
`--tx-p / --tx-s / --tx-t`、`--bd / --bd-h`、`--accent(-fill/-h/-rgb)`、
`--ok / --er / --wr / --pr / --sc` 三件套、`--radius-*`、`--ease`、`--shadow-*`。

内置颜色 token 块为零特指度，`:root` 写法即可同时覆写明暗两档；背景图模式下表面的
半透明值由这些实色 token 调和而来，无需额外处理。

### 6.2 消费包配置

```css
/* theme.json 声明的 config 自动成为 --tp-* 变量 */
.card {
  border: var(--tp-border, 3px) solid var(--tp-accent, #e63946);
}
```

### 6.3 修改动画

主题包可直接覆盖动效 keyframes 与时长变量（动画档位 `data-anim="off"` 时仍会被
关闭，遵守用户的动效偏好）：

```css
:root {
  --ease: cubic-bezier(0.2, 0, 0, 1);
}
.page.active {
  animation-duration: 0.18s;
}
```

或经 theme.js 切换全局动效档位（等效于设置 › 外观 › 动画效果）：

```js
ErisPulseThemePack.apply = function () {
  document.documentElement.setAttribute("data-anim", "playful");
};
ErisPulseThemePack.remove = function () {
  document.documentElement.removeAttribute("data-anim"); // 回落到用户设置
};
```

### 6.4 官方示例

`examples/` 目录提供可直接导入或作为编写模板的主题包（目录压缩为 zip 导入）：

- `theme-pack-example/` —— 完整规范示例（config 声明 + JS 入口点 + assets 引用）
- `theme-pack-cel/` —— 赛璐璐动画风（原内置风格转为主题包）
- `theme-pack-md3/` —— Material 表面风
- `theme-pack-sky/` —— 天蓝飘带（部署视频同款：飘带 + 四角星装饰层、粉色强调、墨蓝字）
- `theme-pack-single.css` —— 单文件形态（顶部注释内嵌清单）

## 7. 与其他外观机制的关系

| 机制 | 优先级（低→高） | 持久化 |
|---|---|---|
| 内置风格（data-ui-style，eris） | 1 | `ep_ui_style` |
| 强调色 / 背景图 / 字体 | 2（内联覆盖） | `ep_setting_*` |
| **主题包**（样式 + 配置变量 + JS） | 3（`#epThemePackVars` → `#epThemePack`） | `ep_theme_pack` |
| 自定义 CSS（外观页 textarea） | 4（`#customCss` 样式表） | `ep_setting_custom_css` |

同一选择器冲突时，后一层胜出。全局同步（一开全开）当前同步 `ep_ui_style` 与各
`ep_setting_*`；主题包本体暂不跨设备同步（体积不可控）。

## 8. 安全

- 不做沙箱：theme.js 拥有页面完整权限。导入对话框展示名称 / 作者 /
  「含可执行 JS」警示，导入前必须确认来源。
- 存储上限：zip base64 ≤ 4MB；超限请精简包内容或改用单 CSS 外链资源。
