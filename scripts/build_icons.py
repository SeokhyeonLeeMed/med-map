"""사이트 로고(public/favicon.svg 와 같은 모양)로 웹앱 아이콘을 만든다.

    python -I scripts/build_icons.py
"""
import os

from PIL import Image, ImageDraw

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
OUT = os.path.join(ROOT, "public", "icons")
GREEN = (31, 95, 79, 255)
WHITE = (255, 255, 255, 255)
CROSS = [(13, 7), (19, 7), (19, 13), (25, 13), (25, 19), (19, 19), (19, 25), (13, 25), (13, 19), (7, 19), (7, 13), (13, 13)]
SCALE = 4


def render(size, radius, cross_ratio=1.0):
    """radius 와 십자 크기는 로고의 32 단위 기준이다. 전체를 채우는 아이콘은 radius=0."""
    big = size * SCALE
    unit = big / 32
    img = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    if radius:
        draw.rounded_rectangle((0, 0, big - 1, big - 1), radius=radius * unit, fill=GREEN)
    else:
        draw.rectangle((0, 0, big, big), fill=GREEN)
    c = big / 2
    pts = [(c + (x - 16) * unit * cross_ratio, c + (y - 16) * unit * cross_ratio) for x, y in CROSS]
    draw.polygon(pts, fill=WHITE)
    return img.resize((size, size), Image.LANCZOS)


def main():
    os.makedirs(OUT, exist_ok=True)
    render(192, 7).save(os.path.join(OUT, "icon-192.png"), optimize=True)
    render(512, 7).save(os.path.join(OUT, "icon-512.png"), optimize=True)
    # 마스크 아이콘은 OS 가 모양을 잘라 내므로 가득 채우고, 십자를 안전 영역(가운데 80%) 안에 둔다.
    render(512, 0, 0.82).save(os.path.join(OUT, "icon-512-maskable.png"), optimize=True)
    # iOS 는 투명 영역을 검게 칠하고 모서리를 직접 둥글린다.
    render(180, 0).convert("RGB").save(os.path.join(OUT, "apple-touch-icon.png"), optimize=True)
    print(sorted(os.listdir(OUT)))


if __name__ == "__main__":
    main()
