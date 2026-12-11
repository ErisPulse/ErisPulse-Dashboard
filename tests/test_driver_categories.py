"""驱动类目分组与外部 CLI 命令端点的离线回归。

ErisPulse SDK 以桩模块替代（不触网、不读用户 config）：
- 旧 SDK 路径（无驱动注册表）：storage 恒在内置三后端，schema 为 null，
  缺驱动安装包走旧可选依赖清单；
- 新 SDK 路径（桩注册表）：类目 = categories() ∪ 预留类目，注册驱动自动出现；
- 驱动配置写入必须 immediate=True，且仅接受驱动配置前缀。
"""

import asyncio
import importlib
import json
import sys
import types
from pathlib import Path

import pytest

CORE_DIR = Path(__file__).resolve().parents[1] / "ErisPulse_Dashboard" / "Core"

_SDK_CONST_NAMES = (
    "DEFAULT_COMMAND_ALLOW_SPACE_PREFIX",
    "DEFAULT_COMMAND_CASE_SENSITIVE",
    "DEFAULT_COMMAND_MUST_AT_BOT",
    "DEFAULT_COMMAND_PREFIX",
    "DEFAULT_HANDLER_MAX_CONCURRENCY",
    "DEFAULT_I18N_LANGUAGE",
    "DEFAULT_LAZY_LOADING_ENABLED",
    "DEFAULT_LOG_LEVEL",
    "DEFAULT_LOG_MEMORY_LIMIT",
    "DEFAULT_MESSAGE_IGNORE_SELF",
    "DEFAULT_OFFLINE_BOT_EXPIRY_SECS",
    "DEFAULT_PROACTIVE_GC_INTERVAL_SECS",
    "DEFAULT_SERVER_AUTO_START",
    "DEFAULT_SERVER_HOST",
    "DEFAULT_SERVER_PORT",
    "DEFAULT_STRICT_MODE",
    "DEFAULT_UNINIT_TIMEOUT_SECS",
    "DEFAULT_USE_GLOBAL_DB",
)


class _FakeConfig:
    def __init__(self, data=None):
        self.data = data or {}
        self.writes = []

    def getConfig(self, key):
        node = self.data
        for part in key.split("."):
            if not isinstance(node, dict) or part not in node:
                return None
            node = node[part]
        return node

    def setConfig(self, key, value, immediate=False):
        self.writes.append((key, value, immediate))
        return True


class _FakeRequest:
    def __init__(self, body=None):
        self._body = body or {}

    async def json(self):
        return self._body


def _load_mixin(extra_mods=None):
    """桩掉 ErisPulse SDK 后经合成包加载 Constants 与 ApiDrivers"""
    stub_names = [
        "ErisPulse",
        "ErisPulse.Core",
        "ErisPulse.Core.constants",
        "ErisPulse.CLI",
        "ErisPulse.CLI.constants",
        "ErisPulse.CLI.base",
    ]
    # 已装真实框架/驱动时的存量子模块同样移除，保证旧 SDK 路径不受环境影响
    extra_removed = ["ErisPulse.Core.drivers", "ErisPulse.Core.storage"]
    if extra_mods:
        stub_names.extend(extra_mods.keys())
    saved = {name: sys.modules.get(name) for name in stub_names + extra_removed}
    for name in extra_removed:
        sys.modules.pop(name, None)

    ep = types.ModuleType("ErisPulse")
    core = types.ModuleType("ErisPulse.Core")
    constants = types.ModuleType("ErisPulse.Core.constants")
    cli = types.ModuleType("ErisPulse.CLI")
    cli_constants = types.ModuleType("ErisPulse.CLI.constants")
    cli_base = types.ModuleType("ErisPulse.CLI.base")
    for name in _SDK_CONST_NAMES:
        setattr(constants, name, 0)
    constants.DRIVER_ENTRY_POINT_PREFIX = "erispulse.driver"
    constants.STORAGE_LEGACY_ENTRY_POINT_GROUP = "erispulse.storage.backends"
    cli_constants.CLI_COMMANDS_ENTRY_POINT_GROUP = "erispulse.cli.commands"
    mods = {
        "ErisPulse": ep,
        "ErisPulse.Core": core,
        "ErisPulse.Core.constants": constants,
        "ErisPulse.CLI": cli,
        "ErisPulse.CLI.constants": cli_constants,
        "ErisPulse.CLI.base": cli_base,
    }
    if extra_mods:
        mods.update(extra_mods)
    sys.modules.update(mods)

    synth = types.ModuleType("_epd_pkg_drivers_test")
    synth.__path__ = [str(CORE_DIR)]
    sys.modules["_epd_pkg_drivers_test"] = synth
    try:
        importlib.import_module("_epd_pkg_drivers_test.Constants")
        mod = importlib.import_module("_epd_pkg_drivers_test.ApiDrivers")
        yield mod
    finally:
        sys.modules.pop("_epd_pkg_drivers_test", None)
        sys.modules.pop("_epd_pkg_drivers_test.Constants", None)
        sys.modules.pop("_epd_pkg_drivers_test.ApiDrivers", None)
        for name, mod in saved.items():
            if mod is None:
                sys.modules.pop(name, None)
            else:
                sys.modules[name] = mod


