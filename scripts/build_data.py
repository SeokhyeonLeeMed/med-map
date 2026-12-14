# -*- coding: utf-8 -*-
"""원자료 + 큐레이션 → public/data/*.json (앱이 읽는 최종 데이터).

입력
  .cache/extracted/*.json    extract_sources.py · extract_quota.py 결과
  .cache/hira/hospitals.json build_hira_index.py 결과 (심평원 병원급 색인)
  .cache/hira_match.json     match_hira.py 결과 (기관명 ↔ 심평원 매칭)
  data/regions.json          권역 정의
  data/designations.json     상급종합·권역응급의료센터 공식 지정
  data/sources.json          출처 목록
  data/curation/*.json       사람이 확정한 좌표·별칭·수련 모집 단위 매핑

원칙
  - 확인하지 못한 값은 0이나 빈 문자열로 채우지 않고 status="미확인" 으로 남긴다.
  - 모든 핵심 값에는 sourceId 와 기준일(asOf)을 붙인다.
  - 정원·재직 인원·전문의 수는 서로 다른 지표이므로 섞지 않는다.
"""
from __future__ import annotations

import io
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from geo_match import SggIndex  # noqa: E402
from normalize import core, display_name, normalize  # noqa: E402
from romanize import slug  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXTRACT = os.path.join(ROOT, ".cache", "extracted")
DATA = os.path.join(ROOT, "data")
OUT = os.path.join(ROOT, "public", "data")

UNVERIFIED = "미확인"
VERIFIED = "확인됨"
PARTIAL = "일부확인"

HIRA_SOURCE = "src-hira-file-2026"
HIRA_AS_OF = "2026-09-30"


def read(*parts: str):
    return json.load(io.open(os.path.join(*parts), encoding="utf-8"))


def read_opt(*parts: str):
    path = os.path.join(*parts)
    return read(path) if os.path.exists(path) else None


def write(obj, name: str) -> None:
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, name)
    with io.open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    n = len(obj) if isinstance(obj, list) else len(obj.get("items", obj))
    print(f"  {name}: {n}건, {os.path.getsize(path) // 1024} KB")


