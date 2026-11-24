"""미국 의과·치과대학과 주요 교육병원을 모아 public/data/us.json 을 만든다.

원자료(.cache/us/raw)
- LCME 「Accredited MD Programs in the United States」: MD 과정 전체
- AACOM 「U.S. Colleges of Osteopathic Medicine」 College Directory PDF: DO 과정과 주소
- Wikipedia 「List of dental schools in the United States」: 치과대학 (2차 자료, 일부확인)
- CMS 「Provider of Services File」 2026 Q3: 병원 주소·병상·소유·전공의 수·의과대학 제휴

병원 범위: 현재 운영 중(PGM_TRMNTN_CD=00)이고 의과대학과 주요 제휴(MDCL_SCHL_AFLTN_CD=1)를 신고한
단기 급성기·어린이·필수접근 병원. 좌표는 미국 인구조사국 지오코더를 먼저 쓰고, 안 되면 OpenStreetMap 을 쓴다.

    python -I scripts/us_build.py
"""
import csv
import hashlib
import io
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request
import warnings

warnings.filterwarnings("ignore")
import pdfplumber
import requests
import shapely
from bs4 import BeautifulSoup
from shapely.geometry import Point, shape

sys.stdout.reconfigure(encoding="utf-8")
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
RAW = os.path.join(ROOT, ".cache", "us", "raw")
CACHE = os.path.join(ROOT, ".cache", "us", "geocode.json")
UA = "med-map-data-build/1.0"
AS_OF = "2026-07-01"
RETRIEVED = "2026-11-24"

STATE_NAME = {
    "AL": "Alabama", "AK": "Alaska", "AZ": "Arizona", "AR": "Arkansas", "CA": "California", "CO": "Colorado",
    "CT": "Connecticut", "DE": "Delaware", "DC": "District of Columbia", "FL": "Florida", "GA": "Georgia",
    "HI": "Hawaii", "ID": "Idaho", "IL": "Illinois", "IN": "Indiana", "IA": "Iowa", "KS": "Kansas", "KY": "Kentucky",
    "LA": "Louisiana", "ME": "Maine", "MD": "Maryland", "MA": "Massachusetts", "MI": "Michigan", "MN": "Minnesota",
    "MS": "Mississippi", "MO": "Missouri", "MT": "Montana", "NE": "Nebraska", "NV": "Nevada", "NH": "New Hampshire",
    "NJ": "New Jersey", "NM": "New Mexico", "NY": "New York", "NC": "North Carolina", "ND": "North Dakota", "OH": "Ohio",
    "OK": "Oklahoma", "OR": "Oregon", "PA": "Pennsylvania", "PR": "Puerto Rico", "RI": "Rhode Island",
    "SC": "South Carolina", "SD": "South Dakota", "TN": "Tennessee", "TX": "Texas", "UT": "Utah", "VT": "Vermont",
    "VA": "Virginia", "WA": "Washington", "WV": "West Virginia", "WI": "Wisconsin", "WY": "Wyoming",
}
STATE_CODE = {v: k for k, v in STATE_NAME.items()}
CONTROL = {
    "01": "종교 법인", "02": "민간 비영리", "03": "기타", "04": "민간 영리", "05": "연방 정부", "06": "주 정부",
    "07": "지방 정부", "08": "병원구·공공 기관", "09": "의사 소유", "10": "부족 정부",
}
PUBLIC_CONTROL = {"05", "06", "07", "08", "10"}
SUBTYPE = {"01": "단기 급성기 병원", "06": "어린이병원", "11": "필수접근병원(CAH)"}
ACRONYMS = {
    "UAB", "UCLA", "UCSF", "UCSD", "UCI", "UC", "NYU", "UPMC", "MUSC", "OHSU", "UVA", "VCU", "UTMB", "UT", "LSU", "SUNY",
    "CHI", "HCA", "USC", "NYC", "UF", "UNC", "UMC", "UK", "UW", "UI", "ECU", "WVU", "HSHS", "SSM", "AHN", "VA", "II", "III",
    "IV", "LLC", "INC", "MD", "PC", "TGH", "UNM", "UMASS", "CHOP", "MCV", "UTSW", "OSF", "JFK", "AU", "UH", "MU", "KU",
    "UMMC", "NCH", "MGH", "BJC", "CHRISTUS", "ECMC", "HMH", "HUP", "AMG",
}
SMALL = {"of", "the", "and", "at", "for", "in", "on", "de", "del", "la", "y"}


