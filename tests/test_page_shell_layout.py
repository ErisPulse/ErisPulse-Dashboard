"""页面外壳留白与收件箱布局的静态回归，外加标记 ⇄ 脚本的 id 契约。

盯住三类出过的回归：
1. 页面留白叠成两层。外壳固定（标题不随内容滚动）之后，留白由标题 margin 与
   .page-body 承担，.page 自身必须恒为 0；overrides.css / framework.css 里残留的
   .page padding 会与之叠加——PC 每侧 64px、手机每侧 44px，窄屏内容区被挤掉一大截。
2. 收件箱窄屏横向溢出。grid 的 1fr 等于 minmax(auto, 1fr)，列宽跟随内容最小宽度，
   nowrap 的长会话键把列撑宽后右侧按钮被裁。窄屏不建 grid，桌面列宽用 minmax(0, 1fr)。
3. 列表行被压扁。给行加 overflow:hidden 会让自动最小高度归零，纵向 flex 列里行会被
   压到比内容还矮；放不下时应该滚动。
"""

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
STATIC = ROOT / "ErisPulse_Dashboard" / "static"
CSS = STATIC / "css"

PAGE_ONLY_SELECTORS = {".page", ".content .page", '[data-density="compact"] .page'}


def _rules(text):
    """剥注释后产出 (选择器列表, 声明块)；只处理单层规则，媒体查询里的规则一并扫到"""
    text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
    for m in re.finditer(r"([^{}]+)\{([^{}]*)\}", text):
        selectors = [s.strip() for s in m.group(1).split(",") if s.strip()]
        yield selectors, m.group(2)


