"""设置页分区面板的 DOM 归属回归。

所有 .settings-pane 必须是 #settingsDetail 的直接子级——面板切换只在
#settingsDetail 里面找面板，任何一个面板被挤到容器外，点对应的分区右侧就是空白。
曾因「主题 › 高级」面板末尾多一个 </div>，浏览器解析时把容器提前闭合，
语言 / 界面 / 编辑器 / 框架行为 / 同步 / 访问安全 / 系统 / 框架更新 / 关于 各分区全部点开为空。
"""

import re
from pathlib import Path

DASH = (
    Path(__file__).resolve().parents[1]
    / "ErisPulse_Dashboard"
    / "static"
    / "dash.html"
)
_TOKEN = re.compile(r"<div\b[^>]*>|</div\s*>|<section\b[^>]*>", re.I)
_ASIDE_BLOCK = re.compile(
    r"\.ep-subnav-aside,\s*\n\s*\.settings-aside\s*\{(?P<body>[^}]*)\}"
)


def _strip(html: str) -> str:
    """脚本与注释里的标签不算数。"""
    html = re.sub(r"<script\b.*?</script>", "", html, flags=re.S | re.I)
    return re.sub(r"<!--.*?-->", "", html, flags=re.S)


def _pane_depths(html: str) -> dict:
    """从 #settingsDetail 起点往后走，记录每个 settings-pane 开标签处的 div 嵌套深度。

    depth = 容器之内还开着的 div 数：容器的直接子级处为 0，回到 -1 即容器闭合。
    """
    m = re.search(r'<div\b[^>]*\bid="settingsDetail"[^>]*>', html)
    assert m, "找不到 #settingsDetail"
    depth, out = 0, {}
    for tok in _TOKEN.finditer(html, m.end()):
        t = tok.group(0).lower()
        if t.startswith("<div"):
            depth += 1
        elif t.startswith("</div"):
            depth -= 1
            if depth < 0:
                break  # #settingsDetail 已闭合
        elif "settings-pane" in t:
            pane = re.search(r'data-pane="([^"]+)"', t)
            out[pane.group(1) if pane else "?"] = depth
    return out


def test_every_settings_pane_is_a_direct_child_of_settings_detail():
    depths = _pane_depths(_strip(DASH.read_text(encoding="utf-8")))
    # 容器被提前闭合时后面的面板根本走不到，数量与归属都要查
    assert len(depths) == 15, sorted(depths)
    outside = {k: v for k, v in depths.items() if v != 0}
    assert outside == {}, f"这些面板不在 #settingsDetail 的直接子级：{outside}"


def test_left_aside_does_not_shift_with_pane_height():
    """左栏 sticky 的 top 必须为 0：页面自带顶部内边距，Chromium 会把 top 叠加在内边距之外，
    右栏一高一矮左栏就上下跳。"""
    css = (DASH.parent / "css" / "ep-subnav.css").read_text(encoding="utf-8")
    sticky = [m.group("body") for m in _ASIDE_BLOCK.finditer(css) if "position: sticky" in m.group("body")]
    assert len(sticky) == 1, len(sticky)
    assert re.search(r"^\s*top:\s*0;", sticky[0], re.M), sticky[0]