def title(s: str) -> str:
    words = re.split(r"(\s+|/|-)", s.strip())
    out = []
    for i, w in enumerate(words):
        if not w or re.fullmatch(r"\s+|/|-", w):
            out.append(w)
            continue
        bare = w.strip(".,()&'")
        if bare in ACRONYMS:
            out.append(w.replace(bare, "CHRISTUS" if bare == "CHRISTUS" else bare))
        elif bare == "ST":
            out.append(w.replace("ST", "St."))
        elif w.lower() in SMALL and i > 0:
            out.append(w.lower())
        elif re.match(r"^MC[A-Z]{2,}", w):
            out.append("Mc" + w[2:].capitalize())
        elif "'" in w:
            out.append("'".join(p.capitalize() for p in w.split("'")))
        else:
            out.append(w.capitalize())
    return re.sub(r"\s+", " ", "".join(out)).strip()


def sid(prefix: str, *parts) -> str:
    return f"{prefix}-{hashlib.sha1('|'.join(parts).encode('utf-8')).hexdigest()[:10]}"


def university_of(name: str) -> str:
    """학교 이름에서 대학 이름을 뽑는다. 의과·치과를 한 대학으로 묶고 병원 명칭과 대조하는 데 쓴다."""
    n = re.sub(r"\s+", " ", name).strip()
    n = re.sub(r"(?<=\w)–(?=\w)", "-", n)
    w = r"[A-Z][\w.&'’-]*"
    if "Upstate Medical University" in n:
        return "SUNY Upstate Medical University"
    m = re.match(rf"Medical University of {w}(?: {w})*?(?= College| School|$)", n)
    if m:
        return re.sub(r" (?:[A-Z][a-z]+ [A-Z]\.|(?:[A-Z]\.){2,})(?: .*)?$", "", m.group(0))
    # 'Western University of Health Sciences', 'Rosalind Franklin University of Medicine and Science' 처럼
    # 고유 이름이 'University of' 앞에 붙는 대학
    m = re.search(rf"((?:{w} ){{1,3}}University of (?:Health Sciences|Medicine and Science|Health Science|Science and Medicine))\b", n)
    if m and not m.group(1).startswith(("The ", "College ")):
        return m.group(1)
    # 텍사스 대학 체계는 캠퍼스마다 다른 기관이다(UTMB, UT 사우스웨스턴, UTHealth 휴스턴 …).
    m = re.search(r"University of Texas (Medical Branch|Health Science Center at (?:San Antonio|Houston)|Southwestern|Rio Grande Valley|"
                  r"at (?:San Antonio|Austin|Tyler|Houston|El Paso|Dallas|Arlington))", n)
    if m:
        return "University of Texas " + m.group(1)
    if n.startswith("UNT Health Fort Worth"):
        return "UNT Health Fort Worth"
    m = re.search(rf"((?:The )?University of {w}(?: (?:of|at|and|in|{w}))*(?:, {w}(?: {w})*)?)", n)
    if m:
        u = re.split(r" (?:School|College|Medical|Marnix|Frederick|Alpert|Geisel|Warren|David|Keck|Feinberg|Perelman|Miller|Morsani|"
                     r"Pritzker|Grossman|Carver|Larner|Long|Dell|Rocky|Health|Sciences|Center|Division)\b", m.group(1))[0]
        u = re.sub(r"^The ", "", u).rstrip(" ,")
        # 뒤에 붙은 기부자 이름('Leonard M. Miller', 'T.H. Chan', 'Roy J. and Lucille A. Carver')을 떼어 낸다.
        u = re.sub(r" (?:[A-Z][a-z]+ [A-Z]\.|(?:[A-Z]\.){2,})(?: .*)?$", "", u)
        u = re.sub(r" (?:Sanford|Adams)$", "", u)
        while re.search(r" (?:of|at|and|in)$", u):
            u = re.sub(r" (?:of|at|and|in)$", "", u)
        if u.count(" ") >= 2:
            return u
    m = re.search(rf"({w}(?: (?:&|{w})){{0,3}} University)\b", n)
    if m:
        return re.sub(r"^(?:(?:Medicine|Dentistry|Dental|School|College|Health|Sciences?|Center) )+", "", m.group(1).strip())
    return n


# ---------------------------------------------------------------- 지오코딩


