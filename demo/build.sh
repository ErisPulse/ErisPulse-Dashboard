#!/bin/bash

set -e

# 1. 根目录 = /（仓库根）: PWD = repo, demo = repo/demo, static = repo/ErisPulse_Dashboard/static
# 2. 根目录 = /demo: PWD = repo/demo, demo = PWD, static = repo/ErisPulse_Dashboard/static
if [ -d "$PWD/ErisPulse_Dashboard" ]; then
  # 根目录是仓库根 /，直接使用
  REPO_ROOT="$PWD"
  DEMO_DIR="$REPO_ROOT/demo"
else
  # 根目录是 /demo，需上溯一级
  REPO_ROOT="$(cd .. && pwd)"
  DEMO_DIR="$PWD"
fi
STATIC_DIR="$REPO_ROOT/ErisPulse_Dashboard/static"

# 2.0 起前端拆分为 js/ 与 css/ 目录，构建同步整个目录树
echo "==> Syncing split frontend assets (js/ css/)..."
rm -rf "$DEMO_DIR/js" "$DEMO_DIR/css"
rm -f "$DEMO_DIR/dash.js" "$DEMO_DIR/dash.css"  # 1.x 单文件遗留
cp -r "$STATIC_DIR/js" "$DEMO_DIR/js"
cp -r "$STATIC_DIR/css" "$DEMO_DIR/css"

echo "==> Stripping /Dashboard/static/ prefixes in js/css..."
find "$DEMO_DIR/js" "$DEMO_DIR/css" -type f \( -name "*.js" -o -name "*.css" \) -print0 |
  xargs -0 sed -i 's|/Dashboard/static/||g'

echo "==> Generating index.html from dash.html..."
if [ -x "$STATIC_DIR/../../.venv/Scripts/python.exe" ]; then PY="$STATIC_DIR/../../.venv/Scripts/python.exe"
elif command -v python3 >/dev/null 2>&1; then PY=python3
elif command -v python >/dev/null 2>&1; then PY=python
elif command -v python.exe >/dev/null 2>&1; then PY=python.exe
elif command -v py >/dev/null 2>&1; then PY=py
else echo "!! python not found in PATH"; exit 1; fi
STATIC_DIR="$STATIC_DIR" DEMO_DIR="$DEMO_DIR" $PY - <<'PYEOF'
import os

static = os.environ["STATIC_DIR"]
demo = os.environ["DEMO_DIR"]

with open(os.path.join(static, "dash.html"), "r", encoding="utf-8") as f:
    html = f.read()

# 所有静态引用改为相对路径（css/*.css、js/main.js、res/i18n/*.js 等）
html = html.replace("/Dashboard/static/", "")

# mock.js 需在应用模块执行前加载：经典脚本先于 deferred module 运行，
# 注入到 </body> 前即可；带静态资源缓存版本，升级后不沿用旧 mock
import re as _re
_m = _re.search(r"\?v=(\d+)", html)
_ver = _m.group(1) if _m else ""
mock = '<script src="mock.js?v=%s"></script>\n' % _ver
html = html.replace("</body>", mock + "</body>", 1)

# Demo 提示：右下角一枚与主题同色的小胶囊，点 ✕ 关掉（关闭逻辑在 mock.js）
banner = """<style>
#demoBanner{display:none;position:fixed;right:14px;bottom:14px;z-index:9000;
  align-items:center;gap:8px;max-width:min(88vw,320px);padding:6px 8px 6px 12px;
  background:color-mix(in srgb,var(--bg-t) 92%,transparent);border:1px solid var(--bd);
  border-radius:999px;font-size:12px;line-height:1.5;color:var(--tx-s);
  box-shadow:0 6px 18px -10px rgba(0,0,0,.45);backdrop-filter:blur(6px)}
#demoBanner .demo-banner-text{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#demoBanner .demo-banner-link{color:var(--accent);text-decoration:none;font-weight:600;white-space:nowrap}
#demoBanner #demoBannerDismiss{flex:none;width:18px;height:18px;padding:0;border:none;border-radius:50%;
  background:transparent;color:var(--tx-t);font:inherit;font-size:12px;cursor:pointer;
  display:flex;align-items:center;justify-content:center}
#demoBanner #demoBannerDismiss:hover{background:var(--bg-s);color:var(--tx-p)}
@media (max-width: 640px){#demoBanner{left:10px;right:10px;bottom:10px;max-width:none}}
</style>
<div id="demoBanner">
<span class="demo-banner-text"><span aria-hidden="true">✦</span> 演示数据 · All data is simulated</span>
<a class="demo-banner-link" href="https://github.com/ErisPulse/ErisPulse-Dashboard" target="_blank" rel="noopener">源码</a>
<button type="button" id="demoBannerDismiss" aria-label="Dismiss">✕</button>
</div>
"""
html = html.replace("<body>", "<body>" + banner, 1)

with open(os.path.join(demo, "index.html"), "w", encoding="utf-8") as f:
    f.write(html)

print("✓ index.html generated")
PYEOF

echo "==> Copying resources..."
if [ -d "$STATIC_DIR/res" ]; then
    mkdir -p "$DEMO_DIR/res"
    cp -r "$STATIC_DIR/res/"* "$DEMO_DIR/res/" 2>/dev/null || true
fi

echo "==> Build complete!"
