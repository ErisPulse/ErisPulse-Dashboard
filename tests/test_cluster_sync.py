"""集群事件同步：过滤、去重、dry-run 与逐目标结果。

同步逻辑集中在 ClusterManager.sync_events，端点只做参数解析。这里用假 proxy
覆盖关键分支：默认跳过 meta、按类型/平台过滤、按事件 id 去重、dry-run 不注入、
目标不存在与部分失败的结果形状。
"""

import asyncio
import importlib.util
import sys
import types
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def _load_cluster():
    """按文件路径装载 Cluster 模块，不触发包 __init__ 的 SDK 导入"""
    pkg = types.ModuleType("ErisPulse_Dashboard")
    pkg.__path__ = [str(ROOT / "ErisPulse_Dashboard")]
    core = types.ModuleType("ErisPulse_Dashboard.Core")
    core.__path__ = [str(ROOT / "ErisPulse_Dashboard" / "Core")]
    sys.modules.setdefault("ErisPulse_Dashboard", pkg)
    sys.modules.setdefault("ErisPulse_Dashboard.Core", core)
    name = "ErisPulse_Dashboard.Core.Cluster"
    mod = sys.modules.get(name)
    if mod is None:
        spec = importlib.util.spec_from_file_location(name, ROOT / "ErisPulse_Dashboard" / "Core" / "Cluster.py")
        mod = importlib.util.module_from_spec(spec)
        sys.modules[name] = mod
        spec.loader.exec_module(mod)
    return mod


cluster_mod = _load_cluster()
ClusterManager = cluster_mod.ClusterManager


class _FakeProxy:
    def __init__(self, events=None, fail_ids=None):
        self._events = events or []
        self._fail_ids = set(fail_ids or [])
        self.posted = []

    async def get_events(self, **params):
        return {"events": list(self._events)}

    async def request(self, method, path, **kwargs):
        body = kwargs.get("json") or {}
        self.posted.append(body)
        if str(body.get("id")) in self._fail_ids:
            return {"error": "inject_failed"}
        return {"success": True}


def _manager(proxies):
    m = ClusterManager.__new__(ClusterManager)  # 跳过 storage/logger 初始化
    m._proxies = proxies
    m.get_proxy = lambda node_id: proxies.get(node_id)
    return m


EVENTS = [
    {"id": "e1", "type": "message", "platform": "P", "alt_message": "hi"},
    {"id": "e1", "type": "message", "platform": "P", "alt_message": "dup"},
    {"id": "e2", "type": "notice", "platform": "Q", "alt_message": "join"},
    {"id": "e3", "type": "meta", "platform": "P", "alt_message": "heartbeat"},
]


def _run(coro):
    return asyncio.run(coro)


class TestSyncEvents:
    def test_filters_dedup_and_skips_meta(self):
        src = _FakeProxy(EVENTS)
        tgt = _FakeProxy()
        m = _manager({"src": src, "tgt": tgt})
        out = _run(m.sync_events("src", ["tgt"]))
        assert out["ok"] is True
        assert out["total"] == 2  # e1 去重 + meta 跳过
        assert [p["id"] for p in tgt.posted] == ["e1", "e2"]
        assert out["results"]["tgt"] == {"success": True, "sent": 2, "failed": 0}

    def test_type_and_platform_filters(self):
        src = _FakeProxy(EVENTS)
        tgt = _FakeProxy()
        m = _manager({"src": src, "tgt": tgt})
        out = _run(m.sync_events("src", ["tgt"], event_types=["notice"], platforms=["Q"]))
        assert out["total"] == 1
        assert [p["id"] for p in tgt.posted] == ["e2"]

    def test_dry_run_does_not_inject(self):
        src = _FakeProxy(EVENTS)
        tgt = _FakeProxy()
        m = _manager({"src": src, "tgt": tgt})
        out = _run(m.sync_events("src", ["tgt"], dry_run=True))
        assert out["dry_run"] is True and out["total"] == 2
        assert tgt.posted == []
        assert out["events"] and out["events"][0]["id"] == "e1"

    def test_missing_source_and_target(self):
        m = _manager({"src": _FakeProxy(EVENTS)})
        assert _run(m.sync_events("nope", ["tgt"]))["error"] == "source_node_not_found"
        out = _run(m.sync_events("src", ["ghost"]))
        assert out["results"]["ghost"]["error"] == "node_not_found"

    def test_partial_failure_reported(self):
        src = _FakeProxy(EVENTS)
        tgt = _FakeProxy(fail_ids=["e2"])
        m = _manager({"src": src, "tgt": tgt})
        out = _run(m.sync_events("src", ["tgt"]))
        assert out["results"]["tgt"]["success"] is False
        assert out["results"]["tgt"]["sent"] == 1
        assert out["results"]["tgt"]["failed"] == 1
        assert out["results"]["tgt"]["error"] == "inject_failed"

    def test_external_source_events(self):
        tgt = _FakeProxy()
        m = _manager({"tgt": tgt})
        out = _run(
            m.sync_events("local", ["tgt"], source_events=EVENTS, limit=10)
        )
        assert out["ok"] is True and out["total"] == 2
        assert [p["id"] for p in tgt.posted] == ["e1", "e2"]

    def test_limit_capped(self):
        src = _FakeProxy(EVENTS)
        m = _manager({"src": src, "tgt": _FakeProxy()})
        out = _run(m.sync_events("src", ["tgt"], limit=10**9, dry_run=True))
        assert out["total"] == 2
        assert cluster_mod.SYNC_MAX_EVENTS >= 1
