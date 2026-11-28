import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { classLabel, codeMatches, groupOf, LEVELS, matchesQuery, type UnivData } from '../src/lib/univ'
import { parseUrl, serializeUrl } from '../src/store'

const data = JSON.parse(readFileSync(join(__dirname, '..', 'public', 'data', 'univ-departments.json'), 'utf-8')) as UnivData

describe('대학 학과 자료', () => {
  it('사용자가 고른 21개 대학이 순서대로 있고, 모두 학부와 일반대학원 학과가 있다', () => {
    expect(data.universities.map((u) => u.name)).toEqual([
      '서울대학교', '고려대학교', '연세대학교', '한국과학기술원', '포항공과대학교', '서강대학교', '성균관대학교',
      '한양대학교', '이화여자대학교', '울산과학기술원', '광주과학기술원', '대구경북과학기술원', '중앙대학교', '경희대학교',
      '한국외국어대학교', '서울시립대학교', '경북대학교', '부산대학교', '건국대학교', '동국대학교', '홍익대학교',
    ])
    for (const u of data.universities) {
      const mine = data.depts.filter((d) => d.u === u.id)
      expect(mine.some((d) => d.level === 'U'), `${u.name} 학부`).toBe(true)
      expect(mine.some((d) => d.level === 'G'), `${u.name} 일반대학원`).toBe(true)
    }
  })

  it('21개 대학 모두 SVG 로고가 있고 비트맵이 섞이지 않았다', () => {
    for (const u of data.universities) {
      expect(u.logo).toBe(`logos/univ/${u.id}.svg`)
      const svg = readFileSync(join(__dirname, '..', 'public', u.logo), 'utf-8')
      expect(svg).toContain('<svg')
      expect(svg).not.toContain('<image')
    }
  })

  it('폐과·소속학과 없음 행이 없고, 과정·코드가 올바르다', () => {
    for (const d of data.depts) {
      expect(d.status).not.toBe('폐과')
      expect(d.name.startsWith('기타(소속학과없음)')).toBe(false)
      expect(LEVELS).toContain(d.level)
      expect(d.code).toMatch(/^[A-F]\d{5}$/)
      expect(data.classes[d.code], d.code).toBeTruthy()
      expect(data.classes[d.code.slice(0, 3)], d.code).toBeTruthy()
      if (d.level !== 'U') expect(d.unit).toMatch(/대학원|\)$/)
    }
  })

  it('모든 중계열이 정확히 한 계열 묶음에 든다', () => {
    const mids = data.groups.flatMap((g) => g.mids)
    expect(new Set(mids).size).toBe(mids.length)
    for (const d of data.depts) expect(mids).toContain(d.code.slice(0, 3))
  })

  it('분교(세종·미래·ERICA·글로컬·WISE) 학과는 싣지 않는다', () => {
    expect(data.depts.some((d) => 'campus' in d)).toBe(false)
    // 분교에만 있는 학과가 본교 이름으로 섞여 들어오지 않았는지: 고려대 세종 과학기술대학, 연세대 미래 RC융합대학
    expect(data.depts.some((d) => d.u === 'korea' && d.college === '과학기술대학')).toBe(false)
    expect(data.depts.some((d) => d.u === 'yonsei' && d.college === 'RC융합대학')).toBe(false)
  })

  it('고려대 의예과는 의약 계열, 간호학과는 의약 > 간호', () => {
    const ko = data.depts.filter((d) => d.u === 'korea' && d.level === 'U')
    const med = ko.find((d) => d.name === '의예과')!
    expect(groupOf(data, med.code.slice(0, 3))).toBe('med')
    expect(med.quota).toBeGreaterThan(0)
    const nurse = ko.find((d) => d.name === '간호학과')!
    expect(codeMatches(data, nurse.code, 'g:med')).toBe(true)
    expect(classLabel(data, nurse.code.slice(0, 3))).toBe('간호')
  })

  it('학과 이름 찾기는 띄어쓰기·가운뎃점을 무시한다', () => {
    const d = data.depts.find((x) => x.name === '화공생명공학과')!
    expect(matchesQuery(d, '화공 생명')).toBe(true)
    expect(matchesQuery(d, '기계')).toBe(false)
  })
})

describe('대학 학과 화면 URL', () => {
  it('view=univ 를 읽고 쓴다', () => {
    expect(parseUrl('?view=univ').view).toBe('univ')
    const { filters } = parseUrl('')
    expect(serializeUrl(filters, null, 'univ')).toBe('?view=univ')
  })
})
