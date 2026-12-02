"""ApiStoreMixin：插件商店与包管理 API"""

import os
import re
import secrets
import shutil
import tempfile
import threading
import time
from pathlib import Path

from fastapi import Request
from fastapi.responses import JSONResponse


class ApiStoreMixin:
    """插件商店远程列表、安装上传与包管理 API。"""


    async def _api_store_remote(self, request: Request) -> JSONResponse:
        try:
            force = request.query_params.get("force", "") == "true"
            data = await self._get_pkg_manager().get_store_data(force)
            return JSONResponse(data)
        except Exception as e:
            return JSONResponse({"error": str(e), "packages": None})

    async def _api_store_install(self, request: Request) -> JSONResponse:
        body = await request.json()
        packages = body.get("packages", [])
        if not packages:
            return JSONResponse({"error": "packages required"}, status_code=400)
        force = body.get("force", False)
        index_url = body.get("index_url", "") or None
        extra_args = self._sanitize_pip_extra_args(body.get("extra_args"))
        task_id = secrets.token_urlsafe(8)
        t = threading.Thread(
            target=self._run_pip_install,
            args=(packages, task_id, force, index_url, extra_args),
            daemon=True,
        )
        t.start()
        self._add_audit_log("package_install", ", ".join(packages), request)
        self._get_pkg_manager().invalidate_caches()
        return JSONResponse({"success": True, "task_id": task_id})

    @staticmethod
    def _sanitize_pip_extra_args(raw) -> str | None:
        """自定义 pip 参数：仅接受空白分隔的单行文本，防注入换行/超长"""
        if raw is None:
            return None
        text = " ".join(str(raw).split())
        return text[:300] or None

    async def _api_store_upload(self, request: Request) -> JSONResponse:
        """上传离线包第一阶段：只保存文件并返回 token，等待用户确认后安装"""
        form = await request.form()
        file = form.get("file")
        if not file:
            return JSONResponse({"error": "file required"}, status_code=400)
        filename = file.filename or ""
        lower = filename.lower()
        if lower.endswith(".whl"):
            ext = ".whl"
        elif lower.endswith(".zip"):
            ext = ".zip"
        else:
            return JSONResponse(
                {"error": "only .whl and .zip files are supported"}, status_code=400
            )
        stem = os.path.splitext(os.path.basename(filename))[0]
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,120}", stem) or ".." in stem:
            return JSONResponse({"error": "invalid filename"}, status_code=400)
        tmp_dir = tempfile.mkdtemp(prefix="ep_upload_")
        # 暂存文件名保持上传原名（前缀加在目录上，目录名不参与安装）：
        # uv/pip 对裸路径 wheel 安装从文件名推包名并与内部 dist-info 严格比对，
        # 改文件名会直接导致安装失败（dist-info name mismatch）
        file_path = os.path.join(tmp_dir, stem + ext)
        if not Path(file_path).resolve().is_relative_to(Path(tmp_dir).resolve()):
            return JSONResponse({"error": "invalid filename"}, status_code=400)
        content = await file.read()
        Path(file_path).write_bytes(content)
        if ext == ".whl":
            file_path, stem, filename = self._canonicalize_wheel_name(file_path, stem, tmp_dir)
        token = secrets.token_urlsafe(16)
        self._purge_stale_uploads()
        self._upload_tokens[token] = {
            "path": file_path,
            "filename": filename,
            "tmp_dir": tmp_dir,
            "ts": time.time(),
        }
        return JSONResponse({"success": True, "token": token, "filename": filename})

    def _purge_stale_uploads(self, max_age: float = 3600):
        """清理超过 1 小时未安装的上传临时目录"""
        now = time.time()
        for tok in list(self._upload_tokens.keys()):
            info = self._upload_tokens[tok]
            if now - info["ts"] > max_age:
                try:
                    shutil.rmtree(info["tmp_dir"], ignore_errors=True)
                except Exception:
                    pass
                self._upload_tokens.pop(tok, None)

    async def _api_store_upload_install(self, request: Request) -> JSONResponse:
        """上传离线包第二阶段：用户点击"开始安装"后才真正启动 pip 安装"""
        body = await request.json()
        token = str(body.get("token") or "")
        info = self._upload_tokens.pop(token, None)
        if not info or not os.path.exists(info["path"]):
            return JSONResponse(
                {"error": "upload token not found, please re-upload"}, status_code=404
            )
        force = bool(body.get("force", False))
        index_url = body.get("index_url", "") or None
        extra_args = self._sanitize_pip_extra_args(body.get("extra_args"))
        task_id = secrets.token_urlsafe(8)
        t = threading.Thread(
            target=self._run_pip_install_file,
            args=(
                info["path"],
                info["filename"],
                info["tmp_dir"],
                task_id,
                force,
                index_url,
                extra_args,
            ),
            daemon=True,
        )
        t.start()
        self._add_audit_log("package_install", info["filename"], request)
        self._get_pkg_manager().invalidate_caches()
        return JSONResponse({"success": True, "task_id": task_id})

    async def _api_store_install_status(self, request: Request) -> JSONResponse:
        tid = request.query_params.get("task_id", "")
        info = self._install_tasks.get(tid)
        if not info:
            # SDK 侧「转正并持久化」任务（shadow_promote_persist）不在本地表，
            # 回退查询 SDK 的任务状态
            try:
                info = self.sdk.module.shadow_persist_status(tid)
            except Exception:
                info = None
        if not info:
            return JSONResponse({"error": "task not found"}, status_code=404)
        return JSONResponse(info)

    async def _api_package_detail(self, request: Request) -> JSONResponse:
        package = request.query_params.get("package", "")
        if not package:
            return JSONResponse(
                {"error": "package parameter required"}, status_code=400
            )
        try:
            detail = await self._get_pkg_manager().get_package_detail(package)
            return JSONResponse(detail)
        except Exception as e:
            return JSONResponse({"error": str(e)}, status_code=500)

    # ════════════════ 已装包管理 ════════════════

    async def _api_packages(self, request: Request) -> JSONResponse:
        force = request.query_params.get("force", "") == "true"
        try:
            result = self._get_pkg_manager().get_installed_packages(force)
            return JSONResponse(result)
        except Exception as e:
            return JSONResponse({"error": str(e)}, status_code=500)

    async def _api_packages_updates(self, request: Request) -> JSONResponse:
        force = request.query_params.get("force", "") == "true"
        try:
            updates = await self._get_pkg_manager().check_updates(force)
            return JSONResponse({"updates": updates})
        except Exception as e:
            return JSONResponse({"error": str(e)}, status_code=500)

    async def _api_packages_upgrade(self, request: Request) -> JSONResponse:
        body = await request.json()
        packages = body.get("packages", [])
        if not packages:
            return JSONResponse({"error": "packages required"}, status_code=400)
        index_url = body.get("index_url", "") or None
        extra_args = self._sanitize_pip_extra_args(body.get("extra_args"))
        task_id = secrets.token_urlsafe(8)
        t = threading.Thread(
            target=self._run_pip_upgrade,
            args=(packages, task_id, index_url, extra_args),
            daemon=True,
        )
        t.start()
        self._add_audit_log("package_upgrade", ", ".join(packages), request)
        self._get_pkg_manager().invalidate_caches()
        return JSONResponse({"success": True, "task_id": task_id})

    async def _api_packages_install(self, request: Request) -> JSONResponse:
        body = await request.json()
        packages = body.get("packages", [])
        if not packages:
            return JSONResponse({"error": "packages required"}, status_code=400)
        force = body.get("force", False)
        index_url = body.get("index_url", "") or None
        extra_args = self._sanitize_pip_extra_args(body.get("extra_args"))

        # Detect git+ URLs and register for tracking
        git_urls = [p for p in packages if p.startswith("git+")]
        for git_url in git_urls:
            await self._get_pkg_manager().register_git_package(
                package_name=git_url,
                git_url=git_url,
                installed_version="pending",
            )

        task_id = secrets.token_urlsafe(8)
        t = threading.Thread(
            target=self._run_pip_install,
            args=(packages, task_id, force, index_url, extra_args),
            daemon=True,
        )
        t.start()
        self._add_audit_log("package_install", ", ".join(packages), request)
        self._get_pkg_manager().invalidate_caches()
        return JSONResponse({"success": True, "task_id": task_id})

    async def _api_packages_uninstall(self, request: Request) -> JSONResponse:
        body = await request.json()
        package = body.get("package", "")
        if not package:
            return JSONResponse({"error": "package required"}, status_code=400)
        protected = {"erispulse", "erispulse-dashboard"}
        if package.lower().replace("-", "").replace("_", "") in {
            p.replace("-", "").replace("_", "") for p in protected
        }:
            return JSONResponse(
                {"error": "Cannot uninstall core package"}, status_code=400
            )
        task_id = secrets.token_urlsafe(8)
        t = threading.Thread(
            target=self._run_pip_uninstall, args=(package, "", task_id), daemon=True
        )
        t.start()
        self._add_audit_log("package_uninstall", package, request)
        self._get_pkg_manager().invalidate_caches()
        return JSONResponse({"success": True, "task_id": task_id})

    async def _api_packages_git(self, request: Request) -> JSONResponse:
        git_pkgs = self._get_pkg_manager().get_git_packages()
        git_updates = await self._get_pkg_manager().check_git_updates()
        return JSONResponse(
            {
                "packages": list(git_pkgs.values()),
                "updates": git_updates,
            }
        )

    async def _api_packages_git_remove(self, request: Request) -> JSONResponse:
        """移除 Git 包记录（不卸载 pip 包本体；pip 卸载走 /api/packages/uninstall）"""
        body = await request.json()
        git_url = body.get("git_url", "")
        if not git_url:
            return JSONResponse({"error": "git_url required"}, status_code=400)
        await self._get_pkg_manager().remove_git_package(git_url)
        self._add_audit_log("package_git_remove", git_url, request)
        return JSONResponse({"success": True})

    async def _api_packages_git_upgrade(self, request: Request) -> JSONResponse:
        body = await request.json()
        git_url = body.get("git_url", "")
        if not git_url:
            return JSONResponse({"error": "git_url required"}, status_code=400)
        index_url = body.get("index_url", "") or None
        extra_args = self._sanitize_pip_extra_args(body.get("extra_args"))
        task_id = secrets.token_urlsafe(8)
        t = threading.Thread(
            target=self._run_pip_upgrade,
            args=([git_url], task_id, index_url, extra_args),
            daemon=True,
        )
        t.start()
        self._add_audit_log("package_git_upgrade", git_url, request)
        self._get_pkg_manager().invalidate_caches()
        return JSONResponse({"success": True, "task_id": task_id})

    async def _api_packages_git_auto(self, request: Request) -> JSONResponse:
        return JSONResponse(self._get_pkg_manager().get_auto_update_settings())

    async def _api_packages_git_auto_set(self, request: Request) -> JSONResponse:
        """保存 Git 包自动检查 / 升级设置：写入 Dashboard 配置并立即生效"""
        body = await request.json()

        def as_bool(value) -> bool:
            return value is True or str(value).strip().lower() in ("1", "true", "on", "yes")

        updates = {}
        if "auto_check" in body:
            updates["git_auto_check"] = as_bool(body["auto_check"])
        if "auto_upgrade" in body:
            updates["git_auto_upgrade"] = as_bool(body["auto_upgrade"])
        if "interval" in body:
            try:
                interval = int(body["interval"])
            except (TypeError, ValueError):
                interval = 0
            if not 1 <= interval <= 24 * 30:
                return JSONResponse(
                    {"error": "interval must be an integer between 1 and 720 (hours)"},
                    status_code=400,
                )
            updates["git_check_interval"] = interval
        if not updates:
            return JSONResponse({"error": "nothing to update"}, status_code=400)
        for key, value in updates.items():
            self.sdk.config.setConfig(f"Dashboard.{key}", value, immediate=True)
        self._add_audit_log(
            "package_git_auto", ", ".join(f"{k}={v}" for k, v in updates.items()), request
        )
        self._get_pkg_manager().wake_auto_update()
        return JSONResponse(
            {"success": True, **self._get_pkg_manager().get_auto_update_settings()}
        )

