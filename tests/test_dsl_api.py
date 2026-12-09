"""出站 DSL 端点（SendDSL 发消息 / ApiDSL 标准动作）与会话事件过滤。

端点是面板与适配器之间的薄直通层，这里盯住：
- 方法与参数按适配器类签名自省（不靠硬编码清单，框架增删方法面板不用跟改）；
- 链式修饰方法（At / AtAll / Reply / To / Using）返回自身而非待发送任务，
  不能被当成发送方法调用，只能作为修饰器拼在终止方法之前；
- 接收类型 private → 发送类型 user、账号与修饰器的拼接顺序；
- 参数按声明类型还原、必填校验、未声明参数拦截；
- 适配器调用失败 / 超时回 200 + success:false（前端 api() 会丢弃 5xx 响应体，
  适配器给出的真实原因传不到用户眼前）。

SDK 不必安装：用与 SDK 同形的假 Send / Api 类跑主流程；装了 SDK 时另跑一组
真基类的自省断言。真库 / 真适配器的端到端不在单测里。
"""

import asyncio
import importlib
import importlib.util
import json
import sys
import types
from pathlib import Path
from types import SimpleNamespace

import pytest

ROOT = Path(__file__).resolve().parents[1]


def _load(name):
    """按文件路径装载 Core 模块，不触发包 __init__ 的 SDK 导入（fastapi 为真实依赖）"""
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
    spec = importlib.util.spec_from_file_location(full, ROOT / "ErisPulse_Dashboard" / "Core" / (name + ".py"))
    mod = importlib.util.module_from_spec(spec)
    sys.modules[full] = mod
    spec.loader.exec_module(mod)
    return mod


dsl = _load("ApiDsl")
dash = _load("ApiDashboard")


# ════════════════ 与 SDK 同形的假适配器 ════════════════


class _FakeAdapter:
    def __init__(self, platform="Demo", accounts=None, fail=None):
        self.platform = platform
        self._accounts = accounts if accounts is not None else {"default": True, "backup": False}
        self.fail = fail  # 方法名 → 抛出的异常
        self.calls = []
        # 与 BaseAdapter.__init__ 一致：Send / Api 是实例上的 DSL 入口
        self.Send = _FakeSend(self)
        self.Api = _FakeApi(self)

    @property
    def accounts(self):
        return {name: SimpleNamespace(enabled=on) for name, on in self._accounts.items()}

    async def respond(self, ctx, **kwargs):
        if self.fail and ctx["method"] in self.fail:
            raise RuntimeError(self.fail[ctx["method"]])
        self.calls.append(dict(ctx, args=kwargs))
        return {
            "status": "ok",
            "retcode": 0,
            "data": None,
            "message_id": "mid_" + str(len(self.calls)),
            "message": "",
        }


class _FakeSend:
    """SendDSL 同形：链式方法返回自身，终止方法返回 awaitable"""

    def __init__(self, adapter, target_type=None, target_id=None, account_id=None):
        self._adapter = adapter
        self._target_type = target_type
        self._target_id = target_id
        self._account_id = account_id
        self._at = []
        self._at_all = False
        self._reply = None

    def _ctx(self, method):
        return {
            "method": method,
            "target_type": self._target_type,
            "target_id": self._target_id,
            "account": self._account_id,
            "at": list(self._at),
            "at_all": self._at_all,
            "reply": self._reply,
        }

    def _task(self, method, **kwargs):
        return asyncio.ensure_future(self._adapter.respond(self._ctx(method), **kwargs))

    # 链式修饰
    def To(self, target_type=None, target_id=None):
        if target_id is None and target_type is not None:
            target_id, target_type = target_type, None
        return _FakeSend(self._adapter, target_type, str(target_id), self._account_id)

    def Using(self, account_id):
        return _FakeSend(self._adapter, self._target_type, self._target_id, str(account_id))

    def At(self, user_id):
        self._at.append(str(user_id))
        return self

    def AtAll(self):
        self._at_all = True
        return self

    def Reply(self, message_id):
        self._reply = str(message_id)
        return self

    def list_sends(self):
        return [n for n in dir(type(self)) if not n.startswith("_")]

    # 终止发送
    def Text(self, text: str):
        return self._task("Text", text=text)

    def Image(self, file: str):
        return self._task("Image", file=file)

    def File(self, file: str, filename=None):
        return self._task("File", file=file, filename=filename)

    def Location(self, latitude: float, longitude: float, title: str = "", content: str = ""):
        return self._task("Location", latitude=latitude, longitude=longitude, title=title, content=content)

    def Raw_ob12(self, message: "dict | list[dict]", **kwargs):
        return self._task("Raw_ob12", message=message, **kwargs)

    def Sticker(self, file_id: str):
        return self._task("Sticker", file_id=file_id)


