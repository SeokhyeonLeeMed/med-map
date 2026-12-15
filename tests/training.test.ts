import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  breakdown,
  byInstitution,
  byRegion,
  bySpecialty,
  byYear,
  capitalShare,
  NATIONAL,
  newItems,
  quotaRows,
  tabYears,
  totals,
} from '../src/lib/training'
import type { Coverage, Dataset } from '../src/types'

const ROOT = join(__dirname, '..')
const read = <T,>(name: string): T => JSON.parse(readFileSync(join(ROOT, 'public', name), 'utf-8')) as T

const data = {
  hospitals: read<Dataset['hospitals']>('data/hospitals.json'),
  schools: read<Dataset['schools']>('data/medical-schools.json'),
  regions: read<Dataset['regions']>('data/regions.json'),
  recruitment: read<{ byInstitution: Dataset['recruitment'] }>('data/residency-recruitment.json').byInstitution,
}
const coverage = read<Coverage>('data/recruitment-coverage.json')
const rows = quotaRows(data)
const official = (year: number, track: string) =>
  coverage.nationalTotals.find((n) => n.year === year && n.term === '상반기' && n.metric === '정원' && n.track.startsWith(track))!.value

describe('2027 수련 탭 집계', () => {
  it('2027년 전국 합계가 공고 원문 총계와 같다(인턴 3,374 · 레지던트 3,289)', () => {
    const t = totals(rows, 2027, NATIONAL)
    expect(t.intern).toBe(3374)
    expect(t.resident).toBe(3289)
    expect(t.intern).toBe(official(2027, '인턴'))
    expect(t.resident).toBe(official(2027, '레지던트'))
  })

  it('탭에서 고르는 해는 2027년부터다', () => {
    expect(tabYears(rows)[0]).toBe(2027)
    expect(tabYears(rows).every((y) => y >= 2027)).toBe(true)
  })

  it('모든 정원 기록이 한 시도에 들어간다', () => {
    expect(rows.filter((r) => r.year === 2027 && !r.macroId)).toHaveLength(0)
  })

  it('시도별 합계를 더하면 전국 합계다(원주충주 기관도 두 번 세지 않는다)', () => {
    for (const metric of ['intern', 'resident', 'total'] as const) {
      const sum = [...byRegion(rows, 2027, metric, null).values()].reduce((a, r) => a + r.quota, 0)
      const t = totals(rows, 2027, NATIONAL)
      expect(sum).toBe(metric === 'intern' ? t.intern : metric === 'resident' ? t.resident : t.intern + t.resident)
    }
  })

  it('전공과별 합계를 더하면 레지던트 합계다', () => {
    const sp = bySpecialty(rows, 2027, null)
    expect(sp.reduce((a, r) => a + r.quota, 0)).toBe(3289)
    expect(sp[0].specialty).toBe('내과')
    // 2026년과 비교할 수 있다
    expect(sp.reduce((a, r) => a + (r.prev ?? 0), 0)).toBe(2827)
  })

  it('기관별 합계를 더하면 전국 합계다', () => {
    const inst = byInstitution(rows, 2027, NATIONAL)
    expect(inst.reduce((a, r) => a + r.intern, 0)).toBe(3374)
    expect(inst.reduce((a, r) => a + r.resident, 0)).toBe(3289)
    expect(inst.reduce((a, r) => a + r.prevResident, 0)).toBe(2827)
    // 2027년에 처음 정원을 받은 병원(전주병원·여수제일병원)
    const fresh = inst.filter((r) => r.isNew).map((r) => r.id)
    expect(fresh).toContain('yeosu-jeil-hospital')
  })

  it('전공과를 고르면 그 전공과 레지던트만 센다', () => {
    const scope = { region: null, specialty: '소아청소년과' }
    const t = totals(rows, 2027, scope)
    expect(t.intern).toBe(0)
    expect(t.resident).toBe(bySpecialty(rows, 2027, null).find((s) => s.specialty === '소아청소년과')!.quota)
  })

  it('정원 구성: 기본 + 별도 − 감원 = 총정원, 사후정원은 따로 센다', () => {
    const [intern, resident] = breakdown(rows, 2027, NATIONAL)
    expect(intern.parts['기본정원'] + intern.parts['별도정원'] - (intern.parts['감원'] ?? 0)).toBe(intern.quota)
    expect(resident.parts['기본정원'] + resident.parts['별도정원'] - (resident.parts['감원'] ?? 0)).toBe(resident.quota)
    expect(resident.parts['사후정원']).toBeGreaterThan(0)
  })

  it('수도권과 그 밖을 더하면 전체다', () => {
    const s = capitalShare(rows, 2027, '레지던트', null)
    expect(s.capital + s.other + s.unknown).toBe(3289)
    expect(s.unknown).toBe(0)
  })

  it('전국 추이는 공고 원문 총계를 쓴다(2023년 인턴 3,255)', () => {
    const ys = byYear(rows, NATIONAL, coverage)
    expect(ys.map((y) => y.year)).toEqual([2023, 2024, 2025, 2026, 2027])
    expect(ys[0].intern).toBe(3255)
    expect(ys.every((y) => y.official)).toBe(true)
  })

  it('2027년 예방의학과는 사후정원으로만 있어 기관 수와 증감에서 따로 다룬다', () => {
    const prev = bySpecialty(rows, 2027, null).find((s) => s.specialty === '예방의학과')!
    expect(prev.quota).toBe(0)
    expect(prev.deferred).toBe(39)
    const t = totals(rows, 2027, NATIONAL)
    expect(t.deferred).toBe(39)
    // 사후정원만 있는 의과대학도 정원이 있는 기관으로 센다
    const snu = byInstitution(rows, 2027, NATIONAL).find((r) => r.id === 'seoul-national-university-college-of-medicine')!
    expect(snu.deferred).toBeGreaterThan(0)
  })

  it('비고에 신규라고 적힌 정원을 모은다', () => {
    const items = newItems(rows, 2027)
    expect(items.length).toBeGreaterThan(0)
    expect(items.every((i) => i.quota > 0)).toBe(true)
  })
})
