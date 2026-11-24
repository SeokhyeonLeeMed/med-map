"""미국·중국 대학 로고를 받아 public/logos/ 에 넣고 us.json·cn.json 에 잇는다.

SVG(벡터) 원본을 먼저 쓴다. 위키미디어 원본이 SVG 면 그대로 받아 스크립트·이벤트 속성을 지우고,
SVG 가 없을 때만 비트맵(PNG)으로 저장한다. 비트맵 목록은 scripts/list_bitmap_logos.py 가 LOGOS_BITMAP.md 로 정리한다.

- 중국: 위키데이터의 대학 로고·문장(SVG), 없으면 掌上高考의 대학 로고(비트맵).
- 미국: 위키데이터의 학교(없으면 대학) 로고·문장, 그다음 위키백과 문서의 logo·seal·wordmark 파일.
  사진이 섞이지 않도록 파일 이름으로만 고르고, 결과는 시트를 눈으로 확인한다.
  data/curation/intl-logo-reject.json 에 적힌 ID 는 쓰지 않는다.

    python -I scripts/intl_logos.py          # 대학 로고 받고 잇기
    python -I scripts/intl_logos.py --hospitals  # 병원 로고(위키데이터, 없으면 소속 대학 로고)
    python -I scripts/intl_logos.py --sheet  # 확인용 시트 (.cache/logo_sheet_*.html)
    python -I scripts/intl_logos.py --cleanup  # 어느 기관도 쓰지 않는 로고 파일 지우기(대학·병원 단계를 모두 돌린 뒤)
"""
import hashlib
import io
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

from PIL import Image

sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
LOGOS = os.path.join(ROOT, "public", "logos")
CACHE = os.path.join(ROOT, ".cache", "intl_logos")
REJECT = os.path.join(ROOT, "data", "curation", "intl-logo-reject.json")
UA = "med-map-data-build/1.0"
GOOD = re.compile(r"(logo|seal|wordmark|shield|emblem|crest)", re.I)
BAD = re.compile(r"(commons-logo|wikidata|wiki|edit|ambox|question|flag|map|portal|symbol support|OOjs|red pog|nuvola|crystal)", re.I)


def fetch(url, timeout=25, limit=4_000_000, deadline=60, attempts=3):
    """위키미디어가 요청 속도를 늦추라고 하면(429·503) 기다렸다가 다시 시도한다.
    응답이 너무 크거나 느리게 흘러들어 오면 끊는다(한 파일에 작업 전체가 묶이지 않게)."""
    for attempt in range(attempts):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            start, size, chunks = time.time(), 0, []
            with urllib.request.urlopen(req, timeout=timeout) as r:
                while True:
                    block = r.read(65536)
                    if not block:
                        break
                    chunks.append(block)
                    size += len(block)
                    if size > limit or time.time() - start > deadline:
                        raise TimeoutError(f"too large or slow: {url}")
            time.sleep(0.25)
            return b"".join(chunks)
        except urllib.error.HTTPError as e:
            if e.code not in (429, 503) or attempt == attempts - 1:
                raise
            time.sleep(min(int(e.headers.get("Retry-After") or 0) or 6 * (attempt + 1), 60))
    raise RuntimeError("unreachable")


def api(host="en", **params):
    url = f"https://{host}.wikipedia.org/w/api.php?" + urllib.parse.urlencode({"format": "json", **params})
    return json.loads(fetch(url, 40, attempts=7).decode("utf-8"))


SVG_MAX = 1_500_000


def original_url(url):
    """위키미디어 썸네일 주소를 원본 파일 주소로 바꾼다."""
    if "Special:FilePath/" in url:
        return url.split("?")[0]
    m = re.match(r"(https://upload\.wikimedia\.org/wikipedia/[^/]+)/thumb/(.+?)/\d+px-[^/]+$", url)
    return f"{m.group(1)}/{m.group(2)}" if m else url


def is_svg(url):
    return urllib.parse.unquote(original_url(url)).lower().endswith(".svg")