@pytest.fixture()
def api_mod():
    yield from _load_mixin()


def _harness(mod, config):
    class _Harness(mod.ApiDriversMixin):
        def __init__(self):
            self.sdk = types.SimpleNamespace(config=config)
            self.audits = []

        def _add_audit_log(self, action, detail, request):
            self.audits.append((action, detail))

    return _Harness()


def _body(resp):
    return json.loads(bytes(resp.body).decode("utf-8"))


def test_legacy_sdk_categories_and_drivers(api_mod):
    cfg = _FakeConfig({"ErisPulse": {"storage": {"backend": "sqlite"}}})
    h = _harness(api_mod, cfg)
    d = _body(asyncio.run(h._api_drivers(None)))
    assert d["success"] is True
    cats = d["categories"]
    # 类目 = 注册表类目（旧 SDK 无）∪ 预留类目 ∪ storage
    assert list(cats.keys()) == ["storage", "client", "server"]
    assert cats["client"] == {"drivers": []}
    assert cats["server"] == {"drivers": []}
    names = [x["name"] for x in cats["storage"]["drivers"]]
    assert names == ["mysql", "postgres", "sqlite"]
    by_name = {x["name"]: x for x in cats["storage"]["drivers"]}
    assert by_name["sqlite"]["active"] is True
    assert by_name["mysql"]["active"] is False
    # 旧 SDK：schema 不可用返回 null；缺驱动安装包为旧可选依赖
    assert by_name["mysql"]["schema"] is None
    assert by_name["mysql"]["packages"] == ["aiomysql", "cryptography"]
    assert by_name["postgres"]["packages"] == ["asyncpg"]
    assert by_name["sqlite"]["packages"] == []


def test_backend_alias_normalization(api_mod):
    cfg = _FakeConfig({"ErisPulse": {"storage": {"backend": "postgresql"}}})
    h = _harness(api_mod, cfg)
    d = _body(asyncio.run(h._api_drivers(None)))
    assert d["backend"] == "postgres"
    by_name = {x["name"]: x for x in d["categories"]["storage"]["drivers"]}
    assert by_name["postgres"]["active"] is True


