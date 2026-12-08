"""组件库浮层定位（EP.positionList）的回归。

单选下拉与多选面板共用一个定位函数。出过的问题：向上翻转分支按 maxHeight 算菜单
顶边，内容只有两行时菜单被放到触发器上方一百多像素处（手机上像飘在页面中间）。
node 侧脚本打桩最小浏览器环境，锁住四种情况的锚点关系：向下贴底边、向上贴顶边、
空间不足时限高收敛、软键盘（visualViewport）后可用区变矮；外加打开期间跟随触发器。
"""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "tests" / "js" / "select_position.mjs"
STATIC_JS = ROOT / "ErisPulse_Dashboard" / "static" / "js"


@pytest.mark.skipif(shutil.which("node") is None, reason="node 不可用")
class TestSelectPosition:
    def test_popover_anchors_to_trigger(self):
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
        assert payload["checks"] >= 24
