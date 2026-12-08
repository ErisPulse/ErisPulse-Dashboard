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


def _backend_dsl():
    """按文件路径装载 ApiDsl，不触发 SDK 导入"""
    import importlib.util
    import sys
    import types

    core_dir = MOCK.parents[1] / "ErisPulse_Dashboard" / "Core"
    pkg = types.ModuleType("ErisPulse_Dashboard")
    pkg.__path__ = [str(core_dir.parent)]
    core = types.ModuleType("ErisPulse_Dashboard.Core")
    core.__path__ = [str(core_dir)]
    sys.modules.setdefault("ErisPulse_Dashboard", pkg)
    sys.modules.setdefault("ErisPulse_Dashboard.Core", core)
    spec = importlib.util.spec_from_file_location("ErisPulse_Dashboard.Core.ApiDsl", core_dir / "ApiDsl.py")
    mod = sys.modules.get(spec.name)
    if mod is None:
        mod = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = mod
        spec.loader.exec_module(mod)
    return mod


def test_dsl_mock_lists_match_backend():
    """演示环境的出站清单要与后端自省结果对得上，否则演示页和真实页长得不一样。"""
    src = MOCK.read_text(encoding="utf-8")
    dsl = _backend_dsl()
    actions = re.search(r"var _dslApiActions = \[(.*?)\n    \];", src, re.S).group(1)
    mocked = dict(re.findall(r"\{ name: '([a-z_]+)', group: '(\w+)'", actions))
    assert mocked, "mock 里没找到标准动作清单"
    for name, group in mocked.items():
        assert name in dsl._ACTION_META, "mock 里有后端不认识的动作：%s" % name
        assert dsl._ACTION_META[name][0] == group, "%s 的分组不一致：mock=%s 后端=%s" % (
            name,
            group,
            dsl._ACTION_META[name][0],
        )
    sends = re.search(r"var _dslSendMethods = \[(.*?)\n    \];", src, re.S).group(1)
    assert re.findall(r"\{ name: '(\w+)', standard: true", sends) == list(dsl._STANDARD_SENDS)