class Geo:
    def __init__(self):
        self.cache = json.load(open(CACHE, encoding="utf-8")) if os.path.exists(CACHE) else {}
        self.last = 0.0

    def save(self):
        with open(CACHE, "w", encoding="utf-8") as f:
            json.dump(self.cache, f, ensure_ascii=False)

    def census_batch(self, rows):
        """rows: (id, street, city, state, zip). 결과를 cache['census:<id>'] 에 넣는다."""
        todo = [r for r in rows if f"census:{r[0]}" not in self.cache]
        for i in range(0, len(todo), 900):
            buf = io.StringIO()
            csv.writer(buf).writerows(todo[i:i + 900])
            res = requests.post(
                "https://geocoding.geo.census.gov/geocoder/locations/addressbatch",
                files={"addressFile": ("a.csv", buf.getvalue(), "text/csv")},
                data={"benchmark": "Public_AR_Current"},
                timeout=280,
            )
            res.raise_for_status()
            for row in csv.reader(io.StringIO(res.text)):
                if len(row) >= 6 and row[2] == "Match" and row[5]:
                    lon, lat = row[5].split(",")
                    self.cache[f"census:{row[0]}"] = [float(lat), float(lon), row[3]]
                elif row:
                    self.cache[f"census:{row[0]}"] = None
            self.save()

    def nominatim(self, q: str):
        key = f"nom:{q}"
        if key in self.cache:
            return self.cache[key]
        wait = 1.1 - (time.time() - self.last)
        if wait > 0:
            time.sleep(wait)
        self.last = time.time()
        url = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode(
            {"q": q, "format": "jsonv2", "limit": 3, "countrycodes": "us,pr"})
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=25) as r:
                rows = json.loads(r.read().decode("utf-8"))
        except Exception:
            return None
        val = [[float(x["lat"]), float(x["lon"]), x.get("category"), x.get("type"), x.get("display_name", "")[:90]] for x in rows]
        self.cache[key] = val
        if len(self.cache) % 20 == 0:
            self.save()
        return val


def km(a, b):
    from math import asin, cos, radians, sin, sqrt
    la1, lo1, la2, lo2 = map(radians, (a[0], a[1], b[0], b[1]))
    h = sin((la2 - la1) / 2) ** 2 + cos(la1) * cos(la2) * sin((lo2 - lo1) / 2) ** 2
    return 6371 * 2 * asin(min(1, sqrt(h)))


STOP = {"the", "of", "at", "and", "in", "for", "school", "college", "university", "medicine", "medical", "dentistry",
        "dental", "dmd", "health", "sciences", "science", "osteopathic"}


def tokens(name: str) -> set:
    return {t for t in re.findall(r"[a-z]+", name.lower()) if t not in STOP and len(t) > 1}


class Wiki:
    """위키백과 목록의 학교 문서와 그 문서 좌표. 학교 전용 문서의 좌표만 건물 좌표로 믿는다."""

    def __init__(self, geo: Geo):
        self.geo = geo
        self.pages = []
        for file in ("wiki_med.html", "wiki_dental.html"):
            soup = BeautifulSoup(open(os.path.join(RAW, file), encoding="utf-8"), "lxml")
            body = soup.select_one("#mw-content-text .mw-parser-output")
            for a in body.select("table.wikitable a[title], li a[title]"):
                title = a["title"]
                if re.search(r"Medic|Dent|Osteopath|Health", title) and "(page does not exist)" not in title:
                    self.pages.append((title, tokens(title) | tokens(a.get_text())))
        titles = sorted({t for t, _ in self.pages})
        todo = [t for t in titles if f"wiki:{t}" not in geo.cache]
        for i in range(0, len(todo), 40):
            chunk = todo[i:i + 40]
            url = "https://en.wikipedia.org/w/api.php?" + urllib.parse.urlencode(
                {"action": "query", "prop": "coordinates", "titles": "|".join(chunk), "redirects": 1, "format": "json",
                 "colimit": "max", "coprimary": "primary"})
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=40) as r:
                doc = json.loads(r.read().decode("utf-8"))["query"]
            alias = {}
            for key in ("normalized", "redirects"):
                for m in doc.get(key, []):
                    alias[m["from"]] = m["to"]
            found = {pg.get("title"): pg.get("coordinates", [None])[0] for pg in doc.get("pages", {}).values()}
            for t in chunk:
                final = t
                while final in alias:
                    final = alias[final]
                c = found.get(final)
                geo.cache[f"wiki:{t}"] = [c["lat"], c["lon"]] if c else None
            time.sleep(0.3)
        geo.save()

    def best(self, name: str):
        want = tokens(name)
        if not want:
            return None
        scored = []
        for title, tk in self.pages:
            if want & tk:
                scored.append((len(want & tk) / len(want | tk), title))
        if not scored:
            return None
        score, title = max(scored)
        return title if score >= 0.5 else None


WIKI = None


