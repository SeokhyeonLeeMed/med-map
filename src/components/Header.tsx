import { useEffect, useRef, useState } from 'react'
import type { Institution } from '../types'
import { COUNTRY_LABEL, countryOf, isHospital, kindLabel, rankedSearch } from '../lib/domain'
import { useStore, type AppView } from '../store'

const AS_OF_LABEL = '2026-10-29'
const BASE = import.meta.env.BASE_URL

const VIEWS: Array<{ id: AppView; label: string }> = [
  { id: 'map', label: '지도' },
  { id: 'systems', label: '의료 체계' },
  { id: 'univ', label: '대학 학과' },
]

export function Header({
  shown,
  total,
  onOpenAbout,
}: {
  shown: Institution[]
  total: number
  onOpenAbout: () => void
}) {
  const query = useStore((s) => s.filters.query)
  const setQuery = useStore((s) => s.setQuery)
  const select = useStore((s) => s.select)
  const view = useStore((s) => s.view)
  const setView = useStore((s) => s.setView)
  const filterPanelOpen = useStore((s) => s.filterPanelOpen)
  const setFilterPanelOpen = useStore((s) => s.setFilterPanelOpen)
  const [open, setOpen] = useState(false)
  const [cursor, setCursor] = useState(0)
  const boxRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const searchIndex = useStore((s) => s.searchIndex)
  // 현재 지도에 보이는 기관 안에서만 찾는다. 고른 결과가 지도에 없는 일이 생기지 않는다.
  const results = rankedSearch(searchIndex, query, shown)
  const onMap = view === 'map'

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement
      const typing = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
      if (e.key === '/' && !typing && inputRef.current) {
        e.preventDefault()
        inputRef.current.focus()
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [])

  const choose = (inst: Institution) => {
    select(inst.id)
    setOpen(false)
  }

  return (
    <header className="z-30 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-paper-raised px-3 py-2 md:px-4">
      {onMap && (
        <button
          onClick={() => setFilterPanelOpen(!filterPanelOpen)}
          aria-expanded={filterPanelOpen}
          aria-label="필터 패널 접기/펼치기"
          className="rounded-lg border border-line p-1.5 text-ink-mute transition-colors hover:border-line-strong hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand lg:hidden"
        >
          <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="M2 4h12M2 8h12M2 12h12" strokeLinecap="round" />
          </svg>
        </button>
      )}

      <div className="flex min-w-0 items-center gap-2">
        <img src={`${BASE}favicon.svg`} alt="" width={28} height={28} className="h-7 w-7 shrink-0" />
        <h1 className="shrink-0 text-base font-bold tracking-tight text-ink">메디컬 맵</h1>
      </div>

      <nav className="flex shrink-0 rounded-lg bg-paper-sunk p-0.5" aria-label="화면 전환">
        {VIEWS.map((v) => (
          <button
            key={v.id}
            onClick={() => setView(v.id)}
            aria-current={view === v.id ? 'page' : undefined}
            className={
              'rounded-md px-3 py-1 text-[13px] font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand ' +
              (view === v.id ? 'bg-paper-raised text-ink shadow-sm' : 'text-ink-mute hover:text-ink')
            }
          >
            {v.label}
          </button>
        ))}
      </nav>

      {onMap ? (
        <div ref={boxRef} className="relative order-last w-full min-w-0 flex-1 basis-full md:order-none md:mx-2 md:max-w-xl md:basis-auto">
          <label htmlFor="q" className="sr-only">기관 검색</label>
          <svg viewBox="0 0 16 16" className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-faint" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
            <circle cx="7" cy="7" r="4.5" />
            <path d="M10.5 10.5 14 14" strokeLinecap="round" />
          </svg>
          <input
            id="q"
            ref={inputRef}
            type="search"
            value={query}
            placeholder="기관명 · 약칭 · 지역 · 관련 대학으로 검색  ( / )"
            onChange={(e) => {
              setQuery(e.target.value)
              setOpen(true)
              setCursor(0)
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={(e) => {
              if (!results.length) return
              if (e.key === 'ArrowDown') { e.preventDefault(); setCursor((c) => Math.min(c + 1, results.length - 1)) }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setCursor((c) => Math.max(c - 1, 0)) }
              else if (e.key === 'Enter') { e.preventDefault(); choose(results[cursor]) }
              else if (e.key === 'Escape') setOpen(false)
            }}
            role="combobox"
            aria-expanded={open && results.length > 0}
            aria-controls="search-results"
            aria-autocomplete="list"
            className="w-full rounded-lg border border-transparent bg-paper-sunk py-1.5 pl-8 pr-2.5 text-sm transition-colors placeholder:text-ink-faint focus:border-brand focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/15"
          />
          {open && query.trim() !== '' && (
            <ul
              id="search-results"
              role="listbox"
              className="absolute left-0 right-0 top-full z-40 mt-1.5 max-h-80 overflow-y-auto rounded-lg border border-line bg-paper-raised p-1 shadow-panel"
            >
              {results.length === 0 ? (
                <li className="px-3 py-2.5 text-xs text-ink-mute">
                  현재 필터 안에 맞는 기관이 없습니다. 나라를 켜거나 권역·특성 필터를 지우면 더 넓게 찾습니다.
                </li>
              ) : (
                results.map((r, i) => (
                  <li key={r.id} role="option" aria-selected={i === cursor}>
                    <button
                      onMouseEnter={() => setCursor(i)}
                      onClick={() => choose(r)}
                      className={'flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left ' + (i === cursor ? 'bg-brand-soft' : '')}
                    >
                      <span
                        className={
                          'h-2 w-2 shrink-0 ' +
                          (isHospital(r)
                            ? r.discipline === 'dental' ? 'rounded-full bg-dental' : 'rounded-full bg-hosp'
                            : r.discipline === 'dental' ? 'rounded-[2px] bg-dentalSchool' : 'rounded-[2px] bg-school')
                        }
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1 truncate text-xs">{r.officialName}</span>
                      <span className="shrink-0 text-2xs text-ink-faint">
                        {countryOf(r) !== 'KR' && `${COUNTRY_LABEL[countryOf(r)]} · `}
                        {kindLabel(r)} · {r.sggName ?? '소재지 미확인'}
                      </span>
                    </button>
                  </li>
                ))
              )}
            </ul>
          )}
        </div>
      ) : (
        <p className="hidden min-w-0 flex-1 truncate text-xs text-ink-mute md:block">
          {view === 'univ' ? '주요 21개 대학의 학부 · 대학원 학과 (대학알리미 2025)' : '한국 · 일본 · 중국 · 미국의 의료 체계와 의사 양성 경로'}
        </p>
      )}

      {onMap && (
        <dl className="ml-auto hidden shrink-0 items-baseline gap-3 text-2xs text-ink-mute xl:flex">
          <div className="flex items-baseline gap-1">
            <dt>표시</dt>
            <dd className="text-sm font-semibold tabular-nums text-ink">{shown.length.toLocaleString('ko-KR')}</dd>
            <dd className="text-ink-faint">/ {total.toLocaleString('ko-KR')}</dd>
          </div>
          <div className="flex items-baseline gap-1 border-l border-line pl-3">
            <dt>기준일</dt>
            <dd className="tabular-nums">{AS_OF_LABEL}</dd>
          </div>
        </dl>
      )}

      <button
        onClick={onOpenAbout}
        className="ml-auto shrink-0 rounded-lg border border-line px-2.5 py-1 text-xs text-ink-soft transition-colors hover:border-line-strong hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand xl:ml-0"
      >
        데이터 정보
      </button>
    </header>
  )
}
