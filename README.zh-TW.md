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

## 介面預覽

| | |
|---|---|
| **儀表板** | **模組商店** |
| ![](.github/screenshots/dashboard.png) | ![](.github/screenshots/store.png) |
| **模組管理** | **會話收件匣** |
| ![](.github/screenshots/modules.png) | ![](.github/screenshots/transcript.png) |
| **設定** | **檔案管理** |
| ![](.github/screenshots/settings.png) | ![](.github/screenshots/files.png) |
| **拓撲圖譜** | |
| ![](.github/screenshots/topology.png) | |

> 截圖含使用者自訂背景與強調色，實際外觀會隨你的設定自由變化。


## 簡介

ErisPulse Dashboard 是 ErisPulse 的官方 Web 管理面板：機器人掛在伺服器上之後，看狀態、管模組、改設定、翻日誌這些事都在瀏覽器裡完成，不用碰命令行。

線上演示：[dashdemo.erisdev.com](https://dashdemo.erisdev.com)（Token 填 `demo`，演示資料，可以隨便點）。

## 功能

**監控**

- 系統概覽：框架版本、執行時長、CPU / 記憶體、儲存與連線狀態
- 事件流：即時事件與訊息，可過濾搜尋，也能自己構造事件發給介面卡
- 拓撲圖譜：模組 / 介面卡 / Bot 和資源的歸屬關係，可拖曳縮放
- Bot 管理：各平台 Bot 的連線狀態

**管理**

- 模組與介面卡：啟停、重載、改設定，支援影子測試
- 模組商店：線上安裝，批次多選
- 套件管理：pip 套件升級、解除安裝、whl 上傳安裝
- 權限控制：主人列表與三維作用域（模組 / 身份 / 出站）
- 命令管理：命令規則、別名、參數覆寫

**資料與運維**

- 會話收件匣：各會話近期的使用者與機器人訊息（需 ErisPulse 2.11.0+）
- 儲存瀏覽：鍵值資料與資料庫表的檢視和清理
- 檔案管理：線上編輯程式碼，圖片影片直接預覽
- 系統日誌：即時日誌、生命週期事件、稽核記錄，可匯出
- 叢集管理：接入遠端節點，跨節點操作

## 外觀與行動端

深色 / 淺色 / OLED 純黑，賽璐璐動畫皮膚，8 種強調色，背景圖隨便換（介面會為背景讓利，半透明展示），字體也能上傳替換。設定支援多裝置同步。手機瀏覽器開啟一樣能用。

## 截圖

儀表板總覽：

![Overview](.github/assets/overview.png)

跨平台發現的機器人：

![Bots](.github/assets/bots.png)

模組商店 —— 線上安裝套件：

![Module Store](.github/assets/module-store.png)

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
