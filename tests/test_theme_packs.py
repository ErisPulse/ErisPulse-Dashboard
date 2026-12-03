"""examples/ 里的主题包自检。

主题包是「用户能直接导入的产物」，清单写错、缺 theme.css、JS 里用了未声明的
钩子或忘记清理注入的 DOM，都会在用户那头才炸。这里对每个示例做静态检查：
- theme.json 可解析，name / author / version / description 齐全
- theme.css 存在且非空
- 有 theme.js 时：语法可解析（node --check），且提供 remove 钩子
- theme.json 的 config 项键名合法（导入后注入为 --tp-<key>，不能带大写或连字符）
"""

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
EXAMPLES = ROOT / "examples"


def _packs():
    return sorted(p for p in EXAMPLES.iterdir() if p.is_dir() and (p / "theme.json").is_file())


def test_examples_exist():
    assert _packs(), "examples 下没有主题包目录"


@pytest.mark.parametrize("pack", _packs(), ids=lambda p: p.name)
def test_manifest_and_files(pack):
    meta = json.loads((pack / "theme.json").read_text(encoding="utf-8"))
    for key in ("name", "author", "version", "description"):
        assert meta.get(key), f"{pack.name}: theme.json 缺 {key}"
    assert (pack / "theme.css").stat().st_size > 200, f"{pack.name}: theme.css 太小"

    for key, spec in (meta.get("config") or {}).items():
        assert re.fullmatch(r"[a-z][a-z0-9_]*", key), f"{pack.name}: config 键 {key} 不合规"
        assert spec.get("type") in {"text", "number", "color", "boolean", "select"}, spec
        if spec["type"] == "number":
            assert spec.get("default") is not None
        if spec["type"] == "select":
            assert spec.get("options") and spec["default"] in spec["options"], spec


@pytest.mark.skipif(shutil.which("node") is None, reason="node 不可用")
@pytest.mark.parametrize("pack", _packs(), ids=lambda p: p.name)
def test_theme_js(pack):
    js = pack / "theme.js"
    if not js.exists():
        return
    result = subprocess.run(["node", "--check", str(js)], capture_output=True, text=True, timeout=60)
    assert result.returncode == 0, result.stderr
    src = js.read_text(encoding="utf-8")
    assert "ErisPulseThemePack.remove" in src, f"{pack.name}: theme.js 没提供 remove，切换主题会留垃圾 DOM"
    # 注入 DOM 的主题必须在 remove 里清掉，否则换主题后装饰层还在
    if "createElement" in src or "insertBefore" in src:
        body = src[src.index("ErisPulseThemePack.remove"):]
        # 清理既可以直写 removeChild，也可以调自带的 removeXxx() 小函数
        assert re.search(r"remove[A-Za-z]*\s*\(|removeChild", body), (
            f"{pack.name}: remove 里没有清理注入的节点"
        )


def test_docs_list_new_pack():
    """文档里的示例清单要跟着 examples 目录走，避免导入了却查不到说明。"""
    doc = (ROOT / "docs" / "theme-pack.md").read_text(encoding="utf-8")
    for pack in _packs():
        assert f"`{pack.name}/`" in doc, f"docs/theme-pack.md 的示例清单缺 {pack.name}"