def test_registry_categories_union():
    """桩注册表：categories() ∪ 预留类目；client 注册驱动自动出现表单条目"""

    class _Registry:
        def __init__(self):
            self._cats = {"storage": {"sqlite": object}, "client": {"demo": object}}

        def categories(self):
            return sorted(self._cats)

        def list(self, cat):
            return sorted(self._cats.get(cat, {}))

        def get(self, cat, name):
            return self._cats.get(cat, {}).get(name)

        def discover(self, cat, legacy_groups=()):
            pass

    drivers_mod = types.ModuleType("ErisPulse.Core.drivers")
    drivers_mod.drivers = _Registry()
    gen = _load_mixin({"ErisPulse.Core.drivers": drivers_mod})
    mod = next(gen)
    try:
        cfg = _FakeConfig(
            {
                "ErisPulse": {
                    "storage": {"backend": "sqlite"},
                    "drivers": {"client": {"demo": {"token": "x"}}},
                }
            }
        )
        h = _harness(mod, cfg)
        d = _body(asyncio.run(h._api_drivers(None)))
        assert list(d["categories"].keys()) == ["storage", "client", "server"]
        client = d["categories"]["client"]["drivers"]
        assert len(client) == 1
        assert client[0]["name"] == "demo"
        assert client[0]["values"] == {"token": "x"}
        assert client[0]["registered"] is True
    finally:
        gen.close()


def test_driver_config_write_immediate(api_mod):
    cfg = _FakeConfig()
    h = _harness(api_mod, cfg)
    resp = asyncio.run(
        h._api_drivers_config_set(
            _FakeRequest({"key": "ErisPulse.storage.mysql.host", "value": "db.local"})
        )
    )
    assert _body(resp)["success"] is True
    assert cfg.writes == [("ErisPulse.storage.mysql.host", "db.local", True)]


def test_driver_config_rejects_non_driver_key(api_mod):
    cfg = _FakeConfig()
    h = _harness(api_mod, cfg)
    resp = asyncio.run(
        h._api_drivers_config_set(
            _FakeRequest({"key": "ErisPulse.server.port", "value": 9000})
        )
    )
    assert resp.status_code == 400
    assert cfg.writes == []


def test_driver_config_reserved_category_namespace(api_mod):
    """预留类目配置走 ErisPulse.drivers.<类目>.*，与框架 server 配置节隔离"""
    cfg = _FakeConfig()
    h = _harness(api_mod, cfg)
    resp = asyncio.run(
        h._api_drivers_config_set(
            _FakeRequest({"key": "ErisPulse.drivers.client.demo.token", "value": "x"})
        )
    )
    assert _body(resp)["success"] is True
    assert cfg.writes == [("ErisPulse.drivers.client.demo.token", "x", True)]
    resp = asyncio.run(
        h._api_drivers_config_set(
            _FakeRequest({"key": "ErisPulse.drivers.unknown.x.y", "value": 1})
        )
    )
    assert resp.status_code == 400


def test_driver_config_secret_unchanged(api_mod):
    cfg = _FakeConfig()
    h = _harness(api_mod, cfg)
    resp = asyncio.run(
        h._api_drivers_config_set(
            _FakeRequest({"key": "ErisPulse.storage.mysql.password", "value": "******"})
        )
    )
    assert _body(resp)["success"] is True
    assert cfg.writes == []


def test_driver_config_secret_sdk_mask(api_mod):
    """SDK SECRET_REDACTED 掩码 "***" 原样回传同样视为未修改"""
    cfg = _FakeConfig()
    h = _harness(api_mod, cfg)
    resp = asyncio.run(
        h._api_drivers_config_set(
            _FakeRequest({"key": "ErisPulse.storage.mysql.password", "value": "***"})
        )
    )
    assert _body(resp)["success"] is True
    assert cfg.writes == []


