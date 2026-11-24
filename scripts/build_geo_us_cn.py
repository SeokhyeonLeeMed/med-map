"""미국·중국 경계를 앱용 GeoJSON 으로 줄인다.

원자료: geoBoundaries (미국 = US Census MAF/TIGER, 공공 영역 / 중국 = OCHA·HDX, CC BY 3.0 IGO).
이웃한 면의 경계가 벌어지지 않도록 shapely.coverage_simplify 로 함께 단순화한다.

범위
- 미국: 50개 주 + DC + 푸에르토리코. 그 밖의 속령은 수록 기관이 없어 뺀다.
- 중국: 본토 31개 성급 행정구역. 홍콩·마카오·대만은 의사 양성·면허 제도가 따로 운영되어 범위에서 뺀다.
  경계는 위치 참고용이며 어떤 영유권 주장에 대한 입장도 뜻하지 않는다.

    python -I scripts/build_geo_us_cn.py
"""
import json
import os
import re

import shapely
from shapely.geometry import mapping, shape

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
RAW = os.path.join(ROOT, ".cache", "geo_us_cn")
OUT = os.path.join(ROOT, "public", "geo")

US_STATES = {
    "Alabama": "AL", "Alaska": "AK", "Arizona": "AZ", "Arkansas": "AR", "California": "CA", "Colorado": "CO",
    "Connecticut": "CT", "Delaware": "DE", "District of Columbia": "DC", "Florida": "FL", "Georgia": "GA",
    "Hawaii": "HI", "Idaho": "ID", "Illinois": "IL", "Indiana": "IN", "Iowa": "IA", "Kansas": "KS",
    "Kentucky": "KY", "Louisiana": "LA", "Maine": "ME", "Maryland": "MD", "Massachusetts": "MA", "Michigan": "MI",
    "Minnesota": "MN", "Mississippi": "MS", "Missouri": "MO", "Montana": "MT", "Nebraska": "NE", "Nevada": "NV",
    "New Hampshire": "NH", "New Jersey": "NJ", "New Mexico": "NM", "New York": "NY", "North Carolina": "NC",
    "North Dakota": "ND", "Ohio": "OH", "Oklahoma": "OK", "Oregon": "OR", "Pennsylvania": "PA", "Puerto Rico": "PR",
    "Rhode Island": "RI", "South Carolina": "SC", "South Dakota": "SD", "Tennessee": "TN", "Texas": "TX", "Utah": "UT",
    "Vermont": "VT", "Virginia": "VA", "Washington": "WA", "West Virginia": "WV", "Wisconsin": "WI", "Wyoming": "WY",
}

CN_PROV = {
    "Beijing Municipality": ("11", "北京市"), "Tianjin Municipality": ("12", "天津市"), "Hebei Province": ("13", "河北省"),
    "Shanxi Province": ("14", "山西省"), "Inner Mongolia Autonomous Region": ("15", "内蒙古自治区"),
    "Liaoning Province": ("21", "辽宁省"), "Jilin Province": ("22", "吉林省"), "Heilongjiang Province": ("23", "黑龙江省"),
    "Shanghai Municipality": ("31", "上海市"), "Jiangsu Province": ("32", "江苏省"), "Zhejiang Province": ("33", "浙江省"),
    "Anhui Province": ("34", "安徽省"), "Fujian Province": ("35", "福建省"), "Jiangxi Province": ("36", "江西省"),
    "Shandong Province": ("37", "山东省"), "Henan Province": ("41", "河南省"), "Hubei Province": ("42", "湖北省"),
    "Hunan Province": ("43", "湖南省"), "Guangdong Province": ("44", "广东省"),
    "Guangxi Zhuang Autonomous Region": ("45", "广西壮族自治区"), "Hainan Province": ("46", "海南省"),
    "Chongqing Municipality": ("50", "重庆市"), "Sichuan Province": ("51", "四川省"), "Guizhou Province": ("52", "贵州省"),
    "Yunnan Province": ("53", "云南省"), "Tibet Autonomous Region": ("54", "西藏自治区"), "Shaanxi Province": ("61", "陕西省"),
    "Gansu province": ("62", "甘肃省"), "Qinghai Province": ("63", "青海省"),
    "Ningxia Hui Autonomous Region": ("64", "宁夏回族自治区"), "Xinjiang Uygur Autonomous Region": ("65", "新疆维吾尔自治区"),
}


def load(name):
    with open(os.path.join(RAW, f"{name}.geojson"), encoding="utf-8") as f:
        return json.load(f)["features"]


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def round_geom(g, nd=3):
    return shapely.set_precision(g, 10 ** -nd, mode="valid_output")