class _FakeApi:
    def __init__(self, adapter, account_id=None):
        self._adapter = adapter
        self._account_id = account_id

    def Using(self, account_id):
        return _FakeApi(self._adapter, str(account_id))

    def _call(self, action, **params):
        ctx = {"method": action, "account": self._account_id}
        if self._adapter.fail and action in self._adapter.fail:
            return asyncio.ensure_future(self._fail(ctx, action))
        return asyncio.ensure_future(self._adapter.respond(ctx, **params))

    async def _fail(self, ctx, action):
        raise RuntimeError(self._adapter.fail[action])

    async def get_self_info(self):
        return await self._call("get_self_info")

    async def get_user_info(self, user_id: str):
        return await self._call("get_user_info", user_id=user_id)

    async def get_group_list(self):
        return await self._call("get_group_list")

    async def get_latest_events(self, limit: int = 0, timeout: int = 0):
        return await self._call("get_latest_events", limit=limit, timeout=timeout)

    async def leave_group(self, group_id: str):
        return await self._call("leave_group", group_id=group_id)

    async def call(self, action, **params):
        return await self._call(action, **params)


class _FakeSdk:
    def __init__(self, adapter):
        self.adapter = SimpleNamespace(
            get=lambda name: adapter if adapter is not None and name == adapter.platform else None,
            is_running=lambda name: adapter is not None and name == adapter.platform,
        )


class _Main(dsl.ApiDslMixin):
    def __init__(self, adapter=None, transcript=None):
        self.sdk = _FakeSdk(adapter)
        self.audit = []
        self._tr = transcript
        if transcript is not None:
            self.sdk.transcript = transcript

    def _add_audit_log(self, action, detail="", request=None):
        self.audit.append((action, detail))

    def _get_transcript(self):
        return self._tr

    async def _call_transcript(self, method, *args, **kwargs):
        result = method(*args, **kwargs)
        if hasattr(result, "__await__"):
            result = await result
        return result


class _FakeTranscript:
    """与 SDK TranscriptManager 同形的记录器（get / append / enabled）"""

    def __init__(self, rows=None, enabled=True):
        self.enabled = enabled
        self.rows = list(rows or [])
        self.appended = []

    def get(self, session, n=20):
        return [dict(r) for r in self.rows[-n:]]

    def append(self, session, role, text, event_id="", sender="", meta=None):
        self.rows.append({"session_key": session, "role": role, "text": text, "ts": __import__("time").time()})
        self.appended.append(
            {"session": session, "role": role, "text": text, "event_id": event_id, "sender": sender, "meta": meta}
        )
        return True


class _Request:
    def __init__(self, body=None, params=None):
        self._body = body
        self.query_params = params or {}

    async def json(self):
        if isinstance(self._body, Exception):
            raise self._body
        return self._body


@pytest.fixture
def fake_bases(monkeypatch):
    """把"SDK 基类"换成假类：端点只认签名，不认具体实现"""
    monkeypatch.setattr(dsl, "_sdk_bases", lambda: (_FakeSend, _FakeApi, dsl._CHAIN_MODIFIERS))


def _run(coro):
    return asyncio.run(coro)


def _json(resp):
    return json.loads(resp.body.decode())


# ════════════════ 能力清单 ════════════════


