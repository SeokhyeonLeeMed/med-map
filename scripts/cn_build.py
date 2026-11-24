"""중국 본토의 의과·구강의학 대학과 국가 전공의 수련기지 병원을 모아 public/data/cn.json 을 만든다.

원자료
- 병원: 국가위생건강위 住院医师规范化培训基地 1·2·3차 명단(2014·2017·2020). 중의 기지는 뺀다.
  전국 삼갑(三甲) 공식 명부는 공개되어 있지 않아, 삼갑 표시는 제3자 명단과 맞춘 '일부확인' 값이다.
- 대학: 掌上高考(中国教育在线) 대학·전공 자료에서 临床医学(100201K)·口腔医学(100301K) 개설 본과 대학.
- 좌표: OpenStreetMap 이름 대조 → Nominatim. 성 경계 안에 있는 좌표만 쓴다.

    python -I scripts/cn_fetch_schools.py
    python -I scripts/cn_build.py
"""
import hashlib
import json
import math
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import warnings

warnings.filterwarnings("ignore")
import pdfplumber
import shapely
from bs4 import BeautifulSoup
from shapely.geometry import Point, shape

sys.stdout.reconfigure(encoding="utf-8")
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
RAW = os.path.join(ROOT, ".cache", "cn", "raw")
SCHOOLS = os.path.join(ROOT, ".cache", "cn", "schools")
CACHE = os.path.join(ROOT, ".cache", "cn", "geocode.json")
UA = "med-map-data-build/1.0"
RETRIEVED = "2026-11-24"

PROVINCES = ["北京市", "天津市", "河北省", "山西省", "内蒙古自治区", "辽宁省", "吉林省", "黑龙江省", "上海市", "江苏省", "浙江省", "安徽省",
             "福建省", "江西省", "山东省", "河南省", "湖北省", "湖南省", "广东省", "广西壮族自治区", "海南省", "重庆市", "四川省", "贵州省",
             "云南省", "西藏自治区", "陕西省", "甘肃省", "青海省", "宁夏回族自治区", "新疆维吾尔自治区"]
SHORT = {re.sub(r"(省|市|壮族自治区|回族自治区|维吾尔自治区|自治区)$", "", p): p for p in PROVINCES}
# 군 병원은 2018년 개편으로 이름이 바뀌었다. 좌표를 찾고 검색되게 하는 데만 쓴다.
RENAMED = {
    "中国人民解放军空军总医院": "空军特色医学中心", "中国人民解放军海军总医院": "中国人民解放军总医院第六医学中心",
    "中国人民武装警察部队总医院": "中国人民解放军总医院第三医学中心", "中国人民解放军陆军总医院": "中国人民解放军总医院第七医学中心",
    "中国人民解放军南京军区南京总医院": "中国人民解放军东部战区总医院", "广州军区广州总医院": "中国人民解放军南部战区总医院",
    "中国人民解放军成都军区总医院": "中国人民解放军西部战区总医院", "济南军区总医院": "中国人民解放军联勤保障部队第九六〇医院",
    "中国人民解放军成都军区昆明总医院": "中国人民解放军联勤保障部队第九二〇医院", "中国人民解放军第三〇三医院": "中国人民解放军联勤保障部队第九二三医院",
    "中国人民解放军第一八七中心医院": "中国人民解放军联勤保障部队第九二八医院", "中国人民解放军第九四医院": "中国人民解放军联勤保障部队第九〇八医院",
}
# 명단 뒤에 이름이 바뀐 대학·군 조직. 좌표와 소속 대학을 찾는 데 쓴다.
PREFIX_RENAMED = [
    ("辽宁医学院", "锦州医科大学"), ("徐州医学院", "徐州医科大学"), ("第二军医大学", "海军军医大学"), ("第三军医大学", "陆军军医大学"),
    ("第四军医大学", "空军军医大学"), ("泸州医学院", "西南医科大学"), ("贵阳医学院", "贵州医科大学"), ("遵义医学院", "遵义医科大学"),
    ("广东医学院", "广东医科大学"), ("温州医学院", "温州医科大学"), ("河北联合大学", "华北理工大学"), ("蚌埠医学院", "蚌埠医科大学"),
    ("新乡医学院", "新乡医科大学"), ("皖南医学院", "皖南医科大学"), ("承德医学院", "承德医科大学"), ("牡丹江医学院", "牡丹江医科大学"),
    ("齐齐哈尔医学院", "齐齐哈尔医科大学"), ("川北医学院", "川北医科大学"), ("沈阳医学院", "沈阳医科大学"), ("包头医学院", "内蒙古科技大学包头医学院"),
    ("中国人民解放军沈阳军区总医院", "中国人民解放军北部战区总医院"), ("中国人民解放军兰州军区兰州总医院", "中国人民解放军联勤保障部队第九四〇医院"),
    ("中国人民解放军北京军区总医院", "中国人民解放军总医院第七医学中心"),
]
KEYWORDS = ("肿瘤", "儿童", "妇幼", "妇女", "妇产", "口腔", "精神", "眼科", "胸科", "传染", "脑科", "康复", "骨科", "心血管", "皮肤")
ORDINAL = re.compile(r"第[一二三四五六七八九十〇零0-9]+")
SPECIALTY = re.compile(r"肿瘤|儿童|妇幼|妇女|妇产|口腔|精神|眼科|胸科|传染|脑科|康复|安定|回龙观|仙岳")


