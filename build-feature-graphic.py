#!/usr/bin/env python3
"""찾아줘 👀 — Google Play 기능 그래픽(1024×500) 만들기

실제 앱 화면의 집 지도(#houseSvg)를 그대로 캡처해 배너에 넣습니다.
실행: python3 findme-store-docs/build-feature-graphic.py
결과: findme-store-docs/assets/feature-graphic-1024x500.png
"""
import json, os, shutil, sys
from PIL import Image, ImageDraw, ImageFont

ROOT = "/workspace"
APP = os.path.join(ROOT, "findme-app")
WWW = os.path.join(APP, "www")
TEST = os.path.join(ROOT, "findme-qa/www-test")
HERE = os.path.join(ROOT, "findme-store-docs")
ASSETS = os.path.join(HERE, "assets")
SHOT = "/workspace/findme-qa/_house.png"

JUA = os.path.join(APP, "www/fonts/Jua-Regular.ttf")
NOTO = os.path.join(HERE, "fonts/NotoSansKR-500.ttf")

CREAM = (250, 245, 236)
CREAM_SOFT = (255, 247, 233)
INK = (36, 30, 27)
SUB = (110, 95, 83)
MUTE = (162, 144, 127)
CORAL = (238, 107, 77)
CORAL_SOFT = (255, 230, 222)
SAGE = (60, 141, 115)
SAGE_SOFT = (225, 240, 233)


def capture_house():
    # www 를 복사하고 vendor/supabase.js 를 목으로 바꾼 테스트 사본을 사용합니다.
    from playwright.sync_api import sync_playwright
    seed_mod = {}
    sys.path.insert(0, os.path.join(ROOT, "findme-qa"))
    if os.path.isdir(TEST):
        shutil.rmtree(TEST)
    shutil.copytree(WWW, TEST)
    shutil.copy(os.path.join(ROOT, "findme-qa/mock_supabase.js"), os.path.join(TEST, "vendor/supabase.js"))

    # 테스트 시드 (flow_test.py 와 같은 가족·물건)
    src = open(os.path.join(ROOT, "findme-qa/flow_test.py"), encoding="utf-8").read()
    head = src.split("console = []")[0]
    g = {}
    exec(compile(head, "seed", "exec"), g)
    seed = g["SEED"]
    user = g["USER"]

    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={"width": 390, "height": 900}, device_scale_factor=4,
                            is_mobile=True, has_touch=True, locale="ko-KR")
        ctx.add_init_script("window.__MOCK_SEED = %s;" % json.dumps(seed, ensure_ascii=False))
        ctx.add_init_script("window.__MOCK_SESSION = %s;" % json.dumps({"user": user, "access_token": "mock"}, ensure_ascii=False))
        page = ctx.new_page()
        page.goto("file://" + os.path.join(TEST, "index.html"))
        page.wait_for_timeout(1100)
        el = page.query_selector("#mapCard")
        el.screenshot(path=SHOT)
        b.close()


def f(path, size):
    return ImageFont.truetype(path, size)


def rounded(img, radius):
    mask = Image.new("L", img.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, img.size[0] - 1, img.size[1] - 1], radius=radius, fill=255)
    out = Image.new("RGBA", img.size, (0, 0, 0, 0))
    out.paste(img, (0, 0), mask)
    return out


def shadow(size, radius, blur=26, alpha=38):
    w, h = size
    pad = blur * 3
    base = Image.new("RGBA", (w + pad * 2, h + pad * 2), (0, 0, 0, 0))
    d = ImageDraw.Draw(base)
    d.rounded_rectangle([pad, pad + blur // 2, pad + w, pad + h + blur // 2], radius=radius, fill=(36, 30, 27, alpha))
    from PIL import ImageFilter
    return base.filter(ImageFilter.GaussianBlur(blur))


def build():
    W, H = 1024, 500
    img = Image.new("RGB", (W, H), CREAM)
    d = ImageDraw.Draw(img)

    # 배경 — 따뜻한 크림 + 아주 옅은 원
    d.ellipse([-180, -220, 380, 320], fill=(255, 251, 244))
    d.ellipse([700, 250, 1180, 720], fill=CREAM_SOFT)

    # 집 카드 (오른쪽)
    house = Image.open(SHOT).convert("RGBA")
    target_h = 556
    scale = target_h / house.size[1]
    house = house.resize((int(house.size[0] * scale), target_h), Image.LANCZOS)
    house = rounded(house, 44)
    hx = W - house.size[0] - 18
    hy = 30
    sh = shadow(house.size, 44, blur=26, alpha=34)
    img.paste(sh, (hx - 78 + 6, hy - 78 + 8), sh)
    img.paste(house, (hx, hy), house)

    # 왼쪽 글
    x = 56
    badge = Image.new("RGBA", (132, 108), (0, 0, 0, 0))
    bd = ImageDraw.Draw(badge)
    bd.rounded_rectangle([0, 0, 131, 107], radius=30, fill=(255, 243, 214), outline=INK, width=5)
    # 눈 두 개
    for ex in (44, 88):
        bd.ellipse([ex - 22, 34, ex + 22, 80], fill=(255, 252, 246), outline=INK, width=4)
        bd.ellipse([ex - 10, 47, ex + 10, 67], fill=INK)
        bd.ellipse([ex - 6, 51, ex + 1, 58], fill=(255, 252, 246))
    img.paste(badge, (x, 62), badge)

    fy = 196
    f_title = f(JUA, 82)
    f_sub = f(JUA, 34)
    f_body = f(NOTO, 19)
    f_chip = f(JUA, 19)

    d = ImageDraw.Draw(img)
    d.text((x + 152, 74), "찾아줘", font=f(JUA, 66), fill=INK)

    # 문구 (요청한 그대로)
    lines = ["가족이 함께 찾고,", "사진으로 기억하는", "우리 집 물건 지도"]
    yy = 208
    for i, line in enumerate(lines):
        d.text((x, yy), line, font=f_sub if i < 2 else f(JUA, 40), fill=INK if i == 2 else SUB)
        yy += 46 if i < 2 else 56

    # 작은 칩 3개
    chips = [("가족 공유", SAGE_SOFT, SAGE), ("사진으로 등록", CORAL_SOFT, CORAL), ("AI 자동 인식", (255, 243, 214), (154, 91, 19))]
    cx = x
    cy = yy + 28
    for text, bg, fg in chips:
        tw = d.textlength(text, font=f_chip)
        d.rounded_rectangle([cx, cy, cx + tw + 30, cy + 38], radius=19, fill=bg)
        d.text((cx + 15, cy + 9), text, font=f_chip, fill=fg)
        cx += tw + 42

    out = os.path.join(ASSETS, "feature-graphic-1024x500.png")
    img.save(out, "PNG")
    print("saved", out, img.size)


if __name__ == "__main__":
    capture_house()
    build()
