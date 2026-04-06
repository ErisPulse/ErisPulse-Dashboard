[English](README.md) | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | [日本語](README.ja.md) | [Русский](README.ru.md)

<div align="center">

<img src="https://raw.githubusercontent.com/ErisPulse/ErisPulse/main/.github/assets/ErisPulseLogo.png" width="180" alt="ErisPulse-Dashboard" />

# ErisPulse-Dashboard

**ErisPulse Web 管理面板 — 系统监控、模块管理、配置编辑、事件流查看**

<p>
  <a href="https://github.com/ErisPulse/ErisPulse/blob/main/LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue?style=for-the-badge" alt="License"></a>
  <img src="https://raw.githubusercontent.com/ErisPulse/.github/main/assets/badges/official.svg" alt="ErisPulse">
</p>

</div>

---

## 简介

ErisPulse Dashboard 是 ErisPulse 框架的官方 Web 管理面板模块。机器人部署到服务器后，状态监控、模块与适配器管理、实时事件流查看、配置与存储编辑均在浏览器中完成，无需命令行，也无需外部前端构建工具。

在线演示：[dashdemo.erisdev.com](https://dashdemo.erisdev.com)（Token 为 `demo`，数据为演示数据）。

## 核心特性

- **系统概览** — 版本、运行时间、CPU / 内存、存储与连接状态
- **Bot 管理** — 各平台连接状态与信息
- <img src="ErisPulse_Dashboard/static/res/emote/wave-static.webp" width="16" height="16" alt="" /> **会话收件箱** — 按会话的消息与事件时间线，支持检索、媒体渲染、面板内出站发送（SendDSL）与标准动作（ApiDSL）；同一会话有多个 Bot 时按 Bot 分会话（2.11.0+）
- **拓扑图谱** — 模块 / 适配器 / Bot 的归属连线与作用域（2.8.0+）
- <img src="ErisPulse_Dashboard/static/res/emote/gift-static.webp" width="16" height="16" alt="" /> **模块与插件** — 启停 / 重载模块与适配器，插件商店在线安装，包管理与 whl 上传
- <img src="ErisPulse_Dashboard/static/res/emote/question-static.webp" width="16" height="16" alt="" /> **权限与命令** — 主人系统、三维作用域（模块 / 身份 / 出站）、命令 ACL 与参数覆写（2.8.0+）
- **配置与存储** — 运行时编辑框架配置、驱动配置（按类目）与 CLI 命令清单、KV 数据与数据表
- **文件与日志** — 浏览器内编辑与预览文件；实时日志、生命周期事件与审计记录
- **集群与外观** — 多节点管控与远程重启；5 种界面语言、深色 / 浅色 / OLED、透感壁纸

## 外观与移动端

深色 / 浅色 / OLED 纯黑主题，赛璐璐动画风格皮肤，8 种强调色，背景图替换（界面半透明显示），字体上传替换，桌面通知。设置支持多设备同步，支持移动端浏览器。

## 截图

| | |
|---|---|
| **仪表盘** | **会话收件箱 · 消息** |
| ![](.github/assets/overview.png) | ![](.github/assets/transcript-messages.png) |
| **收件箱 · 事件** | **收件箱 · 调用 API** |
| ![](.github/assets/transcript-events.png) | ![](.github/assets/transcript-api.png) |
| **事件构建器** | **机器人** |
| ![](.github/assets/event-builder.png) | ![](.github/assets/bots.png) |
| **模块商店** |  |
| ![](.github/assets/module-store.png) |  |

## 安装

```bash
pip install ErisPulse-Dashboard

# 国内镜像
pip install -i https://pypi.tuna.tsinghua.edu.cn/simple ErisPulse-Dashboard
```

安装后模块将被 ErisPulse 框架自动发现并加载。

## 访问地址

安装并启动 ErisPulse 框架后，在浏览器中打开：

```
http://<host>:<port>/Dashboard/
```

其中 `<host>` 和 `<port>` 为 ErisPulse 框架的监听地址与端口。

## 认证

模块首次加载时会自动生成一个访问 Token，并输出到框架日志中：

```
[Dashboard] ╔══════════════════════════════════════════════╗
[Dashboard] ║           ErisPulse Dashboard                ║
[Dashboard] ║  访问地址: /Dashboard                       ║
[Dashboard] ║  访问令牌: <your-token-here>                 ║
[Dashboard] ║  令牌已保存至配置文件 Dashboard.token         ║
[Dashboard] ╚══════════════════════════════════════════════╝
```

为避免令牌泄露，仅在首次生成时在日志中明文输出。

打开 Dashboard 时需输入该 Token 完成认证。您也可以在配置文件中预设 Token：

```toml
[Dashboard]
token = "your-custom-token"
title = "ErisPulse Dashboard"
max_event_log = 500
```

## 配置项

| 配置键 | 类型 | 默认值 | 说明 |
|--------|------|--------|------|
| `Dashboard.title` | `str` | `"ErisPulse Dashboard"` | 面板标题 |
| `Dashboard.max_event_log` | `int` | `500` | 事件日志最大保留条数 |
| `Dashboard.git_auto_check` | `bool` | `true` | Git 直装包定期检查更新（包管理页可改） |
| `Dashboard.git_auto_upgrade` | `bool` | `false` | 检查到更新后自动升级 |
| `Dashboard.git_check_interval` | `int` | `6` | 检查间隔（小时） |
| `Dashboard.token` | `str` | 自动生成 | 访问 Token |

## 许可证

MIT
