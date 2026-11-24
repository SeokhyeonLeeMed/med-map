"""중국 본과 대학 중 임상의학(100201)·구강의학(100301) 전공을 둔 곳을 모은다.

원자료: 掌上高考(中国教育在线) 공개 정적 JSON. 대학별 전공 목록과 기본 정보를 한 번씩만 받고
.cache/cn/schools/ 에 저장해 다시 실행해도 같은 요청을 보내지 않는다.

    python -I scripts/cn_fetch_schools.py
"""
import json
import os
import re
import time
import urllib.request

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
OUT = os.path.join(ROOT, ".cache", "cn", "schools")
BASE = "https://static-data.gaokao.cn/www/2.0/school"
UA = "Mozilla/5.0 (compatible; med-map-data-build/1.0)"
TARGET = {"100201": "clinical", "100301": "dental"}


def get(url: str, path: str):
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=20) as r:
                raw = r.read().decode("utf-8")
            data = json.loads(raw)
            with open(path, "w", encoding="utf-8") as f:
                f.write(raw)
            time.sleep(0.12)
            return data
        except Exception:
            time.sleep(1.5 * (attempt + 1))
    return None


def main():
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(ROOT, ".cache", "cn", "raw", "gk_schools.json"), encoding="utf-8") as f:
        schools = json.load(f)["data"]
    ids = [k for k, v in schools.items() if v.get("level") == "普通本科"]
    print("본과 대학", len(ids), flush=True)
    found, failed = {}, []
    for n, sid in enumerate(ids, 1):
        doc = get(f"{BASE}/{sid}/pc_special.json", os.path.join(OUT, f"{sid}_special.json"))
        if not doc or not isinstance(doc.get("data"), dict):
            failed.append(sid)
            continue
        kinds = {}
        # '1' 은 대표 전공 15개뿐이다. 전체 전공은 special_detail 과 special 에 있다.
        detail = doc["data"].get("special_detail") or {}
        groups = [v for v in detail.values() if isinstance(v, list)] if isinstance(detail, dict) else []
        groups += [v for v in doc["data"].values() if isinstance(v, list)]
        # special 은 학과군 아래에 전공이 한 겹 더 들어 있다.
        for block in doc["data"].get("special") or []:
            if isinstance(block, dict) and isinstance(block.get("special"), list):
                groups.append(block["special"])
        for rows in groups:
            for row in rows:
                if not isinstance(row, dict):
                    continue
                code = str(row.get("code") or row.get("spcode") or "")
                name = row.get("special_name", "")
                for prefix, kind in TARGET.items():
                    exact = {"clinical": "临床医学", "dental": "口腔医学"}[kind]
                    if code.startswith(prefix) or re.fullmatch(exact + r"(（.*）|\(.*\))?", name or ""):
                        kinds[kind] = {"name": name, "years": row.get("limit_year"), "code": code}
        if kinds:
            info = get(f"{BASE}/{sid}/info.json", os.path.join(OUT, f"{sid}_info.json"))
            found[sid] = {"kinds": kinds, "hasInfo": bool(info)}
        if n % 100 == 0:
            print(n, "/", len(ids), "해당", len(found), flush=True)
    with open(os.path.join(ROOT, ".cache", "cn", "school_index.json"), "w", encoding="utf-8") as f:
        json.dump({"found": found, "failed": failed, "scanned": len(ids)}, f, ensure_ascii=False)
    print("완료 해당", len(found), "실패", len(failed), flush=True)


if __name__ == "__main__":
    main()
