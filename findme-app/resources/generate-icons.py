#!/usr/bin/env python3
"""찾아줘 👀 앱 아이콘 · 스플래시 생성기

- resources/icon.png               1024  레거시 아이콘 (크림 스쿼클 + 눈)
- resources/icon-foreground.png    1024  어댑티브 아이콘 앞면 (투명 배경, 눈만)
- resources/icon-background.png    1024  어댑티브 아이콘 뒷면 (크림)
- resources/splash.png             2732  스플래시 (크림 + 배지 + 이름)
- resources/splash-dark.png        2732  다크 스플래시
- android/app/src/main/res/mipmap-*/ic_launcher.png, ic_launcher_round.png,
                                      ic_launcher_foreground.png
- android/app/src/main/res/drawable*/splash.png
- findme-store-docs/assets/app-icon-512.png, app-icon-1024.png

실행:  python3 resources/generate-icons.py
"""
import math
import os
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.dirname(HERE)
ROOT = os.path.dirname(APP)
RES = os.path.join(APP, "android/app/src/main/res")
STORE = os.path.join(ROOT, "findme-store-docs/assets")

CREAM = (250, 245, 236, 255)      # #FAF5EC
CREAM_SOFT = (255, 247, 233, 255)  # #FFF7E9
INK = (36, 30, 27, 255)           # #241E1B
WHITE = (255, 252, 246, 255)
CORAL = (255, 122, 89, 255)       # #FF7A59
CORAL_DEEP = (231, 95, 61, 255)   # #E75F3D
DARK_BG = (26, 21, 18, 255)       # #1A1512

FONT_JUA = os.path.join(APP, "www/fonts/Jua-Regular.ttf")


def font(size):
    try:
        return ImageFont.truetype(FONT_JUA, size)
    except Exception:
        return ImageFont.load_default()


def squircle(draw, box, radius, fill, outline=None, width=0):
    """둥근 사각형(스쿼클 느낌) — 모서리를 부드럽게."""
    x0, y0, x1, y1 = box
    draw.rounded_rectangle(box, radius=radius, fill=fill, outline=outline, width=width)


def draw_eyes(img, cx, cy, w, ink=INK, white=WHITE, coral=CORAL, with_sparkle=True):
    """눈 두 개를 그립니다. w = 눈 전체 너비."""
    d = ImageDraw.Draw(img)
    eye_w = w * 0.415
    eye_h = w * 0.465
    gap = w * 0.10
    ek = max(2, int(w * 0.042))          # 외곽선
    for i, ex in enumerate((cx - eye_w / 2 - gap / 2, cx + eye_w / 2 + gap / 2)):
        d.ellipse([ex - eye_w / 2, cy - eye_h / 2, ex + eye_w / 2, cy + eye_h / 2],
                  fill=white, outline=ink, width=ek)
    # 눈동자
    pr = eye_h * 0.235
    for i, ex in enumerate((cx - eye_w / 2 - gap / 2, cx + eye_w / 2 + gap / 2)):
        d.ellipse([ex - pr, cy + eye_h * 0.03 - pr, ex + pr, cy + eye_h * 0.03 + pr], fill=ink)
        gr = pr * 0.36
        gx = ex - pr * 0.32
        gy = cy + eye_h * 0.03 - pr * 0.40
        d.ellipse([gx - gr, gy - gr, gx + gr, gy + gr], fill=white)
    if with_sparkle:
        # 오른쪽 위 작은 코랄 별
        sx, sy = cx + w * 0.46, cy - w * 0.34
        s = w * 0.072
        pts = []
        for k in range(8):
            ang = math.pi / 2 * (k / 2.0)
            rr = s if k % 2 == 0 else s * 0.34
            pts.append((sx + rr * math.cos(ang - math.pi / 2), sy + rr * math.sin(ang - math.pi / 2)))
        d.polygon(pts, fill=coral)


def make_icon(size, bg=CREAM, margin=0.0, sparkle=True, border=True):
    """정사각 아이콘 (슈퍼샘플 4배로 그리고 줄입니다)."""
    S = size * 4
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    m = int(S * margin)
    box = [m, m, S - 1 - m, S - 1 - m]
    bw = int(S * 0.035) if border else 0
    squircle(d, box, radius=int((S - 2 * m) * 0.235), fill=bg, outline=INK if border else None, width=bw)
    draw_eyes(img, S / 2, S * 0.485, S * (1 - 2 * margin) * 0.62, with_sparkle=sparkle)
    return img.resize((size, size), Image.LANCZOS)


