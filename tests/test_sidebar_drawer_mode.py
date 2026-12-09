"""侧栏折叠态只在桌面断点生效，且只有 router 写折叠类。

抽屉断点是 max-width: 1023px。折叠规则落在断点内时，抽屉被挂上 collapsed
会带上桌面折叠态的样式；JS 各处守卫宽度不一致时该类会被挂上。
"""

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
STATIC = ROOT / "ErisPulse_Dashboard" / "static"
CSS = STATIC / "css"
JS = STATIC / "js"

DESKTOP_ONLY = "(min-width: 1024px)"
BLOCK_AT_RULES = ("@font-face", "@keyframes", "@page")


def _rules_with_media(text):
    """剥注释后产出 (选择器列表, 所在的块级 at-rule 列表)"""
    text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
    stack = []
    buf = []
    i, n = 0, len(text)
    while i < n:
        ch = text[i]
        if ch == "{":
            head = " ".join("".join(buf).split())
            buf = []
            i += 1
            if head.startswith("@") and not head.startswith(BLOCK_AT_RULES):
                stack.append(head[len("@media"):].strip() if head.startswith("@media") else head)
                continue
            yield head, list(stack)
            depth = 1
            while i < n and depth:
                if text[i] == "{":
                    depth += 1
                elif text[i] == "}":
                    depth -= 1
                i += 1
            continue
        if ch == "}":
            if stack:
                stack.pop()
            buf = []
        else:
            buf.append(ch)
        i += 1


class TestSidebarCollapsedIsDesktopOnly:
    def test_collapsed_rules_live_only_in_desktop_media(self):
        found = 0
        offenders = []
        for path in sorted(CSS.glob("*.css")):
            for selectors, media in _rules_with_media(path.read_text(encoding="utf-8")):
                for sel in (s.strip() for s in selectors.split(",")):
                    if ".sidebar.collapsed" in sel:
                        found += 1
                        if DESKTOP_ONLY not in media:
                            offenders.append("%s: %s @ %s" % (path.name, sel, media or "顶层"))
        assert found, "未找到折叠态规则"
        assert offenders == [], "这些折叠规则在抽屉宽度（≤1023px）下仍会生效：\n" + "\n".join(offenders)


class TestOnlyRouterWritesCollapsed:
    PATTERN = re.compile(r'getElementById\("sidebar"\)\s*\.classList\.\w+\([^)]*"collapsed"')

    def test_only_router_toggles_the_class(self):
        offenders = []
        for path in sorted(JS.rglob("*.js")):
            if path.relative_to(JS).as_posix() == "core/router.js":
                continue
            for m in self.PATTERN.finditer(path.read_text(encoding="utf-8")):
                offenders.append("%s: %s" % (path.relative_to(JS).as_posix(), m.group(0)))
        assert offenders == [], "折叠类只能经 router 的 syncSidebarCollapse 写入：\n" + "\n".join(offenders)

    def test_breakpoint_is_defined_once_in_router(self):
        router = (JS / "core" / "router.js").read_text(encoding="utf-8")
        assert router.count("const SIDEBAR_DESKTOP_MIN = 1024;") == 1
        assert "window.innerWidth <= 1023" not in router
        assert "window.innerWidth > 1023" not in router

    def test_callers_go_through_sync(self):
        assert "syncSidebarCollapse();" in (JS / "main.js").read_text(encoding="utf-8")
        assert "watchSidebarMode();" in (JS / "main.js").read_text(encoding="utf-8")
        settings = (JS / "pages" / "settings.js").read_text(encoding="utf-8")
        assert settings.count("syncSidebarCollapse();") == 2
