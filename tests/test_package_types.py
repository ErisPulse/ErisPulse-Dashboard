"""包类型泛化的离线回归：四类容器（modules/adapters/drivers/clis）合并、
详情注册表反查与已装包类型标志。

ErisPulse SDK 以桩模块替代（不触网、不读用户 config），PackageManager 与
Constants 经合成包加载，避开 Core/__init__ 的组合类导入。
"""

import asyncio
import importlib
import sys
import types
from pathlib import Path

import pytest

CORE_DIR = Path(__file__).resolve().parents[1] / "ErisPulse_Dashboard" / "Core"

# Constants.py 从 ErisPulse.Core.constants 导入的框架默认值名清单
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


class _StubClientError(Exception):
    pass


class _StubClient:
    async def get(self, *args, **kwargs):
        raise _StubClientError("offline test: network disabled")


class _StubFinder:
    def find_all(self):
        return []

    def clear_cache(self):
        pass


@pytest.fixture()
def pm_mod():
    """桩掉 ErisPulse SDK 后加载 Constants 与 PackageManager"""
    stub_names = [
        "ErisPulse",
        "ErisPulse.Core",
        "ErisPulse.Core.Bases",
        "ErisPulse.Core.Bases.errors",
        "ErisPulse.Core.constants",
        "ErisPulse.CLI",
        "ErisPulse.CLI.constants",
        "ErisPulse.finders",
    ]
    saved = {name: sys.modules.get(name) for name in stub_names}

    ep = types.ModuleType("ErisPulse")
    core = types.ModuleType("ErisPulse.Core")
    bases = types.ModuleType("ErisPulse.Core.Bases")
    errors = types.ModuleType("ErisPulse.Core.Bases.errors")
    constants = types.ModuleType("ErisPulse.Core.constants")
    cli = types.ModuleType("ErisPulse.CLI")
    cli_constants = types.ModuleType("ErisPulse.CLI.constants")
    finders = types.ModuleType("ErisPulse.finders")

    core.client = _StubClient()
    errors.ClientError = _StubClientError
    finders.ModuleFinder = _StubFinder
    finders.AdapterFinder = _StubFinder
    for name in _SDK_CONST_NAMES:
        setattr(constants, name, 0)
    constants.DRIVER_ENTRY_POINT_PREFIX = "erispulse.driver"
    constants.STORAGE_LEGACY_ENTRY_POINT_GROUP = "erispulse.storage.backends"
    cli_constants.CLI_COMMANDS_ENTRY_POINT_GROUP = "erispulse.cli.commands"

    mods = {
        "ErisPulse": ep,
        "ErisPulse.Core": core,
        "ErisPulse.Core.Bases": bases,
        "ErisPulse.Core.Bases.errors": errors,
        "ErisPulse.Core.constants": constants,
        "ErisPulse.CLI": cli,
        "ErisPulse.CLI.constants": cli_constants,
        "ErisPulse.finders": finders,
    }
    sys.modules.update(mods)

    # 合成包：相对导入 .Constants 可解析，且不执行真实 Core/__init__
    synth = types.ModuleType("_epd_pkg_types_test")
    synth.__path__ = [str(CORE_DIR)]
    sys.modules["_epd_pkg_types_test"] = synth
    try:
        importlib.import_module("_epd_pkg_types_test.Constants")
        yield importlib.import_module("_epd_pkg_types_test.PackageManager")
    finally:
        sys.modules.pop("_epd_pkg_types_test", None)
        sys.modules.pop("_epd_pkg_types_test.Constants", None)
        sys.modules.pop("_epd_pkg_types_test.PackageManager", None)
        for name, mod in saved.items():
            if mod is None:
                sys.modules.pop(name, None)
            else:
                sys.modules[name] = mod


def test_container_contract(pm_mod):
    constants = sys.modules["_epd_pkg_types_test.Constants"]
    assert constants.PACKAGE_TYPES == ("module", "adapter", "driver", "cli")
    assert constants.PACKAGE_CONTAINERS == {
        "module": "modules",
        "adapter": "adapters",
        "driver": "drivers",
        "cli": "clis",
    }
    assert constants.PACKAGE_TYPE_BY_CONTAINER == {
        v: k for k, v in constants.PACKAGE_CONTAINERS.items()
    }


def test_remote_sources_prefer_module_repo(pm_mod):
    sources = pm_mod.REMOTE_SOURCES
    assert sources[0] == (
        "https://raw.githubusercontent.com/ErisPulse/ErisPulse-ModuleRepo/2x/packages.json"
    )
    assert "https://erisdev.com/packages.json" in sources
    assert not any("ErisPulse/ErisPulse/main" in url for url in sources)


def test_remote_merges_four_containers(pm_mod):
    pm = pm_mod.DashboardPackageManager()
    payload = {
        "modules": {"M": {"package": "pkg-m", "version": "1.0"}},
        "adapters": {"A": {"package": "pkg-a", "version": "1.0"}},
        "drivers": {"MySQL": {"package": "pkg-d", "version": "0.1.2", "category": 1}},
        "clis": {},
        "unknown_container": {"X": {}},
    }

    async def fake_fetch(url):
        return payload

    pm._fetch_json = fake_fetch
    result = asyncio.run(pm.get_remote_packages(force=True))
    assert set(result.keys()) == {"modules", "adapters", "drivers", "clis"}
    assert result["drivers"]["MySQL"]["package"] == "pkg-d"
    assert result["clis"] == {}
    assert "unknown_container" not in result


def test_remote_accepts_single_container(pm_mod):
    pm = pm_mod.DashboardPackageManager()

    async def fake_fetch(url):
        return {"drivers": {"D": {"package": "pkg-d"}}}

    pm._fetch_json = fake_fetch
    result = asyncio.run(pm.get_remote_packages(force=True))
    assert result["drivers"] == {"D": {"package": "pkg-d"}}
    assert result["modules"] == {}


def test_remote_empty_containers_stay_empty(pm_mod):
    pm = pm_mod.DashboardPackageManager()

    async def fake_fetch(url):
        return {"modules": {}, "adapters": {}, "drivers": {}, "clis": {}}

    pm._fetch_json = fake_fetch
    result = asyncio.run(pm.get_remote_packages(force=True))
    assert result == {"modules": {}, "adapters": {}, "drivers": {}, "clis": {}}


def test_detail_registry_type_for_driver_and_cli(pm_mod):
    pm = pm_mod.DashboardPackageManager()
    pm._remote_cache = {
        "modules": {},
        "adapters": {},
        "drivers": {"MySQL": {"package": "ErisPulse-Storage-MySQL", "description": "d"}},
        "clis": {"DemoCli": {"package": "ErisPulse-DemoCli", "description": "c"}},
    }
    detail = asyncio.run(pm.get_package_detail("ErisPulse-Storage-MySQL"))
    assert detail["registry_info"]["registry_type"] == "driver"
    detail = asyncio.run(pm.get_package_detail("ErisPulse-DemoCli"))
    assert detail["registry_info"]["registry_type"] == "cli"


def test_installed_packages_carry_four_type_flags(pm_mod):
    pm = pm_mod.DashboardPackageManager()
    result = pm.get_installed_packages(force=True)
    assert result["total"] == len(result["packages"])
    for pkg in result["packages"]:
        for flag in ("is_module", "is_adapter", "is_driver", "is_cli"):
            assert isinstance(pkg[flag], bool)