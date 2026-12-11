"""ApiDashboardMixin：机器人 / 事件 / 配置 / 外观 / 存储 API"""

import asyncio
import os
import secrets
from pathlib import Path

from fastapi import Request
from fastapi.responses import JSONResponse


def _event_in_session(entry: dict, session: str) -> bool:
    """
    事件条目是否属于给定会话（``platform:detail_type:target_id``）

    群/频道/子频道按 group_id 等目标字段比对，私聊按 user_id 比对；
    事件日志没有对应字段时视为不匹配（宁可漏掉也不串台）。
    """
    parts = session.split(":", 2)
    if len(parts) != 3:
        return False
    platform, detail_type, target = parts
    if str(entry.get("platform") or "") != platform:
        return False
    dt = (detail_type or "").lower()
    if dt in ("private", "user"):
        return str(entry.get("user_id") or "") == target
    if dt == "group":
        return str(entry.get("group_id") or "") == target
    if dt in ("channel", "guild", "thread"):
        # 频道类目标字段各平台命名不一，事件日志多只记 group_id；命中即算
        return target in (
            str(entry.get("group_id") or ""),
            str(entry.get("channel_id") or ""),
        )
    return str(entry.get("group_id") or "") == target


class ApiDashboardMixin:
    """机器人、事件、配置、外观与存储 API。"""


    async def _api_bots(self, request: Request) -> JSONResponse:
        all_bots = self.sdk.adapter.list_bots()
        platforms = list(all_bots.keys())
        if not platforms:
            return JSONResponse({"bots": []})

        async def _fetch_caps(p: str):
            try:
                # list_sends 如果不可用则可能在同步上下文运行；用线程池兜底
                loop = asyncio.get_running_loop()
                return p, await loop.run_in_executor(
                    None, lambda pp=p: self.sdk.adapter.list_sends(pp) or []
                )
            except Exception:
                try:
                    return p, self.sdk.adapter.list_sends(p) or []
                except Exception:
                    return p, []

        cap_results = await asyncio.gather(*[_fetch_caps(p) for p in platforms])
        capabilities_cache = dict(cap_results)

        bots = []
        for p, bs in all_bots.items():
            try:
                running = self.sdk.adapter.is_running(p)
            except Exception:
                running = False
            try:
                enabled = self.sdk.adapter.is_enabled(p)
            except Exception:
                enabled = False
            for bid, bd in bs.items():
                bots.append(
                    {
                        "platform": p,
                        "bot_id": bid,
                        "status": bd.get("status", "unknown"),
                        "last_active": bd.get("last_active", 0),
                        "info": bd.get("info", {}),
                        "capabilities": capabilities_cache.get(p, []),
                        "adapter_running": running,
                        "adapter_enabled": enabled,
                        "adapter_status": "started"
                        if running
                        else ("stopped" if enabled else "unknown"),
                    }
                )
        return JSONResponse({"bots": bots})

    async def _api_events(self, request: Request) -> JSONResponse:
        # query 参数防御：空串/非数字一律回退默认（客户端可能发送 ?limit=）
        try:
            limit = int(request.query_params.get("limit") or 50)
        except ValueError:
            limit = 50
        limit = max(1, min(limit, 500))
        et = request.query_params.get("type")
        ep = request.query_params.get("platform")
        evts = list(self._event_log)
        if et:
            evts = [e for e in evts if e["type"] == et]
        if ep:
            evts = [e for e in evts if e["platform"] == ep]
        # 会话维度（收件箱「事件」标签用）：session 形如 platform:detail_type:target
        session = str(request.query_params.get("session") or "").strip()
        if session:
            evts = [e for e in evts if _event_in_session(e, session)]
        return JSONResponse(
            {
                "events": evts[-limit:],
                "total": len(evts),
                "total_count": self._total_event_count,
            }
        )

    async def _api_events_clear(self, request: Request) -> JSONResponse:
        self._event_log.clear()
        self._total_event_count = 0
        await self._persist_events()
        self._add_audit_log("clear_events", "", request)
        await self._flush_audit()
        return JSONResponse({"success": True})

    async def _api_config(self, request: Request) -> JSONResponse:
        # 优先公开 API 全量读取，旧 SDK 回退私有 _cache
        if hasattr(self.sdk.config, "getAllConfig"):
            config = dict(self.sdk.config.getAllConfig())
        else:
            config = dict(self.sdk.config._cache)
        config.pop("Dashboard", None)
        # 内联 SSL PEM 内容脱敏（与 PUT 侧 "******" 视为未修改的约定配套）
        ep_cfg = config.get("ErisPulse")
        if isinstance(ep_cfg, dict) and isinstance(ep_cfg.get("server"), dict):
            server_sec = dict(ep_cfg["server"])
            masked = {
                k: "******"
                for k in ("ssl_cert", "ssl_key")
                if server_sec.get(k)
            }
            if masked:
                server_sec.update(masked)
                ep_copy = dict(ep_cfg)
                ep_copy["server"] = server_sec
                config["ErisPulse"] = ep_copy
        # 单独返回 Dashboard 配置（脱敏 token、移除 base64）
        dash_cfg = self.sdk.config.getConfig("Dashboard") or {}
        if isinstance(dash_cfg, dict):
            safe_dash = dict(dash_cfg)
            safe_dash.pop("token", None)
            if "appearance" in safe_dash and isinstance(safe_dash["appearance"], dict):
                safe_dash["appearance"] = self._sanitize_appearance(
                    safe_dash["appearance"]
                )
            config["Dashboard"] = safe_dash
        return JSONResponse({"config": config})

    async def _api_config_update(self, request: Request) -> JSONResponse:
        body = await request.json()
        key, value = body.get("key", ""), body.get("value")
        if not key:
            return JSONResponse({"error": "key is required"}, status_code=400)
        if value in ("******", "***"):
            # 掩码原样回传视为未修改（"******" 面板约定 / "***" SDK SECRET_REDACTED）
            self._add_audit_log("config_update", f"{key} (unchanged secret)", request)
            return JSONResponse({"success": True})
        self.sdk.config.setConfig(key, value, immediate=True)
        self._add_audit_log("config_update", key, request)
        return JSONResponse({"success": True})

    async def _api_config_delete(self, request: Request) -> JSONResponse:
        """真删除配置键（delConfig，SDK 2.9.0-dev.2+）；旧 SDK 返回不支持"""
        body = await request.json()
        key = body.get("key", "")
        if not key:
            return JSONResponse({"error": "key is required"}, status_code=400)
        del_fn = getattr(self.sdk.config, "delConfig", None)
        if del_fn is None:
            return JSONResponse(
                {"error": "sdk_unsupported", "success": False}, status_code=400
            )
        del_fn(key)
        self._add_audit_log("config_delete", key, request)
        return JSONResponse({"success": True, "deleted": True})

    async def _api_token_regenerate(self, request: Request) -> JSONResponse:
        """重新生成 Dashboard 访问令牌；旧令牌立即失效，所有已登录会话需重新登录。

        支持预览-确认流：客户端生成新令牌后经 body.token 提交应用
        （提交前旧令牌始终有效）；不传 token 则由服务端生成并立即生效。
        """
        body = {}
        try:
            body = await request.json()
        except Exception:
            body = {}
        new_token = ""
        if isinstance(body, dict):
            new_token = str(body.get("token") or "")
        if new_token:
            # 客户端提交：校验格式（token_urlsafe 兼容，长度 32-128）
            if (
                len(new_token) < 32
                or len(new_token) > 128
                or not all(c.isalnum() or c in "-_" for c in new_token)
            ):
                return JSONResponse(
                    {"error": "invalid token format"}, status_code=400
                )
        else:
            new_token = secrets.token_urlsafe(32)
        self.sdk.config.setConfig("Dashboard.token", new_token, immediate=True)
        self._token = new_token
        self._add_audit_log("token_regenerate", "", request)
        return JSONResponse({"success": True, "token": new_token})

    async def _api_fonts_upload(self, request: Request) -> JSONResponse:
        """上传自定义字体文件（ttf/otf/woff/woff2），保存后返回引用 URL"""
        import uuid as _uuid

        try:
            form = await request.form()
            file = form.get("file")
            if file is None:
                return JSONResponse({"error": "file is required"}, status_code=400)
            name = getattr(file, "filename", "") or "font"
            ext = os.path.splitext(name)[1].lower()
            if ext not in (".ttf", ".otf", ".woff", ".woff2"):
                return JSONResponse(
                    {"error": "only font files (.ttf/.otf/.woff/.woff2) are allowed"},
                    status_code=400,
                )
            data = await file.read()
            if len(data) > 15 * 1024 * 1024:
                return JSONResponse(
                    {"error": "font too large (max 15MB)"}, status_code=400
                )
            upload_dir = Path(__file__).parent.parent / "static" / "res" / "fonts_upload"
            upload_dir.mkdir(parents=True, exist_ok=True)
            filename = f"font_{_uuid.uuid4().hex}{ext}"
            (upload_dir / filename).write_bytes(data)
            url = f"/Dashboard/static/res/fonts_upload/{filename}"
            self._add_audit_log("font_upload", url, request)
            return JSONResponse({"success": True, "url": url, "name": name})
        except Exception as e:
            return JSONResponse({"error": str(e)}, status_code=500)

    async def _api_fonts_delete(self, request: Request) -> JSONResponse:
        """删除已上传的字体文件（仅限 fonts_upload 目录内）"""
        try:
            body = await request.json()
            url = body.get("url", "")
            if not url:
                return JSONResponse({"error": "url is required"}, status_code=400)
            marker = "res/fonts_upload/"
            if marker not in url:
                return JSONResponse({"error": "invalid url"}, status_code=400)
            filename = url.split(marker)[-1]
            if "/" in filename or ".." in filename or "\\" in filename:
                return JSONResponse({"error": "invalid url"}, status_code=400)
            target = Path(__file__).parent.parent / "static" / "res" / "fonts_upload" / filename
            if target.exists():
                target.unlink()
            self._add_audit_log("font_delete", url, request)
            return JSONResponse({"success": True})
        except Exception as e:
            return JSONResponse({"error": str(e)}, status_code=500)

    async def _api_i18n_sync(self, request: Request) -> JSONResponse:
        """将 Dashboard 前端语言同步到框架 i18n"""
        try:
            body = await request.json()
        except Exception:
            body = {}
        frontend_lang = str(body.get("lang", "") or "")
        # 前端语言码 → 框架语言码映射
        lang_map = {
            "zh": "zh-CN",
            "zh-CN": "zh-CN",
            "zh-TW": "zh-TW",
            "en": "en",
            "ja": "ja",
            "ru": "ru",
        }
        mapped = lang_map.get(frontend_lang, frontend_lang)
        if not mapped:
            return JSONResponse({"error": "lang is required"}, status_code=400)
        try:
            i18n = self.sdk.i18n
            supported = set(getattr(i18n, "get_supported_languages", lambda: [])() or [])
            if supported and mapped not in supported:
                return JSONResponse(
                    {"error": f"unsupported language: {mapped}"}, status_code=400
                )
        except Exception:
            pass
        # 1) 运行时切换：内存 + 全局持久化（立即生效）
        try:
            if hasattr(self.sdk.i18n, "set_language"):
                self.sdk.i18n.set_language(mapped)
        except Exception:
            pass
        # 2) 配置持久化：写入 ErisPulse.i18n.language 作为兜底，保证配置与运行态一致
        try:
            self.sdk.config.setConfig(
                "ErisPulse.i18n.language", mapped, immediate=True
            )
        except Exception:
            pass
        self._add_audit_log("i18n_sync", mapped, request)
        current = None
        try:
            if hasattr(self.sdk.i18n, "get_language"):
                current = self.sdk.i18n.get_language()
        except Exception:
            pass
        return JSONResponse({"success": True, "language": current or mapped})

    async def _api_i18n_language_get(self, request: Request) -> JSONResponse:
        """读取框架当前生效语言（供前端比对界面语言，决定是否提示同步）"""
        language = None
        try:
            if hasattr(self.sdk.i18n, "get_language"):
                language = self.sdk.i18n.get_language()
        except Exception:
            language = None
        supported = []
        try:
            if hasattr(self.sdk.i18n, "get_supported_languages"):
                supported = list(self.sdk.i18n.get_supported_languages() or [])
        except Exception:
            supported = []
        return JSONResponse({"language": language, "supported": supported})

    # ════════════════ 外观 ════════════════

    async def _api_appearance(self, request: Request) -> JSONResponse:
        appearance = self.sdk.config.getConfig("Dashboard.appearance") or {}
        appearance = self._sanitize_appearance(appearance)
        return JSONResponse({"appearance": appearance})

    async def _api_appearance_update(self, request: Request) -> JSONResponse:
        """
        主动上传全局外观：以当前请求的外观为全局外观，并广播给所有客户端。

        前端在「设置-外观」点击「上传全局」时调用；其他客户端收到
        appearance_changed 广播后自动套用该外观。
        """
        body = await request.json()
        body = self._sanitize_appearance(body)
        existing = self.sdk.config.getConfig("Dashboard.appearance") or {}
        if not isinstance(existing, dict):
            existing = {}
        merged = {**existing, **body}
        if "_global_enabled" in body:
            # 显式切换全局同步开关（True/False 均按请求值生效）
            pass
        else:
            # 主动上传外观 → 视为开启全局外观，供其他端自动套用
            merged["_global_enabled"] = True
        self.sdk.config.setConfig("Dashboard.appearance", merged)
        self._add_audit_log("appearance_update", "Dashboard.appearance", request)
        self._safe_broadcast({"type": "appearance_changed"})
        return JSONResponse({"success": True})

    @staticmethod
    def _appearance_upload_dir() -> Path:
        return Path(__file__).parent.parent / "static" / "res" / "bg_upload"

    async def _api_appearance_uploads(self, request: Request) -> JSONResponse:
        """列出用户上传的背景图（文件名 + 引用 URL）"""
        upload_dir = self._appearance_upload_dir()
        files = []
        if upload_dir.exists():
            for f in sorted(upload_dir.iterdir(), key=lambda x: x.stat().st_mtime):
                if f.is_file() and f.suffix.lower() in (".png", ".jpg", ".webp", ".gif"):
                    files.append(
                        {
                            "name": f.name,
                            "url": "/Dashboard/static/res/bg_upload/" + f.name,
                        }
                    )
        return JSONResponse({"files": files})

    async def _api_appearance_upload_delete(self, request: Request) -> JSONResponse:
        """删除已上传的背景图（仅限 bg_upload 目录内的文件，记审计）"""
        import asyncio as _asyncio

        body = await request.json()
        name = body.get("name", "")
        upload_dir = self._appearance_upload_dir()
        target = (upload_dir / name).resolve()
        if not str(target).startswith(str(upload_dir.resolve())):
            return JSONResponse({"error": "invalid name"}, status_code=400)
        if not target.exists():
            return JSONResponse({"error": "not found"}, status_code=404)
        target.unlink()
        self._add_audit_log("appearance_upload_delete", name, request)

        async def _broadcast():
            await _asyncio.sleep(0.05)
            self._safe_broadcast({"type": "appearance_changed"})

        _asyncio.get_event_loop().create_task(_broadcast())
        return JSONResponse({"success": True, "deleted": name})

    async def _api_appearance_upload(self, request: Request) -> JSONResponse:
        import uuid as _uuid

        try:
            form = await request.form()
            file = form.get("file")
            if file is None:
                return JSONResponse({"error": "file is required"}, status_code=400)
            content_type = getattr(file, "content_type", "") or ""
            if not content_type.startswith("image/"):
                return JSONResponse(
                    {"error": "only image files are allowed"}, status_code=400
                )
            ext_map = {
                "image/png": ".png",
                "image/jpeg": ".jpg",
                "image/jpg": ".jpg",
                "image/gif": ".gif",
                "image/webp": ".webp",
            }
            ext = ext_map.get(content_type, ".png")
            upload_dir = Path(__file__).parent.parent / "static" / "res" / "bg_upload"
            upload_dir.mkdir(parents=True, exist_ok=True)
            filename = f"bg_{_uuid.uuid4().hex}{ext}"
            file_path = upload_dir / filename
            data = await file.read()
            # 限制大小（5MB）
            if len(data) > 5 * 1024 * 1024:
                return JSONResponse(
                    {"error": "image too large (max 5MB)"}, status_code=400
                )
            file_path.write_bytes(data)
            url = f"/Dashboard/static/res/bg_upload/{filename}"
            self._add_audit_log("appearance_upload", url, request)
            return JSONResponse({"success": True, "url": url})
        except Exception as e:
            return JSONResponse({"error": str(e)}, status_code=500)

    def _sanitize_appearance(self, data: dict) -> dict:
        """移除外观数据中的 base64 图片，避免污染配置与响应"""
        if not isinstance(data, dict):
            return {}
        clean = dict(data)
        img = clean.get("bg_image")
        if isinstance(img, str) and img.startswith("data:"):
            clean["bg_image"] = ""
        return clean

    # ════════════════ 存储 ════════════════

    async def _api_storage(self, request: Request) -> JSONResponse:
        keys = await self.storage.aget_all_keys()
        data = {}
        for k in keys[:200]:
            data[k] = await self.storage.aget(k)
        return JSONResponse({"keys": keys, "data": data, "total": len(keys)})

    async def _api_storage_set(self, request: Request) -> JSONResponse:
        body = await request.json()
        key, value = body.get("key", ""), body.get("value")
        if not key:
            return JSONResponse({"error": "key is required"}, status_code=400)
        await self.storage.aset(key, value)
        self._add_audit_log("storage_set", key, request)
        return JSONResponse({"success": True})

    async def _api_storage_delete(self, request: Request) -> JSONResponse:
        body = await request.json()
        key = body.get("key", "")
        if not key:
            return JSONResponse({"error": "key is required"}, status_code=400)
        await self.storage.adelete(key)
        self._add_audit_log("storage_delete", key, request)
        return JSONResponse({"success": True})
