import { expect, test, type Page } from '@playwright/test'

/** 좁은 화면에서는 필터가 드로어로 접혀 있으므로 먼저 펼친다. */
async function openFilters(page: Page) {
  const toggle = page.getByRole('button', { name: '필터 패널 접기/펼치기' })
  if (await toggle.isVisible()) {
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
  }
  await expect(page.getByRole('checkbox', { name: '서울서북' })).toBeVisible()
  // 좁은 화면의 필터 패널은 화면 밖으로 밀려나 숨는다(toBeVisible 은 화면 밖이어도 참). 실제로 들어올 때까지 본다.
  const country = page.getByRole('group', { name: '나라' })
  if (!(await country.evaluate((el) => el.getBoundingClientRect().right > 0))) {
    await toggle.click()
  }
  await expect(country).toBeInViewport()
}

async function waitForMap(page: Page) {
  await expect(page.getByTestId('map')).toBeVisible()
  await expect(page.locator('.maplibregl-canvas')).toBeVisible()
  // 마커 라벨이 하나라도 그려지면 데이터·지도 모두 올라온 것이다.
  await expect(page.locator('[aria-hidden="true"] > span').first()).toBeVisible({ timeout: 20_000 })
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
})

test('지도와 기본 통계가 표시된다', async ({ page }) => {
  await waitForMap(page)
  await expect(page.getByRole('heading', { name: '메디컬 맵' })).toBeVisible()
  const total = page.locator('dt', { hasText: '기관' }).first().locator('xpath=following-sibling::dd[1]')
  await expect(total).not.toHaveText('0')
})

test('검색 결과를 고르면 상세 패널이 열린다', async ({ page }) => {
  await waitForMap(page)
  await page.getByLabel('기관 검색').fill('세브란스')
  const option = page.getByRole('option').first()
  await expect(option).toBeVisible()
  await option.click()
  const panel = page.getByRole('complementary', { name: '기관 상세 정보' })
  await expect(panel).toBeVisible()
  await expect(panel.getByRole('heading')).toContainText('세브란스')
  await expect(page).toHaveURL(/sel=/)
})

test('상세 패널의 관련 기관을 누르면 그 기관으로 이동한다', async ({ page }) => {
  await waitForMap(page)
  await page.getByLabel('기관 검색').fill('고려대학교의과대학부속구로병원')
  await page.getByRole('option').first().click()
  const panel = page.getByRole('complementary', { name: '기관 상세 정보' })
  await expect(panel.getByRole('heading').first()).toContainText('구로병원')
  await panel.getByRole('tab', { name: '관련기관' }).click()
  // 구로병원의 관련 기관은 고려대학교 의과대학이다.
  await panel.getByRole('button', { name: /고려대학교 의과대학/ }).click()
  await expect(panel.getByRole('heading').first()).toContainText('고려대학교 의과대학')
  await expect(page).toHaveURL(/sel=korea-university-college-of-medicine/)
})

test('권역 필터와 통계가 함께 바뀐다', async ({ page }) => {
  await waitForMap(page)
  await openFilters(page)
  const countOf = async () =>
    Number((await page.locator('dt', { hasText: /^기관$/ }).first().locator('xpath=following-sibling::dd[1]').textContent())?.replace(/[^\d]/g, ''))
  const before = await countOf()
  await page.getByRole('checkbox', { name: '제주' }).check()
  await expect.poll(countOf).toBeLessThan(before)
  await expect(page.getByRole('button', { name: /제주/ }).first()).toBeVisible()
})

test('원주충주는 강원과 충북 양쪽에서 함께 켜지고 꺼진다', async ({ page }) => {
  await waitForMap(page)
  await openFilters(page)
  const boxes = page.getByRole('checkbox', { name: '원주충주' })
  await expect(boxes).toHaveCount(2)
  await boxes.first().check()
  await expect(boxes.nth(0)).toBeChecked()
  await expect(boxes.nth(1)).toBeChecked()
  await boxes.nth(1).uncheck()
  await expect(boxes.nth(0)).not.toBeChecked()
  await expect(boxes.nth(1)).not.toBeChecked()
})

