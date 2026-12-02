# ErisPulse Dashboard API 文档

> 基于 `Core.py` 源码自动提取生成
>
> 所有 API 路径前缀为 `/Dashboard`（模块名），除特殊说明外均需在请求头携带 Token 认证。

## 目录

- [认证机制](#认证机制)
- [静态资源](#静态资源)
- [认证 API](#认证-api)
- [系统状态 API](#系统状态-api)
- [适配器 API](#适配器-api)
- [模块 API](#模块-api)
- [机器人 API](#机器人-api)
- [事件 API](#事件-api)
- [配置 API](#配置-api)
- [存储 API](#存储-api)
- [商店 API](#商店-api)
- [包管理 API](#包管理-api)
- [框架管理 API](#框架管理-api)
- [事件构建器 API](#事件构建器-api)
- [日志 API](#日志-api)
- [生命周期 API](#生命周期-api)
- [性能监控 API](#性能监控-api)
- [路由信息 API](#路由信息-api)
- [消息统计 API](#消息统计-api)
- [审计日志 API](#审计日志-api)
- [备份恢复 API](#备份恢复-api)
- [文件管理 API](#文件管理-api)
- [命令管理 API](#命令管理-api)
- [作用域 API](#作用域-api)
- [拓扑 API](#拓扑-api)
- [视图 API](#视图-api)
- [集群管理 API](#集群管理-api)
- [外观与自定义](#外观与自定义)
- [诊断与能力](#诊断与能力)
- [会话收件箱 API](#会话收件箱-api)
- [存储表管理](#存储表管理)
- [模块影子配置](#模块影子配置)
- [WebSocket](#websocket)

---

## 认证机制

| 项目 | 说明 |
|------|------|
| 认证方式 | Token（通过 Query 参数 `?token=xxx` 或 Header `Authorization: Bearer xxx` 传递） |
| 登录限流 | 连续失败 10 次后锁定 60 秒 |
| 安全说明 | 敏感文件（`.env`、`*.key`、`*.pem` 等）禁止读取 |

**通用错误响应：**

| 状态码 | 说明 |
|--------|------|
| 401 | `{"error": "Unauthorized"}` - Token 无效或缺失 |
| 400 | `{"error": "..."}` - 参数错误 |
| 404 | `{"error": "... not found"}` - 资源不存在 |
| 500 | `{"error": "..."}` - 服务器内部错误 |

---

## 静态资源

### GET `/`

获取 Dashboard 主页面 HTML。

**响应：** HTML 文本

---

### GET `/static/dash.css`

获取 Dashboard 样式表。

**响应：** `text/css`

---

### GET `/static/dash.js`

获取 Dashboard 脚本。

**响应：** `application/javascript`

---

### GET `/static/res/{path}`

获取静态资源文件（图片、图标等）。

| 参数 | 位置 | 类型 | 必填 | 说明 |
|------|------|------|------|------|
| `path` | path | string | 是 | 相对于 `static/res/` 的文件路径 |

**响应：** 对应 MIME 类型的二进制内容

---

## 认证 API

### POST `/api/auth`

使用 Token 登录认证。

**请求体：**

```json
{
  "token": "string"
}
```

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `token` | string | 是 | 认证 Token |

**响应：**

```json
{
  "success": true
}
```

**错误：** 401（Token 无效）、429（尝试次数过多）

---

### GET `/api/auth/status`

检查当前认证状态。

**响应：**

```json
{
  "authenticated": true
}
```

---

## 系统状态 API

### GET `/api/status`

获取系统状态概览（框架信息 + 适配器 + 模块）。

**响应：**

```json
{
  "framework": {
    "name": "ErisPulse",
    "version": "string"
  },
  "adapters": {},
  "modules": {
    "ModuleName": true
  }
}
```

---

### GET `/api/system`

获取详细系统资源信息（CPU、内存、磁盘、运行时间等）。

**响应：**

```json
{
  "uptime_seconds": 3600,
  "uptime_human": "1 小时",
  "cpu": {},
  "memory": {},
  "disk": {}
}
```

---

## 适配器 API

### GET `/api/adapters`

获取所有已注册适配器及其运行状态、机器人列表。

**响应：**

```json
{
  "adapters": [
    {
      "platform": "qq",
      "enabled": true,
      "running": true,
      "bots": [
        {
          "bot_id": "123456",
          "status": "online",
          "last_active": 1700000000,
          "info": {}
        }
      ]
    }
  ]
}
```

---

### GET `/api/adapter-logos`

获取所有适配器 Logo 路径。

**响应：**

```json
{
  "logos": {
    "qq": "/Dashboard/static/res/adapter_logo/qq.png",
    "telegram": "/Dashboard/static/res/adapter_logo/telegram.png"
  }
}
```

> 标签：`无需认证`

---

### GET `/api/adapter/{platform}/config`

获取指定适配器的配置信息（含 Schema）。

| 参数 | 位置 | 类型 | 必填 | 说明 |
|------|------|------|------|------|
| `platform` | path | string | 是 | 平台名称 |

**响应：**

```json
{
  "platform": "qq",
  "config_key": "ErisPulse.adapter.qq",
  "has_config": true,
  "has_accounts": true,
  "schema": {},
  "values": {},
  "account_schema": {},
  "accounts": {},
  "accounts_key": "ErisPulse.adapter.qq.accounts"
}
```

---

### PUT `/api/adapter/{platform}/config`

更新适配器配置（支持批量或单个更新，自动校验 + 热重载）。

| 参数 | 位置 | 类型 | 必填 | 说明 |
|------|------|------|------|------|
| `platform` | path | string | 是 | 平台名称 |
| `values` | body | object | 否 | 批量配置值（与 `key` 二选一） |
| `key` | body | string | 否 | 单个配置键 |
| `value` | body | any | 否 | 单个配置值 |

**响应：**

```json
{
  "success": true
}
```

---

### GET `/api/adapter/{platform}/accounts`

获取适配器账户配置。

| 参数 | 位置 | 类型 | 必填 | 说明 |
|------|------|------|------|------|
| `platform` | path | string | 是 | 平台名称 |

**响应：**

```json
{
  "schema": {},
  "accounts": {},
  "accounts_key": "string"
}
```

---

### PUT `/api/adapter/{platform}/accounts`

批量更新适配器账户配置（自动校验 + 运行中重载）。

| 参数 | 位置 | 类型 | 必填 | 说明 |
|------|------|------|------|------|
| `platform` | path | string | 是 | 平台名称 |
| `accounts` | body | object | 是 | 账户配置对象 |

**响应：**

```json
{
  "success": true,
  "module": "QQAdapter",
  "message": "部分缓存可能导致不可知的问题..." // 仅重载时出现
}
```

---

### POST `/api/adapter/{platform}/accounts/add`

添加新账户（仅刷新内存，不重启适配器）。

| 参数 | 位置 | 类型 | 必填 | 说明 |
|------|------|------|------|------|
| `platform` | path | string | 是 | 平台名称 |
| `name` | body | string | 是 | 账户名称 |
| `data` | body | object | 否 | 账户初始数据 |

**响应：**

```json
{
  "success": true
}
```

---

### DELETE `/api/adapter/{platform}/accounts/{name}`

删除指定账户。

| 参数 | 位置 | 类型 | 必填 | 说明 |
|------|------|------|------|------|
| `platform` | path | string | 是 | 平台名称 |
| `name` | path | string | 是 | 账户名称 |

**响应：**

```json
{
  "success": true,
  "module": "QQAdapter"
}
```

---

### 适配器对外连接信息

- `GET /api/adapter/{platform}/connection`

返回适配器对外连接信息（Webhook 地址等）。旧 SDK 无此 API 时返回 `{"supported": false}`。

响应：`{"supported": true, "connection": {...}}`

### 适配器单状态

- `GET /api/status/{name}`

返回单个适配器的运行状态，用于状态徽标轮询。`name` 为适配器平台名。

### 主人候选列表

- `GET /api/master/candidates`

返回最近消息发送者候选（运行期收集 + 收件箱历史合并去重），供主人配置快速选人。

响应：`[{"user": ..., "platform": ..., "user_id": ..., "nickname": ...}]`

### 扩展区列表

- `GET /api/dashboard/sections?target=xx&platform=yy`

返回模块注册的扩展区分区列表。`target` 为宿主区域标识，`platform` 可选。

响应：`{"success": true, "sections": [...]}`

## 模块 API

### GET `/api/modules`

获取所有模块和适配器的详细信息（含路由计数、能力列表、Git 包信息等）。

**响应：**

```json
{
  "modules": [
    {
      "name": "ModuleName",
      "type": "module",
      "enabled": true,
      "loaded": true,
      "version": "1.0.0",
      "description": "模块描述",
      "author": "作者",
      "package": "package-name",
      "load_strategy": {
        "lazy_load": false,
        "priority": 0,
        "depends": []
      },
      "routes_count": 5,
      "views_count": 1,
      "is_git": false
    },
    {
      "name": "qq",
      "type": "adapter",
      "enabled": true,
      "loaded": true,
      "bots_count": 2,
      "capabilities": ["text", "image"]
    }
  ]
}
```

---

### POST `/api/modules/action`

执行模块操作（加载、卸载、重载、启用、禁用、卸载包）。

**请求体：**

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `action` | string | 是 | `load` / `unload` / `reload` / `enable` / `disable` / `uninstall` |
| `name` | string | 是 | 模块名称 |
| `type` | string | 否 | `module`（默认） / `adapter` |
| `package` | string | 否 | 卸载时需要的包名 |

**响应：**

```json
{
  "success": true,
  "requires_restart": true,  // 适配器操作时出现
  "task_id": "abc123"        // uninstall 操作时出现
}
```

---

## 机器人 API

### GET `/api/bots`

获取所有平台的机器人列表（含能力、运行状态）。

**响应：**

```json
{
  "bots": [
    {
      "platform": "qq",
      "bot_id": "123456",
      "status": "online",
      "last_active": 1700000000,
      "info": {},
      "capabilities": ["text", "image"],
      "adapter_running": true,
      "adapter_enabled": true,
      "adapter_status": "started"
    }
  ]
}
```

---

## 事件 API

### GET `/api/events`

获取事件日志（支持过滤和限制）。

| 参数 | 位置 | 类型 | 必填 | 说明 |
|------|------|------|------|------|
| `limit` | query | int | 否 | 返回条数（默认 50） |
| `type` | query | string | 否 | 事件类型过滤 |
| `platform` | query | string | 否 | 平台过滤 |

**响应：**

```json
{
  "events": [],
  "total": 100,
  "total_count": 5000
}
```

---

### POST `/api/events/clear`

清空事件日志缓存。

**响应：**

```json
{
  "success": true
}
```

---

## 配置 API

### GET `/api/config`

获取完整配置缓存。

**响应：**

```json
{
  "config": {}
}
```

---

### PUT `/api/config`

更新单个配置项。

**请求体：**

```json
{
  "key": "ErisPulse.adapter.qq.token",
  "value": "new_token"
}
```

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `key` | string | 是 | 配置键 |
| `value` | any | 是 | 配置值（`"******"` 表示不更新密钥） |

**响应：**

```json
{
  "success": true
}
```

---

### GET|POST `/api/config/source`

获取或更新 `config.toml` 配置文件源码。

**GET 响应：**

```json
{
  "content": "# TOML 配置内容..."
}
```

**POST 请求体：**

```json
{
  "content": "# 新的 TOML 内容..."
}
```

**POST 响应：**

```json
{
  "success": true
}
```

---

### 删除配置键

- `POST /api/config/delete`

真删除配置键（SDK delConfig，2.9.0-dev.2+）。旧 SDK 返回不支持。

请求：`{"path": "Dashboard.xxx"}`　响应：`{"success": true, "deleted": "Dashboard.xxx"}`

### 模块配置读取与保存

- `GET /api/module/{name}/config`
- `PUT /api/module/{name}/config`

读取/保存指定模块的配置段。`name` 为模块名。GET 返回当前配置对象；PUT 请求体为完整配置段。

## 存储 API

### GET `/api/storage`

获取所有存储键值对（最多 200 条）。

**响应：**

```json
{
  "keys": ["key1", "key2"],
  "data": {
    "key1": "value1"
  },
  "total": 2
}
```

---

### POST `/api/storage`

设置存储键值对。

**请求体：**

```json
{
  "key": "string",
  "value": "any"
}
```

**响应：**

```json
{
  "success": true
}
```

---

### POST `/api/storage/delete`

删除存储键值对。

**请求体：**

```json
{
  "key": "string"
}
```

**响应：**

```json
{
  "success": true
}
```

---

## 商店 API

### GET `/api/store/remote`

获取远程商店数据（模块列表）。

| 参数 | 位置 | 类型 | 必填 | 说明 |
|------|------|------|------|------|
| `force` | query | string | 否 | `true` 强制刷新缓存 |

**响应：** 商店数据对象

---

### POST `/api/store/install`

从商店安装包（异步任务）。

**请求体：**

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `packages` | string[] | 是 | 包名列表 |
| `force` | boolean | 否 | 强制安装 |
| `index_url` | string | 否 | 自定义 PyPI 源 |

**响应：**

```json
{
  "success": true,
  "task_id": "abc123"
}
```

---

### POST `/api/store/upload`

上传本地包文件安装（支持 `.whl`、`.zip`）。

**请求体：** `multipart/form-data`

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `file` | file | 是 | 包文件（`.whl` / `.zip`） |
| `force` | string | 否 | `true` 强制安装 |
| `index_url` | string | 否 | 自定义源 |

**响应：**

```json
{
  "success": true,
  "task_id": "abc123"
}
```

---

### GET `/api/store/install/status`

查询安装任务状态。

| 参数 | 位置 | 类型 | 必填 | 说明 |
|------|------|------|------|------|
| `task_id` | query | string | 是 | 任务 ID |

**响应：**

```json
{
  "status": "running|success|error|timeout",
  "started_at": 1700000000,
  "packages": [],
  "output": [],
  "error": "string"
}
```

> 标签：`无需认证`

---

### GET `/api/store/package/detail`

获取指定包的详细信息。

| 参数 | 位置 | 类型 | 必填 | 说明 |
|------|------|------|------|------|
| `package` | query | string | 是 | 包名 |

**响应：** 包详情对象

---

### 上传安装

- `POST /api/store/upload`（上传离线包文件）
- `POST /api/store/upload/install`（第二阶段：确认后启动 pip 安装）

上传离线包（whl/tar.gz）后返回暂存引用；用户点击「开始安装」后才真正启动安装，
响应：`{"success": true, "task_id": "..."}`，安装进度经 WebSocket `install_progress` 推送。

## 包管理 API

### GET `/api/packages`

获取已安装包列表。

| 参数 | 位置 | 类型 | 必填 | 说明 |
|------|------|------|------|------|
| `force` | query | string | 否 | `true` 强制刷新 |

---

### GET `/api/packages/updates`

检查包更新。

| 参数 | 位置 | 类型 | 必填 | 说明 |
|------|------|------|------|------|
| `force` | query | string | 否 | `true` 强制刷新 |

**响应：**

```json
{
  "updates": []
}
```

---

### POST `/api/packages/upgrade`

升级指定包（异步任务）。

**请求体：**

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `packages` | string[] | 是 | 包名列表 |
| `index_url` | string | 否 | 自定义源 |

**响应：**

```json
{
  "success": true,
  "task_id": "abc123"
}
```

---

### POST `/api/packages/install`

安装指定包（异步任务，支持 `git+` URL）。

**请求体：**

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `packages` | string[] | 是 | 包名列表 |
| `force` | boolean | 否 | 强制安装 |
| `index_url` | string | 否 | 自定义源 |

**响应：**

```json
{
  "success": true,
  "task_id": "abc123"
}
```

---

### POST `/api/packages/uninstall`

卸载指定包（核心包受保护）。

**请求体：**

```json
{
  "package": "package-name"
}
```

**响应：**

```json
{
  "success": true,
  "task_id": "abc123"
}
```

**错误：** 400（试图卸载核心包 `erispulse`、`erispulse-dashboard`）

---

### GET `/api/packages/git`

获取 Git 安装的包及其更新信息。

**响应：**

```json
{
  "packages": [],
  "updates": {}
}
```

---

### POST `/api/packages/git-upgrade`

升级 Git 安装的包。

**请求体：**

```json
{
  "git_url": "git+https://github.com/..."
}
```

**响应：**

```json
{
  "success": true,
  "task_id": "abc123"
}
```

---

### GET `/api/packages/git-auto`

Git 直装包的自动更新设置。

**响应：**

```json
{
  "auto_check": true,
  "auto_upgrade": false,
  "interval": 6,
  "last_check": 1764384000.0
}
```

`last_check` 为上次自动检查的时间戳（秒），启动后尚未检查时为 `null`。

---

### POST `/api/packages/git-auto`

保存自动更新设置，写入 `Dashboard.git_auto_check` / `git_auto_upgrade` / `git_check_interval`，保存即生效。

**请求体：**（三字段均可选，只传需要修改的）

```json
{
  "auto_check": true,
  "auto_upgrade": false,
  "interval": 12
}
```

`interval` 为 1–720 的整数（小时）。`auto_upgrade` 依赖 `auto_check`，关闭自动检查后不会触发自动升级。

**响应：** `success` 与保存后的完整设置（同 GET）。

---

## 框架管理 API

### GET `/api/framework/versions`

获取 ErisPulse 框架可用版本列表（从 PyPI 获取）。

| 参数 | 位置 | 类型 | 必填 | 说明 |
|------|------|------|------|------|
| `pre` | query | string | 否 | `true` 包含预发布版本 |

**响应：**

```json
{
  "current": "2.0.0",
  "versions": ["2.0.1", "2.0.0", "1.9.0"],
  "can_update": true
}
```

---

### POST `/api/framework/update`

更新 ErisPulse 框架到指定版本（异步任务）。

**请求体：**

```json
{
  "version": "2.0.1"
}
```

**响应：**

```json
{
  "success": true,
  "task_id": "abc123"
}
```

---

### POST `/api/restart`

重启框架。

**响应：**

```json
{
  "success": true
}
```

> 延迟 0.5 秒后执行重启，优先使用 `hard_restart`。

---

### 多密钥管理

- `GET /api/security/keys`：列出全部访问密钥（主令牌 + 附加密钥，含角色与页面白名单）
- `POST /api/security/keys`：新增密钥
- `PUT /api/security/keys/{id}`：修改密钥（启用状态 / 角色 / 页面白名单）
- `DELETE /api/security/keys/{id}`：删除密钥
- `POST /api/security/keys/{id}/regenerate`：重新生成密钥值（仅显示一次）
- `GET /api/security/pages`：返回可用于页面白名单的全部页面标识
- `POST /api/security/token/regenerate`：重新生成主访问令牌；旧令牌立即失效，全部会话需重新登录。

### 框架语言同步

- `GET /api/i18n/language`：读取框架 i18n 语言
- `POST /api/i18n/language`：将 Dashboard 前端语言同步到框架 i18n。请求：`{"language": "zh|en|ja|ru"}`

## 事件构建器 API

### POST `/api/builder/validate`

验证事件数据格式。

**请求体：**

```json
{
  "type": "message|notice|request|meta",
  "message": "string",
  "alt_message": "string",
  "user_id": "string",
  "time": 1700000000
}
```

**响应：**

```json
{
  "valid": true,
  "errors": [],
  "warnings": []
}
```

**事件类型说明：**

| 类型 | detail_types | 必填字段 |
|------|-------------|----------|
| `message` | private, group, channel, guild, thread, user | message, alt_message, user_id |
| `notice` | friend_increase/decrease, group_member_increase/decrease | user_id |
| `request` | friend, group | user_id, comment |
| `meta` | connect, disconnect, heartbeat | 无 |

---

### POST `/api/builder/submit`

提交构建的事件到适配器系统。

**请求体：** 同 validate 的完整事件数据。

**响应：**

```json
{
  "success": true,
  "message": "事件已提交"
}
```

---

### GET `/api/builder/segments`

获取支持的消息段类型。

**响应：**

```json
{
  "standard_segments": [
    {
      "type": "text",
      "name": "文本",
      "fields": [
        { "name": "text", "type": "string", "required": true }
      ]
    },
    {
      "type": "mention",
      "name": "@用户",
      "fields": [
        { "name": "user_id", "type": "string", "required": true },
        { "name": "user_name", "type": "string", "required": false }
      ]
    },
    { "type": "mention_all", "name": "@全体", "fields": [] },
    {
      "type": "image",
      "name": "图片",
      "fields": [
        { "name": "file", "type": "string", "required": true }
      ]
    },
    {
      "type": "reply",
      "name": "回复",
      "fields": [
        { "name": "message_id", "type": "string", "required": true }
      ]
    }
  ],
  "platform_segments": {
    "yunhu": [
      { "type": "yunhu_form", "name": "表单", "fields": [{ "name": "form_id", "type": "string" }] }
    ],
    "telegram": [
      { "type": "telegram_sticker", "name": "贴纸", "fields": [{ "name": "file_id", "type": "string" }] }
    ]
  }
}
```

---

## 日志 API

### GET `/api/logs`

获取日志列表（支持过滤和搜索）。

| 参数 | 位置 | 类型 | 必填 | 说明 |
|------|------|------|------|------|
| `limit` | query | int | 否 | 返回条数（默认 100） |
| `module` | query | string | 否 | 模块名过滤（部分匹配） |
| `level` | query | string | 否 | 等级过滤（暂未实现） |
| `search` | query | string | 否 | 关键词搜索 |

**响应：**

```json
{
  "logs": [
    {
      "module": "Core",
      "timestamp": "2024-01-01 12:00:00",
      "message": "日志内容",
      "level": "",
      "full": "完整日志行"
    }
  ],
  "total": 150
}
```

---

### POST `/api/logs/clear`

清空 Dashboard 日志缓存。

**响应：**

```json
{
  "success": true,
  "message": "日志缓存已清空"
}
```

---

### 导出运行日志

- `GET /api/logs/export`

导出框架内存日志为可下载文件（text/plain 附件）。

## 生命周期 API

### GET `/api/lifecycle`

获取生命周期事件列表。

**响应：**

```json
{
  "events": [],
  "total": 10
}
```

---

### POST `/api/lifecycle/clear`

清空生命周期事件。

**响应：**

```json
{
  "success": true
}
```

---

## 性能监控 API

### GET `/api/performance`

获取性能监控数据（系统状态 + WebSocket 连接统计 + 生命周期计数）。

**响应：**

```json
{
  "system": {},
  "websocket": {
    "active_connections": 3,
    "uptime_seconds": 3600,
    "uptime_human": "1 小时"
  },
  "lifecycle_counts": {}
}
```

---

### 健康检查

- `GET /api/health`

轻量探活端点：返回进程存活与基础运行指标，供外部监控探针使用。

## 路由信息 API

### GET `/api/routes`

获取所有已注册的 HTTP 和 WebSocket 路由。

**响应：**

```json
{
  "http_routes": [
    {
      "path": "/api/status",
      "full_path": "/Dashboard/api/status",
      "method": "GET",
      "module": "Dashboard",
      "handler": {
        "name": "_api_status",
        "file": "Core.py",
        "line": 1534
      }
    }
  ],
  "ws_routes": [
    {
      "path": "/ws",
      "full_path": "/Dashboard/ws",
      "module": "Dashboard",
      "has_auth": false,
      "auto_accept": true,
      "handler": {}
    }
  ]
}
```

---

## 消息统计 API

### GET `/api/message-stats`

获取消息统计（按类型、平台、小时聚合）。

**响应：**

```json
{
  "total_events": 5000,
  "by_type": {
    "message": 3000,
    "notice": 2000
  },
  "by_platform": {
    "qq": 4000,
    "telegram": 1000
  },
  "hourly": {
    "1700000000": 150
  }
}
```

---

## 审计日志 API

### GET `/api/audit`

获取操作审计日志。

| 参数 | 位置 | 类型 | 必填 | 说明 |
|------|------|------|------|------|
| `limit` | query | int | 否 | 返回条数（默认 200） |
| `action` | query | string | 否 | 操作类型过滤 |

**响应：**

```json
{
  "logs": [],
  "total": 50
}
```

---

### POST `/api/audit/clear`

清空审计日志。

**响应：**

```json
{
  "success": true
}
```

---

## 备份恢复 API

### GET `/api/backup/export`

导出配置、全部存储键、KV 之外的全部数据表和审计日志。切换存储后端前用它把数据带走，切换并重启后用导入恢复。

**响应：**

```json
{
  "version": "2.0",
  "timestamp": 1700000000,
  "backend": "sqlite",
  "config": {},
  "storage": {},
  "tables": [
    {
      "name": "users",
      "columns": {"id": "INTEGER PRIMARY KEY AUTOINCREMENT", "name": "TEXT NOT NULL"},
      "primary_key": [],
      "rows": [[1, "a"]]
    }
  ],
  "audit_log": []
}
```

- `tables`：除 KV 主表 `config` 外的每张表。`columns` 是 SQLite 风格的列定义，行的列序与之对应；`primary_key` 仅在复合主键时非空。
- `bytes` 单元格写作 `{"__ep_b64__": "<base64>"}`，时间与定点数写作字符串。

---

### POST `/api/backup/import`

导入备份：先把数据表写入当前存储后端，再恢复存储键与配置。

- 跳过 Dashboard 自身配置、`__ep_` 存储键和 `ErisPulse.storage` 配置节（否则会把后端改回去）。
- 目标库里有非空同名表时整体中止并返回 409，此时配置和存储键都未改动；带上 `?overwrite=true` 则清空这些表后导入。
- 每张表分批写入，每批一个短事务，导入后核对行数。
- `version` 为 `1.0` 的旧备份没有 `tables`，按原样只恢复配置与存储键。

**请求体：** 备份导出的完整 JSON 对象。

**响应：**

```json
{
  "success": true,
  "config_restored": 50,
  "storage_restored": 10,
  "tables": [{"name": "users", "rows": 1, "ok": true}]
}
```

有表导入失败时 `success` 为 `false`，对应的表带 `error` 字段；备份文件不合规返回 400。

---

## 文件管理 API

> 所有路径相对于项目根目录，自动防止目录穿越攻击。

### GET `/api/files/browse`

浏览目录内容。

| 参数 | 位置 | 类型 | 必填 | 说明 |
|------|------|------|------|------|
| `path` | query | string | 否 | 目录路径（默认 `.`） |
| `sort` | query | string | 否 | 排序方式：`name`/`size`/`modified`/`type` |
| `hidden` | query | string | 否 | `true` 显示隐藏文件 |

**响应：**

```json
{
  "path": "src",
  "absolute_path": "/project/src",
  "entries": [
    {
      "name": "main.py",
      "path": "src/main.py",
      "type": "file",
      "size": 1024,
      "modified": 1700000000,
      "permissions": "rw-r--r--",
      "mode_octal": "0o644",
      "readable": true,
      "writable": true
    }
  ],
  "total": 1
}
```

---

### GET `/api/files/read`

读取文件内容（最大 2MB，敏感文件禁止读取）。

| 参数 | 位置 | 类型 | 必填 | 说明 |
|------|------|------|------|------|
| `path` | query | string | 是 | 文件路径 |
| `encoding` | query | string | 否 | 编码（默认 `utf-8`） |

**响应：**

```json
{
  "content": "文件内容...",
  "size": 1024,
  "encoding": "utf-8",
  "path": "src/main.py"
}
```

**错误：** 403（敏感文件）、413（文件过大）、415（二进制文件）

---

### PUT `/api/files/write`

写入文件内容。

**请求体：**

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `path` | string | 是 | 文件路径 |
| `content` | string | 是 | 文件内容 |
| `encoding` | string | 否 | 编码（默认 `utf-8`） |

**响应：**

```json
{
  "success": true,
  "path": "src/main.py",
  "size": 1024
}
```

---

### POST `/api/files/upload`

上传文件（最大 50MB）。

**请求体：** `multipart/form-data`

| 参数 | 位置 | 类型 | 必填 | 说明 |
|------|------|------|------|------|
| `files` / `file` | form | file[] | 是 | 文件列表 |
| `path` | query | string | 否 | 目标目录（默认 `.`） |

**响应：**

```json
{
  "success": true,
  "uploaded": [
    { "name": "test.py", "size": 1024 }
  ],
  "count": 1
}
```

---

### GET `/api/files/download`

下载文件（流式响应）。

| 参数 | 位置 | 类型 | 必填 | 说明 |
|------|------|------|------|------|
| `path` | query | string | 是 | 文件路径 |

**响应：** 二进制文件流（`application/octet-stream`）

---

### POST `/api/files/mkdir`

创建目录。

**请求体：**

```json
{
  "path": "new_dir",
  "recursive": true
}
```

**响应：**

```json
{
  "success": true,
  "path": "new_dir"
}
```

---

### POST `/api/files/delete`

批量删除文件/目录。

**请求体：**

```json
{
  "paths": ["file1.txt", "dir1"]
}
```

**响应：**

```json
{
  "success": true,
  "deleted": ["file1.txt"],
  "count": 1
}
```

---

### POST `/api/files/rename`

重命名/移动文件或目录。

**请求体：**

```json
{
  "old_path": "old_name.txt",
  "new_path": "new_name.txt"
}
```

---

### POST `/api/files/copy`

复制文件或目录。

**请求体：**

```json
{
  "src": "source.txt",
  "dst": "copy.txt"
}
```

---

### POST `/api/files/chmod`

修改文件权限。

**请求体：**

```json
{
  "path": "script.sh",
  "mode": "755"
}
```

**响应：**

```json
{
  "success": true,
  "mode": "0o755"
}
```

---

### GET `/api/files/stat`

获取文件/目录详细信息。

| 参数 | 位置 | 类型 | 必填 | 说明 |
|------|------|------|------|------|
| `path` | query | string | 是 | 文件路径 |

**响应：**

```json
{
  "name": "main.py",
  "path": "src/main.py",
  "type": "file",
  "size": 1024,
  "modified": 1700000000,
  "created": 1700000000,
  "permissions": "rw-r--r--",
  "mode_octal": "0o644",
  "readable": true,
  "writable": true,
  "executable": false,
  "is_symlink": false
}
```

---

### GET `/api/files/search`

递归搜索文件（通配符匹配）。

| 参数 | 位置 | 类型 | 必填 | 说明 |
|------|------|------|------|------|
| `path` | query | string | 否 | 搜索目录（默认 `.`） |
| `pattern` | query | string | 否 | 通配符模式（默认 `*`） |
| `limit` | query | int | 否 | 最大结果数（默认 100） |

**响应：**

```json
{
  "results": [],
  "total": 5,
  "pattern": "*.py"
}
```

---

### POST `/api/files/compress`

压缩文件/目录为 ZIP。

**请求体：**

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `paths` | string[] | 是 | 要压缩的路径列表 |
| `archive_name` | string | 否 | 压缩包名（默认 `archive.zip`） |

**响应：** ZIP 文件二进制流

---

### POST `/api/files/decompress`

解压压缩包（支持 `.zip`、`.tar.gz`、`.tgz`、`.tar.bz2`、`.tar.xz`、`.tar`）。

**请求体：**

```json
{
  "path": "archive.zip"
}
```

**响应：**

```json
{
  "success": true,
  "path": "extracted_dir"
}
```

---

### 远程拉取文件

- `POST /api/files/fetch`

从远端 URL 拉取文件存入指定目录（用于直接下载安装包/资源）。请求：`{"url": ..., "dir": ..., "name": ...}`

## 命令管理 API

### GET `/api/commands`

获取所有命令信息及全局设置。

**响应：**

```json
{
  "commands": [],
  "global_settings": {
    "prefix": "/",
    "prefixes": ["/"],
    "case_sensitive": true,
    "allow_space_prefix": false,
    "must_at_bot": false
  },
  "acl_default_allow": true,
  "platforms": ["qq", "telegram"],
  "total": 10
}
```

> 每条命令额外携带：`owner`（归属模块）、`acl`（`{"allow": [], "deny": []}` 用户黑白名单，标识格式 `platform:uid`）、`params`（参数覆写，如 `master` / `hidden`）。

---

### PUT `/api/commands/{name}`

更新命令规则。

| 参数 | 位置 | 类型 | 必填 | 说明 |
|------|------|------|------|------|
| `name` | path | string | 是 | 命令名称 |

**请求体：**

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `enabled` | boolean | 否 | 是否启用 |
| `aliases` | string[] | 否 | 别名列表 |
| `allowed_platforms` | string[] | 否 | 允许的平台列表 |
| `blocked_platforms` | string[] | 否 | 屏蔽的平台列表 |
| `transform_to` | string | 否 | 命令转换目标 |
| `acl` | object | 否 | `{"allow": ["platform:uid"], "deny": [...]}` 用户黑白名单（写入 `overrides.acl`，均空时清除） |
| `params` | object | 否 | `{"master": bool, "hidden": bool}` 命令参数覆写（写入 `overrides.command`，用户优先） |

**响应：**

```json
{
  "success": true,
  "rule": {
    "enabled": true,
    "aliases": ["h"],
    "allowed_platforms": [],
    "blocked_platforms": []
  },
  "acl": { "allow": [], "deny": [] },
  "params": {}
}
```

---

### 命令设置更新

- `PUT /api/commands/settings`

更新命令系统设置（前缀 / 忽略自身等）。请求体为设置对象，保存后即热生效。

### 主人配置

- `GET /api/master`：读取主人配置（全局列表与平台字典互斥）
- `PUT /api/master`：保存主人配置；保存时全局 ID 合并进各平台条目

### 命令执行与确认

- `POST /api/exec`：以框架身份执行命令，返回执行输出
- `POST /api/confirm`：危险命令二次确认（配合 exec 返回的确认令牌）

## 作用域 API

> 需要 ErisPulse **2.8.0+**（不支持时 `GET /api/scope` 返回 `{"supported": false}`）。
> 所有写入均为持久化语义（用户配置），模块卸载不会回收。

### GET `/api/scope`

获取作用域拓扑、运行统计与运行时绑定（含归属 owner）。

**响应：**

```json
{
  "supported": true,
  "default_allow": true,
  "topology": {
    "platforms": {"onebot11": {"modules": ["Chat"], "blocked": []}},
    "bots": {},
    "sessions": {},
    "identity": {"adapters": {}, "bots": {}, "sessions": {}, "users": {}},
    "actions": {"MyModule": {"send": {"deny": true}}}
  },
  "stats": {
    "module_calls": 0, "module_filtered": 0,
    "identity_checks": 0, "identity_denied": 0,
    "action_checks": 0, "action_denied": 0,
    "cache_hits": 0, "cache_misses": 0
  },
  "runtime_bindings": [{"path": "bots.onebot11.123.modules", "owner": "SomeModule", "value": {}}]
}
```

---

### PUT `/api/scope/settings`

更新全局设置。

**请求体：**

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `default_allow` | boolean | 是 | 全局兜底（false = 隐式拒绝严格模式） |

**响应：** `{"success": true, "default_allow": true}`

---

### POST `/api/scope/module`

设置模块维度绑定（平台 / Bot / 会话三级）。

**请求体：**

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `platform` | string | 是 | 平台名 |
| `bot_id` | string | 否 | Bot ID |
| `session_id` | string | 否 | 会话 ID |
| `modules` | string[] | 否 | 白名单条目（精确 / glob / `re:` 正则） |
| `blocked` | string[] | 否 | 黑名单条目 |
| `merge` | boolean | 否 | 与现有绑定逐条目并集（默认整体替换） |

**响应：** `{"success": true}`

---

### DELETE `/api/scope/module`

移除模块维度绑定。请求体同上（仅需 `platform` / `bot_id` / `session_id`）。

**响应：** `{"success": true, "removed": true}`

---

### POST `/api/scope/identity`

设置身份维度准入策略。

**请求体：**

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `platform` | string | 是 | 平台名 |
| `bot_id` | string | 否 | Bot ID |
| `session_id` | string | 否 | 会话 ID |
| `user_id` | string | 否 | 用户 ID（支持 glob） |
| `allow` | boolean | 否 | 放行 |
| `deny` | boolean | 否 | 拒绝（`allow`/`deny` 至少一项） |

**响应：** `{"success": true}`

---

### DELETE `/api/scope/identity`

移除身份绑定。请求体同上（无需 `allow`/`deny`）。

---

### POST `/api/scope/action`

设置模块出站动作限制规则。

**请求体：**

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `module` | string | 是 | 模块名 |
| `action` | string | 是 | `send` / `api` / `request` / `call` |
| `allow` | string[] | 否 | 白名单条目 |
| `deny` | boolean \| string[] | 否 | 全禁（true）或黑名单条目 |

**响应：** `{"success": true}`

---

### DELETE `/api/scope/action`

移除出站限制。`action` 省略时移除该模块全部动作限制。

**响应：** `{"success": true, "removed": true}`

---

### POST `/api/scope/test`

作用域判定测试器。

**请求体：**

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `kind` | string | 是 | `module` / `identity` / `action` |
| `platform` | string | kind=module/identity 时 | 平台名 |
| `bot_id` | string | 否 | Bot ID |
| `session_id` | string | 否 | 会话 ID |
| `user_id` | string | kind=identity 时 | 用户 ID |
| `module` | string | kind=module/action 时 | 模块名 |
| `action` | string | kind=action 时 | 动作类型 |
| `name` | string | 否 | 调用名（send 方法 / api 动作） |

**响应：** `{"kind": "module", "allowed": true}`

---

### POST `/api/scope/stats/reset`

重置作用域运行统计。

**响应：** `{"success": true}`

---

### POST `/api/scope/runtime/cleanup`

清理指定归属者的运行时绑定（归属权手动回收）。

**请求体：** `{"owner": "ModuleName"}`

**响应：** `{"success": true, "removed": 2}`

---

### GET `/api/scope/export`

导出全部作用域规则为可分享的 JSON 配置（含导出时间与 `default_allow`）。

**响应：**

```json
{
  "type": "erispulse_scope_config",
  "version": 1,
  "exported_at": "2026-09-11T12:00:00",
  "default_allow": true,
  "config": {
    "platforms": {},
    "bots": {},
    "sessions": {},
    "identity": {"adapters": {}, "bots": {}, "sessions": {}, "users": {}},
    "actions": {}
  }
}
```

---

### POST `/api/scope/import`

导入他人分享的作用域配置。

**请求体：**

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `config` | object | 是 | 导出的 `config` 结构（也可直接传整个导出文件内容） |
| `mode` | string | 否 | `merge`（默认，逐条合并）/ `replace`（先持久化清空现有规则再写入） |
| `default_allow` | boolean | 否 | 同时应用导出文件中的全局兜底开关 |

**响应：**

```json
{
  "success": true,
  "mode": "merge",
  "imported": {"platforms": 1, "bots": 1, "sessions": 0, "identity": 2, "actions": 2}
}
```

---

## 拓扑 API

### GET `/api/topology`

获取完整拓扑树（模块归属资源、适配器与 Bot 状态、作用域绑定）。需要 ErisPulse 2.8.0+。

**响应：**

```json
{
  "supported": true,
  "topology": {
    "modules": {
      "Chat": {
        "loaded": true, "enabled": true, "depends": [],
        "commands": ["chat"], "handlers": {"message": 2},
        "routes": {"http": ["/Chat/api"], "ws": [], "sse": []},
        "lifecycle_hooks": 3
      }
    },
    "adapters": {
      "onebot11": {
        "status": "started", "enabled": true,
        "bots": {"123": {"status": "online", "scope": {}}},
        "scope": {"modules": [], "blocked": []}
      }
    },
    "scope": {}
  }
}
```

---

## 视图 API

### GET `/api/views`

获取所有已注册的模块视图。

**响应：**

```json
{
  "views": []
}
```

---

## 集群管理 API

### GET `/api/cluster/nodes`

获取集群节点列表。

**响应：**

```json
{
  "nodes": [],
  "local": {
    "id": "local",
    "name": "本地实例"
  }
}
```

---

### POST `/api/cluster/nodes`

添加集群节点。

**请求体：**

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | string | 是 | 节点 ID（不能为 `local`） |
| `name` | string | 否 | 节点名称 |
| `url` | string | 是 | 节点 URL |
| `token` | string | 是 | 节点认证 Token |

**响应：**

```json
{
  "success": true,
  "node": {}
}
```

---

### PUT `/api/cluster/nodes/{node_id}`

更新集群节点信息。

| 参数 | 位置 | 类型 | 必填 | 说明 |
|------|------|------|------|------|
| `node_id` | path | string | 是 | 节点 ID |

**请求体：**

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `name` | string | 否 | 节点名称 |
| `url` | string | 否 | 节点 URL |
| `token` | string | 否 | 认证 Token |
| `enabled` | boolean | 否 | 是否启用 |

---

### DELETE `/api/cluster/nodes/{node_id}`

删除集群节点。

| 参数 | 位置 | 类型 | 必填 | 说明 |
|------|------|------|------|------|
| `node_id` | path | string | 是 | 节点 ID |

---

### POST `/api/cluster/nodes/{node_id}/ping`

Ping 测试节点连通性。

| 参数 | 位置 | 类型 | 必填 | 说明 |
|------|------|------|------|------|
| `node_id` | path | string | 是 | 节点 ID |

**响应：**

```json
{
  "online": true,
  "latency_ms": 50
}
```

---

### POST `/api/cluster/nodes/{node_id}/probe`

探测节点详细信息。

| 参数 | 位置 | 类型 | 必填 | 说明 |
|------|------|------|------|------|
| `node_id` | path | string | 是 | 节点 ID |

---

### GET `/api/cluster/nodes/{node_id}/status`

获取节点运行状态和系统信息。

| 参数 | 位置 | 类型 | 必填 | 说明 |
|------|------|------|------|------|
| `node_id` | path | string | 是 | 节点 ID |

**响应：**

```json
{
  "online": true,
  "latency_ms": 50,
  "dashboard_version": "1.0.0",
  "status": {},
  "system": {},
  "capabilities": {}
}
```

---

### ANY `/api/cluster/proxy/{node_id}/{path}`

代理请求到指定节点（支持 GET/POST/PUT/DELETE）。

| 参数 | 位置 | 类型 | 必填 | 说明 |
|------|------|------|------|------|
| `node_id` | path | string | 是 | 目标节点 ID |
| `path` | path | string | 是 | 代理路径 |

**请求体：** 根据 HTTP 方法自动转发 JSON / Query 参数。

---

### GET `/api/cluster/overview`

获取集群总览（本地 + 所有远程节点状态）。

**响应：**

```json
{
  "nodes": {
    "local": {
      "online": true,
      "name": "本地实例",
      "latency_ms": 0,
      "dashboard_version": "1.0.0",
      "status": {
        "framework": {},
        "adapters": {},
        "modules": {},
        "adapters_count": 2,
        "modules_count": 5,
        "events_count": 5000
      },
      "system": {}
    }
  }
}
```

---

### POST `/api/cluster/sync/events`

同步事件到目标节点。

**请求体：**

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `source_node` | string | 是 | 源节点 ID |
| `target_nodes` | string[] | 是 | 目标节点 ID 列表 |
| `event_types` | string[] | 否 | 事件类型过滤 |

**响应：**

```json
{
  "results": {
    "node1": { "success": true },
    "node2": { "success": false, "error": "node_not_found" }
  }
}
```

---

### 节点代理

- `ANY /api/cluster/proxy/{node_id}/{path:path}`

将任意请求转发至指定集群节点执行（聚合页面的数据来源）。远端节点未授权时返回
`{"error": "remote_unauthorized"}`，前端据此提示重新配置节点凭据。

## 外观与自定义

- `GET /api/appearance`：读取外观配置（背景图 / 字体 / 强调色等）
- `PUT /api/appearance`：保存外观配置，保存后经 WebSocket 广播 `appearance_changed`
- `POST /api/appearance/upload`：上传背景图（仅图片文件，最大 5MB），响应 `{"success": true, "url": ...}`
- `POST /api/fonts/upload`：上传自定义字体（ttf/otf/woff/woff2），响应 `{"success": true, "url": ..., "name": ...}`
- `POST /api/fonts/delete`：删除已上传字体（仅限 fonts_upload 目录内）

## 诊断与能力

- `GET /api/health`：进程存活与基础指标（探针用）
- `GET /api/capabilities`：SDK 能力探测表，前端按能力显隐功能入口
- `GET /api/diagnostics`：诊断快照（框架信息 + 运行状态 + SDK dump_state + 近期审计）
- `GET /api/connections`：连接注册表面板数据（`{"supported": true, "connections": [...], "stats": {...}}`；旧 SDK 返回 `supported=false`）
- `POST /api/connections/close`：关闭指定连接（管理面操作，记审计）

## 会话收件箱 API

- `GET /api/transcript?session=...`：查询单会话近期消息（时间升序，含 role / text / ts / sender / meta）
- `GET /api/transcript/info`：能力探测与配置段（enabled / max_per_session / ttl_hours）
- `GET /api/transcript/retention`：当前生效的保留策略
- `PUT /api/transcript/retention`：更新保留策略
- `GET /api/transcript/sessions`：收件箱会话列表
- `GET /api/transcript/trace`：按事件追溯消息链路
- `POST /api/transcript/clear`：清空指定会话收件箱（记审计）

## 存储表管理

- `GET /api/storage/tables`：列出存储全部表 `[{"name": ..., "rows": ..., "builtin": ...}]`（后端方言探测后直查系统表）
- `GET /api/storage/table?name=...&page=...&size=...`：分页读取表数据 `{"columns": [...], "rows": [...], "total": ..., "page": ..., "size": ...}`
- `POST /api/storage/table/clear`：清空表数据（DELETE 全表，不 DropTable；危险操作，记审计）

## 模块影子配置

影子（shadow）机制：将新版模块代码在独立前缀下加载运行，对比行为无误后再正式切换。

- `POST /api/modules/{name}/shadow`：影子操作，`action=start`（source 为新版代码路径）/ `promote` / `dismiss`
- `GET /api/modules/{name}/shadow/diff`：影子与线上行为对比；未绑定影子时 `active=false`（亦作为状态查询）
- `POST /api/modules/{name}/shadow/upload`：上传新版代码并绑定影子
- `GET /api/modules/{name}/commands`：模块已注册命令清单（SDK 命令总览按模块过滤）
- `GET /api/ownership`：资源归属审计——各 owner 在册资源计数（只读）+ 孤儿扫描

## WebSocket

### WS `/ws`

WebSocket 实时推送连接。

| 参数 | 位置 | 类型 | 必填 | 说明 |
|------|------|------|------|------|
| `token` | query | string | 是 | 认证 Token |

**心跳：** 每 30 秒发送 `{"type": "ping"}`

**推送消息类型：**

| type | 说明 |
|------|------|
| `ping` | 心跳 |
| `install_progress` | 安装/升级进度 |
| `module_changed` | 模块状态变更 |
| `event` | 实时事件 |

---

## API 标签总览

| 标签 | 说明 | 涉及 API |
|------|------|----------|
| `无需认证` | 不需要 Token 即可访问 | `/api/adapter-logos`、`/api/store/install/status` |
| `异步任务` | 返回 `task_id`，需轮询状态 | 所有安装/升级/卸载接口 |
| `审计记录` | 操作会被记录到审计日志 | 所有写操作 |
| `热重载` | 修改后自动生效，无需重启 | 适配器配置/账户更新 |
| `受保护` | 核心包不可卸载，Dashboard 不可禁用 | `/api/packages/uninstall`、模块 disable |

---

## 状态码说明

| 状态码 | 说明 |
|--------|------|
| 200 | 请求成功 |
| 400 | 参数错误 |
| 401 | 未认证（Token 无效） |
| 403 | 禁止访问（路径越权、敏感文件） |
| 404 | 资源不存在 |
| 409 | 冲突（已存在） |
| 413 | 文件过大 |
| 415 | 不支持的媒体类型 |
| 429 | 请求过多（登录限流） |
| 500 | 服务器内部错误 |
| 502 | 代理错误（集群） |
| 503 | 服务不可用（集群未初始化） |