def clean_svg(raw):
    """<img> 로만 쓰지만, 스크립트·이벤트 속성·외부 객체를 지워 둔다. 비율을 알 수 있도록 viewBox 를 보장한다."""
    text = raw.decode("utf-8", "replace")
    m = re.search(r"<svg\b[^>]*>", text, re.S)
    if not m:
        return None
    text = re.sub(r"<script\b.*?</script\s*>", "", text, flags=re.S | re.I)
    text = re.sub(r"<foreignObject\b.*?</foreignObject\s*>", "", text, flags=re.S | re.I)
    text = re.sub(r"\son[a-z]+\s*=\s*(\"[^\"]*\"|'[^']*')", "", text, flags=re.I)
    text = re.sub(r"((?:xlink:)?href\s*=\s*[\"'])\s*javascript:[^\"']*", r"\1#", text, flags=re.I)
    m = re.search(r"<svg\b[^>]*>", text, re.S)
    tag = m.group(0)
    if not re.search(r"viewBox", tag, re.I):
        w = re.search(r'\bwidth="([\d.]+)', tag)
        h = re.search(r'\bheight="([\d.]+)', tag)
        if not (w and h):
            return None
        text = text.replace(tag, tag[:-1].rstrip("/") + f' viewBox="0 0 {w.group(1)} {h.group(1)}">', 1)
    return text.encode("utf-8")


FAILED = os.path.join(CACHE, "svg_failed.json")


def store(stem, urls, svg_only=False):
    """후보를 차례로 보고, SVG 원본이면 SVG 로, 아니면 PNG 로 저장한다. 저장한 확장자를 돌려준다.
    svg_only 면 SVG 만 받는다(이미 확인한 비트맵을 다른 그림으로 덮지 않게). 실패한 SVG 는 기억해 다시 받지 않는다."""
    failed = set(json.load(open(FAILED, encoding="utf-8"))) if os.path.exists(FAILED) else set()
    for url in urls:
        try:
            if is_svg(url) and url not in failed:
                try:
                    raw = fetch(original_url(url))
                    svg = clean_svg(raw) if len(raw) <= SVG_MAX else None
                except Exception:
                    svg = None
                if svg:
                    with open(stem + ".svg", "wb") as f:
                        f.write(svg)
                    return ".svg"
                failed.add(url)
                json.dump(sorted(failed), open(FAILED, "w", encoding="utf-8"))
            if svg_only:
                continue
            if save(fetch(url), stem + ".png"):
                return ".png"
        except Exception:
            continue
    return None


def drop(stem, keep):
    for ext in (".svg", ".png"):
        if ext != keep and os.path.exists(stem + ext):
            os.remove(stem + ext)


def save(raw, out):
    img = Image.open(io.BytesIO(raw)).convert("RGBA")
    box = Image.new("RGBA", img.size, (255, 255, 255, 255))
    box.alpha_composite(img)
    gray = box.convert("L").point(lambda p: 255 if p < 245 else 0)
    bbox = gray.getbbox()
    if not bbox or img.width < 40 or img.height < 30:
        return False
    img = img.crop(bbox)
    img.thumbnail((360, 160), Image.LANCZOS)
    img.save(out, optimize=True)
    return True