def prov_full(s):
    s = re.sub(r"[（(].*$", "", s).replace(" ", "").replace("\n", "")
    if s in PROVINCES:
        return s
    if s.startswith("兵团") or s.startswith("新疆生产"):
        return "新疆维吾尔自治区"
    for k, v in SHORT.items():
        if s.startswith(k):
            return v
    return None


def clean(name):
    return re.sub(r"\s+", "", name).replace("(", "（").replace(")", "）").replace("０", "0")


def bare(name):
    return re.sub(r"（(全科|中医|西医)）", "", clean(name))


def norm(name):
    n = bare(name)
    n = re.sub(r"（.*?）", "", n)
    return re.sub(r"[·・\s-]", "", n)


def sid(prefix, *parts):
    return f"{prefix}-{hashlib.sha1('|'.join(parts).encode('utf-8')).hexdigest()[:10]}"


def read_bases():
    rows = {}

    def add(prov, raw, batch):
        name = clean(raw)
        if not name or "中医" in name or "中西医" in name or prov is None:
            return
        key = (prov, norm(name))
        rec = rows.setdefault(key, {"province": prov, "name": bare(name), "batches": [], "gpOnly": "（全科）" in name})
        if batch not in rec["batches"]:
            rec["batches"].append(batch)
        if "（全科）" not in name:
            rec["gpOnly"] = False

    soup = BeautifulSoup(open(os.path.join(RAW, "zhupei_med66.html"), encoding="utf-8", errors="replace"), "lxml")
    prov = None
    for tr in soup.find("table").find_all("tr"):
        c = [td.get_text("", strip=True) for td in tr.find_all(["td", "th"])]
        if len(c) >= 3:
            prov = prov_full(c[0]) or prov
            c = c[1:]
        if len(c) == 2 and c[0].isdigit():
            add(prov, c[1], 1)

    with open(os.path.join(ROOT, "data", "cn", "residency-base-batch2.json"), encoding="utf-8") as f:
        for p, names in json.load(f)["provinces"].items():
            for n in names:
                add(prov_full(p), n, 2)

    prov = None
    with pdfplumber.open(os.path.join(RAW, "zhupei3_181467.pdf")) as pdf:
        for page in pdf.pages:
            for table in page.extract_tables():
                for row in table:
                    cells = [(x or "").strip() for x in row]
                    if len(cells) < 3 or cells[0] == "序号":
                        continue
                    if cells[1]:
                        prov = prov_full(cells[1]) or prov
                    if cells[0].isdigit():
                        add(prov, cells[2], 3)
    return list(rows.values())


def read_3a():
    soup = BeautifulSoup(open(os.path.join(RAW, "ahospital.html"), encoding="utf-8"), "lxml")
    body = soup.select_one("#bodyContent")
    names = set()
    for li in body.find_all("li"):
        b = li.find("b", recursive=False)
        if not b or not b.find("a"):
            continue
        t = b.find("a").get_text(strip=True)
        if t.endswith(("院", "中心")):
            names.add(norm(t))
    return names


class Geo:
    def __init__(self):
        self.cache = json.load(open(CACHE, encoding="utf-8")) if os.path.exists(CACHE) else {}
        self.last = 0.0

    def save(self):
        with open(CACHE, "w", encoding="utf-8") as f:
            json.dump(self.cache, f, ensure_ascii=False)

    def search(self, q):
        key = f"nom:{q}"
        if key in self.cache:
            return self.cache[key]
        wait = 1.1 - (time.time() - self.last)
        if wait > 0:
            time.sleep(wait)
        self.last = time.time()
        url = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode(
            {"q": q, "format": "jsonv2", "limit": 4, "countrycodes": "cn", "accept-language": "zh"})
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=25) as r:
                rows = json.loads(r.read().decode("utf-8"))
        except Exception:
            return []
        val = [[float(x["lat"]), float(x["lon"]), x.get("category"), x.get("type"), x.get("name") or ""] for x in rows]
        self.cache[key] = val
        if len(self.cache) % 25 == 0:
            self.save()
        return val


