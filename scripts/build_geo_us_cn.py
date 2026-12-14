"""미국·중국 경계를 앱용 GeoJSON 으로 줄인다.

원자료
- 미국: US Census Bureau Cartographic Boundary Files 2024, 1:500,000 (cb_2024_us_{state,county}_500k, 공공 영역).
  지도용으로 해안선에 맞춰 자른 경계다. TIGER 원본(geoBoundaries)은 오대호·연안 수역까지 주 영역에 넣어
  지도에서 육지보다 부풀어 보여 2026-11-25 에 바꿨다. 받을 곳:
  https://www2.census.gov/geo/tiger/GENZ2024/shp/cb_2024_us_state_500k.zip (county 도 같은 폴더) → .cache/geo_us_cn/cb/
- 중국: geoBoundaries (OCHA·HDX, CC BY 3.0 IGO).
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
import struct
import zipfile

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


def write(name, feats, nd=None):
    if nd:
        feats = [{**f, "geometry": mapping(round_geom(shape(f["geometry"]), nd))} for f in feats]
    fc = {"type": "FeatureCollection", "features": feats}
    path = os.path.join(OUT, name)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(fc, f, ensure_ascii=False, separators=(",", ":"))
    print(f"{name}: {len(feats)}곳 {os.path.getsize(path) / 1024:.0f} KB")


def simplify(geoms, tol, nd=3):
    fixed = [shapely.make_valid(g) for g in geoms]
    fixed = [polygons_only(g) or g for g in fixed]
    try:
        out = shapely.coverage_simplify(shapely.GeometryCollection(fixed), tol)
        out = list(out.geoms) if hasattr(out, "geoms") and len(out.geoms) == len(fixed) else None
    except Exception:
        out = None
    if out is None:
        out = [g.simplify(tol, preserve_topology=True) for g in fixed]
    return [polygons_only(round_geom(g, nd)) for g in out]


def read_shapefile(zip_path):
    """zip 안의 다각형 shapefile(.shp + .dbf)을 읽는다. 외부 패키지 없이 형식 그대로 푼다."""
    zf = zipfile.ZipFile(zip_path)
    base = next(n[:-4] for n in zf.namelist() if n.endswith(".shp"))
    dbf = zf.read(base + ".dbf")
    count, head_len, rec_len = struct.unpack("<IHH", dbf[4:12])
    fields, pos = [], 32
    while dbf[pos] != 0x0D:
        name = dbf[pos:pos + 11].split(b"\0")[0].decode("ascii")
        fields.append((name, dbf[pos + 16]))
        pos += 32
    rows = []
    for i in range(count):
        rec = dbf[head_len + i * rec_len: head_len + (i + 1) * rec_len]
        off, row = 1, {}
        for name, length in fields:
            row[name] = rec[off:off + length].decode("utf-8", "replace").strip()
            off += length
        rows.append(row)
    shp = zf.read(base + ".shp")
    pos, geoms = 100, []
    while pos < len(shp):
        _, words = struct.unpack(">ii", shp[pos:pos + 8])
        body = shp[pos + 8: pos + 8 + words * 2]
        pos += 8 + words * 2
        if struct.unpack("<i", body[:4])[0] != 5:
            geoms.append(None)
            continue
        nparts, npts = struct.unpack("<ii", body[36:44])
        parts = list(struct.unpack(f"<{nparts}i", body[44:44 + 4 * nparts])) + [npts]
        xy = struct.unpack(f"<{2 * npts}d", body[44 + 4 * nparts: 44 + 4 * nparts + 16 * npts])
        rings = [[(xy[2 * k], xy[2 * k + 1]) for k in range(parts[j], parts[j + 1])] for j in range(nparts)]
        # 시계 방향 고리가 바깥 테두리, 반시계 방향이 구멍이다.
        signed = lambda r: sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(r, r[1:] + r[:1])) / 2
        outers = [[r, []] for r in rings if signed(r) < 0]
        for r in rings:
            if signed(r) >= 0:
                host = next((o for o in outers if shapely.Polygon(o[0]).contains(shapely.Point(r[0]))), None)
                if host:
                    host[1].append(r)
        polys = [shapely.Polygon(o, h) for o, h in outers]
        geoms.append(shapely.make_valid(shapely.MultiPolygon(polys) if len(polys) > 1 else polys[0]))
    return list(zip(rows, geoms))


def fill_holes(g):
    """카운티를 합치면 경계의 아주 작은 틈이 주 안쪽 구멍으로 남아, 그 테두리가 주 경계처럼 굵게 그려진다.
    미국 주에는 안쪽 구멍이 없으므로 모두 메운다."""
    polys = getattr(g, "geoms", [g])
    out = [shapely.Polygon(p.exterior) for p in polys]
    return shapely.MultiPolygon(out) if len(out) > 1 else out[0]


def build_us():
    cb = os.path.join(RAW, "cb")
    codes = set(US_STATES.values())
    state_name = {r["STUSPS"]: r["NAME"] for r, _ in read_shapefile(os.path.join(cb, "cb_2024_us_state_500k.zip"))}
    counties = []
    for r, g in read_shapefile(os.path.join(cb, "cb_2024_us_county_500k.zip")):
        if r["STUSPS"] not in codes or g is None:
            continue
        # 'Fairfax County' 와 'Fairfax city' 처럼 같은 이름의 카운티와 독립시가 있어 전체 이름을 쓴다.
        full = re.sub(r" city$", " City", r["NAMELSAD"])
        counties.append((f"us{r['STUSPS']}-{slug(full)}", r["STUSPS"], full, g))
    counties.sort(key=lambda c: c[0])
    assert len({c[0] for c in counties}) == len(counties), "카운티 ID 중복"
    # 약 200 m 로 단순화하고 좌표는 약 10 m 단위. 화면에서는 MapLibre 가 확대 단계마다 다시 줄인다.
    simple = simplify([c[3] for c in counties], 0.002, nd=4)
    write("us_county.json", [
        {"type": "Feature", "properties": {"code": c, "stateCode": st, "name": n, "sggcd": c, "sidocd": f"us{st}"}, "geometry": mapping(g)}
        for (c, st, n, _), g in zip(counties, simple) if g is not None
    ])
    # 주 경계는 단순화한 카운티를 합쳐 만든다. 따로 단순화하면 같은 경계가 두 줄로 어긋나 보인다.
    by_state = {}
    for (_, st, _, _), g in zip(counties, simple):
        if g is not None:
            by_state.setdefault(st, []).append(g)
    write("us_state.json", [
        {"type": "Feature", "properties": {"stateCode": st, "state": state_name[st], "sidocd": f"us{st}"},
         "geometry": mapping(fill_holes(polygons_only(round_geom(shapely.union_all(gs), 4))))}
        for st, gs in sorted(by_state.items())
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
