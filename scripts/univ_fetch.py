"""대학 학과 원자료를 공공데이터포털에서 받는다 → .cache/univ/

1. 전국대학별학과정보표준데이터(한국대학교육협의회, 대학알리미) — 학부·대학원 학과 전체(학위과정·단과대학·표준분류 코드)
   표준데이터는 파일 다운로드가 아니라 화면이 쓰는 JSON 창구를 1만 건씩 부른다.
2. 교육부_대학알리미_재적 학생 현황_대학_학과별 CSV — 표준분류 코드의 대·중·소계열 이름을 얻는 데만 쓴다
   (표준데이터에는 코드만 있고 이름이 없다).

python -I scripts/univ_fetch.py
"""
from __future__ import annotations

import http.cookiejar
import json
import re
import sys
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / '.cache' / 'univ'
UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'
PORTAL = 'https://www.data.go.kr'

STD_PK = '15107737'
STD_TABLE = 'tn_pubr_public_univ_major_svc'
ENROLL_PK = '15164558'

jar = http.cookiejar.CookieJar()
opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))


def get(url: str, referer: str | None = None, data: bytes | None = None) -> bytes:
    req = urllib.request.Request(url, data=data, headers={'User-Agent': UA, 'X-Requested-With': 'XMLHttpRequest'})
    if referer:
        req.add_header('Referer', referer)
    with opener.open(req, timeout=180) as r:
        return r.read()


def fetch_standard() -> None:
    page = f'{PORTAL}/data/{STD_PK}/standard.do'
    get(page)
    head = json.loads(get(f'{PORTAL}/download/columList.json?pk={STD_PK}&ext=CSV', page))
    cols = head['tableVO']['colNmList']
    rows: list[dict] = []
    # 첫 쪽 번호는 1 이다(0 은 빈 배열). 빈 배열이 나올 때까지 받는다.
    for p in range(1, 100):
        q = [('publicDataPk', STD_PK), ('svcTableNm', STD_TABLE), ('totalCount', '500000'),
             ('perPage', '10000'), ('page', str(p))] + [('colNmList', c) for c in cols]
        chunk = json.loads(get(f'{PORTAL}/download/standard.json?{urllib.parse.urlencode(q)}', page))
        print(f'  표준데이터 {p}쪽: {len(chunk)}건', flush=True)
        if not chunk:
            break
        rows += chunk
    (OUT / 'std_all.json').write_text(json.dumps(rows, ensure_ascii=False), encoding='utf-8')
    print(f'표준데이터 {len(rows)}건 → .cache/univ/std_all.json')


def fetch_enrollment_csv() -> None:
    page = f'{PORTAL}/data/{ENROLL_PK}/fileData.do'
    html = get(page).decode('utf-8', 'replace')
    m = re.search(r"fn_fileDataDown\('(\d+)',\s*'([^']+)'", html)
    if not m:
        sys.exit('재적 학생 현황 페이지에서 내려받기 정보를 찾지 못했습니다.')
    body = urllib.parse.urlencode({
        'publicDataDetailPk': m.group(2), 'publicDataPk': m.group(1), 'atchFileId': '',
        'fileDetailSn': '1', 'publicDataTyCode': 'PR0051',
    }).encode()
    info = json.loads(get(f'{PORTAL}/tcs/dss/selectFileDataDownload.do', page, body))
    url = f"{PORTAL}/cmm/cmm/fileDownload.do?atchFileId={info['atchFileId']}&fileDetailSn={info['fileDetailSn']}&insertDataPrcus=N"
    data = get(url, page)
    (OUT / 'enrollment_by_dept.csv').write_bytes(data)
    print(f'재적 학생 현황 CSV {len(data) // 1024} KB → .cache/univ/enrollment_by_dept.csv')


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    fetch_standard()
    fetch_enrollment_csv()
