import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Coord } from '../types'
import { regionCountry } from '../lib/domain'
import {
  breakdown,
  byInstitution,
  byRegion,
  bySpecialty,
  byYear,
  capitalShare,
  newItems,
  pct,
  quotaRows,
  signed,
  tabYears,
  totals,
  type InstitutionRow,
  type Metric,
  type Scope,
  type Track,
} from '../lib/training'
import { TRAINING_URL_KEYS, assetUrl, useStore } from '../store'

// 도표 색(tailwind.config.js 의 resident·intern·up·down 과 같다). 바탕 대비·색약 구별을 검사한 짝이다.
const C = {
  resident: '#0b7a5a',
  residentSoft: '#8cc9b2',
  intern: '#c2710c',
  internSoft: '#ecc48f',
  up: '#c4402f',
  down: '#2a62a8',
  grid: '#e4e8e4',
  axis: '#cdd4cf',
  mute: '#94a19b',
  past: '#c9d3ce',
  land: '#e9eeeb',
  ink: '#14211d',
  inkSoft: '#3b4a45',
}
/** 시도 단계 구분도: 한 색(초록)의 밝기 5단계. 값이 클수록 짙다. */
const RAMP = ['#d7ece2', '#a6d4bf', '#68b394', '#2b8a69', '#0b5e45']

const TRACK_LABEL: Record<Track, string> = { 인턴: '인턴', 레지던트: '레지던트 1년차' }
const METRIC_LABEL: Record<Metric, string> = { total: '합계', intern: '인턴', resident: '레지던트' }
/** 지도에 이름을 적을 만큼 넓은 시도. 좁은 광역시는 오른쪽 목록과 말풍선으로 읽는다. */
const LABELED = new Set(['gyeonggi', 'gangwon', 'chungbuk', 'chungnam', 'jeonbuk', 'jeonnam-gwangju', 'gyeongbuk', 'gyeongnam', 'jeju', 'seoul'])

const fmt = (n: number) => n.toLocaleString('ko-KR')
/** 원자료 이름의 괄호 안쪽 공백('병원( 재단)')만 정리한다 */
const tidy = (name: string) => name.replace(/\(\s+/g, '(').replace(/\s+\)/g, ')')

interface KrSvg {
  viewBox: [number, number, number, number]
  projection: { lon0: number; lat0: number; kx: number; scale: number; pad: number }
  inset: { x: number; y: number; w: number; h: number; label: string } | null
  features: Array<{ id: string; name: string; d: string; label: [number, number] }>
}

interface Place {
  name: string
  sggName: string | null
  coord: Coord
  school: boolean
}

// ---------------------------------------------------------------- URL

function readUrl() {
  const p = new URLSearchParams(window.location.search)
  return { year: Number(p.get('ty')) || null, region: p.get('tr'), specialty: p.get('ts') }
}

function writeUrl(values: Record<(typeof TRAINING_URL_KEYS)[number], string>) {
  const p = new URLSearchParams(window.location.search)
  for (const k of TRAINING_URL_KEYS) {
    if (values[k]) p.set(k, values[k])
    else p.delete(k)
  }
  const s = p.toString()
  window.history.replaceState(null, '', `${window.location.pathname}${s ? `?${s}` : ''}`)
}

// ---------------------------------------------------------------- 말풍선

interface TipData {
  x: number
  y: number
  title: string
  rows: Array<{ label: string; value: string; color?: string }>
  note?: string
}

function Tooltip({ tip }: { tip: TipData | null }) {
  if (!tip) return null
  const left = Math.min(tip.x + 14, window.innerWidth - 240)
  const top = Math.min(tip.y + 14, window.innerHeight - 40 - tip.rows.length * 20)
  return (
    <div
      role="tooltip"
      className="pointer-events-none fixed z-50 min-w-[160px] max-w-[240px] rounded border border-line-strong bg-paper-raised px-3 py-2 text-xs shadow-panel"
      style={{ left, top }}
    >
      <p className="font-semibold text-ink">{tip.title}</p>
      <dl className="mt-1 space-y-0.5">
        {tip.rows.map((r) => (
          <div key={r.label} className="flex items-center gap-2">
            {r.color && <span className="h-0.5 w-3 shrink-0" style={{ background: r.color }} aria-hidden="true" />}
            <dt className="text-ink-mute">{r.label}</dt>
            <dd className="ml-auto pl-3 font-semibold tabular-nums text-ink">{r.value}</dd>
          </div>
        ))}
      </dl>
      {tip.note && <p className="mt-1 text-2xs leading-snug text-ink-faint">{tip.note}</p>}
    </div>
  )
}

/** 요소의 실제 폭. SVG 글자 크기가 화면 폭에 따라 커지고 작아지지 않게 픽셀 단위로 그린다. */
function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null)
  const [w, setW] = useState(0)
  useEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  return [ref, w]
}

// ---------------------------------------------------------------- 화면

