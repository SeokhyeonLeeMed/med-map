import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { AboutDialog } from './components/AboutDialog'
import { DetailPanel } from './components/DetailPanel'
import { FilterPanel } from './components/FilterPanel'
import { Header } from './components/Header'
import { Legend } from './components/Legend'
import { MapView } from './components/MapView'
import { StatsBar } from './components/StatsBar'
import { SystemsView } from './components/SystemsView'
import { UnivView } from './components/UnivView'
import { applyFilters } from './lib/domain'
import { selectedInstitution, useStore } from './store'

// 수련 탭은 첫 화면에 필요 없어 처음 열 때 받는다.
const TrainingView = lazy(() => import('./components/TrainingView').then((m) => ({ default: m.TrainingView })))

export default function App() {
  const state = useStore()
  const [aboutOpen, setAboutOpen] = useState(false)
  // 좁은 화면의 상세 시트: 지도 절반(기본) ↔ 화면 가득
  const [sheetFull, setSheetFull] = useState(false)
  const { status, error, data, filters, trainedIds, searchIndex, filterPanelOpen, view } = state

  useEffect(() => {
    void state.load()
    const onPop = () => state.applyUrl(window.location.search)
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
    // 최초 1회만 실행한다. store 액션은 안정적인 참조다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const shown = useMemo(
    () => (data ? applyFilters(data, filters, { trainedIds, searchIndex }) : []),
    [data, filters, trainedIds, searchIndex],
  )
  const selected = selectedInstitution(state)
  const total = data ? data.hospitals.length + data.schools.length : 0
  const onMap = view === 'map'

  if (status === 'loading') return <Skeleton />
  if (status === 'error' || !data) return <ErrorScreen message={error} />

  return (
    <div className="flex h-dvh flex-col bg-paper text-ink">
      <Header shown={shown} onOpenAbout={() => setAboutOpen(true)} />
      {onMap && <StatsBar shown={shown} total={total} />}

      <div className="relative flex min-h-0 flex-1">
        {/* 지도는 다시 만들지 않도록 다른 화면 아래에 그대로 둔다 */}
        {!onMap && (
          <div className="absolute inset-0 z-30">
            {view === 'univ' ? (
              <UnivView />
            ) : view === 'training' ? (
              <Suspense fallback={<div className="grid h-full place-items-center bg-paper-raised text-sm text-ink-mute">불러오는 중…</div>}>
                <TrainingView />
              </Suspense>
            ) : (
              <SystemsView />
            )}
          </div>
        )}

        {/* 필터: 데스크톱은 고정 열, 좁은 화면은 드로어 */}
        <div
          className={
            'z-20 w-[280px] shrink-0 border-r border-line bg-paper-raised transition-transform ' +
            'max-lg:absolute max-lg:inset-y-0 max-lg:left-0 max-lg:shadow-panel ' +
            (filterPanelOpen ? 'lg:block ' : 'lg:hidden ') +
            (filterPanelOpen ? 'max-lg:translate-x-0' : 'max-lg:-translate-x-full')
          }
        >
          <FilterPanel />
        </div>
        {filterPanelOpen && (
          <button
            className="absolute inset-0 z-10 bg-ink/25 lg:hidden"
            aria-label="필터 닫기"
            onClick={() => state.setFilterPanelOpen(false)}
          />
        )}

        <div className="relative min-w-0 flex-1">
          <MapView shown={shown} />
          <Legend />
          <button
            onClick={() => state.setFilterPanelOpen(!filterPanelOpen)}
            aria-expanded={filterPanelOpen}
            className="absolute left-3 top-3 z-10 hidden h-8 items-center gap-1.5 rounded border border-line-strong/70 bg-paper-raised px-2.5 text-xs font-medium text-ink-soft shadow-float transition-colors hover:border-ink-faint hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand md:inline-flex"
          >
            <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
              <path d="M2 3.5h12L9.5 9v3.5l-3 1V9z" strokeLinejoin="round" />
            </svg>
            {filterPanelOpen ? '필터 접기' : '필터 펼치기'}
          </button>
          {shown.length === 0 && (
            <div className="pointer-events-none absolute inset-x-0 top-16 z-10 flex justify-center px-4">
              <p className="pointer-events-auto max-w-sm rounded border border-line-strong/70 bg-paper-raised p-3 text-center text-xs leading-relaxed text-ink-soft shadow-float">
                조건에 맞는 기관이 없습니다. 권역이나 병원 특성을 하나씩 해제해 보세요.
                <button onClick={state.clearFilters} className="ml-1 text-brand underline">
                  필터 초기화
                </button>
              </p>
            </div>
          )}
        </div>

        {/* 상세: 데스크톱은 오른쪽 열, 좁은 화면은 하단 시트 */}
        {selected && (
          <div
            className={
              'z-20 flex shrink-0 flex-col overflow-hidden border-line bg-paper-raised ' +
              'lg:w-[400px] lg:border-l ' +
              'max-lg:absolute max-lg:inset-x-0 max-lg:bottom-0 max-lg:top-auto max-lg:rounded-t-lg max-lg:border-t max-lg:shadow-panel ' +
              (sheetFull ? 'max-lg:h-full max-lg:rounded-none' : 'max-lg:h-[55%]')
            }
          >
            <button
              onClick={() => setSheetFull(!sheetFull)}
              aria-label={sheetFull ? '상세 정보 줄이기' : '상세 정보 크게 보기'}
              aria-expanded={sheetFull}
              className="grid h-5 shrink-0 place-items-center focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand lg:hidden"
            >
              <span className="h-1 w-9 rounded-full bg-line-strong" aria-hidden="true" />
            </button>
            <div className="min-h-0 flex-1">
              <DetailPanel institution={selected} />
            </div>
          </div>
        )}
      </div>
      {aboutOpen && <AboutDialog onClose={() => setAboutOpen(false)} />}
    </div>
  )
}

function Skeleton() {
  return (
    <div className="flex h-dvh flex-col bg-paper" aria-busy="true" aria-live="polite">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line bg-paper-raised px-4">
        <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width={24} height={24} className="h-6 w-6" />
        <span className="text-[15px] font-bold tracking-tight text-ink">메디컬 맵</span>
      </div>
      <div className="h-9 shrink-0 border-b border-line bg-paper-raised" />
      <div className="flex min-h-0 flex-1">
        <div className="hidden w-[280px] shrink-0 space-y-2 border-r border-line bg-paper-raised p-4 lg:block">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="h-5 animate-pulse rounded bg-paper-sunk" />
          ))}
        </div>
        <div className="grid flex-1 place-items-center">
          <p className="text-sm text-ink-mute">데이터를 불러오는 중입니다…</p>
        </div>
      </div>
    </div>
  )
}

function ErrorScreen({ message }: { message: string | null }) {
  return (
    <div className="grid h-dvh place-items-center bg-paper px-6">
      <div className="max-w-md text-center">
        <h1 className="text-base font-semibold text-ink">데이터를 불러오지 못했습니다</h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-soft">{message ?? '알 수 없는 오류'}</p>
        <p className="mt-3 text-xs leading-relaxed text-ink-mute">
          개발 서버에서 띄웠다면 <code className="rounded bg-paper-sunk px-1">npm run build:data</code> 로 데이터를 먼저
          생성했는지 확인해 주세요. 배포본이라면 잠시 뒤 새로고침해 보세요.
        </p>
        <button
          onClick={() => window.location.reload()}
          className="mt-4 rounded border border-brand bg-brand px-3 py-1.5 text-sm text-white"
        >
          새로고침
        </button>
      </div>
    </div>
  )
}
