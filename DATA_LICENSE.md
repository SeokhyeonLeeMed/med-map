# 데이터 출처와 라이선스

이 저장소의 **코드**는 MIT 라이선스(`LICENSE`)를 따릅니다. 데이터는 아래 조건을 따릅니다.

## 기관 기본정보 — `public/data/hospitals.json` 의 주소·좌표·진료과목·병상·인력

- 출처: 건강보험심사평가원 「전국 병의원 및 약국 현황」 (2026-09-30 기준)
- 받는 곳: https://www.data.go.kr/data/15051059/fileData.do
- 라이선스: 공공누리 제1유형 (출처 표시)

## 전공의 정원·모집인원 — `public/data/residency-recruitment.json`

- 2023·2024·2025·2026년 정원: 대한병원협회 수련환경평가본부 공지사항의 공개 첨부
  (각 해 보건복지부 의료인력정책과 공문이 근거). 받는 곳:
  https://sinim.kha.or.kr/board/nsinim/list?siteGb=SINIMNEW&siteCd=SINIMNEW&brdMstIdx=446
- 2026년 하반기 모집인원: 보건복지부 모집 공고 붙임
- 공공기관이 공개한 사실 자료이며, 각 값에 출처 ID·기준일·확인일을 붙였습니다.
- '정원'과 '모집인원'은 다른 지표라 `quotaKind` 로 구별해 저장합니다.

## 행정구역 경계 — `public/geo/`

- 출처: [vuski/admdongkor](https://github.com/vuski/admdongkor) (스냅샷 `ver20261001`)
- 원자료: 통계청 SGIS 행정구역경계 (공공누리 제1유형)
- 라이선스: CC BY 4.0
- 조건: 출처 표시. 지도 하단 어트리뷰션에 표기되어 있습니다.

## 기관 좌표 — `public/data/hospitals.json`, `medical-schools.json` 의 `coord`

- 출처: OpenStreetMap (Overpass API, Nominatim)
- 라이선스: ODbL 1.0, © OpenStreetMap contributors
- 조건: 출처 표시, 동일 조건 변경 허락. 지도 하단 어트리뷰션에 표기되어 있습니다.

## 미국 — `public/data/us.json`, `public/geo/us_*.json`

- 병원: CMS Provider of Services File 2026 Q3 (미국 공공 영역)
- MD 과정: LCME 공식 명부 / DO 과정: AACOM College Directory / 치과대학: Wikipedia 목록 (CC BY-SA, 2차 자료)
- 좌표: U.S. Census Geocoder(공공 영역), 위키백과 문서 좌표(CC BY-SA), OpenStreetMap(ODbL)
- 경계: geoBoundaries USA (U.S. Census MAF/TIGER, 공공 영역)

## 중국 — `public/data/cn.json`, `public/geo/cn_*.json`

- 병원: 국가위생건강위원회 住院医师规范化培训基地 1·2·3차 명단(공식 문서에서 옮긴 사실 자료)
- 三甲 표시: A+医学百科 「全国三甲医院名单」과 이름을 대조한 2차 자료
- 대학·전공: 掌上高考(中国教育在线) 공개 자료
- 좌표: OpenStreetMap(ODbL), 중국어 위키백과 문서 좌표(CC BY-SA)
- 경계: geoBoundaries China (OCHA·HDX, CC BY 3.0 IGO)를 Natural Earth 국경으로 잘라 썼습니다.

## 세계 국경 — `public/geo/world.json`

- 출처: Natural Earth 1:50m Admin 0 Countries (공공 영역)
- 경계는 위치를 찾기 위한 참고용이며 어떤 영유권 주장에 대한 입장도 뜻하지 않습니다.

## 의료 체계 설명 — `src/lib/healthSystems.ts`

OECD Health at a Glance 2025, 각국 정부·인증기관 자료를 바탕으로 이 프로젝트가 요약한 글입니다.
항목마다 출처를 화면에 함께 적었습니다.

## 공공기관 발표 자료에서 옮긴 수치

보건복지부 상급종합병원 지정 명단, 권역응급의료센터 선정 명단, 전공의 모집인원,
교육부 의과대학 정원, 건강보험심사평가원 병상 수.

사실 자료를 옮긴 것이며, 각 값에 출처 ID·기준일·확인일을 붙여
`data/sources.json` 과 `public/data/sources.json` 에 기록했습니다.
각 기관의 공공누리 조건을 확인하고 쓰시기 바랍니다.

## 원자료 파일

보건복지부 모집 공고 PDF 와 메디컬 목록 엑셀 원본은 **저장소에 포함되어 있지 않습니다.**
재배포 조건을 확인하지 않았기 때문입니다. 데이터를 다시 만들려면 README 의
"데이터 다시 만들기"를 참고해 원자료를 직접 준비하세요.

## 기관 로고 — `public/logos/`

병원·대학 로고는 각 기관의 **상표**입니다. 이 저장소에 포함되어 있으나,
상표권은 각 기관에 있고 이 프로젝트가 사용 허락을 받은 것은 아닙니다.

- 기관을 식별하기 위한 목적으로만 씁니다.
- 기관을 사칭하거나 후원·제휴 관계를 암시하는 데 쓰지 않습니다.
- 기관의 요청이 있으면 해당 로고를 뺍니다.

로고가 없는 기관은 화면에서 기관명 머리글자를 쓴 공통 기본 표식으로 그려집니다.

## 서체

Pretendard (SIL Open Font License 1.1) — jsDelivr CDN 에서 불러옵니다.

## 지도 라이브러리

MapLibre GL JS (BSD-3-Clause)