def locate_school(geo: Geo, name: str, city: str, st: str):
    """위키백과 학교 문서 → OSM 학교 건물 → 대학 지점 → 도시 대표점 순서. 도시에서 40 km 안일 때만 믿는다."""
    state = STATE_NAME[st]
    center = geo.nominatim(f"{city}, {state}")
    anchor = center[0][:2] if center else None
    near = lambda p: anchor is None or km(p, anchor) <= 40
    title = WIKI.best(name) if WIKI else None
    if title:
        c = geo.cache.get(f"wiki:{title}")
        if c and near(c):
            return c[0], c[1], "exact", f"위키백과 「{title}」 문서 좌표."
    uni = university_of(name)
    queries = [f"{name}, {city}, {state}"]
    if title:
        queries.append(f"{title}, {city}, {state}")
    for q in queries:
        for row in geo.nominatim(q) or []:
            if row[2] in ("amenity", "building", "office") and near(row[:2]):
                return row[0], row[1], "exact", None
    for q in (f"{uni} School of Medicine, {city}, {state}", f"{uni}, {city}, {state}"):
        for row in geo.nominatim(q) or []:
            if row[2] in ("amenity", "building", "office") and near(row[:2]):
                return row[0], row[1], "approximate", f"학교 건물을 못 찾아 대학 지점을 썼다: {row[4]}"
    if anchor:
        return anchor[0], anchor[1], "approximate", f"학교 건물을 찾지 못해 {city} 도시 대표점을 썼다."
    return None, None, None, None


# ---------------------------------------------------------------- 원자료 읽기


def read_lcme():
    soup = BeautifulSoup(open(os.path.join(RAW, "lcme.html"), encoding="utf-8"), "lxml")
    out = []
    for tr in soup.find("table").find_all("tr")[1:]:
        c = [td.get_text(" ", strip=True) for td in tr.find_all("td")]
        if len(c) >= 6 and c[0] in STATE_CODE:
            out.append({"state": STATE_CODE[c[0]], "name": c[1], "city": c[2], "status": c[4], "year": c[5]})
    return out


# AACOM 명부 표의 칸 경계(x 좌표). 모든 쪽에서 같다: 이름 | 약칭 | 누리집 | 주소 | 도시 | 주 | 우편번호
AACOM_COLS = (222, 295, 460, 562, 635, 670)
AACOM_KEYS = ("name", "acr", "web", "addr", "city", "st", "zip")


def read_aacom():
    """칸 경계로 낱말을 나눈다. 주·우편번호 칸이 찬 줄이 학교의 첫 줄이고(칸은 위쪽 맞춤),
    다음 첫 줄까지의 줄들은 그 학교 칸의 이어진 글이다. 쪽이 바뀌어도 이어 붙인다."""
    records = []
    with pdfplumber.open(os.path.join(RAW, "aacom_directory.pdf")) as pdf:
        for page in pdf.pages:
            words = sorted(page.extract_words(x_tolerance=1.5, y_tolerance=2), key=lambda w: (w["top"], w["x0"]))
            # 머리글은 첫 쪽에만 있다.
            head = next((w["top"] for w in words if w["text"] == "Acronym"), -10)
            lines, cur = [], []
            for w in words:
                if w["top"] <= head + 4:
                    continue
                if cur and w["top"] - cur[0]["top"] > 3.5:
                    lines.append(cur)
                    cur = []
                cur.append(w)
            if cur:
                lines.append(cur)
            for line in lines:
                texts = [w["text"] for w in line]
                if texts[0] == "Page" or any(re.fullmatch(r"\d+/\d+/\d+", t) for t in texts):
                    continue
                cells = {k: [] for k in AACOM_KEYS}
                for w in sorted(line, key=lambda x: x["x0"]):
                    cells[AACOM_KEYS[sum(w["x0"] >= c for c in AACOM_COLS)]].append(w["text"])
                first = any(t in STATE_NAME for t in cells["st"]) and any(re.fullmatch(r"\d{5}", t) for t in cells["zip"])
                if first:
                    records.append(cells)
                elif records:
                    for k in AACOM_KEYS[:5]:
                        records[-1][k] += cells[k]
    out = []
    for r in records:
        web = "".join(r["web"])
        if web and not web.startswith("http"):
            web = "https://" + web
        name = " ".join(r["name"]).replace("Osteopathi ", "Osteopathic ")
        out.append({"name": re.sub(r"\s+", " ", name).strip(), "acronym": " ".join(r["acr"]).replace("- ", "-"), "web": web,
                    "street": " ".join(r["addr"]).rstrip(", ").replace("Buildling", "Building"), "city": " ".join(r["city"]).replace("Melborne", "Melbourne").replace("Confroe", "Conroe"),
                    "state": r["st"][0], "zip": next(t for t in r["zip"] if re.fullmatch(r"\d{5}", t))})
    return out


