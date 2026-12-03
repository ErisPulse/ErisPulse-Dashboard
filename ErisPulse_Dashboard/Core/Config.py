"""
Dashboard 配置定义

集中管理 Dashboard 模块自身的配置键与默认值，
与主逻辑（Core.py 的 _load_config）分离。

{!--< tips >!--}
1. 这里是纯数据，不依赖声明式 ConfigClass，兼容旧版本 SDK
2. Dashboard 模块配置存储于配置根下的 "Dashboard" 段
3. 框架级默认配置见 Constants.py 的 DEFAULT_ERISPULSE_CONFIG
{!--< /tips >!--}
"""

# Dashboard 模块自身配置默认值（首次写入配置时使用）
DASHBOARD_DEFAULT_CONFIG = {
    "max_event_log": 500,
    "log_retention_days": 14,
    # Git 直装包的定期检查 / 自动升级（包管理页可改，保存即生效）
    "git_auto_check": True,
    "git_auto_upgrade": False,
    "git_check_interval": 6,
    # 配置与存储的定时备份（设置页可改）：间隔小时数 / 保留份数；目录缺省为工作目录下 data/backups
    "auto_backup_enabled": True,
    "auto_backup_interval": 24,
    "auto_backup_keep": 7,
}
