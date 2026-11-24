"""미국·중국 기관 로고를 누리집 첫 화면에서 받아(intl_harvest_logos.mjs) 데이터에 잇는다.

순서
    python -I scripts/intl_web_logos.py targets          # → .cache/intl_harvest/targets.json (누리집 주소 모음)
    node scripts/intl_harvest_logos.mjs .cache/intl_harvest/targets.json 6
    python -I scripts/intl_web_logos.py apply            # 고른 로고를 정리해 public/logos/ 에 넣고 us.json·cn.json 에 잇는다
    node scripts/intl_logo_sheet.mjs                     # 확인 시트(눈으로 본다) + 흰 글자 로고 판정
    python -I scripts/intl_web_logos.py apply            # 판정·제외 목록을 반영해 다시 잇는다

로고를 고르는 차례(SVG 우선은 바꾸지 않는다)
- 대학: 이미 확인한 위키데이터·掌上高考 로고 → 비트맵이면 누리집 SVG 로 바꾼다 / 없으면 누리집 로고(SVG → 비트맵)
- 병원: 확인한 위키데이터 SVG → 누리집 로고(SVG → 비트맵) → (중국) 有来医生 병원 문장 → 확인한 위키데이터 비트맵 → 없음
  소속 대학 로고를 병원 로고 대신 쓰지 않는다. 누리집이 실제로 대학 로고를 쓰는 병원은 받은 그림이 그 로고다.

맞지 않는 그림은 data/curation/intl-web-logo-reject.json 에 {"<ID>": "사유"} 로 적는다(누리집 그림만 건너뛴다.
중국은 有来医生 문장, 대학은 이미 확인한 위키데이터 로고로 돌아간다). 값이 "dark" 면 맞는 로고이고 어두운 판 위에 놓는다.
"_badHashes" 는 차단 화면(云防护·中国电信)처럼 여러 기관에 똑같이 나오는 그림의 MD5 로, 같은 그림이면 버린다.
"""
from __future__ import annotations

import io
import json
import os
import re
import sys

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HARVEST = os.path.join(ROOT, ".cache", "intl_harvest")
LOGOS = os.path.join(ROOT, "public", "logos")
REJECT = os.path.join(ROOT, "data", "curation", "intl-web-logo-reject.json")
sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

MAX_W = 640


def load(*p):
    fp = os.path.join(ROOT, *p)
    return json.load(open(fp, encoding="utf-8")) if os.path.exists(fp) else {}


def own_file(x):
    return (x.get("logo") or "").startswith(f"logos/{x['id']}.")


