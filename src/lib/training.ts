/**
 * 「2027 수련」 탭의 집계.
 *
 * 한국 전공의 정원(대한병원협회 수련환경평가본부 「인턴 및 레지던트 1년차 정원 통보」)을
 * 해·과정·전공과·지역·기관으로 묶는다. 화면은 이 함수들의 결과만 그린다.
 *
 * - '정원'(한 해 배정)만 센다. 하반기 '모집인원'은 다른 지표라 섞지 않는다.
 * - 지역은 기관 소재지의 시군구 코드 앞 두 자리(시도)로 정한다. 원주충주처럼 두 대권역에 걸친
 *   응급의료권역이 있어도 한 기관은 한 시도에만 들어가 두 번 세지 않는다.
 * - 의과대학이 모집 단위인 예방의학과도 포함한다(정원은 대부분 사후정원이라 0).
 */
import type { Coverage, Dataset, RecruitmentRecord } from '../types'

export type Track = '인턴' | '레지던트'

/** 이 해부터 「수련」 탭이 따로 다룬다. 앞선 해는 추이에서만 보인다. */
export const TAB_FIRST_YEAR = 2027

/** 수도권: 서울·인천·경기 */
export const CAPITAL_AREA = new Set(['seoul', 'incheon', 'gyeonggi'])

export interface QuotaRow {
  id: string
  year: number
  track: Track
  /** 레지던트만 */
  specialty: string | null
  quota: number
  /** 공고 원문의 열 그대로: 기본정원·별도정원·감원·사후정원(총정원에 넣지 않음) 등 */
  breakdown: Record<string, number>
  note?: string
  /** 대권역 ID(시도). 소재지를 모르면 null */
  macroId: string | null
}

export interface Scope {
  /** 대권역 ID. null 이면 전국 */
  region: string | null
  /** 전공과. null 이면 전체(이때 인턴도 센다) */
  specialty: string | null
}

export const NATIONAL: Scope = { region: null, specialty: null }

/** 모든 기관의 상반기 정원 기록을 한 줄씩 편다. */
export function quotaRows(data: Pick<Dataset, 'recruitment' | 'hospitals' | 'schools' | 'regions'>): QuotaRow[] {
  const macroBySido = new Map(data.regions.macroRegions.filter((m) => m.sidocd).map((m) => [m.sidocd!, m.id]))
  const sggOf = new Map<string, string | null>()
  for (const h of data.hospitals) if (!h.country || h.country === 'KR') sggOf.set(h.id, h.sgg)
  for (const s of data.schools) if (!s.country || s.country === 'KR') sggOf.set(s.id, s.sgg)

  const out: QuotaRow[] = []
  for (const [id, records] of Object.entries(data.recruitment)) {
    if (!sggOf.has(id)) continue
    const sgg = sggOf.get(id)
    const macroId = sgg ? macroBySido.get(sgg.slice(0, 2)) ?? null : null
    for (const r of records) {
      if (!isQuota(r)) continue
      out.push({
        id,
        year: r.year,
        track: r.track,
        specialty: r.track === '레지던트' ? r.specialty ?? null : null,
        quota: r.quota,
        breakdown: r.quotaBreakdown ?? {},
        note: r.note,
        macroId,
      })
    }
  }
  return out
}

function isQuota(r: RecruitmentRecord): boolean {
  return r.quotaKind === '정원' && r.term === '상반기'
}

export function inScope(r: QuotaRow, s: Scope): boolean {
  if (s.region && r.macroId !== s.region) return false
  if (s.specialty && r.specialty !== s.specialty) return false
  return true
}

/** 자료가 있는 해(오름차순) */
export function quotaYears(rows: QuotaRow[]): number[] {
  return [...new Set(rows.map((r) => r.year))].sort((a, b) => a - b)
}

/** 탭에서 고를 수 있는 해: TAB_FIRST_YEAR 부터 */
export function tabYears(rows: QuotaRow[]): number[] {
  return quotaYears(rows).filter((y) => y >= TAB_FIRST_YEAR)
}

/** 공고 원문에서 괄호로 따로 적은 정원. 총정원에 넣지 않는다(2027년 예방의학과 등). */
export function deferredOf(r: QuotaRow): number {
  return Math.abs(r.breakdown['사후정원'] ?? 0)
}

export interface Totals {
  intern: number
  resident: number
  /** 사후정원(총정원 밖) 합계 */
  deferred: number
  /** 인턴 또는 레지던트 정원(사후정원 포함)이 1명 이상인 기관 */
  institutions: number
  internInstitutions: number
  residentInstitutions: number
}