class TestPageShellGutter:
    def test_page_padding_is_zero_everywhere(self):
        offenders = []
        for path in sorted(CSS.glob("*.css")):
            for selectors, body in _rules(path.read_text(encoding="utf-8")):
                if not selectors or not all(s in PAGE_ONLY_SELECTORS for s in selectors):
                    continue
                for decl in re.findall(r"(?<![\w-])padding(?:-top|-right|-bottom|-left)?:\s*([^;]+);", body):
                    if decl.strip().replace("!important", "").strip() != "0":
                        offenders.append("%s: %s { padding: %s }" % (path.name, ",".join(selectors), decl.strip()))
        assert offenders == [], "这些规则给 .page 加了留白，会和外壳的标题 margin / .page-body 叠成两层：\n" + "\n".join(
            offenders
        )

    def test_shell_owns_the_gutter(self):
        layout = (CSS / "layout.css").read_text(encoding="utf-8")
        plain = re.sub(r"/\*.*?\*/", "", layout, flags=re.S)
        assert re.search(r"\.content \.page\s*\{\s*padding:\s*0\s*!important;", plain)
        # 窄屏（modules.css 以 ID 选择器给合并页写过 clamp）与紧凑密度都要被压过
        assert "--page-gx" in plain and "--page-gy" in plain
        title = re.search(r"\.page > \.page-title,\s*\.page > \.page-desc\s*\{([^}]*)\}", plain).group(1)
        assert "margin-left: var(--page-gx)" in title and "margin-right: var(--page-gx)" in title
        body = re.search(r"\.page > \.page-body\s*\{([^}]*)\}", plain).group(1)
        assert "padding: 0 var(--page-gx)" in body and "overflow-y: auto" in body and "min-height: 0" in body
        assert re.search(r"\.page > \.page-title\s*\{\s*margin-top:\s*var\(--page-gy\)", plain)
        # iOS 底部手势条：留白落在滚动内容末尾，而不是不滚动的 .page 上
        assert "env(safe-area-inset-bottom" in body
        assert ".page > .page-body" in (CSS / "overrides.css").read_text(encoding="utf-8")

    def test_mobile_gutter_is_single_layer(self):
        plain = re.sub(r"/\*.*?\*/", "", (CSS / "layout.css").read_text(encoding="utf-8"), flags=re.S)
        block = re.search(r"@media \(max-width: 1023px\)\s*\{\s*\.page\s*\{([^}]*)\}", plain).group(1)
        assert "--page-gx: 16px" in block and "--page-gy: 16px" in block

    def test_compact_density_sets_variables_not_padding(self):
        framework = (CSS / "framework.css").read_text(encoding="utf-8")
        block = re.search(r'\[data-density="compact"\] \.page\s*\{([^}]*)\}', framework).group(1)
        assert "padding" not in block and "--page-gx: 20px" in block and "--page-gy: 18px" in block

    def test_titleless_pages_get_top_gutter(self):
        plain = re.sub(r"/\*.*?\*/", "", (CSS / "layout.css").read_text(encoding="utf-8"), flags=re.S)
        block = re.search(r"\.page\.page-no-title > \.page-body\s*\{([^}]*)\}", plain).group(1)
        assert "padding-top: var(--page-gy)" in block
        router = (STATIC / "js" / "core" / "router.js").read_text(encoding="utf-8")
        assert 'pageEl.classList.add("page-no-title")' in router

    def test_page_skeleton_hides_content_while_loading(self):
        """骨架显示期间页内内容必须隐藏：页内浮层 z-index 可高于骨架，仅靠覆盖会叠显。"""
        plain = re.sub(r"/\*.*?\*/", "", (CSS / "layout.css").read_text(encoding="utf-8"), flags=re.S)
        block = re.search(
            r"\.page > \.page-body\.has-skeleton > :not\(\.page-skeleton\)\s*\{([^}]*)\}", plain
        ).group(1)
        assert "visibility: hidden" in block
        skel = re.search(r"\.page-skeleton\s*\{([^}]*)\}", plain).group(1)
        assert "background: transparent" in skel
        router = (STATIC / "js" / "core" / "router.js").read_text(encoding="utf-8")
        assert 'body.classList.add("has-skeleton")' in router
        assert 'body.classList.remove("has-skeleton")' in router

    def test_every_page_is_wrapped_at_boot(self):
        """默认首页在 HTML 里就带 active，不经过 go()——启动时必须统一包 .page-body。

        曾经只在 go() 里包：首次进入仪表盘时没有滚动容器，内容被 .page 的
        overflow:hidden 裁掉（首页无法滚动、鼠标滚轮无效），切页回来才恢复。
        """
        router = (STATIC / "js" / "core" / "router.js").read_text(encoding="utf-8")
        assert "export function ensureAllPageBodies()" in router
        fn = router[router.index("export function ensureAllPageBodies()") :]
        fn = fn[: fn.index("\n}\n")]
        assert 'document.querySelectorAll(".page")' in fn and "_ensurePageBody(p)" in fn
        # 两条进入路径都要兜住：已登录启动（main.js boot）、登录页首次进入（auth.js）
        for rel in ("js/main.js", "js/core/auth.js"):
            src = (STATIC / rel).read_text(encoding="utf-8")
            assert "ensureAllPageBodies()" in src, "%s 未在进入应用时包页面外壳" % rel


