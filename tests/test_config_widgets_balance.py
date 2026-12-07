"""配置控件 HTML 结构完整性（node 冒烟）。

list / kv 控件曾漏掉收尾的 </div>，浏览器会把后续字段吞进该 div，字段多的
模块（如 QvQChat）表现为所有字段横向挤成一排。这里锁死每个控件的 div 闭合，
以及「前一个字段不得吞掉后一个字段」。
"""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "tests" / "js" / "config_widgets_balance.mjs"
STATIC_JS = ROOT / "ErisPulse_Dashboard" / "static" / "js"


@pytest.mark.skipif(shutil.which("node") is None, reason="node 不可用")
class TestConfigWidgetsBalance:
    def test_widget_html_is_balanced(self):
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
        assert payload["checks"] >= 35
