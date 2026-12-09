"""ApiTranscriptMixin：会话收件箱（transcript）API

依赖 SDK 的 ``sdk.transcript``（TranscriptManager）。旧 SDK 无该属性时，
全部端点返回 ``{"supported": False}``，前端据此展示能力缺失空态。

会话键格式：``platform:detail_type:target_id``。
"""

import asyncio
import time

from typing import Any

from fastapi import Request
from fastapi.responses import JSONResponse

import json
import re

from .Helpers import _CoreHelpers


# 会话列表聚合的默认时间窗（小时）与单会话消息明细的最大条数
_TRANSCRIPT_SESSIONS_DEFAULT_HOURS = 24
_TRANSCRIPT_SESSIONS_MAX_HOURS = 24 * 30
_TRANSCRIPT_SESSIONS_LIMIT = 1000
_TRANSCRIPT_DEFAULT_N = 100
_TRANSCRIPT_MAX_N = 500
# 会话摘要的最大长度（字符）
_TRANSCRIPT_SUMMARY_CHARS = 100
# 会话名解析：单次请求的键数上限、单动作超时（秒）与缓存 TTL（秒）
_TRANSCRIPT_NAMES_MAX_KEYS = 50
_TRANSCRIPT_NAMES_TIMEOUT = 6.0
_TRANSCRIPT_NAMES_TTL = 600.0

# 会话名缓存：(platform, detail_type, target_id) → (时间, 名称)；名称为空串表示解析失败
_transcript_name_cache: dict = {}


# ---- 媒体消息占位归一（仅用于会话列表摘要，与前端渲染管线对齐） ----
# SDK 存储的 text 可能为 bytes repr / OneBot 消息段 JSON / CQ 码混排
# 摘要需将媒体二进制折叠为 [图片] 等占位
_BYTES_REPR_MAGIC_RES = [
    (re.compile(r"\\x89PNG|\x89PNG"), "[图片]"),
    (re.compile(r"\\xff\\xd8|JFIF|\xff\xd8"), "[图片]"),
    (re.compile(r"GIF8"), "[图片]"),
    (re.compile(r"RIFF"), "[视频]"),
    (re.compile(r"OggS"), "[音频]"),
    (re.compile(r"ftyp"), "[视频]"),
    (re.compile(r"ID3"), "[音频]"),
    (re.compile(r"PK\\x03\\x04|PK\x03\x04"), "[文件]"),
]
_CQ_CODE_RE = re.compile(r"\[CQ:([^\],\s]+)(?:,[^\]]*)?\]")
_CQ_TYPE_PH = {
    "image": "[图片]",
    "record": "[语音]",
    "voice": "[语音]",
    "video": "[视频]",
    "file": "[文件]",
    "at": "@QQ",
    "face": "[表情]",
    "reply": "回复：",
    "forward": "[合并转发]",
    "node": "[合并转发]",
    "json": "[卡片]",
    "xml": "[卡片]",
    "share": "[链接]",
    "location": "[位置]",
    "music": "[音乐]",
    "contact": "[联系人]",
    "rps": "[猜拳]",
    "dice": "[骰子]",
    "poke": "[戳一戳]",
    "shake": "[窗口抖动]",
    "anonymous": "[匿名]",
}