export function totals(rows: QuotaRow[], year: number, scope: Scope): Totals {
  const t: Totals = { intern: 0, resident: 0, deferred: 0, institutions: 0, internInstitutions: 0, residentInstitutions: 0 }
  const any = new Set<string>()
  const intern = new Set<string>()
  const resident = new Set<string>()
  for (const r of rows) {
    if (r.year !== year || !inScope(r, scope)) continue
    if (r.track === '인턴') {
      t.intern += r.quota
      if (r.quota > 0) intern.add(r.id)
    } else {
      t.resident += r.quota
      if (r.quota > 0) resident.add(r.id)
    }
    t.deferred += deferredOf(r)
    if (r.quota > 0 || deferredOf(r) > 0) any.add(r.id)
  }
  t.institutions = any.size
  t.internInstitutions = intern.size
  t.residentInstitutions = resident.size
  return t
}

export interface YearPoint {
  year: number
  intern: number
  resident: number
  /** 공고 원문 총계를 썼는지(전국일 때) */
  official: boolean
}

/**
 * 해마다의 인턴·레지던트 정원.
 *
 * 전국이면 공고 원문 총계(coverage)를 쓴다. 기록은 지금 운영하지 않는 병원(2023년 2곳)을 빼고 있어
 * 그해 합계가 원문보다 작기 때문이다. 지역·전공과를 고르면 기록을 더한다.
 */
export function byYear(rows: QuotaRow[], scope: Scope, coverage?: Pick<Coverage, 'nationalTotals'> | null): YearPoint[] {
  const national = !scope.region && !scope.specialty
  return quotaYears(rows).map((year) => {
    const t = totals(rows, year, scope)
    if (national && coverage) {
      const off = (track: string) =>
        coverage.nationalTotals.find(
          (n) => n.year === year && n.term === '상반기' && n.metric === '정원' && n.track.startsWith(track),
        )?.value
      const i = off('인턴')
      const r = off('레지던트')
      if (i != null && r != null) return { year, intern: i, resident: r, official: true }
    }
    return { year, intern: t.intern, resident: t.resident, official: false }
  })
}

export interface SpecialtyRow {
  specialty: string
  quota: number
  prev: number | null
  institutions: number
  /** 그해 사후정원(총정원 밖) */
  deferred: number
}

/** 레지던트 1년차 전공과별 정원. 큰 순서. 앞 해 자료가 없으면 prev 는 null */
export function bySpecialty(rows: QuotaRow[], year: number, region: string | null): SpecialtyRow[] {
  const cur = new Map<string, { q: number; d: number; ids: Set<string> }>()
  const prev = new Map<string, number>()
  const hasPrev = rows.some((r) => r.year === year - 1)
  for (const r of rows) {
    if (r.track !== '레지던트' || !r.specialty) continue
    if (region && r.macroId !== region) continue
    if (r.year === year) {
      const c = cur.get(r.specialty) ?? { q: 0, d: 0, ids: new Set<string>() }
      c.q += r.quota
      c.d += deferredOf(r)
      if (r.quota > 0) c.ids.add(r.id)
      cur.set(r.specialty, c)
    } else if (r.year === year - 1) {
      prev.set(r.specialty, (prev.get(r.specialty) ?? 0) + r.quota)
    }
  }
  return [...cur.entries()]
    .map(([specialty, c]) => ({
      specialty,
      quota: c.q,
      prev: hasPrev ? prev.get(specialty) ?? 0 : null,
      institutions: c.ids.size,
      deferred: c.d,
    }))
    .sort((a, b) => b.quota - a.quota || a.specialty.localeCompare(b.specialty, 'ko'))
}

export type Metric = 'intern' | 'resident' | 'total'

function metricOf(r: QuotaRow, metric: Metric): number {
  if (metric === 'intern') return r.track === '인턴' ? r.quota : 0
  if (metric === 'resident') return r.track === '레지던트' ? r.quota : 0
  return r.quota
}

export interface RegionRow {
  id: string
  quota: number
  prev: number
  institutions: number
}

/** 대권역(시도)별 합계. 전공과를 고르면 그 전공과 레지던트만 센다 */
export function byRegion(rows: QuotaRow[], year: number, metric: Metric, specialty: string | null): Map<string, RegionRow> {
  const out = new Map<string, RegionRow & { ids: Set<string> }>()
  for (const r of rows) {
    if (!r.macroId || (r.year !== year && r.year !== year - 1)) continue
    if (specialty && r.specialty !== specialty) continue
    const v = metricOf(r, metric)
    const row = out.get(r.macroId) ?? { id: r.macroId, quota: 0, prev: 0, institutions: 0, ids: new Set<string>() }
    if (r.year === year) {
      row.quota += v
      if (v > 0) row.ids.add(r.id)
    } else row.prev += v
    out.set(r.macroId, row)
  }
  for (const row of out.values()) row.institutions = row.ids.size
  return out
}