class Areas:
    def __init__(self):
        prov = json.load(open(os.path.join(ROOT, "public", "geo", "cn_prov.json"), encoding="utf-8"))
        self.prov = {f["properties"]["prov"]: (f["properties"]["provCode"], shape(f["geometry"])) for f in prov["features"]}
        pref = json.load(open(os.path.join(ROOT, "public", "geo", "cn_pref.json"), encoding="utf-8"))
        self.pref = [(f["properties"], shape(f["geometry"])) for f in pref["features"]]
        self.tree = shapely.STRtree([g for _, g in self.pref])
        self.zh = self._names()
        self.macros, self.subs = {}, {}

    def _names(self):
        admin = json.load(open(os.path.join(RAW, "osm_admin.json"), encoding="utf-8"))["elements"]
        points = [(x["tags"].get("name:zh") or x["tags"].get("name", "").split(" ")[0], Point(x["center"]["lon"], x["center"]["lat"]))
                  for x in admin if x["tags"].get("admin_level") == "5" and x.get("center")]
        out = {}
        for p, g in self.pref:
            hit = [n for n, pt in points if g.contains(pt)]
            if len(hit) == 1:
                out[p["code"]] = hit[0]
        return out

    def in_province(self, lat, lon, prov):
        return prov in self.prov and self.prov[prov][1].buffer(0.08).covers(Point(lon, lat))

    def assign(self, lat, lon, prov):
        pc = self.prov[prov][0]
        pt = Point(lon, lat)
        hits = [i for i in self.tree.query(pt) if self.pref[i][0]["provCode"] == pc and self.pref[i][1].covers(pt)]
        if not hits:
            near = [i for i in self.tree.query(pt.buffer(0.3)) if self.pref[i][0]["provCode"] == pc]
            if not near:
                return None
            hits = [min(near, key=lambda i: self.pref[i][1].distance(pt))]
        p = self.pref[hits[0]][0]
        # 한국 권역에 'cn-cheonan' 이 있어 중국 지역 ID 는 'chn-' 으로 시작한다.
        macro, sub = f"chn-{pc}", f"chn-{p['code'][2:]}"
        name = prov if prov in ("北京市", "天津市", "上海市", "重庆市") else self.zh.get(p["code"], p["nameEn"])
        self.macros.setdefault(macro, {"id": macro, "name": prov, "sidocd": f"cn{pc}", "officialName": prov, "subRegions": []})
        if sub not in self.subs:
            self.subs[sub] = {"id": sub, "order": 0, "name": name, "macroRegions": [macro], "sgg": [p["code"]], "note": f"{prov} {name} {p['nameEn']}"}
            self.macros[macro]["subRegions"].append(sub)
        label = prov if name == prov else f"{prov} {name}"
        return {"sgg": p["code"], "sggName": label, "subRegionId": sub, "macroRegionIds": [macro]}

    def export(self):
        macros = sorted(self.macros.values(), key=lambda m: PROVINCES.index(m["name"]))
        out, order = [], 0
        for m in macros:
            for s in m["subRegions"]:
                order += 1
                self.subs[s]["order"] = 5000 + order
                out.append(self.subs[s])
        return {"meta": {}, "macroRegions": macros, "subRegions": out}


def osm_index(file, keys):
    index = {}
    for x in json.load(open(os.path.join(RAW, file), encoding="utf-8"))["elements"]:
        tags = x.get("tags", {})
        c = x.get("center") or ({"lat": x.get("lat"), "lon": x.get("lon")} if "lat" in x else None)
        if not c:
            continue
        for order, k in enumerate(keys):
            if tags.get(k):
                rank = (0 if order < 3 else 1, {"r": 0, "w": 1, "n": 2}[x["type"][0]])
                for part in re.split(r"[;；]", tags[k]):
                    index.setdefault(norm(part), []).append((c["lat"], c["lon"], x["type"][0] + str(x["id"]), rank))
    for points in index.values():
        points.sort(key=lambda q: q[3])
    return index


def variants(name, current=None):
    """명단 이름, 현재 이름, 흔한 약칭을 차례로 돌려준다."""
    out = [name]
    if current:
        out.append(current)
    for old, new in PREFIX_RENAMED:
        if name.startswith(old):
            out.append(new + name[len(old):])
    for n in list(out):
        m = re.match(r"^(.+?(?:省|市|自治区))(.+医院)$", n)
        if m and len(m.group(2)) >= 4:
            out.append(m.group(2))
        if "（" in n:
            out.append(re.sub(r"（.*?）", "", n))
    return list(dict.fromkeys(out))


def bigrams(s):
    return {s[i:i + 2] for i in range(len(s) - 1)}