class TestCapabilities:
    def test_lists_follow_adapter_signature(self, fake_bases):
        m = _Main(_FakeAdapter("Demo"))
        data = _json(_run(m._api_dsl_capabilities(_Request(params={"platform": "Demo"}))))

        names = [x["name"] for x in data["send_methods"]]
        # 标准方法在前，平台扩展方法（Sticker）在后；链式修饰方法不出现
        assert names == ["Text", "Image", "File", "Location", "Raw_ob12", "Sticker"]
        assert [x["standard"] for x in data["send_methods"]] == [True] * 5 + [False]
        for chain in ("At", "AtAll", "Reply", "To", "Using", "list_sends"):
            assert chain not in names

        by_name = {x["name"]: x for x in data["send_methods"]}
        assert by_name["Text"]["args"] == [{"name": "text", "type": "string", "required": True}]
        assert by_name["File"]["args"][1] == {"name": "filename", "type": "string", "required": False}
        assert [(a["name"], a["type"], a["required"]) for a in by_name["Location"]["args"]][:2] == [
            ("latitude", "number", True),
            ("longitude", "number", True),
        ]
        # 字符串形式的注解 "dict | list[dict]" 也要识别为 JSON
        assert by_name["Raw_ob12"]["args"] == [{"name": "message", "type": "json", "required": True}]

        actions = {x["name"]: x for x in data["api_actions"]}
        assert actions["get_user_info"]["group"] == "user"
        assert actions["get_user_info"]["danger"] is False
        assert actions["leave_group"]["group"] == "group"
        assert actions["leave_group"]["danger"] is True
        assert actions["get_latest_events"]["args"] == [
            {"name": "limit", "type": "number", "required": False, "default": 0},
            {"name": "timeout", "type": "number", "required": False, "default": 0},
        ]
        assert actions["get_self_info"]["args"] == []
        # Using / call 是链式与逃生舱，不是清单里的动作
        assert "Using" not in actions and "call" not in actions

        assert data["available"] is True
        assert data["running"] is True
        assert data["accounts"] == [
            {"name": "default", "enabled": True},
            {"name": "backup", "enabled": False},
        ]

    def test_unloaded_adapter_gives_no_lists(self, fake_bases):
        m = _Main(_FakeAdapter("Demo"))
        data = _json(_run(m._api_dsl_capabilities(_Request(params={"platform": "Ghost"}))))
        assert data["available"] is False
        assert data["send_methods"] == [] and data["api_actions"] == []

    def test_without_platform_gives_generic_lists(self, fake_bases):
        m = _Main(None)
        data = _json(_run(m._api_dsl_capabilities(_Request())))
        assert data["available"] is True
        assert "Text" in [x["name"] for x in data["send_methods"]]

    def test_adapter_without_account_config(self, fake_bases):
        class _NoAccounts(_FakeAdapter):
            @property
            def accounts(self):
                raise AttributeError("AccountConfigClass is not declared")

        m = _Main(_NoAccounts("Bare"))
        data = _json(_run(m._api_dsl_capabilities(_Request(params={"platform": "Bare"}))))
        assert data["accounts"] == []
        assert data["available"] is True


# ════════════════ 发消息 ════════════════