test('대권역을 켜면 소속 세부권역이 모두 켜진다', async ({ page }) => {
  await waitForMap(page)
  await openFilters(page)
  await page.getByRole('button', { name: /^서울/ }).first().click()
  for (const name of ['서울서북', '서울동북', '서울서남', '서울동남']) {
    await expect(page.getByRole('checkbox', { name })).toBeChecked()
  }
})

test('필터를 조합하면 결과가 함께 좁아진다', async ({ page }) => {
  await waitForMap(page)
  const countOf = async () =>
    Number((await page.locator('dt', { hasText: /^기관$/ }).first().locator('xpath=following-sibling::dd[1]').textContent())?.replace(/[^\d]/g, ''))
  await openFilters(page)
  await page.getByRole('checkbox', { name: '경기서남' }).check()
  const regionOnly = await countOf()
  await page.getByRole('button', { name: /권역응급의료센터/ }).click()
  const combined = await countOf()
  expect(combined).toBeLessThanOrEqual(regionOnly)
  expect(combined).toBeGreaterThan(0)
})

test('뒤로 가기로 선택 상태가 되돌아간다', async ({ page }) => {
  await waitForMap(page)
  await page.getByLabel('기관 검색').fill('서울대학교병원')
  await page.getByRole('option').first().click()
  await expect(page.getByRole('complementary', { name: '기관 상세 정보' })).toBeVisible()
  await page.goBack()
  await expect(page).not.toHaveURL(/sel=/)
})

test('URL 로 직접 들어와도 선택 상태가 복원된다', async ({ page }) => {
  await page.goto('/?region=jeju&sel=jeju-national-university-hospital')
  await waitForMap(page)
  const panel = page.getByRole('complementary', { name: '기관 상세 정보' })
  await expect(panel).toBeVisible()
  await expect(panel.getByRole('heading').first()).toContainText('제주대학교병원')
  await openFilters(page)
  await expect(page.getByRole('checkbox', { name: '제주' })).toBeChecked()
})

test('확대하면 더 많은 기관 라벨이 드러난다', async ({ page }) => {
  await waitForMap(page)
  const labelsAt = async () => page.locator('[aria-hidden="true"] > span').count()
  const far = await labelsAt()
  // 기관이 조밀한 서울로 지도를 옮긴 뒤(선택 시 자동 이동) 라벨 수를 비교한다.
  await page.getByLabel('기관 검색').fill('서울대학교병원')
  await page.getByRole('option').first().click()
  await page.waitForTimeout(1200)
  expect(await labelsAt()).toBeGreaterThan(far)
})

test('모집 자료가 없는 병원은 0명이 아니라 미확인으로 표시된다', async ({ page }) => {
  await waitForMap(page)
  await page.getByLabel('기관 검색').fill('건양대학교부여병원')
  await page.getByRole('option').first().click()
  const panel = page.getByRole('complementary', { name: '기관 상세 정보' })
  await panel.getByRole('tab', { name: '수련' }).click()
  await expect(panel.getByText('자료 미확인')).toBeVisible()
})

test('권역응급의료센터를 고르면 공식 관할 권역이 강조된다', async ({ page }) => {
  await waitForMap(page)
  await page.getByLabel('기관 검색').fill('강릉아산병원')
  await page.getByRole('option').first().click()
  const caption = page.getByTestId('emergency-region-caption')
  await expect(caption).toBeVisible()
  await expect(caption).toContainText('강원영동')
  // 권역응급 지정이 없는 기관을 고르면 사라진다
  await page.getByLabel('기관 검색').fill('건양대학교부여병원')
  await page.getByRole('option').first().click()
  await expect(caption).toBeHidden()
})