def _transcript_media_placeholder(text: str) -> str:
    """{!--< internal-use >!--} 媒体消息归一为占位文本（bytes repr / 消息段 JSON / CQ 码）"""
    s = str(text or "")
    stripped = s.strip()
    # ① bytes repr：b'/b" 开头且含 repr 转义或已知魔数（结尾引号可能被
    #    存储侧 2000 字符截断，不作要求），按魔数映射占位，无法识别 → [二进制数据]
    if (
        len(stripped) > 3
        and stripped[0] == "b"
        and stripped[1] in ("'", '"')
        and (
            "\\" in stripped
            or any(pat.search(stripped) for pat, _ in _BYTES_REPR_MAGIC_RES)
        )
    ):
        for pat, ph in _BYTES_REPR_MAGIC_RES:
            if pat.search(s):
                return ph
        return "[二进制数据]"
    # ② OneBot 消息段 JSON 数组：各段类型拼接（text 段保留原文）
    if stripped.startswith("["):
        try:
            arr = json.loads(stripped)
        except Exception:
            arr = None
        if isinstance(arr, list) and arr and all(
            isinstance(seg, dict) and isinstance(seg.get("type"), str) for seg in arr
        ):
            parts: list[str] = []
            for seg in arr:
                if seg["type"] == "text":
                    data = seg.get("data")
                    parts.append(str((data or {}).get("text") or ""))
                else:
                    parts.append(_CQ_TYPE_PH.get(seg["type"], f"[{seg['type']}]"))
            return "".join(parts)
    # ③ CQ 码混排：CQ 码替换为占位，其余文本原样
    if "[CQ:" in s:
        return _CQ_CODE_RE.sub(
            lambda m: _CQ_TYPE_PH.get(m.group(1), f"[{m.group(1)}]"), s
        )
    # ④ 纯文本
    return s


def _row_bot(row: dict) -> str:
    """行归属的 bot（meta.self_id）；同一会话内多 bot 各自记录一份"""
    meta = row.get("meta")
    if isinstance(meta, str):
        try:
            meta = json.loads(meta)
        except Exception:
            meta = None
    if isinstance(meta, dict):
        return str(meta.get("self_id") or "")
    return ""


def _dedupe_transcript_rows(rows: list) -> list:
    """合并重复投递的行

    同一条消息被平台/适配器重复投递时会出现多行：发送者、文本、时间戳（精确值）
    完全相同，只有 message_id / event_id 不同。真实连发的时间戳不会精确相同，
    因此以 (session_key, role, sender, text, ts) 作为去重键。
    """
    seen = set()
    out = []
    for row in rows or []:
        if not isinstance(row, dict):
            continue
        key = (
            str(row.get("session_key") or ""),
            _row_bot(row),
            str(row.get("role") or ""),
            str(row.get("sender") or ""),
            str(row.get("text") or ""),
            round(float(row.get("ts") or 0.0), 6),
        )
        if key in seen:
            continue
        seen.add(key)
        out.append(row)
    return out


