import { useEffect, useRef, useState } from 'react'
import type { Institution } from '../types'
import { COUNTRY_LABEL, countryOf, isHospital, kindLabel, rankedSearch } from '../lib/domain'
import { latestQuotaYear } from '../lib/training'
import { useStore, type AppView } from '../store'

const AS_OF_LABEL = '2026-10-29'
const BASE = import.meta.env.BASE_URL

/** 화면 폭이 기준 이상인지. 검색창을 한 곳에만 그리려고 쓴다(같은 id 가 둘 생기지 않게). */
function useMinWidth(px: number): boolean {
  const query = `(min-width: ${px}px)`
  const [match, setMatch] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const on = () => setMatch(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [query])
  return match
}

export function Header({ shown, onOpenAbout }: { shown: Institution[]; onOpenAbout: () => void }) {
  const query = useStore((s) => s.filters.query)
  const setQuery = useStore((s) => s.setQuery)
  const select = useStore((s) => s.select)
  const view = useStore((s) => s.view)
  const setView = useStore((s) => s.setView)
  const filterPanelOpen = useStore((s) => s.filterPanelOpen)
  const coverage = useStore((s) => s.coverage)
  const setFilterPanelOpen = useStore((s) => s.setFilterPanelOpen)
  const [open, setOpen] = useState(false)
  const [cursor, setCursor] = useState(0)
  const boxRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const searchIndex = useStore((s) => s.searchIndex)
  const wide = useMinWidth(768)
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

  const year = latestQuotaYear(coverage)
  const views: Array<{ id: AppView; label: string }> = [
    { id: 'map', label: '지도' },
    { id: 'training', label: `${year} 수련` },
    { id: 'systems', label: '의료 체계' },
    { id: 'univ', label: '대학 학과' },
  ]

  const search = (
    <div ref={boxRef} className="relative min-w-0 flex-1">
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
        placeholder="기관명 · 약칭 · 지역 · 관련 대학"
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
        className="h-8 w-full rounded border border-line bg-paper py-1 pl-8 pr-9 text-sm transition-colors placeholder:text-ink-faint hover:border-line-strong focus:border-brand focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/15"
      />
      <kbd className="pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 rounded-sm border border-line px-1 font-sans text-[10px] leading-4 text-ink-faint md:block" aria-hidden="true">
        /
      </kbd>
      {open && query.trim() !== '' && (
        <ul
          id="search-results"
          role="listbox"
          className="absolute left-0 right-0 top-full z-40 mt-1 max-h-80 overflow-y-auto rounded border border-line-strong bg-paper-raised py-1 shadow-panel"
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
                  className={'flex w-full items-center gap-2 px-3 py-1.5 text-left ' + (i === cursor ? 'bg-brand-soft' : '')}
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
                  <span className="min-w-0 flex-1 truncate text-[13px]">{r.officialName}</span>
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
  )

  return (
    <header className="z-30 shrink-0 border-b border-line bg-paper-raised">
      <div className="flex h-12 items-stretch gap-3 px-3 md:gap-5 md:px-4">
        <div className="flex shrink-0 items-center gap-2">
          <img src={`${BASE}favicon.svg`} alt="" width={24} height={24} className="h-6 w-6 shrink-0" />
          {/* 좁은 화면에서는 로고만 보이고 이름은 화면 읽기 프로그램에만 읽힌다. 화면 전환 단추 자리를 내준다. */}
          <h1 className="sr-only text-[15px] font-bold tracking-tight text-ink sm:not-sr-only">메디컬 맵</h1>
        </div>

        <nav className="-mb-px flex min-w-0 items-stretch overflow-x-auto" aria-label="화면 전환">
          {views.map((v) => (
            <button
              key={v.id}
              onClick={() => setView(v.id)}
              aria-current={view === v.id ? 'page' : undefined}
              className={
                'shrink-0 border-b-2 px-2 text-[13px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand sm:px-3 sm:text-sm ' +
                (view === v.id ? 'border-brand font-semibold text-ink' : 'border-transparent font-medium text-ink-mute hover:text-ink')
              }
            >
              {v.label}
            </button>
          ))}
        </nav>

        {onMap ? (
          wide && <div className="flex min-w-0 flex-1 items-center md:max-w-md lg:max-w-lg">{search}</div>
        ) : (
          <p className="hidden min-w-0 flex-1 items-center truncate text-xs text-ink-mute lg:flex">
            {view === 'univ'
              ? '주요 21개 대학의 학부 · 대학원 학과 (대학알리미 2025)'
              : view === 'training'
                ? `한국 전공의 정원 · 대한병원협회 수련환경평가본부 정원 통보`
                : '한국 · 일본 · 중국 · 미국의 의료 체계와 의사 양성 경로'}
          </p>
        )}

        <div className="ml-auto flex shrink-0 items-center gap-3">
          {onMap && (
            <span className="hidden text-2xs text-ink-faint xl:inline">
              기준일 <span className="tabular-nums text-ink-mute">{AS_OF_LABEL}</span>
            </span>
          )}
          <button
            onClick={onOpenAbout}
            aria-label="데이터 정보"
            className="inline-flex h-8 items-center gap-1.5 rounded border border-line px-2 text-xs text-ink-soft transition-colors hover:border-line-strong hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand sm:px-2.5"
          >
            <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
              <circle cx="8" cy="8" r="6.2" />
              <path d="M8 7.2v4M8 4.9v.1" strokeLinecap="round" />
            </svg>
            <span className="hidden sm:inline">데이터 정보</span>
          </button>
        </div>
      </div>

      {/* 좁은 화면: 필터 단추와 검색창을 둘째 줄에 */}
      {onMap && !wide && (
        <div className="flex items-center gap-2 border-t border-line/70 px-3 py-2">
          <button
            onClick={() => setFilterPanelOpen(!filterPanelOpen)}
            aria-expanded={filterPanelOpen}
            aria-label="필터 패널 접기/펼치기"
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded border border-line px-2 text-xs text-ink-soft transition-colors hover:border-line-strong hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
          >
            <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <path d="M2 3.5h12L9.5 9v3.5l-3 1V9z" strokeLinejoin="round" />
            </svg>
            필터
          </button>
          {search}
        </div>
      )}
    </header>
  )
}
