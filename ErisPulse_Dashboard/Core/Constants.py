"""
Dashboard 常量定义

集中管理 ErisPulse Dashboard 模块使用的硬编码常量与框架默认配置，
便于统一维护和修改。

{!--< tips >!--}
1. DEFAULT_ERISPULSE_CONFIG 复用框架 ErisPulse.Core.constants 中的 DEFAULT_* 常量，
   与框架官方默认配置保持一致，勿在此处硬编码魔法值
2. SENSITIVE_FILES / MAX_READ_SIZE / MAX_UPLOAD_SIZE 为文件管理安全限制
3. 修改常量前请仔细阅读注释，确认影响范围
{!--< /tips >!--}
"""

from ErisPulse.Core.constants import (
    DEFAULT_COMMAND_ALLOW_SPACE_PREFIX,
    DEFAULT_COMMAND_CASE_SENSITIVE,
    DEFAULT_COMMAND_MUST_AT_BOT,
    DEFAULT_COMMAND_PREFIX,
    DEFAULT_HANDLER_MAX_CONCURRENCY,
    DEFAULT_I18N_LANGUAGE,
    DEFAULT_LAZY_LOADING_ENABLED,
    DEFAULT_LOG_LEVEL,
    DEFAULT_LOG_MEMORY_LIMIT,
    DEFAULT_MESSAGE_IGNORE_SELF,
    DEFAULT_OFFLINE_BOT_EXPIRY_SECS,
    DEFAULT_PROACTIVE_GC_INTERVAL_SECS,
    DEFAULT_SERVER_AUTO_START,
    DEFAULT_SERVER_HOST,
    DEFAULT_SERVER_PORT,
    DEFAULT_STRICT_MODE,
    DEFAULT_UNINIT_TIMEOUT_SECS,
    DEFAULT_USE_GLOBAL_DB,
)

# ==============================================================================
# 框架默认配置（与 ErisPulse 官方 frame_config.DEFAULT_ERISPULSE_CONFIG 一致）
#
# Dashboard 自身配置请使用 ConfigClass（见 Config.py）。
# ==============================================================================
DEFAULT_ERISPULSE_CONFIG = {
    "server": {
        "host": DEFAULT_SERVER_HOST,
        "port": DEFAULT_SERVER_PORT,
        "auto_start": DEFAULT_SERVER_AUTO_START,
        "ssl_certfile": None,
        "ssl_keyfile": None,
        # 内联 PEM（优先于文件路径）；与前端 framework.js _fwDefaults 保持一致
        "ssl_cert": None,
        "ssl_key": None,
    },
    "logger": {
        "level": DEFAULT_LOG_LEVEL,
        "format": "rich",
        "log_files": [],
        "memory_limit": DEFAULT_LOG_MEMORY_LIMIT,
    },
    "storage": {
        "use_global_db": DEFAULT_USE_GLOBAL_DB,
    },
    "modules": {},
    "adapters": {},
    "event": {
        "message": {
            "ignore_self": DEFAULT_MESSAGE_IGNORE_SELF,
        },
        "command": {
            # prefix 可以是字符串（单个前缀）或列表（多个前缀）
            "prefix": DEFAULT_COMMAND_PREFIX,
            "case_sensitive": DEFAULT_COMMAND_CASE_SENSITIVE,
            "allow_space_prefix": DEFAULT_COMMAND_ALLOW_SPACE_PREFIX,
            "must_at_bot": DEFAULT_COMMAND_MUST_AT_BOT,
        },
    },
    # 框架主人系统配置
    # users 为 dict 时按平台指定: {"yunhu": ["123"], "telegram": ["456"]}
    # users 为 list 时为全局主人（所有平台生效）: ["123", "456"]
    "master": {
        "users": {},
    },
    "framework": {
        "enable_lazy_loading": DEFAULT_LAZY_LOADING_ENABLED,
        "uninit_timeout": DEFAULT_UNINIT_TIMEOUT_SECS,
        "strict_mode": DEFAULT_STRICT_MODE,
        "strict_mode_exceptions": {
            "modules": [],
            "adapters": [],
        },
        # 性能优化与主动 GC 配置
        "handler_max_concurrency": DEFAULT_HANDLER_MAX_CONCURRENCY,
        "proactive_gc_interval": DEFAULT_PROACTIVE_GC_INTERVAL_SECS,
        "offline_bot_expiry": DEFAULT_OFFLINE_BOT_EXPIRY_SECS,
    },
    "i18n": {
        "language": DEFAULT_I18N_LANGUAGE,
    },
}

