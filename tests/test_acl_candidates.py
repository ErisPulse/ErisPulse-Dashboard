"""主人 / 命令 ACL 用户候选（node 冒烟）。

openMasterCandidates / addCmdAclFromRecent 统一走 candidate-picker：数据来自
/api/master/candidates（platform / user_id / nickname），与 ACL 的 platform:uid、
master.users 同构；测试锁住候选构造、主人回填与 allow/deny 写入去重。
"""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "tests" / "js" / "acl_candidates.mjs"
STATIC_JS = ROOT / "ErisPulse_Dashboard" / "static" / "js"


@pytest.mark.skipif(shutil.which("node") is None, reason="node 不可用")
class TestAclCandidates:
    def test_candidate_picker_flow(self):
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
