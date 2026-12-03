# ErisPulse 设计语言（EP Design Language）

> 版本 1.1 · 2026-10 · 适用于 ErisPulse Dashboard 及所有家族模块（如 QvQChat Dashboard）与第三方模块视图。
> 本文档是 Dashboard 内置页面、组件库与主题系统的唯一视觉契约。改样式先读这里。

---

## 0. 一句话概括

**深浅双主题的扁平悬浮卡片界面：内容浮于纸面，1px 边框分层，柔和 accent 点睛，无渐变无炫技。**

---

## 1. 设计原则

1. **家族一致性** —— 所有 ErisPulse 家族界面共享同一套 token 与组件语义。用户在任意家族模块间切换不应感到"换了个产品"。
2. **内容优先，装饰克制** —— 界面为数据服务。不用渐变、不用玻璃拟态叠层、不用大阴影；层级靠背景三层 + 1px 边框表达。
3. **悬浮卡片空间语言** —— 页面是"纸面"（`--bg-p`），一切容器是浮在纸面上的"卡片"（`--bg-t` + 1px 边框 + 大圆角），四周保留呼吸间隙。
4. **全主题无差别** —— 任何视觉决策必须同时在 light / dark / auto / OLED / cel 皮肤 / 主题包 / 双档密度下成立。做不到就不做。
5. **为背景图让利（透感优先）** —— 用户设置了背景图时，界面必须"让出"背景：表面层转为半透明，背景图在卡片之间与卡片之后持续可见。不透明实底只允许出现在无背景图的默认状态。可读性靠 accent 派生遮罩 + 局部 blur 兜底，而不是把表面重新涂实。
6. **动效有目的** —— 只有三类动效：进入（弹入）、指向（hover 上浮）、反馈（按压）。总时长 75ms–250ms，永远尊重 `prefers-reduced-motion`。

---

## 2. Design Tokens

所有视觉决策只用 token，**禁止硬编码色值/圆角/阴影**（微缩示意内容等确实无法变量化的除外）。

### 2.1 色彩

| Token | 语义 | Light | Dark |
|---|---|---|---|
| `--bg-p` | 页面纸面（最底层） | `#f6f7f9` | `#0f1115` |
| `--bg-s` | 次级底（hover 面/凹槽） | `#eef0f3` | `#161a20` |
| `--bg-t` | 卡片面（surface） | `#ffffff` | `#1c2027` |
| `--tx-p` / `--tx-s` / `--tx-t` | 文字三级 | `#1c2430` / `#5b6b7c` / `#96a1ad` 系 | 反向 |
| `--bd` / `--bd-h` | 边框 / hover 边框 | `#e3e7ec` / `#cdd4dc` 系 | `#262c35` 系 |
| `--accent` | 强调色（默认 EP 蓝） | `#4aa3dd` | `#6a9df0` |
| `--accent-soft` | **签名 token**：accent 14% 透明柔和底，选中/hover 态专用 | 自动派生 | 自动派生 |
| `--accent-fill` | 实心填充（主按钮底） | 跟随 accent | |
| `--ok-*` `--er-*` `--wr-*` `--pr-*` `--sc-*` | 语义色（各含 `-c` 文字/`-bg` 底/`-bd` 边框） | 低透明底 + 同色边框 + 实色文字 | |

**禁令**：无渐变（全站 0 处 `linear-gradient`）；无蓝紫渐变配色；OLED 档 `--accent-soft` 提到 18% 保可见性。

### 2.2 圆角阶梯

| 层级 | Token | 值 |
|---|---|---|
| 悬浮面板（侧栏/顶栏） | `--radius-panel` | 20px |
| 模态框 | `--radius-xl` | 20px |
| 卡片 / 大浮层 | `--radius-lg`→16 档 | 16px |
| stat 卡 / toast | | 14px |
| 菜单 / 下拉 | `--radius-md` | 10px |
| 按钮 / 输入框 / 导航项 | | 10px |
| 小件（kbd、code） | `--radius-xs`/`--radius-sm` | 6/8px |
| 胶囊 / 圆 | | 999px / 50% |

### 2.3 间距节奏

- 外壳呼吸间隙：`--gap-shell: 18px`（cel 皮肤 14px）
- 区块之间：14px（页面内 `> * + *` 级联）
- 组件内部：8–12px；卡片 padding 18–20px
- 基准网格 4px，禁止 3/7/13px 类非整数节奏

### 2.4 阴影与边框

- 默认**无阴影**（扁平），层级 = 背景色差 + 1px `--bd`
- 悬浮/hover 才有 `--shadow-hover`（`0 6px 18px -8px` 级别柔影）
- cel 皮肤例外：硬位移阴影 `4px 4px 0 var(--cel-ink)`，按下阴影归零

### 2.5 动效

