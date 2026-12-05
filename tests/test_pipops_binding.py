"""PipOpsMixin._parse_installed_dists 的绑定回归。

该方法用「无 self 前缀」的签名书写但漏了 @staticmethod 装饰器：直接在 Mixin 类上
调用时侥幸能跑，一旦组合进 Main（self.xxx(lines)），实例会被塞进 lines 形参、
真正的参数变多余 —— 线上报错 "takes 1 positional argument but 2 were given"，
git 直装 / 升级 / 离线安装的成功回调全部失败。这里锁死：通过实例绑定后必须
仍按声明签名工作。
"""

import importlib.util
import sys
import types
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


def _load_pipops():
    """按文件路径装载 PipOps；SDK 相关导入用桩模块顶替，不触发框架初始化"""
    pkg = types.ModuleType("ErisPulse_Dashboard")
    pkg.__path__ = [str(ROOT / "ErisPulse_Dashboard")]
    core = types.ModuleType("ErisPulse_Dashboard.Core")
    core.__path__ = [str(ROOT / "ErisPulse_Dashboard" / "Core")]
    sys.modules.setdefault("ErisPulse_Dashboard", pkg)
    sys.modules.setdefault("ErisPulse_Dashboard.Core", core)

    stubs = {}
    for name in ("ErisPulse", "ErisPulse.Core", "ErisPulse.Core.Bases", "ErisPulse.finders"):
        if name not in sys.modules:
            stubs[name] = sys.modules[name] = types.ModuleType(name)
    errors = sys.modules.setdefault(
        "ErisPulse.Core.Bases.errors", types.ModuleType("ErisPulse.Core.Bases.errors")
    )
    errors.ClientError = type("ClientError", (Exception,), {})
    sys.modules["ErisPulse.Core"].client = types.SimpleNamespace()
    for finder in ("AdapterFinder", "ModuleFinder"):
        setattr(sys.modules["ErisPulse.finders"], finder, type(finder, (), {}))

    spec = importlib.util.spec_from_file_location(
        "ErisPulse_Dashboard.Core.PipOps",
        ROOT / "ErisPulse_Dashboard" / "Core" / "PipOps.py",
    )
    module = importlib.util.module_from_spec(spec)
    sys.modules["ErisPulse_Dashboard.Core.PipOps"] = module
    try:
        spec.loader.exec_module(module)
    finally:
        for name in stubs:
            sys.modules.pop(name, None)
    return module


_m = _load_pipops()
Mixin = _m.PipOpsMixin

LINES = [
    "Looking in indexes: https://pypi.org/simple",
    "Collecting erispulse-helpnext",
    "Successfully installed ErisPulse-HelpNext-1.2.3 ErisPulse-QvQChat-2.0.0",
]


def test_class_level_call_still_works():
    assert Mixin._parse_installed_dists(LINES) == [
        "erispulse-helpnext",
        "erispulse-qvqchat",
    ]


def test_instance_access_call_matches_declared_signature():
    """回归主因：漏 @staticmethod 时实例属性访问会返回普通函数，self 被塞进
    lines 形参、真正的参数变多余 —— 生产报错即 self.xxx(lines) 这条路径"""
    inst = object.__new__(Mixin)
    # 与生产代码一致：实例属性访问后立即调用（self._parse_installed_dists(lines)）
    assert inst._parse_installed_dists(LINES) == [
        "erispulse-helpnext",
        "erispulse-qvqchat",
    ]


def test_mixed_into_subclass_still_works():
    """组合进宿主类（Main 的真实形态）后调用不报参数错误"""
    class Host(Mixin):
        pass

    host = Host()
    assert host._parse_installed_dists(LINES) == [
        "erispulse-helpnext",
        "erispulse-qvqchat",
    ]


def test_is_explicit_staticmethod():
    assert isinstance(vars(Mixin).get("_parse_installed_dists"), staticmethod), (
        "_parse_installed_dists 必须显式声明 @staticmethod（无 self 前缀的签名）"
    )


@pytest.mark.parametrize(
    "lines,expected",
    [
        ([], []),
        (None, []),
        (["Successfully installed Foo-1.0"], ["foo"]),
        (["Successfully installed A_B-1.0 C-2.0"], ["a-b", "c"]),
        (["error: something failed"], []),
    ],
)
def test_parsing_table(lines, expected):
    assert Mixin._parse_installed_dists(lines) == expected