def read_dental():
    soup = BeautifulSoup(open(os.path.join(RAW, "wiki_dental.html"), encoding="utf-8"), "lxml")
    body = soup.select_one("#mw-content-text .mw-parser-output")
    out, state = [], None
    for el in body.find_all(["h2", "li"]):
        if el.name == "h2":
            t = el.get_text(strip=True).replace("[edit]", "")
            state = STATE_CODE.get(t)
            if t in ("See also", "References", "External links"):
                break
            continue
        if not state or el.find_parent(["table", "nav"]):
            continue
        text = re.sub(r"\[\d+\]", "", el.get_text(" ", strip=True))
        text = re.sub(r"\s+,", ",", text)
        if "," not in text:
            continue
        name, city = [x.strip() for x in text.rsplit(",", 1)]
        name = re.sub(r"\s+", " ", name)
        name = re.sub(r"\s*\(Baltimore\), founded as .*$", "", name)
        # Eastman 은 DDS·DMD 과정이 없는 졸업 후 수련 기관이다.
        if not re.search(r"Dent|Oral", name) or name.startswith("Eastman Institute"):
            continue
        out.append({"state": state, "name": name, "city": re.sub(r"\s*\(.*$", "", city)})
    return out


def read_hospitals():
    with open(os.path.join(RAW, "pos_hospital.csv"), encoding="latin-1") as f:
        rows = list(csv.DictReader(f))
    return [r for r in rows if r["PGM_TRMNTN_CD"] == "00" and r["MDCL_SCHL_AFLTN_CD"] == "1"
            and r["PRVDR_CTGRY_SBTYP_CD"] in SUBTYPE and r["STATE_CD"] in STATE_NAME]


# ---------------------------------------------------------------- 조립


class Regions:
    def __init__(self):
        fc = json.load(open(os.path.join(ROOT, "public", "geo", "us_county.json"), encoding="utf-8"))
        self.feats = [(f["properties"], shape(f["geometry"])) for f in fc["features"]]
        self.tree = shapely.STRtree([g for _, g in self.feats])
        self.macros, self.subs = {}, {}

    def assign(self, lat, lon, st):
        pt = Point(lon, lat)
        hits = [i for i in self.tree.query(pt) if self.feats[i][1].covers(pt) and self.feats[i][0]["stateCode"] == st]
        if not hits:  # 해안가 점은 단순화한 경계 밖으로 떨어질 수 있다. 같은 주의 가까운 카운티로 붙인다.
            near = self.tree.query(pt.buffer(0.2))
            near = [i for i in near if self.feats[i][0]["stateCode"] == st]
            if not near:
                return None
            hits = [min(near, key=lambda i: self.feats[i][1].distance(pt))]
        p = self.feats[hits[0]][0]
        sub = f"us-{p['code'][2:]}"
        macro = f"us-{st}"
        self.macros.setdefault(macro, {"id": macro, "name": STATE_NAME[st], "sidocd": f"us{st}",
                                       "officialName": STATE_NAME[st], "subRegions": []})
        if sub not in self.subs:
            self.subs[sub] = {"id": sub, "order": 0, "name": p["name"], "macroRegions": [macro], "sgg": [p["code"]],
                              "note": f"{STATE_NAME[st]} {p['name']}"}
            self.macros[macro]["subRegions"].append(sub)
        return {"sgg": p["code"], "sggName": f"{p['name']}, {st}", "subRegionId": sub, "macroRegionIds": [macro]}

    def export(self):
        macros = sorted(self.macros.values(), key=lambda m: m["name"])
        order, subs = 0, []
        for m in macros:
            m["subRegions"].sort(key=lambda s: self.subs[s]["name"])
            for s in m["subRegions"]:
                order += 1
                self.subs[s]["order"] = 3000 + order
                subs.append(self.subs[s])
        return {"meta": {}, "macroRegions": macros, "subRegions": subs}


def school_record(rid, name, uni, kind, reg, coord, src, discipline=None, web=None, founded=None, rows=None, badges=None):
    rec = {
        "id": rid, "type": "medicalSchool", "country": "US", "officialName": name, "universityName": uni,
        "schoolKind": kind, "aliases": [uni] if uni != name else [], **reg, "coord": coord, "universityUrl": web,
        "schoolUrl": None, "founded": founded or {"status": "미확인"}, "quota": [], "logo": None,
        "sourceId": src, "asOf": RETRIEVED, "intl": {"badges": badges or [], "rows": rows or [], "traits": []},
    }
    if discipline:
        rec["discipline"] = discipline
    return rec


