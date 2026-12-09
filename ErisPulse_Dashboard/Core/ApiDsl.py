"""ApiDslMixin：出站动作调用（SendDSL 发消息 / ApiDSL 标准动作）

与事件构建器（adapter.emit 入站）互补，本模块为出站动作。

所有调用都是**直通**：不拦截、不改写语义，权限与风控由框架（scope.actions）
和平台适配器决定，标准响应原样透传给前端（结构见 api-response.md）。
发送方法与标准动作的参数清单按适配器类的真实签名自省，框架增删方法时
面板无需跟改；这里只维护展示用的分组与破坏性标记。
"""

import asyncio
import inspect
import json
import os
import re
import tempfile
import time
import types
import uuid
from typing import Any, Union, get_args, get_origin

from fastapi import Request
from fastapi.responses import JSONResponse

from .Helpers import _CoreHelpers

# 单次动作调用上限：适配器网络调用卡住时不拖死面板请求
_CALL_TIMEOUT = 30.0

# 上传配额：临时目录、单文件上限、保留时长（秒）
_UPLOAD_DIR = os.path.join(tempfile.gettempdir(), "erispulse-dashboard-uploads")
_UPLOAD_MAX_BYTES = 32 * 1024 * 1024
_UPLOAD_TTL = 3600.0

# SendDSL 内置标准发送方法（适配器只需实现 Raw_ob12 即全部可用）；
# 作为清单排序基准，真实参数以类签名为准
_STANDARD_SENDS = ("Text", "Image", "Voice", "Video", "File", "Location", "Raw_ob12")

# 链式修饰方法：返回 SendDSL 自身而非待发送任务，不是终止发送方法。
# 与 SDK 的 _CHAIN_MODIFIER_NAMES 对齐（导入失败时的本地兜底）
_CHAIN_MODIFIERS = frozenset(
    {
        "At",
        "AtAll",
        "Reply",
        "To",
        "Using",
        "Account",
        "Hook",
        "Retry",
        "Timeout",
        "Defer",
        "Priority",
        "PriorityThreshold",
        "OnProgress",
        "OnError",
        "Build",
    }
)

# 公开但不是动作的工具方法
_NON_SEND_CALLABLES = frozenset({"list_sends"})
_NON_API_CALLABLES = frozenset({"Using", "call", "list_sends"})

# 标准动作的展示元数据：{动作名: (分组, 是否破坏性)}；
# 不在表里的平台扩展动作归入 ext 组
_ACTION_META = {
    "get_self_info": ("user", False),
    "get_user_info": ("user", False),
    "get_friend_list": ("user", False),
    "get_group_info": ("group", False),
    "get_group_list": ("group", False),
    "get_group_member_info": ("group", False),
    "get_group_member_list": ("group", False),
    "set_group_name": ("group", True),
    "leave_group": ("group", True),
    "get_guild_info": ("guild", False),
    "get_guild_list": ("guild", False),
    "get_guild_member_info": ("guild", False),
    "get_guild_member_list": ("guild", False),
    "set_guild_name": ("guild", True),
    "leave_guild": ("guild", True),
    "get_channel_info": ("channel", False),
    "get_channel_list": ("channel", False),
    "get_channel_member_info": ("channel", False),
    "get_channel_member_list": ("channel", False),
    "set_channel_name": ("channel", True),
    "leave_channel": ("channel", True),
    "delete_message": ("message", True),
    "upload_file": ("file", False),
    "get_file": ("file", False),
    "upload_file_fragmented_prepare": ("file", False),
    "upload_file_fragmented_transfer": ("file", False),
    "upload_file_fragmented_finish": ("file", False),
    "get_file_fragmented_prepare": ("file", False),
    "get_file_fragmented_transfer": ("file", False),
    "get_status": ("meta", False),
    "get_version": ("meta", False),
    "get_supported_actions": ("meta", False),
    "get_latest_events": ("meta", False),
}

