import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  applyFilters,
  COUNTRIES,
  hospitalTraits,
  institutionCountry,
  regionCountry,
  traitCountry,
  TRAITS_BY_COUNTRY,
} from '../src/lib/domain'
import { COMPARISON, HEALTH_SYSTEMS } from '../src/lib/healthSystems'
import type { CountryFile } from '../src/lib/japan'
import { ASIA_BOUNDS, JAPAN_BOUNDS, KOREA_BOUNDS, BOTH_BOUNDS, scopeFor, WORLD_BOUNDS } from '../src/lib/mapStyle'
import { parseUrl, serializeUrl } from '../src/store'
import type { Dataset, Filters, Regions } from '../src/types'

const ROOT = join(__dirname, '..')
const read = <T,>(name: string): T => JSON.parse(readFileSync(join(ROOT, 'public', 'data', name), 'utf-8')) as T
const us = read<CountryFile>('us.json')
const cn = read<CountryFile>('cn.json')
const kr = read<Regions>('regions.json')

const ALL: Filters = { countries: ['US', 'CN'], disciplines: ['medical', 'dental'], subRegions: [], kinds: ['hospital', 'medicalSchool'], traits: [], query: '' }
const data = {
  hospitals: [...us.hospitals, ...cn.hospitals],
  schools: [...us.schools, ...cn.schools],
  relations: [...us.relations, ...cn.relations],
  networks: [...us.networks, ...cn.networks],
  regions: { meta: {}, macroRegions: [...us.regions.macroRegions, ...cn.regions.macroRegions], subRegions: [...us.regions.subRegions, ...cn.regions.subRegions] },
  trainingUnits: [], trainingIndex: {}, recruitment: {}, sources: [],
} as unknown as Dataset
const ctx = { trainedIds: new Set<string>(), searchIndex: [] }

describe('지도 범위', () => {
  it('고른 나라에 따라 한국 → 일본 → 동아시아 → 아시아 → 세계로 넓어진다', () => {
    expect(scopeFor(['KR']).bounds).toBe(KOREA_BOUNDS)
    expect(scopeFor(['JP']).bounds).toBe(JAPAN_BOUNDS)
    expect(scopeFor(['KR', 'JP']).bounds).toBe(BOTH_BOUNDS)
    expect(scopeFor(['CN']).bounds).toBe(ASIA_BOUNDS)
    expect(scopeFor(['KR', 'CN']).bounds).toBe(ASIA_BOUNDS)
    expect(scopeFor(['US']).bounds).toBe(WORLD_BOUNDS)
    expect(scopeFor(['KR', 'JP', 'CN', 'US']).bounds).toBe(WORLD_BOUNDS)
  })

  it('중국은 한중일, 미국은 한미중일까지 행정구역을 그리고 나머지는 국경선만 그린다', () => {
    expect(scopeFor(['CN']).detail).toEqual(['KR', 'JP', 'CN'])
    expect(scopeFor(['US']).detail).toEqual(['KR', 'JP', 'CN', 'US'])
    expect(scopeFor(['CN']).world).toBe(true)
    expect(scopeFor(['KR']).world).toBe(false)
  })
})

describe('미국 데이터', () => {
  it('LCME 명부의 MD 165곳과 DO·치과대학이 모두 위치를 갖는다', () => {
    expect(us.schools.filter((s) => s.schoolKind === 'MD')).toHaveLength(165)
    expect(us.schools.filter((s) => s.schoolKind === 'DO').length).toBeGreaterThanOrEqual(40)
    expect(us.schools.filter((s) => s.discipline === 'dental').length).toBeGreaterThanOrEqual(70)
    expect([...us.schools, ...us.hospitals].every((x) => x.coord.lat != null && x.subRegionId)).toBe(true)
  })

  it('병원은 CMS 주요 제휴 병원이고 분류가 미국 분류다', () => {
    expect(us.hospitals.length).toBeGreaterThanOrEqual(490)
    for (const h of us.hospitals) {
      expect(hospitalTraits(h, new Set()).every((t) => traitCountry(t) === 'US')).toBe(true)
    }
  })
})