def china(doc, reject):
    index = json.load(open(os.path.join(ROOT, ".cache", "cn", "raw", "gk_schools.json"), encoding="utf-8"))["data"]
    ids = {v["name"]: k for k, v in index.items()}
    done = svg = 0
    for s in doc["schools"]:
        k = ids.get(s["universityName"])
        if not k or k in reject:
            s["logo"] = None
            continue
        stem = os.path.join(LOGOS, f"cn-u-{k}")
        ext = ".svg" if os.path.exists(stem + ".svg") else None
        if not ext:
            names = [s["universityName"]]
            short = re.sub(r"(医学部|上海医学院|医学院)$", "", s["universityName"])
            if short != s["universityName"] and short.endswith("大学"):
                names.append(short)
            svgs = [u for n in names for u in wikidata_logos(n, "zh") if is_svg(u)]
            ext = store(stem, svgs[:1], svg_only=True) if svgs else None
        if not ext and os.path.exists(stem + ".png") and os.path.exists(os.path.join(CACHE, f"gaokao_{k}")):
            ext = ".png"
        if not ext:
            try:
                ok = save(fetch(f"https://static-data.gaokao.cn/upload/logo/{k}.jpg"), stem + ".png")
                if ok:  # 掌上高考에서 받은 비트맵임을 표시해 둔다(확인 시트로 본 그림)
                    open(os.path.join(CACHE, f"gaokao_{k}"), "w").close()
            except Exception:
                ok = False
            ext = ".png" if ok else None
        if not ext:
            continue
        drop(stem, ext)
        s["logo"] = f"logos/cn-u-{k}{ext}"
        done += 1
        svg += ext == ".svg"
    print("중국 대학 로고", done, "/", len(doc["schools"]), "· SVG", svg)


def wiki_candidates(title):
    """문서의 파일 목록에서 로고로 보이는 것을 고른다. 파일 이름에 문서 낱말이 들어간 것을 앞에 둔다."""
    key = hashlib.sha1(title.encode("utf-8")).hexdigest()[:16]
    path = os.path.join(CACHE, f"wiki_{key}.json")
    if os.path.exists(path):
        return json.load(open(path, encoding="utf-8"))
    pages = api(action="query", prop="images", titles=title, imlimit=60, redirects=1)["query"]["pages"]
    names = [i["title"] for p in pages.values() for i in p.get("images", [])]
    words = {w for w in re.findall(r"[a-z]{4,}", title.lower()) if w not in ("school", "college", "university", "medicine", "medical")}
    picks = [n for n in names if GOOD.search(n) and not BAD.search(n.replace("Wikipedia", ""))]
    picks.sort(key=lambda n: (-sum(w in n.lower() for w in words), "seal" in n.lower()))
    picks = [n for n in picks if sum(w in n.lower() for w in words) > 0][:3]
    out = []
    if picks:
        info = api(action="query", prop="imageinfo", titles="|".join(picks), iiprop="url", iiurlwidth=320)["query"]["pages"]
        by = {p["title"]: p["imageinfo"][0].get("thumburl") for p in info.values() if p.get("imageinfo")}
        out = [by[n] for n in picks if by.get(n)]
    json.dump(out, open(path, "w", encoding="utf-8"))
    time.sleep(0.25)
    return out


def wikidata_logos(title, host="en"):
    """위키데이터의 로고(P154)·문장(P158) 파일. 문서에 붙은 파일 이름보다 믿을 만하다."""
    key = hashlib.sha1((title if host == "en" else f"{host}:{title}").encode("utf-8")).hexdigest()[:16]
    path = os.path.join(CACHE, f"wd_{key}.json")
    if os.path.exists(path):
        return json.load(open(path, encoding="utf-8"))
    out = []
    pages = api(host, action="query", prop="pageprops", ppprop="wikibase_item", titles=title, redirects=1)["query"]["pages"]
    qid = next((p.get("pageprops", {}).get("wikibase_item") for p in pages.values()), None)
    if qid:
        url = "https://www.wikidata.org/w/api.php?" + urllib.parse.urlencode(
            {"action": "wbgetentities", "ids": qid, "props": "claims", "format": "json"})
        claims = json.loads(fetch(url, 40).decode("utf-8"))["entities"][qid].get("claims", {})
        for prop in ("P154", "P158"):
            for c in claims.get(prop, [])[:1]:
                name = c["mainsnak"].get("datavalue", {}).get("value")
                if name:
                    out.append("https://commons.wikimedia.org/wiki/Special:FilePath/" + urllib.parse.quote(name.replace(" ", "_")) + "?width=320")
    json.dump(out, open(path, "w", encoding="utf-8"))
    time.sleep(0.2)
    return out


