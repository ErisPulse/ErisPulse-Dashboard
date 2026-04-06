[English](README.md) | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | [日本語](README.ja.md) | [Русский](README.ru.md)

<div align="center">

<img src="https://raw.githubusercontent.com/ErisPulse/ErisPulse/main/.github/assets/ErisPulseLogo.png" width="180" alt="ErisPulse-Dashboard" />

# ErisPulse-Dashboard

**Web admin panel for ErisPulse — system monitor, module management, config editor & event stream**

<p>
  <a href="https://github.com/ErisPulse/ErisPulse/blob/main/LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue?style=for-the-badge" alt="License"></a>
  <img src="https://raw.githubusercontent.com/ErisPulse/.github/main/assets/badges/official.svg" alt="ErisPulse">
</p>

</div>

---

## Overview

ErisPulse Dashboard is the official web admin panel module for the ErisPulse framework. Once a bot is deployed on a server, status monitoring, module and adapter management, the live event stream, config and storage editing are all handled in the browser — no command line and no external frontend toolchain.

Online demo: [dashdemo.erisdev.com](https://dashdemo.erisdev.com) (token: `demo`; demonstration data).

## Core Features

- **System overview** — version, uptime, CPU / memory, storage and connection health
- **Bots** — connection status and info for every platform
- <img src="ErisPulse_Dashboard/static/res/emote/wave-static.webp" width="16" height="16" alt="" /> **Session inbox** — per-conversation message and event timeline with search, media rendering, outbound send (SendDSL) and standard actions (ApiDSL); conversations with multiple bots are split per bot (2.11.0+)
- **Topology graph** — ownership links between modules, adapters, bots and their resources & scopes (2.8.0+)
- <img src="ErisPulse_Dashboard/static/res/emote/gift-static.webp" width="16" height="16" alt="" /> **Modules & packages** — enable or reload modules and adapters, install from the plugin store, manage pip packages and whl uploads
- <img src="ErisPulse_Dashboard/static/res/emote/question-static.webp" width="16" height="16" alt="" /> **Access control & commands** — masters, three-axis scopes (module / identity / outbound), command ACLs and argument overrides (2.8.0+)
- **Config & storage** — edit framework config, driver settings by category, the CLI command list, KV data and tables at runtime
- **Files & logs** — edit and preview files in the browser; live logs, lifecycle events and audit records
- **Clusters & appearance** — multi-node management and remote restart; five interface languages, dark / light / OLED themes, translucent backgrounds

## Appearance & Mobile

Dark / light / OLED pure-black themes, a cel-shading anime skin, 8 accent colors, background image replacement (the UI turns translucent), font upload, and desktop notifications. Settings sync across devices; mobile browsers are supported.

## Screenshots

| | |
|---|---|
| **Dashboard** | **Session inbox — messages** |
| ![](.github/assets/overview.png) | ![](.github/assets/transcript-messages.png) |
| **Inbox — events** | **Inbox — call API** |
| ![](.github/assets/transcript-events.png) | ![](.github/assets/transcript-api.png) |
| **Event builder** | **Bots** |
| ![](.github/assets/event-builder.png) | ![](.github/assets/bots.png) |
| **Module store** |  |
| ![](.github/assets/module-store.png) |  |

## Install

```bash
pip install ErisPulse-Dashboard

# China mirror
pip install -i https://pypi.tuna.tsinghua.edu.cn/simple ErisPulse-Dashboard
```

Once installed, the module is auto-discovered and loaded by the ErisPulse framework.

## Access

After starting ErisPulse, open in your browser:

```
http://<host>:<port>/Dashboard/
```

where `<host>` and `<port>` are the framework's listen address and port.

## Authentication

On first load the module generates an access token and prints it to the framework log:

```
[Dashboard] ╔══════════════════════════════════════════════╗
[Dashboard] ║           ErisPulse Dashboard                ║
[Dashboard] ║  URL: /Dashboard                             ║
[Dashboard] ║  Token: <your-token-here>                    ║
[Dashboard] ║  Token saved to config key Dashboard.token   ║
[Dashboard] ╚══════════════════════════════════════════════╝
```

The token is printed in plain text only once, at first generation.

Enter it when opening the Dashboard. You can also preset it in the config file:

```toml
[Dashboard]
token = "your-custom-token"
title = "ErisPulse Dashboard"
max_event_log = 500
```

## Configuration

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `Dashboard.title` | `str` | `"ErisPulse Dashboard"` | Panel title |
| `Dashboard.max_event_log` | `int` | `500` | Max retained event log entries |
| `Dashboard.git_auto_check` | `bool` | `true` | Periodically check Git-installed packages for updates (editable in Packages) |
| `Dashboard.git_auto_upgrade` | `bool` | `false` | Upgrade automatically when updates are found |
| `Dashboard.git_check_interval` | `int` | `6` | Check interval (hours) |
| `Dashboard.token` | `str` | auto-generated | Access token |

## License

MIT
