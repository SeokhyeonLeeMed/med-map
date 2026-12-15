import type { Country, Institution } from '../types'
import { computeStats, COUNTRY_LABEL, TRAIT_SHORT, TRAITS_BY_COUNTRY } from '../lib/domain'
import { useStore } from '../store'

export function StatsBar({ shown, total }: { shown: Institution[]; total: number }) {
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

  const filtered = s.total !== total

  return (
    <div className="shrink-0 border-b border-line bg-paper-raised">
      {/* 좁은 화면에서는 줄바꿈 대신 가로 스크롤로 한 줄을 유지해 지도 높이를 지킨다 */}
      <dl className="flex h-9 items-center gap-x-4 overflow-x-auto px-3 md:px-4">
        <Item label="기관" value={s.total} strong suffix={filtered ? `/ ${total.toLocaleString('ko-KR')}` : undefined} />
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
            <Item label="인턴 수련" value={s.withIntern} title="인턴 정원·모집 자료가 있는 병원" />
            <Item label="레지던트 수련" value={s.withResident} title="레지던트 정원·모집 자료가 있는 병원·대학" />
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
          <span className="mr-0.5 shrink-0 whitespace-nowrap text-2xs text-ink-mute">적용 중</span>
          {chips.map((c) => (
            <button
              key={c.key}
              onClick={c.onRemove}
              className="group inline-flex h-6 shrink-0 items-center gap-1 rounded-sm border border-brand/40 bg-brand-tint pl-2 pr-1.5 text-2xs font-medium text-brand transition-colors hover:border-brand hover:bg-brand hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
            >
              {c.label}
              <svg viewBox="0 0 12 12" className="h-2.5 w-2.5 opacity-60 group-hover:opacity-100" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                <path d="M3 3l6 6M9 3l-6 6" strokeLinecap="round" />
              </svg>
              <span className="sr-only">필터 해제</span>
            </button>
          ))}
          <button onClick={clearFilters} className="ml-1 shrink-0 text-2xs text-ink-mute underline underline-offset-2 hover:text-ink">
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

/** 여러 나라를 함께 볼 때 나라별 통계 앞에 붙는 머리표 */
function Group({ label }: { label: string | null }) {
  if (!label) return <Divider />
  return (
    <>
      <Divider />
      <span className="-ml-1.5 shrink-0 text-2xs font-semibold text-ink">{label}</span>
    </>
  )
}

function Item({
  label,
  value,
  strong,
  muted,
  suffix,
  title,
}: {
  label: string
  value: number
  strong?: boolean
  muted?: boolean
  suffix?: string
  title?: string
}) {
  return (
    <div className="flex shrink-0 items-baseline gap-1.5" title={title}>
      <dt className={'whitespace-nowrap text-xs ' + (muted ? 'text-amber-700' : strong ? 'font-medium text-ink' : 'text-ink-mute')}>{label}</dt>
      <dd
        className={
          'tabular-nums ' +
          (strong ? 'text-sm font-bold text-ink' : muted ? 'text-[13px] font-semibold text-amber-700' : 'text-[13px] font-semibold text-ink-soft')
        }
      >
        {value.toLocaleString('ko-KR')}
      </dd>
      {suffix && <dd className="text-xs tabular-nums text-ink-faint">{suffix}</dd>}
    </div>
  )
}
