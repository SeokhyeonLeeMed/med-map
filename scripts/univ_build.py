"""대학 학과 탭 데이터 조립 → public/data/univ-departments.json

원자료는 scripts/univ_fetch.py 가 받은 .cache/univ/ 의 두 파일이다.
- std_all.json  전국대학별학과정보표준데이터(2025, 학부·대학원)
- enrollment_by_dept.csv  재적 학생 현황(학과별) — 표준분류 코드 → 계열 이름표를 만드는 데만 쓴다

python -I scripts/univ_build.py
"""
from __future__ import annotations

import collections
import csv
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / '.cache' / 'univ'
OUT = ROOT / 'public' / 'data' / 'univ-departments.json'

# 사용자가 고른 순서 그대로. (id, 원자료 학교명, 짧은 이름)
UNIVERSITIES = [
    ('snu', '서울대학교', '서울대'),
    ('korea', '고려대학교', '고려대'),
    ('yonsei', '연세대학교', '연세대'),
    ('kaist', '한국과학기술원', 'KAIST'),
    ('postech', '포항공과대학교', 'POSTECH'),
    ('sogang', '서강대학교', '서강대'),
    ('skku', '성균관대학교', '성균관대'),
    ('hanyang', '한양대학교', '한양대'),
    ('ewha', '이화여자대학교', '이화여대'),
    ('unist', '울산과학기술원', 'UNIST'),
    ('gist', '광주과학기술원', 'GIST'),
    ('dgist', '대구경북과학기술원', 'DGIST'),
    ('cau', '중앙대학교', '중앙대'),
    ('khu', '경희대학교', '경희대'),
    ('hufs', '한국외국어대학교', '한국외대'),
    ('uos', '서울시립대학교', '서울시립대'),
    ('knu', '경북대학교', '경북대'),
    ('pnu', '부산대학교', '부산대'),
    ('konkuk', '건국대학교', '건국대'),
    ('dongguk', '동국대학교', '동국대'),
    ('hongik', '홍익대학교', '홍익대'),
]
UNIV_BY_NAME = {n: (i, s) for i, n, s in UNIVERSITIES}

# 원자료 학교명은 20자에서 잘린다. 잘린 대학원 이름을 대학 누리집 표기로 되돌린다.
TRUNCATED = {
    # 고려대 그린스쿨은 옛 이름 '그린스쿨(에너지환경정책기술대학원)'이 잘린 것. 지금 이름과 합친다.
    '그린스쿨(에너지환경정책기술': '에너지환경대학원(그린스쿨)',
    '번역·테솔(TESOL)대': '번역·테솔(TESOL)대학원',
    '임상간호이노베이션대': '임상간호이노베이션대학원',
    '디자인-공학융합전문대학': '디자인-공학융합전문대학원',
    '글로벌미디어커뮤니케이': '글로벌미디어커뮤니케이션대학원',
    '예술디자인대학': '예술디자인대학원',
}

# 표준분류 대계열(코드 첫 글자). 원자료 이름 그대로.
MAJOR_LABEL = {'A': '인문사회', 'B': '자연과학', 'C': '예체능', 'D': '공학', 'E': '의학', 'F': '광역'}

# 화면에서 묶는 계열 7+1. 표준분류 중계열 코드(대계열 글자 + 두 자리)를 묶는다.
# 표준분류의 대계열은 5개(+광역)라 간호·약학·보건이 자연과학에, 교육이 각 계열에 흩어진다.
# 익숙한 7대 계열로 보이도록 중계열만 다시 묶는다 — 중계열·소계열은 원자료 그대로다.
GROUPS = [
    ('hum', '인문', ['A01', 'A02']),
    ('soc', '사회', ['A03', 'A04', 'A05', 'A99']),
    ('edu', '교육', ['A98', 'B98', 'C98', 'D98']),
    ('nat', '자연', ['B06', 'B07', 'B08', 'B09', 'B99']),
    ('med', '의약', ['E24', 'B25', 'B23', 'B21', 'B22', 'E99']),
    ('eng', '공학', ['D15', 'D16', 'D17', 'D18', 'D19', 'D20', 'D26', 'D99']),
    ('art', '예체능', ['C10', 'C11', 'C12', 'C13', 'C14', 'C99']),
    ('etc', '광역·기타', ['F99']),
]
# 중계열 이름이 'N.C.E'(분류 불가)인 것은 어느 계열의 기타인지 보이게 바꾼다.
NCE_LABEL = {'A99': '인문사회 기타', 'B99': '자연 기타', 'C99': '예체능 기타', 'D99': '공학 기타', 'E99': '의약 기타', 'F99': '광역·자유전공'}
EDU_LABEL = {'A98': '인문사회 교육', 'B98': '자연 교육', 'C98': '예체능 교육', 'D98': '공학 교육'}

