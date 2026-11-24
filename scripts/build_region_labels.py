"""지도에 연하게 깔 지역명 위치를 만든다 → public/geo/labels_{kr,jp,cn,us}.json

한 줄은 [이름, 경도, 위도, 나타나는 줌, 사라지는 줌, 단계(0=시도·성·주, 1=시군구·카운티)] 이다.
면이 라벨보다 넓어지는 줌 이후에만 보이게 해서, 작은 지역의 이름이 지도를 덮지 않는다.

    python -I scripts/build_region_labels.py
"""
import json
import math
import os
import re

from shapely.geometry import Point, shape
from shapely.ops import polylabel

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
GEO = os.path.join(ROOT, "public", "geo")
# 나라별 (큰 지역이 나타나는 줌, 작은 지역이 나타나는 줌). 나라 전체를 볼 때는 이름을 깔지 않는다.
ZOOM = {"kr": (7.4, 8.3), "jp": (6.2, 8.2), "cn": (5.0, 6.8), "us": (5.0, 7.4)}


def load(name):
    with open(os.path.join(GEO, f"{name}.json"), encoding="utf-8") as f:
        return json.load(f)["features"]


def largest(g):
    return max(g.geoms, key=lambda p: p.area) if g.geom_type == "MultiPolygon" else g


def label_px(name):
    return sum(6.6 if ord(c) < 128 else 12 for c in name) + 12


def row(name, g, floor, ceil, level):
    part = largest(g)
    try:
        pt = polylabel(part, tolerance=max(0.005, math.sqrt(part.area) / 40))
    except Exception:
        pt = part.representative_point()
    x0, y0, x1, y1 = part.bounds
    # 위도가 높을수록 메르카토르에서 세로가 늘어나므로 가로 폭만 본다.
    width = max(x1 - x0, 0.01)
    fit = math.log2(label_px(name) * 1.15 * 360 / (512 * width))
    return [name, round(pt.x, 3), round(pt.y, 3), round(min(max(fit, floor), floor + 3.5), 2), ceil, level]


def write(code, rows):
    rows.sort(key=lambda r: (r[5], r[3]))
    path = os.path.join(GEO, f"labels_{code}.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(rows, f, ensure_ascii=False, separators=(",", ":"))
    print(code, len(rows), f"{os.path.getsize(path) / 1024:.0f} KB")


def korea():
    macro, sub = ZOOM["kr"]
    with open(os.path.join(ROOT, "public", "data", "regions.json"), encoding="utf-8") as f:
        short = {m["sidocd"]: m["name"] for m in json.load(f)["macroRegions"]}
    rows = [row(short.get(x["properties"]["sidocd"], x["properties"]["sidonm"]), shape(x["geometry"]), macro, sub + 0.7, 0) for x in load("sido")]
    for x in load("sgg"):
        # 용인시처인구 → 처인구. 위쪽 시 이름은 확대 전 단계에서 이미 보인다.
        name = re.sub(r"^.+?시(?=.+구$)", "", x["properties"]["sggnm"])
        rows.append(row(name, shape(x["geometry"]), sub, 24, 1))
    write("kr", rows)


def japan():
    macro, sub = ZOOM["jp"]
    rows = [row(x["properties"]["pref"], shape(x["geometry"]), macro, sub + 0.7, 0) for x in load("jp_pref")]
    rows += [row(x["properties"]["name"], shape(x["geometry"]), sub, 24, 1) for x in load("jp_muni")]
    write("jp", rows)


def china():
    macro, sub = ZOOM["cn"]
    rows = [row(x["properties"]["prov"], shape(x["geometry"]), macro, sub + 0.7, 0) for x in load("cn_prov")]
    with open(os.path.join(ROOT, ".cache", "cn", "raw", "osm_admin.json"), encoding="utf-8") as f:
        admin = json.load(f)["elements"]
    points = [(x["tags"].get("name:zh") or x["tags"].get("name", "").split(" ")[0], Point(x["center"]["lon"], x["center"]["lat"]))
              for x in admin if x["tags"].get("admin_level") == "5" and x.get("center")]
    missing = 0
    feats = load("cn_pref")
    for x in feats:
        x["properties"].pop("name", None)
        en = x["properties"]["nameEn"]
        if en.endswith("Municipality"):
            continue  # 직할시는 성급 이름과 같다
        g = shape(x["geometry"])
        hit = [n for n, p in points if g.contains(p)]
        if len(hit) != 1:
            missing += 1
            continue  # 중국어 이름을 확정하지 못한 곳은 영문을 섞지 않고 비워 둔다
        x["properties"]["name"] = hit[0]
        rows.append(row(hit[0], g, sub, 24, 1))
    # 크게 확대했을 때 화면 안의 지역 이름을 찾을 수 있도록 경계 파일에도 이름을 넣는다.
    with open(os.path.join(GEO, "cn_pref.json"), "w", encoding="utf-8") as f:
        json.dump({"type": "FeatureCollection", "features": feats}, f, ensure_ascii=False, separators=(",", ":"))
    print("중국 지급시 이름 미확정", missing)
    write("cn", rows)


def america():
    macro, sub = ZOOM["us"]
    rows = [row(x["properties"]["state"], shape(x["geometry"]), macro, sub + 0.7, 0) for x in load("us_state")]
    rows += [row(x["properties"]["name"], shape(x["geometry"]), sub, 24, 1) for x in load("us_county")]
    write("us", rows)


if __name__ == "__main__":
    korea()
    japan()
    china()
    america()