export function TrainingView() {
  const data = useStore((s) => s.data)!
  const coverage = useStore((s) => s.coverage)
  const recruitmentState = useStore((s) => s.recruitmentState)
  const loadRecruitment = useStore((s) => s.loadRecruitment)
  const setView = useStore((s) => s.setView)
  const select = useStore((s) => s.select)
  const init = useMemo(readUrl, [])
  const [region, setRegion] = useState<string | null>(init.region)
  const [specialty, setSpecialty] = useState<string | null>(init.specialty)
  const [yearPick, setYearPick] = useState<number | null>(init.year)
  const [tip, setTip] = useState<TipData | null>(null)
  const [geo, setGeo] = useState<KrSvg | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void loadRecruitment()
  }, [loadRecruitment])

  useEffect(() => {
    let alive = true
    fetch(assetUrl('geo/kr_svg.json'))
      .then((r) => (r.ok ? (r.json() as Promise<KrSvg>) : null))
      .then((g) => alive && g && setGeo(g))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  const rows = useMemo(() => (recruitmentState === 'ready' ? quotaRows(data) : []), [data, recruitmentState])
  const years = useMemo(() => tabYears(rows), [rows])
  const year = yearPick && years.includes(yearPick) ? yearPick : years[years.length - 1]
  const scope: Scope = useMemo(() => ({ region, specialty }), [region, specialty])

  useEffect(() => {
    if (!year) return
    writeUrl({ ty: year === years[years.length - 1] ? '' : String(year), tr: region ?? '', ts: specialty ?? '' })
  }, [year, years, region, specialty])

  const places = useMemo(() => {
    const m = new Map<string, Place>()
    for (const h of data.hospitals)
      if (!h.country || h.country === 'KR') m.set(h.id, { name: tidy(h.commonName || h.officialName), sggName: h.sggName ?? null, coord: h.coord, school: false })
    for (const s of data.schools)
      if (!s.country || s.country === 'KR') m.set(s.id, { name: s.officialName, sggName: s.sggName, coord: s.coord, school: true })
    return m
  }, [data])
  const macros = useMemo(() => data.regions.macroRegions.filter((m) => regionCountry(m.id) === 'KR'), [data])
  const macroName = useMemo(() => new Map(macros.map((m) => [m.id, m.name])), [macros])

  const openOnMap = (id: string) => {
    setView('map')
    select(id, true, true)
  }

  if (recruitmentState === 'error') {
    return (
      <Shell scrollRef={scrollRef}>
        <p className="py-16 text-center text-sm text-alert">정원 자료를 불러오지 못했습니다. 잠시 뒤 새로고침해 주세요.</p>
      </Shell>
    )
  }
  if (!year) {
    return (
      <Shell scrollRef={scrollRef}>
        <p className="py-16 text-center text-sm text-ink-mute">정원 자료를 불러오는 중입니다…</p>
      </Shell>
    )
  }

  const prevYear = year - 1
  const specialties = bySpecialty(rows, year, null).filter((s) => s.quota > 0 || (s.prev ?? 0) > 0)
  const source = data.sources.find((s) => s.id === `src-kha-quota-${year}`)
  const filtered = !!(region || specialty)

  return (
    <Shell scrollRef={scrollRef}>
      <header className="pt-6">
        <p className="text-xs font-medium text-ink-mute">한국 · 전공의 정원</p>
        <h2 className="mt-1 text-[22px] font-bold tracking-tight text-ink sm:text-2xl">{year}년도 인턴 · 레지던트 1년차 정원</h2>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-soft">
          {source ? (
            <>
              대한병원협회 수련환경평가본부가 {source.publishedOn ? `${source.publishedOn}에 ` : ''}공지한 「{year}년도 인턴 및 레지던트 1년차 정원 통보」를
            </>
          ) : (
            <>대한병원협회 수련환경평가본부의 {year}년도 정원 통보를 </>
          )}{' '}
          병원 · 전공과 · 지역별로 정리했습니다. {year}년 3월에 수련을 시작하는 배정 인원이며, 실제 지원 · 합격 · 임용 인원과는 다릅니다.
        </p>
      </header>

      {/* 고르면 아래 모든 도표·표가 함께 바뀐다 */}
      <div className="sticky top-0 z-10 -mx-4 mt-5 border-y border-line bg-paper-raised/95 px-4 py-2 backdrop-blur">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {years.length > 1 && (
            <Picker label="해" value={String(year)} onChange={(v) => setYearPick(Number(v))} options={years.map((y) => ({ value: String(y), label: `${y}년` }))} />
          )}
          <Picker
            label="지역"
            value={region ?? ''}
            onChange={(v) => setRegion(v || null)}
            options={[{ value: '', label: '전국' }, ...macros.map((m) => ({ value: m.id, label: m.officialName }))]}
          />
          <Picker
            label="전공과"
            value={specialty ?? ''}
            onChange={(v) => setSpecialty(v || null)}
            options={[{ value: '', label: '전체 (인턴 포함)' }, ...specialties.map((s) => ({ value: s.specialty, label: s.specialty }))]}
          />
          {filtered && (
            <button
              onClick={() => {
                setRegion(null)
                setSpecialty(null)
              }}
              className="text-xs text-ink-mute underline underline-offset-2 hover:text-ink"
            >
              전국 · 전체로
            </button>
          )}
          <p className="ml-auto hidden text-2xs text-ink-faint md:block">증감은 {prevYear}년 정원과 비교</p>
        </div>
      </div>

      <Kpis rows={rows} year={year} scope={scope} macroName={macroName} />

      <Section
        title="연도별 정원"
        hint={`해마다 3월에 시작하는 수련의 정원입니다. ${year}년 막대를 진하게 칠했습니다. 두 도표는 같은 눈금입니다.`}
      >
        <TrendPanels rows={rows} scope={scope} year={year} coverage={coverage} setTip={setTip} />
      </Section>

      <div className="grid gap-x-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <Section
          title={`전공과별 레지던트 1년차 정원${region ? ` · ${macroName.get(region)}` : ''}`}
          hint={`막대는 ${year}년, 가는 세로선은 ${prevYear}년 정원입니다. 전공과를 누르면 아래 지도와 표가 그 전공과로 바뀝니다.`}
        >
          <SpecialtyBars
            rows={rows}
            year={year}
            region={region}
            selected={specialty}
            onPick={(s) => setSpecialty(s === specialty ? null : s)}
            setTip={setTip}
          />
        </Section>
        <div>
          <Section title="정원 구성" hint="공고 원문의 열을 그대로 더했습니다.">
            <Composition rows={rows} year={year} scope={scope} />
          </Section>
          <Section title="수도권과 그 밖" hint="수도권은 서울 · 인천 · 경기입니다.">
            <CapitalBars rows={rows} year={year} specialty={specialty} />
          </Section>
        </div>
      </div>

      <Section
        title={`지역별 분포${specialty ? ` · ${specialty}` : ''}`}
        hint="시도를 누르면 그 지역만 봅니다. 시도는 병원 소재지로 정했고, 두 권역에 걸친 원주·충주 일대 병원도 한 곳에만 셉니다."
      >
        <RegionPanel
          rows={rows}
          year={year}
          specialty={specialty}
          region={region}
          onPick={(r) => setRegion(r === region ? null : r)}
          geo={geo}
          places={places}
          macroName={macroName}
          setTip={setTip}
        />
      </Section>

      <Section
        title={`${prevYear}년보다 많이 바뀐 곳`}
        hint={specialty ? `${specialty} 레지던트 정원의 증감입니다.` : '인턴과 레지던트 정원을 더한 증감입니다.'}
      >
        <Movers rows={rows} year={year} scope={scope} places={places} onOpen={openOnMap} setTip={setTip} />
      </Section>

      <Section title="병원별 정원" hint="병원 이름을 누르면 지도에서 그 병원을 엽니다. 열 제목을 누르면 정렬합니다.">
        <InstitutionTable rows={rows} year={year} scope={scope} places={places} macroName={macroName} onOpen={openOnMap} />
      </Section>

      <Section title={`${year}년에 새로 생기거나 없어진 정원`}>
        <Changes rows={rows} year={year} scope={scope} places={places} onOpen={openOnMap} />
      </Section>

      <footer className="mt-8 border-t border-line py-6 text-2xs leading-relaxed text-ink-mute">
        <p>
          출처:{' '}
          {source ? (
            <a href={source.url} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-ink">
              {source.title}
            </a>
          ) : (
            '대한병원협회 수련환경평가본부 정원 통보'
          )}
          {source?.publishedOn && ` (${source.publishedOn})`}. 앞선 해는 같은 게시판의 해마다 정원 통보입니다.
        </p>
        <p className="mt-1">
          정원은 한 해에 배정된 인원이고, 하반기 모집인원(결원 보충 모집)과는 다른 지표라 여기에 넣지 않았습니다. 전국 연도별 합계는 공고 원문 총계를 쓰고,
          지역·전공과를 고르면 병원별 기록을 더합니다(2023년 인턴은 지금 운영하지 않는 두 병원 10명이 빠집니다).
        </p>
      </footer>

      <Tooltip tip={tip} />
    </Shell>
  )
}

function Shell({ children, scrollRef }: { children: ReactNode; scrollRef: React.RefObject<HTMLDivElement | null> }) {
  return (
    <div ref={scrollRef} className="h-full overflow-y-auto bg-paper-raised" data-testid="training-view">
      <div className="mx-auto max-w-6xl px-4 pb-10">{children}</div>
    </div>
  )
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="border-t border-line pt-5 pb-7 first:border-t-0">
      <h3 className="text-base font-semibold tracking-tight text-ink">{title}</h3>
      {hint && <p className="mt-0.5 text-xs leading-relaxed text-ink-mute">{hint}</p>}
      <div className="mt-4">{children}</div>
    </section>
  )
}

function Picker({
  label,
  value,
  onChange,
  options,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  options: Array<{ value: string; label: string }>
}) {
  return (
    <label className="flex items-center gap-2 text-xs text-ink-mute">
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={
          'h-8 rounded border bg-white pl-2 pr-7 text-[13px] text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15 ' +
          (value ? 'border-brand/60 font-medium' : 'border-line-strong')
        }
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  )
}

