from __future__ import annotations

import asyncio
import time

from ErisPulse.Core import HttpClient
from ErisPulse.Core.Bases.errors import ClientError, ClientTimeoutError

# 跳过探测的 API 端点（动态路径或不需要探测的端点）
SKIP_CAPABILITY_PROBES = {
    "/api/auth",
    "/api/cluster/nodes",
    "/api/cluster/proxy",
    "/api/adapter",
    "/api/module/",
    "/api/modules/",
    "/ws",
}

# API 路径到 capability ID 的映射表
API_TO_CAPABILITY_MAP = {
    "/api/auth/status": "auth_status",
    "/api/status": "status",
    "/api/system": "system",
    "/api/adapter-logos": "adapter_logos",
    "/api/adapters": "adapters",
    "/api/modules": "modules",
    "/api/bots": "bots",
    "/api/events": "events",
    "/api/config": "config",
    "/api/drivers": "config",
    "/api/cli/commands": "config",
    "/api/storage": "storage",
    "/api/store/remote": "store",
    "/api/store/install/status": "store_install_status",
    "/api/store/package/detail": "store_package_detail",
    "/api/packages": "packages",
    "/api/packages/updates": "packages_updates",
    "/api/packages/git": "packages_git",
    "/api/framework/versions": "framework_versions",
    "/api/framework/schema": "config",
    "/api/builder/segments": "event_builder",
    "/api/config/source": "config_source",
    "/api/logs": "logs",
    "/api/lifecycle": "lifecycle",
    "/api/performance": "performance",
    "/api/routes": "routes",
    "/api/message-stats": "message_stats",
    "/api/audit": "audit",
    "/api/backup/export": "backup",
    "/api/files/browse": "files",
    "/api/files/read": "files_read",
    "/api/files/download": "files_download",
    "/api/files/stat": "files_stat",
    "/api/files/search": "files_search",
    "/api/commands": "commands",
    "/api/master": "master",
    "/api/topology": "topology",
    "/api/views": "module_views",
    "/api/transcript/info": "transcript",
    "/api/cluster/nodes": "cluster_nodes",
    "/api/cluster/overview": "cluster_overview",
    "/api/appearance": "appearance",
    "/api/appearance/upload": "appearance_upload",
    "/api/appearance/uploads": "appearance_uploads",
    "/api/scope": "master",
    "/api/scope/export": "master",
    "/api/backup/auto": "backup_auto",
    "/api/backup/auto/file": "backup_auto_file",
    "/api/capabilities": "capabilities",
    "/api/connections": "connections",
    "/api/dashboard/sections": "sections",
    "/api/diagnostics": "diagnostics",
    "/api/dsl/capabilities": "dsl_capabilities",
    "/api/dsl/file": "dsl_file",
    "/api/health": "health",
    "/api/i18n/language": "i18n_language",
    "/api/logs/export": "logs_export",
    "/api/master/candidates": "master_candidates",
    "/api/ownership": "ownership",
    "/api/packages/git-auto": "packages_git_auto",
    "/api/security/keys": "security_keys",
    "/api/security/pages": "security_pages",
    "/api/storage/table": "storage_table",
    "/api/storage/tables": "storage_tables",
    "/api/transcript": "transcript",
    "/api/transcript/names": "transcript_names",
    "/api/transcript/retention": "transcript_retention",
    "/api/transcript/sessions": "transcript_sessions",
    "/api/transcript/trace": "transcript_trace",
}

PAGE_CAPABILITY_MAP: dict[str, str | None] = {
    "dashboard": None,
    "bots": "bots",
    "topology": "topology",
    "event-stream": "events",
    "transcript": "transcript",
    "event-builder": "event_builder",
    "commands": "commands",
    "master": "master",
    "modules": "modules",
    "store": "store",
    "packages": "packages",
    "logs": "logs",
    "lifecycle": "lifecycle",
    "audit": "audit",
    "api-routes": "routes",
    "config": "config",
    "framework-config": "config_source",
    "files": "files",
}