def america(doc, reject):
    with open(os.path.join(ROOT, "scripts", "us_build.py"), encoding="utf-8") as f:
        src = f.read()
    ns = {"__name__": "us_build_import", "__file__": os.path.join(ROOT, "scripts", "us_build.py")}
    exec(compile(src, "us_build.py", "exec"), ns)
    geo = ns["Geo"]()
    wiki = ns["Wiki"](geo)
    done = svg = 0
    for n, s in enumerate(doc["schools"], 1):
        if n % 25 == 0:
            print("  미국 대학", n, "/", len(doc["schools"]), "· 로고", done, "· SVG", svg)
        stem = os.path.join(LOGOS, s["id"])
        if s["id"] in reject:
            s["logo"] = None
            drop(stem, None)
            continue
        ext = ".svg" if os.path.exists(stem + ".svg") else None
        if not ext:
            urls = []
            for title in filter(None, (wiki.best(s["officialName"]), s["universityName"])):
                try:
                    urls += wikidata_logos(title) + wiki_candidates(title)
                except Exception:
                    pass
            # 이미 확인한 PNG 가 있으면 같은 첫 후보의 SVG 원본만 시도한다(다른 그림으로 바뀌지 않게).
            if os.path.exists(stem + ".png"):
                ext = store(stem, urls[:1], svg_only=True) if urls and is_svg(urls[0]) else None
                ext = ext or ".png"
            else:
                ext = store(stem, urls)
        if not ext:
            s["logo"] = None
            continue
        drop(stem, ext)
        s["logo"] = f"logos/{s['id']}{ext}"
        done += 1
        svg += ext == ".svg"
    print("미국 대학 로고", done, "/", len(doc["schools"]), "· SVG", svg)


def wd_lookup(host, titles):
    """위키백과 문서 제목 → 위키데이터 로고·문장 파일과 좌표. 50개씩 묶어 묻고 .cache 에 남긴다."""
    path = os.path.join(CACHE, f"hosp_{host}.json")
    known = json.load(open(path, encoding="utf-8")) if os.path.exists(path) else {}
    todo = [t for t in dict.fromkeys(titles) if t not in known]
    for i in range(0, len(todo), 50):
        chunk = todo[i:i + 50]
        res = api(host, action="query", prop="pageprops", ppprop="wikibase_item|disambiguation", titles="|".join(chunk), redirects=1)
        if "query" not in res:
            # 묶음 안에 쓸 수 없는 제목이 있으면 오류가 난다. 하나씩 다시 묻고, 안 되는 제목은 건너뛴다.
            q = {"normalized": [], "redirects": [], "pages": {}}
            for n, t in enumerate(chunk):
                one = api(host, action="query", prop="pageprops", ppprop="wikibase_item|disambiguation", titles=t, redirects=1).get("query")
                if one:
                    q["normalized"] += one.get("normalized", [])
                    q["redirects"] += one.get("redirects", [])
                    q["pages"].update({f"{n}:{k}": v for k, v in one.get("pages", {}).items()})
        else:
            q = res["query"]
        alias = {}
        for key in ("normalized", "redirects"):
            for m in q.get(key, []):
                alias[m["from"]] = m["to"]
        by_title = {}
        for pg in q.get("pages", {}).values():
            props = pg.get("pageprops", {})
            if "disambiguation" in props:
                continue
            by_title[pg.get("title")] = props.get("wikibase_item")
        qids = {}
        for t in chunk:
            final = t
            while final in alias:
                final = alias[final]
            qids[t] = by_title.get(final)
        ids = sorted({x for x in qids.values() if x})
        ents = {}
        for j in range(0, len(ids), 50):
            url = "https://www.wikidata.org/w/api.php?" + urllib.parse.urlencode(
                {"action": "wbgetentities", "ids": "|".join(ids[j:j + 50]), "props": "claims", "format": "json"})
            ents.update(json.loads(fetch(url, 60, attempts=7).decode("utf-8")).get("entities", {}))
            time.sleep(1)
        for t in chunk:
            e = ents.get(qids[t] or "", {})
            claims = e.get("claims", {})
            files = [c["mainsnak"]["datavalue"]["value"] for prop in ("P154", "P158") for c in claims.get(prop, [])[:1]
                     if c["mainsnak"].get("datavalue")]
            coord = next((c["mainsnak"]["datavalue"]["value"] for c in claims.get("P625", []) if c["mainsnak"].get("datavalue")), None)
            known[t] = {"qid": qids[t], "files": files, "coord": [coord["latitude"], coord["longitude"]] if coord else None}
        json.dump(known, open(path, "w", encoding="utf-8"), ensure_ascii=False)
        print(f"  {host} 위키데이터 조회", min(i + 50, len(todo)), "/", len(todo))
        time.sleep(1.5)
    return known


