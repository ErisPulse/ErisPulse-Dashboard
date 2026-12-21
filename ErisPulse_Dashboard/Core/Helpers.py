"""无状态工具与模块级常量（供 Core 包各分区共用）"""

import re
import threading

# 前端语言键 -> 框架 i18n 语言码（框架仅支持 5 语言并按就近原则映射）
VIEW_LANG_KEY_TO_I18N = {
    "zh": "zh-CN",
    "zh-TW": "zh-TW",
    "en": "en",
    "ja": "ja",
    "ru": "ru",
}

# 解析模块视窗 i18n 引用时，需临时切换框架语言，全程加锁保证线程安全
_VIEW_I18N_LOCK = threading.RLock()

# PEP 440：[N!]N(.N)*[{a|b|rc}N][.postN][.devN][+local]
# 兼容连字符/下划线分隔与 alpha/beta/pre/preview/rev/r 别名、隐式 post（1.0-1）
_PEP440_RE = re.compile(
    r"""^\s*v?
    (?:(?P<epoch>\d+)!)?
    (?P<release>\d+(?:\.\d+)*)
    (?:[-_.]?(?P<pre_l>alpha|beta|preview|pre|a|b|c|rc)[-_.]?(?P<pre_n>\d+)?)?
    (?:[-_.]?(?P<post_l>post|rev|r)[-_.]?(?P<post_n>\d+)?|-(?P<post_implicit>\d+))?
    (?:[-_.]?(?P<dev_l>dev)[-_.]?(?P<dev_n>\d+)?)?
    (?:\+(?P<local>[a-z0-9]+(?:[-_.][a-z0-9]+)*))?
    \s*$
    """,
    re.IGNORECASE | re.VERBOSE,
)


