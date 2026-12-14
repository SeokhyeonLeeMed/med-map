# -*- coding: utf-8 -*-
"""한국 기관 로고 시트(scripts/kr_logo_sheet.mjs)에서 사람이 고른 SVG 를 logo-manifest 에 적는다.

사용
  python scripts/kr_svg_logos.py <picks.json>
      picks = { "<시트 칸 번호>": <후보 번호>, ... }   (.cache/kr_sheet/index.json 의 번호)
  그다음 python scripts/build_logos.py --copy 와 npm run build:data

- 나무위키 그림(.cache/kr_namu/<id>/n*.svg)은 sourceDir "namu" 로, 누리집에서 받은 것
  (.cache/kr_harvest/<id>/pick.svg)은 sourceDir "web" 으로 적는다. 원래 주소는 sourceUrl·pageUrl 에 남긴다.
- 파일은 build_logos.py 가 읽는 캐시(.cache/logos_namu/, .cache/logos_web/)로 옮겨 두고,
  public/logos/ 에 남은 같은 기관의 옛 비트맵 사본은 지운다(복사는 build_logos.py --copy 가 한다).
"""
from __future__ import annotations

import io
import json
import os
import shutil
import sys
from urllib.parse import quote

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, ".cache")
MANIFEST = os.path.join(ROOT, "data", "curation", "logo-manifest.json")
TODAY = "2026-12-14"


def load_namu() -> dict:
    out: dict = {}
    folder = os.path.join(CACHE, "kr_namu")
    for f in sorted(os.listdir(folder)):
        if f.startswith("results") and f.endswith(".json"):
            for k, v in json.load(io.open(os.path.join(folder, f), encoding="utf-8")).items():
                if v.get("ok") or k not in out:
                    out[k] = v
    return out


def harvest_src(harvest: dict, iid: str) -> tuple[str | None, str | None]:
    """누리집 수집 기록에서 고른 SVG 의 주소와 그 쪽 주소를 찾는다."""
    for t in (harvest.get(iid) or {}).get("tried", []):
        for c in t.get("top", []):
            if "svg" in c.get("kind", ""):
                return c.get("src"), t.get("final") or t.get("url")
    return None, None


def main(argv: list[str]) -> int:
    picks = json.load(io.open(argv[0], encoding="utf-8"))
    index = json.load(io.open(os.path.join(CACHE, "kr_sheet", "index.json"), encoding="utf-8"))
    namu = load_namu()
    harvest_path = os.path.join(CACHE, "kr_harvest", "result.json")
    harvest = json.load(io.open(harvest_path, encoding="utf-8")) if os.path.exists(harvest_path) else {}
    doc = json.load(io.open(MANIFEST, encoding="utf-8"))
    entries = doc["entries"]
    done = 0
    for n, k in picks.items():
        row = index[str(n)]
        iid, src = row["id"], row["cands"][int(k)]
        name = os.path.basename(src)
        prev = entries.get(iid) or {}
        if os.path.basename(os.path.dirname(src)) == iid and name == "pick.svg" and "kr_harvest" in src:
            dest_rel = f"{iid}/pick.svg"
            dest = os.path.join(CACHE, "logos_web", dest_rel)
            url, page = harvest_src(harvest, iid)
            e = {"sourceDir": "web", "sourceUrl": url, "pageUrl": page}
        else:
            dest_rel = f"{iid}/{name}"
            dest = os.path.join(CACHE, "logos_namu", dest_rel)
            n_rec = namu.get(iid) or {}
            img = next((im for im in n_rec.get("imgs", []) if im.get("file") == name), {})
            title = n_rec.get("docTitle") or n_rec.get("title") or ""
            e = {
                "sourceDir": "namu",
                "sourceUrl": img.get("src"),
                "pageUrl": "https://namu.wiki/w/" + quote(title),
                "alt": img.get("alt"),
            }
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        shutil.copy2(src, dest)
        entries[iid] = {
            "institution": prev.get("institution") or row["name"],
            **e,
            "fileName": dest_rel,
            "matchedBy": "manual-review",
            "manual": True,
            "retrievedOn": TODAY,
            "copiedExt": ".svg",
        }
        for ext in (".png", ".jpg", ".jpeg", ".webp", ".gif"):
            old = os.path.join(ROOT, "public", "logos", iid + ext)
            if os.path.exists(old):
                os.remove(old)
        done += 1
    json.dump(doc, io.open(MANIFEST, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"SVG 로고 {done}곳 기록 → {MANIFEST}")
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main(sys.argv[1:]))
