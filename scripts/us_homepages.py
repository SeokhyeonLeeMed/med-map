"""미국 병원·대학의 공식 누리집 주소를 모은다(로고를 누리집 첫 화면에서 받기 위한 준비).

검색엔진은 자동 요청을 막거나 엉뚱한 결과를 주므로 쓰지 않고, 정리된 자료만 쓴다.
- OpenStreetMap: 미국의 amenity=hospital 전체(website·contact:website 태그). 병원 좌표와 1 km 안, 이름이 비슷한 것.
- 위키데이터: 미국 병원(P31/P279* 병원)·의과·치과대학의 공식 누리집(P856)·좌표. 병원은 1.5 km 안, 대학은 이름으로 맞춘다.
- AACOM 명부의 DO 학교 누리집(us_build.read_aacom).

결과: .cache/us/homepages.json  { "<기관 ID>": {"urls": [...], "via": [...]} }

    python -I -u scripts/us_homepages.py
"""
from __future__ import annotations

import json
import math
import os
import re
import sys
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, ".cache", "us")
OUT = os.path.join(RAW, "homepages.json")
UA = "med-map-build/1.0 (static map of medical schools; contact via repository)"
sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

OVERPASS = "https://maps.mail.ru/osm/tools/overpass/api/interpreter"
STOP = {"the", "of", "and", "at", "for", "in", "inc", "llc", "hospital", "hospitals", "medical", "center", "centre", "ctr",
        "med", "hosp", "health", "system", "campus", "regional", "school", "college", "university", "medicine", "s"}