test('데이터 정보 창에 수록 범위와 권역 결정 근거가 있다', async ({ page }) => {
  await waitForMap(page)
  await page.getByRole('button', { name: '데이터 정보' }).click()
  const dialog = page.getByRole('dialog', { name: '데이터 정보' })
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('강원춘천')
  await expect(dialog).toContainText('세종')
  // 지표를 섞지 말라는 안내와 연도별 총계가 함께 있어야 한다
  await expect(dialog).toContainText("'정원'과 '모집인원'은 다른 지표")
  for (const year of ['2023 상반기', '2024 상반기', '2025 상반기', '2026 하반기', '2027 상반기']) {
    await expect(dialog).toContainText(year)
  }
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
})

test('진료조직 탭에 진료과목과 과목별 전문의 수가 나온다', async ({ page }) => {
  await waitForMap(page)
  await page.getByLabel('기관 검색').fill('서울대학교병원')
  await page.getByRole('option').first().click()
  const panel = page.getByRole('complementary', { name: '기관 상세 정보' })
  await panel.getByRole('tab', { name: '진료조직' }).click()
  await expect(panel.getByRole('heading', { name: /진료과목/ })).toBeVisible()
  await expect(panel.getByRole('row').filter({ hasText: '내과' }).first()).toBeVisible()
  await expect(panel.getByRole('columnheader', { name: '전문의 수' })).toBeVisible()
  // 인력 블록: 재직 전공의 수와 모집 정원을 구별해 적는다
  await expect(panel.getByText('재직 레지던트')).toBeVisible()
  await expect(panel.getByText(/모집 정원과 다른 값/)).toBeVisible()
})

test('수련 탭에 2023~2027년 정원과 2026년 하반기 모집인원이 함께 나온다', async ({ page }) => {
  await waitForMap(page)
  await page.getByLabel('기관 검색').fill('전북대학교병원')
  await page.getByRole('option').first().click()
  const panel = page.getByRole('complementary', { name: '기관 상세 정보' })
  await panel.getByRole('tab', { name: '수련' }).click()
  // 연도별 추이 표가 먼저 나오고, 아래에 시점별 상세가 이어진다
  const trend = panel.getByRole('table').first()
  await expect(trend).toContainText('2023 상반기')
  await expect(trend).toContainText('2026 하반기')
  await expect(trend).toContainText('2027 상반기')
  await expect(panel.getByRole('heading', { name: /2023년 상반기/ })).toBeVisible()
  await expect(panel.getByRole('heading', { name: /2026년 하반기/ })).toBeVisible()
  await expect(panel.getByRole('heading', { name: /2027년 상반기/ })).toBeVisible()
  // 가장 최근 시점(2027 상반기)이 펼쳐져 있고, 그곳은 '정원'이다
  const section2027 = panel.locator('details').filter({ has: page.getByRole('heading', { name: /2027년 상반기/ }) })
  await expect(section2027).toHaveAttribute('open', '')
  await expect(section2027.getByText('인턴 정원')).toBeVisible()
  // 2026 하반기는 '모집인원'으로 적힌다
  const section2026h2 = panel.locator('details').filter({ has: page.getByRole('heading', { name: /2026년 하반기/ }) })
  await section2026h2.getByRole('heading', { name: /2026년 하반기/ }).click()
  await expect(section2026h2.getByText('인턴 모집인원')).toBeVisible()
  // 접힌 2023년 섹션을 펼치면 '정원'으로 적힌다. 다른 해에도 같은 문구가 있으므로 그 섹션 안에서만 본다.
  const section2023 = panel.locator('details').filter({ has: page.getByRole('heading', { name: /2023년 상반기/ }) })
  await expect(section2023).not.toHaveAttribute('open', '')
  await section2023.getByRole('heading', { name: /2023년 상반기/ }).click()
  await expect(section2023).toHaveAttribute('open', '')
  await expect(section2023.getByText('인턴 정원')).toBeVisible()
})