def km(a, b):
    import math
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 6371 * 2 * math.asin(min(1, math.sqrt(h)))


def hospitals(doc, reject, host):
    """병원 로고: 위키데이터(문서 좌표가 30 km 안일 때만) → 소속 대학 로고 → 없음(머리글자 표식)."""
    def titles_of(h):
        names = [h["officialName"], *h.get("aliases", [])]
        if host == "en":
            names = [h["officialName"], re.sub(r",? (Inc|LLC|The)\.?$", "", h["officialName"])]
        return [n for n in dict.fromkeys(names) if n and not n.isdigit() and len(n) > 4]

    info = wd_lookup(host, [t for h in doc["hospitals"] for t in titles_of(h)])
    school_logo = {s["id"]: s.get("logo") for s in doc["schools"]}
    own = fallback = svg = 0
    for n, h in enumerate(doc["hospitals"], 1):
        if n % 100 == 0:
            print(f"  {host} 병원", n, "/", len(doc["hospitals"]))
        stem = os.path.join(LOGOS, h["id"])
        h.pop("logoNote", None)
        if h["id"] in reject:
            h["logo"] = None
            drop(stem, None)
            continue
        ext = next((e for e in (".svg", ".png") if os.path.exists(stem + e)), None)
        if not ext:
            urls = []
            for t in titles_of(h):
                x = info.get(t) or {}
                near = x.get("coord") and h["coord"].get("lat") is not None and km(x["coord"], (h["coord"]["lat"], h["coord"]["lon"])) <= 30
                # 중국 병원 이름은 도시명까지 들어 있어 겹칠 일이 적다. 좌표가 없는 문서도 받는다.
                if x.get("files") and (near or (host == "zh" and not x.get("coord"))):
                    urls += ["https://commons.wikimedia.org/wiki/Special:FilePath/" + urllib.parse.quote(f.replace(" ", "_")) + "?width=320"
                             for f in x["files"]]
            ext = store(stem, urls) if urls else None
        if ext:
            drop(stem, ext)
            h["logo"] = f"logos/{h['id']}{ext}"
            own += 1
            svg += ext == ".svg"
            continue
        uni = next((school_logo.get(r["schoolId"]) for r in h.get("universityRelations", []) if school_logo.get(r["schoolId"])), None)
        h["logo"] = uni
        if uni:
            h["logoNote"] = "병원 자체 로고를 찾지 못해 소속 대학 로고를 쓴다."
            fallback += 1
    print(f"{host} 병원 로고: 자체 {own} (SVG {svg}) · 소속 대학 {fallback} · 없음 {len(doc['hospitals']) - own - fallback} / {len(doc['hospitals'])}")