- 时长档位：75ms（cel/微反馈）/ 150ms（tooltip、色彩）/ 180–220ms（弹入、位移）
- 缓动：`--ease-smooth`（常规）、`--ease-soft-spring`（弹入）
- **三个签名动效**：
  1. hover 上浮：`translateY(-1px)`（按钮、可点卡片）
  2. 浮层弹入：`scale(0.96) translateY(8px) → 1`（modal、菜单、搜索面板）
  3. 焦点柔光环：`box-shadow: 0 0 0 3.5px var(--accent-soft)`

### 2.6 透感体系（背景图模式）

用户设置背景图后（`html.bg-image` 由外观系统挂载），表面 token 全线转为半透明派生，**一切样式为背景图让利**：

| 层 | 默认（无背景图） | 背景图模式 |
|---|---|---|
| 页面纸面 `--bg-p` | 实色 | 基本透明（≤40% 不透明度），背景图直接可见 |
| 次级底 `--bg-s` | 实色 | ~62-78% 不透明度（按档位） |
| 卡片面 `--bg-t` | 实色 | ~82-92% 不透明度（按档位），**平面半透明、无 blur** |
| 模态/下拉浮层 | 实色 | 半透明 + `blur(12px)`（全站仅此两类允许 blur） |
| 文字/边框/语义色 | 不变 | **不变**（保证对比度） |

**v1.2 修订（平面透感）**：透感 = 干净的平面半透明，不是玻璃拟态。header/侧栏/卡片/统计卡一律不加 backdrop-filter——大面积 blur 是"浑浊感"的来源；只有真正浮在内容之上的模态框与下拉菜单允许轻 blur 兜底可读性。透感三档（轻/标准/强）只调不透明度，不调 blur。

实现约定：
- 透明度统一用 `color-mix(in srgb, <底色> X%, transparent)` 派生，集中在 `html.bg-image` 一处覆写——组件层零改动即全局生效
- 可读性兜底：背景图之上由外观系统叠加 accent/主题派生的半透明遮罩层（现有 `body::before` 遮罩机制增强），禁止靠把卡片重新涂实来解决看不清
- **OLED**：黑底透明会发灰，卡片面透明度降到 ~92%，遮罩加深；**cel 皮肤**：不透明、无 blur（纸面风格例外）
- 主题包与模块自定义样式照常覆写 token，自动继承透感

---

## 3. 空间与布局

### 3.1 悬浮壳（App Shell）

```
┌─────────────────────────────────────────┐
│ ┌─────────────────────────────────────┐ │  ← 顶栏卡片（radius-panel）
│ └─────────────────────────────────────┘ │
│ ┌────────┐  ┌────────────────────────┐ │
│ │        │  │  页面标题 + 描述         │ │  ← 内容区（透明，卡片浮于纸面）
│ │ 侧栏    │  │  ┌────┐ ┌────┐ ┌────┐  │ │
│ │ 面板    │  │  │卡片 │ │卡片 │ │卡片 │  │ │
│ │        │  │  └────┘ └────┘ └────┘  │ │
│ └────────┘  └────────────────────────┘ │
└─────────────────────────────────────────┘
     ↑ 四周与区块间 --gap-shell 呼吸间隙，露出 --bg-p
```

- `.app.authed`：`padding + gap: var(--gap-shell)`，`display: flex; column`
- 顶栏 = 独立卡片；侧栏 = 独立面板（sticky，独立滚动）
- 移动端 ≤768px：回到全宽 header + 全高抽屉侧栏（hamburger/overlay 机制不变）

### 3.2 侧边栏

- 宽度三态：展开 232 / compact 196 / collapsed 66
- **导航项 = 圆形图标卡 + 文字**：`.nav-item > .nav-ico(svg) + span`
  - `.nav-ico`：28px 圆、`--bg-s` 底、svg 15px
  - hover：ico 底变 `--accent-soft`；active：ico `--accent-soft` + svg/文字 accent + 600 字重，**不加药丸底**（状态集中在 ico 上）
- 折叠态 = 悬浮圆形图标列，hover 出气泡 tooltip（`data-tip`，由 i18n 同步）
- cel 皮肤：ico 变方形墨面小卡，active 黄底

### 3.3 页面骨架

每个页面统一节奏：

```
.page > h1.page-title + p.page-desc
      > 卡片流（区块间 14px）
```

统计区用网格（`repeat(auto-fit, minmax(...))` 自适应），表格卡全宽，操作区右对齐。

---

## 4. 组件规范

