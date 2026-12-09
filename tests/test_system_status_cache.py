"""系统状态采集：TTL 缓存与并发合并。

psutil 的 CPU 采样与连接枚举是阻塞调用；多个页面同时轮询时，若每次都重新采集，
事件循环会被占满（实机上表现为收件箱等接口一起排队）。这里验证同一时刻只采集
一次、TTL 内复用结果、过期后重新采集。
"""

import asyncio
import importlib.util
import sys
import types
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def _load_status():
    """按文件路径装载 Status 模块，不触发包 __init__ 的 SDK 导入"""
    name = "ErisPulse_Dashboard.Core.Status"
    mod = sys.modules.get(name)
    if mod is not None and getattr(mod, "__file__", None):
        return mod
    pkg = types.ModuleType("ErisPulse_Dashboard")
    pkg.__path__ = [str(ROOT / "ErisPulse_Dashboard")]
    core = types.ModuleType("ErisPulse_Dashboard.Core")
    core.__path__ = [str(ROOT / "ErisPulse_Dashboard" / "Core")]
    sys.modules.setdefault("ErisPulse_Dashboard", pkg)
    sys.modules.setdefault("ErisPulse_Dashboard.Core", core)
    spec = importlib.util.spec_from_file_location(
        name, ROOT / "ErisPulse_Dashboard" / "Core" / "Status.py"
    )
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


status_mod = _load_status()


class _Host(status_mod.StatusMixin):
    """只替换采集实现，缓存逻辑走真实代码"""

    def __init__(self):
        self.calls = 0

    async def _collect_system_status(self):
        self.calls += 1
        await asyncio.sleep(0.05)
        return {"n": self.calls}


def _run(coro):
    return asyncio.run(coro)


class TestSystemStatusCache:
    def test_concurrent_calls_collect_once(self):
        host = _Host()

        async def main():
            return await asyncio.gather(
                host._get_system_status(),
                host._get_system_status(),
                host._get_system_status(),
            )

        results = _run(main())
        assert host.calls == 1
        assert all(r == results[0] for r in results)

    def test_ttl_reuses_then_refreshes(self, monkeypatch):
        host = _Host()
        clock = {"t": 1000.0}
        monkeypatch.setattr(status_mod, "_monotonic", lambda: clock["t"])

        assert _run(host._get_system_status())["n"] == 1
        clock["t"] += 1.0
        assert _run(host._get_system_status())["n"] == 1  # TTL 内复用
        assert host.calls == 1
        clock["t"] += 5.0
        assert _run(host._get_system_status())["n"] == 2  # 过期后重采
        assert host.calls == 2

    def test_failure_does_not_cache(self, monkeypatch):
        host = _Host()

        async def boom():
            host.calls += 1
            raise RuntimeError("psutil down")

        host._collect_system_status = boom
        try:
            _run(host._get_system_status())
        except RuntimeError:
            pass
        assert host.calls == 1
        # 失败不写缓存：下一次仍会重新尝试
        try:
            _run(host._get_system_status())
        except RuntimeError:
            pass
        assert host.calls == 2
