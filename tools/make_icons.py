"""生成「率土人事档案」品牌 logo 资源（朱红宋体印章「率」）。

产出（全部覆盖式写入）：
- Android 启动图标：app/src/main/res/mipmap-*/ic_launcher.png、ic_launcher_round.png、ic_launcher_foreground.png（自适应图标前景）
- 启动闪屏：app/src/main/res/drawable*/splash.png（竖屏/横屏各 5 档 + 默认 480x320）
- 预览图：docs/screenshots/logo.png

需要 playwright + 系统 Chrome（用本机 Songti SC 渲染「率」字）。
运行: /opt/anaconda3/bin/python tools/make_icons.py
"""
from __future__ import annotations

import os
import sys

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RES = os.path.join(ROOT, "client", "android", "app", "src", "main", "res")
SHOTS = os.path.join(ROOT, "docs", "screenshots")

# 品牌色（与 client/www/style.css 一致）
RED_HI = "#b74a37"
RED_LO = "#8c2f23"
CREAM = "#fdf6e8"
INK = "#2a231b"
INK3 = "#8f8270"
PAPER = "#f4eee1"

SERIF = "'Songti SC','STSong','Songti TC','Noto Serif SC',serif"
SANS = "-apple-system,'PingFang SC','Hiragino Sans GB','Microsoft YaHei',sans-serif"

# 圆角方形印章（legacy 启动图标用；viewBox 192）
MARK_SQUARE = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192" width="100%" height="100%">
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="{RED_HI}"/><stop offset="1" stop-color="{RED_LO}"/>
  </linearGradient></defs>
  <rect width="192" height="192" rx="44" fill="url(#g)"/>
  <rect x="10" y="10" width="172" height="172" rx="36" fill="none" stroke="{CREAM}" stroke-opacity=".45" stroke-width="4"/>
  <text x="96" y="132" text-anchor="middle" font-family="{SERIF}" font-weight="700" font-size="104" fill="{CREAM}">率</text>
</svg>"""

# 圆形印章（round 启动图标用；viewBox 192）
MARK_ROUND = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192" width="100%" height="100%">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="{RED_HI}"/><stop offset="1" stop-color="{RED_LO}"/>
    </linearGradient>
    <clipPath id="c"><circle cx="96" cy="96" r="96"/></clipPath>
  </defs>
  <g clip-path="url(#c)">
    <rect width="192" height="192" fill="url(#g)"/>
    <circle cx="96" cy="96" r="79" fill="none" stroke="{CREAM}" stroke-opacity=".45" stroke-width="4"/>
    <text x="96" y="130" text-anchor="middle" font-family="{SERIF}" font-weight="700" font-size="100" fill="{CREAM}">率</text>
  </g>
</svg>"""

# 自适应图标前景（108dp 画布；内容落在中心 66dp 安全区内；背景由 @color/ic_launcher_background 朱红铺满）
MARK_FG = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108" width="100%" height="100%">
  <rect x="23.5" y="23.5" width="61" height="61" rx="16.5" fill="none" stroke="{CREAM}" stroke-opacity=".45" stroke-width="1.8"/>
  <text x="54" y="67.2" text-anchor="middle" font-family="{SERIF}" font-weight="700" font-size="36" fill="{CREAM}">率</text>
</svg>"""


def icon_html(inner: str) -> str:
    return f"""<!doctype html><html><head><meta charset="utf-8"><style>
html,body{{margin:0;padding:0;background:transparent;overflow:hidden}}
svg{{display:block}}
</style></head><body>{inner}</body></html>"""


def splash_html(w: int, h: int) -> str:
    k = min(w, h) / 1000.0
    mark = int(300 * k)
    word = int(86 * k)
    cap = int(30 * k)
    gap = int(50 * k)
    seal = MARK_SQUARE.replace('width="100%" height="100%"', f'width="{mark}" height="{mark}"')
    return f"""<!doctype html><html><head><meta charset="utf-8"><style>
html,body{{margin:0;padding:0;width:{w}px;height:{h}px;overflow:hidden}}
body{{
  background:
    radial-gradient({int(w*0.9)}px {int(h*0.4)}px at 85% -10%, rgba(154,122,53,.09), transparent 60%),
    radial-gradient({int(w*0.8)}px {int(h*0.4)}px at -10% 110%, rgba(166,61,47,.07), transparent 60%),
    {PAPER};
  display:flex;align-items:center;justify-content:center;
}}
.box{{display:flex;flex-direction:column;align-items:center;transform:translateY({-int(24*k)}px)}}
.word{{margin-top:{gap}px;font-family:{SERIF};font-weight:700;font-size:{word}px;letter-spacing:{int(8*k)}px;
  color:{INK};line-height:1.15;white-space:nowrap;text-indent:{int(8*k)}px}}