class _CoreHelpers:
    """无状态工具函数集合（不依赖实例，供 Main 各分区调用）"""

    @staticmethod
    def _parse_pep440(v):
        """按 PEP 440 解析版本串；无法解析返回 None"""
        if v is None:
            return None
        m = _PEP440_RE.match(str(v))
        if not m:
            return None
        release_raw = [int(x) for x in m.group("release").split(".")]
        release = list(release_raw)
        while release and release[-1] == 0:
            release.pop()
        pre = None
        pre_l = m.group("pre_l")
        if pre_l is not None:
            rank = {
                "a": 0,
                "alpha": 0,
                "b": 1,
                "beta": 1,
                "c": 2,
                "rc": 2,
                "pre": 2,
                "preview": 2,
            }[pre_l.lower()]
            pre = (rank, int(m.group("pre_n") or 0))
        if m.group("post_l") is not None:
            post = int(m.group("post_n") or 0)
        elif m.group("post_implicit") is not None:
            post = int(m.group("post_implicit"))
        else:
            post = None
        dev = int(m.group("dev_n") or 0) if m.group("dev_l") is not None else None
        local = m.group("local")
        return {
            "epoch": int(m.group("epoch") or 0),
            "release": tuple(release),
            "release_raw": tuple(release_raw),
            "pre": pre,
            "post": post,
            "dev": dev,
            "local": local.lower() if local else None,
        }

    @classmethod
    def _canonicalize_pep440(cls, v: str):
        """规范化版本号为 PEP 440 标准形式（如 1.0-1 → 1.0.post1）；无法解析返回 None"""
        parsed = cls._parse_pep440(v)
        if parsed is None:
            return None
        out = ""
        if parsed["epoch"]:
            out += f"{parsed['epoch']}!"
        out += ".".join(str(x) for x in parsed["release_raw"])
        pre = parsed["pre"]
        if pre is not None:
            out += ("a", "b", "rc")[pre[0]] + str(pre[1])
        if parsed["post"] is not None:
            out += f".post{parsed['post']}"
        if parsed["dev"] is not None:
            out += f".dev{parsed['dev']}"
        if parsed["local"] is not None:
            segs = [
                str(int(seg)) if seg.isdigit() else seg
                for seg in re.split(r"[-_.]", parsed["local"])
            ]
            out += "+" + ".".join(segs)
        return out

    @classmethod
    def _pep440_sort_key(cls, v: str) -> tuple:
        """
        生成 PEP-440 感知的版本排序键（epoch > release > pre > post > dev > local）。

        与 packaging.version.Version 行为一致，但容错：无法解析的字符串不会抛异常，
        排在有解析结果的版本之前，避免单个异常版本导致整体排序失效。

        :param v: str 版本字符串
        :return: tuple 排序键
        """
        parsed = cls._parse_pep440(v)
        if parsed is None:
            return (0, str(v))
        pre = parsed["pre"]
        post = parsed["post"]
        dev = parsed["dev"]
        if pre is None and post is None and dev is not None:
            pre_key = (-1, 0, 0)
        elif pre is None:
            pre_key = (1, 0, 0)
        else:
            pre_key = (0, pre[0], pre[1])
        post_key = -1 if post is None else post
        dev_key = (1, 0) if dev is None else (0, dev)
        local = parsed["local"]
        if local is None:
            local_key = ()
        else:
            local_key = tuple(
                (1, int(seg)) if seg.isdigit() else (0, seg)
                for seg in re.split(r"[-_.]", local)
            )
        return (
            1,
            parsed["epoch"],
            parsed["release"],
            pre_key,
            post_key,
            dev_key,
            local_key,
        )

    @classmethod
    def _is_pep440_prerelease(cls, v: str) -> bool:
        """PEP 440 预发布判定（含 dev/pre；post 正式版不属于预发布）"""
        parsed = cls._parse_pep440(v)
        if parsed is None:
            return bool(
                re.search(
                    r"[-_.]?(?:a|alpha|b|beta|c|rc|pre|preview|dev)(?:[-_.]?\d+)?$",
                    str(v),
                    re.I,
                )
            )
        return parsed["pre"] is not None or parsed["dev"] is not None

    @staticmethod
    def _display_width(s: str) -> int:
        """计算字符串的显示宽度（CJK 字符算 2 列）"""
        import unicodedata

        w = 0
        for ch in s:
            w += 2 if unicodedata.east_asian_width(ch) in ("W", "F") else 1
        return w

    @classmethod
    def _pad_banner(cls, text: str, width: int) -> str:
        """按显示宽度右填充空格，对齐表格边框（兼容 CJK）"""
        pad = width - cls._display_width(text)
        return text + (" " * pad if pad > 0 else "")

    @staticmethod
    def _fmt_uptime(s):
        d, s = divmod(int(s), 86400)
        h, s = divmod(s, 3600)
        m, s = divmod(s, 60)
        if d:
            return f"{d}d {h}h {m}m"
        if h:
            return f"{h}h {m}m"
        if m:
            return f"{m}m {s}s"
        return f"{s}s"

    @staticmethod
    def _packages_contain_dashboard(packages: list[str]) -> bool:
        """判断升级包列表是否包含 Dashboard 自身（兼容 wheel 文件名/带版本号/git URL 形式）"""
        for p in packages or []:
            name = p.split("==", 1)[0].strip().lower().replace("_", "-")
            if name == "erispulse-dashboard" or name.startswith("erispulse-dashboard-"):
                return True
            # git+https://.../ErisPulse-Dashboard(.git) 等直装形式，pip 安装前无法得知项目名
            if name.startswith("git+") and "erispulse-dashboard" in name:
                return True
        return False

    @staticmethod
    def _json_safe(value, _depth: int = 0):
        """深度净化为可 JSON 序列化的结构（拓扑元数据含类对象等）"""
        if _depth > 12:
            return str(value)
        if value is None or isinstance(value, (str, int, float, bool)):
            return value
        if isinstance(value, dict):
            return {
                str(k): _CoreHelpers._json_safe(v, _depth + 1)
                for k, v in value.items()
            }
        if isinstance(value, (list, tuple, set)):
            return [_CoreHelpers._json_safe(v, _depth + 1) for v in value]
        if isinstance(value, type):
            return getattr(value, "__name__", str(value))
        return str(value)