# ==============================================================================
# 包类型与注册表容器
#
# 使用位置: Core/PackageManager.py（远程索引合并 / 更新比对 / 详情注册表反查）
# 契约与官方市场 packages.json 顶层容器一致；修改影响: 商店与包管理覆盖的类型范围
# ==============================================================================

# 单数类型名；顺序即组合类型（如 module+adapter）的拼接顺序
PACKAGE_TYPES = ("module", "adapter", "driver", "cli")

# 单数类型 → packages.json 顶层容器名
PACKAGE_CONTAINERS = {
    "module": "modules",
    "adapter": "adapters",
    "driver": "drivers",
    "cli": "clis",
}

# 容器名 → 单数类型
PACKAGE_TYPE_BY_CONTAINER = {v: k for k, v in PACKAGE_CONTAINERS.items()}

try:
    # SDK 2.13+ 提供驱动入口点前缀（旧 SDK 无此常量）
    from ErisPulse.Core.constants import DRIVER_ENTRY_POINT_PREFIX
except ImportError:
    DRIVER_ENTRY_POINT_PREFIX = "erispulse.driver"

try:
    # SDK 2.13+ 提供存储后端旧入口点组名（兼容扫描）
    from ErisPulse.Core.constants import STORAGE_LEGACY_ENTRY_POINT_GROUP
except ImportError:
    STORAGE_LEGACY_ENTRY_POINT_GROUP = "erispulse.storage.backends"

try:
    from ErisPulse.CLI.constants import CLI_COMMANDS_ENTRY_POINT_GROUP
except ImportError:
    CLI_COMMANDS_ENTRY_POINT_GROUP = "erispulse.cli.commands"

# ==============================================================================
# 驱动类目与存储驱动安装元数据
#
# 使用位置: Core/ApiDrivers.py（类目分组 / 缺驱动安装询问）、
#           static/js/pages/drivers.js（类目子 tab 与安装引导）
# 契约: 类目清单 = SDK DriverRegistry.categories() ∪ RESERVED_DRIVER_CATEGORIES；
#       storage 类目恒在。修改影响: 驱动 tab 的类目集合与安装提示包名。
# ==============================================================================

# 预留类目：SDK 注册表出现对应驱动后自动启用表单，无需改前端
RESERVED_DRIVER_CATEGORIES = ("client", "server")

# 类目展示顺序（未列出的类目按名称排序附后）
DRIVER_CATEGORY_ORDER = ("storage", "client", "server")

# 旧 SDK 兼容基线：backend 选择器恒提供内置三后端（未注册时走缺驱动安装询问）
STORAGE_LEGACY_BACKENDS = ("sqlite", "mysql", "postgres")

# 后端未注册时询问安装的驱动包：SDK 2.13+ 官方独立驱动包
STORAGE_DRIVER_PACKAGES = {
    "mysql": ["ErisPulse-Storage-MySQL"],
    "postgres": ["ErisPulse-Storage-Postgres"],
}

# 旧 SDK（内置 mysql/postgres 后端）缺驱动时安装的可选依赖
STORAGE_DRIVER_PACKAGES_LEGACY = {
    "mysql": ["aiomysql", "cryptography"],
    "postgres": ["asyncpg"],
}

# ==============================================================================
# 文件管理安全限制
#
# 使用位置: Core.py 文件管理 API（_is_sensitive_file / read / upload）
# ==============================================================================

# 禁止读取/写入的敏感文件名（白名单黑名单，大小写敏感）。
# 修改影响: 文件管理面板对这些文件的读写被拒绝。
SENSITIVE_FILES = {".env", "credentials.json", "id_rsa", "id_ed25519", ".htpasswd"}

# 单文件读取大小上限（字节），超过返回 413。
# 修改影响: 防止通过文件管理读取超大文件导致内存占用。
MAX_READ_SIZE = 2 * 1024 * 1024

# 单文件上传大小上限（字节），超过拒绝。
# 修改影响: 文件管理上传的大小限制。
MAX_UPLOAD_SIZE = 50 * 1024 * 1024

# SSL 证书/私钥单文件上传大小上限（字节），超过拒绝。
# 修改影响: 安全页证书上传的大小限制。
MAX_SSL_UPLOAD_SIZE = 1024 * 1024
