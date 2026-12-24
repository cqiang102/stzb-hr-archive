"""生成模拟的「率土之滨同盟成员列表」截图，用于验证 OCR 链路。

用法: python3 tools/make_mock.py
输出: data/mock/S1.png ~ S4.png
"""
from __future__ import annotations

import os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "mock")

FONT_CANDIDATES = [
    "/System/Library/Fonts/STHeiti Medium.ttc",
    "/System/Library/Fonts/Hiragino Sans GB.ttc",
    "/System/Library/Fonts/STHeiti Light.ttc",
]


def get_font(size: int) -> ImageFont.FreeTypeFont:
    for p in FONT_CANDIDATES:
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                continue
    return ImageFont.load_default()


W, H = 520, 940
BG_TOP = (43, 32, 26)
BG_BOT = (30, 22, 18)
GOLD = (217, 190, 122)
GOLD_DIM = (160, 140, 96)
RED = (176, 74, 58)
GREEN = (120, 160, 110)

# 各赛季的成员名单（模拟真实场景）：
# S1: 5 人入团
# S2: 「北凉铁骑」改名「北凉丨铁骑」；「小满」没玩（断档开始）；「阿九」退团（永不回归）
# S3: 「小满」仍未回归；新成员「长安月」「青山客」加入
# S4: 「小满」回归；「青山客」没玩；「长安月」改名「长安丨月」
SEASONS = {
    "S1": [
        ("盟主", "丶山河故人", 38650),
        ("副团长", "北凉铁骑", 31200),
        ("官员", "小满", 28900),
        ("官员", "阿九", 24100),
        ("成员", "断刃", 19800),
    ],
    "S2": [
        ("盟主", "丶山河故人", 42100),
        ("副团长", "北凉丨铁骑", 35800),
        ("官员", "阿九", 26600),
        ("成员", "断刃", 22400),
        ("成员", "夜航船", 18500),
    ],
    "S3": [
        ("盟主", "丶山河故人", 46300),
        ("副团长", "北凉丨铁骑", 39100),
        ("成员", "断刃", 25500),
        ("成员", "夜航船", 21200),
        ("成员", "长安月", 19800),
        ("成员", "青山客", 17600),
    ],
    "S4": [
        ("盟主", "丶山河故人", 51200),
        ("副团长", "北凉丨铁骑", 43700),
        ("官员", "小满", 28900),
        ("成员", "断刃", 30100),
        ("成员", "夜航船", 24800),
        ("成员", "长安丨月", 23600),
    ],
}


def render(season: str, rows) -> str:
    img = Image.new("RGB", (W, H), BG_TOP)
    d = ImageDraw.Draw(img)
    # 渐变背景
    for y in range(H):
        t = y / H
        c = tuple(int(BG_TOP[i] * (1 - t) + BG_BOT[i] * t) for i in range(3))
        d.line([(0, y), (W, y)], fill=c)

    f_title = get_font(34)
    f_sub = get_font(20)
    f_name = get_font(30)
    f_role = get_font(19)
    f_num = get_font(22)

    # 顶栏
    d.rectangle([0, 0, W, 86], fill=(54, 40, 30))
    d.line([(0, 86), (W, 86)], fill=GOLD_DIM, width=2)
    d.text((24, 24), f"同盟成员  ·  {season}", font=f_title, fill=GOLD)
    d.text((W - 118, 34), "成员列表", font=f_sub, fill=GOLD_DIM)

    # 表头
    d.text((24, 106), "官职", font=f_sub, fill=GOLD_DIM)
    d.text((128, 106), "名字", font=f_sub, fill=GOLD_DIM)
    d.text((W - 130, 106), "势力值", font=f_sub, fill=GOLD_DIM)

    y = 146
    row_h = 128
    for role, name, power in rows:
        # 行卡片
        d.rounded_rectangle([16, y, W - 16, y + row_h - 14], radius=10, fill=(58, 43, 33), outline=(96, 76, 54), width=1)
        # 官职徽章
        badge_w = 78
        d.rounded_rectangle([32, y + 34, 32 + badge_w, y + 70], radius=6, fill=(96, 44, 34) if role != "成员" else (70, 58, 42))
        d.text((32 + badge_w // 2, y + 52), role, font=f_role, fill=GOLD if role != "成员" else GOLD_DIM, anchor="mm")
        # 名字
        d.text((128, y + 30), name, font=f_name, fill=(236, 226, 202))
        # 势力值
        d.text((W - 34, y + 34), f"{power:,}", font=f_num, fill=GREEN, anchor="ra")
        # 小标注
        d.text((128, y + 76), "本赛季在团", font=f_role, fill=GOLD_DIM)
        y += row_h

    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, f"{season}.png")
    img.save(path)
    return path


if __name__ == "__main__":
    for s, rows in SEASONS.items():
        p = render(s, rows)
        print("saved", p)
