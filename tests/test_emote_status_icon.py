"""看板娘表情与连接状态图（node 冒烟 + 资源成对校验）。

emote.js 是动图表情的统一入口：按「减少动态效果」偏好切换动图 / 静态首帧，
给空状态补图；status-icon.js 的三态图按状态懒加载。这里分两层兜底：
- node 侧锁死路径拼接、静态回退、补图规则与懒加载行为
- 资源侧保证代码里引用的每张图都在包里、动图与静态首帧成对、不夹带没人用的图
"""

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "tests" / "js" / "emote_status_icon.mjs"
STATIC = ROOT / "ErisPulse_Dashboard" / "static"
RES = STATIC / "res"


@pytest.mark.skipif(shutil.which("node") is None, reason="node 不可用")
class TestEmoteStatusIcon:
    def test_emote_and_status_icon_behavior(self):
        result = subprocess.run(
            ["node", str(SCRIPT), str(STATIC / "js")],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=120,
        )
        assert result.returncode == 0, result.stdout + result.stderr
        payload = json.loads(result.stdout.strip().splitlines()[-1])
        assert payload["ok"], payload["failures"]
        assert payload["checks"] >= 20


def _sources():
    parts = [(STATIC / "dash.html").read_text(encoding="utf-8")]
    parts += [p.read_text(encoding="utf-8") for p in (STATIC / "js").rglob("*.js")]
    return "\n".join(parts)


class TestEmoteAssets:
    def test_every_emote_has_static_pair(self):
        for sub in ("conn", "emote"):
            files = sorted(p.name for p in (RES / sub).glob("*.webp"))
            assert files, sub
            for name in files:
                if name.endswith("-static.webp"):
                    continue
                assert (RES / sub / (name[: -len(".webp")] + "-static.webp")).is_file(), name

    def test_status_frames_exist(self):
        js = (STATIC / "js" / "components" / "status-icon.js").read_text(encoding="utf-8")
        names = re.findall(r'"([a-z]+)"', re.search(r"conn:\s*\[(.*?)\]", js).group(1))
        assert len(names) == 3, names
        for name in names:
            assert (RES / "conn" / f"{name}.webp").is_file(), name
            assert (RES / "conn" / f"{name}-static.webp").is_file(), name

    def test_data_emote_targets_exist(self):
        src = _sources()
        names = set(re.findall(r'data-emote=["\']([a-z]+)["\']', src))
        assert {"wave", "question"} <= names, names
        for name in names:
            assert (RES / "emote" / f"{name}.webp").is_file(), name
            assert (RES / "emote" / f"{name}-static.webp").is_file(), name

    def test_no_unused_emote_files(self):
        # 每张图都得有人引用：删掉功能时别把几十上百 KB 的动图留在包里
        src = _sources()
        unused = [
            f"{sub}/{p.name}"
            for sub in ("conn", "emote")
            for p in (RES / sub).glob("*.webp")
            if f'"{p.name.split("-static")[0].removesuffix(".webp")}"' not in src
            and f"{sub}/{p.name}" not in src
        ]
        assert unused == [], unused

    def test_removed_legacy_assets_stay_removed(self):
        # 旧的静态状态图与两张无人引用的登录大图已由看板娘动图 / 字标替代
        assert not (RES / "login").exists()
        assert not list((RES / "conn").glob("*.png"))
