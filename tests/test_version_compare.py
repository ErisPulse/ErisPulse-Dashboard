"""版本号识别回归：PEP 440 post 段与前端 cmpVer 行为对齐。

商店/框架更新识别依赖 cmpVer 与 _pep440_sort_key：旧实现把 post 版本排在正式版
之前（前端 rank: 正式版 Infinity > post 1）或未覆盖组合段，导致已安装 0.9.1
无法识别 0.9.1.post3 更新。
"""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from ErisPulse_Dashboard.Core.Helpers import _CoreHelpers
from ErisPulse_Dashboard.Core.PackageManager import DashboardPackageManager

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "tests" / "js" / "version_compare.mjs"
STATIC_JS = ROOT / "ErisPulse_Dashboard" / "static" / "js"


def _cmp(a: str, b: str) -> int:
    ka = _CoreHelpers._pep440_sort_key(a)
    kb = _CoreHelpers._pep440_sort_key(b)
    return (ka > kb) - (ka < kb)


class TestPep440SortKey:
    @pytest.mark.parametrize(
        "a, b, expected",
        [
            ("0.9.1.post3", "0.9.1", 1),
            ("0.9.1", "0.9.1.post3", -1),
            ("0.9.1.post1", "0.9.1.post3", -1),
            ("0.9.1.post1", "0.9.1.post10", -1),
            ("0.9.1.post3", "0.9.2", -1),
            ("0.9.1.post1", "0.9.1.post1.dev0", 1),
            ("0.9.1.dev0", "0.9.1", -1),
            ("0.9.1a1", "0.9.1", -1),
            ("0.9.1.post1", "0.9.1-1", 0),
            ("0.9.1-1", "0.9.1", 1),
            ("1.0.post1", "1.0.1", -1),
            ("2.12.1-dev.1", "2.12.1", -1),
            ("2.12.1-dev.1", "2.12.1.dev1", 0),
            ("1.0", "1.0.0", 0),
            ("01.02", "1.2", 0),
            ("1.0.dev1", "1.0a1", -1),
            ("1.0a1.dev1", "1.0a1", -1),
            ("1.0a1.post1", "1.0a1", 1),
            ("1.0a1.post1", "1.0", -1),
            ("1.0.post1.dev0", "1.0", 1),
            ("1.0.post1.dev0", "1.0.post1", -1),
            ("1.0.alpha.1", "1.0a1", 0),
            ("1.0-rc-1", "1.0rc1", 0),
            ("1.0_preview2", "1.0rc2", 0),
            ("1.0.post-1", "1.0.post1", 0),
            ("1.0a-post2-dev3", "1.0a0.post2.dev3", 0),
            ("1.0+abc", "1.0", 1),
            ("1.0+abc", "1.0+ABC", 0),
            ("1.0+1", "1.0+abc", 1),
            ("1.0+abc.1", "1.0+abc", 1),
            ("1.0+abc.10", "1.0+abc.2", 1),
            ("1!1.0", "2.0", 1),
            ("1!1.0", "1!1.0.post1", -1),
            ("v1.0", "1.0.0", 0),
        ],
    )
    def test_order(self, a, b, expected):
        assert _cmp(a, b) == expected

    @pytest.mark.parametrize(
        "raw, expected",
        [
            ("1.0-1", "1.0.post1"),
            ("1.0-1.dev2", "1.0.post1.dev2"),
            ("01.02", "1.2"),
            ("1.0+ubuntu-1", "1.0+ubuntu.1"),
            ("1.0+001", "1.0+1"),
            ("1.0.alpha.1", "1.0a1"),
            ("0!1.0", "1.0"),
            ("1!1.0", "1!1.0"),
            ("1.0.post-1", "1.0.post1"),
            ("1.0a-post2-dev3", "1.0a0.post2.dev3"),
        ],
    )
    def test_canonicalize(self, raw, expected):
        assert _CoreHelpers._canonicalize_pep440(raw) == expected

    def test_canonicalize_invalid_returns_none(self):
        assert _CoreHelpers._canonicalize_pep440("not-a-version") is None

    def test_sorting(self):
        versions = [
            "0.9.1",
            "0.9.1.post3",
            "0.9.1.post1",
            "0.9.1.dev0",
            "0.9.2",
            "0.9.1a1",
            "0.9.1.post1.dev0",
        ]
        ordered = sorted(versions, key=_CoreHelpers._pep440_sort_key)
        assert ordered == [
            "0.9.1.dev0",
            "0.9.1a1",
            "0.9.1",
            "0.9.1.post1.dev0",
            "0.9.1.post1",
            "0.9.1.post3",
            "0.9.2",
        ]

    def test_invalid_versions_sort_below_parsed(self):
        assert _cmp("1.0", "not-a-version") == 1

    @pytest.mark.parametrize(
        "ver, expected",
        [
            ("0.9.1.post3", False),
            ("0.9.1", False),
            ("0.9.1a1", True),
            ("0.9.1.dev0", True),
            ("0.9.1.post1.dev0", True),
            ("1.0+abc", False),
        ],
    )
    def test_prerelease_detection(self, ver, expected):
        assert _CoreHelpers._is_pep440_prerelease(ver) is expected


class TestPackageManagerCompare:
    @pytest.mark.parametrize(
        "a, b, expected",
        [
            ("0.9.1.post3", "0.9.1", 1),
            ("0.9.1", "0.9.1.post3", -1),
            ("0.9.1.post1", "0.9.1.post3", -1),
        ],
    )
    def test_compare_versions(self, a, b, expected):
        assert DashboardPackageManager._compare_versions(a, b) == expected


@pytest.mark.skipif(shutil.which("node") is None, reason="node 不可用")
class TestFrontendCmpVer:
    def test_cmpver_pep440(self):
        result = subprocess.run(
            ["node", str(SCRIPT), str(STATIC_JS)],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=120,
        )
        assert result.returncode == 0, result.stdout + result.stderr
        payload = json.loads(result.stdout.strip().splitlines()[-1])
        assert payload["ok"], payload["failures"]