def hospital_sheet(doc, tag):
    """병원 자체 로고 확인 시트(소속 대학 로고는 이미 확인했으므로 뺀다)."""
    items = [h for h in doc["hospitals"] if h.get("logo") and h["logo"].startswith(f"logos/{h['id']}")]
    cells = "".join(
        f'<figure><img src="../public/{h["logo"]}"><figcaption>{i} {h["officialName"][:26]}</figcaption></figure>'
        for i, h in enumerate(items))
    html = ("<!doctype html><meta charset=utf-8><style>body{margin:0;font:10px sans-serif;display:grid;grid-template-columns:repeat(8,186px)}"
            "figure{margin:0;height:110px;display:flex;flex-direction:column;align-items:center;justify-content:center;border:1px solid #eee}"
            "img{max-width:170px;max-height:70px}figcaption{color:#b00;text-align:center}</style>" + cells)
    with open(os.path.join(ROOT, ".cache", f"logo_sheet_h{tag}.html"), "w", encoding="utf-8") as f:
        f.write(html)
    json.dump([{"n": i, "id": h["id"], "name": h["officialName"], "logo": h["logo"]} for i, h in enumerate(items)],
              open(os.path.join(ROOT, ".cache", f"logo_sheet_h{tag}.json"), "w", encoding="utf-8"), ensure_ascii=False)
    print(tag, "병원 시트", len(items))


def sheet(doc, tag):
    """확인용 시트(HTML). 브라우저로 열어 눈으로 본다: .cache/logo_sheet_<나라>.html"""
    seen, uniq = set(), []
    for s in doc["schools"]:
        if s.get("logo") and s["logo"] not in seen:
            seen.add(s["logo"])
            uniq.append(s)
    cells = "".join(
        f'<figure><img src="../public/{s["logo"]}"><figcaption>{i} {"SVG" if s["logo"].endswith(".svg") else ""}</figcaption></figure>'
        for i, s in enumerate(uniq))
    html = ("<!doctype html><meta charset=utf-8><style>body{margin:0;font:11px sans-serif;display:grid;grid-template-columns:repeat(10,150px)}"
            "figure{margin:0;height:100px;display:flex;flex-direction:column;align-items:center;justify-content:center;border:1px solid #eee}"
            "img{max-width:138px;max-height:74px}figcaption{color:#b00}</style>" + cells)
    with open(os.path.join(ROOT, ".cache", f"logo_sheet_{tag}.html"), "w", encoding="utf-8") as f:
        f.write(html)
    json.dump([{"n": i, "id": s["id"], "name": s["officialName"], "logo": s["logo"]} for i, s in enumerate(uniq)],
              open(os.path.join(ROOT, ".cache", f"logo_sheet_{tag}.json"), "w", encoding="utf-8"), ensure_ascii=False)
    print(tag, "시트", len(uniq), "장")


def main():
    os.makedirs(CACHE, exist_ok=True)
    reject = set(json.load(open(REJECT, encoding="utf-8"))["ids"]) if os.path.exists(REJECT) else set()
    for file, fn, tag in (("cn.json", china, "cn"), ("us.json", america, "us")):
        path = os.path.join(ROOT, "public", "data", file)
        doc = json.load(open(path, encoding="utf-8"))
        if "--sheet" in sys.argv:
            sheet(doc, tag)
            hospital_sheet(doc, tag)
            continue
        if "--hospitals" in sys.argv:
            hospitals(doc, reject, "zh" if tag == "cn" else "en")
        else:
            fn(doc, reject)
        with open(path, "w", encoding="utf-8") as f:
            json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))


def cleanup():
    """어느 기관도 쓰지 않는 미국·중국 로고 파일(이름이 바뀐 기관의 옛 파일, 뺀 로고)을 지운다."""
    used = set()
    for file in ("us.json", "cn.json"):
        doc = json.load(open(os.path.join(ROOT, "public", "data", file), encoding="utf-8"))
        used |= {x.get("logo") for x in doc["hospitals"] + doc["schools"]}
    gone = 0
    for name in os.listdir(LOGOS):
        if name.startswith(("us-", "cn-")) and f"logos/{name}" not in used:
            os.remove(os.path.join(LOGOS, name))
            gone += 1
    print("쓰지 않는 로고 파일 정리", gone)


if __name__ == "__main__":
    if "--cleanup" in sys.argv:
        cleanup()
    else:
        main()
