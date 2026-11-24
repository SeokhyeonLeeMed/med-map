"""중국 병원의 공식 누리집 주소와 병원 로고를 有来医生(m.youlai.cn) 병원 자료에서 찾는다.

1. 성별 병원 목록(/yyk/hospital/<성>/0/<쪽>/)을 끝까지 넘겨 병원 번호·이름·주소를 모은다.
2. cn.json 병원과 이름(정식 명칭·별칭)으로 맞춘다. 정확히 같거나, 市·省·族 를 빼고 한쪽이 다른 쪽을 품는 것이 하나뿐일 때.
3. 맞춘 병원의 소개 페이지에서 '医院官网' 주소와 로고 이미지 주소를 읽는다.

결과: .cache/cn/youlai.json  { "<병원 ID>": {"youlaiId", "youlaiName", "home", "logo"} }
요청은 1초에 한 번 이하이고, 받은 페이지는 .cache/cn/youlai/ 에 남겨 다시 받지 않는다.

    python -I -u scripts/cn_youlai.py
"""
from __future__ import annotations

import json
import os
import re
import sys
import time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, ".cache", "cn", "youlai")
OUT = os.path.join(ROOT, ".cache", "cn", "youlai.json")
UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"
sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
os.makedirs(CACHE, exist_ok=True)
_last = [0.0]


def get(path):
    """m.youlai.cn 페이지를 받는다(캐시 우선)."""
    key = re.sub(r"[^a-z0-9]+", "_", path.lower()).strip("_") + ".html"
    fp = os.path.join(CACHE, key)
    if os.path.exists(fp):
        return open(fp, encoding="utf-8").read()
    wait = 1.0 - (time.time() - _last[0])
    if wait > 0:
        time.sleep(wait)
    for attempt in range(4):
        try:
            req = urllib.request.Request("https://m.youlai.cn" + path, headers={"User-Agent": UA, "Accept-Language": "zh-CN,zh;q=0.9"})
            with urllib.request.urlopen(req, timeout=30) as r:
                html = r.read().decode("utf-8", "replace")
            break
        except urllib.error.HTTPError as e:
            if e.code == 404:
                html = ""
                break
            time.sleep(5 * (attempt + 1))
        except Exception:
            time.sleep(5 * (attempt + 1))
    else:
        raise RuntimeError("받지 못함: " + path)
    _last[0] = time.time()
    with open(fp, "w", encoding="utf-8") as f:
        f.write(html)
    return html


def strip(t):
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", t)).strip()


def norm(s):
    return re.sub(r"[市省族]", "", s.replace("分院", "医院"))


def contains(a, b):
    """한쪽이 다른 쪽을 품되, 남는 글자가 다른 병원·분원을 가리키지 않을 때만(南京鼓楼医院集团宿迁市人民医院 ≠ 南京鼓楼医院)."""
    if a == b:
        return True
    long, short = (a, b) if len(a) > len(b) else (b, a)
    if short not in long:
        return False
    rest = long.replace(short, "", 1)
    return not re.search(r"集团|医疗区|院区|分院|分部|门诊部", rest)


def bigrams(s):
    return {s[i:i + 2] for i in range(len(s) - 1)}


def dice(a, b):
    x, y = bigrams(a), bigrams(b)
    return 2 * len(x & y) / (len(x) + len(y)) if x and y else 0.0


def crawl_lists():
    hosp = {}
    for p in range(1, 41):
        page, seen_page = 1, set()
        while True:
            html = get(f"/yyk/hospital/{p}/0/{page}/")
            items = re.findall(r'href="/yyk/hospindex/(\d+)/"[^>]*>(.*?)</a>', html, re.S)
            ids = tuple(i for i, _ in items)
            if not items or ids in seen_page:
                break
            seen_page.add(ids)
            title = re.search(r"<title>(.*?)的", html)
            prov = title.group(1) if title else str(p)
            for i, t in items:
                text = strip(t)
                m = re.match(r"(\S+)\s+(.*)", text)
                name = m.group(1) if m else text
                hosp.setdefault(i, {"id": i, "name": name, "text": text[:200], "prov": prov})
            page += 1
        print(f"  성 {p}: 누적 {len(hosp)}곳")
    return hosp


def detail(yid):
    html = get(f"/sg/yyk/hospindex/{yid}/")
    home = re.search(r'<a href="(https?://[^"]+)"><div[^>]*class="descItem[^"]*"><span class="descTitle[^"]*">医院官网', html)
    # 머리말의 'logo--' 칸은 有来医生 자체 로고다. 병원 로고는 페이지에 실린 hospital_info.logo_url 에 있다.
    logo = re.search(r'"hospital_info":\{"id":\d+.*?"logo_url":"([^"]*)"', html, re.S)
    url = logo.group(1).replace(chr(92) + "u002F", "/") if logo else ""
    return {"home": home.group(1) if home else None, "logo": url if url.startswith("http") else None}


