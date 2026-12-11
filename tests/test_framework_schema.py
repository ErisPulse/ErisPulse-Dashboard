"""GET /api/framework/schema 的离线回归。

ErisPulse SDK 以桩模块替代（不触网、不读用户 config）：
- 新 SDK 路径（runtime.frame_config_schema + config_schema）：返回
  FrameworkConfig 声明式 schema 与折叠默认值；
- Core.runtime 备选导入位置同样可用；
- 旧 SDK 无声明式 API：schema/defaults 为 null（前端回退兜底字段表）；
- schema 生成异常：同样回退 null，不抛 500。
"""

import asyncio
import importlib
import json
import sys
import types
from pathlib import Path

import pytest

CORE_DIR = Path(__file__).resolve().parents[1] / "ErisPulse_Dashboard" / "Core"


def _load_mixin(extra_mods=None):
    """桩掉 ErisPulse SDK 后经合成包加载 Helpers 与 ApiFramework"""
    stub_names = [
        "ErisPulse",
        "ErisPulse.Core",
        "ErisPulse.Core.Bases",
        "ErisPulse.Core.Bases.errors",
        "ErisPulse.runtime",
        "ErisPulse.runtime.frame_config_schema",
        "ErisPulse.runtime.config_schema",
        "ErisPulse.Core.Bases.config_schema",
        "ErisPulse.Core.runtime",
        "ErisPulse.Core.runtime.frame_config_schema",
    ]
    if extra_mods:
        stub_names.extend(extra_mods.keys())
    saved = {name: sys.modules.get(name) for name in stub_names}
    for name in stub_names:
        sys.modules.pop(name, None)

    ep = types.ModuleType("ErisPulse")
    core = types.ModuleType("ErisPulse.Core")
    core.client = types.SimpleNamespace()
    bases = types.ModuleType("ErisPulse.Core.Bases")
    errors = types.ModuleType("ErisPulse.Core.Bases.errors")

    class ClientError(Exception):
        pass

    errors.ClientError = ClientError
    mods = {
        "ErisPulse": ep,
        "ErisPulse.Core": core,
        "ErisPulse.Core.Bases": bases,
        "ErisPulse.Core.Bases.errors": errors,
    }
    if extra_mods:
        mods.update(extra_mods)
    sys.modules.update(mods)

    synth = types.ModuleType("_epd_pkg_fw_schema_test")
    synth.__path__ = [str(CORE_DIR)]
    sys.modules["_epd_pkg_fw_schema_test"] = synth
    try:
        importlib.import_module("_epd_pkg_fw_schema_test.Helpers")
        mod = importlib.import_module("_epd_pkg_fw_schema_test.ApiFramework")
        yield mod
    finally:
        for name in list(sys.modules):
            if name.startswith("_epd_pkg_fw_schema_test"):
                sys.modules.pop(name, None)
        for name, mod in saved.items():
            if mod is None:
                sys.modules.pop(name, None)
            else:
                sys.modules[name] = mod


def _harness(mod):
    class _Harness(mod.ApiFrameworkMixin):
        pass

    return _Harness()


def _body(resp):
    return json.loads(bytes(resp.body).decode("utf-8"))


def _schema_mods(resolve):
    fcs = types.ModuleType("ErisPulse.runtime.frame_config_schema")
    fcs.FrameworkConfig = type("FrameworkConfig", (), {})
    fcs.framework_defaults = lambda: {"enable_lazy_loading": True}
    cs = types.ModuleType("ErisPulse.Core.Bases.config_schema")
    cs.resolve_config_schema = resolve
    return {
        "ErisPulse.runtime.frame_config_schema": fcs,
        "ErisPulse.Core.Bases.config_schema": cs,
    }


def test_schema_from_framework_config():
    schema = {"fields": {"enable_lazy_loading": {"type": "boolean"}}}
    gen = _load_mixin(_schema_mods(lambda cls: schema))
    mod = next(gen)
    try:
        d = _body(asyncio.run(_harness(mod)._api_framework_schema(None)))
        assert d["success"] is True
        assert d["schema"] == schema
        assert d["defaults"] == {"enable_lazy_loading": True}
    finally:
        gen.close()


