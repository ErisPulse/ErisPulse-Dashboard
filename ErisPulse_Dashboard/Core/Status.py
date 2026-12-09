"""StatusMixin：系统状态 / 框架信息与认证、系统状态 API"""

import asyncio
import os
import sys
import time

from fastapi import Request
from fastapi.responses import JSONResponse

from .Helpers import _CoreHelpers


def _monotonic() -> float:
    """缓存时间基（独立函数便于测试打桩，不影响 asyncio 调度时钟）"""
    return time.monotonic()


class StatusMixin:
    """系统状态 / 框架信息聚合与认证、系统状态 API。"""


    def _get_framework_info(self) -> dict:
        import platform as pf

        try:
            import importlib.metadata

            version = importlib.metadata.version("ErisPulse")
        except importlib.metadata.PackageNotFoundError:
            version = "unknown"
        try:
            import importlib.metadata

            dashboard_version = importlib.metadata.version("ErisPulse-Dashboard")
        except Exception:
            dashboard_version = ""
        return {
            "version": version,
            "dashboard_version": dashboard_version,
            "python_version": f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}",
            "platform": pf.system(),
            "is_windows": sys.platform == "win32",
        }

    async def _get_system_status(self) -> dict:
        """系统状态：短期缓存 + 并发合并（同一时刻只采集一次）

        psutil 的 CPU 采样与连接数枚举是阻塞调用，多个页面同时轮询时会把事件
        循环占满；这里统一成 TTL 缓存，并发请求复用同一个采集任务。
        """
        ttl = 3.0
        now = _monotonic()
        cached = getattr(self, "_sys_status_cache", None)
        if cached is not None and now - cached[0] < ttl:
            return cached[1]
        task = getattr(self, "_sys_status_task", None)
        if task is not None and not task.done():
            return await task
        task = asyncio.create_task(self._collect_system_status())
        self._sys_status_task = task
        try:
            data = await task
        finally:
            self._sys_status_task = None
        self._sys_status_cache = (_monotonic(), data)
        return data

    async def _collect_system_status(self) -> dict:
        import platform as pf

        uptime = time.time() - self._start_time
        mem = {}
        proc_info = {}

        psutil_ok = False
        proc = None
        try:
            # 重新 import 可能拿到磁盘上被替换一半的模块导致属性缺失
            psutil = self._psutil_mod
            if psutil is None:
                import psutil as _psutil

                psutil = self._psutil_mod = _psutil

            proc = psutil.Process(os.getpid())
            psutil_ok = True
        except ImportError:
            self.logger.warning(
                "psutil not installed, system monitoring unavailable. Install with: pip install psutil"
            )
        except Exception as e:
            self.logger.warning(f"获取系统信息失败: {e}")

        if psutil_ok:
            # 逐项独立采集：任何一项失败只跳过该项（不设键），
            # 不影响其它指标——兼容 Android rootfs / 受限容器等
            # 部分 /proc 不可读的环境

            try:
                mem_info_rss = await asyncio.to_thread(proc.memory_info)
                mem["rss_mb"] = round(mem_info_rss.rss / 1024 / 1024, 1)
                mem["vms_mb"] = round(mem_info_rss.vms / 1024 / 1024, 1)
            except Exception as e:
                self.logger.debug(f"memory_info failed: {e}")

            try:
                # interval=None：返回自上次调用以来的占用，不等待采样窗口
                cpu_val = await asyncio.to_thread(proc.cpu_percent, None)
                mem["cpu_percent"] = round(cpu_val, 1)
            except Exception as e:
                self.logger.debug(f"CPU measurement failed: {e}")

            try:
                vm = await asyncio.to_thread(psutil.virtual_memory)
                mem["system_percent"] = round(vm.percent, 1)
                mem["system_total_gb"] = round(vm.total / 1024 / 1024 / 1024, 2)
                mem["system_available_gb"] = round(vm.available / 1024 / 1024 / 1024, 2)
            except Exception as e:
                self.logger.debug(f"virtual_memory failed: {e}")

            try:
                mem["system_cpu_percent"] = round(
                    await asyncio.to_thread(psutil.cpu_percent, None), 1
                )
            except Exception:
                pass

            try:
                swap = await asyncio.to_thread(psutil.swap_memory)
                mem["swap_percent"] = round(swap.percent, 1)
                mem["swap_used_mb"] = round(swap.used / 1024 / 1024, 1)
            except Exception as e:
                self.logger.debug(f"swap_memory failed: {e}")

            try:
                proc_info["threads"] = await asyncio.to_thread(proc.num_threads)
            except Exception as e:
                self.logger.debug(f"num_threads failed: {e}")

            try:
                proc_info["open_files"] = len(await asyncio.to_thread(proc.open_files))
            except Exception as e:
                self.logger.debug(f"open_files failed: {e}")

            try:
                cpu_times = await asyncio.to_thread(proc.cpu_times)
                proc_info["cpu_user"] = round(cpu_times.user, 2)
                proc_info["cpu_system"] = round(cpu_times.system, 2)
            except Exception as e:
                self.logger.debug(f"cpu_times failed: {e}")

            try:
                io_counters = await asyncio.to_thread(proc.io_counters)
                proc_info["read_bytes_mb"] = round(
                    io_counters.read_bytes / 1024 / 1024, 1
                )
                proc_info["write_bytes_mb"] = round(
                    io_counters.write_bytes / 1024 / 1024, 1
                )
            except Exception:
                pass

            try:
                connections = await asyncio.to_thread(proc.connections)
                proc_info["connections"] = len(connections)
                proc_info["listening"] = len(
                    [c for c in connections if c.status == "LISTEN"]
                )
            except Exception:
                pass

            try:
                proc_info["created"] = await asyncio.to_thread(proc.create_time)
            except Exception as e:
                self.logger.debug(f"create_time failed: {e}")

        mem["psutil_ok"] = psutil_ok

        # ---- 降级链：psutil 缺失/部分失败时直接读 /proc 与 resource ----
        need_sys_mem = "system_percent" not in mem
        need_proc_mem = "rss_mb" not in mem
        need_proc_cpu = "cpu_percent" not in mem
        need_sys_cpu = "system_cpu_percent" not in mem

        if need_sys_mem:
            try:
                info = {}
                with open("/proc/meminfo", "r") as f:
                    for line in f:
                        parts = line.split(":")
                        if len(parts) == 2:
                            info[parts[0].strip()] = parts[1].strip().split()[0]
                total_kb = float(info.get("MemTotal", 0))
                avail_kb = float(
                    info.get("MemAvailable", info.get("MemFree", 0))
                )
                if total_kb > 0:
                    mem["system_total_gb"] = round(total_kb / 1024 / 1024, 2)
                    mem["system_available_gb"] = round(
                        avail_kb / 1024 / 1024, 2
                    )
                    mem["system_percent"] = round(
                        (total_kb - avail_kb) / total_kb * 100, 1
                    )
            except Exception as e:
                self.logger.debug(f"/proc/meminfo fallback failed: {e}")

        if need_proc_mem:
            got_rss = False
            try:
                with open("/proc/self/status", "r") as f:
                    for line in f:
                        if line.startswith("VmRSS:"):
                            mem["rss_mb"] = round(float(line.split()[1]) / 1024, 1)
                            got_rss = True
                            break
            except Exception as e:
                self.logger.debug(f"/proc/self/status fallback failed: {e}")
            if not got_rss:
                try:
                    import resource

                    maxrss = resource.getrusage(
                        resource.RUSAGE_SELF
                    ).ru_maxrss  # Linux 下为 KB
                    mem["rss_mb"] = round(maxrss / 1024, 1)
                except Exception as e:
                    self.logger.debug(f"getrusage fallback failed: {e}")

        try:
            now_mono = time.monotonic()
            ticks = 100
            try:
                ticks = os.sysconf("SC_CLK_TCK") or 100
            except Exception:
                pass

            if need_proc_cpu:
                try:
                    with open("/proc/self/stat", "r") as f:
                        fields = f.read().rsplit(")", 1)[-1].split()
                    total_j = float(fields[11]) + float(fields[12])
                    prev_j = getattr(self, "_last_proc_jiffies", None)
                    prev_t = getattr(self, "_last_proc_jiffies_ts", None)
                    if prev_j is not None and prev_t is not None:
                        dt = now_mono - prev_t
                        if dt > 0:
                            mem["cpu_percent"] = round(
                                min((total_j - prev_j) / (dt * ticks) * 100, 100), 1
                            )
                    self._last_proc_jiffies = total_j
                    self._last_proc_jiffies_ts = now_mono
                except Exception as e:
                    self.logger.debug(f"/proc/self/stat fallback failed: {e}")

            if need_sys_cpu:
                try:
                    with open("/proc/stat", "r") as f:
                        fields = [float(x) for x in f.readline().split()[1:]]
                    idle = fields[3] + (fields[4] if len(fields) > 4 else 0)
                    total = sum(fields)
                    prev = getattr(self, "_last_sys_cpu", None)
                    prev_t = getattr(self, "_last_sys_cpu_ts", None)
                    if prev is not None and prev_t is not None:
                        dt = now_mono - prev_t
                        d_total = total - prev["total"]
                        d_idle = idle - prev["idle"]
                        if dt > 0 and d_total > 0:
                            mem["system_cpu_percent"] = round(
                                min((1 - d_idle / d_total) * 100, 100), 1
                            )
                    self._last_sys_cpu = {"total": total, "idle": idle}
                    self._last_sys_cpu_ts = now_mono
                except Exception as e:
                    self.logger.debug(f"/proc/stat fallback failed: {e}")
        except Exception as e:
            self.logger.debug(f"proc fallback failed: {e}")

        try:
            mem["load_avg"] = [round(x, 2) for x in os.getloadavg()]
        except Exception:
            pass

        ec = {}
        for e in self._event_log:
            t = e["type"]
            ec[t] = ec.get(t, 0) + 1

        # 工作目录所在磁盘用量（受限环境降级为 None，前端不展示）
        disk = None
        try:
            import psutil as _psutil
            from pathlib import Path as _Path

            du = await asyncio.to_thread(_psutil.disk_usage, str(_Path.cwd()))
            disk = {
                "total_gb": round(du.total / 1024**3, 1),
                "used_gb": round(du.used / 1024**3, 1),
                "percent": du.percent,
            }
        except Exception:
            disk = None

        return {
            "uptime_seconds": round(uptime),
            "uptime_human": _CoreHelpers._fmt_uptime(uptime),
            "platform": pf.system(),
            "platform_release": pf.release(),
            "platform_machine": pf.machine(),
            "pid": os.getpid(),
            "memory": mem,
            "process": proc_info,
            "disk": disk,
            "event_counts": ec,
            "total_events": self._total_event_count,
        }

    # ════════════════ API · 认证与系统状态 ════════════════

    async def _api_auth(self, request: Request) -> JSONResponse:
        # 登录失败锁定参数可配置（Dashboard.login_lockout_*，见设置-通用）
        cfg = self._load_config()
        lockout_enabled = cfg.get("login_lockout_enabled", True)
        max_fails = int(cfg.get("login_lockout_max_fails", 10) or 10)
        window = int(cfg.get("login_lockout_window", 60) or 60)
        if (
            lockout_enabled
            and self._login_fails >= max_fails
            and time.time() - self._last_login_fail > window
        ):
            self._login_fails = 0
        if lockout_enabled and self._login_fails >= max_fails:
            retry_after = max(
                1, int(window - (time.time() - self._last_login_fail))
            )
            return JSONResponse(
                {
                    "success": False,
                    "error": "Too many attempts, try again later",
                    "error_code": "login_locked",
                    "retry_after": retry_after,
                },
                status_code=429,
            )
        body = await request.json()
        token = body.get("token", "")
        # 多密钥：主令牌或任意启用密钥均可登录（viewer 登录后仅只读）
        ok, role, _key_id, key_pages = self._resolve_access(token)
        if ok:
            self._login_fails = 0
            self._add_audit_log("login_success", "", request)
            return JSONResponse(
                {"success": True, "role": role, "pages": key_pages}
            )
        self._login_fails += 1
        self._last_login_fail = time.time()
        self._add_audit_log("login_failed", "", request)
        return JSONResponse(
            {"success": False, "error": "Invalid token"}, status_code=401
        )

    async def _api_auth_status(self, request: Request) -> JSONResponse:
        token = self._get_token_from_request(request)
        ok, role, _key_id, key_pages = self._resolve_access(token)
        if ok:
            return JSONResponse(
                {"authenticated": True, "role": role, "pages": key_pages}
            )
        return JSONResponse({"authenticated": False}, status_code=401)

    async def _api_status(self, request: Request) -> JSONResponse:
        fw = self._get_framework_info()
        return JSONResponse(
            {
                "framework": fw,
                "adapters": self.sdk.adapter.get_status_summary().get("adapters", {}),
                "adapter_config_status": {
                    p: self._adapter_config_status(p)
                    for p in self.sdk.adapter.list_registered()
                },
                "modules": {
                    n: self.sdk.module.is_loaded(n)
                    for n in self.sdk.module.list_registered()
                },
            }
        )

    async def _api_system(self, request: Request) -> JSONResponse:
        return JSONResponse(await self._get_system_status())
