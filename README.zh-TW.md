[English](README.md) | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | [日本語](README.ja.md) | [Русский](README.ru.md)

<div align="center">

<img src="https://raw.githubusercontent.com/ErisPulse/ErisPulse/main/.github/assets/ErisPulseLogo.png" width="180" alt="ErisPulse-Dashboard" />

# ErisPulse-Dashboard

**ErisPulse Web 管理面板 — 系統監控、模組管理、配置編輯、事件流檢視**

<p>
  <a href="https://github.com/ErisPulse/ErisPulse/blob/main/LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue?style=for-the-badge" alt="License"></a>
  <img src="https://raw.githubusercontent.com/ErisPulse/.github/main/assets/badges/official.svg" alt="ErisPulse">
</p>

</div>

---

## 簡介

ErisPulse Dashboard 是 ErisPulse 框架的官方 Web 管理面板模組。機器人部署到伺服器後，狀態監控、模組與介面卡管理、即時事件流檢視、設定與儲存編輯均在瀏覽器中完成，無需命令列，也無需外部前端建構工具。

線上演示：[dashdemo.erisdev.com](https://dashdemo.erisdev.com)（Token 為 `demo`，資料為演示資料）。

## 功能

- **系統概覽** — 版本、執行時長、CPU / 記憶體、儲存與連線狀態
- **Bot 管理** — 各平台連線狀態與資訊
- <img src="ErisPulse_Dashboard/static/res/emote/wave-static.webp" width="16" height="16" alt="" /> **會話收件匣** — 按會話檢視訊息與事件時間軸，支援檢索、媒體渲染，面板內直接出站傳送（SendDSL）與呼叫標準動作（ApiDSL）；同一會話有多個 Bot 時按 Bot 分會話（2.11.0+）
- **拓撲圖譜** — 模組 / 介面卡 / Bot 的歸屬連線與作用域（2.8.0+）
- <img src="ErisPulse_Dashboard/static/res/emote/gift-static.webp" width="16" height="16" alt="" /> **模組與外掛** — 啟停 / 重載模組與介面卡，外掛商店線上安裝，套件管理與 whl 上傳
- <img src="ErisPulse_Dashboard/static/res/emote/question-static.webp" width="16" height="16" alt="" /> **權限與命令** — 主人系統、三維作用域（模組 / 身份 / 出站）、命令 ACL 與參數覆寫（2.8.0+）
- **設定與儲存** — 執行時編輯框架設定、驅動設定（依類目）與 CLI 命令清單、KV 資料與資料表
- **檔案與日誌** — 瀏覽器內編輯與預覽檔案；即時日誌、生命週期事件與稽核記錄
- **叢集與外觀** — 多節點管控與遠端重啟；5 種介面語言、深色 / 淺色 / OLED、透感背景

## 外觀與行動端

深色 / 淺色 / OLED 純黑主題，賽璐璐動畫風格皮膚，8 種強調色，背景圖替換（介面半透明顯示），字體上傳替換，桌面通知。設定支援多裝置同步，支援行動端瀏覽器。

## 截圖

| | |
|---|---|
| **儀表板** | **會話收件匣 · 訊息** |
| ![](.github/assets/overview.png) | ![](.github/assets/transcript-messages.png) |
| **收件匣 · 事件** | **收件匣 · 呼叫 API** |
| ![](.github/assets/transcript-events.png) | ![](.github/assets/transcript-api.png) |
| **事件建構器** | **Bot 管理** |
| ![](.github/assets/event-builder.png) | ![](.github/assets/bots.png) |
| **模組商店** |  |
| ![](.github/assets/module-store.png) |  |

## 安裝

```bash
pip install ErisPulse-Dashboard

# 國內鏡像
pip install -i https://pypi.tuna.tsinghua.edu.cn/simple ErisPulse-Dashboard
```

安裝後模組將被 ErisPulse 框架自動發現並載入。

## 存取地址

安裝並啟動 ErisPulse 框架後，在瀏覽器中開啟：

```
http://<host>:<port>/Dashboard/
```

其中 `<host>` 和 `<port>` 為 ErisPulse 框架的監聽地址與連接埠。

## 認證

模組首次載入時會自動產生一個存取 Token，並輸出到框架日誌中：

```
[Dashboard] ╔══════════════════════════════════════════════╗
[Dashboard] ║           ErisPulse Dashboard                ║
[Dashboard] ║  存取地址: /Dashboard                       ║
[Dashboard] ║  存取權杖: <your-token-here>                 ║
[Dashboard] ║  權杖已儲存至設定檔 Dashboard.token           ║
[Dashboard] ╚══════════════════════════════════════════════╝
```

為避免權杖洩露，僅在首次產生時在日誌中以明文輸出。

開啟 Dashboard 時需輸入該 Token 完成認證。您也可以在設定檔中預設 Token：

```toml
[Dashboard]
token = "your-custom-token"
title = "ErisPulse Dashboard"
max_event_log = 500
```

## 設定項

| 設定鍵 | 類型 | 預設值 | 說明 |
|--------|------|--------|------|
| `Dashboard.title` | `str` | `"ErisPulse Dashboard"` | 面板標題 |
| `Dashboard.max_event_log` | `int` | `500` | 事件日誌最大保留條數 |
| `Dashboard.git_auto_check` | `bool` | `true` | Git 直裝包定期檢查更新（包管理頁可改） |
| `Dashboard.git_auto_upgrade` | `bool` | `false` | 檢查到更新後自動升級 |
| `Dashboard.git_check_interval` | `int` | `6` | 檢查間隔（小時） |
| `Dashboard.token` | `str` | 自動產生 | 存取 Token |

## 授權條款

MIT