export interface InstitutionRow {
  id: string
  macroId: string | null
  intern: number
  resident: number
  total: number
  prevIntern: number
  prevResident: number
  prevTotal: number
  /** 그해 사후정원(총정원 밖). 정원이 0 이어도 이것만 있는 의과대학이 있다 */
  deferred: number
  /** 앞 해 정원 기록이 전혀 없던 기관 */
  isNew: boolean
}

/** 기관별 정원. 전공과를 고르면 레지던트는 그 전공과만, 인턴은 0 으로 센다 */
export function byInstitution(rows: QuotaRow[], year: number, scope: Scope): InstitutionRow[] {
  const out = new Map<string, InstitutionRow>()
  const seenPrev = new Set<string>()
  for (const r of rows) {
    if (r.year === year - 1) seenPrev.add(r.id)
    if ((r.year !== year && r.year !== year - 1) || !inScope(r, scope)) continue
    const row =
      out.get(r.id) ??
      { id: r.id, macroId: r.macroId, intern: 0, resident: 0, total: 0, prevIntern: 0, prevResident: 0, prevTotal: 0, deferred: 0, isNew: false }
    const cur = r.year === year
    if (cur) row.deferred += deferredOf(r)
    if (r.track === '인턴') {
      if (cur) row.intern += r.quota
      else row.prevIntern += r.quota
    } else if (cur) row.resident += r.quota
    else row.prevResident += r.quota
    out.set(r.id, row)
  }
  const hasPrevYear = seenPrev.size > 0
  return [...out.values()]
    .map((row) => ({
      ...row,
      total: row.intern + row.resident,
      prevTotal: row.prevIntern + row.prevResident,
      isNew: hasPrevYear && !seenPrev.has(row.id),
    }))
    .filter((row) => row.total > 0 || row.prevTotal > 0)
}

export interface BreakdownTotals {
  track: Track
  quota: number
  /** 공고 원문 열 이름 → 합계. 감원은 양수로 적고 총정원에서 뺀다 */
  parts: Record<string, number>
}

export function breakdown(rows: QuotaRow[], year: number, scope: Scope): BreakdownTotals[] {
  const tracks: Track[] = scope.specialty ? ['레지던트'] : ['인턴', '레지던트']
  return tracks.map((track) => {
    const parts: Record<string, number> = {}
    let quota = 0
    for (const r of rows) {
      if (r.year !== year || r.track !== track || !inScope(r, scope)) continue
      quota += r.quota
      for (const [k, v] of Object.entries(r.breakdown)) parts[k] = (parts[k] ?? 0) + Math.abs(v)
    }
    return { track, quota, parts }
  })
}

export interface NewItem {
  id: string
  track: Track
  specialty: string | null
  quota: number
}

/** 공고 원문 비고에 '신규'라고 적힌 정원(정원 0 인 줄은 뺀다) */
export function newItems(rows: QuotaRow[], year: number): NewItem[] {
  return rows
    .filter((r) => r.year === year && r.quota > 0 && /신규/.test(r.note ?? ''))
    .map((r) => ({ id: r.id, track: r.track, specialty: r.specialty, quota: r.quota }))
}

export interface CapitalShare {
  capital: number
  other: number
  unknown: number
}

/** 수도권(서울·인천·경기)과 그 밖의 정원 */
export function capitalShare(rows: QuotaRow[], year: number, track: Track, specialty: string | null): CapitalShare {
  const s: CapitalShare = { capital: 0, other: 0, unknown: 0 }
  for (const r of rows) {
    if (r.year !== year || r.track !== track) continue
    if (specialty && r.specialty !== specialty) continue
    if (!r.macroId) s.unknown += r.quota
    else if (CAPITAL_AREA.has(r.macroId)) s.capital += r.quota
    else s.other += r.quota
  }
  return s
}

/** 화면 표기: 부호 붙은 증감 */
export function signed(n: number): string {
  if (n === 0) return '0'
  return (n > 0 ? '+' : '−') + Math.abs(n).toLocaleString('ko-KR')
}

/** 증감률(%) — 앞 해가 0 이면 null */
export function pct(cur: number, prev: number): number | null {
  if (!prev) return null
  return ((cur - prev) / prev) * 100
}

/** 첫 화면에 받는 전국 총계(coverage)만으로 가장 최근 정원 해를 안다. 탭 이름에 쓴다. */
export function latestQuotaYear(coverage: Pick<Coverage, 'nationalTotals'> | null): number {
  const years = (coverage?.nationalTotals ?? [])
    .filter((n) => n.metric === '정원' && n.term === '상반기')
    .map((n) => n.year)
  return Math.max(TAB_FIRST_YEAR, ...years)
}