def fetch_json(url, data=None, timeout=600):
    """429·503 이면 Retry-After(없으면 20초씩 늘려)만큼 쉬었다가 다시 묻는다."""
    import time
    for attempt in range(7):
        req = urllib.request.Request(url, data=data, headers={"User-Agent": UA, "Accept": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return json.loads(r.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            if e.code not in (429, 503) or attempt == 6:
                raise
            wait = int(e.headers.get("Retry-After") or 0) or 20 * (attempt + 1)
            print(f"  {e.code} — {min(wait, 120)}초 쉼")
            time.sleep(min(wait, 120))


def cached(name, make):
    fp = os.path.join(RAW, name)
    if not os.path.exists(fp):
        data = make()
        with open(fp, "w", encoding="utf-8") as f:
            json.dump(data, f)
    return json.load(open(fp, encoding="utf-8"))


def osm_hospitals():
    """미국 전체를 한 번에 물으면 미러가 시간 초과로 끊는다. 주마다 따로 묻는다."""
    import time
    import us_build
    from shapely.geometry import shape
    states = {f["properties"]["stateCode"]: shape(f["geometry"]).bounds
              for f in json.load(open(os.path.join(ROOT, "public", "geo", "us_state.json"), encoding="utf-8"))["features"]}
    part_dir = os.path.join(RAW, "osm_states")
    os.makedirs(part_dir, exist_ok=True)
    els = []
    for st in sorted(us_build.STATE_NAME):
        fp = os.path.join(part_dir, f"{st}.json")
        if not os.path.exists(fp):
            w, s, e, n = states[st]
            queries = [f'[out:json][timeout:300];area["ISO3166-2"="US-{st}"]->.a;nwr["amenity"="hospital"](area.a);out center tags;',
                       f'[out:json][timeout:300];nwr["amenity"="hospital"]({s},{w},{n},{e});out center tags;']
            part = None
            for attempt in range(6):
                q = queries[min(attempt // 2, 1)]  # 두 번 실패하면 주 영역 대신 경계 상자로 묻는다.
                try:
                    part = fetch_json(OVERPASS, data=urllib.parse.urlencode({"data": q}).encode(), timeout=400)["elements"]
                    break
                except Exception as ex:
                    print("  다시", st, str(ex)[:60])
                    time.sleep(10 * (attempt + 1))
            if part is None:
                print("  OSM 실패", st)
                continue
            json.dump(part, open(fp, "w", encoding="utf-8"))
            print(f"  OSM {st} {len(part)}")
            time.sleep(2)
        els += json.load(open(fp, encoding="utf-8"))
    return els


def sparql(q):
    return fetch_json("https://query.wikidata.org/sparql?format=json&query=" + urllib.parse.quote(q), timeout=300)["results"]["bindings"]


def wd_hospitals():
    q = """SELECT ?h ?hLabel ?site ?coord WHERE {
      ?h wdt:P31/wdt:P279* wd:Q16917; wdt:P17 wd:Q30; wdt:P625 ?coord; wdt:P856 ?site.
      SERVICE wikibase:label { bd:serviceParam wikibase:language "en". } }"""
    return sparql(q)


def wd_schools():
    q = """SELECT ?s ?sLabel ?site WHERE {
      VALUES ?t { wd:Q494230 wd:Q1371037 wd:Q2385804 wd:Q3918 wd:Q902104 wd:Q189004 wd:Q23002054 }
      ?s wdt:P31 ?t; wdt:P17 wd:Q30; wdt:P856 ?site.
      SERVICE wikibase:label { bd:serviceParam wikibase:language "en". } }"""
    return sparql(q)


def wiki_sites(titles):
    """영어 위키백과 문서 제목 → 위키데이터 공식 누리집(P856)·좌표(P625). 50개씩 묻고 캐시에 남긴다."""
    fp = os.path.join(RAW, "wiki_sites.json")
    known = json.load(open(fp, encoding="utf-8")) if os.path.exists(fp) else {}
    todo = [t for t in dict.fromkeys(titles) if t and t not in known]
    for i in range(0, len(todo), 50):
        chunk = todo[i:i + 50]
        q = fetch_json("https://en.wikipedia.org/w/api.php?" + urllib.parse.urlencode(
            {"action": "query", "prop": "pageprops", "ppprop": "wikibase_item|disambiguation", "titles": "|".join(chunk),
             "redirects": 1, "format": "json"}), timeout=60).get("query", {})
        alias = {m["from"]: m["to"] for k in ("normalized", "redirects") for m in q.get(k, [])}
        qid_of = {p.get("title"): p.get("pageprops", {}).get("wikibase_item") for p in q.get("pages", {}).values()
                  if "disambiguation" not in p.get("pageprops", {})}
        qids = {}
        for t in chunk:
            f = t
            while f in alias:
                f = alias[f]
            qids[t] = qid_of.get(f)
        ids = sorted({x for x in qids.values() if x})
        ents = {}
        for j in range(0, len(ids), 50):
            ents.update(fetch_json("https://www.wikidata.org/w/api.php?" + urllib.parse.urlencode(
                {"action": "wbgetentities", "ids": "|".join(ids[j:j + 50]), "props": "claims", "format": "json"}), timeout=60).get("entities", {}))
        for t in chunk:
            cl = ents.get(qids[t] or "", {}).get("claims", {})
            val = lambda p: next((c["mainsnak"]["datavalue"]["value"] for c in cl.get(p, []) if c["mainsnak"].get("datavalue")), None)
            coord = val("P625")
            known[t] = {"site": val("P856"), "coord": [coord["latitude"], coord["longitude"]] if coord else None}
        json.dump(known, open(fp, "w", encoding="utf-8"), ensure_ascii=False)
        print(f"  위키 {min(i + 50, len(todo))}/{len(todo)}")
    return known


def km(a, b):
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 6371 * 2 * math.asin(min(1, math.sqrt(h)))


EXPAND = {"ctr": "center", "med": "medical", "hosp": "hospital", "univ": "university", "st": "saint", "mt": "mount", "hlth": "health"}


def toks(name):
    words = [EXPAND.get(w, w) for w in re.findall(r"[a-z]+", name.lower())]
    return {w for w in words if w not in STOP and len(w) > 1}


def sim(a, b):
    x, y = toks(a), toks(b)
    return len(x & y) / len(x | y) if x and y else 0.0


def clean(url):
    url = url.strip()
    if not re.match(r"https?://", url):
        url = "https://" + url
    return url


def main():
    os.makedirs(RAW, exist_ok=True)
    doc = json.load(open(os.path.join(ROOT, "public", "data", "us.json"), encoding="utf-8"))
    osm = osm_hospitals()  # 주마다 .cache/us/osm_states/ 에 남긴다
    # 위키데이터 질의 서비스(WDQS)는 장애 때 분당 1건으로 막힌다. 실패하면 이번에는 건너뛴다(캐시에 남기지 않는다).
    def optional(name, make):
        if os.environ.get("SKIP_WDQS") and not os.path.exists(os.path.join(RAW, name)):
            return []
        try:
            return cached(name, make)
        except Exception as e:
            print("  WDQS 건너뜀:", str(e)[:80])
            return []
    wdh = optional("wd_hospitals_us.json", wd_hospitals)
    wds = optional("wd_schools_us.json", wd_schools)
    print(f"OSM 병원 {len(osm)} (누리집 {sum(1 for e in osm if 'website' in e.get('tags', {}) or 'contact:website' in e.get('tags', {}))}) · 위키데이터 병원 {len(wdh)} · 대학 {len(wds)}")

    def osm_pt(e):
        c = e.get("center") or e
        return (c.get("lat"), c.get("lon"))

    osm_sites = [(osm_pt(e), e["tags"].get("name", ""), e["tags"].get("website") or e["tags"].get("contact:website"))
                 for e in osm if e.get("tags", {}).get("website") or e.get("tags", {}).get("contact:website")]
    wd_sites = []
    for b in wdh:
        m = re.match(r"Point\(([-\d.]+) ([-\d.]+)\)", b["coord"]["value"])
        if m:
            wd_sites.append(((float(m.group(2)), float(m.group(1))), b["hLabel"]["value"], b["site"]["value"]))

    out = {}
    for h in doc["hospitals"]:
        here = (h["coord"]["lat"], h["coord"]["lon"])
        found = []
        for via, pool, radius in (("osm", osm_sites, 1.0), ("wikidata", wd_sites, 1.5)):
            best = None
            for pt, name, site in pool:
                if pt[0] is None or abs(pt[0] - here[0]) > 0.05 or abs(pt[1] - here[1]) > 0.07:
                    continue
                d = km(pt, here)
                s = sim(name, h["officialName"])
                if d <= radius and (s >= 0.34 or d <= 0.25):
                    score = s - d / 10
                    if not best or score > best[0]:
                        best = (score, site)
            if best:
                found.append((via, clean(best[1])))
        if found:
            urls = list(dict.fromkeys(u for _, u in found))
            out[h["id"]] = {"urls": urls, "via": [v for v, _ in found]}

    import us_build
    aacom = {a["name"]: a["web"] for a in us_build.read_aacom()}
    for s in doc["schools"]:
        urls, via = [], []
        if aacom.get(s["officialName"]):
            urls.append(aacom[s["officialName"]])
            via.append("aacom")
        best = max(((sim(b["sLabel"]["value"], s["officialName"]), b["site"]["value"]) for b in wds), default=(0, None))
        if best[0] >= 0.6:
            urls.append(clean(best[1]))
            via.append("wikidata")
        if urls:
            out[s["id"]] = {"urls": list(dict.fromkeys(urls)), "via": via}

    # 위키백과 문서 제목으로 한 번 더(병원은 위키데이터 좌표가 30 km 안일 때만).
    def hosp_titles(h):
        n = h["officialName"]
        return list(dict.fromkeys([n, re.sub(r",? (Inc|LLC|The)\.?$", "", n), re.sub(r"\bMed Ctr\b", "Medical Center", n),
                                   re.sub(r"\bHosp\b", "Hospital", n)]))
    titles = [t for h in doc["hospitals"] for t in hosp_titles(h)]
    titles += [t for s in doc["schools"] for t in (s["officialName"], s.get("universityName"))]
    info = wiki_sites(titles)
    for h in doc["hospitals"]:
        here = (h["coord"]["lat"], h["coord"]["lon"])
        for t in hosp_titles(h):
            x = info.get(t) or {}
            if x.get("site") and x.get("coord") and km(x["coord"], here) <= 30:
                rec = out.setdefault(h["id"], {"urls": [], "via": []})
                if clean(x["site"]) not in rec["urls"]:
                    rec["urls"].append(clean(x["site"]))
                    rec["via"].append("wikipedia")
                break
    for s in doc["schools"]:
        x = info.get(s["officialName"]) or {}
        if x.get("site"):
            rec = out.setdefault(s["id"], {"urls": [], "via": []})
            if clean(x["site"]) not in rec["urls"]:
                rec["urls"].insert(0, clean(x["site"]))
                rec["via"].insert(0, "wikipedia")
    # 그래도 주소가 없으면 위키백과 검색으로 문서를 찾는다(병원은 좌표 30 km, 대학은 제목이 이름과 비슷할 때).
    import time
    sfp = os.path.join(RAW, "wiki_search.json")
    found = json.load(open(sfp, encoding="utf-8")) if os.path.exists(sfp) else {}
    for kind, items in (("h", doc["hospitals"]), ("s", doc["schools"])):
        for x in items:
            if x["id"] in out:
                continue
            q = x["officialName"] + (f" {x['aliases'][-1]}" if kind == "h" else "")
            if q not in found:
                res = fetch_json("https://en.wikipedia.org/w/api.php?" + urllib.parse.urlencode(
                    {"action": "query", "list": "search", "srsearch": q, "srlimit": 3, "format": "json"}), timeout=60)
                found[q] = [r["title"] for r in res.get("query", {}).get("search", [])]
                json.dump(found, open(sfp, "w", encoding="utf-8"), ensure_ascii=False)
                time.sleep(1)
            info = wiki_sites(found[q])
            for t in found[q]:
                y = info.get(t) or {}
                if not y.get("site"):
                    continue
                # 도시 문서('Plano, Texas')·인물 문서('Alice Walton')가 잡히지 않도록 제목에 기관을 뜻하는 낱말이 있어야 한다.
                hosp_word = re.search(r"Hospital|Medical|Health|Clinic|Infirmary|Children", t) and not re.search(r", [A-Z][a-z]+( [A-Z][a-z]+)?$", t)
                school_word = re.search(r"University|College|School|Institute|Medicine|Dentistry|Dental", t)
                ok = (kind == "h" and hosp_word and y.get("coord") and km(y["coord"], (x["coord"]["lat"], x["coord"]["lon"])) <= 30
                      and sim(t, x["officialName"]) >= 0.25) or (kind == "s" and school_word and sim(t, x["officialName"]) >= 0.4)
                if ok:
                    out[x["id"]] = {"urls": [clean(y["site"])], "via": ["wikipedia-search:" + t]}
                    break
    json.dump(out, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=0)
    nh = sum(1 for h in doc["hospitals"] if h["id"] in out)
    ns = sum(1 for s in doc["schools"] if s["id"] in out)
    print(f"누리집: 병원 {nh}/{len(doc['hospitals'])} · 대학 {ns}/{len(doc['schools'])} → {OUT}")


if __name__ == "__main__":
    main()