# 会话键解析：platform:detail_type:target_id
_SESSION_SEP = ":"
# 接收类型 → 发送类型（session-types 规范：private 是接收侧的类型，发送侧为 user）
_RECEIVE_TO_SEND = {"private": "user"}
# 扩展动作名：{prefix}.{action} 或普通标识符。首字符不放行下划线与点——
# 私有名、路径 / 属性穿越之类的怪输入都挡在逃生舱之外
_ACTION_NAME_RE = re.compile(r"^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)*$")


def _split_session(session: str) -> tuple[str, str, str]:
    """拆分会话键；不合法返回空三元组"""
    parts = str(session or "").split(_SESSION_SEP, 2)
    if len(parts) != 3 or not all(parts):
        return "", "", ""
    return parts[0], parts[1], parts[2]


# ════════════════ 签名自省 ════════════════


def _input_type(ann: Any) -> str:
    """类型注解 → 表单输入类型（string / number / boolean / json / stream）"""
    if ann is inspect.Parameter.empty:
        return "string"
    if isinstance(ann, str) and "generator" in ann.lower():
        return "stream"
    # 字符串形式的注解（如 "dict | list[dict]"）：按出现的关键字判断
    if isinstance(ann, str):
        words = set(re.findall(r"[A-Za-z_]+", ann))
        return _type_from_names(words)
    # 展开联合类型（str | bytes、Optional[...]）取各候选的名集合
    # （types.UnionType 在 3.14 前不能用于 isinstance，只能按身份比对）
    origin = get_origin(ann)
    if origin is not None and "generator" in getattr(origin, "__name__", "").lower():
        return "stream"
    cands = get_args(ann) if origin is Union or origin is types.UnionType else (ann,)
    names = set()
    for c in cands:
        if c is type(None):
            continue
        if isinstance(c, type):
            names.add(c.__name__)
        else:
            o = get_origin(c)
            names.add(getattr(o, "__name__", str(o)))
    return _type_from_names(names)


def _type_from_names(names: set) -> str:
    """类型名集合 → 表单输入类型（bool 先于 int 判定，容器类统一走 JSON）"""
    if "bool" in names:
        return "boolean"
    if names & {"int", "float"}:
        return "number"
    if names & {"dict", "list", "tuple", "set"}:
        return "json"
    return "string"


def _params_schema(func: Any) -> tuple[list[dict], bool]:
    """
    可调用对象的具名参数 → (参数清单, 是否额外接受 **kwargs)

    清单项：``{name, type, required, default?}``；跳过 self / *args / **kwargs
    """
    try:
        sig = inspect.signature(func)
    except (TypeError, ValueError):
        return [], False
    items = []
    has_kwargs = False
    for name, p in sig.parameters.items():
        if p.kind is p.VAR_KEYWORD:
            has_kwargs = True
            continue
        if p.kind is p.VAR_POSITIONAL or name in ("self", "cls"):
            continue
        item: dict[str, Any] = {
            "name": name,
            "type": _input_type(p.annotation),
            "required": p.default is p.empty,
        }
        if p.default is not p.empty and p.default is not None:
            item["default"] = _CoreHelpers._json_safe(p.default)
        items.append(item)
    return items, has_kwargs


def _sdk_bases() -> tuple[Any, Any, frozenset]:
    """
    SDK 的 SendDSL / ApiDSL 基类与链式修饰方法名

    未装 SDK 或导入失败时对应项为 None / 本地兜底，调用方按缺失降级
    """
    chain = _CHAIN_MODIFIERS
    send_cls = api_cls = None
    try:
        from ErisPulse.Core.Bases.adapter import (  # noqa: PLC0415
            SendDSL,
            _CHAIN_MODIFIER_NAMES,
        )

        chain = frozenset(_CHAIN_MODIFIER_NAMES)
        send_cls = SendDSL
    except Exception:
        pass
    try:
        from ErisPulse.Core.Bases.api_dsl import ApiDSL  # noqa: PLC0415

        api_cls = ApiDSL
    except Exception:
        pass
    return send_cls, api_cls, chain