LEVEL_OF = {'대학교': 'U', '일반대학원': 'G', '전문대학원': 'P', '특수대학원': 'S'}


def die(msg: str) -> None:
    sys.exit(msg)


def class_names() -> dict[str, str]:
    """표준분류 코드 → 이름. 학부 재적 CSV 와 표준데이터를 (학교명, 학과명) 으로 맞대어 다수결로 정한다."""
    std = json.loads((CACHE / 'std_all.json').read_text(encoding='utf-8'))
    path = CACHE / 'enrollment_by_dept.csv'
    if not path.exists():
        die(f'{path} 가 없습니다. 먼저 python -I scripts/univ_fetch.py')
    names: dict[tuple[str, str], tuple[str, str]] = {}
    with path.open(encoding='utf-8-sig') as f:
        for r in csv.DictReader(f):
            names[(r['학교명'], r['학과명'])] = (r['표준분류_중계열'], r['표준분류_소계열'])
    votes: dict[str, collections.Counter] = collections.defaultdict(collections.Counter)
    for r in std:
        c = r['STD_CLSF_AFIL_CD']
        n = names.get((r['SCHL_NM'], r['SCSBJT_NM']))
        if not n or len(c) != 6:
            continue
        votes[c[:3]][n[0]] += 1
        votes[c][n[1]] += 1
    out = {k: v.most_common(1)[0][0].replace('・', '·').rstrip('.') for k, v in votes.items()}
    for k, v in out.items():
        if v == 'N.C.E':
            out[k] = '기타(분류 불가)'
    out.update(NCE_LABEL)
    out.update(EDU_LABEL)
    # 학부 자료에 없어 이름을 맞대지 못한 소계열(대학원에만 쓰인다). 끝 세 자리 999 는 분류 불가다.
    out.setdefault('B98117', '간호·보건교육')
    for c in {r['STD_CLSF_AFIL_CD'] for r in std}:
        if c.endswith('999'):
            out.setdefault(c, '기타(분류 불가)')
    return out


def logo_of(uid: str) -> str:
    """scripts/univ_logos.py 가 복사해 둔 SVG 로고 경로"""
    path = ROOT / 'public' / 'logos' / 'univ' / f'{uid}.svg'
    if not path.exists():
        die(f'{uid} 로고가 없습니다. 먼저 python -I scripts/univ_logos.py')
    return f'logos/univ/{uid}.svg'