class TestTranscriptLayout:
    def _css(self):
        return (CSS / "transcript.css").read_text(encoding="utf-8")

    def test_desktop_columns_cannot_be_blown_out_by_content(self):
        css = self._css()
        block = re.search(r"\.transcript-layout\s*\{([^}]*)\}", css).group(1)
        assert "grid-template-columns: minmax(240px, 320px) minmax(0, 1fr)" in block
        # grid / flex 子项默认 min-width:auto：三个容器都要能收缩
        block = re.search(
            r"\.transcript-sessions,\s*\.transcript-detail,\s*\.transcript-msgs-card\s*\{([^}]*)\}", css
        ).group(1)
        assert "min-width: 0" in block

    def test_narrow_screens_do_not_use_grid(self):
        css = self._css()
        start = css.index("@media (max-width: 860px) {")
        block = css[start:]
        block = block[: block.index("\n@media (max-width: 768px)")]
        assert "grid-template-columns" not in block, "窄屏不建 grid：1fr 的最小宽度跟随内容，长会话键会把列撑宽"
        assert "#p-transcript .page-body" in block and "display: flex" in block
        # 头部动作收进「更多」菜单，会话标题整行换行
        assert ".tr-desktop-actions" in block and "display: none" in block
        assert ".tr-detail-sub" in block and "white-space: normal" in block and "overflow-wrap: anywhere" in block

    def test_lists_scroll_internally_and_rows_keep_height(self):
        css = self._css()
        for sel in (".transcript-session-list", ".transcript-msg-list"):
            block = re.search(re.escape(sel) + r"\s*\{([^}]*)\}", css).group(1)
            assert "overflow-y: auto" in block, sel
        session = re.search(r"\.tr-session\s*\{([^}]*)\}", css).group(1)
        assert "flex-shrink: 0" in session
        bubble = re.search(r"\.tr-bubble\s*\{([^}]*)\}", css).group(1)
        assert "min-width: 0" in bubble and "max-width: 78%" in bubble and "overflow-wrap: anywhere" in bubble
        trace = re.search(r"\.tr-trace-id\s*\{([^}]*)\}", css).group(1)
        assert "overflow-wrap: anywhere" in trace, "长 trace_id 要折行，不能把横幅撑宽"
        banner = re.search(r"\.tr-trace-banner\s*\{([^}]*)\}", css).group(1)
        assert "flex-wrap: wrap" in banner

    def test_typing_state_never_fixes_list_height(self):
        """键盘态只能降低最小高度：钉死高度会在状态残留时让卡片下半截全空。

        曾经 `.tr-typing .transcript-msg-list { flex: 0 0 auto; height: 88px }`：
        点过发送区里的下拉（mousedown 被 preventDefault，焦点不转移）后 class 卡住，
        消息列表永远只剩一条，发送区下方空一大块。
        """
        css = self._css()
        block = re.search(r"\.transcript-layout\.tr-typing \.transcript-msg-list\s*\{([^}]*)\}", css).group(1)
        assert "height:" not in block.replace("min-height:", ""), "键盘态不能给列表定高"
        assert "flex:" not in block, "键盘态不能改 flex 基准，列表必须继续吃满剩余高度"
        assert "min-height: 48px" in block
        js = (STATIC / "js" / "pages" / "transcript.js").read_text(encoding="utf-8")
        assert 'pointerdown' in js, "软键盘被系统收起时不一定有 blur，需要点发送区以外的兜底"
        assert 'input.addEventListener("focus"' in js, "只有正文输入框聚焦才算输入态（点下拉按钮不算）"


class TestMarkupScriptContract:
    """transcript.js / events.js 里按 id 取的节点必须真实存在（拼错或改名会静默失效）"""

    @staticmethod
    def _ids(path):
        return set(re.findall(r'\bid="([A-Za-z0-9_-]+)"', path.read_text(encoding="utf-8")))

    def test_transcript_script_ids_exist_in_markup(self):
        html = self._ids(STATIC / "dash.html")
        js = (STATIC / "js" / "pages" / "transcript.js").read_text(encoding="utf-8")
        html |= set(re.findall(r'\bid="([A-Za-z0-9_-]+)"', js))  # 模态里现建的输入框
        missing = sorted(
            i
            for i in set(re.findall(r'(?:_trEl|getElementById)\("([A-Za-z0-9_-]+)"\)', js))
            if i not in html
        )
        assert missing == [], "transcript.js 取不到这些节点：%s" % missing

    def test_every_outbound_handler_is_exported(self):
        js = (STATIC / "js" / "pages" / "transcript.js").read_text(encoding="utf-8")
        html = (STATIC / "dash.html").read_text(encoding="utf-8")
        start = html.index('id="transcriptMsgsCard"')
        card = html[start : html.index('<div class="page" id="p-logs">')]
        handlers = set(re.findall(r'on(?:click|change|input|keydown)="([A-Za-z0-9_]+)\(', card))
        for handler in handlers:
            assert re.search(r"export (?:async )?function %s\(" % handler, js), "内联处理器 %s 没有导出到 window" % handler

    def test_builder_prefill_targets_exist_in_markup(self):
        html = self._ids(STATIC / "dash.html")
        js = (STATIC / "js" / "pages" / "events.js").read_text(encoding="utf-8")
        prefill = js[js.index("function applyBuilderPrefill()") : js.index("export function builderOpenTranscript")]
        missing = sorted(i for i in set(re.findall(r'getElementById\("([A-Za-z0-9_-]+)"\)', prefill)) if i not in html)
        assert missing == [], "构建器预填取不到这些节点：%s" % missing

    def test_builder_reads_segment_field_names_of_real_backend(self):
        """消息段字段名后端是 name/type/required（不是 key/label）"""
        js = (STATIC / "js" / "pages" / "events.js").read_text(encoding="utf-8")
        assert "f.name" in js and "f.required" in js
