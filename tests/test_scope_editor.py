"""作用域规则编辑（权限控制页）的回归。

出过的问题：模块绑定编辑器的 Bot 级下拉选中即被冲回「全部 Bot」——Bot 下拉的
onchange 误接到平台切换的处理上，选项被重建，界面上建不出 Bot 级规则。

- node 冒烟：按 dash.html 的内联 onchange 触发，锁住选中值保持、编辑模态的
  开合 / 保存分发 / 层级校验、主人分组卡渲染与图标去 emoji
- 静态守护：不依赖 node，直接校验 dash.html 的接线与模态结构
"""

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "tests" / "js" / "scope_editor.mjs"
STATIC = ROOT / "ErisPulse_Dashboard" / "static"


def _open_tag(element_id: str) -> str:
    """dash.html 中指定 id 的起始标签原文"""
    html = (STATIC / "dash.html").read_text(encoding="utf-8")
    match = re.search(r"<[a-z]+\b[^<>]*\bid=\"" + re.escape(element_id) + r"\"[^<>]*>", html, re.S)
    assert match, f"dash.html 缺少 #{element_id}"
    return match.group(0)


class TestScopeEditorWiring:
    """编辑器接线：Bot 下拉只刷新面包屑，平台下拉才重建候选"""

    def test_bot_select_does_not_rebuild_own_options(self):
        tag = _open_tag("scopeModuleBot")
        assert "onScopePlatformChange" not in tag, "Bot 下拉不得接平台切换的处理（会重建选项并冲掉选中值）"
        assert 'onchange="onScopeModuleBotChange()"' in tag

    def test_platform_select_rebuilds_bot_options(self):
        assert "onchange=\"onScopePlatformChange('module')\"" in _open_tag("scopeModulePlatform")

    @pytest.mark.parametrize("element_id", ["scopeModuleEditorCard", "scopeIdentityEditorCard", "scopeActionEditorCard"])
    def test_inline_editor_cards_removed(self, element_id: str):
        html = (STATIC / "dash.html").read_text(encoding="utf-8")
        assert element_id not in html, f"内嵌编辑卡 #{element_id} 应已并入编辑模态"

    def test_editor_modal_holds_three_views_and_actions(self):
        html = (STATIC / "dash.html").read_text(encoding="utf-8")
        start = html.index('id="scopeEditorOv"')
        end = html.index('id="scopeTransferOverlay"')
        modal = html[start:end]
        for view_id in ("scopeEditorViewMod", "scopeEditorViewIdn", "scopeEditorViewAct"):
            assert view_id in modal, f"编辑模态缺少视图 #{view_id}"
        assert "saveScopeEditor()" in modal
        assert "closeScopeEditor()" in modal
        assert 'id="scopeEditorTitle"' in modal

    @pytest.mark.parametrize(
        ("panel", "handler"),
        [
            ("mod", "openScopeModuleEditor(null)"),
            ("idn", "openScopeIdentityEditor()"),
            ("act", "openScopeActionEditor()"),
        ],
    )
    def test_each_dimension_opens_the_modal(self, panel: str, handler: str):
        """三个维度的「添加绑定」都打开编辑模态，不再有内嵌编辑卡"""
        html = (STATIC / "dash.html").read_text(encoding="utf-8")
        start = html.index(f'id="scopePanel-{panel}"')
        nxt = html.find('class="scope-panel" id="scopePanel-', start)
        section = html[start : nxt if nxt != -1 else len(html)]
        assert handler in section, f"维度 {panel} 应通过 {handler} 打开编辑模态"


@pytest.mark.skipif(shutil.which("node") is None, reason="node 不可用")
class TestScopeEditorSmoke:
    def test_editor_flow(self):
        result = subprocess.run(
            ["node", str(SCRIPT), str(STATIC / "js"), str(STATIC / "dash.html")],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=120,
        )
        assert result.returncode == 0, result.stdout + result.stderr
        payload = json.loads(result.stdout.strip().splitlines()[-1])
        assert payload["ok"], payload["failures"]
        assert payload["checks"] >= 50
