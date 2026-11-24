import type { Country, Institution } from '../types'
import { computeStats, COUNTRY_LABEL, TRAIT_SHORT, TRAITS_BY_COUNTRY } from '../lib/domain'
import { useStore } from '../store'

export function StatsBar({ shown }: { shown: Institution[] }) {
  const data = useStore((s) => s.data)
  const trainedIds = useStore((s) => s.trainedIds)
  const filters = useStore((s) => s.filters)
  const removeSubRegion = useStore((s) => s.removeSubRegion)
  const toggleTrait = useStore((s) => s.toggleTrait)
  const clearFilters = useStore((s) => s.clearFilters)
  if (!data) return null

  const s = computeStats(shown, data, trainedIds)
  const has = (c: Country) => filters.countries.includes(c)
  const multi = filters.countries.length > 1
  const byCountry: Record<Country, number> = { KR: s.korea, JP: s.japan, CN: s.china, US: s.usa }
  const subById = new Map(data.regions.subRegions.map((x) => [x.id, x]))
  const chips: Array<{ key: string; label: string; onRemove: () => void }> = [
    ...filters.subRegions.map((id) => ({
      key: `r:${id}`,
      label: subById.get(id)?.name ?? id,
      onRemove: () => removeSubRegion(id),
    })),
    ...filters.traits.map((t) => ({
      key: `t:${t}`,
      label: TRAIT_SHORT[t],
      onRemove: () => toggleTrait(t),
    })),
  ]

  return (
    <div className="shrink-0 border-b border-line bg-paper-raised">
      {/* 좁은 화면에서는 줄바꿈 대신 가로 스크롤로 한 줄을 유지해 지도 높이를 지킨다 */}
      <dl className="flex items-center gap-x-4 gap-y-1 overflow-x-auto px-3 py-1.5 md:px-4">
        <Item label="기관" value={s.total} strong />
        {multi &&
          (['KR', 'JP', 'CN', 'US'] as Country[]).filter(has).map((c) => (
            <Item key={c} label={COUNTRY_LABEL[c]} value={byCountry[c]} />
          ))}
        <Divider />
        <Item label="병원" value={s.hospitals} />
        <Item label="대학" value={s.schools} />
        {s.dentalHospitals + s.dentalSchools > 0 && (
          <>
            <Item label="치과병원" value={s.dentalHospitals} />
            <Item label="치과대학" value={s.dentalSchools} />
          </>
        )}
        {has('KR') && (
          <>
            <Group label={multi ? '한국' : null} />
            <Item label="상급종합" value={s.tertiary} />
            <Item label="권역응급" value={s.emergency} />
            <Item label="대학병원" value={s.universityHospitals} />
            <Item label="인턴 정원·모집 자료" value={s.withIntern} />
            <Item label="레지던트 정원·모집 자료" value={s.withResident} />
          </>
        )}
        {has('JP') && (
          <>
            <Group label={multi ? '일본' : null} />
            <Item label="特定機能病院" value={s.jpTokutei} />
            <Item label="大学病院 本院" value={s.jpUnivMain} />
            <Item label="分院" value={s.jpUnivBranch} />
          </>
        )}
        {(['CN', 'US'] as Country[]).filter(has).map((c) => (
          <span key={c} className="contents">
            <Group label={multi ? COUNTRY_LABEL[c] : null} />
            {TRAITS_BY_COUNTRY[c].map((t) => (
              <Item key={t} label={TRAIT_SHORT[t]} value={s.intlTraits[t] ?? 0} />
            ))}
          </span>
        ))}
        {s.coordUnverified > 0 && <Item label="좌표 미확인" value={s.coordUnverified} muted />}
      </dl>
      {chips.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto border-t border-line/70 px-3 py-1.5 md:flex-wrap md:overflow-visible md:px-4">
          <span className="mr-0.5 shrink-0 whitespace-nowrap text-2xs text-ink-faint">적용 중</span>
          {chips.map((c) => (
            <button
              key={c.key}
              onClick={c.onRemove}
              className="group inline-flex shrink-0 items-center gap-1 rounded-full bg-brand-soft px-2.5 py-0.5 text-2xs font-medium text-brand transition-colors hover:bg-brand hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
            >
              {c.label}
              <span aria-hidden="true" className="opacity-60 group-hover:opacity-100">×</span>
              <span className="sr-only">필터 해제</span>
            </button>
          ))}
          <button onClick={clearFilters} className="ml-1 shrink-0 text-2xs text-ink-mute underline-offset-2 hover:underline">
            모두 지우기
          </button>
        </div>
      )}
    </div>
  )
}

function Divider() {
  return <span className="h-3.5 w-px shrink-0 bg-line-strong" aria-hidden="true" />
}

/** 여러 나라를 함께 볼 때 나라별 통계 앞에 붙는 작은 머리표 */
function Group({ label }: { label: string | null }) {
  if (!label) return <Divider />
  return (
    <span className="shrink-0 self-center rounded-md bg-paper-sunk px-1.5 py-0.5 text-[10px] font-semibold text-ink-mute">
      {label}
    </span>
  )
}

function Item({ label, value, strong, muted }: { label: string; value: number; strong?: boolean; muted?: boolean }) {
  return (
    <div className="flex shrink-0 items-baseline gap-1">
      <dt className={'whitespace-nowrap text-2xs ' + (muted ? 'text-amber-700' : 'text-ink-mute')}>{label}</dt>
      <dd
        className={
          'tabular-nums ' +
          (strong ? 'text-base font-bold text-ink' : muted ? 'text-[13px] font-semibold text-amber-700' : 'text-[13px] font-semibold text-ink-soft')
        }
      >
        {value.toLocaleString('ko-KR')}
      </dd>
    </div>
  )
}
