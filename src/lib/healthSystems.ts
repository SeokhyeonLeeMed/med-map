import type { Country } from '../types'

/**
 * 각국 의료 체계와 의사 양성 경로.
 *
 * 수치에는 기준 연도와 출처를 함께 둔다. 나라마다 집계 기준이 달라 비교표의 수치는 대략적인 비교용이다.
 * 기준일: 2026-11-24.
 */

export type StageKind = 'prep' | 'school' | 'intern' | 'resident' | 'fellow'

export interface Stage {
  label: string
  years: number
  kind: StageKind
  /** 기간이 과목·과정에 따라 달라질 때 표시 */
  range?: string
}

export interface Gate {
  /** 고교 졸업 뒤 몇 년째에 있는 관문인가 */
  at: number
  label: string
  /** 면허가 나오는 관문 */
  license?: boolean
}

export interface Track {
  name: string
  note?: string
  stages: Stage[]
  gates: Gate[]
}

export interface Payer {
  name: string
  who: string
  share?: string
}

export interface Tier {
  level: string
  name: string
  desc: string
}

export interface Step {
  title: string
  period?: string
  body: string
}

export interface SourceLink {
  title: string
  url: string
}

export interface HealthSystem {
  code: Country
  name: string
  native: string
  headline: string
  summary: string
  facts: Array<{ label: string; value: string; note?: string }>
  funding: { model: string; sources: string[]; payers: Payer[]; payment: string; patient: string }
  tiers: Tier[]
  tierNote: string
  tracks: Track[]
  steps: Step[]
  extras: Array<{ title: string; body: string }>
  recent: Array<{ when: string; text: string }>
  sources: SourceLink[]
}

export const STAGE_LABEL: Record<StageKind, string> = {
  prep: '대학 학부',
  school: '의과대학',
  intern: '인턴·초기 수련',
  resident: '레지던트·전문 수련',
  fellow: '세부 전문 (선택)',
}

const OECD_NOTE = 'OECD Health at a Glance 2025'

