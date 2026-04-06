[English](README.md) | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | [日本語](README.ja.md) | [Русский](README.ru.md)

<div align="center">

<img src="https://raw.githubusercontent.com/ErisPulse/ErisPulse/main/.github/assets/ErisPulseLogo.png" width="180" alt="ErisPulse-Dashboard" />

# ErisPulse-Dashboard

**ErisPulse 用 Web 管理パネル — システム監視、モジュール管理、設定編集、イベントストリーム**

<p>
  <a href="https://github.com/ErisPulse/ErisPulse/blob/main/LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue?style=for-the-badge" alt="License"></a>
  <img src="https://raw.githubusercontent.com/ErisPulse/.github/main/assets/badges/official.svg" alt="ErisPulse">
</p>

</div>

---

## 概要

ErisPulse Dashboard は ErisPulse 公式の Web 管理パネルモジュールです。ボットをサーバーにデプロイした後は、状態監視、モジュールとアダプターの管理、リアルタイムイベントストリームの確認、設定とストレージの編集をすべてブラウザで行えます。コマンドラインも外部フロントエンドツールチェーンも不要です。

オンラインデモ：[dashdemo.erisdev.com](https://dashdemo.erisdev.com)（トークンは `demo`、デモデータです）。

## 機能

- **システム概要** — バージョン、稼働時間、CPU / メモリ、ストレージと接続の状態
- **Bot 管理** — 各プラットフォームの接続状態と情報
- <img src="ErisPulse_Dashboard/static/res/emote/wave-static.webp" width="16" height="16" alt="" /> **セッション受信箱** — セッションごとのメッセージとイベントのタイムライン。検索、メディア表示、パネルからの送信（SendDSL）と標準アクション（ApiDSL）に対応。同一セッションに複数 Bot がある場合は Bot ごとに分割（2.11.0+）
- **トポロジーマップ** — モジュール / アダプター / Bot の帰属関係とスコープ（2.8.0+）
- <img src="ErisPulse_Dashboard/static/res/emote/gift-static.webp" width="16" height="16" alt="" /> **モジュールとパッケージ** — モジュール / アダプターの起動停止・再読み込み、ストアからのインストール、pip パッケージと whl アップロード
- <img src="ErisPulse_Dashboard/static/res/emote/question-static.webp" width="16" height="16" alt="" /> **権限とコマンド** — オーナー、三次元スコープ（モジュール / 身元 / 送信）、コマンド ACL とパラメータ上書き（2.8.0+）
- **設定とストレージ** — 実行中にフレームワーク設定、ドライバー設定（カテゴリ別）と CLI コマンド一覧、KV データ、テーブルを編集
- **ファイルとログ** — ブラウザ上での編集・プレビュー、リアルタイムログ、ライフサイクル、監査記録
- **クラスタと外観** — マルチノード管理とリモート再起動。5 言語、ダーク / ライト / OLED、背景透過

## 外観とモバイル

ダーク / ライト / OLED 純黒、セルアニメ風スキン、8 色のアクセントカラー、背景画像の差し替え（UI は背景に譲り半透明表示）、フォントのアップロード、デスクトップ通知に対応。設定は複数デバイス間で同期できます。スマホブラウザにも対応しています。

## スクリーンショット

| | |
|---|---|
| **ダッシュボード** | **セッション受信箱 · メッセージ** |
| ![](.github/assets/overview.png) | ![](.github/assets/transcript-messages.png) |
| **受信箱 · イベント** | **受信箱 · API 呼び出し** |
| ![](.github/assets/transcript-events.png) | ![](.github/assets/transcript-api.png) |
| **イベントビルダー** | **Bot 管理** |
| ![](.github/assets/event-builder.png) | ![](.github/assets/bots.png) |
| **モジュールストア** |  |
| ![](.github/assets/module-store.png) |  |

## インストール

```bash
pip install ErisPulse-Dashboard

# 中国ミラー
pip install -i https://pypi.tuna.tsinghua.edu.cn/simple ErisPulse-Dashboard
```

インストール後、モジュールは ErisPulse フレームワークによって自動的に検出され、読み込まれます。

## アクセス URL

ErisPulse フレームワークをインストールして起動した後、ブラウザで開きます：

```
http://<host>:<port>/Dashboard/
```

`<host>` と `<port>` は ErisPulse フレームワークのリッスンアドレスとポートです。

## 認証

モジュールの初回読み込み時にアクセストークンが自動的に生成され、フレームワークのログに出力されます：

```
[Dashboard] ╔══════════════════════════════════════════════╗
[Dashboard] ║           ErisPulse Dashboard                ║
[Dashboard] ║  URL: /Dashboard                             ║
[Dashboard] ║  トークン: <your-token-here>                  ║
[Dashboard] ║  トークンは設定ファイル Dashboard.token に保存 ║
[Dashboard] ╚══════════════════════════════════════════════╝
```

トークン漏洩を防ぐため、初回生成時のみログに平文で出力されます。

Dashboard を開く際にこのトークンを入力して認証します。設定ファイルでトークンを事前設定することもできます：

```toml
[Dashboard]
token = "your-custom-token"
title = "ErisPulse Dashboard"
max_event_log = 500
```

## 設定項目

| 設定キー | 型 | デフォルト値 | 説明 |
|----------|-----|-------------|------|
| `Dashboard.title` | `str` | `"ErisPulse Dashboard"` | パネルタイトル |
| `Dashboard.max_event_log` | `int` | `500` | 保持するイベントログの最大件数 |
| `Dashboard.git_auto_check` | `bool` | `true` | Git 直入パッケージの更新を定期チェック（パッケージページで変更可） |
| `Dashboard.git_auto_upgrade` | `bool` | `false` | 更新があれば自動アップグレード |
| `Dashboard.git_check_interval` | `int` | `6` | チェック間隔（時間） |
| `Dashboard.token` | `str` | 自動生成 | アクセストークン |

## ライセンス

MIT