def fuzzy(names, prov, idx, areas):
    """같은 성 안에서 이름이 거의 같은 OSM 병원을 찾는다. 서수와 전문 분야가 다르면 다른 병원으로 본다."""
    best, score = None, 0.0
    for n in names:
        key = norm(n)
        grams = bigrams(key)
        marks = (set(ORDINAL.findall(key)), {k for k in KEYWORDS if k in key})
        for other, points in idx.items():
            if len(other) < 4 or abs(len(other) - len(key)) > 8 or not (grams & bigrams(other)):
                continue
            if (set(ORDINAL.findall(other)), {k for k in KEYWORDS if k in other}) != marks:
                continue
            v = 2 * len(grams & bigrams(other)) / (len(grams) + len(bigrams(other)))
            if v > score:
                inside = [p for p in points if areas.in_province(p[0], p[1], prov)]
                if inside:
                    best, score = (inside[0], other), v
    if best and score >= 0.78:
        (lat, lon, ref, _), other = best
        return lat, lon, "similar", f"OSM {ref} 「{other}」(이름 유사)", "src-cn-osm"
    return None


def read_3a_address():
    """제3자 三甲 명단의 주소. 좌표를 못 찾은 병원의 대표 위치를 잡는 데만 쓴다."""
    soup = BeautifulSoup(open(os.path.join(RAW, "ahospital.html"), encoding="utf-8"), "lxml")
    out = {}
    for li in soup.select_one("#bodyContent").find_all("li"):
        b = li.find("b", recursive=False)
        if not b or not b.find("a"):
            continue
        for sub in li.find_all("li"):
            t = sub.get_text("", strip=True)
            if t.startswith("医院地址："):
                out[norm(b.find("a").get_text(strip=True))] = re.sub(r"[（(].*$", "", t[5:]).strip()
                break
    return out


def place_in_name(name, prov):
    """병원 이름에서 지급시·자치주 이름을 뽑는다."""
    n = name
    for p in (prov, prov.rstrip("省市"), "新疆维吾尔自治区"):
        if n.startswith(p):
            n = n[len(p):]
            break
    m = re.match(r"^(.{2,8}?(?:自治州|地区|盟|市|州))", n)
    return m.group(1) if m else None


def km(a, b):
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 6371 * 2 * math.asin(min(1, math.sqrt(h)))


def address_anchor(names, prov, geo, areas, addresses):
    """명단 주소로 본원 근처 지점을 잡는다. 번지가 없으면 도로 이름으로 찾는다."""
    for n in names:
        addr = addresses.get(norm(n))
        if not addr:
            continue
        addr = re.split(r"[；;，,、]", addr)[0]
        for q in (addr, re.sub(r"\d+号.*$", "", addr)):
            if len(q) < 5:
                continue
            for r in geo.search(q):
                if areas.in_province(r[0], r[1], prov):
                    return (r[0], r[1], addr)
    return None


def same_hospital(a, b):
    ka, kb = norm(a), norm(b)
    if (set(ORDINAL.findall(ka)), {k for k in KEYWORDS if k in ka}) != (set(ORDINAL.findall(kb)), {k for k in KEYWORDS if k in kb}):
        return False
    ga, gb = bigrams(ka), bigrams(kb)
    return bool(ga and gb) and 2 * len(ga & gb) / (len(ga) + len(gb)) >= 0.62


def zh_wiki(names, prov, geo, areas):
    """중국어 위키백과에 병원 문서가 있으면 그 좌표를 쓴다."""
    for n in names:
        key = f"zhwiki:{n}"
        if key not in geo.cache:
            url = "https://zh.wikipedia.org/w/api.php?" + urllib.parse.urlencode(
                {"action": "query", "prop": "coordinates", "titles": n, "redirects": 1, "format": "json", "coprimary": "primary"})
            pages = None
            for attempt in range(5):
                try:
                    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=20) as r:
                        pages = json.loads(r.read().decode("utf-8"))["query"]["pages"]
                    break
                except urllib.error.HTTPError as e:
                    if e.code not in (429, 503):
                        break
                    time.sleep(min(int(e.headers.get("Retry-After") or 0) or 5 * (attempt + 1), 30))
                except Exception:
                    break
            if pages is None:
                continue
            c = next((p["coordinates"][0] for p in pages.values() if p.get("coordinates")), None)
            geo.cache[key] = [c["lat"], c["lon"]] if c else None
            time.sleep(0.5)
        c = geo.cache.get(key)
        if c and areas.in_province(c[0], c[1], prov):
            return c[0], c[1], "exact", f"위키백과 「{n}」 문서 좌표", "src-cn-wiki"
    return None