test('공식 주소가 상세 패널에 나온다', async ({ page }) => {
  await waitForMap(page)
  await page.getByLabel('기관 검색').fill('충북대학교병원')
  await page.getByRole('option').first().click()
  const panel = page.getByRole('complementary', { name: '기관 상세 정보' })
  await expect(panel.getByText(/충청북도 청주시 서원구 .*로/)).toBeVisible()
  await expect(panel.getByText('상급종합', { exact: true })).toBeVisible()
})

test('일본을 켜면 일본 기관이 함께 나오고 상세 패널에 일본 정보가 보인다', async ({ page }) => {
  await page.goto('./')
  await openFilters(page)
  await page.getByRole('button', { name: /^일본/ }).click()
  await expect(page.locator('dt', { hasText: /^일본$/ })).toBeVisible({ timeout: 20_000 })
  await page.getByLabel('기관 검색').fill('東京大学医学部附属病院')
  await page.getByRole('option').first().click()
  const panel = page.getByRole('complementary', { name: '기관 상세 정보' })
  await expect(panel.getByRole('heading').first()).toContainText('東京大学医学部附属病院')
  await expect(panel.getByText(/특정기능병원 A/)).toBeVisible()
  // 일본은 수련 탭이 없다
  await expect(panel.getByRole('tab', { name: '수련' })).toHaveCount(0)
  await panel.getByRole('tab', { name: '관련기관' }).click()
  await expect(panel.getByText(/같은 계열/).first()).toBeVisible()
})

test('같은 계열 병원(서울성모 ↔ 여의도성모)으로 이동할 수 있다', async ({ page }) => {
  await page.goto('./')
  await page.getByLabel('기관 검색').fill('서울성모병원')
  await page.getByRole('option').first().click()
  const panel = page.getByRole('complementary', { name: '기관 상세 정보' })
  await panel.getByRole('tab', { name: '관련기관' }).click()
  await panel.getByRole('button', { name: /여의도성모병원/ }).click()
  await expect(panel.getByRole('heading').first()).toContainText('여의도성모병원')
})

test('지도에 북쪽을 되돌리는 나침반 버튼이 있다', async ({ page }) => {
  await page.goto('./')
  await expect(page.getByRole('button', { name: /Reset bearing to north|북쪽/ })).toBeVisible()
})

test('분야 필터에서 치과만 고르면 치과대학·치과병원이 나오고 치과 인력이 보인다', async ({ page }) => {
  await page.goto('/?field=dental&sel=seoul-national-university-dental-hospital')
  await waitForMap(page)
  const panel = page.getByRole('complementary', { name: '기관 상세 정보' })
  await expect(panel.getByRole('heading')).toContainText('서울대학교치과병원')
  await expect(panel.getByText('치과병원', { exact: true }).first()).toBeVisible()
  await panel.getByRole('tab', { name: '진료조직' }).click()
  await expect(panel.getByText('재직 치과 레지던트')).toBeVisible()
  // 관련 기관에서 치의학대학원으로 넘어간다
  await panel.getByRole('tab', { name: '관련기관' }).click()
  await panel.getByRole('button', { name: /서울대학교 치의학대학원/ }).first().click()
  await expect(page).toHaveURL(/sel=seoul-national-university-school-of-dentistry/)
  await panel.getByRole('tab', { name: '개요' }).click()
  await expect(panel.getByText('치의학 정원 내 모집인원', { exact: false })).toBeVisible()
})

test('의과·치과대학이 함께 있는 대학은 하나로 보이고 단과대학 탭으로 오간다', async ({ page }) => {
  await page.goto('/?sel=kyung-hee-university-college-of-medicine')
  await waitForMap(page)
  const panel = page.getByRole('complementary', { name: '기관 상세 정보' })
  await expect(panel.getByRole('heading', { level: 2 })).toHaveText('경희대학교')
  // 같은 캠퍼스라 지도 라벨은 대학 이름 하나다
  await expect(page.locator('[aria-hidden="true"] > span', { hasText: /^경희대학교$/ })).toHaveCount(1)
  await expect(page.locator('[aria-hidden="true"] > span', { hasText: '경희대학교 치과대학' })).toHaveCount(0)
  await panel.getByRole('tablist', { name: '단과대학' }).getByRole('tab', { name: '치과대학' }).click()
  await expect(page).toHaveURL(/sel=kyung-hee-university-college-of-dentistry/)
  await panel.getByRole('tab', { name: '관련기관' }).click()
  for (const name of ['경희대학교 의과대학', '경희대학교병원', '경희대학교치과병원']) {
    await expect(panel.getByRole('button', { name: new RegExp(name) }).first()).toBeVisible()
  }
})