class TestSend:
    def test_text_with_modifiers_and_account(self, fake_bases):
        adapter = _FakeAdapter("Demo")
        m = _Main(adapter)
        body = {
            "session": "Demo:private:42",
            "method": "text",  # 大小写不敏感（SendDSL 本身不区分）
            "args": {"text": "hi"},
            "mods": {"at": ["1", 2], "at_all": True, "reply": "m9"},
            "account_id": "backup",
        }
        data = _json(_run(m._api_dsl_send(_Request(body))))

        assert data["success"] is True
        assert data["method"] == "Text"
        assert data["result"]["status"] == "ok"
        assert len(adapter.calls) == 1
        call = adapter.calls[0]
        assert call["method"] == "Text"
        # private 是接收类型，发送侧转成 user；目标与会话键一致
        assert call["target_type"] == "user" and call["target_id"] == "42"
        assert call["account"] == "backup"
        assert call["at"] == ["1", "2"] and call["at_all"] is True and call["reply"] == "m9"
        assert call["args"] == {"text": "hi"}
        assert m.audit == [("dsl_send", "Demo Text -> private/42")]

    def test_group_target_keeps_type_and_default_account(self, fake_bases):
        adapter = _FakeAdapter("Demo")
        m = _Main(adapter)
        data = _json(_run(m._api_dsl_send(_Request({"session": "Demo:group:1", "method": "Text", "args": {"text": "x"}}))))
        assert data["success"] is True
        call = adapter.calls[0]
        assert call["target_type"] == "group" and call["target_id"] == "1"
        assert call["account"] is None and call["at"] == [] and call["at_all"] is False

    def test_outbound_recorded_under_request_session(self, fake_bases):
        """私聊按接收侧键入库：发送侧 detail_type 是 user，收件箱会话键是 private"""
        adapter = _FakeAdapter("Demo")
        tr = _FakeTranscript()
        m = _Main(adapter, tr)
        data = _json(_run(m._api_dsl_send(_Request({"session": "Demo:private:42", "method": "Text", "args": {"text": "hi"}}))))
        assert data["success"] is True
        assert len(tr.appended) == 1
        rec = tr.appended[0]
        assert rec["session"] == "Demo:private:42"
        assert rec["role"] == "bot" and rec["text"] == "hi"
        # 标准响应里的 message_id 落 meta，气泡上可据此引用
        assert rec["meta"]["message_id"] == data["result"]["message_id"]
        assert rec["meta"]["module"] == "Dashboard"

    def test_outbound_duplicate_text_within_window_skipped(self, fake_bases):
        adapter = _FakeAdapter("Demo")
        tr = _FakeTranscript()
        m = _Main(adapter, tr)
        body = {"session": "Demo:group:1", "method": "Text", "args": {"text": "same"}}
        _run(m._api_dsl_send(_Request(body)))
        _run(m._api_dsl_send(_Request(body)))
        assert len(tr.appended) == 1

    def test_outbound_recorded_for_media_without_text(self, fake_bases):
        adapter = _FakeAdapter("Demo")
        tr = _FakeTranscript()
        m = _Main(adapter, tr)
        _run(
            m._api_dsl_send(
                _Request({"session": "Demo:group:1", "method": "Image", "args": {"file": "/tmp/a.png"}})
            )
        )
        assert tr.appended and tr.appended[0]["text"] == "/tmp/a.png"

    def test_outbound_skipped_when_transcript_disabled(self, fake_bases):
        adapter = _FakeAdapter("Demo")
        tr = _FakeTranscript(enabled=False)
        m = _Main(adapter, tr)
        _run(m._api_dsl_send(_Request({"session": "Demo:group:1", "method": "Text", "args": {"text": "x"}})))
        assert tr.appended == []

    def test_outbound_not_recorded_on_failure(self, fake_bases):
        adapter = _FakeAdapter("Demo", fail={"Text": "boom"})
        tr = _FakeTranscript()
        m = _Main(adapter, tr)
        data = _json(_run(m._api_dsl_send(_Request({"session": "Demo:group:1", "method": "Text", "args": {"text": "x"}}))))
        assert data["success"] is False
        assert tr.appended == []

    @pytest.mark.parametrize("method", ["At", "AtAll", "Reply", "To", "Using", "__init__", "list_sends", "Nope"])
    def test_chain_or_unknown_method_rejected(self, fake_bases, method):
        adapter = _FakeAdapter("Demo")
        m = _Main(adapter)
        resp = _run(m._api_dsl_send(_Request({"session": "Demo:group:1", "method": method, "args": {"text": "x"}})))
        assert resp.status_code == 400
        assert adapter.calls == []

    def test_arg_validation_follows_signature(self, fake_bases):
        adapter = _FakeAdapter("Demo")
        m = _Main(adapter)

        resp = _run(m._api_dsl_send(_Request({"session": "Demo:group:1", "method": "Text", "args": {}})))
        assert resp.status_code == 400
        assert _json(resp)["error"] == "missing required argument(s): text"

        resp = _run(m._api_dsl_send(_Request({"session": "Demo:group:1", "method": "Text", "args": {"text": "x", "zzz": 1}})))
        assert resp.status_code == 400
        assert _json(resp)["error"] == "unknown argument: zzz"

        # 数值参数按声明还原成数字（表单提交的都是字符串）
        body = {
            "session": "Demo:group:1",
            "method": "Location",
            "args": {"latitude": "39.9", "longitude": "116", "content": "北京"},
        }
        assert _json(_run(m._api_dsl_send(_Request(body))))["success"] is True
        assert adapter.calls[-1]["args"] == {"latitude": 39.9, "longitude": 116, "title": "", "content": "北京"}

        # JSON 参数由字符串还原成结构；留空的参数不传（落到方法默认值）——
        # 在接受 **kwargs 的方法上看得出"没传"与"传了空串"的区别
        segs = [{"type": "text", "data": {"text": "a"}}]
        body = {"session": "Demo:group:1", "method": "Raw_ob12", "args": {"message": json.dumps(segs), "extra": ""}}
        assert _json(_run(m._api_dsl_send(_Request(body))))["success"] is True
        assert adapter.calls[-1]["method"] == "Raw_ob12"
        assert adapter.calls[-1]["args"] == {"message": segs}

        # 非法 JSON 在调用前拦下
        body = {"session": "Demo:group:1", "method": "Raw_ob12", "args": {"message": "not json"}}
        resp = _run(m._api_dsl_send(_Request(body)))
        assert resp.status_code == 400
        assert "message" in _json(resp)["error"]

    def test_adapter_failure_is_200_with_error(self, fake_bases):
        adapter = _FakeAdapter("Demo", fail={"Text": "account offline"})
        m = _Main(adapter)
        resp = _run(m._api_dsl_send(_Request({"session": "Demo:group:1", "method": "Text", "args": {"text": "x"}})))
        # 前端 api() 丢弃 5xx 响应体：失败必须走 200 + success:false
        assert resp.status_code == 200
        data = _json(resp)
        assert data["success"] is False and data["error"] == "account offline"
        assert m.audit and m.audit[0][0] == "dsl_send" and "account offline" in m.audit[0][1]

    @pytest.mark.parametrize(
        "body",
        [
            {"method": "Text", "args": {"text": "x"}},  # 缺会话
            {"session": "Demo:group", "method": "Text"},  # 会话键不是三段
            {"session": "Demo:group:", "method": "Text"},  # 目标为空
            "invalid",  # 非对象 body
        ],
    )
    def test_bad_request_rejected(self, fake_bases, body):
        m = _Main(_FakeAdapter("Demo"))
        resp = _run(m._api_dsl_send(_Request(body)))
        assert resp.status_code == 400

    def test_adapter_missing_is_404(self, fake_bases):
        m = _Main(_FakeAdapter("Demo"))
        resp = _run(m._api_dsl_send(_Request({"session": "Ghost:group:1", "method": "Text", "args": {"text": "x"}})))
        assert resp.status_code == 404