def make_round(size):
    img = make_icon(size * 4, margin=0.0)  # 크게 그린 뒤 원형으로 잘라 냅니다
    mask = Image.new("L", (size * 4, size * 4), 0)
    ImageDraw.Draw(mask).ellipse([0, 0, size * 4 - 1, size * 4 - 1], fill=255)
    out = Image.new("RGBA", (size * 4, size * 4), (0, 0, 0, 0))
    out.paste(img, (0, 0), mask)
    return out.resize((size, size), Image.LANCZOS)


def make_foreground(size):
    """어댑티브 아이콘 앞면 — 투명 배경에 눈만 (안전 영역 66% 안쪽)."""
    S = size * 4
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    draw_eyes(img, S / 2, S * 0.5, S * 0.42, with_sparkle=True)
    return img.resize((size, size), Image.LANCZOS)


def make_splash(w, h, dark=False):
    bg = DARK_BG if dark else CREAM
    ink = WHITE if dark else INK
    img = Image.new("RGBA", (w, h), bg)
    d = ImageDraw.Draw(img)
    # 배지
    badge_w = int(min(w, h) * 0.42)
    bx = (w - badge_w) // 2
    by = int(h * 0.40) - badge_w // 2
    box = [bx, by, bx + badge_w, by + badge_w]
    squircle(d, box, radius=int(badge_w * 0.24),
             fill=(58, 46, 34, 255) if dark else CREAM_SOFT,
             outline=ink, width=max(3, int(badge_w * 0.028)))
    draw_eyes(img, w / 2, by + badge_w * 0.47, badge_w * 0.6)
    # 이름
    try:
        f = font(int(badge_w * 0.30))
        text = "찾아줘"
        tw = d.textlength(text, font=f)
        d.text((w / 2 - tw / 2, by + badge_w * 1.14), text, font=f, fill=ink)
        f2 = font(int(badge_w * 0.11))
        sub = "잃어버리면 여기"
        sw = d.textlength(sub, font=f2)
        d.text((w / 2 - sw / 2, by + badge_w * 1.55), sub, font=f2,
               fill=(154, 136, 120, 255) if dark else (110, 95, 83, 255))
    except Exception:
        pass
    return img.convert("RGB")


def save(img, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path, "PNG")
    print("  ", os.path.relpath(path, ROOT))


def main():
    print("아이콘")
    save(make_icon(1024), os.path.join(HERE, "icon.png"))
    save(make_foreground(1024), os.path.join(HERE, "icon-foreground.png"))
    save(Image.new("RGBA", (1024, 1024), CREAM), os.path.join(HERE, "icon-background.png"))
    save(make_splash(2732, 2732), os.path.join(HERE, "splash.png"))
    save(make_splash(2732, 2732, dark=True), os.path.join(HERE, "splash-dark.png"))

    print("안드로이드 mipmap")
    dens = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
    for name, size in dens.items():
        base = os.path.join(RES, "mipmap-" + name)
        save(make_icon(size), os.path.join(base, "ic_launcher.png"))
        save(make_round(size), os.path.join(base, "ic_launcher_round.png"))
        save(make_foreground(int(size * 2.25)), os.path.join(base, "ic_launcher_foreground.png"))

    print("안드로이드 스플래시")
    ports = {"mdpi": (320, 480), "hdpi": (480, 800), "xhdpi": (720, 1280),
             "xxhdpi": (960, 1600), "xxxhdpi": (1280, 1920)}
    lands = {"mdpi": (480, 320), "hdpi": (800, 480), "xhdpi": (1280, 720),
             "xxhdpi": (1600, 960), "xxxhdpi": (1920, 1280)}
    save(make_splash(2732, 2732), os.path.join(RES, "drawable/splash.png"))
    for name, (w, h) in ports.items():
        save(make_splash(w, h), os.path.join(RES, "drawable-port-%s/splash.png" % name))
    for name, (w, h) in lands.items():
        save(make_splash(w, h), os.path.join(RES, "drawable-land-%s/splash.png" % name))

    print("웹 매니페스트 아이콘")
    www = os.path.join(APP, "www")
    save(make_icon(192), os.path.join(www, "icon-192.png"))
    save(make_icon(512), os.path.join(www, "icon-512.png"))

    print("스토어 아이콘")
    save(make_icon(512), os.path.join(STORE, "app-icon-512.png"))
    save(make_icon(1024), os.path.join(STORE, "app-icon-1024.png"))
    print("완료")


if __name__ == "__main__":
    main()
