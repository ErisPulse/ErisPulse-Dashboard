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

ErisPulse Dashboard 是 ErisPulse 框架的官方 Web 管理面板模块。通过浏览器即可监控框架运行状态、管理模块与适配器、查看实时事件流、编辑配置和存储数据，无需依赖任何外部前端构建工具。

## 核心特性

- **系统概览** — 框架版本、运行时间、适配器与模块状态一目了然
- **Bot 管理** — 查看所有平台的 Bot 连接状态与信息
- **拓扑图谱** — 可视化模块 / 适配器 / Bot 及其资源与作用域的归属连线关系（需 ErisPulse 2.8.0+）
- **模块管理** — 启用、禁用、加载模块与适配器
- **插件商店** — 浏览远程包仓库，在线安装依赖包
- **主人系统** — 管理框架主人，支持全局或按平台设置权限，展示身份源 Provider 归属
- **作用域管理** — 三维控制面（模块绑定 / 身份准入 / 出站限制）、全局兜底开关、运行统计、运行时绑定归属权管理与判定测试器（需 ErisPulse 2.8.0+）
- **命令管理** — 命令规则编辑，支持归属模块展示、ACL 用户黑白名单、参数覆写（master / hidden）与命令转换
- **配置编辑** — 运行时查看与修改框架配置
- **存储管理** — 查看、编辑、删除持久化存储的键值数据
- **远程重启** — 通过 Web 界面安全重启框架
- **集群管理** — 多节点集群监控与管理
- **统一 UI 组件** — 自定义下拉与可搜索多选替代原生控件，且保持向后兼容

## 截图

仪表盘总览：

![Overview](.github/assets/overview.png)

跨平台发现的机器人：

![Bots](.github/assets/bots.png)

模块商店 —— 在线安装包：

![Module Store](.github/assets/module-store.png)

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