# 展示与探测的能力清单：页面能力 + 模块视图（顺序即节点卡矩阵顺序）
CAPABILITY_KEYS: list[str] = list(
    dict.fromkeys(
        [cap for cap in PAGE_CAPABILITY_MAP.values() if cap] + ["module_views"]
    )
)


def capability_probe_paths() -> dict[str, str]:
    """能力 → 探测代表路径（映射表中该能力的第一个路径）"""
    out: dict[str, str] = {}
    for path, cap in API_TO_CAPABILITY_MAP.items():
        if cap in CAPABILITY_KEYS and cap not in out:
            out[cap] = path
    return out


class NodeProxy:
    """
    集群节点代理类，用于与远程 ErisPulse Dashboard 节点通信

    该类提供了节点连接、API 请求、能力探测等核心功能。

    {!--< tips >!--}
    此类会自动管理 HTTP 会话的生命周期，无需手动处理会话关闭。
    {!--< /tips >!--}
    """

    def __init__(self, node_id: str, url: str, token: str):
        """
        初始化节点代理

        :param node_id: [str] 节点唯一标识符
        :param url: [str] 节点 Dashboard 地址 (如: http://localhost:8000)
        :param token: [str] 认证令牌
        """
        self.node_id = node_id
        self.url = url.rstrip("/")
        self.token = token
        self._client: HttpClient | None = None
        self._online = False
        self._latency_ms: int = -1
        self._last_ping: float = 0.0
        self._capabilities: dict[str, dict] = {}
        self._dashboard_version: str = ""
        self._unsupported_pages: list[str] = []

    def _get_client(self) -> HttpClient:
        """
        获取或创建 HTTP 客户端

        如果客户端不存在，将创建新的客户端。
        每个客户端有独立的配置。

        :return: [HttpClient] HTTP 客户端对象
        """
        if self._client is None:
            self._client = HttpClient(
                timeout=10,
                max_retries=0,
                headers={"Authorization": f"Bearer {self.token}"},
            )
        return self._client

    async def request(self, method: str, path: str, **kwargs) -> dict | None:
        """
        向远程节点发送 HTTP 请求

        此方法会自动处理认证、错误响应和异常情况。
        请求路径会自动添加 /Dashboard 前缀。

        :param method: [str] HTTP 方法 (GET, POST, PUT, DELETE)
        :param path: [str] API 路径 (如: /api/status)
        :param kwargs: 传递给 HttpClient 的额外参数

        :return: [dict | None] 响应数据或错误信息
            - 成功时返回解析后的 JSON 数据
            - 失败时返回包含 error 键的错误字典
        """
        client = self._get_client()
        url = f"{self.url}/Dashboard{path}"
        try:
            # 映射 HTTP 方法到 HttpClient 方法
            method_upper = method.upper()
            if method_upper == "GET":
                resp = await client.get(url, **kwargs)
            elif method_upper == "POST":
                resp = await client.post(url, **kwargs)
            elif method_upper == "PUT":
                resp = await client.put(url, **kwargs)
            elif method_upper == "DELETE":
                resp = await client.delete(url, **kwargs)
            elif method_upper == "PATCH":
                resp = await client.patch(url, **kwargs)
            else:
                resp = await client.request(method_upper, url, **kwargs)

            if resp.status == 401:
                return {"error": "unauthorized", "status": 401}
            if resp.status == 404:
                return {"error": "not_found", "status": 404}
            try:
                return await resp.json()
            except Exception:
                return {"error": "invalid_json", "status": resp.status}
        except ClientTimeoutError:
            return {"error": "timeout"}
        except ClientError:
            return {"error": "connection_error"}
        except Exception:
            return {"error": "unknown_error"}

    async def request_raw(self, method: str, path: str, **kwargs) -> dict | None:
        """
        向远程节点发送原始 HTTP 请求（不添加 /Dashboard 前缀）

        {!--< internal-use >!--}
        此方法用于特殊场景，普通请求请使用 request() 方法
        {!--< /internal-use >!--}

        :param method: [str] HTTP 方法
        :param path: [str] 完整 URL 路径
        :param kwargs: 传递给 HttpClient 的额外参数

        :return: [dict | None] 响应数据或错误信息
        """
        client = self._get_client()
        url = f"{self.url}{path}"
        try:
            # 映射 HTTP 方法到 HttpClient 方法
            method_upper = method.upper()
            if method_upper == "GET":
                resp = await client.get(url, **kwargs)
            elif method_upper == "POST":
                resp = await client.post(url, **kwargs)
            elif method_upper == "PUT":
                resp = await client.put(url, **kwargs)
            elif method_upper == "DELETE":
                resp = await client.delete(url, **kwargs)
            elif method_upper == "PATCH":
                resp = await client.patch(url, **kwargs)
            else:
                resp = await client.request(method_upper, url, **kwargs)

            if resp.status == 401:
                return {"error": "unauthorized", "status": 401}
            if resp.status == 404:
                return {"error": "not_found", "status": 404}
            try:
                return await resp.json()
            except Exception:
                return {"error": "invalid_json", "status": resp.status}
        except ClientTimeoutError:
            return {"error": "timeout"}
        except ClientError:
            return {"error": "connection_error"}
        except Exception:
            return {"error": "unknown_error"}

    async def ping(self) -> bool:
        """
        检测节点是否在线

        通过请求 /api/auth/status 端点来检测节点连通性，
        并记录延迟时间。

        :return: [bool] 节点是否在线
            - True: 节点在线且响应正常
            - False: 节点离线或连接失败
        """
        start = time.monotonic()
        result = await self.request("GET", "/api/auth/status")
        elapsed = time.monotonic() - start
        if result and result.get("error") not in (
            "connection_error",
            "timeout",
            "unknown_error",
        ):
            self._online = True
            self._latency_ms = int(elapsed * 1000)
            self._last_ping = time.time()
            return True
        self._online = False
        self._latency_ms = -1
        return False

    async def _fetch_api_routes(self) -> list[str] | None:
        """
        从服务器获取所有 API 路由

        通过请求 /api/routes 端点获取所有注册的 API 路由信息，
        并筛选出 GET 方法的 API 端点。

        {!--< internal-use >!--}
        此方法仅用于 probe_capabilities() 内部
        {!--< /internal-use >!--}

        :return: [list[str] | None] API 路径列表
            - 成功: 返回排序后的 API 路径列表
            - 失败: 返回 None (将使用后备列表)
        """
        routes_data = await self.request("GET", "/api/routes")
        if not routes_data or routes_data.get("error"):
            return None

        http_routes = routes_data.get("http_routes", [])
        api_paths = set()

        for route in http_routes:
            path = route.get("path", "")
            method = route.get("method", "")
            if method == "GET" and path.startswith("/api/"):
                api_paths.add(path)

        return sorted(list(api_paths))

    async def probe_capabilities(self) -> dict[str, dict]:
        """
        探测节点的 API 能力

        此方法会尝试从远程节点获取所有可用的 API 端点，
        并逐个测试其可用性。支持自动发现和后备机制。

        :return: [dict[str, dict]] 能力探测结果
            返回一个字典，键为 capability ID，值为探测结果：
            - supported: [bool] 是否支持
            - reason: [str] 不支持的原因 (当 supported=False 时)

        {!--< tips >!--}
        探测结果会自动更新到 self._capabilities 和 self._unsupported_pages
        {!--< /tips >!--}
        """
        results: dict[str, dict] = {}

        # 每个能力只探测一条代表路径；远程给出路由表时优先用真实存在的路径
        probes = capability_probe_paths()
        api_paths = await self._fetch_api_routes()
        if api_paths:
            for path in api_paths:
                cap = API_TO_CAPABILITY_MAP.get(path)
                if cap in probes:
                    probes[cap] = path

        for cap_id, api_path in probes.items():
            result = await self.request("GET", api_path)
            if result is None:
                results[cap_id] = {"supported": False, "reason": "no_response"}
            elif result.get("error") == "not_found":
                results[cap_id] = {"supported": False, "reason": "api_not_found"}
            elif result.get("error") in ("connection_error", "timeout"):
                results[cap_id] = {"supported": False, "reason": "connection_error"}
            elif result.get("error") == "unauthorized":
                results[cap_id] = {"supported": False, "reason": "unauthorized"}
            else:
                results[cap_id] = {"supported": True}

        self._capabilities = results
        self._unsupported_pages = [
            page
            for page, cap in PAGE_CAPABILITY_MAP.items()
            if cap and not results.get(cap, {}).get("supported", False)
        ]
        return results

    async def get_status(self) -> dict | None:
        """
        获取节点状态信息

        :return: [dict | None] 节点状态数据
        """
        return await self.request("GET", "/api/status")

    async def get_system(self) -> dict | None:
        """
        获取节点系统信息

        :return: [dict | None] 系统信息数据
        """
        return await self.request("GET", "/api/system")

    async def get_adapters(self) -> dict | None:
        """
        获取节点适配器列表

        :return: [dict | None] 适配器列表数据
        """
        return await self.request("GET", "/api/adapters")

    async def get_modules(self) -> dict | None:
        """
        获取节点模块列表

        :return: [dict | None] 模块列表数据
        """
        return await self.request("GET", "/api/modules")

    async def get_bots(self) -> dict | None:
        """
        获取节点机器人列表

        :return: [dict | None] 机器人列表数据
        """
        return await self.request("GET", "/api/bots")

    async def get_events(self, **params) -> dict | None:
        """
        获取节点事件列表

        :param params: [dict] 查询参数 (如 limit, offset 等)

        :return: [dict | None] 事件列表数据
        """
        kwargs = {}
        if params:
            kwargs["params"] = params
        return await self.request("GET", "/api/events", **kwargs)

    async def get_views(self) -> dict | None:
        """
        获取节点注册的视图列表

        :return: [dict | None] 视图列表数据
        """
        return await self.request("GET", "/api/views")

    async def close(self):
        if self._client:
            if hasattr(self._client, "close"):
                await self._client.close()
            self._client = None