def polygons_only(g):
    """단순화 뒤 선이나 점으로 무너진 조각은 버린다."""
    if g.geom_type in ("Polygon", "MultiPolygon"):
        return g
    parts = [p for p in getattr(g, "geoms", []) if p.geom_type in ("Polygon", "MultiPolygon")]
    return shapely.union_all(parts) if parts else None


def write(name, feats):
    fc = {"type": "FeatureCollection", "features": feats}
    path = os.path.join(OUT, name)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(fc, f, ensure_ascii=False, separators=(",", ":"))
    print(f"{name}: {len(feats)}곳 {os.path.getsize(path) / 1024:.0f} KB")


def simplify(geoms, tol):
    fixed = [shapely.make_valid(g) for g in geoms]
    fixed = [polygons_only(g) or g for g in fixed]
    try:
        out = shapely.coverage_simplify(shapely.GeometryCollection(fixed), tol)
        out = list(out.geoms) if hasattr(out, "geoms") and len(out.geoms) == len(fixed) else None
    except Exception:
        out = None
    if out is None:
        out = [g.simplify(tol, preserve_topology=True) for g in fixed]
    return [polygons_only(round_geom(g)) for g in out]


def build_us():
    states = [(US_STATES[f["properties"]["shapeName"]], f["properties"]["shapeName"], shape(f["geometry"]))
              for f in load("gbOpen_USA_ADM1") if f["properties"]["shapeName"] in US_STATES]
    simple = simplify([g for _, _, g in states], 0.02)
    write("us_state.json", [
        {"type": "Feature", "properties": {"stateCode": c, "state": n, "sidocd": f"us{c}"}, "geometry": mapping(g)}
        for (c, n, _), g in zip(states, simple) if g is not None
    ])

    # 카운티가 어느 주에 드는지는 대표점으로 정한다(원자료에 주 코드가 없다).
    tree = shapely.STRtree([g for _, _, g in states])
    counties, seen = [], {}
    for f in load("gbOpen_USA_ADM2"):
        g = shape(f["geometry"])
        pt = g.representative_point()
        hits = [i for i in tree.query(pt) if states[i][2].buffer(0.01).contains(pt)]
        if not hits:
            continue
        st = states[hits[0]][0]
        name = f["properties"]["shapeName"]
        key = f"{st}-{slug(name)}"
        seen[key] = seen.get(key, 0) + 1
        code = f"us{key}" if seen[key] == 1 else f"us{key}-{seen[key]}"
        counties.append((code, st, name, g))
    simple = simplify([c[3] for c in counties], 0.012)
    write("us_county.json", [
        {"type": "Feature", "properties": {"code": c, "stateCode": st, "name": n, "sggcd": c, "sidocd": f"us{st}"}, "geometry": mapping(g)}
        for (c, st, n, _), g in zip(counties, simple) if g is not None
    ])


def build_cn():
    provs = [(*CN_PROV[f["properties"]["shapeName"]], f["properties"]["shapeName"], shape(f["geometry"]))
             for f in load("gbHumanitarian_CHN_ADM1") if f["properties"]["shapeName"] in CN_PROV]
    simple = simplify([p[3] for p in provs], 0.025)
    write("cn_prov.json", [
        {"type": "Feature", "properties": {"provCode": c, "prov": n, "provEn": en, "sidocd": f"cn{c}"}, "geometry": mapping(g)}
        for (c, n, en, _), g in zip(provs, simple) if g is not None
    ])

    tree = shapely.STRtree([p[3] for p in provs])
    prefs, seen = [], {}
    for f in load("gbHumanitarian_CHN_ADM2"):
        g = shape(f["geometry"])
        pt = g.representative_point()
        hits = [i for i in tree.query(pt) if provs[i][3].buffer(0.02).contains(pt)]
        if not hits:
            continue  # 홍콩·마카오·대만
        pc = provs[hits[0]][0]
        en = f["properties"]["shapeName"]
        key = f"{pc}-{slug(en)}"
        seen[key] = seen.get(key, 0) + 1
        code = f"cn{key}" if seen[key] == 1 else f"cn{key}-{seen[key]}"
        prefs.append((code, pc, en, g))
    simple = simplify([p[3] for p in prefs], 0.02)
    write("cn_pref.json", [
        {"type": "Feature", "properties": {"code": c, "provCode": pc, "nameEn": en, "sggcd": c, "sidocd": f"cn{pc}"}, "geometry": mapping(g)}
        for (c, pc, en, _), g in zip(prefs, simple) if g is not None
    ])


if __name__ == "__main__":
    build_us()
    build_cn()