# ════════════════ 标准动作 ════════════════


class TestApi:
    def test_standard_action_with_account_and_coerced_params(self, fake_bases):
        adapter = _FakeAdapter("Demo")
        m = _Main(adapter)
        body = {
            "platform": "Demo",
            "action": "get_latest_events",
            "params": {"limit": "5", "timeout": "0"},
            "account_id": "backup",
        }
        data = _json(_run(m._api_dsl_api(_Request(body))))
        assert data["success"] is True and data["action"] == "get_latest_events"
        assert adapter.calls[0]["args"] == {"limit": 5, "timeout": 0}
        assert adapter.calls[0]["account"] == "backup"
        assert m.audit == [("dsl_api", "Demo get_latest_events")]

    def test_required_param_validated(self, fake_bases):
        adapter = _FakeAdapter("Demo")
        m = _Main(adapter)
        resp = _run(m._api_dsl_api(_Request({"platform": "Demo", "action": "get_user_info", "params": {}})))
        assert resp.status_code == 400
        assert _json(resp)["error"] == "missing required argument(s): user_id"
        assert adapter.calls == []

    def test_extension_action_goes_through_call(self, fake_bases):
        adapter = _FakeAdapter("Demo")
        m = _Main(adapter)
        body = {"platform": "Demo", "action": "demo.send_sticker", "params": {"sticker_id": "CAAC"}}
        data = _json(_run(m._api_dsl_api(_Request(body))))
        assert data["success"] is True
        # 逃生舱：参数原样透传，不做类型还原
        assert adapter.calls[0]["method"] == "demo.send_sticker"
        assert adapter.calls[0]["args"] == {"sticker_id": "CAAC"}

    @pytest.mark.parametrize(
        "body",
        [
            {"action": "get_user_info"},  # 缺平台
            {"platform": "Demo"},  # 缺动作
            {"platform": "Demo", "action": "a b"},  # 动作名不合法
            {"platform": "Demo", "action": "../etc"},
            {"platform": "Demo", "action": "get_user_info", "params": [1]},  # 参数不是对象
        ],
    )
    def test_bad_request_rejected(self, fake_bases, body):
        adapter = _FakeAdapter("Demo")
        m = _Main(adapter)
        resp = _run(m._api_dsl_api(_Request(body)))
        assert resp.status_code == 400
        assert adapter.calls == []

    @pytest.mark.parametrize("action", ["_api_call", "_adapter.call_api", ".hidden", "a..b", "a."])
    def test_private_or_malformed_names_never_reach_the_adapter(self, fake_bases, action):
        # 逃生舱只给 {prefix}.{action} 扩展名：私有名、空段一律 400，不透传给适配器
        adapter = _FakeAdapter("Demo")
        m = _Main(adapter)
        resp = _run(m._api_dsl_api(_Request({"platform": "Demo", "action": action})))
        assert resp.status_code == 400
        assert adapter.calls == []

    def test_failure_is_200_with_error(self, fake_bases):
        adapter = _FakeAdapter("Demo", fail={"leave_group": "not a member"})
        m = _Main(adapter)
        resp = _run(m._api_dsl_api(_Request({"platform": "Demo", "action": "leave_group", "params": {"group_id": "1"}})))
        assert resp.status_code == 200
        data = _json(resp)
        assert data["success"] is False and data["error"] == "not a member"

    def test_adapter_missing_is_404(self, fake_bases):
        m = _Main(None)
        resp = _run(m._api_dsl_api(_Request({"platform": "Ghost", "action": "get_status"})))
        assert resp.status_code == 404