class ApiTranscriptMixin:
    """会话收件箱查询、清空与保留策略 API。"""

    def _get_transcript(self):
        """获取会话收件箱管理器（SDK 无 transcript 能力时返回 None）"""
        return getattr(self.sdk, "transcript", None)

    async def _call_transcript(self, method, *args, **kwargs):
        """
        调用 transcript 方法并统一结果（同步 / 异步实现均兼容）

        {!--< internal-use >!--}
        当前 SDK 的查询方法为同步实现；为兼容潜在的异步签名，awaitable
        结果统一等待后再返回。
        """
        import inspect

        result = method(*args, **kwargs)
        if inspect.isawaitable(result):
            result = await result
        return result

    @staticmethod
    def _split_session_key(key: str) -> dict:
        """{!--< internal-use >!--} 拆解会话键（platform:detail_type:target_id）"""
        parts = str(key or "").split(":", 2)
        return {
            "platform": parts[0] if len(parts) > 0 else "",
            "detail_type": parts[1] if len(parts) > 1 else "",
            "target_id": parts[2] if len(parts) > 2 else "",
        }

    @staticmethod
    def _parse_row_meta(raw: Any) -> dict:
        """transcript 行的 meta 字段（JSON 文本或 dict）→ dict"""
        if isinstance(raw, dict):
            return raw
        if isinstance(raw, str) and raw:
            try:
                parsed = json.loads(raw)
            except Exception:
                return {}
            return parsed if isinstance(parsed, dict) else {}
        return {}

    @classmethod
    def _summarize(cls, text: str) -> str:
        """{!--< internal-use >!--} 单行摘要（换行折叠，超长截断）"""
        flat = " ".join(str(text or "").split())
        return flat[:_TRANSCRIPT_SUMMARY_CHARS]

    async def _resolve_session_names(self, keys: list) -> dict:
        """
        经适配器 Api 解析会话名（私聊 get_user_info，其余 get_group_info），带 TTL 缓存

        返回 ``{会话键: 名称}``；适配器缺失 / 未实现对应动作 / 超时的键不出现在
        结果里，前端回落显示目标 ID。
        """
        out: dict = {}
        now = time.time()
        pending: dict = {}
        for key in keys:
            parts = str(key).split(":", 2)
            if len(parts) != 3 or not all(parts):
                continue
            platform, detail_type, target = parts
            ck = (platform, detail_type, target)
            hit = _transcript_name_cache.get(ck)
            if hit and now - hit[0] < _TRANSCRIPT_NAMES_TTL:
                if hit[1]:
                    out[key] = hit[1]
                continue
            pending.setdefault(platform, []).append((key, detail_type.lower(), target))
        for platform, items in pending.items():
            adapter = self._dsl_adapter(platform)
            if adapter is None:
                continue
            for key, detail_type, target in items:
                name = ""
                try:
                    if detail_type in ("private", "user"):
                        resp = await asyncio.wait_for(
                            adapter.Api.get_user_info(target), _TRANSCRIPT_NAMES_TIMEOUT
                        )
                    else:
                        resp = await asyncio.wait_for(
                            adapter.Api.get_group_info(target), _TRANSCRIPT_NAMES_TIMEOUT
                        )
                    if isinstance(resp, dict) and resp.get("status") == "ok":
                        data = resp.get("data") or {}
                        if isinstance(data, dict):
                            name = str(
                                data.get("user_name")
                                or data.get("user_displayname")
                                or data.get("group_name")
                                or ""
                            )
                except Exception:
                    name = ""
                _transcript_name_cache[(platform, detail_type, target)] = (now, name)
                if name:
                    out[key] = name
        return out

    async def _api_transcript_names(self, request: Request) -> JSONResponse:
        """批量解析会话名（``?sessions=k1,k2,...``，上限 ``_TRANSCRIPT_NAMES_MAX_KEYS``）"""
        raw = str(request.query_params.get("sessions") or "")
        keys = [k for k in raw.split(",") if k][:_TRANSCRIPT_NAMES_MAX_KEYS]
        if not keys:
            return JSONResponse({"names": {}})
        try:
            names = await self._resolve_session_names(keys)
        except Exception:
            names = {}
        return JSONResponse({"names": names})

    async def _api_transcript_info(self, request: Request) -> JSONResponse:
        """能力探测 + 配置段读取（enabled / max_per_session / ttl_hours）"""
        tr = self._get_transcript()
        if tr is None:
            return JSONResponse({"supported": False})
        try:
            enabled = bool(tr.enabled)
        except Exception:
            enabled = False
        try:
            retention = await self._call_transcript(tr.get_retention)
        except Exception:
            retention = {}
        if not isinstance(retention, dict):
            retention = {}
        return JSONResponse(
            {
                "supported": True,
                "enabled": enabled,
                "max_per_session": retention.get("max_per_session"),
                "ttl_hours": retention.get("ttl_hours"),
                "overridden": retention.get("overridden", []),
            }
        )

    async def _api_transcript_sessions(self, request: Request) -> JSONResponse:
        """
        聚合时间窗内的会话列表（跨会话全局时间窗为枚举活跃会话的唯一途径）

        按 ``hours`` 查询参数回溯（默认 24，上限 720），对 ``recent()`` 结果
        按会话键聚合出消息数 / 最新时间 / 摘要 / 最后一条 role，按最新时间倒序。
        """
        tr = self._get_transcript()
        if tr is None:
            return JSONResponse({"supported": False})
        try:
            hours = float(request.query_params.get("hours", "") or _TRANSCRIPT_SESSIONS_DEFAULT_HOURS)
        except ValueError:
            hours = _TRANSCRIPT_SESSIONS_DEFAULT_HOURS
        hours = max(0.1, min(hours, _TRANSCRIPT_SESSIONS_MAX_HOURS))
        try:
            rows = await self._call_transcript(
                tr.recent, hours * 3600.0, _TRANSCRIPT_SESSIONS_LIMIT
            )
        except Exception:
            rows = []
        if not isinstance(rows, list):
            rows = []
        rows = _dedupe_transcript_rows(rows)

        # 消息 ID 检索：q 命中 event_id / meta.message_id / 文本时记录会话内匹配项
        q = str(request.query_params.get("q") or "").strip().lower()
        sessions: dict[str, dict] = {}
        for row in rows:
            if not isinstance(row, dict):
                continue
            key = str(row.get("session_key") or "")
            if not key:
                continue
            bot = _row_bot(row)
            skey = key + ("#" + bot if bot else "")
            ts = float(row.get("ts") or 0.0)
            entry = sessions.get(skey)
            if entry is None:
                entry = {
                    "session_key": key,
                    "bot": bot,
                    "count": 0,
                    "last_ts": 0.0,
                    "last_text": "",
                    "last_role": "",
                    "matches": [],
                }
                sessions[skey] = entry
            entry["count"] += 1
            if ts >= entry["last_ts"]:
                entry["last_ts"] = ts
                entry["last_text"] = str(row.get("text") or "")
                entry["last_role"] = str(row.get("role") or "")
            if q:
                meta = self._parse_row_meta(row.get("meta"))
                message_id = str(meta.get("message_id") or "")
                hay = " ".join(
                    [
                        str(row.get("event_id") or ""),
                        message_id,
                        str(row.get("text") or ""),
                    ]
                ).lower()
                if q in hay and len(entry["matches"]) < 20:
                    entry["matches"].append(
                        {
                            "event_id": str(row.get("event_id") or ""),
                            "message_id": message_id,
                            "ts": ts,
                            "preview": self._summarize(
                                _transcript_media_placeholder(str(row.get("text") or ""))
                            ),
                        }
                    )

        result = []
        for skey, entry in sessions.items():
            info = self._split_session_key(entry["session_key"])
            info["session_key"] = skey
            info["bot"] = entry["bot"]
            info.update(
                {
                    "count": entry["count"],
                    "last_ts": entry["last_ts"],
                    "summary": self._summarize(
                        _transcript_media_placeholder(entry["last_text"])
                    ),
                    "last_role": entry["last_role"],
                }
            )
            if q:
                info["matches"] = entry["matches"]
            result.append(info)
        result.sort(key=lambda s: s["last_ts"], reverse=True)
        return JSONResponse(
            {"supported": True, "hours": hours, "sessions": result}
        )

    async def _api_transcript_messages(self, request: Request) -> JSONResponse:
        """查询单会话近期消息（时间升序，含 role / text / ts / event_id / sender / meta）"""
        tr = self._get_transcript()
        if tr is None:
            return JSONResponse({"supported": False})
        session = str(request.query_params.get("session", "") or "").strip()
        if not session:
            return JSONResponse({"error": "session is required"}, status_code=400)
        try:
            n = int(request.query_params.get("n", "") or _TRANSCRIPT_DEFAULT_N)
        except ValueError:
            n = _TRANSCRIPT_DEFAULT_N
        n = max(1, min(n, _TRANSCRIPT_MAX_N))
        requested = session
        bot = ""
        if "#" in session:
            session, bot = session.split("#", 1)
        fetch_n = n if not bot else min(_TRANSCRIPT_MAX_N, n * 3)
        try:
            messages = await self._call_transcript(tr.get, session, fetch_n)
        except Exception:
            messages = []
        if not isinstance(messages, list):
            messages = []
        messages = _dedupe_transcript_rows(messages)
        if bot:
            # 同一 message_id 被多个 bot 收到时，附带投递方清单
            by_mid: dict = {}
            for m in messages:
                mid = str(self._parse_row_meta(m.get("meta")).get("message_id") or "")
                if mid:
                    by_mid.setdefault(mid, set()).add(_row_bot(m))
            picked = []
            for m in messages:
                if _row_bot(m) != bot:
                    continue
                mid = str(self._parse_row_meta(m.get("meta")).get("message_id") or "")
                bots = sorted(b for b in (by_mid.get(mid) or set()) if b)
                if len(bots) > 1:
                    item = dict(m)
                    item["received_by"] = bots
                    picked.append(item)
                else:
                    picked.append(m)
            messages = picked[-n:]
        return JSONResponse(
            {
                "supported": True,
                "session": requested,
                "n": n,
                "messages": _CoreHelpers._json_safe(messages),
            }
        )

    async def _api_transcript_trace(self, request: Request) -> JSONResponse:
        """按链路 ID（trace_id / event_id）查询出站记录"""
        tr = self._get_transcript()
        if tr is None:
            return JSONResponse({"supported": False})
        trace_id = str(request.query_params.get("trace_id", "") or "").strip()
        if not trace_id:
            return JSONResponse({"error": "trace_id is required"}, status_code=400)
        try:
            messages = await self._call_transcript(tr.get_by_trace, trace_id, _TRANSCRIPT_DEFAULT_N)
        except Exception:
            messages = []
        if not isinstance(messages, list):
            messages = []
        messages = [m for m in messages if isinstance(m, dict)]
        return JSONResponse(
            {
                "supported": True,
                "trace_id": trace_id,
                "messages": _CoreHelpers._json_safe(messages),
            }
        )

    async def _api_transcript_clear(self, request: Request) -> JSONResponse:
        """清空指定会话的收件箱（记审计 transcript_clear）"""
        tr = self._get_transcript()
        if tr is None:
            return JSONResponse({"error": "transcript not supported"}, status_code=501)
        try:
            body = await request.json()
        except Exception:
            body = {}
        session = str((body or {}).get("session", "") or "").strip()
        if not session:
            return JSONResponse({"error": "session is required"}, status_code=400)
        try:
            removed = await self._call_transcript(tr.clear, session)
        except Exception:
            removed = 0
        self._add_audit_log("transcript_clear", f"{session} removed={removed}", request)
        return JSONResponse({"success": True, "removed": int(removed or 0)})

    async def _api_transcript_retention(self, request: Request) -> JSONResponse:
        """查询当前生效的保留策略"""
        tr = self._get_transcript()
        if tr is None:
            return JSONResponse({"supported": False})
        try:
            retention = await self._call_transcript(tr.get_retention)
        except Exception:
            retention = {}
        if not isinstance(retention, dict):
            retention = {}
        return JSONResponse({"supported": True, "retention": retention})

    async def _api_transcript_retention_set(self, request: Request) -> JSONResponse:
        """
        运行时覆盖保留策略（记审计 transcript_retention）

        覆盖仅驻内存、重启后恢复配置值；``reset=true`` 时清除全部运行时覆盖。
        """
        tr = self._get_transcript()
        if tr is None:
            return JSONResponse({"error": "transcript not supported"}, status_code=501)
        try:
            body = await request.json()
        except Exception:
            return JSONResponse({"error": "invalid_body"}, status_code=400)
        body = body if isinstance(body, dict) else {}

        if body.get("reset"):
            try:
                await self._call_transcript(tr.reset_retention)
            except Exception as e:
                return JSONResponse({"error": str(e)}, status_code=400)
            self._add_audit_log("transcript_retention", "reset", request)
            return JSONResponse({"success": True, "reset": True})

        payload: dict = {}
        if "max_per_session" in body and body.get("max_per_session") is not None:
            try:
                payload["max_per_session"] = int(body["max_per_session"])
            except (TypeError, ValueError):
                return JSONResponse({"error": "max_per_session must be int"}, status_code=400)
        if "ttl_hours" in body and body.get("ttl_hours") is not None:
            try:
                payload["ttl_hours"] = float(body["ttl_hours"])
            except (TypeError, ValueError):
                return JSONResponse({"error": "ttl_hours must be number"}, status_code=400)
        if not payload:
            return JSONResponse({"error": "max_per_session or ttl_hours is required"}, status_code=400)
        try:
            await self._call_transcript(tr.set_retention, **payload)
        except ValueError as e:
            return JSONResponse({"error": str(e)}, status_code=400)
        except Exception as e:
            return JSONResponse({"error": str(e)}, status_code=500)
        try:
            retention = await self._call_transcript(tr.get_retention)
        except Exception:
            retention = {}
        self._add_audit_log(
            "transcript_retention",
            " ".join(f"{k}={v}" for k, v in sorted(payload.items())),
            request,
        )
        return JSONResponse(
            {"success": True, "retention": retention if isinstance(retention, dict) else {}}
        )
