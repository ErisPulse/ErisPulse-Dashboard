"""收件箱重复投递：同一消息被平台/适配器重复上报时合并为一行。

重复行的特征：发送者、文本、时间戳（精确值）相同，只有 message_id / event_id
不同。真实连发的时间戳不会精确相同，所以去重键包含 ts。
"""

import asyncio
import importlib.util
import json
import sys
import types
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[1]


def _load(name):
    """按文件路径装载 Core 模块，不触发包 __init__ 的 SDK 导入"""
    pkg = types.ModuleType("ErisPulse_Dashboard")
    pkg.__path__ = [str(ROOT / "ErisPulse_Dashboard")]
    core = types.ModuleType("ErisPulse_Dashboard.Core")
    core.__path__ = [str(ROOT / "ErisPulse_Dashboard" / "Core")]
    sys.modules.setdefault("ErisPulse_Dashboard", pkg)
    sys.modules.setdefault("ErisPulse_Dashboard.Core", core)
    full = "ErisPulse_Dashboard.Core." + name
    mod = sys.modules.get(full)
    if mod is not None and getattr(mod, "__file__", None):
        return mod
    spec = importlib.util.spec_from_file_location(
        full, ROOT / "ErisPulse_Dashboard" / "Core" / (name + ".py")
    )
    mod = importlib.util.module_from_spec(spec)
    sys.modules[full] = mod
    spec.loader.exec_module(mod)
    return mod


transcript_mod = _load("ApiTranscript")
dedupe = transcript_mod._dedupe_transcript_rows


class _FakeTr:
    def __init__(self, rows):
        self.rows = rows

    def get(self, session, n=20):
        return list(self.rows)

    def recent(self, seconds, limit):
        return list(self.rows)


class _Host(transcript_mod.ApiTranscriptMixin):
    def __init__(self, rows):
        self.sdk = SimpleNamespace(transcript=_FakeTr(rows))


class _Req:
    def __init__(self, params):
        self.query_params = params


def _json(resp):
    return json.loads(resp.body.decode())


def _row(text="hi", sender="u1", ts=1796790400.0, mid="1", eid="e1", role="user", session="P:group:1", bot="bot_001"):
    return {
        "session_key": session,
        "role": role,
        "text": text,
        "ts": ts,
        "sender": sender,
        "event_id": eid,
        "meta": {"message_id": mid, "self_id": bot},
    }


class TestDedupeRows:
    def test_same_sender_text_ts_collapses(self):
        rows = [_row(mid="1", eid="a"), _row(mid="2", eid="b"), _row(mid="3", eid="c")]
        assert len(dedupe(rows)) == 1

    def test_different_sender_kept(self):
        rows = [_row(sender="u1"), _row(sender="u2")]
        assert len(dedupe(rows)) == 2

    def test_different_ts_kept(self):
        rows = [_row(ts=1796790400.0), _row(ts=1796790528.5)]
        assert len(dedupe(rows)) == 2

    def test_different_role_kept(self):
        rows = [_row(role="user"), _row(role="bot")]
        assert len(dedupe(rows)) == 2

    def test_bad_rows_ignored(self):
        assert dedupe([None, "x", _row()]) == [_row()]


class TestMessagesEndpointDedupes:
    def test_messages_deduped(self):
        host = _Host([_row(mid="1"), _row(mid="2"), _row(text="other", mid="3")])
        resp = asyncio.run(host._api_transcript_messages(_Req({"session": "P:group:1", "n": "20"})))
        data = _json(resp)
        texts = [m["text"] for m in data["messages"]]
        assert texts == ["hi", "other"]


class TestSplitByBot:
    def test_two_bots_kept_separate(self):
        rows = [_row(bot="bot_001", mid="1"), _row(bot="bot_002", mid="2")]
        # 同一消息被两个 bot 各记一份：不能合并
        assert len(dedupe(rows)) == 2

    def test_sessions_grouped_by_bot(self):
        rows = [
            _row(bot="bot_001", mid="1"),
            _row(bot="bot_001", mid="2", ts=1796790410.0),
            _row(bot="bot_002", mid="3", ts=1796790420.0),
        ]
        host = _Host(rows)
        data = _json(asyncio.run(host._api_transcript_sessions(_Req({"hours": "24"}))))
        keys = sorted(s["session_key"] for s in data["sessions"])
        assert keys == ["P:group:1#bot_001", "P:group:1#bot_002"]
        by_bot = {s["bot"]: s for s in data["sessions"]}
        assert by_bot["bot_001"]["count"] == 2 and by_bot["bot_002"]["count"] == 1
        assert by_bot["bot_001"]["platform"] == "P" and by_bot["bot_001"]["target_id"] == "1"

    def test_messages_filtered_by_bot(self):
        rows = [
            _row(bot="bot_001", text="a", mid="1"),
            _row(bot="bot_002", text="b", mid="2"),
            _row(bot="bot_001", text="c", mid="3", ts=1796790410.0),
        ]
        host = _Host(rows)
        resp = asyncio.run(
            host._api_transcript_messages(_Req({"session": "P:group:1#bot_001", "n": "20"}))
        )
        data = _json(resp)
        assert [m["text"] for m in data["messages"]] == ["a", "c"]
        assert data["session"] == "P:group:1#bot_001"