export const HEALTH_SYSTEMS: HealthSystem[] = [
  {
    code: 'KR',
    name: '한국',
    native: '대한민국',
    headline: '단일 건강보험 + 민간 중심 공급',
    summary:
      '전 국민이 하나의 공적 건강보험에 드는 나라입니다. 보험은 공공이 맡지만 병상과 의료기관은 대부분 민간이 운영합니다. 의대를 졸업하고 국가시험에 합격하면 바로 의사 면허가 나오며, 전문의가 되려면 인턴과 레지던트 수련을 거칩니다.',
    facts: [
      { label: '인구 1천 명당 활동 의사', value: '2.7명', note: OECD_NOTE },
      { label: 'GDP 대비 의료비', value: '8.4%', note: OECD_NOTE },
      { label: '기대수명', value: '83.5세', note: OECD_NOTE },
      { label: '2027학년도 의대 정원', value: '3,548명', note: '교육부 2026-04 확정' },
    ],
    funding: {
      model: '사회보험 · 단일 보험자',
      sources: ['직장가입자·사업주 보험료', '지역가입자 보험료', '정부 지원금'],
      payers: [
        { name: '국민건강보험', who: '국민 대다수. 국민건강보험공단이 유일한 보험자입니다.', share: '인구 약 97%' },
        { name: '의료급여', who: '저소득층. 조세로 운영합니다.', share: '인구 약 3%' },
        { name: '민간 실손보험', who: '본인부담과 비급여를 보충하는 임의 가입 보험입니다.' },
      ],
      payment: '행위별 수가가 중심이며, 건강보험심사평가원이 청구를 심사합니다. 모든 의료기관은 건강보험 요양기관으로 당연 지정됩니다.',
      patient: '의원은 바로 갈 수 있고, 상급종합병원 외래는 응급 등 예외를 빼면 진료의뢰서가 있어야 건강보험 급여를 받습니다.',
    },
    tiers: [
      { level: '3차', name: '상급종합병원', desc: '중증·고난도 진료. 복지부가 3년마다 지정하며 현재 47곳입니다.' },
      { level: '2차', name: '종합병원 · 병원', desc: '입원과 전문 진료를 맡습니다.' },
      { level: '1차', name: '의원 · 보건소', desc: '외래와 일차 진료를 맡습니다.' },
    ],
    tierNote: '응급의료는 별도로 권역응급의료센터 53곳(2026-11 시행 기수)이 권역을 나누어 맡습니다.',
    tracks: [
      {
        name: '의과대학 (6년제)',
        note: '39개 대학의 표준 경로',
        stages: [
          { label: '의예과 + 의학과', years: 6, kind: 'school' },
          { label: '인턴', years: 1, kind: 'intern' },
          { label: '레지던트', years: 4, kind: 'resident', range: '3~4년' },
          { label: '전임의', years: 2, kind: 'fellow', range: '1~2년' },
        ],
        gates: [
          { at: 6, label: '의사 국가시험', license: true },
          { at: 11, label: '전문의 자격시험' },
        ],
      },
      {
        name: '의학전문대학원 (4년제)',
        note: '차의과학대학교 1곳. 학사 학위 뒤 입학',
        stages: [
          { label: '학부', years: 4, kind: 'prep' },
          { label: '의학전문대학원', years: 4, kind: 'school' },
          { label: '인턴', years: 1, kind: 'intern' },
          { label: '레지던트', years: 4, kind: 'resident', range: '3~4년' },
        ],
        gates: [
          { at: 8, label: '의사 국가시험', license: true },
          { at: 13, label: '전문의 자격시험' },
        ],
      },
    ],
    steps: [
      { title: '의과대학 입학', period: '대입', body: '수능·학생부 전형으로 의예과에 들어갑니다. 2027학년도부터 비수도권 증원분은 지역의사 전형으로 뽑습니다.' },
      { title: '의예과 2년 + 의학과 4년', period: '6년', body: '기초의학과 임상의학을 배우고 병원 실습(임상실습)을 합니다.' },
      { title: '의사 국가시험', period: '졸업 무렵', body: '한국보건의료인국가시험원이 필기와 실기를 시행합니다. 합격하면 보건복지부 장관의 의사 면허를 받습니다.' },
      { title: '일반의 또는 수련', period: '면허 뒤', body: '면허만으로 일반의로 진료할 수 있고, 수련은 의무가 아닙니다. 다수는 전문의 수련을 선택합니다.' },
      { title: '인턴 · 레지던트', period: '4~5년', body: '인턴 1년 뒤 26개 전문과목 중 하나에서 레지던트 3~4년을 수련합니다. 남성은 수련 전후로 군의관·공중보건의 등 병역을 마칩니다.' },
      { title: '전문의 · 전임의', period: '수련 뒤', body: '대한의학회가 주관하는 전문의 자격시험에 합격하면 전문의가 되고, 세부 전공을 원하면 전임의(펠로우)로 1~2년 더 수련합니다.' },
    ],
    extras: [
      { title: '치과의사', body: '치의예과 2년 + 치의학과 4년(또는 치의학전문대학원 4년) 뒤 치과의사 국가시험으로 면허를 받습니다. 전문의는 인턴 1년과 레지던트 3년을 거치며 11개 전문과목이 있습니다.' },
      { title: '외국 의대 졸업자', body: '보건복지부 장관이 인정한 외국 의과대학을 졸업하고 그 나라 면허를 받은 뒤, 예비시험과 의사 국가시험에 합격해야 합니다.' },
    ],
    recent: [
      { when: '2026-04', text: '2027학년도 의대 정원을 3,548명(2024학년도 대비 +490)으로 확정했습니다. 2028~2031학년도는 3,671명입니다.' },
      { when: '2027~', text: '증원분은 비수도권 32개 의대의 지역의사 전형으로 뽑습니다. 장학금 등을 지원받는 대신 졸업 후 해당 지역에서 10년간 의무 복무합니다.' },
      { when: '2026-04', text: '전공의 수련을 맡을 전공의수련교육원이 출범해 역량 중심 평가로의 전환을 준비하고 있습니다.' },
    ],
    sources: [
      { title: 'OECD Health at a Glance 2025: Korea', url: 'https://www.oecd.org/en/publications/health-at-a-glance-2025_15a55280-en/korea_40b1d2b4-en.html' },
      { title: '2027학년도 의대 정원 3,548명 확정 보도 (2026-04-28)', url: 'https://news.nate.com/view/20260428n35594' },
      { title: '2027학년도 의과대학 정원 배정·지역의사제', url: 'https://www.mdtoday.co.kr/news/view/1065591045175213' },
      { title: '전공의수련교육원 출범', url: 'https://dailymedi.com/news/news_view.php?wr_id=936385' },
    ],
  },
  {
    code: 'JP',
    name: '일본',
    native: '日本',
    headline: '직역별 사회보험 + 자유로운 의료 이용',
    summary:
      '1961년부터 전 국민이 공적 의료보험에 드는 국민개보험 체제입니다. 직장과 지역, 나이에 따라 보험이 나뉘지만 진료 가격은 전국이 같습니다. 의사 면허를 받은 뒤 2년의 임상연수가 법으로 의무이며, 그다음 전문연수로 이어집니다.',
    facts: [
      { label: '인구 1천 명당 활동 의사', value: '2.6명', note: OECD_NOTE },
      { label: 'GDP 대비 의료비', value: '10.6%', note: OECD_NOTE },
      { label: '기대수명', value: '84.1세', note: OECD_NOTE },
      { label: '의무 임상연수', value: '2년', note: '医師法' },
    ],
    funding: {
      model: '사회보험 · 다수 보험자',
      sources: ['피보험자·사업주 보험료', '국가·지방 공비', '현역 세대 지원금'],
      payers: [
        { name: '被用者保険', who: '회사원·공무원과 그 가족. 協会けんぽ, 組合健保, 共済組合.' },
        { name: '国民健康保険', who: '자영업자·비정규직·무직자 등. 도도부현과 시정촌이 운영합니다.' },
        { name: '後期高齢者医療制度', who: '75세 이상. 공비와 현역 세대 지원으로 운영합니다.' },
      ],
      payment: '전국 공통의 診療報酬(진료보수)를 2년마다 개정합니다. 급성기 입원에는 포괄 지불(DPC)이 널리 쓰입니다.',
      patient: '어느 의료기관이든 갈 수 있는 자유 접근이 원칙입니다. 다만 큰 병원을 소개장 없이 찾으면 별도 비용을 냅니다.',
    },
    tiers: [
      { level: '3차', name: '特定機能病院 등', desc: '고도 의료를 맡습니다. 대학병원 본원이 다수이며 2026-10 기준 88곳입니다.' },
      { level: '2차', name: '地域医療支援病院 · 일반 병원', desc: '二次医療圏 안의 입원과 소개 환자를 맡습니다.' },
      { level: '1차', name: '診療所', desc: '동네 의원으로 외래를 맡습니다.' },
    ],
    tierNote: '의료 계획은 시정촌 묶음인 二次医療圏과 도도부현 단위인 三次医療圏으로 나누어 세웁니다.',
    tracks: [
      {
        name: '의학부 (6년제)',
        note: '82개 의학부의 표준 경로',
        stages: [
          { label: '의학부', years: 6, kind: 'school' },
          { label: '임상연수', years: 2, kind: 'intern' },
          { label: '전문연수', years: 3, kind: 'resident', range: '3년 이상' },
          { label: '서브스페셜티', years: 2, kind: 'fellow', range: '과목별' },
        ],
        gates: [
          { at: 4, label: '공용시험 CBT·OSCE' },
          { at: 6, label: '医師国家試験', license: true },
          { at: 11, label: '専門医 인정' },
        ],
      },
    ],
    steps: [
      { title: '의학부 입학', period: '대입', body: '6년제 의학부에 들어갑니다. 졸업 후 일정 기간 그 지역에서 일하는 지역틀(地域枠) 입시도 있습니다.' },
      { title: '공용시험 CBT·OSCE', period: '임상실습 전', body: '2023년도부터 법적 시험이 되었고, 합격한 학생은 Student Doctor로서 지도 아래 의행위를 할 수 있습니다.' },
      { title: '医師国家試験', period: '6학년 2월', body: '매년 2월에 시행하며 합격하면 후생노동대신의 의사 면허를 받습니다.' },
      { title: '임상연수 (의무)', period: '2년', body: '2004년부터 의무입니다. 매칭으로 연수 병원을 정하고 내과·외과·소아과·응급 등을 돕니다. 마치지 않으면 진료소를 개설하거나 병원 관리자가 될 수 없습니다.' },
      { title: '전문연수', period: '3년 이상', body: '日本専門医機構의 체계(2018~)에 따라 19개 기본 영역 중 하나를 수련하고 専門医 자격을 얻습니다.' },
      { title: '서브스페셜티', period: '선택', body: '순환기·소화기 같은 세부 전문 영역을 이어서 수련합니다.' },
    ],
    extras: [
      { title: '치과의사', body: '歯学部 6년 뒤 歯科医師国家試験에 합격하고, 1년 이상의 臨床研修를 받습니다.' },
      { title: '외국 의대 졸업자', body: '후생노동성의 수험 자격 인정을 받아 국가시험 본시험 또는 예비시험을 칩니다. 일본어 진료 능력 조사가 따릅니다.' },
    ],
    recent: [
      { when: '2024-04', text: '의사 근로방식 개혁이 시행되어 시간외 근로에 연 960시간 원칙의 상한이 생겼습니다. 지역 의료·집중 수련 등은 연 1,860시간까지 특례가 있습니다.' },
      { when: '2023', text: '공용시험이 법적으로 공적 시험이 되고 의대생의 임상실습 의행위가 법으로 보장되었습니다.' },
    ],
    sources: [
      { title: 'OECD Health at a Glance 2025: Japan', url: 'https://www.oecd.org/en/publications/health-at-a-glance-2025_15a55280-en/japan_319bfc39-en.html' },
      { title: '厚生労働省 医学部教育と臨床研修 자료', url: 'https://www.mhlw.go.jp/content/10803000/001023775.pdf' },
      { title: '厚生労働省 共用試験 公的化 자료', url: 'https://www.mhlw.go.jp/content/10800000/001007723.pdf' },
    ],
  },
  {
    code: 'CN',
    name: '중국',
    native: '中国',
    headline: '기본의료보험 2원 체계 + 공립병원 중심',
    summary:
      '직장인 보험과 도농 주민 보험의 두 축으로 인구의 약 95%를 덮습니다. 진료는 공립 대형병원에 쏠려 있어 등급제와 분급진료 정책으로 분산하려 합니다. 의대 학제가 여럿이고, 2014년부터 전국 단위로 도입한 3년 전공의 수련(住培)이 표준이 되었습니다.',
    facts: [
      { label: '인구 1천 명당 의사', value: '3.61명', note: '执业+助理医师 포함, 2024 국가위건위' },
      { label: 'GDP 대비 의료비', value: '6.7%', note: '2024 국가위건위' },
      { label: '기대수명', value: '79.0세', note: '2024 국가위건위' },
      { label: '기본의료보험 가입', value: '13.31억 명', note: '2025 국가의보국, 가입률 95%' },
    ],
    funding: {
      model: '사회보험 · 지역 단위 기금',
      sources: ['직장·개인 보험료', '주민 개인 납부', '중앙·지방 재정 보조'],
      payers: [
        { name: '职工医保', who: '도시 근로자와 유연 취업자.', share: '약 3.89억 명' },
        { name: '城乡居民医保', who: '농촌·도시의 비취업 주민.', share: '약 9.42억 명' },
        { name: '医疗救助', who: '빈곤층의 본인부담을 지원합니다.' },
      ],
      payment: '국가의료보장국(2018 설립)이 관할합니다. DRG·DIP 같은 포괄 지불과 의약품 집중 구매를 넓히고 있습니다.',
      patient: '환자가 큰 병원으로 바로 가는 경우가 많아, 기층 의료기관을 먼저 이용하도록 하는 분급진료를 추진합니다.',
    },
    tiers: [
      { level: '3급', name: '三级医院', desc: '4,111곳, 그중 최상위 三甲 1,876곳(2024년 말).' },
      { level: '2급', name: '二级医院', desc: '현급 병원 등 지역 거점 병원입니다.' },
      { level: '기층', name: '基层医疗卫生机构', desc: '사구위생서비스센터, 향진위생원, 촌위생실.' },
    ],
    tierNote: '병원 등급은 3급(각 甲·乙·丙 등)으로 나뉘며 성급 위생 당국이 평가합니다. 전국 三甲 공식 명부는 공개되어 있지 않습니다.',
    tracks: [
      {
        name: '5년제 + 住培 (5+3)',
        note: '주된 표준 경로',
        stages: [
          { label: '임상의학 본과', years: 5, kind: 'school' },
          { label: '住培', years: 3, kind: 'resident' },
          { label: '专培', years: 3, kind: 'fellow', range: '2~4년' },
        ],
        gates: [
          { at: 6, label: '执业医师 시험', license: true },
          { at: 8, label: '住培 수료' },
        ],
      },
      {
        name: '5+3 일관제',
        note: '본과·석사 통합, 住培와 병행',
        stages: [
          { label: '본과 5년', years: 5, kind: 'school' },
          { label: '전문석사 + 住培', years: 3, kind: 'resident' },
        ],
        gates: [
          { at: 6, label: '执业医师 시험', license: true },
          { at: 8, label: '석사 · 住培 수료' },
        ],
      },
      {
        name: '8년제',
        note: '본과·박사 통합. 일부 대학',
        stages: [
          { label: '8년제 의학', years: 8, kind: 'school' },
          { label: '住培', years: 2, kind: 'resident', range: '대학·지역별' },
        ],
        gates: [{ at: 9, label: '执业医师 시험', license: true }],
      },
    ],
    steps: [
      { title: '가오카오(高考)와 학제 선택', period: '대입', body: '가오카오 성적으로 5년제, 5+3 일관제, 8년제 임상의학에 지원합니다. 3년제 전문대 과정은 조리의사(助理医师) 경로입니다.' },
      { title: '의학 교육', period: '5~8년', body: '5년제는 의학학사, 5+3은 전문석사, 8년제는 박사 학위로 끝납니다.' },
      { title: '执业医师 자격시험', period: '졸업 1년 뒤', body: '본과 졸업 후 의료기관에서 1년 실습하면 응시할 수 있습니다. 실기와 필기를 통과한 뒤 등록해야 진료할 수 있습니다(《医师法》, 2022-03 시행).' },
      { title: '住院医师规范化培训', period: '3년', body: '국가가 지정한 수련기지 병원에서 3년을 수련합니다. 2014년에 제도를 세워 2020년까지 전국으로 넓혔습니다.' },
      { title: '专科医师规范化培训', period: '2~4년', body: '세부 전문의 수련으로, 2010년대 후반부터 일부 전문과목에서 시범 운영합니다.' },
    ],
    extras: [
      { title: '치과의사', body: '口腔医学 5년 뒤 구강 분야 执业医师 시험을 치르고, 구강 住培 3년을 받는 경로가 표준입니다.' },
      { title: '중의사', body: '중의학은 교육·면허·수련이 별도 트랙입니다. 이 지도는 중의 수련기지를 싣지 않습니다.' },
      { title: '외국 의사', body: '외국 국적 의사는 단기 진료 허가 제도를 통해 진료할 수 있으며, 기간은 원칙적으로 1년 이내입니다.' },
    ],
    recent: [
      { when: '2025', text: '기본의료보험 가입자가 13.31억 명, 가입률은 95%입니다.' },
      { when: '2022-03', text: '《医师法》이 시행되어 의사의 자격·등록·권리를 규정한 기존 집업의사법을 대체했습니다.' },
    ],
    sources: [
      { title: '2024년 위생건강사업 발전 통계공보 (국가위건위)', url: 'https://www.nhc.gov.cn/guihuaxxs/c100133/202512/f1c3a3c617484a27a1a26a468afbaeee/files/2024%E5%B9%B4%E6%88%91%E5%9B%BD%E5%8D%AB%E7%94%9F%E5%81%A5%E5%BA%B7%E4%BA%8B%E4%B8%9A%E5%8F%91%E5%B1%95%E7%BB%9F%E8%AE%A1%E5%85%AC%E6%8A%A5-20251201161542231.pdf' },
      { title: '2025년 의료보장사업 발전 통계공보 보도', url: 'https://www.thepaper.cn/newsDetail_forward_33595649' },
      { title: 'The expansion of 8-year medical training programs in China', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC4320996' },
      { title: 'Medical Education Reform in China: The Shanghai Medical Training Model', url: 'https://jgme.kglmeridian.com/view/journals/jgme/12/6/article-p655.xml' },
    ],
  },
  {
    code: 'US',
    name: '미국',
    native: 'United States',
    headline: '공·민영 혼합 보험 + 시장 중심 공급',
    summary:
      '전 국민 단일 제도가 없고 직장 보험, 메디케어, 메디케이드, 개인 보험이 함께 돌아갑니다. 의료비 비중이 세계에서 가장 높고 미가입자도 남아 있습니다. 의대는 대학 졸업 뒤 입학하는 4년제이며, 전국 매칭으로 레지던시에 들어가 수련합니다.',
    facts: [
      { label: '인구 1천 명당 활동 의사', value: '2.7명', note: OECD_NOTE },
      { label: 'GDP 대비 의료비', value: '17.2%', note: OECD_NOTE },
      { label: '기대수명', value: '78.4세', note: OECD_NOTE },
      { label: '무보험자', value: '7.9%', note: '2025, U.S. Census Bureau' },
    ],
    funding: {
      model: '공·민영 혼합',
      sources: ['고용주·근로자 보험료', '연방·주 세금', '개인 보험료·본인부담'],
      payers: [
        { name: '직장 보험', who: '고용주를 통해 가입합니다.', share: '53.5%' },
        { name: 'Medicare', who: '65세 이상과 일부 장애인. 연방 정부가 운영합니다.', share: '20.1%' },
        { name: 'Medicaid', who: '저소득층. 연방과 주가 함께 운영합니다.', share: '17.1%' },
        { name: '개인 구입 (ACA 등)', who: '건강보험 거래소 등에서 직접 가입합니다.', share: '10.5%' },
      ],
      payment: '보험사별 협상 가격과 Medicare의 DRG·수가표가 공존합니다. 한 사람이 둘 이상의 보험에 들 수 있어 비율의 합은 100%를 넘습니다.',
      patient: '보험의 네트워크가 갈 수 있는 병원과 본인부담을 좌우합니다. HMO는 주치의 의뢰가 필요하고 PPO는 비교적 자유롭습니다.',
    },
    tiers: [
      { level: '3차', name: 'Academic Medical Center', desc: '대학병원과 대형 교육병원이 고난도 진료와 수련을 맡습니다.' },
      { level: '2차', name: 'Community Hospital', desc: '지역 종합병원. 농촌에는 필수접근병원(CAH)이 있습니다.' },
      { level: '1차', name: 'Primary Care · Urgent Care', desc: '주치의 진료소, 긴급 진료소, 지역 보건소(FQHC).' },
    ],
    tierNote: '법으로 정한 전달 단계는 없습니다. 실제 경로는 가입한 보험과 지역 의료 시스템에 따라 달라집니다.',
    tracks: [
      {
        name: 'MD (LCME 인증)',
        note: '학사 뒤 4년',
        stages: [
          { label: '학부 (Pre-med)', years: 4, kind: 'prep' },
          { label: 'MD', years: 4, kind: 'school' },
          { label: 'PGY-1', years: 1, kind: 'intern' },
          { label: 'Residency', years: 3, kind: 'resident', range: '총 3~7년' },
          { label: 'Fellowship', years: 2, kind: 'fellow', range: '1~3년' },
        ],
        gates: [
          { at: 4, label: 'MCAT' },
          { at: 6, label: 'USMLE Step 1' },
          { at: 8, label: 'Step 2 CK · Match' },
          { at: 9, label: 'Step 3 · 주 면허', license: true },
          { at: 12, label: 'Board 인증' },
        ],
      },
      {
        name: 'DO (COCA 인증)',
        note: '정골의학. 수련은 MD와 같은 ACGME 체계',
        stages: [
          { label: '학부 (Pre-med)', years: 4, kind: 'prep' },
          { label: 'DO', years: 4, kind: 'school' },
          { label: 'PGY-1', years: 1, kind: 'intern' },
          { label: 'Residency', years: 3, kind: 'resident', range: '총 3~7년' },
        ],
        gates: [
          { at: 6, label: 'COMLEX 1' },
          { at: 8, label: 'COMLEX 2 · Match' },
          { at: 9, label: 'COMLEX 3 · 주 면허', license: true },
          { at: 12, label: 'Board 인증' },
        ],
      },
    ],
    steps: [
      { title: '학사 + MCAT', period: '4년', body: '전공과 관계없이 4년제 학부에서 선수과목을 듣고 MCAT을 칩니다.' },
      { title: 'MD 또는 DO', period: '4년', body: 'LCME가 인증한 MD 과정이나 COCA가 인증한 DO 과정을 다닙니다. 두 학위 모두 같은 범위의 의사 면허로 이어집니다.' },
      { title: 'USMLE / COMLEX', period: '재학 중', body: 'Step 1(2022년부터 합격·불합격)과 Step 2 CK를 재학 중에 칩니다. DO 학생은 COMLEX를 치르며 USMLE를 함께 보기도 합니다.' },
      { title: 'Match', period: '4학년 3월', body: 'ERAS로 지원하고 NRMP 매칭으로 수련 병원이 정해집니다. 2026년에는 44,344자리로 역대 최대였습니다.' },
      { title: 'Residency', period: '3~7년', body: 'ACGME가 인증한 프로그램에서 수련합니다(2020년부터 MD·DO 단일 인증). 첫해를 인턴(PGY-1)이라 부릅니다.' },
      { title: '주 면허 · Board', period: '수련 중~후', body: 'Step 3 또는 COMLEX 3을 통과해 주(州) 의사 면허를 받고, 수련을 마치면 ABMS·AOA 전문의 인증을 받습니다. 세부 전공은 Fellowship 1~3년입니다.' },
    ],
    extras: [
      { title: '치과의사', body: '학사와 DAT 뒤 DDS·DMD 4년을 마치고 INBDE와 주별 임상시험으로 면허를 받습니다. 전문의는 ADA가 인정한 12개 분야의 수련을 추가로 받습니다.' },
      { title: '외국 의대 졸업자 (IMG)', body: 'USMLE Step 1·2 CK를 통과해 ECFMG 인증을 받은 뒤 Match로 레지던시에 들어갑니다. 비자는 주로 J-1이나 H-1B입니다.' },
    ],
    recent: [
      { when: '2026-09', text: '2025년 무보험자는 2,670만 명(7.9%)으로 전년과 통계적으로 차이가 없었습니다.' },
      { when: '2026-03', text: 'Main Residency Match가 44,344자리, 지원자 53,373명으로 역대 최대 규모였습니다.' },
    ],
    sources: [
      { title: 'OECD Health at a Glance 2025: United States', url: 'https://www.oecd.org/en/publications/health-at-a-glance-2025_15a55280-en/united-states_3517f35e-en.html' },
      { title: 'Health Insurance Coverage in the United States: 2025 (Census)', url: 'https://www.census.gov/library/publications/2026/demo/p60-291.html' },
      { title: 'NRMP Results of the 2026 Main Residency Match', url: 'https://www.nrmp.org/about/news/2026/03/nrmp-releases-results-of-the-2026-main-residency-match-for-more-than-38000-future-residents/' },
      { title: 'LCME Accredited MD Programs', url: 'https://lcme.org/directory/accredited-u-s-programs/' },
      { title: 'AACOM U.S. Colleges of Osteopathic Medicine', url: 'https://aacom.org/become-a-doctor/u-s-colleges-of-osteopathic-medicine' },
    ],
  },
]

/** 나라 비교표. 집계 기준이 달라 대략적인 비교용이다. */
export const COMPARISON: Array<{ label: string; values: Record<Country, string> }> = [
  { label: '보험 구조', values: { KR: '단일 사회보험', JP: '다수 사회보험', CN: '2원 사회보험', US: '공·민영 혼합' } },
  { label: '의대 입학', values: { KR: '고교 졸업 뒤', JP: '고교 졸업 뒤', CN: '고교 졸업 뒤', US: '학사 졸업 뒤' } },
  { label: '의대 기간', values: { KR: '6년', JP: '6년', CN: '5년 (5+3·8년제)', US: '4년 (학부 4년 별도)' } },
  { label: '면허 시험', values: { KR: '의사 국가시험', JP: '医師国家試験', CN: '执业医师 시험', US: 'USMLE·COMLEX + 주 면허' } },
  { label: '면허 시점', values: { KR: '졸업 직후', JP: '졸업 직후', CN: '졸업 1년 뒤', US: '레지던시 중' } },
  { label: '필수 수련', values: { KR: '없음 (전문의는 4~5년)', JP: '임상연수 2년', CN: '住培 3년', US: '면허에 레지던시 필요' } },
  { label: '전문의까지 최소', values: { KR: '고졸 뒤 약 10년', JP: '약 11년', CN: '약 8년 (住培 수료)', US: '약 11년' } },
  { label: '활동 의사 / 1천 명', values: { KR: '2.7', JP: '2.6', CN: '3.61*', US: '2.7' } },
  { label: 'GDP 대비 의료비', values: { KR: '8.4%', JP: '10.6%', CN: '6.7%', US: '17.2%' } },
  { label: '기대수명', values: { KR: '83.5세', JP: '84.1세', CN: '79.0세', US: '78.4세' } },
]

export const COMPARISON_NOTE =
  '한국·일본·미국은 OECD Health at a Glance 2025, 중국은 국가위생건강위원회 2024년 통계공보입니다. *중국 의사 수는 조리의사(助理医师)를 포함해 OECD의 활동 의사 기준과 다릅니다. 미국 면허는 주마다 요구하는 수련 기간이 다릅니다.'