test('웹앱 설치 정보에 사이트 로고가 있다', async ({ page, request }) => {
  await page.goto('/')
  const href = await page.locator('link[rel="manifest"]').getAttribute('href')
  const res = await request.get(href!)
  expect(res.ok()).toBe(true)
  const manifest = await res.json()
  expect(manifest.display).toBe('standalone')
  expect(manifest.icons.some((i: { purpose?: string }) => i.purpose === 'maskable')).toBe(true)
  for (const icon of manifest.icons) expect((await request.get(`/${icon.src}`)).ok()).toBe(true)
  expect((await request.get((await page.locator('link[rel="apple-touch-icon"]').getAttribute('href'))!)).ok()).toBe(true)
})

test('범례 단추와 지도 출처 단추가 겹치지 않는다', async ({ page }) => {
  await waitForMap(page)
  const legend = await page.getByRole('button', { name: /범례 펼치기/ }).boundingBox()
  const attrib = await page.locator('.maplibregl-ctrl-attrib').boundingBox()
  expect(legend && attrib).toBeTruthy()
  const apart = legend!.x + legend!.width <= attrib!.x || attrib!.x + attrib!.width <= legend!.x ||
    legend!.y + legend!.height <= attrib!.y || attrib!.y + attrib!.height <= legend!.y
  expect(apart).toBe(true)
})

test('중국과 미국을 켜면 그 나라 기관이 나오고 상세 정보가 보인다', async ({ page }) => {
  await page.goto('/?country=cn')
  await expect(page.getByRole('button', { name: /^중국 \d/ })).toBeVisible({ timeout: 20_000 })
  await page.getByLabel('기관 검색').fill('四川大学华西医院')
  await page.getByRole('option').first().click()
  const panel = page.getByRole('complementary', { name: '기관 상세 정보' })
  await expect(panel.getByRole('heading').first()).toContainText('四川大学华西医院')
  await expect(panel.getByText(/住培基地/).first()).toBeVisible()

  await page.goto('/?country=us')
  await expect(page.getByRole('button', { name: /^미국 \d/ })).toBeVisible({ timeout: 20_000 })
  await page.getByLabel('기관 검색').fill('Massachusetts General')
  await page.getByRole('option').first().click()
  await expect(panel.getByRole('heading').first()).toContainText('Massachusetts General')
  await expect(panel.getByText('주요 제휴 (Major)')).toBeVisible()
})

test('의료 체계 탭에서 나라별 도식과 설명을 본다', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '의료 체계' }).click()
  await expect(page).toHaveURL(/view=systems/)
  const view = page.getByTestId('systems-view')
  await expect(view.getByRole('heading', { name: '제도 비교표' })).toBeVisible()
  for (const name of ['한국', '일본', '중국', '미국']) {
    await view.getByRole('tab', { name }).click()
    await expect(view.getByRole('heading', { name: '돈의 흐름' })).toBeVisible()
    await expect(view.getByRole('heading', { name: '의사가 되는 경로' })).toBeVisible()
  }
  await view.getByRole('button', { name: '지도에서 미국 보기' }).click()
  await expect(page).toHaveURL(/country=us/)
  await expect(page.getByTestId('map')).toBeVisible()
})