def _class_func(cls: Any, name: str) -> Any:
    """类上某个名字对应的底层函数（解包 staticmethod / classmethod）；不可调用返回 None"""
    fn = inspect.getattr_static(cls, name, None)
    fn = getattr(fn, "__func__", fn)
    return fn if callable(fn) else None


def _send_methods(cls: Any, chain: frozenset) -> list[dict]:
    """类的终止发送方法清单：标准方法在前，平台扩展方法在后"""
    if cls is None:
        return []
    std_lower = {n.lower() for n in _STANDARD_SENDS}
    out: list[dict] = []
    seen: set[str] = set()

    def add(name: str) -> None:
        lname = name.lower()
        if lname in seen:
            return
        fn = _class_func(cls, name)
        if fn is None:
            return
        seen.add(lname)
        out.append(
            {
                "name": name,
                "standard": lname in std_lower,
                "args": _params_schema(fn)[0],
            }
        )

    for n in _STANDARD_SENDS:
        add(n)
    for n in dir(cls):
        if n.startswith("_") or n in chain or n in _NON_SEND_CALLABLES:
            continue
        add(n)
    return out


def _api_actions(cls: Any, chain: frozenset) -> list[dict]:
    """类的标准动作清单（含平台扩展），带分组与破坏性标记"""
    if cls is None:
        return []
    out = []
    for n in dir(cls):
        if n.startswith("_") or n in chain or n in _NON_API_CALLABLES:
            continue
        fn = _class_func(cls, n)
        if fn is None:
            continue
        group, danger = _ACTION_META.get(n, ("ext", False))
        out.append(
            {
                "name": n,
                "group": group,
                "danger": danger,
                "args": _params_schema(fn)[0],
            }
        )
    return out


def _coerce(value: Any, kind: str) -> Any:
    """按声明类型还原参数值（表单提交的字符串落到正确类型）"""
    if value is None:
        return None
    if kind == "number":
        if isinstance(value, bool):
            return int(value)
        if isinstance(value, (int, float)):
            return value
        s = str(value).strip()
        try:
            return int(s)
        except ValueError:
            return float(s)
    if kind == "boolean":
        return str(value).strip().lower() in ("1", "true", "yes", "on")
    if kind == "json" and isinstance(value, str):
        return json.loads(value.strip())
    if kind == "stream":
        return str(value)
    return value


async def _as_stream(text: str, size: int = 24, delay: float = 0.02):
    """把文本切成异步生成器分片（供要求生成器的平台流式发送）"""
    for i in range(0, len(text), size):
        yield text[i : i + size]
        await asyncio.sleep(delay)


def _wrap_streams(args: dict, schema: list[dict]) -> dict:
    """schema 中声明为 stream 的参数 → 异步生成器"""
    kinds = {item["name"]: item["type"] for item in schema}
    out = dict(args)
    for name, kind in kinds.items():
        if kind == "stream" and isinstance(out.get(name), str):
            out[name] = _as_stream(out[name])
    return out


def _bind_args(schema: list[dict], raw: Any, has_kwargs: bool) -> tuple[dict | None, str]:
    """
    按参数清单校验并还原入参 → (参数字典, 错误信息)

    未声明的参数名只在方法接受 **kwargs 时放行；必填缺失与类型还原失败均报错
    """
    if raw is None:
        raw = {}
    if not isinstance(raw, dict):
        return None, "args must be an object"
    kinds = {item["name"]: item["type"] for item in schema}
    required = [item["name"] for item in schema if item["required"]]
    out: dict[str, Any] = {}
    for key, val in raw.items():
        kind = kinds.get(key)
        if kind is None:
            if not has_kwargs:
                return None, f"unknown argument: {key}"
            kind = "string"
        if val == "" and key not in required:
            continue  # 留空的可选参数不传，落到方法默认值
        try:
            out[key] = _coerce(val, kind)
        except (ValueError, TypeError) as e:
            return None, f"invalid value for {key}: {e}"
    missing = [name for name in required if name not in out]
    if missing:
        return None, "missing required argument(s): " + ", ".join(missing)
    return out, ""