describe('중국 데이터', () => {
  it('본토 31개 성급 지역만 싣고 대학과 수련기지 병원이 있다', () => {
    const names = cn.regions.macroRegions.map((m) => m.name)
    expect(names.length).toBeLessThanOrEqual(31)
    expect(names.some((n) => /台湾|香港|澳门/.test(n))).toBe(false)
    expect(new Set(cn.schools.map((s) => s.universityName)).size).toBeGreaterThanOrEqual(200)
    expect(cn.hospitals.length).toBeGreaterThanOrEqual(500)
  })

  it('중의 수련기지는 싣지 않는다', () => {
    expect(cn.hospitals.some((h) => /中医|中西医/.test(h.officialName))).toBe(false)
  })

  it('대표 대학병원이 그 대학과 이어진다', () => {
    const h = cn.hospitals.find((x) => x.officialName === '四川大学华西医院')
    expect(h?.universityRelations.some((r) => r.universityName === '四川大学')).toBe(true)
  })
})

describe('나라 구분', () => {
  it('한국 권역 cn-cheonan 을 중국으로 잘못 보지 않는다', () => {
    expect(kr.subRegions.some((s) => s.id === 'cn-cheonan')).toBe(true)
    for (const r of [...kr.macroRegions, ...kr.subRegions]) expect(regionCountry(r.id)).toBe('KR')
    for (const r of cn.regions.subRegions) expect(regionCountry(r.id)).toBe('CN')
    for (const r of us.regions.subRegions) expect(regionCountry(r.id)).toBe('US')
  })

  it('기관 링크로 들어오면 그 나라를 켠다', () => {
    expect(institutionCountry(us.hospitals[0].id)).toBe('US')
    expect(institutionCountry(cn.hospitals[0].id)).toBe('CN')
    expect(parseUrl(`?sel=${cn.schools[0].id}`).filters.countries).toContain('CN')
    expect(parseUrl(`?sel=${us.schools[0].id}`).filters.countries).toContain('US')
  })

  it('나라·화면 상태가 URL 로 오간다', () => {
    const url = serializeUrl({ ...ALL, countries: ['KR', 'US', 'CN'] }, null, 'systems')
    const back = parseUrl(url)
    expect(back.view).toBe('systems')
    expect([...back.filters.countries].sort()).toEqual(['CN', 'KR', 'US'])
  })

  it('분류와 지역 필터는 나라별로 걸린다', () => {
    const f: Filters = { ...ALL, traits: ['usChildren'] }
    const out = applyFilters(data, f, ctx)
    expect(out.filter((x) => x.country === 'CN')).toHaveLength(cn.hospitals.length + cn.schools.length)
    expect(out.filter((x) => x.country === 'US').every((x) => x.type === 'hospital')).toBe(true)
    const region = us.regions.subRegions[0].id
    const byRegion = applyFilters(data, { ...ALL, subRegions: [region] }, ctx)
    expect(byRegion.filter((x) => x.country === 'US').every((x) => x.subRegionId === region)).toBe(true)
    expect(byRegion.filter((x) => x.country === 'CN').length).toBe(cn.hospitals.length + cn.schools.length)
  })

  it('나라마다 병원 분류가 있다', () => {
    for (const c of COUNTRIES) expect(TRAITS_BY_COUNTRY[c].length).toBeGreaterThan(0)
  })
})

describe('의료 체계 설명', () => {
  it('네 나라 모두 경로·재원·전달 체계·출처를 갖는다', () => {
    expect(HEALTH_SYSTEMS.map((s) => s.code)).toEqual(COUNTRIES)
    for (const s of HEALTH_SYSTEMS) {
      expect(s.tracks.length).toBeGreaterThan(0)
      expect(s.funding.payers.length).toBeGreaterThan(0)
      expect(s.tiers.length).toBeGreaterThanOrEqual(3)
      expect(s.sources.length).toBeGreaterThan(0)
    }
  })

  it('경로의 관문은 그 경로의 기간 안에 있고 면허 관문이 하나 있다', () => {
    for (const s of HEALTH_SYSTEMS) {
      for (const t of s.tracks) {
        const span = t.stages.reduce((a, x) => a + x.years, 0)
        expect(t.gates.every((g) => g.at >= 0 && g.at <= span)).toBe(true)
        expect(t.gates.filter((g) => g.license)).toHaveLength(1)
      }
    }
  })

  it('비교표의 모든 칸이 채워져 있다', () => {
    for (const row of COMPARISON) for (const c of COUNTRIES) expect(row.values[c]).toBeTruthy()
  })
})