def main() -> None:
    sys.stdout.reconfigure(encoding='utf-8')
    std = json.loads((CACHE / 'std_all.json').read_text(encoding='utf-8'))
    names = class_names()

    seen: set[tuple] = set()
    depts: list[dict] = []
    dropped = collections.Counter()
    for r in std:
        full = r['SCHL_NM'].strip()
        base, _, unit = full.partition(' ')
        # 분교(고려대학교(세종) 등)는 본교와 다른 대학이다. 사용자 지시로 이 탭에서는 아예 뺀다.
        if base not in UNIV_BY_NAME:
            if '(' in base and base.endswith(')') and base.split('(')[0] in UNIV_BY_NAME:
                dropped['분교'] += 1
            continue
        uid, _ = UNIV_BY_NAME[base]
        level = LEVEL_OF.get(r['SCHL_SE_NM'])
        if level is None:
            dropped[f"학교구분 {r['SCHL_SE_NM']}"] += 1
            continue
        if r['SCSBJT_STTS_NM'] == '폐과':
            dropped['폐과'] += 1
            continue
        unit = TRUNCATED.get(unit, unit)
        if level == 'G':
            unit = '일반대학원'  # 원자료는 '대학원' / '일반대학원' 이 섞여 있다
        elif level != 'U' and not unit:
            die(f'대학원 이름이 없는 행: {full}')
        college = (r['COLLEGE_NM'] or '').strip()
        if college == '단과대구분없음':
            college = ''
        name = r['SCSBJT_NM'].strip()
        if name.startswith('기타(소속학과없음)'):
            dropped['소속학과 없음'] += 1
            continue
        code = r['STD_CLSF_AFIL_CD']
        if code[:3] not in names:
            die(f'계열 이름을 모르는 코드: {code} ({full} {name})')
        key = (uid, level, unit, college, name, r['DEG_CRSE_CRS_NM'], r['SCHL_SCSBJT_PROP_NM'])
        night = r['DAN_CRS_NM'] == '야간'
        if key in seen:
            # 같은 학과의 주간·야간 행은 하나로 합치고 야간 표시만 남긴다
            if night:
                for d in depts:
                    if d['_k'] == key:
                        d['night'] = True
            dropped['중복'] += 1
            continue
        seen.add(key)
        quota = int(r['MTCLTN_FXNO_CNT'] or 0)
        grads = int(r['GRA_CNT'] or 0)
        d = {
            '_k': key,
            'u': uid,
            'level': level,
            'unit': unit if level != 'U' else '',
            'college': college,
            'name': name,
            'degree': r['DEG_CRSE_CRS_NM'].replace('석박사통', '석박사통합').replace('통합합', '통합'),
            'code': code,
            'own': (r['UNIV_ONESLF_AFIL_NM'] or '').strip(),
            'status': r['SCSBJT_STTS_NM'],
            'kind': r['SCHL_SCSBJT_PROP_NM'] if r['SCHL_SCSBJT_PROP_NM'] != '일반과정' else '',
            'quota': quota,
            'grads': grads,
        }
        if night:
            d['night'] = True
        depts.append(d)

    # 학과마다 계열 묶음을 붙인다
    group_of = {mid: g for g, _, mids in GROUPS for mid in mids}
    for d in depts:
        mid = d['code'][:3]
        if mid not in group_of:
            die(f'계열 묶음에 없는 중계열: {mid} {names.get(mid)}')
        del d['_k']

    depts.sort(key=lambda d: ([u[0] for u in UNIVERSITIES].index(d['u']), 'UGPS'.index(d['level']), d['unit'], d['college'], d['name']))

    used_codes = sorted({d['code'] for d in depts} | {d['code'][:3] for d in depts})
    out = {
        'meta': {
            'year': 2025,
            'asOf': max(r['CRTR_YMD'] for r in std),
            'source': '한국대학교육협의회 「전국대학별학과정보표준데이터」(대학알리미, 공공데이터포털 15107737)',
            'sourceUrl': 'https://www.data.go.kr/data/15107737/standard.do',
            'classSource': '교육부 「대학알리미 재적 학생 현황(대학·학과별)」(공공데이터포털 15164558)의 표준분류 이름',
            'classSourceUrl': 'https://www.data.go.kr/data/15164558/fileData.do',
        },
        'universities': [{'id': i, 'name': n, 'short': s, 'logo': logo_of(i)} for i, n, s in UNIVERSITIES],
        'majors': MAJOR_LABEL,
        'groups': [{'id': g, 'label': label, 'mids': mids} for g, label, mids in GROUPS],
        'classes': {c: names[c] for c in used_codes if c in names},
        'depts': depts,
    }
    missing = [c for c in used_codes if c not in names]
    if missing:
        die(f'이름 없는 소계열 코드: {missing}')
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')

    # 요약
    by_u = collections.Counter((d['u'], d['level']) for d in depts)
    sys.stdout.reconfigure(encoding='utf-8')
    for i, n, _ in UNIVERSITIES:
        print(f"{n:10s} 학부 {by_u[(i, 'U')]:4d} · 일반대학원 {by_u[(i, 'G')]:4d} · 전문 {by_u[(i, 'P')]:3d} · 특수 {by_u[(i, 'S')]:3d}")
    print('제외:', dict(dropped))
    print(f'학과 {len(depts)}개 → {OUT.relative_to(ROOT)} ({OUT.stat().st_size // 1024} KB)')


if __name__ == '__main__':
    main()
