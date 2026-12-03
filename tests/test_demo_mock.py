"""demo mock 的回归：同一接口只能定义一次。

`API_MAP['/api/health']` 曾被定义两次（前面形状对齐真实后端，后面是框架自带的
`{ok, uptime}` 简版），后者静默覆盖前者，demo 首页的「状态」卡因此一直显示
“健康状态不可用”。JS 对象字面量/赋值重复不报错，只能靠测试兜住。
"""

import re
from collections import Counter
from pathlib import Path

MOCK = Path(__file__).resolve().parents[1] / "demo" / "mock.js"


def _keys(src: str) -> Counter:
    # 只认整行赋值：API_MAP['/api/xxx'] = ...
    return Counter(re.findall(r"(?m)^\s*API_MAP\['([^']+)'\]\s*=", src))


def test_no_duplicate_api_route_definitions():
    dup = {k: n for k, n in _keys(MOCK.read_text(encoding="utf-8")).items() if n > 1}
    assert dup == {}, f"这些接口在 demo mock 里被重复定义（后者会静默覆盖前者）：{dup}"


def test_health_matches_backend_shape():
    """首页状态卡取 d.storage，形状不对就会退化成“健康状态不可用”。"""
    src = MOCK.read_text(encoding="utf-8")
    block = re.search(r"(?s)API_MAP\['/api/health'\]\s*=\s*function.*?\n    \};", src)
    assert block, "找不到 /api/health 的定义"
    body = block.group(0)
    for key in ("storage", "adapters", "modules", "router", "detail"):
        assert f"{key}:" in body, f"/api/health 返回里缺 {key}"
    assert "uptime_seconds" not in body, "不要把简版 {ok, uptime} 形状混进来"


def test_demo_accepts_any_token():
    """演示站点不该把访客挡在登录页：任意非空令牌都能进。"""
    src = MOCK.read_text(encoding="utf-8")
    body = re.search(r"(?s)API_MAP\['/api/auth'\]\s*=\s*function.*?\n    \};", src).group(0)
    assert "token === DEMO_TOKEN" not in body, "登录仍在比对固定令牌"
    assert "body.token" in body and "success: true" in body
