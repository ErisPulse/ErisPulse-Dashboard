"""前端源码不使用 emoji 当图标。

界面里的图标统一用线性 SVG：emoji 在各平台字形不一致、无法跟随主题色，与全站
图标语言不属同一套。允许保留的是已在使用的排印符号（对勾 / 叉 / 星号 / 实心
三角等文本字形），其余 emoji 区字符一律拦截。
"""

import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
STATIC = ROOT / "ErisPulse_Dashboard" / "static"
SUFFIXES = {".js", ".html", ".css"}

# emoji 各区块 + 变体选择符；2700–27BF（Dingbats）里的排印符号按白名单放行
EMOJI_RE = re.compile(r"[\U0001F000-\U0001FAFF\u2600-\u27BF\uFE0F]")
TYPOGRAPHIC_OK = set("\u2713\u2717\u2715\u2605\u25b8")  # ✓ ✗ ✕ ★ ▸


def _sources():
    for path in sorted(STATIC.rglob("*")):
        if path.is_file() and path.suffix in SUFFIXES and "vendor" not in path.parts:
            yield path


def test_no_emoji_in_frontend_sources():
    offenders = []
    for path in _sources():
        for lineno, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
            for char in EMOJI_RE.findall(line):
                if char not in TYPOGRAPHIC_OK:
                    offenders.append(f"{path.relative_to(ROOT)}:{lineno} U+{ord(char):04X}")
    assert not offenders, "前端源码出现 emoji，请改用线性 SVG：" + "; ".join(offenders[:20])


@pytest.mark.parametrize(
    "name",
    ["permissions.js", "dash.html", "zh.js"],
)
def test_known_emoji_hotspots_stay_clean(name):
    """权限页、页面骨架与中文文案是 emoji 的常发位置"""
    path = next(p for p in _sources() if p.name == name)
    text = path.read_text(encoding="utf-8")
    assert not [c for c in EMOJI_RE.findall(text) if c not in TYPOGRAPHIC_OK], path
