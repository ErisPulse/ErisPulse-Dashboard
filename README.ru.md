[English](README.md) | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | [日本語](README.ja.md) | [Русский](README.ru.md)

<div align="center">

<img src="https://raw.githubusercontent.com/ErisPulse/ErisPulse/main/.github/assets/ErisPulseLogo.png" width="180" alt="ErisPulse-Dashboard" />

# ErisPulse-Dashboard

**Веб-панель управления ErisPulse — мониторинг, управление модулями, редактор конфигов и поток событий**

<p>
  <a href="https://github.com/ErisPulse/ErisPulse/blob/main/LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue?style=for-the-badge" alt="License"></a>
  <img src="https://raw.githubusercontent.com/ErisPulse/.github/main/assets/badges/official.svg" alt="ErisPulse">
</p>

</div>

---

## Обзор

ErisPulse Dashboard — официальный модуль веб-панели управления для фреймворка ErisPulse. После развёртывания бота на сервере мониторинг статуса, управление модулями и адаптерами, просмотр потока событий, правка конфигурации и хранилища выполняются в браузере — без командной строки и без внешних фронтенд-инструментов.

Онлайн-демо: [dashdemo.erisdev.com](https://dashdemo.erisdev.com) (токен — `demo`, данные демонстрационные).

## Возможности

- **Обзор системы** — версия, время работы, CPU / память, состояние хранилища и соединений
- **Боты** — состояние подключения и информация по каждой платформе
- <img src="ErisPulse_Dashboard/static/res/emote/wave-static.webp" width="16" height="16" alt="" /> **Входящие диалогов** — лента сообщений и событий по диалогам: поиск, отображение медиа, отправка из панели (SendDSL) и стандартные действия (ApiDSL); при нескольких ботах диалоги разделяются по ботам (2.11.0+)
- **Карта топологии** — связи модулей, адаптеров, ботов и их ресурсов / скоупов (2.8.0+)
- <img src="ErisPulse_Dashboard/static/res/emote/gift-static.webp" width="16" height="16" alt="" /> **Модули и пакеты** — запуск и перезагрузка модулей и адаптеров, установка из магазина, управление pip-пакетами и загрузка whl
- <img src="ErisPulse_Dashboard/static/res/emote/question-static.webp" width="16" height="16" alt="" /> **Права и команды** — владельцы, трёхмерные скоупы (модуль / личность / исходящие), ACL команд и переопределение параметров (2.8.0+)
- **Конфигурация и хранилище** — правка конфигурации, настроек драйверов по категориям, списка CLI-команд, KV-данных и таблиц на лету
- **Файлы и журналы** — редактирование и просмотр файлов в браузере, живые логи, события жизненного цикла, аудит
- **Кластер и оформление** — управление узлами и удалённый перезапуск; 5 языков, тёмная / светлая / OLED-темы, прозрачный фон

## Внешний вид и мобильные устройства

Тёмная / светлая / OLED-чёрная тема, аниме-скин cel shading, 8 акцентных цветов, замена фоновой картинки (интерфейс становится полупрозрачным), загрузка своих шрифтов, десктопные уведомления. Настройки синхронизируются между устройствами. Поддерживаются мобильные браузеры.

## Скриншоты

| | |
|---|---|
| **Панель управления** | **Входящие — сообщения** |
| ![](.github/assets/overview.png) | ![](.github/assets/transcript-messages.png) |
| **Входящие — события** | **Входящие — вызов API** |
| ![](.github/assets/transcript-events.png) | ![](.github/assets/transcript-api.png) |
| **Конструктор событий** | **Боты** |
| ![](.github/assets/event-builder.png) | ![](.github/assets/bots.png) |
| **Магазин модулей** |  |
| ![](.github/assets/module-store.png) |  |

## Установка

```bash
pip install ErisPulse-Dashboard

# Зеркало в Китае
pip install -i https://pypi.tuna.tsinghua.edu.cn/simple ErisPulse-Dashboard
```

После установки модуль будет автоматически обнаружен и загружен фреймворком ErisPulse.

## URL доступа

После установки и запуска фреймворка ErisPulse откройте в браузере:

```
http://<host>:<port>/Dashboard/
```

Где `<host>` и `<port>` — адрес и порт прослушивания фреймворка ErisPulse.

## Аутентификация

Модуль автоматически генерирует токен доступа при первой загрузке и выводит его в журнале фреймворка:

```
[Dashboard] ╔══════════════════════════════════════════════╗
[Dashboard] ║           ErisPulse Dashboard                ║
[Dashboard] ║  URL: /Dashboard                             ║
[Dashboard] ║  Токен: <your-token-here>                    ║
[Dashboard] ║  Токен сохранён в конфиг: Dashboard.token     ║
[Dashboard] ╚══════════════════════════════════════════════╝
```

Во избежание утечки токен отображается в открытом виде только при первом создании.

Введите этот токен при открытии Dashboard для аутентификации. Вы также можете предварительно задать токен в файле конфигурации:

```toml
[Dashboard]
token = "your-custom-token"
title = "ErisPulse Dashboard"
max_event_log = 500
```

## Параметры конфигурации

| Ключ | Тип | По умолчанию | Описание |
|------|-----|-------------|----------|
| `Dashboard.title` | `str` | `"ErisPulse Dashboard"` | Заголовок панели |
| `Dashboard.max_event_log` | `int` | `500` | Максимальное количество записей журнала событий |
| `Dashboard.git_auto_check` | `bool` | `true` | Периодическая проверка обновлений пакетов из Git (меняется на странице пакетов) |
| `Dashboard.git_auto_upgrade` | `bool` | `false` | Автоустановка обновлений |
| `Dashboard.git_check_interval` | `int` | `6` | Интервал проверки (часы) |
| `Dashboard.token` | `str` | Авто-генерация | Токен доступа |

## Лицензия

MIT