/** 증감: 화살표 + 부호 + 숫자. 색만으로 방향을 알리지 않는다. 글자는 본문 색, 화살표만 색을 입힌다. */
function Delta({
  cur,
  prev,
  unit = '',
  showPct,
  zero,
}: {
  cur: number
  prev: number | null
  unit?: string
  showPct?: boolean
  /** 증감이 없을 때 쓸 말. 없으면 0 */
  zero?: string
}) {
  if (prev == null) return <span className="text-ink-faint">—</span>
  const d = cur - prev
  if (d === 0 && zero) return <span className="text-ink-mute">{zero}</span>
  const p = pct(cur, prev)
  return (
    <span className="inline-flex items-baseline gap-1 tabular-nums text-ink-soft">
      {d !== 0 && (
        <span aria-hidden="true" className="text-[10px]" style={{ color: d > 0 ? C.up : C.down }}>
          {d > 0 ? '▲' : '▼'}
        </span>
      )}
      <span>
        {signed(d)}
        {unit}
      </span>
      {showPct && p != null && d !== 0 && <span className="text-ink-faint">({p > 0 ? '+' : ''}{p.toFixed(1)}%)</span>}
    </span>
  )
}

// ---------------------------------------------------------------- 요약 수치

function Kpis({ rows, year, scope, macroName }: { rows: ReturnType<typeof quotaRows>; year: number; scope: Scope; macroName: Map<string, string> }) {
  const t = totals(rows, year, scope)
  const p = totals(rows, year - 1, scope)
  const nat = totals(rows, year, { region: null, specialty: scope.specialty })
  const natPrev = totals(rows, year - 1, { region: null, specialty: scope.specialty })
  const sum = (x: typeof t) => x.intern + x.resident
  let shareLabel: string
  let share: number
  let sharePrev: number
  if (scope.region) {
    shareLabel = `전국 대비 ${macroName.get(scope.region)} 비중`
    share = sum(nat) ? (sum(t) / sum(nat)) * 100 : 0
    sharePrev = sum(natPrev) ? (sum(p) / sum(natPrev)) * 100 : 0
  } else {
    shareLabel = '수도권 비중'
    const tr: Track[] = scope.specialty ? ['레지던트'] : ['인턴', '레지던트']
    const of = (y: number) => {
      let cap = 0
      let all = 0
      for (const k of tr) {
        const c = capitalShare(rows, y, k, scope.specialty)
        cap += c.capital
        all += c.capital + c.other + c.unknown
      }
      return all ? (cap / all) * 100 : 0
    }
    share = of(year)
    sharePrev = of(year - 1)
  }
  const dp = share - sharePrev

  return (
    <dl className="grid grid-cols-2 border-b border-line lg:grid-cols-4" data-testid="training-kpis">
      <Tile label="인턴 정원" color={C.intern}>
        {scope.specialty ? (
          <>
            <Value text="—" />
            <Sub>인턴은 전공과 구분이 없습니다</Sub>
          </>
        ) : (
          <>
            <Value text={fmt(t.intern)} unit="명" />
            <Sub>
              <Delta cur={t.intern} prev={p.intern} showPct zero="변동 없음" /> · {fmt(t.internInstitutions)}개 병원
            </Sub>
          </>
        )}
      </Tile>
      <Tile label={scope.specialty ? `${scope.specialty} 레지던트 1년차` : '레지던트 1년차 정원'} color={C.resident}>
        <Value text={fmt(t.resident)} unit="명" />
        <Sub>
          <Delta cur={t.resident} prev={p.resident} showPct zero="변동 없음" /> · {fmt(t.residentInstitutions)}곳
          {t.deferred > 0 && <> · 사후정원 {fmt(t.deferred)}명 별도</>}
        </Sub>
      </Tile>
      <Tile label="정원이 있는 기관">
        <Value text={fmt(t.institutions)} unit="곳" />
        <Sub>
          <Delta cur={t.institutions} prev={p.institutions} unit="곳" zero="변동 없음" /> · 예방의학과 의과대학 포함
        </Sub>
      </Tile>
      <Tile label={shareLabel}>
        <Value text={share.toFixed(1)} unit="%" />
        <Sub>
          <span className="inline-flex items-baseline gap-1 tabular-nums text-ink-soft">
            {Math.abs(dp) >= 0.05 && (
              <span aria-hidden="true" className="text-[10px]" style={{ color: dp > 0 ? C.up : C.down }}>
                {dp > 0 ? '▲' : '▼'}
              </span>
            )}
            {dp >= 0 ? '+' : '−'}
            {Math.abs(dp).toFixed(1)}%p
          </span>{' '}
          · {scope.specialty ? '레지던트 기준' : '인턴+레지던트'}
        </Sub>
      </Tile>
    </dl>
  )
}

function Tile({ label, color, children }: { label: string; color?: string; children: ReactNode }) {
  return (
    <div className="border-line py-4 pr-4 max-lg:[&:nth-child(2n)]:border-l max-lg:[&:nth-child(2n)]:pl-4 max-lg:[&:nth-child(n+3)]:border-t lg:border-l lg:pl-5 lg:first:border-l-0 lg:first:pl-0">
      <dt className="flex items-center gap-1.5 text-xs text-ink-mute">
        {color && <span className="h-2 w-2 shrink-0 rounded-[2px]" style={{ background: color }} aria-hidden="true" />}
        {label}
      </dt>
      {children}
    </div>
  )
}

function Value({ text, unit }: { text: string; unit?: string }) {
  return (
    <dd className="mt-1 text-[28px] font-bold leading-none tracking-tight text-ink">
      {text}
      {unit && <span className="ml-0.5 text-base font-semibold text-ink-soft">{unit}</span>}
    </dd>
  )
}

function Sub({ children }: { children: ReactNode }) {
  return <dd className="mt-1.5 text-xs leading-snug text-ink-mute">{children}</dd>
}

// ---------------------------------------------------------------- 연도별 정원 (작은 막대 두 판)

function TrendPanels({
  rows,
  scope,
  year,
  coverage,
  setTip,
}: {
  rows: ReturnType<typeof quotaRows>
  scope: Scope
  year: number
  coverage: ReturnType<typeof useStore.getState>['coverage']
  setTip: (t: TipData | null) => void
}) {
  const points = byYear(rows, scope, coverage)
  const tracks: Track[] = scope.specialty ? ['레지던트'] : ['인턴', '레지던트']
  // 두 판은 같은 눈금을 쓴다. 높이를 바로 견줄 수 있다.
  const max = Math.max(1, ...points.flatMap((p) => tracks.map((t) => (t === '인턴' ? p.intern : p.resident))))
  return (
    <div className={'grid gap-x-10 gap-y-6 ' + (tracks.length > 1 ? 'md:grid-cols-2' : 'max-w-xl')}>
      {tracks.map((t) => (
        <YearColumns
          key={t}
          track={t}
          points={points.map((p) => ({ year: p.year, value: t === '인턴' ? p.intern : p.resident }))}
          year={year}
          max={max}
          setTip={setTip}
        />
      ))}
    </div>
  )
}

function niceStep(max: number): number {
  const raw = max / 4
  const mag = 10 ** Math.floor(Math.log10(raw))
  const n = raw / mag
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag
}