# 事件同步上限与默认拉取条数
SYNC_MAX_EVENTS = 200
SYNC_DEFAULT_LIMIT = 100


class ClusterManager:
    NODES_STORAGE_KEY = "__ep_cluster_nodes__"

    def __init__(self, storage, logger):
        self.storage = storage
        self.logger = logger
        self._nodes: dict[str, dict] = {}
        self._proxies: dict[str, NodeProxy] = {}
        self._loop: asyncio.AbstractEventLoop | None = None
        self._heartbeat_task: asyncio.Task | None = None

    async def _load_nodes(self):
        """
        从存储中加载节点配置

        {!--< internal-use >!--}
        此方法在 __init__ 中自动调用
        {!--< /internal-use >!--}
        """
        try:
            data = await self.storage.aget(self.NODES_STORAGE_KEY)
            if isinstance(data, dict):
                for nid, cfg in data.items():
                    if isinstance(cfg, dict) and all(
                        k in cfg for k in ("id", "url", "token")
                    ):
                        self._nodes[nid] = cfg
                        self._proxies[nid] = NodeProxy(
                            cfg["id"], cfg["url"], cfg["token"]
                        )
        except Exception:
            self._nodes = {}
            self._proxies = {}

    async def _save_nodes(self):
        """
        保存节点配置到存储

        {!--< internal-use >!--}
        此方法在节点配置变更时自动调用
        {!--< /internal-use >!--}
        """
        try:
            await self.storage.aset(self.NODES_STORAGE_KEY, self._nodes)
        except Exception:
            self.logger.error("Failed to save cluster nodes config")

    async def add_node(self, node_id: str, name: str, url: str, token: str) -> bool:
        """
        添加集群节点

        添加成功后会自动尝试连接节点、获取版本信息并探测能力。

        :param node_id: [str] 节点唯一标识符
        :param name: [str] 节点显示名称
        :param url: [str] 节点 Dashboard 地址
        :param token: [str] 认证令牌

        :return: [bool] 是否添加成功
            - True: 添加成功
            - False: 节点 ID 已存在或 URL 格式错误
        """
        if node_id in self._nodes:
            return False
        if not url.startswith(("http://", "https://")):
            return False
        cfg = {
            "id": node_id,
            "name": name or node_id,
            "url": url.rstrip("/"),
            "token": token,
            "enabled": True,
            "added_at": time.time(),
        }
        self._nodes[node_id] = cfg
        proxy = NodeProxy(node_id, url, token)
        self._proxies[node_id] = proxy
        await self._save_nodes()
        try:
            await proxy.ping()
            if proxy._online:
                status = await proxy.get_status()
                if status and isinstance(status, dict) and not status.get("error"):
                    fw = status.get("framework", {})
                    proxy._dashboard_version = fw.get("version", "")
                await proxy.probe_capabilities()
        except Exception:
            pass
        return True

    async def remove_node(self, node_id: str) -> bool:
        """
        移除集群节点

        :param node_id: [str] 节点唯一标识符

        :return: [bool] 是否移除成功
        """
        if node_id not in self._nodes:
            return False
        proxy = self._proxies.pop(node_id, None)
        if proxy:
            await proxy.close()
        del self._nodes[node_id]
        await self._save_nodes()
        return True

    async def update_node(self, node_id: str, **kwargs) -> bool:
        """
        更新集群节点配置

        支持更新的字段: name, url, token, enabled
        当 url 或 token 变化时，会重新创建节点代理。

        :param node_id: [str] 节点唯一标识符
        :param kwargs: 要更新的字段

        :return: [bool] 是否更新成功
        """
        if node_id not in self._nodes:
            return False
        cfg = self._nodes[node_id]
        changed_proxy = False
        for key in ("name", "url", "token"):
            if key in kwargs and kwargs[key] != cfg.get(key):
                cfg[key] = kwargs[key]
                changed_proxy = True
        if "enabled" in kwargs:
            cfg["enabled"] = kwargs["enabled"]
        self._nodes[node_id] = cfg
        if changed_proxy:
            old = self._proxies.pop(node_id, None)
            if old:
                await old.close()
            self._proxies[node_id] = NodeProxy(cfg["id"], cfg["url"], cfg["token"])
        await self._save_nodes()
        return True

    def get_node(self, node_id: str) -> dict | None:
        """
        获取单个节点的详细信息

        :param node_id: [str] 节点唯一标识符

        :return: [dict | None] 节点信息字典，包含:
            - id: 节点 ID
            - name: 节点名称
            - url: 节点地址
            - enabled: 是否启用
            - online: 是否在线
            - latency_ms: 延迟(毫秒)
            - last_ping: 最后 ping 时间戳
            - capabilities: 能力字典
            - dashboard_version: Dashboard 版本
            - unsupported_pages: 不支持的页面列表
        """
        if node_id not in self._nodes:
            return None
        cfg = dict(self._nodes[node_id])
        proxy = self._proxies.get(node_id)
        if proxy:
            cfg["online"] = proxy._online
            cfg["latency_ms"] = proxy._latency_ms
            cfg["last_ping"] = proxy._last_ping
            cfg["capabilities"] = dict(proxy._capabilities)
            cfg["dashboard_version"] = proxy._dashboard_version
            cfg["unsupported_pages"] = list(proxy._unsupported_pages)
        else:
            cfg["online"] = False
            cfg["latency_ms"] = -1
            cfg["capabilities"] = {}
            cfg["dashboard_version"] = ""
            cfg["unsupported_pages"] = []
        return cfg

    def list_nodes(self) -> list[dict]:
        """
        获取所有节点的详细信息

        :return: [list[dict]] 节点信息列表
        """
        return [
            self.get_node(nid) for nid in self._nodes if self.get_node(nid) is not None
        ]

    def get_proxy(self, node_id: str) -> NodeProxy | None:
        """
        获取节点的代理对象

        {!--< internal-use >!--}
        用于直接操作节点代理，如调用自定义 API
        {!--< /internal-use >!--}

        :param node_id: [str] 节点唯一标识符

        :return: [NodeProxy | None] 节点代理对象
        """
        return self._proxies.get(node_id)

    async def ping_all(self) -> dict[str, bool]:
        """
        检测所有节点的在线状态

        :return: [dict[str, bool]] 节点 ID 到在线状态的映射
        """
        if not self._proxies:
            return {}

        async def _ping_one(nid: str, proxy: NodeProxy) -> tuple[str, bool]:
            try:
                return nid, await proxy.ping()
            except Exception:
                return nid, False

        results = await asyncio.gather(
            *[_ping_one(nid, proxy) for nid, proxy in self._proxies.items()]
        )
        return dict(results)

    async def probe_node(self, node_id: str) -> dict | None:
        """
        探测指定节点的能力

        :param node_id: [str] 节点唯一标识符

        :return: [dict | None] 探测结果，包含:
            - capabilities: 能力字典
            - dashboard_version: Dashboard 版本
            - unsupported_pages: 不支持的页面列表
        """
        proxy = self._proxies.get(node_id)
        if not proxy:
            return None
        caps = await proxy.probe_capabilities()
        status = await proxy.get_status()
        ver = ""
        if status and isinstance(status, dict) and not status.get("error"):
            ver = status.get("framework", {}).get("version", "")
        proxy._dashboard_version = ver
        return {
            "capabilities": caps,
            "dashboard_version": ver,
            "unsupported_pages": list(proxy._unsupported_pages),
        }

    async def _fetch_node_overview(self, nid: str, proxy: NodeProxy) -> dict:
        """
        获取节点概览信息

        {!--< internal-use >!--}
        此方法仅用于 get_all_status() 内部
        {!--< /internal-use >!--}

        :param nid: [str] 节点 ID
        :param proxy: [NodeProxy] 节点代理

        :return: [dict] 节点概览信息
        """
        if not proxy._online:
            return nid, {
                "online": False,
                "name": self._nodes[nid].get("name", nid),
                "latency_ms": -1,
            }
        status = None
        system = None
        try:
            status, system = await asyncio.gather(
                proxy.get_status(), proxy.get_system()
            )
        except Exception:
            pass
        result = {
            "online": True,
            "name": self._nodes[nid].get("name", nid),
            "latency_ms": proxy._latency_ms,
            "dashboard_version": proxy._dashboard_version,
        }
        if status and isinstance(status, dict) and not status.get("error"):
            result["status"] = status
        else:
            result["status"] = None
        if system and isinstance(system, dict) and not system.get("error"):
            result["system"] = system
        else:
            result["system"] = None
        return nid, result

    async def get_all_status(self) -> dict[str, dict]:
        """
        获取所有节点的状态概览

        :return: [dict[str, dict]] 节点 ID 到概览信息的映射
        """
        if not self._proxies:
            return {}
        pairs = await asyncio.gather(
            *[
                self._fetch_node_overview(nid, proxy)
                for nid, proxy in self._proxies.items()
            ]
        )
        return dict(pairs)

    async def start_heartbeat(self, interval: int = 30):
        """
        启动心跳检测任务

        会定期检测所有节点的在线状态，更新节点信息。

        :param interval: [int] 心跳间隔(秒) (默认: 30)
        """
        self._loop = asyncio.get_running_loop()

        async def _loop():
            while True:
                try:
                    await self.ping_all()
                except Exception:
                    pass
                await asyncio.sleep(interval)

        self._heartbeat_task = asyncio.create_task(_loop())

    async def sync_events(
        self,
        source_node: str,
        target_nodes: list[str],
        *,
        event_types: list[str] | None = None,
        platforms: list[str] | None = None,
        limit: int = SYNC_DEFAULT_LIMIT,
        skip_meta: bool = True,
        dry_run: bool = False,
        source_events: list[dict] | None = None,
    ) -> dict:
        """
        将源节点的近期事件转发到目标节点

        逐条提交到目标节点的 ``/api/builder/submit``（该端点接收单个事件）；
        按事件 id 去重，默认跳过 meta（心跳 / 生命周期）。``dry_run`` 只返回
        统计与样例，不发起注入。

        :param source_node: 源节点 id
        :param target_nodes: 目标节点 id 列表
        :param event_types: 只转发这些事件类型（None = 全部）
        :param platforms: 只转发这些平台（None = 全部）
        :param limit: 从源节点拉取的事件条数（上限 ``SYNC_MAX_EVENTS``）
        :param skip_meta: 是否跳过 meta 事件
        :param dry_run: 只统计不注入
        :param source_events: 外部提供的事件（本地实例作为源时由调用方传入）
        :return: ``{ok, source, total, events, results}``
        """
        try:
            limit = max(1, min(int(limit), SYNC_MAX_EVENTS))
        except (TypeError, ValueError):
            limit = SYNC_DEFAULT_LIMIT
        if source_events is not None:
            raw_events = list(source_events)[-limit:]
        else:
            src = self.get_proxy(source_node)
            if not src:
                return {"ok": False, "error": "source_node_not_found", "results": {}}
            resp = await src.get_events(limit=limit)
            if not resp or resp.get("error"):
                return {"ok": False, "error": "failed_to_fetch_events", "results": {}}
            raw_events = resp.get("events")
            if not isinstance(raw_events, list):
                raw_events = []

        wanted_types = set(event_types or [])
        wanted_platforms = set(platforms or [])
        selected: list[dict] = []
        seen: set[str] = set()
        for ev in raw_events:
            if not isinstance(ev, dict) or not ev.get("type"):
                continue
            if skip_meta and ev.get("type") == "meta":
                continue
            if wanted_types and ev.get("type") not in wanted_types:
                continue
            if wanted_platforms and ev.get("platform") not in wanted_platforms:
                continue
            eid = str(ev.get("id") or "")
            if eid:
                if eid in seen:
                    continue
                seen.add(eid)
            selected.append(ev)

        sample = [
            {
                "id": str(ev.get("id") or ""),
                "type": ev.get("type"),
                "platform": ev.get("platform"),
                "alt_message": str(ev.get("alt_message") or "")[:80],
            }
            for ev in selected[:10]
        ]
        if dry_run:
            return {
                "ok": True,
                "dry_run": True,
                "source": source_node,
                "total": len(selected),
                "events": sample,
                "results": {},
            }

        results: dict[str, dict] = {}
        for target_id in target_nodes:
            proxy = self.get_proxy(target_id)
            if not proxy:
                results[target_id] = {"success": False, "error": "node_not_found"}
                continue
            sent = 0
            failed = 0
            first_error = ""
            for ev in selected:
                fwd = await proxy.request("POST", "/api/builder/submit", json=ev)
                if fwd and fwd.get("error"):
                    failed += 1
                    if not first_error:
                        first_error = str(fwd.get("error"))
                else:
                    sent += 1
            results[target_id] = {
                "success": failed == 0,
                "sent": sent,
                "failed": failed,
            }
            if first_error:
                results[target_id]["error"] = first_error
        return {
            "ok": True,
            "source": source_node,
            "total": len(selected),
            "events": sample,
            "results": results,
        }

    async def close(self):
        """
        关闭集群管理器，释放所有资源

        会停止心跳任务并关闭所有节点代理。
        """
        if self._heartbeat_task and not self._heartbeat_task.done():
            self._heartbeat_task.cancel()
            try:
                await self._heartbeat_task
            except asyncio.CancelledError:
                pass
        for proxy in self._proxies.values():
            try:
                await proxy.close()
            except Exception:
                pass
        self._proxies.clear()