def photon(names, prov, geo, areas):
    """OSM 이름 검색(Photon)으로 표기가 조금 다른 병원을 찾는다."""
    for n in names[:3]:
        key = f"photon:{n}"
        if key not in geo.cache:
            url = "https://photon.komoot.io/api/?" + urllib.parse.urlencode({"q": n, "limit": 6, "osm_tag": "amenity:hospital"})
            try:
                with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=20) as r:
                    feats = json.loads(r.read().decode("utf-8"))["features"]
                geo.cache[key] = [[f["geometry"]["coordinates"][1], f["geometry"]["coordinates"][0], f["properties"].get("name") or ""] for f in feats]
                time.sleep(0.4)
            except Exception:
                continue
        for lat, lon, found in geo.cache.get(key) or []:
            if found and same_hospital(n, found) and areas.in_province(lat, lon, prov):
                return lat, lon, "similar", f"OSM 검색 「{found}」(이름 유사)", "src-cn-osm"
    return None


def locate_fallback(names, name, prov, geo, areas, addresses, uni_coord):
    """건물을 못 찾으면 주소 → 소속 대학 → 도시 → 성 순으로 대표 위치를 쓰고 근사로 표시한다."""
    for n in names:
        addr = addresses.get(norm(n))
        if addr:
            for r in geo.search(addr):
                if areas.in_province(r[0], r[1], prov):
                    return r[0], r[1], "approximate", f"건물을 찾지 못해 주소({addr})의 대표점을 썼다.", "src-cn-osm"
    if uni_coord:
        return uni_coord[0], uni_coord[1], "approximate", f"건물을 찾지 못해 소속 대학({uni_coord[2]}) 위치를 썼다.", "src-cn-osm"
    city = place_in_name(name, prov)
    for q in ([f"{city} {prov}"] if city else []) + [prov]:
        for r in geo.search(q):
            if areas.in_province(r[0], r[1], prov):
                level = "도시" if city and q.startswith(city) else "성"
                return r[0], r[1], "approximate", f"건물을 찾지 못해 {level} 대표점을 썼다.", "src-cn-osm"
    return None


def locate(name, prov, idx, geo, areas, extra=()):
    """이름이 같은 OSM 지점 → Nominatim 순서로 찾고, 성 경계 밖의 좌표는 버린다."""
    for n in (name, *extra):
        for lat, lon, ref, _ in idx.get(norm(n), []):
            if areas.in_province(lat, lon, prov):
                return lat, lon, "exact", f"OSM {ref}", "src-cn-osm"
    for n in (name, *extra):
        for q in (f"{n} {prov}", n):
            for row in geo.search(q):
                if row[2] in ("amenity", "building", "healthcare", "office") and areas.in_province(row[0], row[1], prov):
                    same = norm(n)[:4] in norm(row[4])
                    if same:
                        return row[0], row[1], "exact", f"Nominatim: {row[4]}", "src-cn-osm"
    return None