def zh_wiki_homes(hospitals):
    """有来医生에 없는 병원은 중국어 위키백과 검색 → 위키데이터 공식 누리집(P856). 제목이 병원 이름을 품거나 그 반대일 때만."""
    import urllib.parse
    fp = os.path.join(ROOT, ".cache", "cn", "zhwiki_homes.json")
    known = json.load(open(fp, encoding="utf-8")) if os.path.exists(fp) else {}

    def api(host, **params):
        url = f"https://{host}/w/api.php?" + urllib.parse.urlencode({"format": "json", **params})
        for attempt in range(5):
            try:
                req = urllib.request.Request(url, headers={"User-Agent": "med-map-build/1.0 (static map; contact via repository)"})
                return json.loads(urllib.request.urlopen(req, timeout=40).read().decode("utf-8"))
            except urllib.error.HTTPError as e:
                if e.code not in (429, 503):
                    raise
                time.sleep(20 * (attempt + 1))
        return {}

    for h in hospitals:
        if h["id"] in known:
            continue
        res = api("zh.wikipedia.org", action="query", list="search", srsearch=h["officialName"], srlimit=3)
        titles = [r["title"] for r in res.get("query", {}).get("search", [])]
        home = None
        for t in titles:
            # 지역·대학 문서('海南省', '山东大学齐鲁医学院')가 잡히지 않도록 제목은 병원이어야 한다.
            if "医院" not in t or (not contains(norm(t), norm(h["officialName"]))
                                    and not any(contains(norm(t), norm(a)) for a in h.get("aliases", []) if len(a) >= 6)):
                continue
            pp = api("zh.wikipedia.org", action="query", prop="pageprops", ppprop="wikibase_item", titles=t, redirects=1)
            qid = next((p.get("pageprops", {}).get("wikibase_item") for p in pp.get("query", {}).get("pages", {}).values()), None)
            if not qid:
                continue
            ent = api("www.wikidata.org", action="wbgetentities", ids=qid, props="claims").get("entities", {}).get(qid, {})
            site = next((c["mainsnak"]["datavalue"]["value"] for c in ent.get("claims", {}).get("P856", []) if c["mainsnak"].get("datavalue")), None)
            if site and not re.search(r"gov\.cn|edu\.cn|chinamil|mod\.gov", site):
                home = site
                break
        known[h["id"]] = {"titles": titles, "home": home}
        json.dump(known, open(fp, "w", encoding="utf-8"), ensure_ascii=False, indent=0)
        time.sleep(1)
    return known


def main():
    cn = json.load(open(os.path.join(ROOT, "public", "data", "cn.json"), encoding="utf-8"))
    yl = crawl_lists()
    print("有来医生 병원", len(yl))
    # 성 이름(앞 두 글자)으로 묶어 같은 성 안에서만 맞춘다.
    by_prov = {}
    for h in yl.values():
        by_prov.setdefault(h["prov"][:2], []).append(h)
    exact = {}
    for h in yl.values():
        exact.setdefault(h["name"], []).append(h)
    out = {}  # 페이지는 캐시에 있으니 맞춤 결과는 매번 새로 만든다
    alias = {k: v for k, v in json.load(open(os.path.join(ROOT, "data", "cn", "youlai-alias.json"), encoding="utf-8")).items()
             if not k.startswith("_")}
    hit = 0
    for h in cn["hospitals"]:
        names = [h["officialName"], *[a for a in h.get("aliases", []) if re.search(r"[一-鿿]", a)]]
        prov = (h.get("address", {}) or {}).get("value", "")[:2]
        # 개명·군 병원 개편·자치주 정식 명칭은 사람이 짝지은 표(data/cn/youlai-alias.json)를 먼저 쓴다.
        if h["officialName"] in alias:
            names = [alias[h["officialName"]]] + names
        cands = [y for n in names for y in exact.get(n, [])]
        if not cands:
            # 글자 유사도로 맞추면 도시만 다른 병원(淮安/瑞安)·번호만 다른 군 병원(962/967)이 붙는다.
            # 市·省·族 를 빼고 같거나 한쪽이 다른 쪽을 품을 때만 잇는다(蚌埠市蚌埠医学院…, 上海市/上海).
            for n in names:
                k = norm(n)
                cands = [y for y in yl.values() if len(k) >= 6 and len(norm(y["name"])) >= 6 and contains(k, norm(y["name"]))]
                if len(cands) == 1:
                    break
                cands = []
        if not cands:
            continue
        y = cands[0]
        rec = out.get(h["id"])
        if True:  # 페이지는 캐시에 있어 매번 다시 읽어도 빠르다
            rec = {"youlaiId": y["id"], "youlaiName": y["name"], **detail(y["id"])}
            out[h["id"]] = rec
        hit += 1
        if hit % 50 == 0:
            json.dump(out, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=0)
            print(f"  {hit}  {h['officialName']} → {rec['youlaiName']} {rec['home']}")
    # 有来医生에 없는 병원은 중국어 위키백과에서 누리집 주소만이라도 찾는다(로고는 누리집에서 받는다).
    zh = zh_wiki_homes([h for h in cn["hospitals"] if h["id"] not in out])
    for iid, z in zh.items():
        if z.get("home") and iid not in out:
            out[iid] = {"youlaiId": None, "youlaiName": None, "home": z["home"], "logo": None, "via": "zhwiki"}
    json.dump(out, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=0)
    print(f"맞춘 병원 {hit}/{len(cn['hospitals'])} · 누리집 {sum(1 for v in out.values() if v.get('home'))} · 로고 {sum(1 for v in out.values() if v.get('logo'))}")


if __name__ == "__main__":
    main()