def test_driver_schema_core_bases_preferred():
    """schema 生成优先 Core.Bases.config_schema，runtime shim 仅作旧 SDK 回退"""

    class _Registry:
        def categories(self):
            return ["storage"]

        def list(self, cat):
            return ["sqlite"] if cat == "storage" else []

        def get(self, cat, name):
            return type("SQLiteStorage", (), {"ConfigClass": type("Cfg", (), {})})

        def discover(self, cat, legacy_groups=()):
            pass

    drivers_mod = types.ModuleType("ErisPulse.Core.drivers")
    drivers_mod.drivers = _Registry()
    bases = types.ModuleType("ErisPulse.Core.Bases")
    bases_cs = types.ModuleType("ErisPulse.Core.Bases.config_schema")
    bases_cs.resolve_config_schema = lambda cls: {"fields": {"from": "bases"}}
    runtime_cs = types.ModuleType("ErisPulse.runtime.config_schema")
    runtime_cs.resolve_config_schema = lambda cls: {"fields": {"from": "runtime"}}
    gen = _load_mixin(
        {
            "ErisPulse.Core.drivers": drivers_mod,
            "ErisPulse.Core.Bases": bases,
            "ErisPulse.Core.Bases.config_schema": bases_cs,
            "ErisPulse.runtime.config_schema": runtime_cs,
        }
    )
    mod = next(gen)
    try:
        cfg = _FakeConfig({"ErisPulse": {"storage": {"backend": "sqlite"}}})
        h = _harness(mod, cfg)
        d = _body(asyncio.run(h._api_drivers(None)))
        sqlite = d["categories"]["storage"]["drivers"][0]
        assert sqlite["schema"] == {"fields": {"from": "bases"}}
    finally:
        gen.close()


def test_backend_schema_fallback():
    """ConfigClass 不可得时回退 storage.get_backend_schema(name)"""
    storage_mod = types.ModuleType("ErisPulse.Core.storage")
    storage_mod._REGISTRY = {}
    storage_mod.get_registered_backends = lambda: ["sqlite", "mysql"]
    storage_mod.backend_config_defaults = lambda: {}
    storage_mod.get_backend_schema = lambda name: (
        {"fields": {"host": {"type": "string"}}} if name == "mysql" else None
    )
    gen = _load_mixin({"ErisPulse.Core.storage": storage_mod})
    mod = next(gen)
    try:
        cfg = _FakeConfig({"ErisPulse": {"storage": {"backend": "sqlite"}}})
        h = _harness(mod, cfg)
        d = _body(asyncio.run(h._api_drivers(None)))
        by_name = {x["name"]: x for x in d["categories"]["storage"]["drivers"]}
        assert by_name["mysql"]["schema"] == {"fields": {"host": {"type": "string"}}}
        assert by_name["sqlite"]["schema"] is None
    finally:
        gen.close()


def test_cli_commands_discovery(api_mod, monkeypatch):
    """入口点发现：读取 Command 子类元数据与来源包，不实例化命令"""

    class _DemoCommand:
        name = "demo"
        description = "Demo command"
        aliases = ["dm"]
        category = "misc"

    class _Dist:
        name = "ErisPulse-DemoCli"
        metadata = {"Home-page": "https://example.com/repo"}

    class _Ep:
        name = "demo"
        value = "erispulse_democli:Command"
        dist = _Dist()

        def load(self):
            return types.SimpleNamespace(Command=_DemoCommand)

    class _Eps:
        def select(self, group=""):
            return [_Ep()] if group == "erispulse.cli.commands" else []

    import importlib.metadata as md

    monkeypatch.setattr(md, "entry_points", lambda: _Eps())
    cfg = _FakeConfig()
    h = _harness(api_mod, cfg)
    d = _body(asyncio.run(h._api_cli_commands(None)))
    assert d["success"] is True
    assert len(d["commands"]) == 1
    c = d["commands"][0]
    assert c["name"] == "demo"
    assert c["aliases"] == ["dm"]
    assert c["package"] == "ErisPulse-DemoCli"
    assert c["url"] == "https://pypi.org/project/ErisPulse-DemoCli/"
    assert c["repository"] == "https://example.com/repo"


def test_cli_commands_empty(api_mod, monkeypatch):
    class _Eps:
        def select(self, group=""):
            return []

    import importlib.metadata as md

    monkeypatch.setattr(md, "entry_points", lambda: _Eps())
    h = _harness(api_mod, _FakeConfig())
    d = _body(asyncio.run(h._api_cli_commands(None)))
    assert d["commands"] == []