"""ApiDrivers：驱动注册表类目分组 API 与外部 CLI 命令只读 API。

驱动类目清单 = SDK DriverRegistry.categories() ∪ 预留类目
（Constants.RESERVED_DRIVER_CATEGORIES），storage 类目恒在。
驱动 schema 由其 ConfigClass 生成（与适配器/模块配置表单同源）；
旧 SDK 无 schema API 时返回 null，前端回退内置字段定义。

外部 CLI 命令经 erispulse.cli.commands 入口点只读发现：SDK 的命令注册表
仅在 CLI 进程内填充，服务端进程无查询 API，本端点自行扫描入口点。
"""

import importlib.metadata

from fastapi import Request
from fastapi.responses import JSONResponse

from .Constants import (
    CLI_COMMANDS_ENTRY_POINT_GROUP,
    DRIVER_CATEGORY_ORDER,
    RESERVED_DRIVER_CATEGORIES,
    STORAGE_DRIVER_PACKAGES,
    STORAGE_DRIVER_PACKAGES_LEGACY,
    STORAGE_LEGACY_BACKENDS,
    STORAGE_LEGACY_ENTRY_POINT_GROUP,
)

# 后端别名（与 SDK storage 配置容错一致）
_BACKEND_ALIASES = {"postgresql": "postgres"}


