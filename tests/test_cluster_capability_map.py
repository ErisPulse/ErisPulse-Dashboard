"""集群能力清单的守护：路由、映射表、页面表与前端展示必须一致。

集群代理本身是通用的（任何 /api 路径都会转发），维护负担集中在「能力」这一层：
Routes.py 注册的每条 GET /api 路由都要在 Cluster.API_TO_CAPABILITY_MAP 里归类，
否则节点能力探测会漏项；页面表与前端 _capKeys 也从同一张表派生，避免各写一份。
"""

import ast
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CORE = ROOT / "ErisPulse_Dashboard" / "Core"
STATIC = ROOT / "ErisPulse_Dashboard" / "static"


def _route_calls(src: str):
    """逐个解析 register_http_route 调用 → [(path, methods)]"""
    out = []
    for m in re.finditer(r"register_http_route\(", src):
        start = m.end()
        depth = 1
        i = start
        while i < len(src) and depth:
            if src[i] == "(":
                depth += 1
            elif src[i] == ")":
                depth -= 1
            i += 1
        call = src[start : i - 1]
        pm = re.search(r'"([^"]+)"', call)
        if not pm:
            continue
        mm = re.search(r"methods=\[([^\]]*)\]", call, re.S)
        out.append((pm.group(1), mm.group(1) if mm else ""))
    return out


def _dict_literal(src: str, name: str) -> dict:
    m = re.search(re.escape(name) + r"\s*(?::[^=]+)?=\s*\{", src)
    assert m, name
    start = m.end() - 1
    depth = 0
    i = start
    while i < len(src):
        if src[i] == "{":
            depth += 1
        elif src[i] == "}":
            depth -= 1
            if depth == 0:
                break
        i += 1
    return ast.literal_eval(src[start : i + 1])


routes = _route_calls((CORE / "Routes.py").read_text(encoding="utf-8"))
all_paths = {p for p, _ in routes}
get_api_paths = sorted({p for p, methods in routes if p.startswith("/api/") and "GET" in methods})

cluster_src = (CORE / "Cluster.py").read_text(encoding="utf-8")
api_map = _dict_literal(cluster_src, "API_TO_CAPABILITY_MAP")
page_map = _dict_literal(cluster_src, "PAGE_CAPABILITY_MAP")
skip_block = re.search(r"SKIP_CAPABILITY_PROBES\s*=\s*\{(.*?)\n\}", cluster_src, re.S).group(1)
skips = re.findall(r'"([^"]+)"', skip_block)


class TestRouteCoverage:
    def test_every_get_route_is_classified(self):
        unmapped = [
            p
            for p in get_api_paths
            if p not in api_map
            and "{" not in p
            and not any(s in p for s in skips)
        ]
        assert unmapped == [], (
            "这些 GET /api 路由没有归入能力表（新增 API 时请在 "
            "Cluster.API_TO_CAPABILITY_MAP 补一行，或加入 SKIP_CAPABILITY_PROBES）：\n"
            + "\n".join(unmapped)
        )

    def test_mapped_paths_exist(self):
        stale = sorted(p for p in api_map if p not in all_paths)
        assert stale == [], "映射表里有已不存在的路由：\n" + "\n".join(stale)

    def test_page_capabilities_are_probeable(self):
        missing = sorted(set(page_map.values()) - set(api_map.values()) - {None})
        missing = [c for c in missing if c]
        assert missing == [], "页面能力在映射表里没有对应路由：\n" + "\n".join(missing)


class TestFrontendKeysSynced:
    def test_frontend_keys_match_backend_derivation(self):
        derived = list(
            dict.fromkeys([cap for cap in page_map.values() if cap] + ["module_views"])
        )
        state = (STATIC / "js" / "core" / "state.js").read_text(encoding="utf-8")
        m = re.search(r"window\._capKeys\s*=\s*\[(.*?)\];", state, re.S)
        assert m, "_capKeys 未找到"
        front = re.findall(r'"([^"]+)"', m.group(1))
        assert front == derived, (
            "前端 _capKeys 与后端派生清单不一致（前端只作旧版本兜底）：\n"
            "frontend: %s\nbackend:  %s" % (front, derived)
        )