| 组件 | 规范要点 |
|---|---|
| 按钮 `.btn` | radius 10；primary = `--accent-fill` 实底白字；ghost = 透明+边框；hover `-1px` 上浮；cel 下硬阴影按压位移 |
| 表单输入 `.ep-input/.ep-select` | radius 10；focus = accent 描边 + 3.5px 柔光环 |
| 卡片头部搜索 | 无边框、直角、透明底；hover / focus-within 使用 `--bg-s`，输入本体不叠加聚焦光环 |
| 全局搜索面板输入行 | 顶部通栏、直角；与结果列表以底部分隔线相接，圆角和聚焦描边由外层面板承担 |
| 卡片 `.card` | `--bg-t` + 1px `--bd` + radius 16 + padding 18-20；hover 只加深边框色（可点卡片才上浮）；卡片头 = 标题左 + 操作右，底部 1px 分隔 |
| 统计卡 `.stat-card` | radius 14；数值 `--tx-p` 大字重 + 标签 `--tx-t` 小字 |
| 徽标/Chip | 胶囊 999；语义色三件套（低透明底+同色边+实色字） |
| Toast | 右下角，radius 14，滑入；成功/危险语义变体 |
| 模态 | 遮罩 `--modal`；卡片 radius 18-20 + 弹入动画；点击遮罩关闭 |
| 下拉/菜单 | radius 12 + `--shadow-hover` + 弹入；挂 body 定位 |
| 空状态 | 居中图标（stroke SVG，`--tx-t`）+ 一句话 + 可选行动按钮；**每个列表页必须有**；默认由看板娘表情顶替线性图标，需要线性图标时加 `data-emote="none"` |
| 看板娘表情 `.empty-mascot` / `<img data-emote>` | 透明底动图 WebP（显示尺寸 ×2 出图、15fps、质量 75、近似重复帧已合并）；空状态出现时自动注入，`data-emote` 指定表情；首页紧凑空态（`.ev-empty-mini` / `.ev-filter-empty`）不注入；系统「减少动态效果」时自动换静态首帧；浅色主题垫 `--bg-s` 圆角底，深色不垫 |
| 加载态 | 骨架占位（`--bg-s` 块 + 呼吸动画）优先于 spinner |
| 滚动条 | 全局镂空胶囊（transparent border + background-clip），hover 变 accent |
| 图标 | stroke SVG、viewBox 24、stroke-width 2、linecap/join round；导航内 15-16px |

### 4.1 看板娘表情

看板娘动图只出现在三类位置：**状态表达**（顶栏连接状态面板、登录卡、首页健康卡）、**空状态**、**一次性提示**（更新弹窗）。toast、表格行、按钮、导航里不放——首屏同时播放的动图不超过两处。

- 取图一律走 `emoteImgHtml(name, size)` 或 `<img data-emote="name">`，不手拼 `res/emote/` 路径：减少动态效果的静态回退、浅色主题垫底都只在这条入口上生效
- 现有表情：`wave` 挥手（欢迎）、`cry` 哭（出错）、`blank` 呆（暂无数据）、`question` 问号（搜不到）、`gift` 礼物（有新版本）；连接状态三态在 `res/conn/`
- 新增表情：源图裁掉四周透明边后按显示尺寸 2 倍出图，同时产出 `名字.webp`（动图）与 `名字-static.webp`（静态首帧，取循环 65% 处——道具多在中后段才出现），两者成对入库
- 状态面板这类常驻位按状态懒加载：初始态立即取图，其余状态切换到时再取
- 模块视图（iframe）里没有这套注入，模块自带的空状态保持线性图标
### 4.2 贴纸卡与登录页

看板娘不是「一张贴在界面上的图」，而是一枚**贴纸卡**：粗白框 + 粉色晕圈 + 天蓝斜纹台 + 四角星。表情包是半身像，裸放会显得孤零，放进卡里才有舞台；空状态、顶栏连接状态位、登录页统一用这套。

- 标记：`<div class="mascot-card"><div class="mascot-card-stage">…三颗 .mascot-spark…<img data-emote="…"></div></div>`；尺寸由 `--mc-size` 控制，空状态用 `.mascot-card-sm`（132）
- 小尺寸场景（会话列表 `.tr-session-empty`、首页健康行）自动退化为裸表情，不铺台面
- 颜色全部走 token：`--mc-frame` / `--mc-edge` / `--mc-halo` / `--mc-sky` / `--mc-sky-2` / `--mc-spark`；深色主题是夜空蓝版本
- 登录页（参考部署视频的版式）：`--login-field` 天蓝底 + 两条对角飘带 + 四角星，卡片左表单右贴纸卡；窄屏（≤720）贴纸卡收到表单上方并缩到 136px，关闭看板娘时回到单列

**体积预算**：表情动图只保留常用几张，按「显示尺寸 ×2」出图（顶栏 128、登录卡 320、空状态 144），12–15fps、画质 80–85，合计约 1.5MB。浏览器播放动图时每帧都要解码进内存，小图位不要用原图。

