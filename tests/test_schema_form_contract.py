"""统一配置表单契约（node 冒烟）。

组件/框架/驱动三个配置面共用 components/schema-form.js 的声明式渲染器：
字段行 DOM 契约、required/url/掩码控件、框架面 data-fk 键属性与未知键/重置
保留、驱动面 backend 只列已注册驱动与商店索引可安装条目。
"""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "tests" / "js" / "schema_form_contract.mjs"
STATIC_JS = ROOT / "ErisPulse_Dashboard" / "static" / "js"


@pytest.mark.skipif(shutil.which("node") is None, reason="node 不可用")
class TestSchemaFormContract:
    def test_three_surfaces_share_renderer(self):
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
        assert payload["checks"] >= 30