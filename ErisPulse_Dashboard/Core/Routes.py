"""RoutesMixin：全部路由注册 / 注销、认证中间件与 WebSocket 通道"""

import asyncio

from fastapi import Request, WebSocket, WebSocketDisconnect
from fastapi.responses import HTMLResponse, JSONResponse, Response


class RoutesMixin:
    """路由注册 / 注销（含认证中间件）与 WebSocket 实时通道。"""


    def _register_routes(self):
        r = self.sdk.router
        mn = "Dashboard"

        from pathlib import Path

        static_dir = Path(__file__).parent.parent / "static"

        # 静态文件内存缓存：(mtime, size) → 字节。命中免读盘，
        # 文件变更自动失效；事件循环内不再做同步文件 IO
        _file_cache: dict[str, tuple[float, int, bytes]] = {}

        def _read_cached(file_path: Path) -> bytes:
            key = str(file_path)
            try:
                st = file_path.stat()
            except OSError:
                _file_cache.pop(key, None)
                raise
            hit = _file_cache.get(key)
            if hit and hit[0] == st.st_mtime and hit[1] == st.st_size:
                return hit[2]
            data = file_path.read_bytes()
            _file_cache[key] = (st.st_mtime, st.st_size, data)
            if len(_file_cache) > 256:
                _file_cache.clear()
            return data

        # 根路径 - HTML（入口文档不缓存
        async def _html(request: Request) -> HTMLResponse:
            html_path = static_dir / "dash.html"
            return HTMLResponse(
                _read_cached(html_path).decode("utf-8"),
                headers={"Cache-Control": "no-cache"},
            )

        # CSS 文件
        async def _css(request: Request):
            from fastapi.responses import Response

            css_path = static_dir / "dash.css"
            return Response(
                content=_read_cached(css_path).decode("utf-8"), media_type="text/css"
            )

        async def _js(request: Request):
            from fastapi.responses import Response

            js_path = static_dir / "dash.js"
            if js_path.exists():
                return Response(
                    content=_read_cached(js_path).decode("utf-8"),
                    media_type="application/javascript",
                )
            return JSONResponse({"error": "File not found"}, status_code=404)

        r.register_http_route(mn, "/", handler=_html, methods=["GET"])
        r.register_http_route(mn, "/static/dash.css", handler=_css, methods=["GET"])
        r.register_http_route(mn, "/static/dash.js", handler=_js, methods=["GET"])

        import mimetypes as _mimetypes

        def _static_headers(request: Request, file_path: Path) -> dict:
            """静态缓存策略：带 ?v= 指纹 → 一年 immutable；否则 no-cache + Last-Modified 304。"""
            if request.query_params.get("v"):
                return {"Cache-Control": "public, max-age=31536000, immutable"}
            mtime = file_path.stat().st_mtime
            return {
                "Cache-Control": "no-cache",
                "Last-Modified": _emailquote(mtime),
            }

        def _emailquote(mtime: float) -> str:
            from email.utils import formatdate

            return formatdate(mtime, usegmt=True)

        def _not_modified(request: Request, file_path: Path) -> bool:
            """If-Modified-Since 命中文件 mtime（秒级）即 304。"""
            ims = request.headers.get("if-modified-since")
            if not ims:
                return False
            try:
                from email.utils import parsedate_to_datetime

                since = parsedate_to_datetime(ims).timestamp()
                return int(file_path.stat().st_mtime) <= int(since)
            except Exception:
                return False

        async def _static_res(request: Request):
            subpath = request.path_params.get("path", "")
            file_path = static_dir / "res" / subpath
            if file_path.exists() and file_path.is_file() and ".." not in subpath:
                if _not_modified(request, file_path):
                    return Response(status_code=304)
                ct, _ = _mimetypes.guess_type(str(file_path))
                # Python 3.10 的 mimetypes 不认识 .webp（看板娘动图），兜底成图片类型
                if not ct and file_path.suffix.lower() == ".webp":
                    ct = "image/webp"
                return Response(
                    content=_read_cached(file_path),
                    media_type=ct or "application/octet-stream",
                    headers=_static_headers(request, file_path),
                )
            return JSONResponse({"error": "Not found"}, status_code=404)

        r.register_http_route(
            mn, "/static/res/{path:path}", handler=_static_res, methods=["GET"]
        )

        # 通用静态资源
        async def _static_any(request: Request):
            subpath = request.path_params.get("path", "")
            file_path = static_dir / subpath
            try:
                resolved = file_path.resolve()
                if (
                    file_path.exists()
                    and file_path.is_file()
                    and str(resolved).startswith(str(static_dir.resolve()))
                ):
                    if _not_modified(request, file_path):
                        return Response(status_code=304)
                    ct, _ = _mimetypes.guess_type(str(file_path))
                    return Response(
                        content=_read_cached(file_path),
                        media_type=ct or "application/octet-stream",
                        headers=_static_headers(request, file_path),
                    )
            except Exception:
                pass
            return JSONResponse({"error": "Not found"}, status_code=404)

        r.register_http_route(
            mn, "/static/{path:path}", handler=_static_any, methods=["GET"]
        )

        # API 路由保持不变

        # 认证中间件：统一校验 /Dashboard/api/* 的 token（公开端点放行）
        async def _auth_middleware(request: Request):
            """
            统一校验 /Dashboard/api/* 请求的 token（公开端点放行）。

            {!--< internal-use >!--}
            返回 JSONResponse 时短路请求；返回 request 则继续执行 handler。
            """
            p = str(request.url.path)
            if p in (
                "/Dashboard/api/auth",
                "/Dashboard/api/auth/status",
                "/Dashboard/api/adapter-logos",
            ):
                return request
            # viewer 登录走公开端点校验（成功后仅只读）
            token = self._get_token_from_request(request)
            ok, role, _key_id, key_pages = self._resolve_access(token)
            if not ok:
                return JSONResponse({"error": "Unauthorized"}, status_code=401)
            # viewer 只读：非 GET 一律 403（kiosk/触屏墙场景）
            if role != "admin" and request.method not in ("GET", "HEAD", "OPTIONS"):
                return JSONResponse({"error": "Forbidden"}, status_code=403)
            # viewer 页面白名单：GET 须命中白名单页面的 API 前缀
            if role != "admin" and key_pages:
                rel = str(request.url.path).replace("/Dashboard", "", 1)
                if not self._page_allowed(key_pages, rel):
                    return JSONResponse({"error": "Forbidden"}, status_code=403)
            return request

        r.middleware("/Dashboard/api/*")(_auth_middleware)

        r.register_http_route(mn, "/api/auth", handler=self._api_auth, methods=["POST"])
        r.register_http_route(
            mn, "/api/auth/status", handler=self._api_auth_status, methods=["GET"]
        )
        r.register_http_route(
            mn, "/api/status", handler=self._api_status, methods=["GET"]
        )
        r.register_http_route(
            mn, "/api/system", handler=self._api_system, methods=["GET"]
        )
        r.register_http_route(
            mn, "/api/adapter-logos", handler=self._api_adapter_logos, methods=["GET"]
        )
        r.register_http_route(
            mn,
            "/api/dashboard/sections",
            handler=self._api_dashboard_sections,
            methods=["GET"],
        )
        r.register_http_route(
            mn, "/api/adapters", handler=self._api_adapters, methods=["GET"]
        )
        r.register_http_route(
            mn,
            "/api/master/candidates",
            handler=self._api_master_candidates,
            methods=["GET"],
        )
        r.register_http_route(
            mn, "/api/modules", handler=self._api_modules, methods=["GET"]
        )
        r.register_http_route(
            mn,
            "/api/modules/action",
            handler=self._api_modules_action,
            methods=["POST"],
        )
        r.register_http_route(
            mn, "/api/ownership", handler=self._api_ownership, methods=["GET"]
        )
        r.register_http_route(
            mn,
            "/api/modules/{name}/commands",
            handler=self._api_module_commands,
            methods=["GET"],
        )
        r.register_http_route(
            mn,
            "/api/modules/{name}/shadow",
            handler=self._api_module_shadow,
            methods=["POST"],
        )
        r.register_http_route(
            mn,
            "/api/modules/{name}/shadow/upload",
            handler=self._api_module_shadow_upload,
            methods=["POST"],
        )
        r.register_http_route(
            mn,
            "/api/modules/{name}/shadow/diff",
            handler=self._api_module_shadow_diff,
            methods=["GET"],
        )
        r.register_http_route(
            mn,
            "/api/module/{name}/config",
            handler=self._api_module_config_get,
            methods=["GET"],
        )
        r.register_http_route(
            mn,
            "/api/module/{name}/config",
            handler=self._api_module_config_set,
            methods=["PUT"],
        )
        r.register_http_route(mn, "/api/bots", handler=self._api_bots, methods=["GET"])
        r.register_http_route(
            mn, "/api/events", handler=self._api_events, methods=["GET"]
        )
        r.register_http_route(
            mn, "/api/events/clear", handler=self._api_events_clear, methods=["POST"]
        )

        # 会话收件箱（transcript）相关 API
        r.register_http_route(
            mn, "/api/transcript/info", handler=self._api_transcript_info, methods=["GET"]
        )
        r.register_http_route(
            mn,
            "/api/transcript/sessions",
            handler=self._api_transcript_sessions,
            methods=["GET"],
        )
        r.register_http_route(
            mn, "/api/transcript", handler=self._api_transcript_messages, methods=["GET"]
        )
        r.register_http_route(
            mn,
            "/api/transcript/trace",
            handler=self._api_transcript_trace,
            methods=["GET"],
        )
        r.register_http_route(
            mn,
            "/api/transcript/clear",
            handler=self._api_transcript_clear,
            methods=["POST"],
        )
        r.register_http_route(
            mn,
            "/api/transcript/retention",
            handler=self._api_transcript_retention,
            methods=["GET"],
        )
        r.register_http_route(
            mn,
            "/api/transcript/names",
            handler=self._api_transcript_names,
            methods=["GET"],
        )
        r.register_http_route(
            mn,
            "/api/transcript/retention",
            handler=self._api_transcript_retention_set,
            methods=["PUT"],
        )
        r.register_http_route(
            mn,
            "/api/dsl/capabilities",
            handler=self._api_dsl_capabilities,
            methods=["GET"],
        )
        r.register_http_route(
            mn, "/api/dsl/upload", handler=self._api_dsl_upload, methods=["POST"]
        )
        r.register_http_route(
            mn, "/api/dsl/file", handler=self._api_dsl_file, methods=["GET"]
        )
        r.register_http_route(
            mn, "/api/dsl/send", handler=self._api_dsl_send, methods=["POST"]
        )
        r.register_http_route(
            mn, "/api/dsl/api", handler=self._api_dsl_api, methods=["POST"]
        )
        r.register_http_route(
            mn, "/api/config", handler=self._api_config, methods=["GET"]
        )
        r.register_http_route(
            mn, "/api/config", handler=self._api_config_update, methods=["PUT"]
        )
        # 驱动注册表（类目分组）与外部 CLI 命令只读清单
        r.register_http_route(
            mn, "/api/drivers/config", handler=self._api_drivers_config_set, methods=["PUT"]
        )
        r.register_http_route(
            mn, "/api/drivers", handler=self._api_drivers, methods=["GET"]
        )
        r.register_http_route(
            mn, "/api/cli/commands", handler=self._api_cli_commands, methods=["GET"]
        )
        r.register_http_route(
            mn, "/api/appearance", handler=self._api_appearance, methods=["GET"]
        )
        r.register_http_route(
            mn,
            "/api/appearance/uploads",
            handler=self._api_appearance_uploads,
            methods=["GET"],
        )
        r.register_http_route(
            mn,
            "/api/appearance/upload/delete",
            handler=self._api_appearance_upload_delete,
            methods=["POST"],
        )
        r.register_http_route(
            mn, "/api/appearance", handler=self._api_appearance_update, methods=["PUT"]
        )
        r.register_http_route(
            mn, "/api/i18n/language", handler=self._api_i18n_sync, methods=["POST"]
        )
        r.register_http_route(
            mn,
            "/api/i18n/language",
            handler=self._api_i18n_language_get,
            methods=["GET"],
        )
        r.register_http_route(
            mn,
            "/api/fonts/upload",
            handler=self._api_fonts_upload,
            methods=["POST"],
        )
        r.register_http_route(
            mn,
            "/api/fonts/delete",
            handler=self._api_fonts_delete,
            methods=["POST"],
        )
        r.register_http_route(
            mn,
            "/api/appearance/upload",
            handler=self._api_appearance_upload,
            methods=["GET", "POST"],
        )
        r.register_http_route(
            mn, "/api/storage", handler=self._api_storage, methods=["GET"]
        )
        r.register_http_route(
            mn, "/api/storage", handler=self._api_storage_set, methods=["POST"]
        )
        r.register_http_route(
            mn,
            "/api/storage/delete",
            handler=self._api_storage_delete,
            methods=["POST"],
        )
        # 存储表浏览器（具体路径须在参数化路径 /api/storage/table 之前注册）
        r.register_http_route(
            mn,
            "/api/storage/tables",
            handler=self._api_storage_tables,
            methods=["GET"],
        )
        r.register_http_route(
            mn,
            "/api/storage/table/clear",
            handler=self._api_storage_table_clear,
            methods=["POST"],
        )
        r.register_http_route(
            mn,
            "/api/storage/table",
            handler=self._api_storage_table,
            methods=["GET"],
        )
        r.register_http_route(
            mn, "/api/store/remote", handler=self._api_store_remote, methods=["GET"]
        )
        r.register_http_route(
            mn, "/api/store/install", handler=self._api_store_install, methods=["POST"]
        )
        r.register_http_route(
            mn, "/api/store/upload", handler=self._api_store_upload, methods=["POST"]
        )
        r.register_http_route(
            mn,
            "/api/store/upload/install",
            handler=self._api_store_upload_install,
            methods=["POST"],
        )
        r.register_http_route(
            mn,
            "/api/store/install/status",
            handler=self._api_store_install_status,
            methods=["GET"],
        )
        r.register_http_route(
            mn,
            "/api/store/package/detail",
            handler=self._api_package_detail,
            methods=["GET"],
        )

        r.register_http_route(
            mn, "/api/packages", handler=self._api_packages, methods=["GET"]
        )
        r.register_http_route(
            mn,
            "/api/packages/updates",
            handler=self._api_packages_updates,
            methods=["GET"],
        )
        r.register_http_route(
            mn,
            "/api/packages/upgrade",
            handler=self._api_packages_upgrade,
            methods=["POST"],
        )
        r.register_http_route(
            mn,
            "/api/packages/install",
            handler=self._api_packages_install,
            methods=["POST"],
        )
        r.register_http_route(
            mn,
            "/api/packages/git",
            handler=self._api_packages_git,
            methods=["GET"],
        )
        r.register_http_route(
            mn,
            "/api/packages/git-remove",
            handler=self._api_packages_git_remove,
            methods=["POST"],
        )
        r.register_http_route(
            mn,
            "/api/packages/git-upgrade",
            handler=self._api_packages_git_upgrade,
            methods=["POST"],
        )
        r.register_http_route(
            mn,
            "/api/packages/git-auto",
            handler=self._api_packages_git_auto,
            methods=["GET"],
        )
        r.register_http_route(
            mn,
            "/api/packages/git-auto",
            handler=self._api_packages_git_auto_set,
            methods=["POST"],
        )
        r.register_http_route(
            mn,
            "/api/packages/uninstall",
            handler=self._api_packages_uninstall,
            methods=["POST"],
        )
        r.register_http_route(
            mn,
            "/api/framework/schema",
            handler=self._api_framework_schema,
            methods=["GET"],
        )
        r.register_http_route(
            mn,
            "/api/framework/versions",
            handler=self._api_framework_versions,
            methods=["GET"],
        )
        r.register_http_route(
            mn,
            "/api/framework/update",
            handler=self._api_framework_update,
            methods=["POST"],
        )
        r.register_http_route(
            mn, "/api/restart", handler=self._api_restart, methods=["POST"]
        )

        r.register_http_route(
            mn,
            "/api/security/token/regenerate",
            handler=self._api_token_regenerate,
            methods=["POST"],
        )

        # 多密钥体系（Dashboard.keys；写入操作 handler 内要求 admin）
        r.register_http_route(
            mn,
            "/api/security/pages",
            handler=self._api_security_pages,
            methods=["GET"],
        )
        r.register_http_route(
            mn, "/api/security/keys", handler=self._api_keys_list, methods=["GET"]
        )
        r.register_http_route(
            mn, "/api/security/keys", handler=self._api_keys_create, methods=["POST"]
        )
        r.register_http_route(
            mn,
            "/api/security/keys/{id}",
            handler=self._api_keys_update,
            methods=["PUT"],
        )
        r.register_http_route(
            mn,
            "/api/security/keys/{id}",
            handler=self._api_keys_delete,
            methods=["DELETE"],
        )
        r.register_http_route(
            mn,
            "/api/security/keys/{id}/regenerate",
            handler=self._api_keys_regenerate,
            methods=["POST"],
        )

        # 事件构建器相关 API
        r.register_http_route(
            mn,
            "/api/builder/validate",
            handler=self._api_builder_validate,
            methods=["POST"],
        )
        r.register_http_route(
            mn,
            "/api/builder/submit",
            handler=self._api_builder_submit,
            methods=["POST"],
        )
        r.register_http_route(
            mn,
            "/api/builder/segments",
            handler=self._api_builder_segments,
            methods=["GET"],
        )

        # 配置源码相关 API
        r.register_http_route(
            mn,
            "/api/config/source",
            handler=self._api_config_source,
            methods=["GET", "POST"],
        )
        r.register_http_route(
            mn,
            "/api/config/delete",
            handler=self._api_config_delete,
            methods=["POST"],
        )
        r.register_http_route(
            mn,
            "/api/capabilities",
            handler=self._api_capabilities,
            methods=["GET"],
        )
        r.register_http_route(
            mn,
            "/api/diagnostics",
            handler=self._api_diagnostics,
            methods=["GET"],
        )

        # 日志相关 API
        r.register_http_route(mn, "/api/logs", handler=self._api_logs, methods=["GET"])
        r.register_http_route(
            mn, "/api/logs/clear", handler=self._api_logs_clear, methods=["POST"]
        )
        r.register_http_route(
            mn, "/api/logs/export", handler=self._api_logs_export, methods=["GET"]
        )

        # 生命周期相关 API
        r.register_http_route(
            mn, "/api/lifecycle", handler=self._api_lifecycle, methods=["GET"]
        )
        r.register_http_route(
            mn,
            "/api/lifecycle/clear",
            handler=self._api_lifecycle_clear,
            methods=["POST"],
        )

        # 性能监控相关 API
        r.register_http_route(
            mn, "/api/performance", handler=self._api_performance, methods=["GET"]
        )

        # API 路由列表相关 API
        r.register_http_route(
            mn, "/api/routes", handler=self._api_routes, methods=["GET"]
        )

        # 健康聚合 API（核心组件状态，进程内直接组装）
        r.register_http_route(
            mn, "/api/health", handler=self._api_health, methods=["GET"]
        )

        # 连接注册表面板 API（具体路径 /api/connections/close 无参数化冲突）
        r.register_http_route(
            mn, "/api/connections", handler=self._api_connections, methods=["GET"]
        )
        r.register_http_route(
            mn,
            "/api/connections/close",
            handler=self._api_connections_close,
            methods=["POST"],
        )

        # 消息统计相关 API
        r.register_http_route(
            mn, "/api/message-stats", handler=self._api_message_stats, methods=["GET"]
        )

        r.register_http_route(
            mn, "/api/audit", handler=self._api_audit, methods=["GET"]
        )
        r.register_http_route(
            mn, "/api/audit/clear", handler=self._api_audit_clear, methods=["POST"]
        )
        r.register_http_route(
            mn, "/api/backup/export", handler=self._api_backup_export, methods=["GET"]
        )
        r.register_http_route(
            mn, "/api/backup/import", handler=self._api_backup_import, methods=["POST"]
        )
        r.register_http_route(
            mn, "/api/backup/auto", handler=self._api_backup_auto, methods=["GET"]
        )
        r.register_http_route(
            mn, "/api/backup/auto", handler=self._api_backup_auto_set, methods=["POST"]
        )
        r.register_http_route(
            mn, "/api/backup/auto/run", handler=self._api_backup_auto_run, methods=["POST"]
        )
        r.register_http_route(
            mn, "/api/backup/auto/file", handler=self._api_backup_auto_file, methods=["GET"]
        )
        r.register_http_route(
            mn, "/api/backup/auto/delete", handler=self._api_backup_auto_delete, methods=["POST"]
        )

        r.register_http_route(
            mn, "/api/files/browse", handler=self._api_files_browse, methods=["GET"]
        )
        r.register_http_route(
            mn, "/api/files/read", handler=self._api_files_read, methods=["GET"]
        )
        r.register_http_route(
            mn, "/api/files/write", handler=self._api_files_write, methods=["PUT"]
        )
        r.register_http_route(
            mn, "/api/files/upload", handler=self._api_files_upload, methods=["POST"]
        )
        r.register_http_route(
            mn, "/api/files/download", handler=self._api_files_download, methods=["GET"]
        )
        r.register_http_route(
            mn, "/api/files/mkdir", handler=self._api_files_mkdir, methods=["POST"]
        )
        r.register_http_route(
            mn, "/api/files/delete", handler=self._api_files_delete, methods=["POST"]
        )
        r.register_http_route(
            mn, "/api/files/rename", handler=self._api_files_rename, methods=["POST"]
        )
        r.register_http_route(
            mn, "/api/files/copy", handler=self._api_files_copy, methods=["POST"]
        )
        r.register_http_route(
            mn, "/api/files/chmod", handler=self._api_files_chmod, methods=["POST"]
        )
        r.register_http_route(
            mn, "/api/files/stat", handler=self._api_files_stat, methods=["GET"]
        )
        r.register_http_route(
            mn, "/api/files/search", handler=self._api_files_search, methods=["GET"]
        )
        r.register_http_route(
            mn,
            "/api/files/compress",
            handler=self._api_files_compress,
            methods=["POST"],
        )
        r.register_http_route(
            mn,
            "/api/files/decompress",
            handler=self._api_files_decompress,
            methods=["POST"],
        )

        r.register_http_route(
            mn, "/api/commands", handler=self._api_commands, methods=["GET"]
        )
        # 具体路径必须在参数化路径之前注册，否则会被 {name} 匹配
        r.register_http_route(
            mn,
            "/api/commands/settings",
            handler=self._api_command_settings_update,
            methods=["PUT"],
        )
        r.register_http_route(
            mn,
            "/api/commands/{name}",
            handler=self._api_command_update,
            methods=["PUT"],
        )
        r.register_http_route(
            mn, "/api/master", handler=self._api_master_get, methods=["GET"]
        )
        r.register_http_route(
            mn, "/api/master", handler=self._api_master_update, methods=["PUT"]
        )

        # 作用域（scope）相关 API
        r.register_http_route(
            mn, "/api/scope", handler=self._api_scope_get, methods=["GET"]
        )
        r.register_http_route(
            mn, "/api/scope/settings", handler=self._api_scope_settings, methods=["PUT"]
        )
        r.register_http_route(
            mn, "/api/scope/module", handler=self._api_scope_module, methods=["POST"]
        )
        r.register_http_route(
            mn, "/api/scope/module", handler=self._api_scope_module, methods=["DELETE"]
        )
        r.register_http_route(
            mn, "/api/scope/identity", handler=self._api_scope_identity, methods=["POST"]
        )
        r.register_http_route(
            mn,
            "/api/scope/identity",
            handler=self._api_scope_identity,
            methods=["DELETE"],
        )
        r.register_http_route(
            mn, "/api/scope/action", handler=self._api_scope_action, methods=["POST"]
        )
        r.register_http_route(
            mn, "/api/scope/action", handler=self._api_scope_action, methods=["DELETE"]
        )
        r.register_http_route(
            mn, "/api/scope/test", handler=self._api_scope_test, methods=["POST"]
        )
        r.register_http_route(
            mn,
            "/api/scope/stats/reset",
            handler=self._api_scope_stats_reset,
            methods=["POST"],
        )
        r.register_http_route(
            mn,
            "/api/scope/runtime/cleanup",
            handler=self._api_scope_runtime_cleanup,
            methods=["POST"],
        )
        r.register_http_route(
            mn, "/api/scope/export", handler=self._api_scope_export, methods=["GET"]
        )
        r.register_http_route(
            mn, "/api/scope/import", handler=self._api_scope_import, methods=["POST"]
        )

        # 拓扑树 API
        r.register_http_route(
            mn, "/api/topology", handler=self._api_topology, methods=["GET"]
        )

        r.register_http_route(
            mn, "/api/views", handler=self._api_views, methods=["GET"]
        )

        # 集群管理 API
        r.register_http_route(
            mn,
            "/api/cluster/nodes",
            handler=self._api_cluster_nodes_list,
            methods=["GET"],
        )
        r.register_http_route(
            mn,
            "/api/cluster/nodes",
            handler=self._api_cluster_nodes_add,
            methods=["POST"],
        )
        r.register_http_route(
            mn,
            "/api/cluster/nodes/{node_id}",
            handler=self._api_cluster_nodes_update,
            methods=["PUT"],
        )
        r.register_http_route(
            mn,
            "/api/cluster/nodes/{node_id}",
            handler=self._api_cluster_nodes_delete,
            methods=["DELETE"],
        )
        r.register_http_route(
            mn,
            "/api/cluster/nodes/{node_id}/ping",
            handler=self._api_cluster_ping,
            methods=["POST"],
        )
        r.register_http_route(
            mn,
            "/api/cluster/nodes/{node_id}/probe",
            handler=self._api_cluster_probe,
            methods=["POST"],
        )
        r.register_http_route(
            mn,
            "/api/cluster/nodes/{node_id}/status",
            handler=self._api_cluster_node_status,
            methods=["GET"],
        )
        r.register_http_route(
            mn,
            "/api/cluster/proxy/{node_id}/{path:path}",
            handler=self._api_cluster_proxy,
            methods=["GET", "POST", "PUT", "DELETE"],
        )
        r.register_http_route(
            mn,
            "/api/cluster/overview",
            handler=self._api_cluster_overview,
            methods=["GET"],
        )
        r.register_http_route(
            mn,
            "/api/cluster/sync/events",
            handler=self._api_cluster_sync_events,
            methods=["POST"],
        )

        r.register_http_route(
            mn,
            "/api/adapter/{platform}/config",
            handler=self._api_adapter_config_get,
            methods=["GET"],
        )
        r.register_http_route(
            mn,
            "/api/adapter/{platform}/config",
            handler=self._api_adapter_config_set,
            methods=["PUT"],
        )
        r.register_http_route(
            mn,
            "/api/adapter/{platform}/connection",
            handler=self._api_adapter_connection,
            methods=["GET"],
        )
        r.register_http_route(
            mn,
            "/api/adapter/{platform}/accounts",
            handler=self._api_adapter_accounts_get,
            methods=["GET"],
        )
        r.register_http_route(
            mn,
            "/api/adapter/{platform}/accounts",
            handler=self._api_adapter_accounts_set,
            methods=["PUT"],
        )
        r.register_http_route(
            mn,
            "/api/adapter/{platform}/accounts/add",
            handler=self._api_adapter_accounts_add,
            methods=["POST"],
        )
        r.register_http_route(
            mn,
            "/api/adapter/{platform}/accounts/{name}",
            handler=self._api_adapter_accounts_delete,
            methods=["DELETE"],
        )

        r.register_websocket(mn, "/ws", handler=self._ws_handler)

    def _unregister_routes(self):
        """
        从路由管理器自省实际注册内容并注销，避免注册/注销列表漂移。

        {!--< internal-use >!--}
        在模块卸载/热重载时调用，确保所有 Dashboard 路由被正确清理。
        不依赖硬编码路径清单，注册与注销永远一致。
        """
        r = self.sdk.router
        mn = "Dashboard"

        # 优先公开 API 一次性注销整个命名空间，旧 SDK 回退私有字典内省
        unregister_all = getattr(r, "unregister_all_by_namespace", None)
        if unregister_all is not None:
            try:
                unregister_all(mn)
                return
            except Exception:
                pass

        http_routes_dict = getattr(r, "_http_routes", None)
        if isinstance(http_routes_dict, dict):
            paths = http_routes_dict.get(mn, {})
            for full_path in list(paths.keys()):
                rel = full_path.replace("/" + mn, "", 1) or "/"
                try:
                    r.unregister_http_route(mn, rel)
                except Exception:
                    pass

        ws_routes_dict = getattr(r, "_websocket_routes", None)
        if isinstance(ws_routes_dict, dict):
            ws_paths = ws_routes_dict.get(mn, {})
            for ws_path in list(ws_paths.keys()):
                rel = ws_path.replace("/" + mn, "", 1) or "/ws"
                try:
                    r.unregister_websocket(mn, rel)
                except Exception:
                    pass

    def _get_token_from_request(self, request: Request) -> str | None:
        auth = request.headers.get("Authorization", "")
        if auth.startswith("Bearer "):
            return auth[7:]
        return request.query_params.get("token")

    # ════════════════ WebSocket 实时通道 ════════════════

    async def _ws_handler(self, websocket: WebSocket):
        token = websocket.query_params.get("token", "")
        # 多密钥：主令牌或任意启用密钥（viewer 也能连——WS 为只读事件流）
        ok, _role, _key_id, _pages = self._resolve_access(token)
        if not ok:
            await websocket.close(code=1008, reason="Unauthorized")
            return
        self._ws_clients.append(websocket)
        try:

            async def _heartbeat():
                while websocket in self._ws_clients:
                    await asyncio.sleep(30)
                    try:
                        await websocket.send_json({"type": "ping"})
                    except Exception:
                        break

            hb = asyncio.create_task(_heartbeat())
            try:
                while True:
                    await websocket.receive_text()
            finally:
                hb.cancel()
        except WebSocketDisconnect:
            pass
        finally:
            if websocket in self._ws_clients:
                self._ws_clients.remove(websocket)