def main():
    global WIKI
    geo = Geo()
    WIKI = Wiki(geo)
    regions = Regions()
    lcme, aacom, dental, pos = read_lcme(), read_aacom(), read_dental(), read_hospitals()
    print(f"LCME {len(lcme)} · AACOM {len(aacom)} · 치과 {len(dental)} · CMS 병원 {len(pos)}", flush=True)

    geo.census_batch([(r["PRVDR_NUM"], r["ST_ADR"], r["CITY_NAME"], r["STATE_CD"], r["ZIP_CD"][:5]) for r in pos])
    geo.census_batch([(sid("do", a["name"], a["city"]), a["street"], a["city"], a["state"], a["zip"]) for a in aacom])

    schools, skipped = [], []

    for s in lcme:
        lat, lon, precision, note = locate_school(geo, s["name"], s["city"], s["state"])
        reg = regions.assign(lat, lon, s["state"]) if lat is not None else None
        if not reg:
            skipped.append(s["name"])
            continue
        coord = {"lat": round(lat, 6), "lon": round(lon, 6), "sourceId": "src-us-osm", "status": "확인됨" if precision == "exact" else "일부확인",
                 "precision": precision, "asOf": RETRIEVED}
        if note:
            coord["note"] = note
        status_ko = {"Full": "정식 인증", "Provisional": "잠정 인증", "Preliminary": "예비 인증"}.get(s["status"], s["status"])
        schools.append(school_record(
            sid("us-s", s["name"]), s["name"], university_of(s["name"]), "MD", reg, coord, "src-us-lcme",
            founded={"value": s["year"], "status": "확인됨", "sourceId": "src-us-lcme", "note": "LCME 최초 인증 연도(설립 연도와 다를 수 있다)."},
            rows=[{"label": "학위", "value": "MD (Doctor of Medicine)"}, {"label": "인증 기관", "value": "LCME"},
                  {"label": "인증 상태", "value": status_ko}, {"label": "도시", "value": f"{s['city']}, {s['state']}"}],
            badges=["MD", *([status_ko] if s["status"] != "Full" else [])],
        ))

    for a in aacom:
        key = sid("do", a["name"], a["city"])
        hit = geo.cache.get(f"census:{key}")
        if hit:
            lat, lon, precision, note, src = hit[0], hit[1], "exact", None, "src-us-census"
        else:
            lat, lon, precision, note = locate_school(geo, a["name"], a["city"], a["state"])
            src = "src-us-osm"
        reg = regions.assign(lat, lon, a["state"]) if lat is not None else None
        if not reg:
            skipped.append(a["name"])
            continue
        coord = {"lat": round(lat, 6), "lon": round(lon, 6), "sourceId": src, "status": "확인됨" if precision == "exact" else "일부확인",
                 "precision": precision, "asOf": RETRIEVED}
        if note:
            coord["note"] = note
        schools.append(school_record(
            sid("us-s", a["name"], a["city"]), a["name"], university_of(a["name"]), "DO", reg, coord, "src-us-aacom", web=a["web"] or None,
            rows=[{"label": "학위", "value": "DO (Doctor of Osteopathic Medicine)"}, {"label": "인증 기관", "value": "COCA (AOA)"},
                  {"label": "약칭", "value": a["acronym"] or "미확인"}, {"label": "주소", "value": f"{a['street']}, {a['city']}, {a['state']} {a['zip']}"}],
            badges=["DO"],
        ))

    for d in dental:
        lat, lon, precision, note = locate_school(geo, d["name"], d["city"], d["state"])
        reg = regions.assign(lat, lon, d["state"]) if lat is not None else None
        if not reg:
            skipped.append(d["name"])
            continue
        coord = {"lat": round(lat, 6), "lon": round(lon, 6), "sourceId": "src-us-osm", "status": "확인됨" if precision == "exact" else "일부확인",
                 "precision": precision, "asOf": RETRIEVED}
        if note:
            coord["note"] = note
        schools.append(school_record(
            sid("us-d", d["name"], d["city"]), d["name"], university_of(d["name"]), "DDS·DMD", reg, coord, "src-us-wiki-dental", discipline="dental",
            rows=[{"label": "학위", "value": "DDS 또는 DMD"}, {"label": "인증 기관", "value": "CODA (ADA)"}, {"label": "도시", "value": f"{d['city']}, {d['state']}"}],
            badges=["DDS·DMD"],
        ))
    geo.save()

    hospitals, relations = [], []
    by_state_uni = {}
    for s in schools:
        if s.get("discipline") != "dental":
            by_state_uni.setdefault((s["macroRegionIds"][0], s["universityName"].upper()), []).append(s)

    def num(v):
        try:
            return int(float(v))
        except (TypeError, ValueError):
            return None

    for r in pos:
        hit = geo.cache.get(f"census:{r['PRVDR_NUM']}")
        name = title(r["FAC_NAME"])
        city = title(r["CITY_NAME"])
        st = r["STATE_CD"]
        src = "src-us-census"
        if hit:
            lat, lon, precision, note = hit[0], hit[1], "exact", None
        else:
            found = None
            for q in (f"{name}, {city}, {STATE_NAME[st]}", f"{r['ST_ADR']}, {city}, {STATE_NAME[st]} {r['ZIP_CD'][:5]}"):
                rows = geo.nominatim(q) or []
                if rows:
                    found = rows[0]
                    break
            if not found:
                center = geo.nominatim(f"{city}, {STATE_NAME[st]}") or []
                if not center:
                    skipped.append(name)
                    continue
                lat, lon, precision, note, src = center[0][0], center[0][1], "approximate", f"주소 좌표를 찾지 못해 {city} 도시 대표점을 썼다.", "src-us-osm"
            else:
                lat, lon, precision, note, src = found[0], found[1], "exact", "인구조사국 지오코더에 없는 주소라 OpenStreetMap 좌표를 썼다.", "src-us-osm"
        reg = regions.assign(lat, lon, st)
        if not reg:
            skipped.append(name)
            continue
        coord = {"lat": round(lat, 6), "lon": round(lon, 6), "sourceId": src, "status": "확인됨" if precision == "exact" else "일부확인",
                 "precision": precision, "asOf": AS_OF}
        if note:
            coord["note"] = note
        beds = num(r["BED_CNT"]) or num(r["CRTFD_BED_CNT"])
        try:
            residents = round(float(r.get("RSDNT_PHYSN_CNT") or 0))
        except ValueError:
            residents = 0
        sw = lambda k: r.get(k) == "Y"
        programs = [n for k, n in (("RSDNT_PGM_ALPTHC_SW", "MD 계열"), ("RSDNT_PGM_OSTPTHC_SW", "DO 계열"), ("RSDNT_PGM_DNTL_SW", "치과"),
                                   ("RSDNT_PGM_PDTRC_SW", "족부"), ("RSDNT_PGM_OTHR_SW", "기타")) if sw(k)]
        traits = []
        if sw("RSDNT_PGM_ALPTHC_SW") or sw("RSDNT_PGM_OSTPTHC_SW"):
            traits.append("usResidency")
        if r["PRVDR_CTGRY_SBTYP_CD"] == "06":
            traits.append("usChildren")
        if r["GNRL_CNTL_TYPE_CD"] in PUBLIC_CONTROL:
            traits.append("usPublic")
        hid = f"us-h-{r['PRVDR_NUM']}"
        address = f"{title(r['ST_ADR'])}, {city}, {st} {r['ZIP_CD'][:5]}"
        phone = re.sub(r"^(\d{3})(\d{3})(\d{4})$", r"\1-\2-\3", r["PHNE_NUM"] or "") or None
        info_rows = [
            {"label": "병원 유형", "value": SUBTYPE[r["PRVDR_CTGRY_SBTYP_CD"]]},
            {"label": "운영 주체", "value": CONTROL.get(r["GNRL_CNTL_TYPE_CD"], "미확인")},
            {"label": "의과대학 제휴", "value": "주요 제휴 (Major)", "note": "병원이 CMS 에 신고한 값이며, 제휴 대학의 이름은 이 자료에 없다."},
            {"label": "수련 프로그램", "value": " · ".join(programs) if programs else "신고 없음"},
        ]
        if residents:
            info_rows.append({"label": "전공의 수", "value": f"약 {residents:,}명", "note": "CMS 에 신고한 값으로 소수까지 적혀 상근 환산일 수 있다. 정원과 다르다."})
        info_rows.append({"label": "CMS 번호", "value": r["PRVDR_NUM"]})
        rec = {
            "id": hid, "type": "hospital", "country": "US", "officialName": name, "commonName": name, "aliases": [r["PRVDR_NUM"], city],
            "coord": coord, **reg,
            "address": {"value": address, "postcode": r["ZIP_CD"][:5], "sourceId": "src-us-cms-pos", "asOf": AS_OF, "status": "확인됨"},
            "phone": phone, "openedOn": None, "hiraKind": None,
            "beds": [{"kind": "총 병상", "value": beds, "sourceId": "src-us-cms-pos", "asOf": AS_OF, "status": "확인됨"}] if beds else [],
            "bedDetail": None, "designations": {"tertiary": None, "emergency": []}, "universityRelations": [], "homepage": None, "logo": None,
            "history": {"status": "미확인"}, "centers": {"status": "미확인", "items": []},
            "departments": {"status": "미확인", "items": []}, "staffing": {"status": "미확인"},
            "intl": {"badges": ["교육병원"] + (["어린이병원"] if "usChildren" in traits else []), "rows": info_rows, "traits": traits,
                     "sourceIds": ["src-us-cms-pos"]},
        }
        # 병원 공식 명칭에 대학 이름이 그대로 들어 있고 같은 주일 때만 잇는다.
        upper = r["FAC_NAME"].upper()
        for (macro, uni), members in by_state_uni.items():
            if macro != f"us-{st}" or len(uni) < 10 or uni not in upper:
                continue
            for m in members:
                rec["universityRelations"].append({"schoolId": m["id"], "universityName": m["universityName"], "relationType": "대학 명칭 병원"})
                relations.append({"fromId": m["id"], "fromType": "medicalSchool", "toId": hid, "toType": "hospital",
                                  "relationType": "대학 명칭 병원", "sourceId": "src-us-cms-pos", "asOf": AS_OF, "status": "일부확인",
                                  "note": "병원 공식 명칭에 대학 이름이 들어 있다. 실제 수련 제휴 범위는 더 넓을 수 있다."})
        hospitals.append((rec, r))

    networks = []

    sources = [
        {"id": "src-us-lcme", "title": "Accredited MD Programs in the United States", "publisher": "Liaison Committee on Medical Education (LCME)", "kind": "공식 명부",
         "url": "https://lcme.org/directory/accredited-u-s-programs/", "retrievedOn": RETRIEVED, "note": "MD 과정·도시·인증 상태·최초 인증 연도."},
        {"id": "src-us-aacom", "title": "U.S. Colleges of Osteopathic Medicine — College Directory", "publisher": "American Association of Colleges of Osteopathic Medicine (AACOM)", "kind": "협회 명부",
         "url": "https://aacom.org/become-a-doctor/u-s-colleges-of-osteopathic-medicine", "retrievedOn": RETRIEVED, "note": "DO 과정의 이름·캠퍼스·주소."},
        {"id": "src-us-wiki-dental", "title": "List of dental schools in the United States", "publisher": "Wikipedia", "kind": "2차 자료",
         "url": "https://en.wikipedia.org/wiki/List_of_dental_schools_in_the_United_States", "license": "CC BY-SA", "retrievedOn": RETRIEVED, "note": "CODA 공식 명부를 대조하지 못한 2차 자료다."},
        {"id": "src-us-cms-pos", "title": "Provider of Services File — Hospital (2026 Q3)", "publisher": "Centers for Medicare & Medicaid Services (CMS)", "kind": "공공데이터",
         "url": "https://data.cms.gov/provider-characteristics/hospitals-and-other-facilities/provider-of-services-file-quality-improvement-and-evaluation-system", "license": "U.S. Public Domain", "asOf": AS_OF, "retrievedOn": RETRIEVED,
         "note": "병원 이름·주소·병상·운영 주체·전공의 수·의과대학 제휴. 병원이 신고한 값이다."},
        {"id": "src-us-census", "title": "Census Geocoder (Public_AR_Current)", "publisher": "U.S. Census Bureau", "kind": "공공 서비스",
         "url": "https://geocoding.geo.census.gov/geocoder/", "license": "U.S. Public Domain", "retrievedOn": RETRIEVED, "note": "주소를 좌표로 바꾼 값."},
        {"id": "src-us-osm", "title": "OpenStreetMap / Nominatim", "publisher": "OpenStreetMap contributors", "kind": "오픈데이터",
         "url": "https://www.openstreetmap.org/copyright", "license": "ODbL 1.0", "retrievedOn": RETRIEVED, "note": "학교 건물과 지오코더에 없는 주소의 좌표."},
        {"id": "src-us-geoboundaries", "title": "geoBoundaries USA ADM1·ADM2 (U.S. Census MAF/TIGER)", "publisher": "geoBoundaries", "kind": "경계 데이터",
         "url": "https://www.geoboundaries.org/", "license": "Public Domain", "retrievedOn": RETRIEVED, "note": "주·카운티 경계를 단순화해 썼다."},
    ]
    hosp = [h for h, _ in hospitals]
    doc = {
        "meta": {"country": "US", "asOf": AS_OF, "note": "병원은 의과대학 주요 제휴를 신고한 운영 중인 병원만 수록한다.",
                 "counts": {"hospitals": len(hosp), "schools": len(schools), "relations": len(relations), "networks": len(networks)}},
        "hospitals": hosp, "schools": schools, "relations": relations, "networks": networks, "regions": regions.export(), "sources": sources,
    }
    with open(os.path.join(ROOT, "public", "data", "us.json"), "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
    geo.save()
    exact = sum(1 for x in schools if x["coord"]["precision"] == "exact")
    print(f"완료: 병원 {len(hosp)} · 학교 {len(schools)} (MD {sum(x['schoolKind']=='MD' for x in schools)} · DO {sum(x['schoolKind']=='DO' for x in schools)} · 치과 {sum(x.get('discipline')=='dental' for x in schools)}), 학교 정확 좌표 {exact}, 관계 {len(relations)}, 계열 {len(networks)}, 제외 {len(skipped)} {skipped[:5]}")
    print("병원 좌표:", {p: sum(1 for h in hosp if h['coord']['precision'] == p) for p in ('exact', 'approximate')}, "크기", os.path.getsize(os.path.join(ROOT, 'public', 'data', 'us.json')) // 1024, "KB")


if __name__ == "__main__":
    main()
