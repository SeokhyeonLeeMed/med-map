"""세계 국경을 앱용 GeoJSON 으로 줄이고, 중국 경계를 실효 지배선에 맞춘다.

원자료: Natural Earth 1:50m Admin 0 Countries (공공 영역). 나라 이름은 지도에 쓰지 않고 ISO 코드만 남긴다.
남극은 메르카토르 지도에서 쓸모가 없어 뺀다.

중국 성·지급시 경계(OCHA)는 분쟁 지역을 포함할 수 있어, Natural Earth 의 중국 면으로 잘라
지도에 특정 영유권 주장이 그려지지 않게 한다. 경계는 위치 참고용이다.

    python -I scripts/build_geo_us_cn.py   # 먼저
    python -I scripts/build_geo_world.py
"""
import json
import os

import shapely
from shapely.geometry import mapping, shape

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
RAW = os.path.join(ROOT, ".cache", "geo_us_cn", "ne_50m_admin_0_countries.geojson")
OUT = os.path.join(ROOT, "public", "geo")


def polygons_only(g):
    if g is None or g.is_empty:
        return None
    if g.geom_type in ("Polygon", "MultiPolygon"):
        return g
    parts = [p for p in getattr(g, "geoms", []) if p.geom_type in ("Polygon", "MultiPolygon")]
    return shapely.union_all(parts) if parts else None


def join_antimeridian(g):
    """180도선에서 잘린 러시아·피지를 이어 붙인다. 태평양 중심 지도에 세로 선이 생기지 않게 한다."""
    parts = list(g.geoms) if hasattr(g, "geoms") else [g]
    moved = [shapely.transform(p, lambda c: c + [360, 0]) if p.bounds[2] < -150 else p for p in parts]
    return polygons_only(shapely.union_all([p.buffer(0.0005) for p in moved]))


def write(path, feats):
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"type": "FeatureCollection", "features": feats}, f, ensure_ascii=False, separators=(",", ":"))
    print(os.path.basename(path), len(feats), f"{os.path.getsize(path) / 1024:.0f} KB")


def main():
    with open(RAW, encoding="utf-8") as f:
        src = json.load(f)["features"]
    rows = []
    for x in src:
        p = x["properties"]
        iso = p.get("ISO_A3_EH") if p.get("ISO_A3_EH") not in (None, "-99") else p.get("ADM0_A3")
        if iso == "ATA":
            continue
        geom = shapely.make_valid(shape(x["geometry"]))
        if iso in ("RUS", "FJI"):
            geom = join_antimeridian(geom)
        rows.append((iso, geom))

    china = next(g for iso, g in rows if iso == "CHN").buffer(0.04)
    for name, key in (("cn_prov.json", "provCode"), ("cn_pref.json", "code")):
        path = os.path.join(OUT, name)
        with open(path, encoding="utf-8") as f:
            fc = json.load(f)
        kept = []
        for ft in fc["features"]:
            g = polygons_only(shapely.make_valid(shape(ft["geometry"])).intersection(china))
            if g is None:
                continue
            g = polygons_only(shapely.set_precision(g, 0.001, mode="valid_output"))
            if g is not None:
                kept.append({**ft, "geometry": mapping(g)})
        write(path, kept)

    feats = []
    for iso, g in rows:
        s = polygons_only(shapely.set_precision(g.simplify(0.035, preserve_topology=True), 0.01, mode="valid_output"))
        if s is not None:
            feats.append({"type": "Feature", "properties": {"iso": iso}, "geometry": mapping(s)})
    write(os.path.join(OUT, "world.json"), feats)


if __name__ == "__main__":
    main()
