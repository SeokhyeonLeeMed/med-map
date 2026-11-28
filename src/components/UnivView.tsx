import { useEffect, useMemo, useRef, useState } from 'react'
import { UNIV_URL_KEYS } from '../store'
import {
  LEVELS,
  LEVEL_LABEL,
  classLabel,
  codeMatches,
  groupOf,
  matchesQuery,
  type Level,
  type UDept,
  type UnivData,
} from '../lib/univ'

const BASE = import.meta.env.BASE_URL

type Tab = 'field' | 'org' | 'heat'
const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'field', label: '분야에서 대학 찾기' },
  { id: 'org', label: '대학별 조직도' },
  { id: 'heat', label: '대학 × 계열 히트맵' },
]

const STATUS_NOTE: Record<string, string> = { 신설: '신설', 변경: '개편', 통합: '통합', 분리: '분리' }

function readUrl() {
  const p = new URLSearchParams(window.location.search)
  const t = p.get('ut')
  return {
    tab: (t === 'org' || t === 'heat' ? t : 'field') as Tab,
    univ: p.get('uu') ?? 'snu',
    code: p.get('uc') ?? '',
    query: p.get('uq') ?? '',
  }
}

function writeUrl(values: Record<(typeof UNIV_URL_KEYS)[number], string>) {
  const p = new URLSearchParams(window.location.search)
  for (const k of UNIV_URL_KEYS) {
    if (values[k]) p.set(k, values[k])
    else p.delete(k)
  }
  const s = p.toString()
  window.history.replaceState(null, '', `${window.location.pathname}${s ? `?${s}` : ''}`)
}

