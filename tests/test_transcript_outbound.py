"""会话收件箱出站能力的 node 冒烟：事件标签 / 发送区 / 标准动作面板 / 与构建器互跳。

node 侧脚本打桩浏览器环境与后端，跑真实的 transcript.js 与 events.js，盯住请求契约
与闭环接线：发送区的方法和参数表单由能力清单（适配器签名自省）生成；/api/dsl/send
的请求体；「事件」标签复用 /api/events?session= 且隐私模式下 ID 打码；没有记录的
会话也能直接发送；收件箱 ⇄ 构建器带着同一会话互跳；破坏性动作二次确认。

这里出过的问题：适配器失败时结果框不写失败原因；适配器未加载时发送区的输入框被
整个藏掉；预填聚焦带动页面滚动把构建器工具条顶出视野。
"""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "tests" / "js" / "transcript_outbound.mjs"
STATIC_JS = ROOT / "ErisPulse_Dashboard" / "static" / "js"


@pytest.mark.skipif(shutil.which("node") is None, reason="node 不可用")
class TestTranscriptOutbound:
    def test_request_contracts_and_closed_loop(self):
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
        assert payload["checks"] >= 90