class Build:
    def __init__(self) -> None:
        self.regions = read(DATA, "regions.json")
        self.designations = read(DATA, "designations.json")
        self.coords = read(DATA, "curation", "coordinates.json")
        self.extra_hospitals = read(DATA, "curation", "extra-hospitals.json")["hospitals"]
        self.canonical_name = read(DATA, "curation", "hospital-aliases.json")["canonical"]
        self.school_coords = read(DATA, "curation", "school-coordinates.json")["schools"]
        self.relation_fixes = read(DATA, "curation", "relation-corrections.json")
        self.schools_raw = read(EXTRACT, "xlsx_schools.json")["schools"]
        self.intern = read(EXTRACT, "recruit_2026h2_intern.json")
        self.resident = read(EXTRACT, "recruit_2026h2_resident.json")
        self.quota_years = read_opt(EXTRACT, "quota_by_year.json")
        self.recruit2023_extra = read(DATA, "recruitment-2023.json")
        self.geo = read_opt(ROOT, ".cache", "geo_match.json") or {}
        self.geo_batch = read_opt(ROOT, ".cache", "geocode_batch.json") or {}
        self.sgg_index = SggIndex(os.path.join(ROOT, "public", "geo", "sgg.json"))

        hira_rows = read_opt(ROOT, ".cache", "hira", "hospitals.json") or []
        self.hira = {r["hiraId"]: r for r in hira_rows}
        self.hira_match = read_opt(ROOT, ".cache", "hira_match.json") or {}
        self.logos = self.load_logos()
        # 흰 글자 로고처럼 어두운 배경에서만 보이는 로고
        self.logo_dark = {
            iid for iid, e in (read_opt(DATA, "curation", "logo-manifest.json") or {}).get("entries", {}).items()
            if e.get("background") == "dark"
        }

        self.sgg_to_sub = {}
        for sr in self.regions["subRegions"]:
            for code in sr["sgg"]:
                self.sgg_to_sub[code] = sr["id"]
        self.sub_to_macro = {sr["id"]: sr["macroRegions"] for sr in self.regions["subRegions"]}

        self.sgg_name = {}
        for f in read(ROOT, "public", "geo", "sgg.json")["features"]:
            p = f["properties"]
            self.sgg_name[p["sggcd"]] = f'{p["sidonm"]} {p["sggnm"]}'

        self.hospitals: dict[str, dict] = {}
        self.by_core: dict[str, str] = {}
        self.school_ids: dict[str, str] = {}
        self.taken_ids: set[str] = set()
        self.warnings: list[str] = []
        # 공개 ID 는 공식 영문 명칭으로 만든다(data/curation/english-names.json). 표의 열쇠는 한글 이름을 로마자로 옮긴
        # 옛 ID 이고, 옛 ID 는 legacyIds 로 남겨 예전 링크(?sel=…)가 새 ID 로 이어지게 한다.
        self.english = (read_opt(DATA, "curation", "english-names.json") or {}).get("entries", {})
        self.legacy_of: dict[str, str] = {}

    def load_logos(self) -> dict[str, str]:
        """manifest 에 있고 public/logos/ 에 실제로 복사된 로고만 연결한다."""
        path = os.path.join(DATA, "curation", "logo-manifest.json")
        if not os.path.exists(path):
            return {}
        entries = read(path).get("entries", {})
        out = {}
        for iid, e in entries.items():
            name = e.get("fileName")
            if not name:
                continue
            # 실제로 복사된 확장자는 manifest 의 copiedExt 에 적혀 있다(build_logos.py 참고).
            ext = e.get("copiedExt") or os.path.splitext(name)[1].lower()
            rel = f"logos/{iid}{ext}"
            if os.path.exists(os.path.join(ROOT, "public", rel)):
                out[iid] = rel
        return out

    def public_id(self, key: str) -> str:
        """로마자 열쇠 → 공식 영문 명칭으로 만든 공개 ID. 표에 없으면 열쇠를 그대로 쓴다.

        표에 없는 기관은 마지막에(병합이 끝난 뒤) 한꺼번에 경고한다. 병합으로 사라질 중간 레코드까지 경고하지 않으려는 것이다.
        """
        e = self.english.get(key)
        if not e:
            # 큐레이션 파일(dental.json 등)이 이미 영문 ID 를 쓰는 경우
            old = next((k for k, v in self.english.items() if v["id"] == key), None)
            if old:
                self.legacy_of[key] = old
                return key
            return key
        self.legacy_of[e["id"]] = key
        return e["id"]

    def attach_english(self, rec: dict) -> None:
        key = self.legacy_of.get(rec["id"])
        e = self.english.get(key) if key else None
        if not e or not e.get("en"):  # en 이 null 이면 공식 영문 명칭을 찾지 못한 기관이다
            return
        rec["englishName"] = e["en"]
        if e.get("abbr"):
            rec["englishAbbr"] = e["abbr"]
        if key != rec["id"]:
            rec["legacyIds"] = [key]

    # ---------------------------------------------------------- 병원 레지스트리

    def hospital_for(self, raw_name: str, create: bool = True) -> dict | None:
        canonical = self.canonical_name.get(raw_name.strip())
        key = core(canonical or raw_name)
        if canonical and canonical != raw_name:
            rec = self.hospitals.get(key)
            if rec is None and create:
                rec = self.hospital_for(canonical)
            if rec is not None:
                if raw_name not in rec["sourceNames"]:
                    rec["sourceNames"].append(raw_name)
                rec["preferredName"] = canonical
            return rec
        if key in self.hospitals:
            rec = self.hospitals[key]
            if raw_name not in rec["sourceNames"]:
                rec["sourceNames"].append(raw_name)
            return rec
        if not create:
            return None
        hid = self.public_id(slug("h", normalize(raw_name), self.taken_ids))
        rec = {
            "id": hid,
            "type": "hospital",
            "officialName": raw_name,
            "sourceNames": [raw_name],
            "aliases": [],
            "coord": None,
            "sgg": None,
            "subRegionId": None,
            "macroRegionIds": [],
            "address": {"status": UNVERIFIED},
            "phone": None,
            "homepage": None,
            "openedOn": None,
            "hiraKind": None,
            "beds": [],
            "bedDetail": None,
            "designations": {"tertiary": None, "emergency": []},
            "universityRelations": [],
            "logo": None,
            "history": {"status": UNVERIFIED},
            "centers": {"status": UNVERIFIED, "items": [], "note": "운영 센터 목록은 공식 자료로 확인하지 못했다."},
            "departments": {"status": UNVERIFIED, "items": []},
            "staffing": {"status": UNVERIFIED},
        }
        self.hospitals[key] = rec
        self.by_core[key] = hid
        return rec

    def pick_official_name(self) -> None:
        for rec in self.hospitals.values():
            names = sorted(set(rec["sourceNames"]), key=lambda s: (-len(s), s))
            hira = self.hira_row(rec)
            # 심평원 요양기관명이 있으면 그것을 공식 명칭으로 삼는다.
            rec["officialName"] = hira["name"] if hira else names[0]
            rec["commonName"] = display_name(rec["officialName"])
            rec["aliases"] = sorted({n for n in names if n != rec["officialName"]} | set(rec["aliases"]))

    def hira_row(self, rec: dict) -> dict | None:
        if rec.get("hiraForce"):
            return self.hira.get(rec["hiraForce"])
        for name in rec["sourceNames"]:
            m = self.hira_match.get(name)
            if m and m.get("hiraId"):
                row = self.hira.get(m["hiraId"])
                if row:
                    return row
        return None

    def attach_hira(self) -> None:
        """심평원 자료로 주소·좌표·종별·진료과목·병상·인력을 채운다."""
        filled = 0
        for rec in self.hospitals.values():
            row = self.hira_row(rec)
            if row is None:
                continue
            filled += 1
            rec["hiraId"] = row["hiraId"]
            rec["hiraKind"] = row["kind"]
            rec["phone"] = row.get("phone")
            rec["homepage"] = row.get("homepage") or None
            rec["openedOn"] = row.get("openedOn")
            rec["address"] = {
                "value": row["address"],
                "postcode": row.get("postcode"),
                "sourceId": HIRA_SOURCE,
                "asOf": HIRA_AS_OF,
                "status": VERIFIED,
            }
            if row.get("lat") and row.get("lon"):
                rec["coord"] = {
                    "lat": round(row["lat"], 6),
                    "lon": round(row["lon"], 6),
                    "sourceId": HIRA_SOURCE,
                    "status": VERIFIED,
                    "precision": "exact",
                    "asOf": HIRA_AS_OF,
                }
            depts = row.get("departments") or []
            if depts:
                known = [d for d in depts if d.get("specialists") is not None]
                rec["departments"] = {
                    "status": VERIFIED,
                    "sourceId": HIRA_SOURCE,
                    "asOf": HIRA_AS_OF,
                    "items": [
                        {"name": d["name"], "code": d["code"], "specialists": d.get("specialists")}
                        for d in depts
                    ],
                    "note": "심평원에 신고된 진료과목이다. 과목이 있다고 해서 그 과목에 전문의가 있는 것은 아니다.",
                }
                rec["staffing"] = {
                    "status": VERIFIED if known else PARTIAL,
                    "sourceId": HIRA_SOURCE,
                    "asOf": HIRA_AS_OF,
                    "metric": "과목별 전문의 수",
                    "totalDoctors": row.get("doctors"),
                    "totalSpecialists": row.get("specialists"),
                    "residentsOnDuty": row.get("residents"),
                    "internsOnDuty": row.get("interns"),
                    **({"dental": {
                        "general": row.get("dentalGeneral"),
                        "specialists": row.get("dentalSpecialists"),
                        "interns": row.get("dentalInterns"),
                        "residents": row.get("dentalResidents"),
                    }} if any(row.get(k) for k in ("dentalGeneral", "dentalSpecialists", "dentalInterns", "dentalResidents")) else {}),
                    "note": (
                        "심평원이 집계한 과목별 전문의 수다. 의사 수·교수 수·전체 직원 수와 다르고, "
                        "재직 중인 인턴·레지던트 수는 모집 정원과 다른 값이다."
                    ),
                }
            if row.get("bedTotal"):
                rec["bedDetail"] = {
                    "total": row["bedTotal"],
                    "breakdown": row.get("beds") or {},
                    "sourceId": HIRA_SOURCE,
                    "asOf": HIRA_AS_OF,
                    "status": VERIFIED,
                    "note": "일반입원실(상급·일반), 중환자실, 정신과, 격리병실, 무균치료실 병상의 합계다. 허가병상과는 다를 수 있다.",
                }
        print(f"  심평원 연결 {filled}/{len(self.hospitals)}곳")

    def merge_by_hira(self) -> dict[str, str]:
        """심평원 요양기관이 같으면 한 기관이다. 표기가 달라 따로 잡힌 레코드를 합친다.

        반환값은 '사라진 ID → 남은 ID' 표이며, 이미 만들어 둔 관계 레코드를 고치는 데 쓴다.
        """
        by_hira: dict[str, list[tuple[str, dict]]] = {}
        for key, rec in self.hospitals.items():
            hid = rec.get("hiraId")
            if hid:
                by_hira.setdefault(hid, []).append((key, rec))

        remap: dict[str, str] = {}
        for group in by_hira.values():
            if len(group) < 2:
                continue
            # 이름이 긴(법인격까지 적힌) 쪽을 남긴다.
            group.sort(key=lambda kv: (-len(kv[1]["officialName"]), kv[0]))
            keep_key, keep = group[0]
            for key, rec in group[1:]:
                remap[rec["id"]] = keep["id"]
                keep["sourceNames"] = sorted(set(keep["sourceNames"]) | set(rec["sourceNames"]))
                keep["aliases"] = sorted(set(keep["aliases"]) | set(rec["aliases"]))
                keep["universityRelations"] += [
                    r for r in rec["universityRelations"] if r not in keep["universityRelations"]
                ]
                for b in rec["beds"]:
                    if not any(x["value"] == b["value"] and x["kind"] == b["kind"] for x in keep["beds"]):
                        keep["beds"].append(b)
                if keep["designations"]["tertiary"] is None:
                    keep["designations"]["tertiary"] = rec["designations"]["tertiary"]
                seen_terms = {(e["termId"], e["emergencyRegionName"]) for e in keep["designations"]["emergency"]}
                for e in rec["designations"]["emergency"]:
                    if (e["termId"], e["emergencyRegionName"]) not in seen_terms:
                        keep["designations"]["emergency"].append(e)
                del self.hospitals[key]
                # 합쳐진 이름으로 찾아도 남은 레코드가 나오게 한다.
                self.hospitals[key] = keep
                self.by_core[key] = keep["id"]
        if remap:
            print(f"  같은 요양기관으로 확인되어 {len(remap)}건 병합")
        return remap

    @staticmethod
    def apply_remap(relations: list[dict], remap: dict[str, str]) -> list[dict]:
        seen, out = set(), []
        for rel in relations:
            rel = dict(rel)
            rel["toId"] = remap.get(rel["toId"], rel["toId"])
            rel["fromId"] = remap.get(rel["fromId"], rel["fromId"])
            key = (rel["fromId"], rel["toId"], rel["relationType"])
            if key in seen:
                continue
            seen.add(key)
            out.append(rel)
        return out

    def attach_location(self) -> None:
        """심평원에서 좌표를 못 받은 기관만 보조 출처로 채운다."""
        for rec in self.hospitals.values():
            if rec.get("coord") and rec["coord"].get("lat") is not None:
                self.set_region(rec)
                continue
            manual = None
            for src_name in rec["sourceNames"]:
                manual = self.coords.get(src_name) or self.geo_batch.get(src_name)
                if manual:
                    break
            lat = lon = None
            src, precision = None, "exact"
            if manual and manual.get("lat") is not None:
                lat, lon = manual["lat"], manual["lon"]
                src = manual.get("source") or "src-osm"
                precision = manual.get("precision", "exact")
            else:
                cands = []
                for src_name in rec["sourceNames"]:
                    cands += self.geo.get(src_name, {}).get("candidates", [])
                best = max(cands, key=lambda c: c["score"], default=None)
                if best and best["score"] >= 0.6:
                    lat, lon, src = best["lat"], best["lon"], "src-osm"
            if lat is None:
                rec["coord"] = {"status": UNVERIFIED}
                self.warnings.append(f"좌표 미확인: {rec['officialName']}")
                continue
            rec["coord"] = {
                "lat": lat, "lon": lon, "sourceId": src,
                "status": VERIFIED if precision == "exact" else PARTIAL,
                "precision": precision, "asOf": "2026-10-29",
            }
            if manual and manual.get("note"):
                rec["coord"]["note"] = manual["note"]
            self.set_region(rec)

    def set_region(self, rec: dict) -> None:
        c = rec.get("coord") or {}
        if c.get("lat") is None:
            return
        code, _ = self.sgg_index.code_at(c["lon"], c["lat"])
        if not code:
            self.warnings.append(f"좌표가 어느 시군구에도 들어가지 않음: {rec['officialName']}")
            return
        rec["sgg"] = code
        rec["sggName"] = self.sgg_name.get(code)
        sub = self.sgg_to_sub.get(code)
        rec["subRegionId"] = sub
        rec["macroRegionIds"] = self.sub_to_macro.get(sub, [])

    def attach_designations(self) -> None:
        d = self.designations
        # 가장 나중에 시작하는 기수가 '현재 지정'이다. 새 기수 시행일이 아직 안 왔어도
        # 교체가 확정된 옛 기수를 현재로 보여 주지 않기 위해 전체에서 한 번만 정한다.
        self.current_emc_term = max(
            d["regionalEmergencyCenters"], key=lambda t: t["validFrom"]
        )["termId"]
        t = d["sangjongType"]
        for care_region, names in t["byCareRegion"].items():
            for n in names:
                rec = self.hospital_for(n)
                rec["designations"]["tertiary"] = {
                    "value": "상급종합병원", "term": t["term"], "careRegion": care_region,
                    "validFrom": t["validFrom"], "validTo": t["validTo"],
                    "sourceId": t["sourceId"], "status": VERIFIED,
                }
        for term in d["regionalEmergencyCenters"]:
            for e in term["entries"]:
                rec = self.hospital_for(e["name"])
                rec["designations"]["emergency"].append(
                    {
                        "termId": term["termId"],
                        "emergencyRegionId": self.emergency_region_id(e["emergencyRegion"]),
                        "emergencyRegionName": e["emergencyRegion"],
                        "validFrom": term["validFrom"], "validTo": term["validTo"],
                        "newlyDesignated": e.get("new", False),
                        "pendingUntil": e.get("pendingUntil"),
                        "isCurrent": term["termId"] == self.current_emc_term,
                        "sourceId": term["sourceId"], "status": VERIFIED,
                    }
                )

    def emergency_region_id(self, name: str) -> str | None:
        for sr in self.regions["subRegions"]:
            if sr["name"] == name:
                return sr["id"]
        self.warnings.append(f"응급의료권역 이름을 세부권역에서 찾지 못함: {name}")
        return None

    def add_extra_hospitals(self) -> None:
        for e in self.extra_hospitals:
            rec = self.hospital_for(e["name"])
            if e.get("kind"):
                # 요양기관이 아닌 수련기관(보건대학원·연구원 등)임을 밝혀 둔다.
                rec["institutionKind"] = e["kind"]
            if e["name"] not in self.coords:
                self.coords[e["name"]] = e
            if e.get("address") and rec["address"].get("status") != VERIFIED:
                # 심평원 명부에 없는 기관은 기관 공식 안내의 주소를 쓴다.
                rec["address"] = {
                    "value": e["address"], "postcode": None,
                    "sourceId": e["addressSource"], "asOf": "2026-10-30", "status": VERIFIED,
                }
            if e.get("historySource"):
                srcs = e["historySource"] if isinstance(e["historySource"], list) else [e["historySource"]]
                rec["history"] = {
                    "value": e["history"], "status": PARTIAL, "sourceId": srcs[0],
                    "sourceIds": srcs, "asOf": "2026-10-30",
                }

    def quota_names(self) -> set[str]:
        if not self.quota_years:
            return set()
        names: set[str] = set()
        for y in self.quota_years["years"]:
            names |= {x["hospitalRaw"] for x in y["interns"]}
            names |= {x["hospitalRaw"] for x in y["residents"]}
        return names

    def add_quota_hospitals(self) -> None:
        """정원 공고(2023~2027)에 나오는 수련병원 전체를 레지스트리에 넣는다."""
        before = len(self.hospitals)
        for n in sorted(self.quota_names()):
            if n.strip().endswith(("의과대학", "의학전문대학원")):
                continue  # 의과대학 단위는 학교 쪽에서 다룬다
            self.hospital_for(n)
        years = [y["year"] for y in (self.quota_years or {"years": []})["years"]]
        print(f"  정원 공고({'·'.join(map(str, years))})로 {len(self.hospitals) - before}곳 신규 등록")

    # ---------------------------------------------------------- 의과대학

    def build_schools(self) -> tuple[list, list]:
        schools, relations = [], []
        taken: set[str] = set()
        for s in self.schools_raw:
            uni, kind = s["university"], s["schoolKind"]
            sid = self.public_id(slug("ms", core(uni) + ("의전원" if kind == "의학전문대학원" else ""), taken))
            code = self.resolve_sgg(s["sido"], s["sgg"])
            coord = self.school_coord(f"{uni} 의과대학", code)
            if coord.get("precision") in ("exact", "approximate"):
                # 지도 위치와 권역 필터가 어긋나지 않도록 소재 시군구는 좌표로 정한다.
                at, _ = self.sgg_index.code_at(coord["lon"], coord["lat"])
                if at and at != code:
                    listed = self.sgg_name.get(code) if code else "없음"
                    msg = f"메디컬 목록 엑셀의 소재지는 {listed}이지만 지도 위치는 {self.sgg_name.get(at)}다. 권역은 지도 위치로 정했다."
                    if self.sgg_name.get(at, " ").split(" ")[0] != (listed or " ").split(" ")[0]:
                        msg = f"시도가 다르다. {msg}"
                    coord["note"] = f"{coord['note']} {msg}" if coord.get("note") else msg
                    code = at
            sub = self.sgg_to_sub.get(code) if code else None
            rec = {
                "id": sid, "type": "medicalSchool",
                "officialName": f"{uni} {kind}",
                "universityName": uni, "schoolKind": kind,
                "aliases": [uni, kind, f"{uni}{kind}"],
                "sgg": code, "sggName": self.sgg_name.get(code) if code else None,
                "subRegionId": sub,
                "macroRegionIds": self.sub_to_macro.get(sub, []) if sub else [],
                "coord": coord,
                "universityUrl": s["universityUrl"], "schoolUrl": s["deptUrl"],
                "founded": {
                    "value": s["founded"], "sourceId": "src-xlsx-medical-list",
                    "status": VERIFIED if s["founded"] else UNVERIFIED,
                },
                "quota": [
                    {
                        "admissionYear": 2026, "kind": "의과대학 입학정원", "value": s["quota2026"],
                        "sourceId": "src-moe-quota-2027", "asOf": "2026-03",
                        "status": VERIFIED if s["quota2026"] is not None else UNVERIFIED,
                        "note": "2024학년도 기준 정원(2026학년도 모집 기준). 의예과 모집인원·대학 전체 입학정원과 다른 값이다.",
                    },
                    {
                        "admissionYear": 2027, "kind": "의과대학 입학정원 (배정안)", "value": s["quota2027"],
                        "sourceId": "src-moe-quota-2027", "asOf": "2026-03",
                        "status": VERIFIED if s["quota2027"] is not None else UNVERIFIED,
                    },
                ],
                "logo": None, "sourceId": "src-xlsx-medical-list", "asOf": "2026-09-22",
            }
            schools.append(rec)
            # 캠퍼스 표기가 빠진 이름으로도 찾을 수 있게 해 둔다.
            # (예: 공고의 '동국대학교의과대학' → '동국대학교(WISE) 의과대학')
            bare = re.sub(r"\([^)]*\)", "", uni).strip()
            campus = re.sub(r"[()]", "", uni).replace("WISE", "").replace("미래", "원주").strip()
            for key in {
                core(rec["officialName"]), core(uni + " 의과대학"), core(uni + "의과대학"),
                core(bare + "의과대학"), core(campus + "의과대학"),
            }:
                if key:
                    self.school_ids.setdefault(key, sid)
            for h in s["relatedHospitals"]:
                if "동물병원" in h["rawName"]:
                    continue
                hosp = self.hospital_for(h["rawName"])
                if h["beds"] is not None and not any(b["value"] == h["beds"] for b in hosp["beds"]):
                    hosp["beds"].append(
                        {
                            "kind": "병상 수", "value": h["beds"], "sourceId": "src-hira-beds",
                            "asOf": "2026-09-22", "status": PARTIAL,
                            "note": "메디컬 목록 엑셀을 통해 간접 수집한 값이다. 심평원 원자료 합계와 다를 수 있다.",
                        }
                    )
                rel = h["relation"] or UNVERIFIED
                relations.append(
                    {
                        "fromId": sid, "fromType": "medicalSchool",
                        "toId": hosp["id"], "toType": "hospital",
                        "relationType": {"부속": "부속병원", "협력": "교육협력병원", "위탁운영": "위탁운영병원"}.get(rel, rel),
                        "sourceId": "src-xlsx-medical-list", "asOf": "2026-09-22",
                        "status": VERIFIED if h["relation"] else UNVERIFIED,
                    }
                )
                if rel in ("부속", "협력", "위탁운영"):
                    hosp["universityRelations"].append(
                        {"schoolId": sid, "universityName": uni, "relationType": rel}
                    )
        relations = self.finish_relations(relations, schools)
        return schools, relations

    def finish_relations(self, relations: list[dict], schools: list[dict]) -> list[dict]:
        seen, out = set(), []
        for rel in relations:
            key = (rel["fromId"], rel["toId"], rel["relationType"])
            if key in seen:
                continue
            seen.add(key)
            out.append(rel)
        return out

    # 보완 관계 중 대학병원으로 셀 유형(병원의 universityRelations 에 들어가는 것)과 그 짧은 이름.
    # 임상실습 협력병원·교류협력병원은 실습이나 교류 협약일 뿐이어서 대학병원으로 세지 않는다.
    UNIV_REL_SHORT = {"부속병원": "부속", "교육협력병원": "협력", "위탁운영병원": "위탁운영"}

    def apply_relation_fixes(self, relations: list[dict], schools: list[dict]) -> list[dict]:
        """data/curation/relation-corrections.json 의 관계를 더한다.

        school 이 있으면 대학 → 병원, operator 가 있으면 병원 → 병원(예: 서울대학교병원이 위탁 운영하는 병원)이다.
        모든 병원이 만들어진 뒤(모집 자료까지 읽은 뒤)에 불러야 이름으로 찾을 수 있다.
        """
        seen = {(r["fromId"], r["toId"], r["relationType"]) for r in relations}
        out = list(relations)
        by_name = {s["officialName"]: s for s in schools}
        for fix in self.relation_fixes["add"]:
            hosp = self.hospital_for(fix["hospital"], create=False)
            if fix.get("operator"):
                src = self.hospital_for(fix["operator"], create=False)
                from_type, label = "hospital", fix["operator"]
            else:
                src = by_name.get(fix["school"])
                from_type, label = "medicalSchool", fix["school"]
            if src is None or hosp is None:
                self.warnings.append(f"보완 관계를 적용하지 못함: {label} ↔ {fix['hospital']}")
                continue
            key = (src["id"], hosp["id"], fix["relationType"])
            if key in seen:
                continue
            seen.add(key)
            rel = {
                "fromId": src["id"], "fromType": from_type,
                "toId": hosp["id"], "toType": "hospital",
                "relationType": fix["relationType"],
                "sourceId": fix.get("sourceId", "src-xlsx-medical-list"),
                "asOf": fix.get("asOf", "2026-09-22"), "status": fix["status"],
            }
            if fix.get("note"):
                rel["note"] = fix["note"]
            out.append(rel)
            short = self.UNIV_REL_SHORT.get(fix["relationType"])
            if from_type == "medicalSchool" and short:
                ur = {"schoolId": src["id"], "universityName": src["universityName"], "relationType": short}
                if ur not in hosp["universityRelations"]:
                    hosp["universityRelations"].append(ur)
        return out

    def school_coord(self, query: str, sgg_code: str | None) -> dict:
        hit = self.school_coords.get(query)
        if hit:
            precision = hit.get("precision", "exact")
            out = {
                "lat": hit["lat"], "lon": hit["lon"], "sourceId": hit["source"],
                "precision": precision, "status": VERIFIED if precision == "exact" else PARTIAL,
                "asOf": "2026-10-30" if hit.get("osm") or precision != "exact" else "2026-10-29",
            }
            if hit.get("note"):
                out["note"] = hit["note"]
            return out
        if sgg_code:
            lon, lat = self.sgg_index.representative_point(sgg_code)
            if lon is not None:
                return {
                    "lat": round(lat, 6), "lon": round(lon, 6), "sourceId": "src-admdongkor",
                    "precision": "시군구 대표점", "status": PARTIAL, "asOf": "2026-10-01",
                    "note": "캠퍼스 좌표를 확인하지 못해 소재 시군구의 대표점을 썼다. 실제 캠퍼스 위치와 다르다.",
                }
        return {"status": UNVERIFIED}

    def resolve_sgg(self, sido: str | None, sgg: str | None) -> str | None:
        if not sido or not sgg:
            return None
        want = (sido.strip(), sgg.strip().replace(" ", ""))
        for code, label in self.sgg_name.items():
            sd, gg = label.split(" ", 1)
            if sd == want[0] and (gg == want[1] or gg.startswith(want[1])):
                return code
        return None

    # ---------------------------------------------------------- 수련 모집

    def build_recruitment(self) -> tuple[list, list]:
        mapping = read(DATA, "curation", "training-units.json")["units"]
        by_key = {(u["region"], u["rawName"]): u for u in mapping}
        units, records = {}, []
        for payload, kind, src in (
            (self.intern, "인턴", "src-mohw-recruit-2026h2-intern"),
            (self.resident, "레지던트", "src-mohw-recruit-2026h2-resident"),
        ):
            for r in payload["records"]:
                if "_unparsed" in r:
                    continue
                m = by_key.get((r["region"], r["hospitalRaw"]))
                if not m:
                    self.warnings.append(f"수련 모집 단위 미매핑: {(r['region'], r['hospitalRaw'])}")
                    continue
                uid = m["id"]
                if uid not in units:
                    rows = [(n, self.hospital_for(n, create=False)) for n in m["hospitals"]]
                    units[uid] = {
                        "id": uid, "name": m["name"], "rawNames": [], "recruitRegion": r["region"],
                        "hospitalIds": [h["id"] for _, h in rows if h],
                        "medicalSchoolIds": [
                            s for s in (self.school_ids.get(core(n)) for n in m.get("medicalSchools", [])) if s
                        ],
                        "unmatchedHospitals": [n for n, h in rows if not h],
                        "integratedTraining": m.get("integratedTraining", False),
                        "note": m.get("note"),
                    }
                    for n in units[uid]["unmatchedHospitals"]:
                        self.warnings.append(f"모집 단위가 가리키는 병원이 레지스트리에 없음: {n}")
                if r["hospitalRaw"] not in units[uid]["rawNames"]:
                    units[uid]["rawNames"].append(r["hospitalRaw"])
                records.append(
                    {
                        "trainingUnitId": uid,
                        "hospitalIds": units[uid]["hospitalIds"],
                        "medicalSchoolIds": units[uid]["medicalSchoolIds"],
                        "year": payload["year"], "term": payload["half"], "track": kind,
                        "specialty": None if kind == "인턴" else r["specialty"],
                        "quotaKind": "모집인원", "quota": r["quota"],
                        "flexible": r["flexible"], "integratedTraining": r["integratedTraining"],
                        "mojaAgreement": r["mojaAgreement"],
                        "appliedCount": {"status": UNVERIFIED}, "matchedCount": {"status": UNVERIFIED},
                        "sourceId": src, "asOf": "2026-08-30", "status": VERIFIED,
                    }
                )
        records += self.build_quota_records()
        return list(units.values()), records

    def build_quota_records(self) -> list[dict]:
        """연도별 정원(공식 공고). 기관별·전공과별 전량."""
        if not self.quota_years:
            self.warnings.append("정원 자료가 없습니다. scripts/extract_quota.py 를 먼저 실행하세요.")
            return []
        out: list[dict] = []

        def ids_for(raw: str) -> tuple[list[str], list[str]]:
            if raw.strip().endswith(("의과대학", "의학전문대학원")):
                sid = self.school_ids.get(core(raw))
                if not sid:
                    self.warnings.append(f"정원 자료의 의과대학을 찾지 못함: {raw}")
                    return [], []
                return [], [sid]
            rec = self.hospital_for(raw, create=False)
            if rec is None:
                self.warnings.append(f"정원 자료의 병원을 찾지 못함: {raw}")
                return [], []
            return [rec["id"]], []

        for y in self.quota_years["years"]:
            year = y["year"]
            src = f"src-kha-quota-{year}"
            for track, rows in (("인턴", y["interns"]), ("레지던트", y["residents"])):
                for x in rows:
                    hids, sids = ids_for(x["hospitalRaw"])
                    if not hids and not sids:
                        continue
                    out.append(self.quota_record(hids, sids, year, track, x, src))
        return out

    @staticmethod
    def quota_record(hids: list[str], sids: list[str], year: int, track: str, x: dict, src: str) -> dict:
        breakdown = {
            "기본정원": x.get("baseQuota"),
            "미충원 별도정원": x.get("unfilledQuota"),
            "정책적 별도정원": x.get("policyQuota"),
            "별도정원": x.get("extraQuota"),
            "감원": x.get("reductionQuota"),
            "사후정원": x.get("deferredQuota"),
        }
        return {
            "trainingUnitId": None,
            "hospitalIds": hids,
            "medicalSchoolIds": sids,
            "year": year, "term": "상반기", "track": track,
            "specialty": x.get("specialty"),
            "quotaKind": "정원", "quota": x["total"],
            "quotaBreakdown": breakdown,
            "flexible": bool(x.get("flexible")),
            "integratedTraining": False, "mojaAgreement": False,
            "appliedCount": {"status": UNVERIFIED}, "matchedCount": {"status": UNVERIFIED},
            "sourceId": src, "asOf": str(year), "status": VERIFIED,
            "note": x.get("note"),
        }

    def national_totals(self) -> list[dict]:
        """연도별 정원 합계를 공고 원문에서 직접 집계한다."""
        if not self.quota_years:
            return []
        out = []
        for y in self.quota_years["years"]:
            for track, rows, label in (
                ("인턴", y["interns"], "인턴"),
                ("레지던트", y["residents"], "레지던트 1년차"),
            ):
                if not rows:
                    continue
                out.append(
                    {
                        "year": y["year"], "term": "상반기", "track": label, "metric": "정원",
                        "value": sum(r["total"] for r in rows),
                        "institutionCount": len({r["hospitalRaw"] for r in rows}),
                        "sourceId": f"src-kha-quota-{y['year']}",
                        "status": VERIFIED,
                    }
                )
        return out

    def group_recruitment(self, records: list[dict], units: list[dict]) -> dict:
        """모집 기록을 기관별로 묶는다.

        상세 패널은 언제나 '한 기관의 기록'만 쓰므로 기관 ID 로 바로 찾을 수 있게 둔다.
        레코드마다 기관 ID 배열을 되풀이하지 않아 파일도 작아진다. 통합수련 단위의 기록은
        소속 병원마다 한 벌씩 들어가되 어느 단위의 수치인지 unitName 으로 밝힌다.
        비어 있는 칸(거짓인 플래그, 값 없는 정원 내역)은 싣지 않는다.
        """
        unit_name = {u["id"]: u["name"] for u in units}
        by_inst: dict[str, list[dict]] = {}
        for r in records:
            slim: dict = {
                "year": r["year"], "term": r["term"], "track": r["track"],
                "quotaKind": r["quotaKind"], "quota": r["quota"],
                "sourceId": r["sourceId"], "asOf": r["asOf"], "status": r["status"],
            }
            if r.get("specialty"):
                slim["specialty"] = r["specialty"]
            for flag in ("flexible", "integratedTraining", "mojaAgreement"):
                if r.get(flag):
                    slim[flag] = True
            if r.get("note"):
                slim["note"] = r["note"]
            breakdown = {k: v for k, v in (r.get("quotaBreakdown") or {}).items() if v}
            if breakdown:
                slim["quotaBreakdown"] = breakdown
            uid = r.get("trainingUnitId")
            if uid:
                slim["unitId"] = uid
                slim["unitName"] = unit_name.get(uid, uid)
            targets = list(r.get("hospitalIds") or []) + list(r.get("medicalSchoolIds") or [])
            if uid and len(r.get("hospitalIds") or []) > 1:
                slim["unitHospitalIds"] = r["hospitalIds"]
            for iid in targets:
                by_inst.setdefault(iid, []).append(slim if len(targets) == 1 else dict(slim))
        return {
            "meta": {
                "note": (
                    "기관 ID 로 묶은 전공의 모집 기록. '정원'과 '모집인원'은 서로 다른 지표이므로 "
                    "quotaKind 로 구별한다."
                ),
                "unverified": "지원자 수·합격자 수·실제 임용 인원은 모든 기록에서 미확인이다.",
                "records": len(records),
            },
            "byInstitution": by_inst,
        }

    @staticmethod
    def recruitment_index(records: list[dict]) -> dict:
        """첫 화면에서 쓰는 가벼운 색인.

        '이 기관에 어느 해 어떤 과정의 모집 자료가 있는가'만 담는다. 전체 모집 기록은
        상세 패널을 열 때 따로 받아 가므로, 지도와 통계는 이 작은 파일만으로 그린다.
        """
        by_inst: dict[str, dict[str, list]] = {}
        for r in records:
            for iid in list(r.get("hospitalIds") or []) + list(r.get("medicalSchoolIds") or []):
                e = by_inst.setdefault(iid, {"tracks": [], "years": []})
                if r["track"] not in e["tracks"]:
                    e["tracks"].append(r["track"])
                if r["year"] not in e["years"]:
                    e["years"].append(r["year"])
        for e in by_inst.values():
            e["years"].sort(reverse=True)
            e["tracks"].sort()
        return by_inst

    # ---------------------------------------------------------- 실행

    # ---------------------------------------------------------- 치과
    def add_dental(self, schools: list, relations: list) -> None:
        """치과대학 11곳과 부속 치과병원을 더한다(data/curation/dental.json).

        치과병원은 의과 전공의 정원 표에 없으므로 심평원 명부에서 이름으로 직접 찾는다.
        대학 좌표는 같은 부지의 본원 치과병원 좌표를 근사로 쓴다.
        """
        cfg = read(DATA, "curation", "dental.json")
        by_name = {}
        for r in self.hira.values():
            by_name.setdefault(r["name"], []).append(r)
        hosp_of: dict[str, dict] = {}
        for h in cfg["hospitals"]:
            rows = [r for r in by_name.get(h["hiraName"], []) if r["kind"] == "치과병원"]
            if len(rows) != 1:
                self.warnings.append(f"치과병원을 심평원 명부에서 하나로 찾지 못함: {h['hiraName']} ({len(rows)}곳)")
                continue
            rec = self.hospital_for(h["hiraName"])
            rec["hiraForce"] = rows[0]["hiraId"]
            rec["discipline"] = "dental"
            rec["aliases"] = sorted(set(rec["aliases"]) | set(h.get("aliases", [])))
            hosp_of[h["hiraName"]] = rec
        for s in cfg["schools"]:
            main = hosp_of.get(s["mainHospital"])
            row = self.hira.get(main["hiraForce"]) if main else None
            coord = {"status": UNVERIFIED}
            if row and row.get("lat"):
                coord = {
                    "lat": round(row["lat"], 6), "lon": round(row["lon"], 6), "sourceId": HIRA_SOURCE,
                    "precision": "approximate", "status": PARTIAL, "asOf": HIRA_AS_OF,
                    "note": f"치과대학 건물을 따로 찍지 않고 같은 부지의 {s['mainHospital']} 좌표(심평원)를 썼다.",
                }
            rec = {
                "id": self.public_id(s["id"]), "type": "medicalSchool", "discipline": "dental",
                "officialName": s["officialName"], "universityName": s["university"], "schoolKind": s["schoolKind"],
                "aliases": sorted({s["university"], s["officialName"].replace(" ", ""), *s.get("aliases", [])}),
                "sgg": None, "sggName": None, "subRegionId": None, "macroRegionIds": [],
                "coord": coord,
                "universityUrl": s["universityUrl"], "schoolUrl": s["schoolUrl"],
                "founded": {"status": UNVERIFIED},
                "quota": [{
                    "admissionYear": 2027, "kind": "치의학 정원 내 모집인원", "value": str(s["quota2027"]),
                    "sourceId": cfg["_quotaSource"], "asOf": "2026-07-15", "status": PARTIAL,
                    "note": f"{s['program']}. 대학입학전형 시행계획의 정원 내 모집인원을 옮긴 언론 보도 값이며, 정원 외 모집은 빠져 있다.",
                }],
                "logo": None, "sourceId": "src-dental-curation", "asOf": "2026-11-09",
            }
            self.set_region(rec)
            schools.append(rec)
        for h in cfg["hospitals"]:
            hosp = hosp_of.get(h["hiraName"])
            # dental.json 은 로마자 열쇠(ds-…)로 적혀 있고, 레코드 ID 는 영문 명칭으로 바뀌어 있다.
            sid = self.public_id(h["school"])
            school = next((x for x in schools if x["id"] == sid), None)
            if not hosp or not school:
                self.warnings.append(f"치과대학–치과병원 관계를 잇지 못함: {h['school']} ↔ {h['hiraName']}")
                continue
            relations.append({
                "fromId": school["id"], "fromType": "medicalSchool", "toId": hosp["id"], "toType": "hospital",
                "relationType": h["relationType"], "sourceId": "src-dental-curation", "asOf": "2026-11-09",
                "status": PARTIAL,
                "note": "병원 정식 명칭(심평원)에 대학명이 들어 있는 치과병원이다.",
            })
            hosp["universityRelations"].append(
                {"schoolId": school["id"], "universityName": school["universityName"], "relationType": h["relationType"]}
            )
        print(f"  치과대학 {len(cfg['schools'])} · 치과병원 {len(hosp_of)}")

    def build_networks(self, hospitals: list, schools: list, relations: list) -> list[dict]:
        """병원끼리의 계열(같은 대학 부속병원·같은 법인·공공 병원망). 규칙은 hospital-networks.json."""
        cfg = read(DATA, "curation", "hospital-networks.json")
        by_id = {h["id"]: h for h in hospitals}
        school_name = {s["id"]: s["universityName"] for s in schools}
        out: list[dict] = []

        def add(nid, name, kind, members, source, note):
            members = sorted(dict.fromkeys(m for m in members if m in by_id))
            if len(members) < 2:
                return
            ms = set(members)
            # 같은 구성이거나 이미 있는 계열 안에 다 들어가면(학교법인 = 같은 대학 부속병원 등) 싣지 않는다.
            if any(ms <= set(n["memberIds"]) for n in out):
                return
            # 이름이 같은 더 작은 계열(재단명이 이름에 있는 일부 병원만 잡힌 것)은 큰 쪽으로 바꾼다.
            out[:] = [n for n in out if not (n["name"] == name and set(n["memberIds"]) < ms)]
            out.append({"id": nid, "country": "KR", "name": name, "kind": kind, "memberIds": members,
                        "sourceId": source, "status": VERIFIED, "note": note})

        su = cfg["sameUniversity"]
        by_school: dict[str, list[str]] = {}
        types_of: dict[str, set[str]] = {}
        for r in relations:
            if r["relationType"] in su["relationTypes"] and r["fromType"] == "medicalSchool":
                by_school.setdefault(r["fromId"], []).append(r["toId"])
                types_of.setdefault(r["fromId"], set()).add(r["relationType"])
        for sid, ids in sorted(by_school.items()):
            mixed = "교육협력병원" in types_of[sid]
            add(f"net-{sid}", f"{school_name.get(sid, sid)} {'교육병원' if mixed else '부속병원'}",
                "같은 대학 교육병원" if mixed else "같은 대학 부속병원", ids, su["sourceId"], su["note"])

        by_dental: dict[str, list[str]] = {}
        for r in relations:
            if r["relationType"].startswith("부속치과병원"):
                by_dental.setdefault(r["fromId"], []).append(r["toId"])
        for sid, ids in sorted(by_dental.items()):
            add(f"net-{sid}", f"{school_name.get(sid, sid)} 치과병원", "같은 대학 치과병원", ids, "src-dental-curation",
                "같은 치과대학의 본원·분원 치과병원이다. 심평원 요양기관명에 대학명이 들어 있다.")

        pat = re.compile(r"^(?:의료법인|재단법인|학교법인|사회복지법인)\s*(\S+?(?:재단|학원|법인))")
        # 의료법인은 시도마다 따로 허가받으므로, 이름이 같아도 시도가 다르면 다른 법인일 수 있다
        # (청주 하나병원과 여수제일병원은 둘 다 '한마음의료재단'이지만 같은 법인이라는 근거가 없다).
        # 그래서 같은 시도끼리만 묶고, 여러 시도에 병원을 둔 것이 확인된 법인만 crossRegion 에 적는다.
        ff = cfg["foundationFromName"]
        cross = set(ff.get("crossRegion", {}))
        by_found: dict[tuple[str, str], list[str]] = {}
        for h in hospitals:
            m = pat.match(h["officialName"])
            if m:
                found = m.group(1)
                sido = "" if found in cross else ((h.get("address") or {}).get("value") or "").split(" ")[0]
                by_found.setdefault((found, sido), []).append(h["id"])
        for (found, _sido), ids in sorted(by_found.items()):
            add(f"net-found-{normalize(found)}", found, "같은 법인", ids, ff["sourceId"], ff["note"])

        for rule in cfg["rules"]:
            ids = [h["id"] for h in hospitals if any(k in h["officialName"] for k in rule["nameContains"])]
            add(rule["id"], rule["name"], rule["kind"], ids, rule["sourceId"], rule["note"])
        for m in cfg["manual"]:
            ids = []
            for name in m["members"]:
                rec = next((h for h in hospitals if name in (h["officialName"], h["commonName"])
                            or name in h.get("sourceNames", [])), None)
                if rec is None:
                    self.warnings.append(f"계열 구성 기관을 찾지 못함: {m['name']} → {name}")
                else:
                    ids.append(rec["id"])
            add(m["id"], m["name"], m["kind"], ids, m["sourceId"], m["note"])
        print(f"  병원 계열 {len(out)}개 (병원 {len({i for n in out for i in n['memberIds']})}곳)")
        return out

    def run(self) -> int:
        self.attach_designations()
        self.add_extra_hospitals()
        self.add_quota_hospitals()
        schools, relations = self.build_schools()
        self.add_dental(schools, relations)
        self.pick_official_name()
        self.attach_hira()
        relations = self.apply_remap(relations, self.merge_by_hira())
        self.pick_official_name()
        self.attach_location()
        units, recruitment = self.build_recruitment()
        relations = self.apply_relation_fixes(relations, schools)

        unique: dict[str, dict] = {}
        for rec in self.hospitals.values():
            unique.setdefault(rec["id"], rec)
        hospitals = sorted(unique.values(), key=lambda h: h["officialName"])

        # 지금 운영하지 않는 기관(폐업 등)은 지도에서 뺀다. 관계·모집 기록도 함께 뺀다.
        excluded_names = {e["name"] for e in read(DATA, "curation", "excluded-institutions.json")["institutions"]}
        gone = {
            h["id"] for h in hospitals
            if h["officialName"] in excluded_names or excluded_names & set(h.get("sourceNames", []))
        }
        if len(gone) != len(excluded_names):
            self.warnings.append(f"제외 목록과 맞는 기관 수가 다름: 목록 {len(excluded_names)} · 찾음 {len(gone)}")
        hospitals = [h for h in hospitals if h["id"] not in gone]
        relations = [r for r in relations if r["fromId"] not in gone and r["toId"] not in gone]
        for u in units:
            u["hospitalIds"] = [i for i in u["hospitalIds"] if i not in gone]
        kept = []
        for r in recruitment:
            ids = [i for i in r.get("hospitalIds") or [] if i not in gone]
            if not ids and not r.get("medicalSchoolIds"):
                continue
            r["hospitalIds"] = ids
            kept.append(r)
        recruitment = kept
        if gone:
            print(f"  운영하지 않아 뺀 기관 {len(gone)}곳: {', '.join(sorted(gone))}")

        # 같은 이름의 다른 기관이 있으면(서울·대구 누네안과병원 등) 표시명에 소재지를 덧붙인다.
        by_name: dict[str, list[dict]] = {}
        for rec in hospitals:
            by_name.setdefault(rec["commonName"], []).append(rec)
        for name, group in by_name.items():
            if len(group) < 2:
                continue
            for rec in group:
                where = (rec.get("sggName") or "").split(" ")[-1]
                if where:
                    rec["commonName"] = f"{name} ({where})"
                    rec["nameDisambiguated"] = True
        networks = self.build_networks(hospitals, schools, relations)
        for h in hospitals:
            h["variantNames"] = sorted(set(h.pop("sourceNames", [])))
            h.pop("hiraForce", None)
            h["logo"] = self.logos.get(h["id"])
            if h["id"] in self.logo_dark and h["logo"]:
                h["logoOnDark"] = True
            if h.get("bedDetail"):
                # 심평원 합계를 1차 값으로 올리고, 엑셀 경유 값은 뒤에 남겨 둔다.
                primary = {
                    "kind": "병상 수 (심평원 시설 신고 합계)", "value": h["bedDetail"]["total"],
                    "sourceId": HIRA_SOURCE, "asOf": HIRA_AS_OF, "status": VERIFIED,
                    "note": h["bedDetail"]["note"],
                }
                h["beds"] = [primary] + [b for b in h["beds"] if b["value"] != primary["value"]]
        for x in [*hospitals, *schools]:
            self.attach_english(x)
            if x["id"] not in self.legacy_of and x["id"] not in self.english:
                self.warnings.append(f"영문 명칭 표(english-names.json)에 없는 기관: {x['id']} {x['officialName']}")
        ids = [x["id"] for x in [*hospitals, *schools]]
        dup = {i for i in ids if ids.count(i) > 1}
        if dup:
            raise SystemExit(f"공개 ID 가 겹친다: {sorted(dup)}")
        for s in schools:
            s["logo"] = self.logos.get(s["id"])
            if s["id"] in self.logo_dark and s["logo"]:
                s["logoOnDark"] = True

        with_dept = sum(1 for h in hospitals if h["departments"]["status"] == VERIFIED)
        with_addr = sum(1 for h in hospitals if h["address"].get("status") == VERIFIED)

        write(hospitals, "hospitals.json")
        write(schools, "medical-schools.json")
        write(relations, "institution-relations.json")
        write(networks, "hospital-networks.json")
        write(units, "training-units.json")
        write(self.group_recruitment(recruitment, units), "residency-recruitment.json")
        write(self.recruitment_index(recruitment), "recruitment-index.json")
        write(self.regions, "regions.json")
        write(read(DATA, "sources.json"), "sources.json")
        write(
            {
                "nationalTotals": self.national_totals() + self.recruit2023_extra["nationalTotals"],
                "coverageWarning": self.recruit2023_extra["coverageWarning"],
                "note": self.recruit2023_extra["_note"],
                "changeNote": self.recruit2023_extra.get("changeNote"),
                "counts": {
                    "recruitmentRecords": len(recruitment),
                    "hospitals": len(hospitals),
                    "schools": len(schools),
                    "trainingUnits": len(units),
                    "relations": len(relations),
                    "hospitalsWithDepartments": with_dept,
                    "hospitalsWithAddress": with_addr,
                },
            },
            "recruitment-coverage.json",
        )

        linked = sum(1 for x in hospitals + schools if x["logo"])
        print(
            f"  로고 {linked}/{len(hospitals) + len(schools)}"
            f" · 진료과목 {with_dept}/{len(hospitals)}"
            f" · 주소 {with_addr}/{len(hospitals)}"
        )
        if self.warnings:
            print(f"\n  경고 {len(self.warnings)}건")
            for w in sorted(set(self.warnings))[:30]:
                print(f"    - {w}")
        return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(Build().run())