def targets():
    us = load("public", "data", "us.json")
    cn = load("public", "data", "cn.json")
    hp_us = load(".cache", "us", "homepages.json")
    yl = load(".cache", "cn", "youlai.json")
    osm_cn = cn_osm_sites(cn)
    out = []
    for s in us["schools"]:
        if not s.get("logo") or s["logo"].endswith(".png"):
            urls = hp_us.get(s["id"], {}).get("urls", [])
            if urls:
                out.append({"id": s["id"], "name": s["officialName"], "urls": urls[:2]})
    for h in us["hospitals"]:
        if own_file(h) and h["logo"].endswith(".svg"):
            continue
        urls = hp_us.get(h["id"], {}).get("urls", [])
        if urls:
            out.append({"id": h["id"], "name": h["officialName"], "urls": urls[:2]})
    for h in cn["hospitals"]:
        urls = [u for u in ([yl.get(h["id"], {}).get("home")] + osm_cn.get(h["id"], [])) if u]
        if urls:
            out.append({"id": h["id"], "name": h["officialName"], "urls": list(dict.fromkeys(urls))[:2]})
    os.makedirs(HARVEST, exist_ok=True)
    json.dump(out, open(os.path.join(HARVEST, "targets.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=0)
    print(f"대상 {len(out)}곳 (미국 대학 {sum(t['id'].startswith(('us-s', 'us-d')) for t in out)} · 미국 병원 "
          f"{sum(t['id'].startswith('us-h') for t in out)} · 중국 병원 {sum(t['id'].startswith('cn-h') for t in out)})")


def wayback():
    """첫 화면에서 로고를 못 받은 곳(로고가 아직 없는 기관)의 주소를 Internet Archive 보관본으로 바꾼 대상 목록.
    해외 접속 차단·봇 확인 화면·없어진 도메인을 피한다. → .cache/intl_harvest/targets_wb.json"""
    targets = json.load(open(os.path.join(HARVEST, "targets.json"), encoding="utf-8"))
    result = load(".cache", "intl_harvest", "result.json")
    has_logo = {}
    for f in ("us.json", "cn.json"):
        doc = load("public", "data", f)
        for x in doc["schools"] + doc["hospitals"]:
            has_logo[x["id"]] = bool(x.get("logo"))
    out = []
    for t in targets:
        r = result.get(t["id"], {})
        if r.get("pick") or has_logo.get(t["id"]):
            continue
        urls = [u for u in t["urls"] if "web.archive.org" not in u]
        out.append({"id": t["id"], "name": t["name"], "urls": [f"https://web.archive.org/web/2026if_/{u}" for u in urls[:2]]})
    json.dump(out, open(os.path.join(HARVEST, "targets_wb.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=0)
    print("보관본으로 다시 열 곳", len(out))


def roots():
    """그래도 로고가 없는 곳은 같은 도메인의 첫 화면(직접·보관본)을 연다. 지점 페이지는 보관본이 없어도 첫 화면은 있는 경우가 많다.
    계열 병원은 계열 첫 화면 로고가 곧 그 병원이 쓰는 로고다. 확인 시트에서 뺀 기관(잘못된 도메인)은 제외. → targets_root.json"""
    import urllib.parse
    targets = json.load(open(os.path.join(HARVEST, "targets.json"), encoding="utf-8"))
    result = load(".cache", "intl_harvest", "result.json")
    reject = load("data", "curation", "intl-web-logo-reject.json")
    has_logo = {}
    for f in ("us.json", "cn.json"):
        doc = load("public", "data", f)
        for x in doc["schools"] + doc["hospitals"]:
            has_logo[x["id"]] = bool(x.get("logo"))
    out = []
    for t in targets:
        if has_logo.get(t["id"]) or result.get(t["id"], {}).get("pick") or t["id"] in reject:
            continue
        rs = []
        for u in t["urls"]:
            p = urllib.parse.urlsplit(u)
            rs.append(f"{p.scheme}://{p.netloc}/")
        rs = list(dict.fromkeys(rs))
        out.append({"id": t["id"], "name": t["name"], "urls": rs[:1] + [f"https://web.archive.org/web/2026if_/{r}" for r in rs[:2]]})
    json.dump(out, open(os.path.join(HARVEST, "targets_root.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=0)
    print("도메인 첫 화면으로 다시 열 곳", len(out))


def cn_osm_sites(cn):
    """cn_build 가 받아 둔 OSM 병원 중 website 태그가 있는 것을 좌표 300 m·이름으로 잇는다."""
    import math
    fp = os.path.join(ROOT, ".cache", "cn", "raw", "osm_hospitals.json")
    if not os.path.exists(fp):
        return {}
    d = json.load(open(fp, encoding="utf-8"))
    els = d["elements"] if isinstance(d, dict) else d
    sites = []
    for e in els:
        t = e.get("tags", {})
        w = t.get("website") or t.get("contact:website") or t.get("url")
        if w:
            c = e.get("center") or e
            sites.append((c.get("lat"), c.get("lon"), t.get("name", ""), w if w.startswith("http") else "http://" + w))
    out = {}
    for h in cn["hospitals"]:
        lat, lon = h["coord"]["lat"], h["coord"]["lon"]
        for la, lo, name, w in sites:
            if la is None or abs(la - lat) > 0.01 or abs(lo - lon) > 0.01:
                continue
            d_km = 111 * math.hypot(la - lat, (lo - lon) * math.cos(math.radians(lat)))
            if d_km < 0.3 or (d_km < 1.5 and name and (name in h["officialName"] or h["officialName"] in name)):
                out.setdefault(h["id"], []).append(w)
    return out


def trim(im):
    """둘레의 투명·흰 여백을 잘라 낸다."""
    im = im.convert("RGBA")
    a = im.getchannel("A")
    box = a.point(lambda v: 255 if v > 8 else 0).getbbox()
    if box and box != (0, 0, *im.size):
        im = im.crop(box)
    if im.getchannel("A").getextrema()[0] > 250:  # 불투명 그림: 흰 테두리 자르기
        rgb = im.convert("RGB")
        bg = Image.new("RGB", rgb.size, rgb.getpixel((0, 0)))
        from PIL import ImageChops
        diff = ImageChops.difference(rgb, bg).convert("L").point(lambda v: 255 if v > 24 else 0)
        box = diff.getbbox()
        if box and (box[2] - box[0]) > 20 and (box[3] - box[1]) > 10:
            im = im.crop(box)
    return im


def bitmap_png(raw, max_w=MAX_W):
    """여백을 자르고 폭을 줄여 PNG 로. 60 KB 가 넘으면 256색(디더링)으로 줄인다(화면에서는 높이 64px 로 보인다)."""
    try:
        im = Image.open(io.BytesIO(raw))
        if getattr(im, "n_frames", 1) > 1:
            im.seek(0)
        im = trim(im)
    except Exception:
        return None
    w, h = im.size
    if w < 40 or h < 16 or (w * h) < 2000:
        return None
    if w > max_w:
        im = im.resize((max_w, round(h * max_w / w)), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, "PNG", optimize=True)
    if buf.tell() > 60_000:
        q = im.convert("RGBA").quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.FLOYDSTEINBERG)
        small = io.BytesIO()
        q.save(small, "PNG", optimize=True)
        if small.tell() < buf.tell():
            return small.getvalue()
    return buf.getvalue()


def web_logo(iid):
    """누리집에서 고른 그림 → (확장자, 바이트, 출처 설명). SVG 는 정리, 비트맵은 여백 자르기."""
    from intl_logos import clean_svg
    rec = load(".cache", "intl_harvest", "result.json").get(iid) if not hasattr(web_logo, "cache") else web_logo.cache.get(iid)
    if not rec or not rec.get("pick"):
        return None
    p = rec["pick"]
    d = os.path.join(HARVEST, iid)
    fp = os.path.join(d, p["file"])
    if not os.path.exists(fp):
        return None
    raw = open(fp, "rb").read()
    src = {"page": p.get("page"), "src": p.get("src"), "kind": p["kind"]}
    if p["file"].endswith(".svg") and not p.get("sprite"):
        svg = clean_svg(raw)
        if svg and len(svg) <= 1_500_000 and re.search(rb"<(path|polygon|rect|circle|ellipse|text|image|use|g)\b", svg):
            return ".svg", svg, src, "-web"
    png = None if p.get("sprite") else bitmap_png(raw)
    if not png and os.path.exists(os.path.join(d, "shot.png")):
        png = bitmap_png(open(os.path.join(d, "shot.png"), "rb").read())
        src["kind"] += "+shot"
    return (".png", png, src, "-web") if png else None


def youlai_logo(iid, yl):
    import urllib.request
    url = (yl.get(iid) or {}).get("logo")
    if not url:
        return None
    fp = os.path.join(ROOT, ".cache", "cn", "youlai_logo", iid + ".img")
    if not os.path.exists(fp):
        os.makedirs(os.path.dirname(fp), exist_ok=True)
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", "Referer": "https://m.youlai.cn/"})
            raw = urllib.request.urlopen(req, timeout=30).read()
        except Exception:
            return None
        open(fp, "wb").write(raw)
    png = bitmap_png(open(fp, "rb").read(), max_w=240)
    return (".png", png, {"src": url, "kind": "youlai"}, "-yl") if png else None


def drop_logo(name):
    for e in (".svg", ".png"):
        fp = os.path.join(LOGOS, name + e)
        if os.path.exists(fp):
            os.remove(fp)


def write_logo(name, ext, body):
    """name = '<ID>-web' 또는 '<ID>-yl'. 위키데이터 단계의 logos/<ID>.* 파일은 건드리지 않는다."""
    stem = os.path.join(LOGOS, name)
    for e in (".svg", ".png"):
        if e != ext and os.path.exists(stem + e):
            os.remove(stem + e)
    with open(stem + ext, "wb") as f:
        f.write(body)
    return f"logos/{name}{ext}"


def apply():
    web_logo.cache = load(".cache", "intl_harvest", "result.json")
    import hashlib
    reject = load("data", "curation", "intl-web-logo-reject.json")
    bad_hashes = reject.get("_badHashes", {})
    light = load(".cache", "intl_harvest", "light.json")  # 확인 시트가 계산한 흰 글자 로고
    yl = load(".cache", "cn", "youlai.json")
    sources = {}
    stats = {}
    for file in ("us.json", "cn.json"):
        path = os.path.join(ROOT, "public", "data", file)
        doc = json.load(open(path, encoding="utf-8"))
        for kind, items in (("school", doc["schools"]), ("hospital", doc["hospitals"])):
            for x in items:
                iid = x["id"]
                cur = x.get("logo")
                rj = reject.get(iid, "")
                web = None if rj and rj != "dark" else web_logo(iid)
                if web and web[1] and hashlib.md5(web[1]).hexdigest() in bad_hashes:
                    web = None  # 차단 화면(云防护·中国电信)의 그림
                # 위키데이터·掌上高考 단계(intl_logos.py)가 쓴 파일은 logos/<ID>.*, 이 단계가 쓴 파일은 logos/<ID>-web.*·-yl.* 이다.
                wiki = cur if cur and re.fullmatch(rf"logos/{re.escape(iid)}\.(svg|png)", cur) else None
                if kind == "school" and cur and not cur.startswith(f"logos/{iid}"):
                    wiki = cur  # 중국 대학(cn-u-*)처럼 이름이 다른 확인된 로고
                x.pop("logoNote", None)
                pick = None
                if wiki and wiki.endswith(".svg"):
                    pick = None  # 확인한 SVG 그대로
                elif web and web[0] == ".svg":
                    pick = web
                elif wiki:
                    pick = None  # 확인한 비트맵
                elif web:
                    pick = web
                elif kind == "hospital" and file == "cn.json":
                    pick = youlai_logo(iid, yl)
                for suffix in ("-web", "-yl"):
                    if not (pick and pick[3] == suffix):
                        drop_logo(iid + suffix)
                if pick and pick[1]:
                    x["logo"] = write_logo(iid + pick[3], pick[0], pick[1])
                    sources[iid] = pick[2]
                else:
                    x["logo"] = wiki  # 소속 대학 로고를 병원 로고 대신 쓰지 않는다
                if x.get("logo"):
                    if light.get(x["logo"].split("/")[-1]) or rj == "dark":
                        x["logoOnDark"] = True
                    else:
                        x.pop("logoOnDark", None)
                key = f"{file[:2]}-{kind}"
                st = stats.setdefault(key, {"총": 0, "로고": 0, "SVG": 0})
                st["총"] += 1
                st["로고"] += bool(x.get("logo"))
                st["SVG"] += bool(x.get("logo") and x["logo"].endswith(".svg"))
        with open(path, "w", encoding="utf-8") as f:
            json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
    prev = load(".cache", "intl_harvest", "sources.json")
    prev.update(sources)
    json.dump(prev, open(os.path.join(HARVEST, "sources.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=0)
    for k, v in stats.items():
        print(k, v)


if __name__ == "__main__":
    {"targets": targets, "apply": apply, "wayback": wayback, "roots": roots}[sys.argv[1]]()