export function UnivView() {
  const [data, setData] = useState<UnivData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const init = useMemo(readUrl, [])
  const [tab, setTab] = useState<Tab>(init.tab)
  const [univ, setUniv] = useState(init.univ)
  const [code, setCode] = useState(init.code)
  const [query, setQuery] = useState(init.query)
  const [levels, setLevels] = useState<Level[]>(['U', 'G', 'P'])
  const [branch, setBranch] = useState(true)
  const [focusUniv, setFocusUniv] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let alive = true
    fetch(`${BASE}data/univ-departments.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`학과 자료를 불러오지 못했습니다 (HTTP ${r.status})`)
        return r.json() as Promise<UnivData>
      })
      .then((d) => alive && setData(d))
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : String(e)))
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    writeUrl({ ut: tab === 'field' ? '' : tab, uu: tab === 'org' ? univ : '', uc: tab === 'field' ? code : '', uq: tab === 'field' ? query.trim() : '' })
  }, [tab, univ, code, query])

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 })
  }, [tab])

  const depts = useMemo(
    () => (data ? data.depts.filter((d) => levels.includes(d.level) && (branch || !d.campus)) : []),
    [data, levels, branch],
  )

  const openField = (c: string, u?: string) => {
    setCode(c)
    setQuery('')
    setFocusUniv(u ?? null)
    setTab('field')
  }
  const openOrg = (u: string) => {
    setUniv(u)
    setTab('org')
  }

  return (
    <div ref={scrollRef} className="h-full overflow-y-auto bg-paper" data-testid="univ-view">
      <div className="sticky top-0 z-10 border-b border-line bg-paper-raised">
        <div className="mx-auto flex max-w-6xl flex-wrap items-end justify-between gap-x-6 px-4">
          <div className="-mb-px flex gap-5 overflow-x-auto" role="tablist" aria-label="대학 학과 보기">
            {TABS.map((t) => (
              <button
                key={t.id}
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={
                  'shrink-0 border-b-2 py-2.5 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand ' +
                  (tab === t.id ? 'border-ink text-ink' : 'border-transparent text-ink-mute hover:text-ink')
                }
              >
                {t.label}
              </button>
            ))}
          </div>
          <Scope levels={levels} setLevels={setLevels} branch={branch} setBranch={setBranch} />
        </div>
      </div>

      <div className="mx-auto max-w-6xl px-4 py-5 pb-16">
        {error ? (
          <p className="text-sm text-alert">{error}</p>
        ) : !data ? (
          <p className="text-sm text-ink-mute">학과 자료를 불러오는 중입니다…</p>
        ) : levels.length === 0 ? (
          <p className="text-sm text-ink-mute">과정을 하나 이상 고르세요.</p>
        ) : tab === 'field' ? (
          <FieldTab
            data={data}
            depts={depts}
            code={code}
            setCode={setCode}
            query={query}
            setQuery={setQuery}
            focusUniv={focusUniv}
            onFocused={() => setFocusUniv(null)}
            openOrg={openOrg}
          />
        ) : tab === 'org' ? (
          <OrgTab data={data} depts={depts} univ={univ} setUniv={setUniv} openField={openField} />
        ) : (
          <HeatTab data={data} depts={depts} levels={levels} openField={openField} />
        )}
        {data && <Sources data={data} />}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- 공통

function Scope({
  levels,
  setLevels,
  branch,
  setBranch,
}: {
  levels: Level[]
  setLevels: (l: Level[]) => void
  branch: boolean
  setBranch: (b: boolean) => void
}) {
  return (
    <fieldset className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-xs text-ink-soft">
      <legend className="sr-only">과정</legend>
      {LEVELS.map((l) => (
        <label key={l} className="inline-flex cursor-pointer items-center gap-1.5">
          <input
            type="checkbox"
            className="accent-brand"
            checked={levels.includes(l)}
            onChange={(e) => setLevels(e.target.checked ? LEVELS.filter((x) => x === l || levels.includes(x)) : levels.filter((x) => x !== l))}
          />
          {LEVEL_LABEL[l]}
        </label>
      ))}
      <span className="h-3 w-px bg-line-strong" aria-hidden="true" />
      <label className="inline-flex cursor-pointer items-center gap-1.5" title="고려대 세종 · 연세대 미래 · 한양대 ERICA · 건국대 글로컬 · 동국대 WISE">
        <input type="checkbox" className="accent-brand" checked={branch} onChange={(e) => setBranch(e.target.checked)} />
        분교 포함
      </label>
    </fieldset>
  )
}

function Badges({ d }: { d: UDept }) {
  const items = [STATUS_NOTE[d.status], d.kind || null, d.night ? '야간' : null].filter(Boolean)
  if (!items.length) return null
  return (
    <>
      {items.map((t) => (
        <span key={t} className="ml-1.5 whitespace-nowrap text-2xs text-ink-faint">
          {t}
        </span>
      ))}
    </>
  )
}

function placeOf(d: UDept) {
  const parts = [d.campus, d.level === 'U' ? null : d.unit, d.college || (d.level === 'G' && d.own ? `${d.own} 계열` : null)]
  return parts.filter(Boolean).join(' · ') || (d.level === 'U' ? '단과대학 구분 없음' : '')
}

const num = (n: number) => n.toLocaleString('ko-KR')

/** '석사+박사+석박사통합' → '석·박·통합' */
function shortDegree(s: string) {
  return s.replace('석박사통합', '통합').replace('학석사통합', '학·석 통합').replace(/석사/g, '석').replace(/박사/g, '박').replace(/\+/g, '·')
}

// ---------------------------------------------------------------- 1. 분야에서 대학 찾기

function FieldTab({
  data,
  depts,
  code,
  setCode,
  query,
  setQuery,
  focusUniv,
  onFocused,
  openOrg,
}: {
  data: UnivData
  depts: UDept[]
  code: string
  setCode: (c: string) => void
  query: string
  setQuery: (q: string) => void
  focusUniv: string | null
  onFocused: () => void
  openOrg: (u: string) => void
}) {
  const [open, setOpen] = useState<Set<string>>(() => {
    const s = new Set<string>()
    if (code) {
      const g = code.startsWith('g:') ? code.slice(2) : groupOf(data, code.slice(0, 3))
      if (g) s.add(`g:${g}`)
      if (code.length >= 3 && !code.startsWith('g:')) s.add(code.slice(0, 3))
    }
    return s
  })

  const byQuery = useMemo(() => (query.trim() ? depts.filter((d) => matchesQuery(d, query)) : depts), [depts, query])

  // 트리의 숫자: 학과 수와 그 분야가 있는 대학 수
  const counts = useMemo(() => {
    const m = new Map<string, { n: number; u: Set<string> }>()
    const add = (k: string, u: string) => {
      const e = m.get(k) ?? { n: 0, u: new Set<string>() }
      e.n++
      e.u.add(u)
      m.set(k, e)
    }
    for (const d of byQuery) {
      add(`g:${groupOf(data, d.code.slice(0, 3))}`, d.u)
      add(d.code.slice(0, 3), d.u)
      add(d.code, d.u)
    }
    return m
  }, [data, byQuery])

  const hits = useMemo(
    () => (code || query.trim() ? byQuery.filter((d) => !code || codeMatches(data, d.code, code)) : []),
    [data, byQuery, code, query],
  )
  const byUniv = useMemo(() => {
    const m = new Map<string, UDept[]>()
    for (const d of hits) m.set(d.u, [...(m.get(d.u) ?? []), d])
    return m
  }, [hits])

  useEffect(() => {
    if (!focusUniv) return
    document.getElementById(`field-u-${focusUniv}`)?.scrollIntoView({ block: 'start' })
    onFocused()
  }, [focusUniv, onFocused])

  const toggle = (k: string) => {
    const s = new Set(open)
    if (s.has(k)) s.delete(k)
    else s.add(k)
    setOpen(s)
  }
  const pick = (k: string) => {
    setCode(code === k ? '' : k)
    if (!open.has(k)) toggle(k)
  }

  const midsOf = (mids: string[]) => mids.filter((m) => counts.has(m))
  const smallsOf = (mid: string) =>
    Object.keys(data.classes)
      .filter((c) => c.length === 6 && c.startsWith(mid) && counts.has(c))
      .sort((a, b) => (counts.get(b)!.n - counts.get(a)!.n) || a.localeCompare(b))

  const missing = data.universities.filter((u) => !byUniv.has(u.id))

  return (
    <div className="grid gap-6 lg:grid-cols-[300px_minmax(0,1fr)]">
      <aside className="min-w-0">
        <label htmlFor="uq" className="text-xs font-medium text-ink-soft">
          학과 이름으로 찾기
        </label>
        <input
          id="uq"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="예: 반도체, 인공지능, 의예"
          className="mt-1 w-full rounded-md border border-line-strong bg-paper-raised px-2.5 py-1.5 text-sm placeholder:text-ink-faint focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15"
        />
        <div className="mt-4 flex items-baseline justify-between">
          <h2 className="text-xs font-medium text-ink-soft">표준분류</h2>
          <span className="text-2xs text-ink-faint">학과 수 · 대학 수</span>
        </div>
        <ul className="mt-1 border-t border-line text-sm" aria-label="계열 목록">
          {data.groups.map((g) => {
            const gk = `g:${g.id}`
            const c = counts.get(gk)
            if (!c) return null
            return (
              <li key={g.id} className="border-b border-line">
                <TreeRow
                  depth={0}
                  label={g.label}
                  n={c.n}
                  u={c.u.size}
                  on={code === gk}
                  expanded={open.has(gk)}
                  onToggle={() => toggle(gk)}
                  onPick={() => pick(gk)}
                />
                {open.has(gk) && (
                  <ul className="pb-1">
                    {midsOf(g.mids).map((mid) => {
                      const mc = counts.get(mid)!
                      return (
                        <li key={mid}>
                          <TreeRow
                            depth={1}
                            label={data.classes[mid]}
                            n={mc.n}
                            u={mc.u.size}
                            on={code === mid}
                            expanded={open.has(mid)}
                            onToggle={() => toggle(mid)}
                            onPick={() => pick(mid)}
                          />
                          {open.has(mid) && (
                            <ul>
                              {smallsOf(mid).map((s) => {
                                const sc = counts.get(s)!
                                return (
                                  <li key={s}>
                                    <TreeRow depth={2} label={data.classes[s]} n={sc.n} u={sc.u.size} on={code === s} onPick={() => pick(s)} />
                                  </li>
                                )
                              })}
                            </ul>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                )}
              </li>
            )
          })}
        </ul>
      </aside>

      <section className="min-w-0" aria-live="polite">
        {!code && !query.trim() ? (
          <div className="border-l-2 border-line-strong py-1 pl-4 text-sm leading-relaxed text-ink-soft">
            <p>왼쪽에서 계열을 고르거나 학과 이름을 입력하면, 그 분야의 학과가 있는 대학과 학과 목록이 나옵니다.</p>
            <p className="mt-2 text-xs text-ink-mute">
              예:{' '}
              {['반도체', '인공지능', '의예', '약학', '건축학', '통계'].map((q, i) => (
                <span key={q}>
                  {i > 0 && ' · '}
                  <button className="text-brand underline-offset-2 hover:underline" onClick={() => setQuery(q)}>
                    {q}
                  </button>
                </span>
              ))}
            </p>
          </div>
        ) : (
          <>
            <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-line-strong pb-2">
              <h2 className="text-lg font-bold tracking-tight text-ink">
                {[code && classLabel(data, code), query.trim() && `“${query.trim()}”`].filter(Boolean).join(' · ')}
              </h2>
              <p className="text-sm text-ink-mute">
                {byUniv.size}개 대학 · {num(hits.length)}개 학과
              </p>
              <button
                className="ml-auto text-xs text-ink-mute underline-offset-2 hover:text-ink hover:underline"
                onClick={() => {
                  setCode('')
                  setQuery('')
                }}
              >
                선택 지우기
              </button>
            </header>
            {data.universities
              .filter((u) => byUniv.has(u.id))
              .map((u) => {
                const rows = byUniv.get(u.id)!
                const quota = rows.reduce((s, d) => s + (d.level === 'U' ? d.quota : 0), 0)
                return (
                  <div key={u.id} id={`field-u-${u.id}`} className="scroll-mt-14 border-b border-line py-3">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <h3 className="text-[15px] font-semibold text-ink">{u.name}</h3>
                      <span className="text-xs text-ink-mute">
                        {rows.length}개 학과{quota > 0 && ` · 학부 입학정원 ${num(quota)}명`}
                      </span>
                      <button className="ml-auto text-xs text-brand underline-offset-2 hover:underline" onClick={() => openOrg(u.id)}>
                        조직도 보기
                      </button>
                    </div>
                    <table className="mt-1.5 w-full text-sm">
                      <tbody>
                        {rows.map((d, i) => (
                          <tr key={i} className="align-baseline">
                            <td className="w-24 py-0.5 pr-2 text-xs text-ink-mute">{LEVEL_LABEL[d.level]}</td>
                            <td className="py-0.5 pr-2">
                              <span className="text-ink">{d.name}</span>
                              <Badges d={d} />
                              <span className="block text-2xs text-ink-faint sm:hidden">{placeOf(d)}</span>
                            </td>
                            <td className="hidden py-0.5 pr-2 text-xs text-ink-mute sm:table-cell">{placeOf(d)}</td>
                            <td className="hidden py-0.5 pr-2 text-xs text-ink-mute md:table-cell">{data.classes[d.code]}</td>
                            <td className="w-20 whitespace-nowrap py-0.5 text-right text-xs tabular-nums text-ink-soft">
                              {d.level === 'U' ? (d.quota ? `${num(d.quota)}명` : '') : shortDegree(d.degree)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              })}
            {missing.length > 0 && (
              <p className="pt-3 text-xs leading-relaxed text-ink-mute">
                <span className="font-medium text-ink-soft">없는 대학</span> {missing.map((u) => u.short).join(' · ')}
              </p>
            )}
          </>
        )}
      </section>
    </div>
  )
}

function TreeRow({
  depth,
  label,
  n,
  u,
  on,
  expanded,
  onToggle,
  onPick,
}: {
  depth: number
  label: string
  n: number
  u: number
  on: boolean
  expanded?: boolean
  onToggle?: () => void
  onPick: () => void
}) {
  return (
    <div className={'flex items-center ' + (on ? 'bg-brand-soft' : 'hover:bg-paper-sunk')} style={{ paddingLeft: depth * 14 }}>
      {onToggle ? (
        <button
          onClick={onToggle}
          aria-expanded={expanded}
          aria-label={`${label} ${expanded ? '접기' : '펼치기'}`}
          className="grid h-7 w-6 shrink-0 place-items-center text-ink-faint hover:text-ink"
        >
          <svg viewBox="0 0 10 10" className={'h-2.5 w-2.5 transition-transform ' + (expanded ? 'rotate-90' : '')} aria-hidden="true">
            <path d="M3 1.5 7 5 3 8.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        </button>
      ) : (
        <span className="w-6 shrink-0" />
      )}
      <button
        onClick={onPick}
        aria-pressed={on}
        className={'flex min-w-0 flex-1 items-baseline gap-2 py-1 pr-1 text-left ' + (depth === 0 ? 'font-medium text-ink' : 'text-ink-soft')}
      >
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <span className="shrink-0 text-2xs tabular-nums text-ink-faint">
          {n} · {u}
        </span>
      </button>
    </div>
  )
}

// ---------------------------------------------------------------- 2. 대학별 조직도

interface OrgNode {
  label: string
  rows: UDept[]
}

function groupRows(rows: UDept[], key: (d: UDept) => string): OrgNode[] {
  const m = new Map<string, UDept[]>()
  for (const d of rows) m.set(key(d), [...(m.get(key(d)) ?? []), d])
  return [...m.entries()].map(([label, r]) => ({ label, rows: r }))
}

function OrgTab({
  data,
  depts,
  univ,
  setUniv,
  openField,
}: {
  data: UnivData
  depts: UDept[]
  univ: string
  setUniv: (u: string) => void
  openField: (code: string, u?: string) => void
}) {
  const u = data.universities.find((x) => x.id === univ) ?? data.universities[0]
  const mine = depts.filter((d) => d.u === u.id)
  const campuses = [...new Set(mine.map((d) => d.campus))]
  const [campus, setCampus] = useState('')
  const [allOpen, setAllOpen] = useState<boolean | null>(null)
  const cur = campuses.includes(campus) ? campus : ''
  const rows = mine.filter((d) => d.campus === cur)

  useEffect(() => setAllOpen(null), [univ, cur])

  const sections: Array<{ level: Level; nodes: OrgNode[] }> = []
  for (const level of LEVELS) {
    const r = rows.filter((d) => d.level === level)
    if (!r.length) continue
    const key =
      level === 'U'
        ? (d: UDept) => d.college || '단과대학 구분 없음'
        : level === 'G'
          ? (d: UDept) => d.college || (d.own ? `${d.own} 계열` : '계열 구분 없음')
          : (d: UDept) => d.unit
    const nodes = groupRows(r, key)
    if (level === 'G') nodes.sort((a, b) => GRAD_ORDER.indexOf(a.label) - GRAD_ORDER.indexOf(b.label))
    sections.push({ level, nodes })
  }

  return (
    <div>
      <div className="grid grid-cols-3 gap-px overflow-hidden rounded-md border border-line bg-line sm:grid-cols-7" role="tablist" aria-label="대학 선택">
        {data.universities.map((x) => (
          <button
            key={x.id}
            role="tab"
            aria-selected={x.id === u.id}
            onClick={() => setUniv(x.id)}
            className={
              'px-2 py-1.5 text-xs transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand ' +
              (x.id === u.id ? 'bg-ink font-medium text-white' : 'bg-paper-raised text-ink-soft hover:bg-paper-sunk hover:text-ink')
            }
          >
            {x.short}
          </button>
        ))}
      </div>

      <header className="mt-5 flex flex-wrap items-baseline gap-x-3 gap-y-2 border-b border-line-strong pb-2">
        <h2 className="text-xl font-bold tracking-tight text-ink">{u.name}</h2>
        {campuses.length > 1 && (
          <div className="flex gap-3 text-sm" role="group" aria-label="캠퍼스">
            {campuses.map((c) => (
              <button
                key={c || 'main'}
                aria-pressed={c === cur}
                onClick={() => setCampus(c)}
                className={c === cur ? 'font-semibold text-ink underline decoration-2 underline-offset-4' : 'text-ink-mute hover:text-ink'}
              >
                {c || '본교'}
              </button>
            ))}
          </div>
        )}
        <span className="text-sm text-ink-mute">{num(rows.length)}개 학과</span>
        <span className="ml-auto flex gap-3 text-xs">
          <button className="text-ink-mute hover:text-ink" onClick={() => setAllOpen(true)}>
            모두 펼치기
          </button>
          <button className="text-ink-mute hover:text-ink" onClick={() => setAllOpen(false)}>
            모두 접기
          </button>
        </span>
      </header>

      {sections.map(({ level, nodes }) => {
        const quota = level === 'U' ? nodes.reduce((s, n) => s + n.rows.reduce((a, d) => a + d.quota, 0), 0) : 0
        return (
          <section key={level} className="mt-5">
            <h3 className="flex flex-wrap items-baseline gap-x-2 text-[15px] font-semibold text-ink">
              {LEVEL_LABEL[level]}
              <span className="text-xs font-normal text-ink-mute">
                {level === 'U' ? '단과대학' : level === 'G' ? '계열' : '대학원'} {nodes.length} · 학과 {nodes.reduce((s, n) => s + n.rows.length, 0)}
                {quota > 0 && ` · 입학정원 ${num(quota)}명`}
              </span>
            </h3>
            <div className="mt-2 grid gap-x-6 md:grid-cols-2">
              {nodes.map((n) => (
                <OrgGroup
                  key={`${level}-${n.label}-${allOpen}`}
                  node={n}
                  level={level}
                  data={data}
                  defaultOpen={allOpen ?? level === 'U'}
                  openField={(c) => openField(c, u.id)}
                />
              ))}
            </div>
          </section>
        )
      })}
      {rows.length === 0 && <p className="mt-4 text-sm text-ink-mute">고른 과정에 해당하는 학과가 없습니다.</p>}
    </div>
  )
}

const GRAD_ORDER = ['인문사회 계열', '자연과학 계열', '공학 계열', '의학 계열', '예체능 계열', '계열 구분 없음']

function OrgGroup({
  node,
  level,
  data,
  defaultOpen,
  openField,
}: {
  node: OrgNode
  level: Level
  data: UnivData
  defaultOpen: boolean
  openField: (code: string) => void
}) {
  const quota = level === 'U' ? node.rows.reduce((s, d) => s + d.quota, 0) : 0
  return (
    <details open={defaultOpen} className="group border-b border-line py-1.5">
      <summary className="flex cursor-pointer list-none items-baseline gap-2 py-0.5 [&::-webkit-details-marker]:hidden">
        <svg viewBox="0 0 10 10" className="h-2.5 w-2.5 shrink-0 self-center text-ink-faint transition-transform group-open:rotate-90" aria-hidden="true">
          <path d="M3 1.5 7 5 3 8.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
        <span className="min-w-0 flex-1 text-sm font-medium text-ink">{node.label}</span>
        <span className="shrink-0 text-2xs tabular-nums text-ink-faint">
          {node.rows.length}개{quota > 0 && ` · ${num(quota)}명`}
        </span>
      </summary>
      <ul className="mb-1 ml-[18px] mt-0.5">
        {node.rows.map((d, i) => (
          <li key={i} className="flex items-baseline gap-2 py-px text-sm">
            <span className="min-w-0 flex-1">
              <span className="text-ink-soft">{d.name}</span>
              <Badges d={d} />
            </span>
            <button
              onClick={() => openField(d.code)}
              title="이 분야가 있는 다른 대학 보기"
              className="hidden shrink-0 truncate text-2xs text-ink-faint underline-offset-2 hover:text-brand hover:underline sm:inline"
            >
              {data.classes[d.code]}
            </button>
            <span className="w-16 shrink-0 text-right text-2xs tabular-nums text-ink-mute">
              {level === 'U' ? (d.quota ? `${num(d.quota)}명` : '') : shortDegree(d.degree)}
            </span>
          </li>
        ))}
      </ul>
    </details>
  )
}

// ---------------------------------------------------------------- 3. 히트맵

type Measure = 'count' | 'quota'

function HeatTab({
  data,
  depts,
  levels,
  openField,
}: {
  data: UnivData
  depts: UDept[]
  levels: Level[]
  openField: (code: string, u?: string) => void
}) {
  const [detail, setDetail] = useState(false)
  const [measure, setMeasure] = useState<Measure>('count')
  const [share, setShare] = useState(false)

  const quotaOff = measure === 'quota' && !levels.includes('U')
  const rows = measure === 'quota' ? depts.filter((d) => d.level === 'U') : depts

  const cols = useMemo(() => {
    if (!detail) return data.groups.map((g) => ({ key: `g:${g.id}`, label: g.label, group: g.label }))
    const used = new Set(rows.map((d) => d.code.slice(0, 3)))
    return data.groups.flatMap((g) => g.mids.filter((m) => used.has(m)).map((m) => ({ key: m, label: data.classes[m], group: g.label })))
  }, [data, detail, rows])

  const table = useMemo(() => {
    const m = new Map<string, Map<string, number>>()
    for (const d of rows) {
      const k = detail ? d.code.slice(0, 3) : `g:${groupOf(data, d.code.slice(0, 3))}`
      const r = m.get(d.u) ?? new Map<string, number>()
      r.set(k, (r.get(k) ?? 0) + (measure === 'quota' ? d.quota : 1))
      m.set(d.u, r)
    }
    return m
  }, [data, rows, detail, measure])

  const totals = new Map(data.universities.map((u) => [u.id, [...(table.get(u.id)?.values() ?? [])].reduce((a, b) => a + b, 0)]))
  const value = (u: string, k: string) => {
    const v = table.get(u)?.get(k) ?? 0
    const t = totals.get(u) ?? 0
    return share ? (t ? (v / t) * 100 : 0) : v
  }
  let max = 0
  for (const u of data.universities) for (const c of cols) max = Math.max(max, value(u.id, c.key))

  const fmt = (v: number) => (share ? (v >= 9.95 ? v.toFixed(0) : v.toFixed(1)) : num(v))

  return (
    <div>
      <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs text-ink-soft">
        <Seg label="열" value={detail ? 'mid' : 'group'} options={[['group', '계열 8'], ['mid', '중계열']]} onChange={(v) => setDetail(v === 'mid')} />
        <Seg label="값" value={measure} options={[['count', '학과 수'], ['quota', '학부 입학정원']]} onChange={(v) => setMeasure(v as Measure)} />
        <Seg label="표시" value={share ? 'share' : 'abs'} options={[['abs', '실제 값'], ['share', '대학 안 비율(%)']]} onChange={(v) => setShare(v === 'share')} />
      </div>
      <p className="mt-2 text-xs leading-relaxed text-ink-mute">
        {measure === 'quota'
          ? '학부 입학정원은 원자료에 학부 학과만 있어서 과정 선택과 관계없이 학부만 셉니다.'
          : `고른 과정(${levels.map((l) => LEVEL_LABEL[l]).join('·')})의 학과 수입니다.`}{' '}
        분교를 포함하면 본교와 합산합니다. 칸을 누르면 그 대학의 해당 분야 학과 목록으로 갑니다.
      </p>

      {quotaOff ? (
        <p className="mt-4 text-sm text-ink-mute">학부 입학정원을 보려면 위에서 학부를 켜세요.</p>
      ) : (
        <div className="mt-3 overflow-x-auto border border-line bg-paper-raised">
          <table className="border-collapse text-xs" data-testid="heatmap">
            <thead>
              <tr>
                <th scope="col" className="sticky left-0 z-[1] min-w-[84px] border-b border-r border-line bg-paper-raised px-2 py-1 text-left font-medium text-ink-mute">
                  대학
                </th>
                {cols.map((c, i) => (
                  <th
                    key={c.key}
                    scope="col"
                    title={detail ? `${c.group} · ${c.label}` : c.label}
                    className={
                      'border-b border-line px-0.5 align-bottom font-medium text-ink-soft ' +
                      (detail ? 'h-32 w-7 ' : 'min-w-[64px] px-1.5 py-1 ') +
                      (detail && i > 0 && cols[i - 1].group !== c.group ? 'border-l border-l-line-strong' : '')
                    }
                  >
                    {detail ? (
                      <span className="mx-auto block max-h-32 overflow-hidden whitespace-nowrap py-1" style={{ writingMode: 'vertical-rl' }}>
                        {c.label}
                      </span>
                    ) : (
                      c.label
                    )}
                  </th>
                ))}
                <th scope="col" className="min-w-[56px] border-b border-l border-line px-1.5 py-1 text-right align-bottom font-medium text-ink-mute">
                  합계
                </th>
              </tr>
            </thead>
            <tbody>
              {data.universities.map((u) => (
                <tr key={u.id}>
                  <th scope="row" className="sticky left-0 z-[1] whitespace-nowrap border-r border-line bg-paper-raised px-2 py-0 text-left font-medium text-ink">
                    {u.short}
                  </th>
                  {cols.map((c, i) => {
                    const v = value(u.id, c.key)
                    const t = max ? v / max : 0
                    return (
                      <td
                        key={c.key}
                        className={'p-0 ' + (detail && i > 0 && cols[i - 1].group !== c.group ? 'border-l border-l-line-strong' : '')}
                      >
                        <button
                          disabled={!v}
                          onClick={() => openField(c.key, u.id)}
                          title={`${u.short} · ${c.label}: ${fmt(v)}${share ? '%' : measure === 'quota' ? '명' : '개'}`}
                          aria-label={`${u.short} · ${c.label}: ${fmt(v)}${share ? '%' : measure === 'quota' ? '명' : '개'}`}
                          className={'block h-7 w-full text-center tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink ' + (detail ? 'text-[10px]' : 'px-1.5')}
                          style={{ background: v ? heat(t) : undefined, color: t > 0.55 ? '#fff' : '#3b4a45' }}
                        >
                          {v ? fmt(v) : ''}
                        </button>
                      </td>
                    )
                  })}
                  <td className="border-l border-line px-1.5 text-right tabular-nums text-ink-soft">{share ? '' : num(totals.get(u.id) ?? 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!quotaOff && (
        <div className="mt-2 flex items-center gap-2 text-2xs text-ink-mute">
          <span>0</span>
          <span className="h-2 w-32" style={{ background: `linear-gradient(to right, ${heat(0.02)}, ${heat(0.5)}, ${heat(1)})` }} aria-hidden="true" />
          <span>
            {fmt(max)}
            {share ? '%' : measure === 'quota' ? '명' : '개'}
          </span>
        </div>
      )}
    </div>
  )
}

function Seg({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: Array<[string, string]>
  onChange: (v: string) => void
}) {
  return (
    <div className="flex items-center gap-2" role="group" aria-label={label}>
      <span className="text-ink-mute">{label}</span>
      <div className="flex overflow-hidden rounded-md border border-line-strong">
        {options.map(([v, l], i) => (
          <button
            key={v}
            aria-pressed={value === v}
            onClick={() => onChange(v)}
            className={
              'px-2.5 py-1 transition-colors ' +
              (i > 0 ? 'border-l border-line-strong ' : '') +
              (value === v ? 'bg-ink text-white' : 'bg-paper-raised text-ink-soft hover:bg-paper-sunk')
            }
          >
            {l}
          </button>
        ))}
      </div>
    </div>
  )
}

/** 0~1 → 연한 초록에서 브랜드 초록까지 */
function heat(t: number): string {
  const a = [236, 245, 240]
  const b = [22, 69, 57]
  const k = Math.max(0, Math.min(1, t)) ** 0.75
  const c = a.map((x, i) => Math.round(x + (b[i] - x) * k))
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`
}

// ---------------------------------------------------------------- 출처

function Sources({ data }: { data: UnivData }) {
  return (
    <footer className="mt-10 border-t border-line pt-4 text-xs leading-relaxed text-ink-mute">
      <p>
        <span className="font-medium text-ink-soft">자료</span>{' '}
        <a className="underline underline-offset-2 hover:text-ink" href={data.meta.sourceUrl} target="_blank" rel="noreferrer">
          {data.meta.source}
        </a>
        , {data.meta.year}학년도 공시(데이터 기준일 {data.meta.asOf}). 계열 이름은{' '}
        <a className="underline underline-offset-2 hover:text-ink" href={data.meta.classSourceUrl} target="_blank" rel="noreferrer">
          {data.meta.classSource}
        </a>
        에서 가져왔습니다.
      </p>
      <p className="mt-1">
        폐과한 학과는 뺐고, 같은 학과의 주간·야간은 하나로 합쳤습니다. 분류는 한국교육개발원 학과 표준분류를 그대로 따르되, 대계열 5개를
        인문·사회·교육·자연·의약·공학·예체능·광역 8개로 다시 묶었습니다(간호·약학·보건은 의약, 각 계열의 교육은 교육). 특수대학원은
        직업인·성인 대상 대학원이고, 학부 입학정원은 원자료 값이며 대학원은 학과별 정원이 없어 학위과정만 적었습니다.
      </p>
    </footer>
  )
}