test('대학 학과 탭: 분야 찾기 · 조직도 · 히트맵', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '대학 학과' }).click()
  await expect(page).toHaveURL(/view=univ/)
  const view = page.getByTestId('univ-view')

  // 1. 학과 이름으로 찾으면 대학별 목록이 나온다
  await view.getByLabel('학과 이름으로 찾기').fill('의예')
  await expect(view.getByRole('heading', { name: '고려대학교' })).toBeVisible()
  await expect(view.getByText('의예과').first()).toBeVisible()

  // 2. 조직도에서 대학을 고르면 단과대학이 펼쳐진다
  await view.getByRole('tab', { name: '대학별 조직도' }).click()
  await view.getByRole('tab', { name: '고려대' }).click()
  await expect(view.getByRole('heading', { name: '고려대학교' })).toBeVisible()
  await expect(view.getByText('간호대학')).toBeVisible()
  await expect(page).toHaveURL(/uu=korea/)

  // 3. 히트맵 칸을 누르면 그 대학의 분야 목록으로 간다
  await view.getByRole('tab', { name: '대학 × 계열 히트맵' }).click()
  const heat = view.getByTestId('heatmap')
  await expect(heat.getByRole('rowheader', { name: 'KAIST' })).toBeVisible()
  await heat.getByRole('button', { name: /^고려대 · 의약/ }).click()
  await expect(view.getByRole('tab', { name: '분야에서 대학 찾기' })).toHaveAttribute('aria-selected', 'true')
  await expect(view.getByRole('heading', { name: '의약' })).toBeVisible()
})

test('예전 로마자 ID 링크로 들어오면 새 영문 ID로 바뀌어 열린다', async ({ page }) => {
  await page.goto('/?sel=h-yeonsedaehakgyouigwadaehakgangnamsebeuranseubyeongwon')
  await waitForMap(page)
  const panel = page.getByRole('complementary', { name: '기관 상세 정보' })
  await expect(panel.getByRole('heading').first()).toContainText('강남세브란스')
  await expect(panel.getByTestId('english-name')).toHaveText('Gangnam Severance Hospital')
  await expect(page).toHaveURL(/sel=gangnam-severance-hospital/)
})

test('위탁 운영 관계는 대학과 따로 운영 관계로 보인다', async ({ page }) => {
  await page.goto('/?sel=national-traffic-injury-rehabilitation-hospital')
  await waitForMap(page)
  const panel = page.getByRole('complementary', { name: '기관 상세 정보' })
  await expect(panel.getByRole('heading').first()).toContainText('국립교통재활병원')
  await panel.getByRole('tab', { name: '관련기관' }).click()
  await expect(panel.getByText('운영 관계')).toBeVisible()
  await expect(panel.getByRole('button', { name: /서울대학교병원/ }).first()).toBeVisible()
})

test('수련 탭에서 전국 정원을 보고 전공과·지역으로 좁혀 병원을 연다', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^\d{4} 수련$/ }).click()
  await expect(page).toHaveURL(/view=training/)
  const view = page.getByTestId('training-view')
  const kpis = view.getByTestId('training-kpis')
  await expect(kpis).toContainText('3,374', { timeout: 20_000 })
  await expect(kpis).toContainText('3,289')
  // 전공과를 누르면 위 수치와 아래 도표가 그 전공과로 바뀐다
  await view.getByRole('button', { name: /^소아청소년과/ }).click()
  await expect(page).toHaveURL(/ts=/)
  await expect(kpis).toContainText('소아청소년과 레지던트')
  // 지도에서 시도를 누르면 그 지역만 본다
  await view.locator('path[aria-label^="부산 "]').click()
  await expect(page).toHaveURL(/tr=busan/)
  await expect(kpis).toContainText('전국 대비 부산 비중')
  // 표에서 병원 이름을 누르면 지도 화면에서 그 병원을 연다
  await view.getByRole('table').getByRole('button', { name: '부산대학교병원' }).click()
  await expect(page).not.toHaveURL(/view=training/)
  await expect(page.getByRole('complementary', { name: '기관 상세 정보' })).toBeVisible()
  await expect(page.getByRole('complementary', { name: '기관 상세 정보' }).getByRole('heading').first()).toContainText('부산대학교병원')
})