def main():
    geo, areas = Geo(), Areas()
    bases = read_bases()
    three_a = read_3a()
    addresses = read_3a_address()
    hosp_idx = osm_index("osm_hospitals.json", ("name", "name:zh", "name:zh-Hans", "official_name", "alt_name", "old_name"))
    univ_idx = osm_index("osm_univ.json", ("name", "name:zh", "name:zh-Hans", "official_name"))
    print(f"수련기지 {len(bases)} (1차 {sum(1 in b['batches'] for b in bases)} · 2차 {sum(2 in b['batches'] for b in bases)} · 3차 {sum(3 in b['batches'] for b in bases)}) · 三甲 명단 {len(three_a)}", flush=True)

    index = json.load(open(os.path.join(ROOT, ".cache", "cn", "school_index.json"), encoding="utf-8"))
    schools, unresolved = [], []
    by_univ = {}
    # 北京协和医学院은 8년제만 두어 전공 목록의 이름이 달라 자동 판별에서 빠진다.
    names = json.load(open(os.path.join(RAW, "gk_schools.json"), encoding="utf-8"))["data"]
    for k, v in names.items():
        if v["name"] == "北京协和医学院" and k not in index["found"]:
            index["found"][k] = {"kinds": {"clinical": {"name": "临床医学", "years": "八年", "code": "100201"}}}
            info = os.path.join(SCHOOLS, f"{k}_info.json")
            if not os.path.exists(info):
                req = urllib.request.Request(f"https://static-data.gaokao.cn/www/2.0/school/{k}/info.json", headers={"User-Agent": UA})
                with urllib.request.urlopen(req, timeout=20) as r, open(info, "wb") as out:
                    out.write(r.read())
    for school_id, row in index["found"].items():
        path = os.path.join(SCHOOLS, f"{school_id}_info.json")
        if not os.path.exists(path):
            continue
        d = json.load(open(path, encoding="utf-8"))["data"]
        prov = prov_full(d.get("province_name") or "")
        if not prov:
            continue
        name = d["name"]
        addr = d.get("address") or None
        hit = locate(name, prov, univ_idx, geo, areas)
        precision, note = "approximate", "대학 대표 지점이다. 의학부·부속 캠퍼스 위치와 다를 수 있다."
        if hit:
            lat, lon, _, ref, src = hit
            note = f"{note} ({ref})"
        else:
            city = d.get("city_name") or ""
            found = None
            for q in (addr, f"{city} {d.get('town_name') or ''}".strip(), city):
                if not q:
                    continue
                for r in geo.search(q):
                    if areas.in_province(r[0], r[1], prov):
                        found = r
                        break
                if found:
                    break
            if not found:
                unresolved.append(name)
                continue
            lat, lon, src = found[0], found[1], "src-cn-osm"
            note = "대학 건물을 찾지 못해 주소·도시 대표점을 썼다."
        reg = areas.assign(lat, lon, prov)
        if not reg:
            unresolved.append(name)
            continue
        site = d.get("school_site") or d.get("site") or None
        if site and not site.startswith("http"):
            site = "http://" + site
        tags = [t for t, ok in (("985", d.get("f985") == "1"), ("211", d.get("f211") == "1"), ("双一流", d.get("dual_class_name") == "双一流")) if ok]
        nature = d.get("nature_name") or d.get("school_nature_name") or "미확인"
        for kind, prog in row["kinds"].items():
            dental = kind == "dental"
            rid = sid("cn-d" if dental else "cn-s", name)
            label = "口腔医学" if dental else "临床医学"
            rec = {
                "id": rid, "type": "medicalSchool", "country": "CN", "officialName": f"{name} {label}", "universityName": name, "schoolKind": label,
                "aliases": [name, *([x for x in (d.get("short") or "").split(",") if x])], **reg,
                "coord": {"lat": round(lat, 6), "lon": round(lon, 6), "sourceId": src, "status": "일부확인", "precision": precision, "asOf": RETRIEVED, "note": note},
                "universityUrl": site, "schoolUrl": None,
                "founded": ({"value": str(d["create_date"]), "status": "일부확인", "sourceId": "src-cn-gaokao", "note": "대학 창립 연도이며 의학 과정의 시작 연도와 다를 수 있다."}
                            if d.get("create_date") else {"status": "미확인"}),
                "quota": [], "logo": None, "sourceId": "src-cn-gaokao", "asOf": RETRIEVED,
                "intl": {"badges": [label, *tags], "traits": [], "rows": [
                    {"label": "전공", "value": f"{prog['name']} ({prog.get('years') or '학제 미확인'})"},
                    {"label": "설립 유형", "value": nature}, {"label": "주관 기관", "value": d.get("belong") or "미확인"},
                    {"label": "주소", "value": addr or "미확인"},
                ]},
            }
            if dental:
                rec["discipline"] = "dental"
            schools.append(rec)
            by_univ.setdefault(name, []).append(rec)
    geo.save()
    print("대학", len(by_univ), "레코드", len(schools), "위치 미확인", len(unresolved), flush=True)

    # 北京大学医学部·复旦大学上海医学院처럼 의학부가 따로 등록된 대학은 병원 이름의 대학명(北京大学…)으로 찾는다.
    univ_key = {}
    for u in by_univ:
        short = re.sub(r"(医学部|上海医学院|医学院)$", "", u)
        univ_key[short if short.endswith("大学") else u] = u
    univ_names = sorted(univ_key, key=len, reverse=True)
    hospitals, relations, no_coord = [], [], []
    for b in bases:
        name, prov = b["name"], b["province"]
        current = RENAMED.get(name)
        names = variants(name, current)
        uni = next((univ_key[u] for n in names for u in univ_names if n.startswith(u)), None)
        hit = (locate(name, prov, hosp_idx, geo, areas, tuple(names[1:])) or zh_wiki(names, prov, geo, areas)
               or fuzzy(names, prov, hosp_idx, areas) or photon(names, prov, geo, areas))
        # 같은 이름의 분원을 잡았을 수 있다. 명단의 본원 주소에서 8 km 넘게 떨어지면 주소 쪽을 믿는다.
        anchor = address_anchor(names, prov, geo, areas, addresses)
        if hit and anchor and km(hit[:2], anchor[:2]) > 8:
            near = None
            for n in names:
                short = re.sub(r"^.*?(?:大学|医学院)(?:附属)?", "", n)
                for key in {norm(n), norm(short)}:
                    for q in hosp_idx.get(key, []):
                        if km(q[:2], anchor[:2]) <= 4:
                            near = q
                            break
                    if near:
                        break
                if near:
                    break
            if near:
                hit = (near[0], near[1], "exact", f"OSM {near[2]} (명단 주소 근처의 본원)", "src-cn-osm")
            else:
                hit = (anchor[0], anchor[1], "approximate", f"같은 이름의 지점이 명단 주소({anchor[2]})와 멀어 주소 대표점을 썼다.", "src-cn-osm")
        if not hit:
            uc = None
            if uni:
                m = by_univ[uni][0]["coord"]
                uc = (m["lat"], m["lon"], uni) if areas.in_province(m["lat"], m["lon"], prov) else None
            hit = locate_fallback(names, name, prov, geo, areas, addresses, uc)
        if not hit:
            no_coord.append(f"{prov} {name}")
            continue
        lat, lon, precision, ref, src = hit
        reg = areas.assign(lat, lon, prov)
        if not reg:
            no_coord.append(f"{prov} {name}")
            continue
        dental = "口腔" in name
        is3a = any(norm(n) in three_a for n in names)
        traits = []
        if is3a:
            traits.append("cn3A")
        if uni or re.search(r"(大学|医学院).*(附属|医院)", name):
            traits.append("cnUniv")
        if SPECIALTY.search(name):
            traits.append("cnSpecialty")
        hid = sid("cn-h", prov, name)
        batch_txt = " · ".join(f"{x}차({ {1: 2014, 2: 2017, 3: 2020}[x] })" for x in sorted(b["batches"]))
        rows = [{"label": "수련기지", "value": f"국가 住培基地 {batch_txt}", "note": "일반의(全科) 전문 기지로 지정된 곳은 따로 표시한다." if b["gpOnly"] else None},
                {"label": "三甲", "value": "명단에 있음 (일부확인)" if is3a else "미확인", "note": "전국 공식 명부가 공개되어 있지 않아 제3자 명단과 대조했다. 없다고 해서 三甲이 아닌 것은 아니다."}]
        if current:
            rows.append({"label": "현재 명칭", "value": current, "note": "2018년 군 의료기관 개편에 따른 명칭으로, 명단에는 옛 이름으로 적혀 있다."})
        if b["gpOnly"]:
            rows.append({"label": "기지 범위", "value": "全科(일반의) 전문"})
        rec = {
            "id": hid, "type": "hospital", "country": "CN", "officialName": name, "commonName": name, "aliases": [x for x in names[1:] if x != name],
            "coord": {"lat": round(lat, 6), "lon": round(lon, 6), "sourceId": src, "status": "확인됨" if precision == "exact" else "일부확인",
                      "precision": "exact" if precision == "exact" else "approximate", "asOf": RETRIEVED,
                      "note": f"이름으로 찾은 지점이다 ({ref})." if precision in ("exact", "similar") else ref},
            **reg, "address": {"status": "미확인"}, "phone": None, "openedOn": None, "hiraKind": None, "beds": [], "bedDetail": None,
            "designations": {"tertiary": None, "emergency": []}, "universityRelations": [], "homepage": None, "logo": None,
            "history": {"status": "미확인"}, "centers": {"status": "미확인", "items": []}, "departments": {"status": "미확인", "items": []}, "staffing": {"status": "미확인"},
            "intl": {"badges": ["住培基地", *(["三甲"] if is3a else [])], "rows": rows, "traits": traits,
                     "sourceIds": [{1: "src-cn-base1", 2: "src-cn-base2", 3: "src-cn-base3"}[x] for x in b["batches"]] + (["src-cn-3a"] if is3a else [])},
        }
        if dental:
            rec["discipline"] = "dental"
        if uni:
            for m in by_univ[uni]:
                if dental != (m.get("discipline") == "dental"):
                    continue
                rec["universityRelations"].append({"schoolId": m["id"], "universityName": uni, "relationType": "대학 부속·소속 병원"})
                relations.append({"fromId": m["id"], "fromType": "medicalSchool", "toId": hid, "toType": "hospital", "relationType": "대학 부속·소속 병원",
                                  "sourceId": rec["intl"]["sourceIds"][0], "asOf": RETRIEVED, "status": "일부확인", "note": "병원 공식 명칭이 대학 이름으로 시작한다."})
        hospitals.append(rec)
    geo.save()

    networks = []
    for u, _ in by_univ.items():
        ids = [h["id"] for h in hospitals if any(r["universityName"] == u for r in h["universityRelations"])]
        if len(ids) >= 2:
            networks.append({"id": sid("net-cn", u), "country": "CN", "name": f"{u} 부속병원", "kind": "같은 대학 부속병원", "memberIds": ids,
                             "sourceId": "src-cn-base1", "status": "일부확인", "note": "병원 공식 명칭이 같은 대학 이름으로 시작한다."})

    sources = [
        {"id": "src-cn-base1", "title": "第一批住院医师规范化培训基地名录", "publisher": "国家卫生计生委办公厅 (医学教育网 전재)", "kind": "공식 명단", "publishedOn": "2014", "retrievedOn": RETRIEVED,
         "url": "https://www.med66.com/zhuyuanyishi/jidi/bi2107198243.shtml", "note": "1차 지정 명단. 중의 기지는 뺐다."},
        {"id": "src-cn-base2", "title": "关于公布第二批住院医师规范化培训基地名录的通知 (国卫办科教函〔2017〕998号)", "publisher": "国家卫生计生委办公厅·财政部办公厅", "kind": "공식 명단", "publishedOn": "2017-10-12", "retrievedOn": RETRIEVED,
         "url": "http://portal.smu.edu.cn/gpw/info/1004/1080.htm", "note": "스캔본 201곳을 사람이 읽어 옮기고 성별 건수를 대조했다."},
        {"id": "src-cn-base3", "title": "第三批西医住院医师规范化培训基地名录", "publisher": "国家卫生健康委员会 (医学教育网 전재)", "kind": "공식 명단", "publishedOn": "2020", "retrievedOn": RETRIEVED,
         "url": "https://www.med66.com/upload/resources/file/2020/12/14/181467.pdf", "note": "3차 지정 명단(서의)."},
        {"id": "src-cn-3a", "title": "全国三甲医院名单", "publisher": "A+医学百科", "kind": "2차 자료", "retrievedOn": RETRIEVED,
         "url": "https://www.a-hospital.com/w/%E5%85%A8%E5%9B%BD%E4%B8%89%E7%94%B2%E5%8C%BB%E9%99%A2%E5%90%8D%E5%8D%95", "note": "제3자가 정리한 명단으로 시점이 오래되었을 수 있다. 공식 통계상 2024년 말 三甲은 1,876곳이다."},
        {"id": "src-cn-gaokao", "title": "掌上高考 高校·专业 数据", "publisher": "中国教育在线", "kind": "교육 정보 서비스", "retrievedOn": RETRIEVED,
         "url": "https://www.gaokao.cn/", "note": "본과 대학의 临床医学·口腔医学 개설 여부, 소재지, 창립 연도."},
        {"id": "src-cn-osm", "title": "OpenStreetMap / Nominatim", "publisher": "OpenStreetMap contributors", "kind": "오픈데이터", "license": "ODbL 1.0",
         "url": "https://www.openstreetmap.org/copyright", "retrievedOn": RETRIEVED, "note": "병원·대학 좌표."},
        {"id": "src-cn-wiki", "title": "中文维基百科 병원 문서 좌표", "publisher": "Wikipedia", "kind": "2차 자료", "license": "CC BY-SA",
         "url": "https://zh.wikipedia.org/", "retrievedOn": RETRIEVED, "note": "OpenStreetMap 이름 대조로 찾지 못한 병원의 좌표."},
        {"id": "src-cn-geo", "title": "geoBoundaries China ADM1·ADM2 (OCHA·HDX), Natural Earth", "publisher": "geoBoundaries / Natural Earth", "kind": "경계 데이터", "license": "CC BY 3.0 IGO / Public Domain",
         "url": "https://www.geoboundaries.org/", "retrievedOn": RETRIEVED, "note": "성·지급시 경계. 위치 참고용이며 영유권에 대한 입장을 뜻하지 않는다."},
    ]
    doc = {
        "meta": {"country": "CN", "asOf": RETRIEVED, "note": "중국 본토 31개 성급 행정구역. 병원은 국가 전공의 수련기지(서의)만 수록한다.",
                 "counts": {"hospitals": len(hospitals), "schools": len(schools), "relations": len(relations), "networks": len(networks), "basesWithoutCoord": len(no_coord)},
                 "basesWithoutCoord": no_coord},
        "hospitals": hospitals, "schools": schools, "relations": relations, "networks": networks, "regions": areas.export(), "sources": sources,
    }
    out = os.path.join(ROOT, "public", "data", "cn.json")
    with open(out, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
    print(f"완료: 병원 {len(hospitals)} / 기지 {len(bases)} · 학교 {len(schools)} · 관계 {len(relations)} · 계열 {len(networks)} · 三甲 {sum('cn3A' in h['intl']['traits'] for h in hospitals)} · 좌표 못 찾음 {len(no_coord)} · {os.path.getsize(out) // 1024} KB")
    print("미확인 예:", no_coord[:12])


if __name__ == "__main__":
    main()