function YearColumns({
  track,
  points,
  year,
  max,
  setTip,
}: {
  track: Track
  points: Array<{ year: number; value: number }>
  year: number
  max: number
  setTip: (t: TipData | null) => void
}) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const color = track === '인턴' ? C.intern : C.resident
  const H = 190
  const top = 22
  const bottom = 24
  const left = 40
  const plotH = H - top - bottom
  const step = niceStep(max)
  const yMax = Math.ceil(max / step) * step
  const ticks = Array.from({ length: Math.round(yMax / step) + 1 }, (_, i) => i * step)
  const w = Math.max(width, 260)
  const band = (w - left) / points.length
  const barW = Math.min(36, band * 0.56)
  const y = (v: number) => top + plotH - (v / yMax) * plotH

  return (
    <figure>
      <figcaption className="mb-1 flex items-center gap-1.5 text-[13px] font-semibold text-ink">
        <span className="h-2.5 w-2.5 rounded-[2px]" style={{ background: color }} aria-hidden="true" />
        {TRACK_LABEL[track]}
      </figcaption>
      <div ref={ref} className="w-full">
        {width > 0 && (
          <svg width={w} height={H} role="img" aria-label={`${TRACK_LABEL[track]} 연도별 정원: ${points.map((p) => `${p.year}년 ${fmt(p.value)}명`).join(', ')}`}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={left} x2={w} y1={y(t)} y2={y(t)} stroke={t === 0 ? C.axis : C.grid} strokeWidth={1} />
                <text x={left - 6} y={y(t)} dy="0.32em" textAnchor="end" fontSize={10.5} fill={C.mute} className="tabular-nums">
                  {fmt(t)}
                </text>
              </g>
            ))}
            {points.map((p, i) => {
              const cx = left + band * i + band / 2
              const h = Math.max(0, y(0) - y(p.value))
              const cur = p.year === year
              const prev = points[i - 1]
              const r = Math.min(4, barW / 2, h)
              return (
                <g
                  key={p.year}
                  onPointerMove={(e) =>
                    setTip({
                      x: e.clientX,
                      y: e.clientY,
                      title: `${p.year}년 ${TRACK_LABEL[track]}`,
                      rows: [
                        { label: '정원', value: `${fmt(p.value)}명`, color },
                        ...(prev ? [{ label: `${prev.year}년보다`, value: `${signed(p.value - prev.value)}명` }] : []),
                      ],
                    })
                  }
                  onPointerLeave={() => setTip(null)}
                >
                  <rect x={cx - band / 2} y={top} width={band} height={plotH} fill="transparent" />
                  <path
                    d={`M${cx - barW / 2},${y(0)}V${y(0) - h + r}Q${cx - barW / 2},${y(0) - h} ${cx - barW / 2 + r},${y(0) - h}H${cx + barW / 2 - r}Q${cx + barW / 2},${y(0) - h} ${cx + barW / 2},${y(0) - h + r}V${y(0)}Z`}
                    fill={cur ? color : track === '인턴' ? C.internSoft : C.residentSoft}
                  />
                  <text
                    x={cx}
                    y={y(p.value) - 6}
                    textAnchor="middle"
                    fontSize={cur ? 12 : 11}
                    fontWeight={cur ? 700 : 500}
                    fill={cur ? C.ink : C.inkSoft}
                    className="tabular-nums"
                  >
                    {fmt(p.value)}
                  </text>
                  <text x={cx} y={H - 7} textAnchor="middle" fontSize={11} fill={cur ? C.ink : C.mute} fontWeight={cur ? 600 : 400}>
                    {p.year}
                  </text>
                </g>
              )
            })}
          </svg>
        )}
      </div>
    </figure>
  )
}

// ---------------------------------------------------------------- 전공과별