class ApiDriversMixin:
    """驱动注册表（按类目分组）与外部 CLI 命令只读 API。"""

    def _driver_registry(self):
        """SDK 统一驱动注册表（2.13+）；旧 SDK 返回 None。"""
        try:
            from ErisPulse.Core.drivers import drivers

            return drivers
        except ImportError:
            return None

    def _resolve_driver_schema(self, config_class) -> dict | None:
        """ConfigClass → 配置表单 schema（i18n 已解析）；不可用时返回 None。

        规范导入位置 Core.Bases.config_schema，旧 SDK 回退 runtime shim。
        """
        if config_class is None:
            return None
        try:
            try:
                from ErisPulse.Core.Bases.config_schema import resolve_config_schema
            except ImportError:
                from ErisPulse.runtime.config_schema import resolve_config_schema

            return resolve_config_schema(config_class)
        except Exception:
            return None

    def _backend_schema_fallback(self, storage_mod, name: str) -> dict | None:
        """get_backend_schema(name) 兜底（ConfigClass 不可得时）；旧 SDK 返回 None。

        返回的 schema 描述可能为 i18n 字典，前端渲染器取 default 兜底串。
        """
        if storage_mod is None:
            return None
        get_schema = getattr(storage_mod, "get_backend_schema", None)
        if not callable(get_schema):
            return None
        try:
            return get_schema(name)
        except Exception:
            return None

    def _dist_of_module(self, module_name: str) -> str:
        """模块导入名 → 发行包名（安装引导按包名匹配驱动）。"""
        top = (module_name or "").split(".")[0]
        if not top:
            return ""
        try:
            dists = importlib.metadata.packages_distributions().get(top) or []
            return dists[0] if dists else ""
        except Exception:
            return ""

    def _driver_categories(self, registry) -> list[str]:
        """类目清单：注册表类目 ∪ 预留类目 ∪ storage；按展示顺序排序。"""
        cats = {"storage", *RESERVED_DRIVER_CATEGORIES}
        if registry is not None:
            try:
                cats.update(registry.categories())
            except Exception:
                pass
        ordered = [c for c in DRIVER_CATEGORY_ORDER if c in cats]
        ordered.extend(sorted(cats - set(ordered)))
        return ordered

    def _storage_driver_entries(self, registry) -> tuple[list[dict], str, bool]:
        """storage 类目驱动条目 + 当前生效 backend + use_global_db。"""
        cfg = self.sdk.config
        backend = str(cfg.getConfig("ErisPulse.storage.backend") or "sqlite")
        backend = backend.strip().lower()
        backend = _BACKEND_ALIASES.get(backend, backend)
        use_global_db = bool(cfg.getConfig("ErisPulse.storage.use_global_db"))

        storage_mod = None
        try:
            from ErisPulse.Core import storage as storage_mod
        except ImportError:
            storage_mod = None

        registered: set[str] = set()
        if registry is not None:
            try:
                # 重新扫描入口点：新装驱动包无需重启即可出现在配置表单
                registry.discover(
                    "storage", legacy_groups=(STORAGE_LEGACY_ENTRY_POINT_GROUP,)
                )
                registered = set(registry.list("storage"))
            except Exception:
                registered = set()
        elif storage_mod is not None:
            get_backends = getattr(storage_mod, "get_registered_backends", None)
            if callable(get_backends):
                try:
                    registered = set(get_backends())
                except Exception:
                    registered = set()

        has_registry = registry is not None
        names = sorted(registered | set(STORAGE_LEGACY_BACKENDS))
        defaults = {}
        if storage_mod is not None:
            defaults_fn = getattr(storage_mod, "backend_config_defaults", None)
            if callable(defaults_fn):
                try:
                    defaults = defaults_fn() or {}
                except Exception:
                    defaults = {}

        entries = []
        for name in names:
            cls = None
            if registry is not None:
                cls = registry.get("storage", name)
            elif storage_mod is not None:
                cls = getattr(storage_mod, "_REGISTRY", {}).get(name)
            config_class = getattr(cls, "ConfigClass", None)
            if storage_mod is not None:
                get_cc = getattr(storage_mod, "get_backend_config_class", None)
                if callable(get_cc):
                    try:
                        config_class = get_cc(name) or config_class
                    except Exception:
                        pass
            live = cfg.getConfig("ErisPulse.storage." + name) or {}
            values = dict(defaults.get(name) or {})
            if isinstance(live, dict):
                values.update(live)
            if name in registered and has_registry:
                packages = []
            elif has_registry:
                packages = list(STORAGE_DRIVER_PACKAGES.get(name, []))
            else:
                packages = list(STORAGE_DRIVER_PACKAGES_LEGACY.get(name, []))
            package = self._dist_of_module(getattr(cls, "__module__", ""))
            if not package and name == "sqlite":
                package = self._dist_of_module("ErisPulse")
            if not package and has_registry:
                pkgs = STORAGE_DRIVER_PACKAGES.get(name) or []
                package = pkgs[0] if pkgs else ""
            schema = self._resolve_driver_schema(config_class)
            if schema is None:
                schema = self._backend_schema_fallback(storage_mod, name)
            entries.append(
                {
                    "name": name,
                    "schema": schema,
                    "values": values,
                    "active": name == backend,
                    "registered": name in registered,
                    "packages": packages,
                    "package": package,
                }
            )
        return entries, backend, use_global_db

    async def _api_drivers(self, request: Request) -> JSONResponse:
        """GET /api/drivers：按类目分组的驱动清单。

        返回 {success, backend, use_global_db,
              categories: {类目: {drivers: [{name, schema, values, active, ...}]}}}；
        storage 的 active = 当前生效 backend。
        """
        registry = self._driver_registry()
        categories: dict[str, dict] = {}
        storage_entries, backend, use_global_db = self._storage_driver_entries(registry)
        for cat in self._driver_categories(registry):
            if cat == "storage":
                categories[cat] = {"drivers": storage_entries}
                continue
            drivers = []
            if registry is not None:
                try:
                    registry.discover(cat)
                except Exception:
                    pass
                for name in registry.list(cat):
                    cls = registry.get(cat, name)
                    # 非 storage 类目配置节：ErisPulse.drivers.<类目>.<注册名>
                    # （storage 沿用已发布的 ErisPulse.storage.<后端名> 契约）
                    live = self.sdk.config.getConfig(
                        "ErisPulse.drivers." + cat + "." + name
                    )
                    drivers.append(
                        {
                            "name": name,
                            "schema": self._resolve_driver_schema(
                                getattr(cls, "ConfigClass", None)
                            ),
                            "values": live if isinstance(live, dict) else {},
                            "active": False,
                            "registered": True,
                            "packages": [],
                            "package": self._dist_of_module(
                                getattr(cls, "__module__", "")
                            ),
                        }
                    )
            categories[cat] = {"drivers": drivers}
        return JSONResponse(
            {
                "success": True,
                "backend": backend,
                "use_global_db": use_global_db,
                "categories": categories,
            }
        )

    async def _api_drivers_config_set(self, request: Request) -> JSONResponse:
        """PUT /api/drivers/config：驱动配置写入（immediate=True 免 5 秒缓存延迟）。

        仅接受驱动配置前缀：ErisPulse.storage.* 与
        ErisPulse.drivers.<类目>.*（预留类目与框架 server/client 配置节隔离）。
        """
        body = await request.json()
        key, value = body.get("key", ""), body.get("value")
        if not key:
            return JSONResponse({"error": "key is required"}, status_code=400)
        parts = str(key).split(".")
        registry = self._driver_registry()
        cats = set(self._driver_categories(registry))
        valid = parts[0] == "ErisPulse" and (
            (len(parts) >= 3 and parts[1] == "storage")
            or (len(parts) >= 4 and parts[1] == "drivers" and parts[2] in cats)
        )
        if not valid:
            return JSONResponse({"error": "invalid driver config key"}, status_code=400)
        if value in ("******", "***"):
            # 掩码原样回传视为未修改（"******" 面板约定 / "***" SDK SECRET_REDACTED）
            self._add_audit_log("config_update", f"{key} (unchanged secret)", request)
            return JSONResponse({"success": True})
        self.sdk.config.setConfig(key, value, immediate=True)
        self._add_audit_log("config_update", key, request)
        return JSONResponse({"success": True})

    async def _api_cli_commands(self, request: Request) -> JSONResponse:
        """GET /api/cli/commands：已注册外部 CLI 命令只读清单。

        经 erispulse.cli.commands 入口点发现 Command 子类，读取
        name/description/aliases/category 与来源发行包；不实例化命令。
        """
        try:
            from ErisPulse.CLI.base import Command
        except ImportError:
            Command = None
        try:
            eps = importlib.metadata.entry_points()
            select = getattr(eps, "select", None)
            group_eps = (
                select(group=CLI_COMMANDS_ENTRY_POINT_GROUP)
                if callable(select)
                else eps.get(CLI_COMMANDS_ENTRY_POINT_GROUP, [])
            )
        except Exception:
            group_eps = []

        commands: dict[str, dict] = {}
        for ep in group_eps:
            dist = getattr(ep, "dist", None)
            pkg = dist.name if dist else self._dist_of_module(
                str(getattr(ep, "value", "")).split(":")[0]
            )
            try:
                loaded = ep.load()
            except Exception:
                continue
            candidates = (
                [loaded]
                if isinstance(loaded, type)
                else [getattr(loaded, n) for n in dir(loaded)]
            )
            for attr in candidates:
                if not isinstance(attr, type) or attr is Command:
                    continue
                if Command is not None:
                    if not issubclass(attr, Command):
                        continue
                elif not (
                    getattr(attr, "name", "") and getattr(attr, "description", "")
                ):
                    continue
                name = str(getattr(attr, "name", "") or "")
                if not name or name in commands:
                    continue
                desc = getattr(attr, "description", "") or ""
                if isinstance(desc, dict):
                    desc = desc.get("default", "")
                commands[name] = {
                    "name": name,
                    "description": str(desc),
                    "aliases": list(getattr(attr, "aliases", None) or []),
                    "category": str(getattr(attr, "category", "") or "misc"),
                    "package": pkg,
                    "url": ("https://pypi.org/project/" + pkg + "/") if pkg else "",
                    "repository": (
                        dist.metadata.get("Home-page", "") if dist else ""
                    ),
                }
        return JSONResponse(
            {
                "success": True,
                "commands": sorted(commands.values(), key=lambda c: c["name"]),
            }
        )