- **总开关**：设置 › 外观 ›「看板娘表情」（`ep_setting_mascot`，默认开启，随全局外观同步 / 导出）。关闭后根节点挂 `data-mascot="off"`，界面整体回到正式样式——表情全部隐藏且不再取图，空状态回到线性图标，连接状态位换成 `.status-icon-glyph`（中性圆槽 + 电源 / 对勾 / 警示），登录卡只留字标，更新弹窗回到下载图标。任何新表情都必须能被这个开关关掉：只经由上面的入口出图，不要绕开
- 顶栏连接状态卡片在状态变化时停留 3.6 秒（看完一轮最长的动图再多一点），鼠标停在卡片上时不收起

---

## 5. 主题与皮肤机制

- 载体全部是 CSS 变量：`[data-theme]`、`[data-oled]`、`[data-density]`、`[data-ui-style]`、主题包（zip → theme.css 覆写）
- **换肤 = 换 token，不动结构**。cel 皮肤证明了纯 token 覆写可换整套气质（直角/硬阴影/抽帧/红 accent）
- 运行时换 accent 只改 `--accent*`，`--accent-soft` 经 `color-mix` 自动跟随
- 新组件必须只用 token 书写，否则会破坏主题包与 cel

---

## 6. 模块开发者指南（对外契约）

Dashboard 通过 `sdk.register_view(...)`（见 `docs/module-view-registration.md`）为模块提供页面接入，**模块无需自带基础样式**即自动获得全部设计语言：

- **自动获得**：导航项（圆形图标卡 + tooltip + i18n）、页面容器、全部 token、全部主题（明暗/OLED/cel/主题包）、组件类（`.card/.btn/.ep-input/.chip/...`）
- `icon_svg` 规范：stroke SVG、`viewBox="0 0 24 24"`、`stroke="currentColor"`、`stroke-width="2"`、不写死宽高（容器约束为 15px）
- `css_content`/`js_content` 约定：只写模块私有样式/逻辑；**优先复用 token 与组件类**，勿覆写 `.nav-item/.card/.btn` 等全局类
- 想换 accent/主题的用户侧能力（设置页）对模块视图同样生效，模块不要自建色彩体系

### 6.1 视觉契约红线（违反 = 用户体验倒退，见下方反例）

1. **禁改壳层**：模块 JS 不得触碰 `document.documentElement` 的 class/style（`bg-image`、`--bg-p` 等）与 `document.body` 的背景。壳层有自愈看门狗（2.5s 回滚），改了也会被弹回，且期间用户会看到整页闪白。
2. **表面只用 token**：卡面 `var(--bg-t)`、页面底 `var(--bg-p)`、边框 `var(--bd)/--bd-h`。禁硬编码 `#fff/#000/#0f1115` 等色值——主题切换（明/暗/OLED/主题包）时模块必须跟随变色。
3. **圆角只用 token**：`--radius-xs/sm/md/lg`，不写裸 px。
4. **组件复用清单**（有现成的不要手写）：
   - 状态徽章 → `.chip chip-ok/wr/er`（勿自造 pill）
   - 统计卡 → `.stat-card`（icon + `.stat-val` + `.stat-label`），数字自动等宽
   - 空态 → `.empty-state`（自动带看板娘表情，`data-emote` 指定表情；+ 可选 `.empty-action` 按钮）
   - 看板娘表情 → `emoteImgHtml(name, size)` 或 `<img data-emote="name">`（可用表情见 §4.1），勿手拼图片路径
   - 页内导航 tab → `.view-toggle.pkg-tabs > .view-btn.pkg-tab`（激活态全站统一 accent-soft，见 overrides.css）
   - 互斥选项（非导航）→ `.settings-seg`
5. **pill 密度红线**：一张实体卡上状态类 pill ≤ 2 个。连接态用头像角标点表达，运行态才用 pill（参考 bots 页）。
6. **禁大面积 blur / 渐变 / 阴影堆叠**（§7 反例红线同样适用于模块）。

**反例（已发生，勿重演）**：
- 某服务器管理模块在浅色主题下渲染硬编码深色面板 → 与外壳撞色，像嵌了外部 iframe；
- 某表情包模块清掉了壳层背景 → 整页变白（看门狗已兜底，但根因在模块）。

---

## 7. 血统与参考

- **家族基线**：QvQChat Dashboard（同一 token 体系与签名手法的首个同源实现）
- **布局参考**：LangBot / AstrBot / Koishi 面板（统计网格、表格密度、设置页组织方式）
- **手法参考**：stylekit.top（glassmorphism 的克制浮层、dark mode 的边框点亮——只取手法，不取材质与配色）
- **反例红线**：蓝紫渐变、玻璃拟态大面积 blur、Bootstrap 灰、拟物阴影