# ════════════════ 真 SDK 基类（装了才跑） ════════════════


def _real_bases():
    try:
        return dsl._sdk_bases()
    except Exception:
        return None, None, None


@pytest.mark.skipif(_real_bases()[0] is None, reason="未安装 ErisPulse SDK")
class TestRealSdkBases:
    def test_standard_send_methods_without_chain_modifiers(self):
        send_cls, _, chain = dsl._sdk_bases()
        names = [m["name"] for m in dsl._send_methods(send_cls, chain)]
        # 各版本 SDK 都有的标准方法（Location 等新方法装了新版本才会出现，不写死）
        for name in ("Text", "Image", "Voice", "Video", "File", "Raw_ob12"):
            assert name in names, names
        # 链式修饰与工具方法不是终止发送方法
        for chain_name in ("At", "AtAll", "Reply", "To", "Using", "Account", "Build", "list_sends"):
            assert chain_name not in names

    def test_every_standard_action_is_grouped(self):
        _, api_cls, chain = dsl._sdk_bases()
        actions = dsl._api_actions(api_cls, chain)
        assert actions, "ApiDSL 基类上没有自省到任何动作"
        # SDK 新增动作时这里会红：同步补 _ACTION_META 的分组与破坏性标记
        ungrouped = [a["name"] for a in actions if a["group"] == "ext"]
        assert ungrouped == [], "这些标准动作缺展示分组: %s" % ungrouped
        for danger_name in ("leave_group", "leave_guild", "leave_channel", "delete_message"):
            assert {a["name"]: a for a in actions}[danger_name]["danger"] is True


# ════════════════ 会话事件过滤（收件箱「事件」标签） ════════════════


class TestEventInSession:
    def test_private_matches_user_id(self):
        assert dash._event_in_session({"platform": "P", "user_id": "7"}, "P:private:7")
        assert not dash._event_in_session({"platform": "P", "user_id": "8"}, "P:private:7")
        # 私聊事件只有 user_id，没有 group_id
        assert not dash._event_in_session({"platform": "P", "group_id": "7"}, "P:private:7")

    def test_group_matches_group_id(self):
        assert dash._event_in_session({"platform": "P", "group_id": "7", "user_id": "u"}, "P:group:7")
        assert not dash._event_in_session({"platform": "P", "user_id": "7"}, "P:group:7")

    def test_channel_matches_group_or_channel_id(self):
        assert dash._event_in_session({"platform": "P", "channel_id": "7"}, "P:channel:7")
        assert dash._event_in_session({"platform": "P", "group_id": "7"}, "P:guild:7")

    def test_platform_must_match_and_key_must_be_three_parts(self):
        assert not dash._event_in_session({"platform": "Q", "group_id": "7"}, "P:group:7")
        assert not dash._event_in_session({"platform": "P", "group_id": "7"}, "P:group")
        assert not dash._event_in_session({"platform": "P"}, "")

    def test_numeric_ids_compare_as_strings(self):
        assert dash._event_in_session({"platform": "P", "group_id": 630821131}, "P:group:630821131")