function SpecialtyBars({
  rows,
  year,
  region,
  selected,
  onPick,
  setTip,
}: {
  rows: ReturnType<typeof quotaRows>
  year: number
  region: string | null
  selected: string | null
  onPick: (s: string) => void
  setTip: (t: TipData | null) => void
}) {
  const all = bySpecialty(rows, year, region)
  const shown = all.filter((s) => s.quota > 0 || (s.prev ?? 0) > 0)
  const zero = all.filter((s) => s.quota === 0 && !(s.prev ?? 0))
  const max = Math.max(1, ...shown.map((s) => Math.max(s.quota, s.prev ?? 0)))
  return (
    <div>
      <div className="mb-2 flex items-center gap-4 text-2xs text-ink-mute" aria-hidden="true">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-3 rounded-[2px]" style={{ background: C.resident }} />
          {year}년
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-0.5" style={{ background: C.ink }} />
          {year - 1}년
        </span>
        <span className="ml-auto">{year - 1}년 대비</span>
      </div>
      <ul className="space-y-px" role="list">
        {shown.map((s) => {
          const on = selected === s.specialty
          const dim = selected != null && !on
          const w = (s.quota / max) * 100
          const pw = s.prev != null ? (s.prev / max) * 100 : null
          return (
            <li key={s.specialty}>
              <button
                onClick={() => onPick(s.specialty)}
                aria-pressed={on}
                onPointerMove={(e) =>
                  setTip({
                    x: e.clientX,
                    y: e.clientY,
                    title: s.specialty,
                    rows: [
                      { label: `${year}년`, value: `${fmt(s.quota)}명`, color: C.resident },
                      ...(s.prev != null ? [{ label: `${year - 1}년`, value: `${fmt(s.prev)}명`, color: C.ink }] : []),
                      ...(s.deferred > 0 ? [{ label: '사후정원(총정원 밖)', value: `${fmt(s.deferred)}명` }] : []),
                      { label: '정원 있는 기관', value: `${fmt(s.institutions)}곳` },
                    ],
                  })
                }
                onPointerLeave={() => setTip(null)}
                className={
                  'grid w-full grid-cols-[6.5rem_minmax(0,1fr)_3rem_4.25rem] items-center gap-x-2 rounded-sm px-1 py-[3px] text-left transition-colors hover:bg-paper-sunk focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand sm:grid-cols-[8rem_minmax(0,1fr)_3.25rem_4.5rem] ' +
                  (on ? 'bg-brand-tint' : '')
                }
              >
                <span className={'truncate text-[13px] ' + (on ? 'font-semibold text-ink' : dim ? 'text-ink-mute' : 'text-ink-soft')}>
                  {s.specialty}
                  {s.deferred > 0 && <sup className="ml-0.5 text-[10px] font-normal text-ink-faint">*</sup>}
                </span>
                <span className="relative h-4">
                  <span
                    className="absolute inset-y-0.5 left-0 rounded-r-[3px] transition-opacity"
                    style={{ width: `${w}%`, background: C.resident, opacity: dim ? 0.3 : 1 }}
                  />
                  {pw != null && (
                    <span className="absolute -inset-y-0 w-0.5" style={{ left: `calc(${pw}% - 1px)`, background: C.ink, opacity: dim ? 0.3 : 0.85 }} />
                  )}
                </span>
                <span className={'text-right text-[13px] tabular-nums ' + (on ? 'font-bold text-ink' : 'font-semibold text-ink-soft')}>{fmt(s.quota)}</span>
                <span className="text-right text-xs">
                  <Delta cur={s.quota} prev={s.prev} />
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      {shown
        .filter((x) => x.deferred > 0)
        .map((x) => (
          <p key={x.specialty} className="mt-2 text-2xs leading-relaxed text-ink-mute">
            * {x.specialty}: {year}년 공고는 {fmt(x.deferred)}명{x.quota > 0 ? '을 사후정원' : '을 모두 사후정원'}(괄호 숫자)으로 적어 총정원에 넣지 않았습니다.
            {x.prev ? ` ${year - 1}년에는 ${fmt(x.prev)}명이 총정원에 들어 있어, 줄어든 것처럼 보입니다.` : ''}
          </p>
        ))}
      {zero.length > 0 && <p className="mt-1 text-2xs text-ink-faint">정원 0명: {zero.map((z) => z.specialty).join(' · ')}</p>}
    </div>
  )
}

// ---------------------------------------------------------------- 정원 구성

function Composition({ rows, year, scope }: { rows: ReturnType<typeof quotaRows>; year: number; scope: Scope }) {
  const items = breakdown(rows, year, scope)
  return (
    <div className="space-y-5">
      {items.map((b) => {
        const base = b.parts['기본정원'] ?? 0
        const extra = b.parts['별도정원'] ?? 0
        const cut = b.parts['감원'] ?? 0
        const deferred = b.parts['사후정원'] ?? 0
        const whole = base + extra
        const color = b.track === '인턴' ? C.intern : C.resident
        const soft = b.track === '인턴' ? C.internSoft : C.residentSoft
        const parts = [
          { key: '기본정원', v: base, fill: color, text: '#ffffff' },
          { key: '별도정원', v: extra, fill: soft, text: C.ink },
        ].filter((p) => p.v > 0)
        return (
          <div key={b.track}>
            <div className="mb-1.5 flex items-baseline justify-between gap-2">
              <span className="text-[13px] font-medium text-ink">{TRACK_LABEL[b.track]}</span>
              <span className="text-[13px] font-semibold tabular-nums text-ink">{fmt(b.quota)}명</span>
            </div>
            {whole > 0 ? (
              <div
                className="flex h-7 gap-[2px]"
                role="img"
                aria-label={`${TRACK_LABEL[b.track]} 정원 구성: ${parts.map((p) => `${p.key} ${fmt(p.v)}명`).join(', ')}${cut ? `, 감원 ${cut}명` : ''}`}
              >
                {parts.map((p) => {
                  const share = (p.v / whole) * 100
                  return (
                    <div
                      key={p.key}
                      className="flex items-center overflow-visible rounded px-2 text-[11px] font-semibold tabular-nums"
                      style={{ width: `${share}%`, background: p.fill, color: p.text, minWidth: 4 }}
                      title={`${p.key} ${fmt(p.v)}명 (${share.toFixed(1)}%)`}
                    >
                      {share >= 14 && `${share.toFixed(0)}%`}
                    </div>
                  )
                })}
              </div>
            ) : (
              <p className="text-2xs text-ink-faint">구성 자료 없음</p>
            )}
            <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-2xs text-ink-mute">
              {parts.map((p) => (
                <li key={p.key} className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-[2px]" style={{ background: p.fill }} aria-hidden="true" />
                  {p.key} <span className="tabular-nums text-ink-soft">{fmt(p.v)}</span>
                </li>
              ))}
              {cut > 0 && (
                <li>
                  감원 <span className="tabular-nums text-ink-soft">−{fmt(cut)}</span>
                </li>
              )}
              {deferred > 0 && (
                <li>
                  사후정원 <span className="tabular-nums text-ink-soft">{fmt(deferred)}</span> (총정원 밖)
                </li>
              )}
            </ul>
          </div>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------- 수도권 비중

function CapitalBars({ rows, year, specialty }: { rows: ReturnType<typeof quotaRows>; year: number; specialty: string | null }) {
  const tracks: Track[] = specialty ? ['레지던트'] : ['인턴', '레지던트']
  return (
    <div className="space-y-3">
      {tracks.map((t) => (
        <div key={t}>
          <p className="mb-1 text-[13px] font-medium text-ink">{TRACK_LABEL[t]}</p>
          {[year - 1, year].map((y) => {
            const s = capitalShare(rows, y, t, specialty)
            const all = s.capital + s.other + s.unknown
            const cp = all ? (s.capital / all) * 100 : 0
            return (
              <div key={y} className="grid grid-cols-[2.75rem_minmax(0,1fr)_7.5rem] items-center gap-2 py-0.5 text-2xs">
                <span className={y === year ? 'font-semibold text-ink' : 'text-ink-mute'}>{y}</span>
                <div className="flex h-2 gap-[2px]" role="img" aria-label={`${y}년 수도권 ${cp.toFixed(1)}%, 그 밖 ${(100 - cp).toFixed(1)}%`}>
                  <span className="rounded-l-full" style={{ width: `${cp}%`, background: y === year ? C.inkSoft : C.past }} />
                  <span className="flex-1 rounded-r-full" style={{ background: y === year ? '#b9c4bf' : '#e6ebe8' }} />
                </div>
                <span className="text-right tabular-nums text-ink-soft">
                  수도권 {cp.toFixed(1)}% · {fmt(s.capital)}
                </span>
              </div>
            )
          })}
        </div>
      ))}
      <p className="flex items-center gap-3 text-2xs text-ink-mute" aria-hidden="true">
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-3 rounded-[2px]" style={{ background: C.inkSoft }} />
          수도권
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-3 rounded-[2px]" style={{ background: '#b9c4bf' }} />
          그 밖
        </span>
      </p>
    </div>
  )
}

// ---------------------------------------------------------------- 지역별

function RegionPanel({
  rows,
  year,
  specialty,
  region,
  onPick,
  geo,
  places,
  macroName,
  setTip,
}: {
  rows: ReturnType<typeof quotaRows>
  year: number
  specialty: string | null
  region: string | null
  onPick: (r: string) => void
  geo: KrSvg | null
  places: Map<string, Place>
  macroName: Map<string, string>
  setTip: (t: TipData | null) => void
}) {
  const [metricPick, setMetric] = useState<Metric>('total')
  const [mode, setMode] = useState<'region' | 'hospital'>('region')
  const metric: Metric = specialty ? 'resident' : metricPick
  const regions = byRegion(rows, year, metric, specialty)
  const list = [...regions.values()].sort((a, b) => b.quota - a.quota)
  const max = Math.max(1, ...list.map((r) => r.quota))
  const nationalSum = list.reduce((a, r) => a + r.quota, 0)

  // 5단계 분위 구간(16개 시도를 고르게 나눈다). 서울에 몰린 분포에서도 단계가 고루 쓰인다.
  const sorted = list.map((r) => r.quota).sort((a, b) => a - b)
  const cuts = [0.2, 0.4, 0.6, 0.8].map((q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0)
  const classOf = (v: number) => cuts.filter((c) => v > c).length
  const legend = RAMP.map((color, i) => {
    const lo = i === 0 ? 0 : cuts[i - 1] + 1
    const hi = i < cuts.length ? cuts[i] : sorted[sorted.length - 1] ?? 0
    return { color, lo, hi }
  }).filter((l) => l.hi >= l.lo)

  const inst = useMemo(
    () => byInstitution(rows, year, { region: null, specialty }).map((r) => ({ ...r, value: metric === 'intern' ? r.intern : metric === 'resident' ? r.resident : r.total })),
    [rows, year, specialty, metric],
  )
  const metricWord = specialty ? `${specialty} 레지던트` : metric === 'total' ? '인턴+레지던트' : METRIC_LABEL[metric]

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2">
        <Segmented
          label="보기"
          value={mode}
          onChange={(v) => setMode(v as typeof mode)}
          options={[
            { value: 'region', label: '시도별 합계' },
            { value: 'hospital', label: '병원별' },
          ]}
        />
        <Segmented
          label="정원"
          value={metric}
          onChange={(v) => setMetric(v as Metric)}
          disabled={!!specialty}
          options={(['total', 'intern', 'resident'] as Metric[]).map((m) => ({ value: m, label: METRIC_LABEL[m] }))}
        />
      </div>
      <div className="grid items-start gap-x-10 gap-y-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="mx-auto w-full max-w-[440px]">
          {geo ? (
            <KoreaMap
              geo={geo}
              mode={mode}
              regions={regions}
              classOf={classOf}
              region={region}
              onPick={onPick}
              inst={inst}
              places={places}
              macroName={macroName}
              year={year}
              metricWord={metricWord}
              setTip={setTip}
            />
          ) : (
            <div className="grid aspect-[6/7] place-items-center text-xs text-ink-faint">지도를 불러오는 중…</div>
          )}
          {mode === 'region' ? (
            <div className="mt-2 flex flex-wrap items-center gap-x-1 gap-y-1 text-2xs text-ink-mute" aria-label="색 구간">
              {legend.map((l) => (
                <span key={l.color} className="inline-flex items-center gap-1 pr-2">
                  <span className="h-2.5 w-4 rounded-[2px]" style={{ background: l.color }} aria-hidden="true" />
                  <span className="tabular-nums">{l.lo === l.hi ? fmt(l.hi) : `${fmt(l.lo)}–${fmt(l.hi)}`}</span>
                </span>
              ))}
              <span className="text-ink-faint">명</span>
            </div>
          ) : (
            <p className="mt-2 text-2xs text-ink-mute">원의 넓이가 병원의 {metricWord} 정원에 비례합니다. 겹친 곳은 지도에서 확대해 보세요.</p>
          )}
        </div>

        <div>
          <div className="mb-1 grid grid-cols-[4.5rem_minmax(0,1fr)_3.5rem_4rem] gap-x-2 px-1 text-2xs text-ink-faint">
            <span>시도</span>
            <span>{metricWord}</span>
            <span className="text-right">정원</span>
            <span className="text-right">{year - 1}년 대비</span>
          </div>
          <ul className="space-y-px">
            {list.map((r) => {
              const on = region === r.id
              const dim = region != null && !on
              return (
                <li key={r.id}>
                  <button
                    onClick={() => onPick(r.id)}
                    aria-pressed={on}
                    className={
                      'grid w-full grid-cols-[4.5rem_minmax(0,1fr)_3.5rem_4rem] items-center gap-x-2 rounded-sm px-1 py-[3px] text-left transition-colors hover:bg-paper-sunk focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand ' +
                      (on ? 'bg-brand-tint' : '')
                    }
                  >
                    <span className={'truncate text-[13px] ' + (on ? 'font-semibold text-ink' : dim ? 'text-ink-mute' : 'text-ink-soft')}>
                      {macroName.get(r.id)}
                    </span>
                    <span className="h-2 rounded-r-[3px]" style={{ width: `${(r.quota / max) * 100}%`, minWidth: r.quota ? 2 : 0, background: RAMP[classOf(r.quota)], opacity: dim ? 0.35 : 1 }} />
                    <span className="text-right text-[13px] font-semibold tabular-nums text-ink-soft">{fmt(r.quota)}</span>
                    <span className="text-right text-xs">
                      <Delta cur={r.quota} prev={r.prev} />
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
          <p className="mt-2 px-1 text-2xs text-ink-faint">
            전국 {fmt(nationalSum)}명 · 서울 비중 {nationalSum ? (((regions.get('seoul')?.quota ?? 0) / nationalSum) * 100).toFixed(1) : 0}%
          </p>
        </div>
      </div>
    </div>
  )
}

function Segmented({
  label,
  value,
  onChange,
  options,
  disabled,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  options: Array<{ value: string; label: string }>
  disabled?: boolean
}) {
  return (
    <div className="flex items-center gap-2 text-xs text-ink-mute">
      <span>{label}</span>
      <div className={'flex rounded border border-line-strong ' + (disabled ? 'opacity-50' : '')} role="radiogroup" aria-label={label}>
        {options.map((o, i) => (
          <button
            key={o.value}
            role="radio"
            aria-checked={value === o.value}
            disabled={disabled}
            onClick={() => onChange(o.value)}
            className={
              'h-7 px-2.5 text-xs transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand ' +
              (i > 0 ? 'border-l border-line-strong ' : '') +
              (value === o.value ? 'bg-ink font-semibold text-white' : 'bg-white text-ink-soft hover:bg-paper-sunk')
            }
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}

function KoreaMap({
  geo,
  mode,
  regions,
  classOf,
  region,
  onPick,
  inst,
  places,
  macroName,
  year,
  metricWord,
  setTip,
}: {
  geo: KrSvg
  mode: 'region' | 'hospital'
  regions: Map<string, { quota: number; prev: number; institutions: number }>
  classOf: (v: number) => number
  region: string | null
  onPick: (r: string) => void
  inst: Array<InstitutionRow & { value: number }>
  places: Map<string, Place>
  macroName: Map<string, string>
  year: number
  metricWord: string
  setTip: (t: TipData | null) => void
}) {
  const [vx, vy, vw, vh] = geo.viewBox
  const pr = geo.projection
  const project = (c: Coord): [number, number] | null =>
    c.lat == null || c.lon == null ? null : [pr.pad + (c.lon - pr.lon0) * pr.kx * pr.scale, pr.pad + (pr.lat0 - c.lat) * pr.scale]
  const maxV = Math.max(1, ...inst.map((i) => i.value))
  const rOf = (v: number) => Math.sqrt(v / maxV) * 22
  const dots = inst
    .filter((i) => i.value > 0)
    .map((i) => ({ ...i, xy: project(places.get(i.id)!.coord) }))
    .filter((i) => i.xy)
    .sort((a, b) => b.value - a.value)

  const regionTip = (e: React.PointerEvent, id: string) => {
    const r = regions.get(id)
    setTip({
      x: e.clientX,
      y: e.clientY,
      title: macroName.get(id) ?? id,
      rows: [
        { label: `${year}년 ${metricWord}`, value: `${fmt(r?.quota ?? 0)}명` },
        { label: `${year - 1}년`, value: `${fmt(r?.prev ?? 0)}명` },
        { label: '정원 있는 기관', value: `${fmt(r?.institutions ?? 0)}곳` },
      ],
    })
  }

  return (
    <svg viewBox={`${vx} ${vy} ${vw} ${vh}`} className="h-auto w-full" role="group" aria-label={`시도별 ${metricWord} 정원 지도`}>
      {geo.features.map((f) => {
        const r = regions.get(f.id)
        const on = region === f.id
        const fill = mode === 'region' ? RAMP[classOf(r?.quota ?? 0)] : C.land
        return (
          <path
            key={f.id}
            d={f.d}
            fill={fill}
            stroke="#ffffff"
            strokeWidth={1.2}
            strokeLinejoin="round"
            opacity={region && !on && mode === 'region' ? 0.45 : 1}
            role="button"
            tabIndex={0}
            aria-pressed={on}
            aria-label={`${macroName.get(f.id)} ${fmt(r?.quota ?? 0)}명`}
            onClick={() => onPick(f.id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                onPick(f.id)
              }
            }}
            onPointerMove={(e) => mode === 'region' && regionTip(e, f.id)}
            onPointerLeave={() => setTip(null)}
            className="cursor-pointer outline-none transition-opacity hover:opacity-80 focus-visible:opacity-80"
          />
        )
      })}
      {/* 고른 시도는 굵은 테두리로 */}
      {region && (
        <path d={geo.features.find((f) => f.id === region)?.d} fill="none" stroke={C.ink} strokeWidth={2} strokeLinejoin="round" pointerEvents="none" />
      )}
      {geo.inset && (
        <g pointerEvents="none">
          <rect x={geo.inset.x} y={geo.inset.y} width={geo.inset.w} height={geo.inset.h} fill="none" stroke={C.axis} strokeWidth={1} />
          <text x={geo.inset.x + geo.inset.w / 2} y={geo.inset.y + geo.inset.h + 13} textAnchor="middle" fontSize={11} fill={C.mute}>
            {geo.inset.label}
          </text>
        </g>
      )}
      {mode === 'region' &&
        geo.features
          .filter((f) => LABELED.has(f.id))
          .map((f) => {
            const dark = classOf(regions.get(f.id)?.quota ?? 0) >= 3
            return (
              <text
                key={f.id}
                x={f.id === 'seoul' ? f.label[0] - 34 : f.label[0]}
                y={f.id === 'seoul' ? f.label[1] - 16 : f.label[1]}
                textAnchor="middle"
                fontSize={13}
                fontWeight={600}
                fill={f.id === 'seoul' ? C.ink : dark ? '#ffffff' : C.ink}
                pointerEvents="none"
                style={f.id === 'seoul' ? { paintOrder: 'stroke', stroke: '#ffffff', strokeWidth: 3 } : undefined}
              >
                {f.name}
              </text>
            )
          })}
      {mode === 'hospital' &&
        dots.map((d) => (
          <circle
            key={d.id}
            cx={d.xy![0]}
            cy={d.xy![1]}
            r={Math.max(2.5, rOf(d.value))}
            fill={C.resident}
            fillOpacity={region && d.macroId !== region ? 0.15 : 0.55}
            stroke="#ffffff"
            strokeWidth={1}
            onPointerMove={(e) =>
              setTip({
                x: e.clientX,
                y: e.clientY,
                title: places.get(d.id)!.name,
                rows: [
                  { label: `${year}년 ${metricWord}`, value: `${fmt(d.value)}명` },
                  { label: '인턴 · 레지던트', value: `${fmt(d.intern)} · ${fmt(d.resident)}` },
                ],
                note: places.get(d.id)!.sggName ?? undefined,
              })
            }
            onPointerLeave={() => setTip(null)}
          />
        ))}
    </svg>
  )
}

// ---------------------------------------------------------------- 많이 바뀐 곳

function Movers({
  rows,
  year,
  scope,
  places,
  onOpen,
  setTip,
}: {
  rows: ReturnType<typeof quotaRows>
  year: number
  scope: Scope
  places: Map<string, Place>
  onOpen: (id: string) => void
  setTip: (t: TipData | null) => void
}) {
  const list = byInstitution(rows, year, scope).map((r) => ({ ...r, d: r.total - r.prevTotal }))
  const up = list.filter((r) => r.d > 0).sort((a, b) => b.d - a.d).slice(0, 8)
  const down = list.filter((r) => r.d < 0).sort((a, b) => a.d - b.d).slice(0, 8)
  const max = Math.max(1, ...[...up, ...down].map((r) => Math.abs(r.d)))
  if (!up.length && !down.length) return <p className="text-sm text-ink-mute">달라진 곳이 없습니다.</p>

  const Row = ({ r }: { r: (typeof list)[number] }) => {
    const p = places.get(r.id)!
    const w = (Math.abs(r.d) / max) * 100
    return (
      <li>
        <button
          onClick={() => onOpen(r.id)}
          onPointerMove={(e) =>
            setTip({
              x: e.clientX,
              y: e.clientY,
              title: p.name,
              rows: [
                { label: `${year}년`, value: `${fmt(r.total)}명` },
                { label: `${year - 1}년`, value: `${fmt(r.prevTotal)}명` },
                ...(scope.specialty ? [] : [{ label: '인턴 · 레지던트', value: `${signed(r.intern - r.prevIntern)} · ${signed(r.resident - r.prevResident)}` }]),
              ],
              note: r.isNew ? `${year}년에 처음 정원을 받았습니다` : undefined,
            })
          }
          onPointerLeave={() => setTip(null)}
          className="grid w-full grid-cols-[minmax(0,11rem)_minmax(0,1fr)_3rem] items-center gap-x-2 rounded-sm px-1 py-[3px] text-left hover:bg-paper-sunk focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_3rem]"
        >
          <span className="truncate text-[13px] text-ink-soft">
            {p.name}
            {r.isNew && <span className="ml-1 text-2xs text-ink-faint">새로</span>}
          </span>
          <span className="relative h-3">
            <span className="absolute inset-y-0 left-0 rounded-r-[3px]" style={{ width: `${w}%`, background: r.d > 0 ? C.up : C.down }} />
          </span>
          <span className="text-right text-[13px] font-semibold tabular-nums text-ink-soft">{signed(r.d)}</span>
        </button>
      </li>
    )
  }

  return (
    <div className="grid gap-x-10 gap-y-6 md:grid-cols-2">
      <div>
        <p className="mb-1.5 flex items-center gap-1.5 text-[13px] font-medium text-ink">
          <span className="text-[10px]" style={{ color: C.up }} aria-hidden="true">▲</span>
          늘어난 곳
          <span className="text-2xs font-normal text-ink-faint">{list.filter((r) => r.d > 0).length}곳</span>
        </p>
        {up.length ? <ul className="space-y-px">{up.map((r) => <Row key={r.id} r={r} />)}</ul> : <p className="text-xs text-ink-faint">없음</p>}
      </div>
      <div>
        <p className="mb-1.5 flex items-center gap-1.5 text-[13px] font-medium text-ink">
          <span className="text-[10px]" style={{ color: C.down }} aria-hidden="true">▼</span>
          줄어든 곳
          <span className="text-2xs font-normal text-ink-faint">{list.filter((r) => r.d < 0).length}곳</span>
        </p>
        {down.length ? <ul className="space-y-px">{down.map((r) => <Row key={r.id} r={r} />)}</ul> : <p className="text-xs text-ink-faint">없음</p>}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- 병원별 표

type SortKey = 'name' | 'intern' | 'resident' | 'total' | 'delta'

function InstitutionTable({
  rows,
  year,
  scope,
  places,
  macroName,
  onOpen,
}: {
  rows: ReturnType<typeof quotaRows>
  year: number
  scope: Scope
  places: Map<string, Place>
  macroName: Map<string, string>
  onOpen: (id: string) => void
}) {
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'total', desc: true })
  const [query, setQuery] = useState('')
  const [all, setAll] = useState(false)
  const list = byInstitution(rows, year, scope)
    .filter((r) => r.total > 0 || r.prevTotal > 0)
    .map((r) => ({ ...r, d: r.total - r.prevTotal, name: places.get(r.id)?.name ?? r.id }))
  const q = query.trim().replace(/\s+/g, '')
  const hits = q ? list.filter((r) => r.name.replace(/\s+/g, '').includes(q)) : list
  const val = (r: (typeof list)[number]) =>
    sort.key === 'intern' ? r.intern : sort.key === 'resident' ? r.resident : sort.key === 'delta' ? r.d : sort.key === 'total' ? r.total : 0
  const sorted = [...hits].sort((a, b) =>
    sort.key === 'name'
      ? (sort.desc ? -1 : 1) * a.name.localeCompare(b.name, 'ko')
      : (sort.desc ? val(b) - val(a) : val(a) - val(b)) || b.total - a.total || a.name.localeCompare(b.name, 'ko'),
  )
  const LIMIT = 25
  const visible = all || q ? sorted : sorted.slice(0, LIMIT)
  const sum = hits.reduce((a, r) => ({ i: a.i + r.intern, r: a.r + r.resident }), { i: 0, r: 0 })
  const spec = !!scope.specialty

  const Th = ({ k, label, className = '' }: { k: SortKey; label: string; className?: string }) => (
    <th scope="col" className={'py-2 font-medium ' + className} aria-sort={sort.key === k ? (sort.desc ? 'descending' : 'ascending') : 'none'}>
      <button
        onClick={() => setSort((s) => ({ key: k, desc: s.key === k ? !s.desc : k !== 'name' }))}
        className={'inline-flex items-center gap-0.5 hover:text-ink ' + (sort.key === k ? 'text-ink' : '')}
      >
        {label}
        <span className="w-2 text-[9px]" aria-hidden="true">
          {sort.key === k ? (sort.desc ? '▼' : '▲') : ''}
        </span>
      </button>
    </th>
  )

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-3">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="병원 이름으로 찾기"
          aria-label="병원 이름으로 찾기"
          className="h-8 w-56 rounded border border-line-strong bg-white px-2.5 text-[13px] placeholder:text-ink-faint focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15"
        />
        <p className="text-xs text-ink-mute">
          {fmt(hits.length)}곳 · {spec ? `${scope.specialty} ${fmt(sum.r)}명` : `인턴 ${fmt(sum.i)}명 · 레지던트 ${fmt(sum.r)}명`}
        </p>
      </div>
      <div className="-mx-4 overflow-x-auto px-4">
        <table className="w-full min-w-[560px] border-collapse text-[13px]">
          <thead className="border-b border-line-strong text-left text-xs text-ink-mute">
            <tr>
              <th scope="col" className="w-10 py-2 pr-2 text-right font-medium">#</th>
              <Th k="name" label="기관" className="pl-2" />
              <th scope="col" className="hidden py-2 font-medium sm:table-cell">지역</th>
              {!spec && <Th k="intern" label="인턴" className="text-right" />}
              <Th k="resident" label={spec ? scope.specialty! : '레지던트'} className="text-right" />
              {!spec && <Th k="total" label="합계" className="text-right" />}
              <Th k="delta" label={`${year - 1}년 대비`} className="pr-1 text-right" />
            </tr>
          </thead>
          <tbody>
            {visible.map((r, i) => {
              const p = places.get(r.id)
              return (
                <tr key={r.id} className="border-b border-line/70 hover:bg-paper">
                  <td className="py-1.5 pr-2 text-right tabular-nums text-ink-faint">{i + 1}</td>
                  <td className="max-w-[18rem] py-1.5 pl-2">
                    <button onClick={() => onOpen(r.id)} className="truncate text-left text-ink hover:text-brand hover:underline" title={`${r.name} — 지도에서 보기`}>
                      {r.name}
                    </button>
                    {r.isNew && <span className="ml-1.5 text-2xs text-ink-faint">새로</span>}
                    {p?.school && <span className="ml-1.5 text-2xs text-ink-faint">의과대학</span>}
                    {r.deferred > 0 && <span className="ml-1.5 text-2xs text-ink-faint">사후정원 {r.deferred}</span>}
                  </td>
                  <td className="hidden py-1.5 text-xs text-ink-mute sm:table-cell">{(r.macroId && macroName.get(r.macroId)) ?? '—'}</td>
                  {!spec && <td className="py-1.5 text-right tabular-nums text-ink-soft">{r.intern ? fmt(r.intern) : <span className="text-ink-faint">0</span>}</td>}
                  <td className="py-1.5 text-right tabular-nums text-ink-soft">{r.resident ? fmt(r.resident) : <span className="text-ink-faint">0</span>}</td>
                  {!spec && <td className="py-1.5 text-right font-semibold tabular-nums text-ink">{fmt(r.total)}</td>}
                  <td className="py-1.5 pr-1 text-right text-xs">
                    <Delta cur={r.total} prev={r.prevTotal} />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {!q && sorted.length > LIMIT && (
        <button onClick={() => setAll(!all)} className="mt-2 text-xs text-ink-soft underline underline-offset-2 hover:text-ink">
          {all ? `위 ${LIMIT}곳만 보기` : `${fmt(sorted.length)}곳 모두 보기`}
        </button>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- 새로 생기거나 없어진 정원

function Changes({
  rows,
  year,
  scope,
  places,
  onOpen,
}: {
  rows: ReturnType<typeof quotaRows>
  year: number
  scope: Scope
  places: Map<string, Place>
  onOpen: (id: string) => void
}) {
  const fresh = newItems(rows, year).filter(
    (n) => (!scope.region || rows.find((r) => r.id === n.id)?.macroId === scope.region) && (!scope.specialty || n.specialty === scope.specialty),
  )
  const inst = byInstitution(rows, year, scope)
  const firstTime = inst.filter((r) => r.isNew && r.total > 0)
  // 사후정원(총정원 밖)만 남은 의과대학은 정원이 없어진 것이 아니므로 따로 센다.
  const gone = inst.filter((r) => r.total === 0 && r.prevTotal > 0 && r.deferred === 0).sort((a, b) => b.prevTotal - a.prevTotal)
  const deferredOnly = inst.filter((r) => r.total === 0 && r.prevTotal > 0 && r.deferred > 0)

  const Name = ({ id }: { id: string }) => (
    <button onClick={() => onOpen(id)} className="text-left text-ink hover:text-brand hover:underline">
      {places.get(id)?.name ?? id}
    </button>
  )

  return (
    <div className="grid gap-x-10 gap-y-6 text-[13px] md:grid-cols-3">
      <div>
        <h4 className="mb-1.5 text-xs font-semibold text-ink-mute">처음 정원을 받은 기관 · {firstTime.length}</h4>
        {firstTime.length ? (
          <ul className="space-y-1">
            {firstTime.map((r) => (
              <li key={r.id} className="flex items-baseline justify-between gap-2">
                <Name id={r.id} />
                <span className="shrink-0 text-xs tabular-nums text-ink-mute">
                  {r.intern ? `인턴 ${r.intern}` : ''}
                  {r.intern && r.resident ? ' · ' : ''}
                  {r.resident ? `레지던트 ${r.resident}` : ''}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-ink-faint">없음</p>
        )}
      </div>
      <div>
        <h4 className="mb-1.5 text-xs font-semibold text-ink-mute">공고에 '신규'로 적힌 정원 · {fresh.length}</h4>
        {fresh.length ? (
          <ul className="space-y-1">
            {fresh.map((n, i) => (
              <li key={`${n.id}-${n.specialty}-${i}`} className="flex items-baseline justify-between gap-2">
                <span className="min-w-0">
                  <Name id={n.id} />
                  <span className="ml-1 text-xs text-ink-mute">{n.specialty ?? '인턴'}</span>
                </span>
                <span className="shrink-0 text-xs tabular-nums text-ink-mute">{n.quota}명</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-ink-faint">없음</p>
        )}
      </div>
      <div>
        <h4 className="mb-1.5 text-xs font-semibold text-ink-mute">
          {year - 1}년엔 있었으나 {year}년 정원이 0인 기관 · {gone.length}
        </h4>
        {gone.length ? (
          <ul className="space-y-1">
            {gone.slice(0, 12).map((r) => (
              <li key={r.id} className="flex items-baseline justify-between gap-2">
                <Name id={r.id} />
                <span className="shrink-0 text-xs tabular-nums text-ink-mute">
                  {year - 1}년 {r.prevTotal}명
                </span>
              </li>
            ))}
            {gone.length > 12 && <li className="text-xs text-ink-faint">외 {gone.length - 12}곳</li>}
          </ul>
        ) : (
          <p className="text-xs text-ink-faint">없음</p>
        )}
        {deferredOnly.length > 0 && (
          <p className="mt-2 text-2xs leading-relaxed text-ink-faint">
            예방의학과 정원이 사후정원(총정원 밖)으로만 남은 의과대학 {deferredOnly.length}곳은 넣지 않았습니다.
          </p>
        )}
      </div>
    </div>
  )
}
