"""
「2027 수련」 탭의 SVG 지도 자료를 만든다.

public/geo/sido.json(광역 16개, 지도 화면과 같은 경계)을 평면 좌표로 투영하고 단순화해
SVG path 문자열로 바꾼다. 앱은 이 파일 하나로 시도 단계 구분도와 병원별 원 지도를 그린다.
지도 화면과 달리 MapLibre 를 띄우지 않으므로 가볍고, 인쇄·확대해도 선이 깨지지 않는다.

투영은 위도 36° 기준 등장방형(경도에 cos 36° 를 곱한다)이다. 한국 정도 넓이에서는
메르카토르와 눈으로 구별되지 않고, 앱이 병원 좌표를 같은 식으로 바로 옮길 수 있다.
식의 상수는 출력 파일의 projection 에 적어 앱이 그대로 쓴다.

    python -I scripts/build_kr_svg.py
"""
from __future__ import annotations

import json
import math
from pathlib import Path

from shapely.affinity import translate
from shapely.geometry import MultiPolygon, Polygon, shape
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "public" / "geo" / "sido.json"
REGIONS = ROOT / "data" / "regions.json"
OUT = ROOT / "public" / "geo" / "kr_svg.json"

LAT0 = 36.0
KX = math.cos(math.radians(LAT0))
WIDTH = 600.0  # viewBox 가로. 세로는 비율로 정한다.
PAD = 8.0
TOLERANCE = 0.005  # 도 단위 단순화 허용치(약 500 m, 화면 1 px 의 절반 아래)
MIN_AREA = 0.0012  # 이보다 작은 섬은 그리지 않는다(도², 약 12 km²). 독도·울릉도는 예외로 남긴다.
# 울릉도·독도는 실제 자리에 두면 지도 폭이 30 % 넓어진다. 우리나라 지도에서 흔히 하듯
# 동해안 가까이 옮겨 네모 틀(inset) 안에 그린다. 틀이 '실제 위치가 아님'을 알린다.
KEEP_BOXES = [
    # (경도 최소, 위도 최소, 경도 최대, 위도 최대), 옮길 거리(경도, 위도)
    ((131.8, 37.2, 131.9, 37.3), (-1.62, 0.86)),  # 독도
    ((130.75, 37.42, 130.95, 37.56), (-1.06, 0.74)),  # 울릉도
]


def inset_shift(poly: Polygon) -> tuple[float, float] | None:
    x, y = poly.representative_point().coords[0]
    for (a, b, c, d), shift in KEEP_BOXES:
        if a <= x <= c and b <= y <= d:
            return shift
    return None


def keep(poly: Polygon) -> bool:
    return poly.area >= MIN_AREA or inset_shift(poly) is not None


def parts(geom) -> list[Polygon]:
    if isinstance(geom, Polygon):
        return [geom]
    if isinstance(geom, MultiPolygon):
        return list(geom.geoms)
    return [g for g in getattr(geom, "geoms", []) if isinstance(g, Polygon)]


def main() -> None:
    geo = json.loads(SRC.read_text(encoding="utf-8"))
    regions = json.loads(REGIONS.read_text(encoding="utf-8"))
    macro_by_code = {m["sidocd"]: m for m in regions["macroRegions"]}

    shapes: list[tuple[dict, object]] = []
    moved: list[Polygon] = []
    for f in geo["features"]:
        code = f["properties"]["sidocd"]
        g = shape(f["geometry"])
        if not g.is_valid:
            g = g.buffer(0)
        kept = []
        for p in parts(g):
            if not keep(p):
                continue
            shift = inset_shift(p)
            if shift:
                # 화면 1 px 보다 작은 독도도 보이도록 조금 부풀리고, 단순화는 약하게 한다.
                p = translate(p, *shift).buffer(0.011).simplify(TOLERANCE / 10, preserve_topology=True)
                moved.append(p)
            else:
                p = p.simplify(TOLERANCE, preserve_topology=True)
            if not p.is_empty:
                kept.append(p)
        shapes.append((macro_by_code[code], unary_union(kept)))

    # 옮겨 그린 울릉도·독도를 두르는 틀(경위도). 지도 범위에 틀까지 넣는다.
    frame = None
    if moved:
        bx0, by0, bx1, by1 = unary_union(moved).bounds
        m = 0.08
        frame = (bx0 - m, by0 - m, bx1 + m, by1 + m)

    allg = unary_union([g for _, g in shapes])
    minx, miny, maxx, maxy = allg.bounds
    if frame:
        minx, miny = min(minx, frame[0]), min(miny, frame[1])
        maxx, maxy = max(maxx, frame[2]), max(maxy, frame[3])
    scale = (WIDTH - 2 * PAD) / ((maxx - minx) * KX)
    height = (maxy - miny) * scale + 2 * PAD

    def px(lon: float, lat: float) -> tuple[float, float]:
        return (PAD + (lon - minx) * KX * scale, PAD + (maxy - lat) * scale)

    def ring(coords) -> str:
        pts = [px(x, y) for x, y in coords]
        out = []
        last = None
        for x, y in pts:
            cur = (round(x, 1), round(y, 1))
            if cur == last:
                continue
            out.append(cur)
            last = cur
        if len(out) < 3:
            return ""
        return "M" + "L".join(f"{x:g},{y:g}" for x, y in out) + "Z"

    inset = None
    if frame:
        x0, y0 = px(frame[0], frame[3])
        x1, y1 = px(frame[2], frame[1])
        inset = {"x": round(x0, 1), "y": round(y0, 1), "w": round(x1 - x0, 1), "h": round(y1 - y0, 1), "label": "울릉도·독도"}

    features = []
    for macro, g in shapes:
        d = ""
        for p in parts(g):
            d += ring(p.exterior.coords)
            for hole in p.interiors:
                d += ring(hole.coords)
        # 라벨 자리: 가장 큰 조각 안쪽 점
        biggest = max(parts(g), key=lambda p: p.area)
        lx, ly = px(*biggest.representative_point().coords[0])
        features.append(
            {
                "id": macro["id"],
                "sidocd": macro["sidocd"],
                "name": macro["name"],
                "d": d,
                "label": [round(lx, 1), round(ly, 1)],
            }
        )

    out = {
        "_meta": {
            "source": "public/geo/sido.json (vuski/admdongkor 2026-10-01, CC BY 4.0) 을 단순화·투영",
            "builtBy": "scripts/build_kr_svg.py",
        },
        "viewBox": [0, 0, WIDTH, round(height, 1)],
        # x = pad + (lon - lon0) * kx * scale,  y = pad + (lat0 - lat) * scale
        "projection": {"lon0": minx, "lat0": maxy, "kx": KX, "scale": scale, "pad": PAD},
        "inset": inset,
        "features": features,
    }
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{OUT.relative_to(ROOT)}: {len(features)} 시도, {OUT.stat().st_size / 1024:.0f} KB, viewBox {WIDTH:g}×{height:.0f}")


if __name__ == "__main__":
    main()