def test_schema_core_runtime_import_fallback():
    """声明模块仅在 Core.runtime 位置时同样可用"""
    schema = {"fields": {"plugins_dir": {"type": "string"}}}
    fcs = types.ModuleType("ErisPulse.Core.runtime.frame_config_schema")
    fcs.FrameworkConfig = type("FrameworkConfig", (), {})
    fcs.framework_defaults = lambda: {"plugins_dir": "plugins"}
    cs = types.ModuleType("ErisPulse.runtime.config_schema")
    cs.resolve_config_schema = lambda cls: schema
    gen = _load_mixin(
        {
            "ErisPulse.Core.runtime.frame_config_schema": fcs,
            "ErisPulse.runtime.config_schema": cs,
        }
    )
    mod = next(gen)
    try:
        d = _body(asyncio.run(_harness(mod)._api_framework_schema(None)))
        assert d["schema"] == schema
        assert d["defaults"] == {"plugins_dir": "plugins"}
    finally:
        gen.close()


def test_schema_legacy_sdk_null():
    gen = _load_mixin()
    mod = next(gen)
    try:
        d = _body(asyncio.run(_harness(mod)._api_framework_schema(None)))
        assert d["success"] is True
        assert d["schema"] is None
        assert d["defaults"] is None
    finally:
        gen.close()


def test_schema_resolve_failure_null():
    def _boom(cls):
        raise RuntimeError("schema generation failed")

    gen = _load_mixin(_schema_mods(_boom))
    mod = next(gen)
    try:
        d = _body(asyncio.run(_harness(mod)._api_framework_schema(None)))
        assert d["success"] is True
        assert d["schema"] is None
        assert d["defaults"] is None
    finally:
        gen.close()


@pytest.mark.parametrize("mask", ["******", "***"])
def test_config_update_mask_unchanged(mask):
    """掩码原样回传视为未修改（面板约定 / SDK SECRET_REDACTED）"""
    synth = types.ModuleType("_epd_pkg_fw_mask_test")
    synth.__path__ = [str(CORE_DIR)]
    sys.modules["_epd_pkg_fw_mask_test"] = synth
    try:
        mod = importlib.import_module("_epd_pkg_fw_mask_test.ApiDashboard")
        writes = []

        class _Cfg:
            def setConfig(self, key, value, immediate=False):
                writes.append((key, value, immediate))

        class _Harness(mod.ApiDashboardMixin):
            def __init__(self):
                self.sdk = types.SimpleNamespace(config=_Cfg())

            def _add_audit_log(self, *a):
                pass

        class _Req:
            async def json(self):
                return {"key": "ErisPulse.server.ssl_key", "value": mask}

        d = _body(asyncio.run(_Harness()._api_config_update(_Req())))
        assert d["success"] is True
        assert writes == []
    finally:
        for name in list(sys.modules):
            if name.startswith("_epd_pkg_fw_mask_test"):
                sys.modules.pop(name, None)


def test_config_update_write_immediate():
    """框架配置写入走 immediate=True（免 5 秒缓存延迟）"""
    synth = types.ModuleType("_epd_pkg_fw_imm_test")
    synth.__path__ = [str(CORE_DIR)]
    sys.modules["_epd_pkg_fw_imm_test"] = synth
    try:
        mod = importlib.import_module("_epd_pkg_fw_imm_test.ApiDashboard")
        writes = []

        class _Cfg:
            def setConfig(self, key, value, immediate=False):
                writes.append((key, value, immediate))

        class _Harness(mod.ApiDashboardMixin):
            def __init__(self):
                self.sdk = types.SimpleNamespace(config=_Cfg())

            def _add_audit_log(self, *a):
                pass

        class _Req:
            async def json(self):
                return {"key": "ErisPulse.server.port", "value": 9000}

        d = _body(asyncio.run(_Harness()._api_config_update(_Req())))
        assert d["success"] is True
        assert writes == [("ErisPulse.server.port", 9000, True)]
    finally:
        for name in list(sys.modules):
            if name.startswith("_epd_pkg_fw_imm_test"):
                sys.modules.pop(name, None)