def _dsl_failed(payload: dict) -> JSONResponse:
    """调用失败 / 超时的响应：200 + ``success: false``，失败原因随响应体返回"""
    return JSONResponse({"success": False, **payload})


class ApiDslMixin:
    """出站动作调用：SendDSL 发消息、ApiDSL 标准动作。"""

    # ════════════════ 出站记录 ════════════════

    @staticmethod
    def _dsl_outbound_text(method: str, args: dict) -> str:
        """出站记录的文本：首个非空字符串参数，没有时用方法名占位"""
        for val in (args or {}).values():
            if isinstance(val, str) and val.strip():
                return val
        return "[%s]" % method

    @staticmethod
    def _dsl_message_id(result: Any) -> str:
        """发送响应里的 message_id（标准响应的顶层或 data 内）"""
        if not isinstance(result, dict):
            return ""
        mid = result.get("message_id")
        if not mid:
            data = result.get("data")
            if isinstance(data, dict):
                mid = data.get("message_id")
        return str(mid or "")

    async def _dsl_note_outbound(
        self, session: str, method: str, args: dict, result: Any, account_id: str
    ) -> None:
        """
        把成功发送写入收件箱会话（role=bot）

        框架的 message.sent 钩子在适配器返回协程时不触发，且其会话键取自发送侧
        detail_type，私聊与收件箱的接收侧键不一致；这里按请求里的会话键直接记录。
        已有同文本的出站记录（10 秒内）不重复追加。
        """
        get_tr = getattr(self, "_get_transcript", None)
        call_tr = getattr(self, "_call_transcript", None)
        tr = get_tr() if get_tr else None
        if tr is None or call_tr is None or not getattr(tr, "enabled", True):
            return
        text = self._dsl_outbound_text(method, args)
        try:
            rows = await call_tr(tr.get, session, 8)
        except Exception:
            rows = []
        now = time.time()
        for row in rows or []:
            if not isinstance(row, dict):
                continue
            if str(row.get("role") or "") != "bot":
                continue
            if str(row.get("text") or "") != text:
                continue
            try:
                fresh = now - float(row.get("ts") or 0.0) < 10
            except (TypeError, ValueError):
                fresh = False
            if fresh:
                return
        meta = {"module": "Dashboard"}
        if account_id:
            # 收件箱按 bot 分会话：出站记录带上发送账号，落进该 bot 的会话
            meta["self_id"] = str(account_id)
        mid = self._dsl_message_id(result)
        if mid:
            meta["message_id"] = mid
        try:
            await call_tr(
                tr.append,
                session,
                "bot",
                text,
                event_id="",
                sender=str(account_id or ""),
                meta=meta,
            )
        except Exception:
            pass

    # ════════════════ 能力清单 ════════════════

    async def _api_dsl_capabilities(self, request: Request) -> JSONResponse:
        """
        发送方法与标准动作清单

        ``GET /api/dsl/capabilities?platform=X``：按该平台适配器类的真实签名
        给出参数清单，并附账号列表与适配器运行态；不带 platform 时用 SDK
        基类签名（页面未选会话时的通用清单）。纯本地自省，不触网。
        """
        send_cls, api_cls, chain = _sdk_bases()
        platform = str(request.query_params.get("platform") or "").strip()
        info: dict[str, Any] = {}
        if platform:
            adapter = self._dsl_adapter(platform)
            if adapter is not None:
                send_cls = type(getattr(adapter, "Send", None)) or send_cls
                api_cls = type(getattr(adapter, "Api", None)) or api_cls
                info = {
                    "running": self._dsl_running(platform),
                    "accounts": self._dsl_accounts(adapter),
                }
        # 指定了平台但适配器未加载：清单置空（基类签名只是"无平台"时的通用清单）
        lists = (
            {"send_methods": [], "api_actions": []}
            if platform and not info
            else {
                "send_methods": _send_methods(send_cls, chain),
                "api_actions": _api_actions(api_cls, chain),
            }
        )
        return JSONResponse(
            {
                "platform": platform,
                "available": not platform or bool(info),
                **info,
                **lists,
            }
        )

    # ════════════════ 附件上传（发给适配器的本地路径） ════════════════

    async def _api_dsl_upload(self, request: Request) -> JSONResponse:
        """
        接收面板选择的文件，落盘为临时文件并返回路径

        OB12 ``send-method-spec`` 把本地路径列为 file 参数的"必须接受"形态，
        URL 为"必须"、bytes 为"必须"；面板与框架同进程，因此用本地路径最省
        （不把二进制塞进 JSON，也不依赖适配器实现 base64 解析）。
        """
        try:
            form = await request.form()
        except Exception:
            return JSONResponse({"error": "multipart form required"}, status_code=400)
        up = form.get("file")
        if up is None or not hasattr(up, "read"):
            return JSONResponse({"error": "file is required"}, status_code=400)
        data = await up.read()
        if not data:
            return JSONResponse({"error": "empty file"}, status_code=400)
        if len(data) > _UPLOAD_MAX_BYTES:
            return JSONResponse(
                {"error": "file too large", "max": _UPLOAD_MAX_BYTES}, status_code=413
            )
        os.makedirs(_UPLOAD_DIR, exist_ok=True)
        self._upload_sweep()
        name = str(getattr(up, "filename", "") or "file")
        ext = os.path.splitext(name)[1][:16]
        path = os.path.join(_UPLOAD_DIR, uuid.uuid4().hex + ext)
        with open(path, "wb") as f:
            f.write(data)
        return JSONResponse(
            {
                "success": True,
                "path": path,
                "name": name,
                "size": len(data),
                "mime": str(getattr(up, "content_type", "") or ""),
            }
        )

    @staticmethod
    def _upload_sweep() -> None:
        """清理超过保留时长的临时附件（失败忽略）"""
        now = time.time()
        try:
            for entry in os.listdir(_UPLOAD_DIR):
                p = os.path.join(_UPLOAD_DIR, entry)
                try:
                    if now - os.path.getmtime(p) > _UPLOAD_TTL:
                        os.remove(p)
                except OSError:
                    pass
        except OSError:
            pass

    async def _api_dsl_file(self, request: Request) -> JSONResponse:
        """
        解析 OB12 文件资源引用（``file_id`` → ``url`` / ``path``）

        ``GET /api/dsl/file?platform=&file_id=&type=url``。适配器未实现
        ``get_file``（返回 10002）或超时时回 200 + ``success:false``，
        由前端回落到媒体自带的 url / 占位符。
        """
        platform = str(request.query_params.get("platform") or "").strip()
        file_id = str(request.query_params.get("file_id") or "").strip()
        kind = str(request.query_params.get("type") or "url").strip() or "url"
        if not platform or not file_id:
            return JSONResponse({"error": "platform and file_id are required"}, status_code=400)
        if kind not in ("url", "path"):
            return JSONResponse({"error": "type must be url or path"}, status_code=400)
        adapter = self._dsl_adapter(platform)
        if adapter is None:
            return JSONResponse(
                {"error": "adapter not available", "platform": platform}, status_code=404
            )
        try:
            resp = await asyncio.wait_for(
                adapter.Api.get_file(file_id, kind), _CALL_TIMEOUT
            )
        except asyncio.TimeoutError:
            return _dsl_failed({"error": "get_file timed out", "file_id": file_id})
        except Exception as e:
            return _dsl_failed({"error": str(e) or e.__class__.__name__, "file_id": file_id})
        data = (resp or {}).get("data") if isinstance(resp, dict) else None
        if not isinstance(resp, dict) or resp.get("status") != "ok" or not isinstance(data, dict):
            return _dsl_failed(
                {
                    "error": (resp or {}).get("message") or "get_file unsupported",
                    "retcode": (resp or {}).get("retcode"),
                    "file_id": file_id,
                }
            )
        out = {
            "success": True,
            "file_id": file_id,
            "name": data.get("name") or "",
            "url": data.get("url") or "",
            "path": data.get("path") or "",
        }
        return JSONResponse(out)

    # ════════════════ 发消息（SendDSL） ════════════════

    async def _api_dsl_send(self, request: Request) -> JSONResponse:
        """
        向会话发送消息

        body: ``{session, method, args?, mods?, account_id?}``
        - 目标来自会话键（platform:detail_type:target_id），与收件箱会话一一对应
        - ``args`` 按方法签名具名传参；``mods`` 为链式修饰器
          ``{at: [user_id], at_all: bool, reply: message_id}``
        """
        body = await self._dsl_body(request)
        session = str(body.get("session") or "").strip()
        platform, detail_type, target = _split_session(session)
        if not platform:
            return JSONResponse(
                {"error": "invalid session (expect platform:detail_type:target_id)", "session": session},
                status_code=400,
            )
        adapter = self._dsl_adapter(platform)
        if adapter is None:
            return JSONResponse(
                {"error": "adapter not available", "platform": platform}, status_code=404
            )

        method = str(body.get("method") or "").strip()
        mods = body.get("mods")
        mods = mods if isinstance(mods, dict) else {}
        account_id = str(body.get("account_id") or "").strip()

        send = adapter.Send
        _, _, chain = _sdk_bases()
        actual = self._resolve_method(type(send), method, chain)
        if not actual:
            return JSONResponse(
                {"error": f"unsupported send method: {method}", "method": method},
                status_code=400,
            )
        schema, has_kwargs = _params_schema(_class_func(type(send), actual))
        args, err = _bind_args(schema, body.get("args"), has_kwargs)
        if err:
            return JSONResponse({"error": err, "method": method}, status_code=400)
        args = _wrap_streams(args, schema)

        try:
            if account_id:
                send = send.Using(account_id)
            send = send.To(_RECEIVE_TO_SEND.get(detail_type.lower(), detail_type), target)
            for uid in mods.get("at") or []:
                send = send.At(str(uid))
            if mods.get("at_all"):
                send = send.AtAll()
            if mods.get("reply"):
                send = send.Reply(str(mods["reply"]))
            result = await asyncio.wait_for(
                getattr(send, actual)(**args), _CALL_TIMEOUT
            )
        except asyncio.TimeoutError:
            self._add_audit_log("dsl_send", f"{session} {actual}: timeout", request)
            return _dsl_failed(
                {"error": "send timed out", "method": method, "session": session}
            )
        except Exception as e:
            self._add_audit_log("dsl_send", f"{session} {actual}: {e}", request)
            return _dsl_failed(
                {
                    "error": str(e) or e.__class__.__name__,
                    "method": method,
                    "session": session,
                }
            )
        self._add_audit_log(
            "dsl_send", f"{platform} {actual} -> {detail_type}/{target}", request
        )
        await self._dsl_note_outbound(session, actual, args, result, account_id)
        return JSONResponse(
            {
                "success": True,
                "session": session,
                "method": actual,
                "result": _CoreHelpers._json_safe(result),
            }
        )

    # ════════════════ 标准动作（ApiDSL） ════════════════

    async def _api_dsl_api(self, request: Request) -> JSONResponse:
        """
        调用标准 API 动作

        body: ``{platform, action, params?, account_id?}``；
        ``action`` 不是该适配器的标准方法（如 ``telegram.send_sticker``）时走
        ``Api.call`` 逃生舱，参数原样透传。
        """
        body = await self._dsl_body(request)
        platform = str(body.get("platform") or "").strip()
        action = str(body.get("action") or "").strip()
        params = body.get("params")
        params = params if isinstance(params, dict) else {}
        account_id = str(body.get("account_id") or "").strip()
        if not platform or not action:
            return JSONResponse({"error": "platform and action are required"}, status_code=400)
        if not _ACTION_NAME_RE.match(action):
            return JSONResponse({"error": f"invalid action name: {action}"}, status_code=400)
        adapter = self._dsl_adapter(platform)
        if adapter is None:
            return JSONResponse(
                {"error": "adapter not available", "platform": platform}, status_code=404
            )

        _, _, chain = _sdk_bases()
        api = adapter.Api
        if account_id:
            api = api.Using(account_id)
        actual = self._resolve_method(type(api), action, chain, _NON_API_CALLABLES)
        try:
            if actual:
                schema, has_kwargs = _params_schema(_class_func(type(api), actual))
                call_params, err = _bind_args(schema, params, has_kwargs)
                if err:
                    return JSONResponse(
                        {"error": err, "action": action}, status_code=400
                    )
                result = await asyncio.wait_for(
                    getattr(api, actual)(**call_params), _CALL_TIMEOUT
                )
            else:
                # 平台扩展动作：{prefix}.{action}，遵循 OB12 扩展命名
                result = await asyncio.wait_for(
                    api.call(action, **params), _CALL_TIMEOUT
                )
        except asyncio.TimeoutError:
            self._add_audit_log("dsl_api", f"{platform} {action}: timeout", request)
            return _dsl_failed(
                {"error": "action timed out", "platform": platform, "action": action}
            )
        except Exception as e:
            self._add_audit_log("dsl_api", f"{platform} {action}: {e}", request)
            return _dsl_failed(
                {
                    "error": str(e) or e.__class__.__name__,
                    "platform": platform,
                    "action": action,
                }
            )
        self._add_audit_log("dsl_api", f"{platform} {action}", request)
        return JSONResponse(
            {
                "success": True,
                "platform": platform,
                "action": action,
                "result": _CoreHelpers._json_safe(result),
            }
        )

    # ════════════════ 内部 ════════════════

    @staticmethod
    async def _dsl_body(request: Request) -> dict:
        try:
            body = await request.json()
        except Exception:
            body = {}
        return body if isinstance(body, dict) else {}

    def _dsl_adapter(self, platform: str):
        """取适配器实例；不可用时返回 None（不抛错，由调用方给 404）"""
        try:
            getter = getattr(self.sdk.adapter, "get", None)
            if callable(getter):
                return getter(platform)
            return getattr(self.sdk.adapter, platform, None)
        except Exception:
            return None

    def _dsl_running(self, platform: str) -> bool:
        try:
            return bool(self.sdk.adapter.is_running(platform))
        except Exception:
            return False

    @staticmethod
    def _dsl_accounts(adapter: Any) -> list[dict]:
        """适配器的账号清单 [{name, enabled}]；适配器未声明账号配置时为空"""
        try:
            accounts = adapter.accounts or {}
        except Exception:
            return []
        out = []
        for name, cfg in accounts.items():
            out.append({"name": str(name), "enabled": bool(getattr(cfg, "enabled", True))})
        return out

    @staticmethod
    def _resolve_method(cls: Any, name: str, chain: frozenset, exclude: frozenset = frozenset()) -> str:
        """
        把用户给的方法名解析成类上的真实方法名（大小写不敏感）

        私有名、链式修饰方法与排除项一律不解析——返回空串表示不可调用
        """
        if not name or name.startswith("_") or name.lower() in {c.lower() for c in chain}:
            return ""
        if name.lower() in {c.lower() for c in exclude}:
            return ""
        for attr in dir(cls):
            if attr.lower() == name.lower():
                return attr
        return ""