.cap{{margin-top:{int(18*k)}px;font-family:{SANS};font-size:{cap}px;letter-spacing:{int(3*k)}px;color:{INK3};white-space:nowrap}}
</style></head><body>
<div class="box">{seal}<div class="word">率土人事档案</div><div class="cap">率土之滨 · 团人事档案</div></div>
</body></html>"""


def preview_html() -> str:
    import html as _html

    ic = lambda s: MARK_SQUARE.replace('width="100%" height="100%"', f'width="{s}px" height="{s}px"')
    p1 = _html.escape(splash_html(480, 800), quote=True)
    p2 = _html.escape(splash_html(800, 480), quote=True)
    return f"""<!doctype html><html><head><meta charset="utf-8"><style>
html,body{{margin:0;padding:0;background:{PAPER};}}
body{{width:960px;padding:36px 40px;box-sizing:border-box;font-family:{SANS}}}
h4{{font-family:{SANS};font-size:13px;color:{INK3};font-weight:500;margin:0 0 12px;letter-spacing:1px}}
.row{{display:flex;align-items:flex-end;gap:28px;margin-bottom:32px}}
.shots{{display:flex;gap:26px;align-items:flex-start}}
.shot{{border:1px solid #ddd2bb;border-radius:14px;overflow:hidden;box-shadow:0 8px 22px -14px rgba(60,44,20,.4);background:#fff;width:384px;height:640px}}
.shot.wide{{width:640px;height:384px}}
iframe{{display:block;border:0;transform-origin:0 0}}
.fgbox{{width:108px;height:108px;border-radius:24px;background:{RED_HI};display:inline-block;overflow:hidden}}
</style></head><body>
<h4>启动图标（192 / 96 / 48 · 自适应前景 108 叠在朱红底上）</h4>
<div class="row">{ic(192)}{ic(96)}{ic(48)}<span class="fgbox">{MARK_FG}</span></div>
<h4>闪屏（竖屏 480×800 缩至 384×640 · 横屏 800×480 缩至 640×384）</h4>
<div class="shots">
  <div class="shot"><iframe width="480" height="800" style="transform:scale(.8)" srcdoc="{p1}"></iframe></div>
  <div class="shot wide"><iframe width="800" height="480" style="transform:scale(.8)" srcdoc="{p2}"></iframe></div>
</div>
</body></html>"""


def main():
    targets = []  # (relpath, w, h, kind, html)
    # 1) legacy 启动图标
    launcher = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
    for d, s in launcher.items():
        targets.append((f"mipmap-{d}/ic_launcher.png", s, s, "alpha", icon_html(MARK_SQUARE)))
        targets.append((f"mipmap-{d}/ic_launcher_round.png", s, s, "alpha", icon_html(MARK_ROUND)))
    # 2) 自适应图标前景（108dp 的 1/1.5/2/3/4 倍）
    fg = {"mdpi": 108, "hdpi": 162, "xhdpi": 216, "xxhdpi": 324, "xxxhdpi": 432}
    for d, s in fg.items():
        targets.append((f"mipmap-{d}/ic_launcher_foreground.png", s, s, "alpha", icon_html(MARK_FG)))
    # 3) 闪屏
    splash = {
        "drawable/splash.png": (480, 320),
        "drawable-port-mdpi/splash.png": (320, 480),
        "drawable-port-hdpi/splash.png": (480, 800),
        "drawable-port-xhdpi/splash.png": (720, 1280),
        "drawable-port-xxhdpi/splash.png": (960, 1600),
        "drawable-port-xxxhdpi/splash.png": (1280, 1920),
        "drawable-land-mdpi/splash.png": (480, 320),
        "drawable-land-hdpi/splash.png": (800, 480),
        "drawable-land-xhdpi/splash.png": (1280, 720),
        "drawable-land-xxhdpi/splash.png": (1600, 960),
        "drawable-land-xxxhdpi/splash.png": (1920, 1280),
    }
    for rel, (w, h) in splash.items():
        targets.append((rel, w, h, "opaque", splash_html(w, h)))

    n = 0
    with sync_playwright() as p:
        b = p.chromium.launch(channel="chrome", headless=True, args=["--no-sandbox", "--disable-gpu"])
        for rel, w, h, kind, html in targets:
            pg = b.new_page(viewport={"width": w, "height": h}, device_scale_factor=1)
            pg.set_content(html)
            pg.evaluate("() => document.fonts.ready")
            pg.wait_for_timeout(120)
            out = os.path.join(RES, rel)
            os.makedirs(os.path.dirname(out), exist_ok=True)
            pg.screenshot(path=out, omit_background=(kind == "alpha"), clip={"x": 0, "y": 0, "width": w, "height": h})
            pg.close()
            n += 1
        # 预览图
        pg = b.new_page(viewport={"width": 960, "height": 1240}, device_scale_factor=1)
        pg.set_content(preview_html())
        pg.evaluate("() => document.fonts.ready")
        pg.wait_for_timeout(600)
        os.makedirs(SHOTS, exist_ok=True)
        pg.screenshot(path=os.path.join(SHOTS, "logo.png"), full_page=True)
        pg.close()
        b.close()
    print(f"generated {n} images -> {RES}")
    print("preview ->", os.path.join(SHOTS, "logo.png"))


if __name__ == "__main__":
    sys.exit(main())
