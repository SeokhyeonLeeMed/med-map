import { useEffect, useRef, useState } from 'react'
import type { Country } from '../types'
import {
  COMPARISON,
  COMPARISON_NOTE,
  HEALTH_SYSTEMS,
  STAGE_LABEL,
  type HealthSystem,
  type Stage,
  type StageKind,
  type Track,
} from '../lib/healthSystems'
import { useStore } from '../store'

type Tab = 'compare' | Country

const ACCENT: Record<Country, string> = { KR: '#1f5f4f', JP: '#b4432f', CN: '#b7791f', US: '#2b5d8f' }

const STAGE_STYLE: Record<StageKind, string> = {
  prep: 'bg-[#e6ebe8] text-ink-soft',
  school: 'bg-brand text-white',
  intern: 'bg-[#3f8f78] text-white',
  resident: 'bg-[#a5d3c4] text-ink',
  fellow: 'border border-dashed border-[#7fb5a4] bg-[#eef7f3] text-ink-soft',
}

export function SystemsView() {
  const [tab, setTab] = useState<Tab>('compare')
  const scrollRef = useRef<HTMLDivElement>(null)
  const system = HEALTH_SYSTEMS.find((s) => s.code === tab)

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 })
  }, [tab])

  return (
    <div ref={scrollRef} className="h-full overflow-y-auto bg-paper-raised" data-testid="systems-view">
      <div className="sticky top-0 z-10 border-b border-line bg-paper-raised">
        <div className="mx-auto flex max-w-5xl gap-5 overflow-x-auto px-4" role="tablist" aria-label="의료 체계 나라 선택">
          <TabButton on={tab === 'compare'} onClick={() => setTab('compare')} label="한눈에 비교" />
          {HEALTH_SYSTEMS.map((s) => (
            <TabButton key={s.code} on={tab === s.code} onClick={() => setTab(s.code)} label={s.name} color={ACCENT[s.code]} />
          ))}
        </div>
      </div>
      <div className="mx-auto max-w-5xl px-4 pb-16 pt-6">
        {system ? <CountryPage system={system} /> : <ComparePage onPick={setTab} />}
      </div>
    </div>
  )
}

function TabButton({ on, onClick, label, color }: { on: boolean; onClick: () => void; label: string; color?: string }) {
  return (
    <button
      role="tab"
      aria-selected={on}
      onClick={onClick}
      className={
        '-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 py-2.5 text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand ' +
        (on ? 'border-ink font-semibold text-ink' : 'border-transparent font-medium text-ink-mute hover:text-ink')
      }
    >
      {color && <span className="h-2 w-2 rounded-[2px]" style={{ background: color }} aria-hidden="true" />}
      {label}
    </button>
  )
}

function Card({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-line pb-7 pt-5">
      <h3 className="text-base font-semibold tracking-tight text-ink">{title}</h3>
      {hint && <p className="mt-0.5 text-xs leading-relaxed text-ink-mute">{hint}</p>}
      <div className="mt-4">{children}</div>
    </section>
  )
}

// ---------------------------------------------------------------- 비교

function ComparePage({ onPick }: { onPick: (c: Country) => void }) {
  return (
    <>
      <header className="pb-6">
        <h2 className="text-[22px] font-bold tracking-tight text-ink sm:text-2xl">네 나라의 의료 체계와 의사가 되는 길</h2>
        <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-ink-soft">
          누가 의료비를 내고, 환자는 어디로 가며, 의사는 몇 년을 어떻게 수련하는지 한국·일본·중국·미국을 나란히 봅니다. 나라를 고르면 도식과 자세한 설명이 나옵니다.
        </p>
      </header>

      {/* 나라 고르기: 카드 대신 선으로 나눈 한 줄 */}
      <div className="mb-8 grid border-y border-line sm:grid-cols-2 lg:grid-cols-4">
        {HEALTH_SYSTEMS.map((s, i) => (
          <button
            key={s.code}
            onClick={() => onPick(s.code)}
            className={
              'group px-4 py-3.5 text-left transition-colors hover:bg-paper focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand ' +
              (i > 0 ? 'max-sm:border-t sm:border-l ' : '') +
              (i === 2 ? 'sm:max-lg:border-l-0 sm:max-lg:border-t ' : '') +
              (i === 3 ? 'sm:max-lg:border-t ' : '') +
              'border-line'
            }
          >
            <span className="flex items-baseline gap-2">
              <span className="h-2 w-2 shrink-0 self-center rounded-[2px]" style={{ background: ACCENT[s.code] }} aria-hidden="true" />
              <span className="text-[15px] font-semibold text-ink group-hover:underline group-hover:underline-offset-2">{s.name}</span>
              <span className="text-xs text-ink-faint">{s.native}</span>
            </span>
            <span className="mt-1 block text-xs leading-relaxed text-ink-soft">{s.headline}</span>
          </button>
        ))}
      </div>

      <Card title="고교 졸업 뒤 의사가 되기까지" hint="나라별 표준 경로를 같은 시간 축에 놓았습니다. 숫자 표식은 시험과 면허 같은 관문입니다.">
        <PathChart rows={HEALTH_SYSTEMS.map((s) => ({ title: s.name, sub: s.tracks[0].name, color: ACCENT[s.code], track: s.tracks[0] }))} />
      </Card>

      <Card title="제도 비교표">
        <div className="-mx-1 overflow-x-auto px-1">
          <table className="w-full min-w-[640px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-line-strong text-left">
                <th scope="col" className="w-40 py-2 pr-3 text-xs font-medium text-ink-mute">항목</th>
                {HEALTH_SYSTEMS.map((s) => (
                  <th key={s.code} scope="col" className="py-2 pr-3 font-semibold">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-[2px]" style={{ background: ACCENT[s.code] }} aria-hidden="true" />
                      {s.name}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {COMPARISON.map((row) => (
                <tr key={row.label} className="border-b border-line/70 last:border-0">
                  <th scope="row" className="py-2 pr-3 text-left text-xs font-medium text-ink-mute">{row.label}</th>
                  {HEALTH_SYSTEMS.map((s) => (
                    <td key={s.code} className="py-2 pr-3 text-[13px] leading-snug text-ink-soft">{row.values[s.code]}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-2xs leading-relaxed text-ink-faint">{COMPARISON_NOTE}</p>
      </Card>
    </>
  )
}

// ---------------------------------------------------------------- 나라별

function CountryPage({ system: s }: { system: HealthSystem }) {
  const setView = useStore((x) => x.setView)
  const setCountries = useStore((x) => x.setCountries)
  const accent = ACCENT[s.code]
  return (
    <>
      <header className="pb-7">
        <div>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium" style={{ color: accent }}>{s.native}</p>
              <h2 className="mt-0.5 text-2xl font-bold tracking-tight text-ink">{s.name} · {s.headline}</h2>
            </div>
            <button
              onClick={() => {
                setCountries([s.code])
                setView('map')
              }}
              className="h-8 shrink-0 rounded border border-line-strong px-3 text-xs font-medium text-ink-soft transition-colors hover:border-brand hover:text-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
            >
              지도에서 {s.name} 보기
            </button>
          </div>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-soft">{s.summary}</p>
          <dl className="mt-5 grid grid-cols-2 gap-y-4 border-t border-line pt-4 lg:grid-cols-4">
            {s.facts.map((f, i) => (
              <div key={f.label} className={'pr-3 ' + (i % 2 ? 'border-l border-line pl-4 ' : '') + (i % 4 === 2 ? 'lg:border-l lg:pl-4' : '')}>
                <dt className="text-xs text-ink-mute">{f.label}</dt>
                <dd className="mt-0.5 text-xl font-bold tracking-tight text-ink">{f.value}</dd>
                {f.note && <dd className="text-[10px] leading-snug text-ink-faint">{f.note}</dd>}
              </div>
            ))}
          </dl>
        </div>
      </header>

      <Card title="돈의 흐름" hint={s.funding.model}>
        <FundingFlow system={s} accent={accent} />
      </Card>

      <div className="grid gap-x-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <Card title="의료 전달 체계">
          <TierDiagram system={s} accent={accent} />
        </Card>
        <Card title="환자가 병원에 가는 방식">
          <p className="text-sm leading-relaxed text-ink-soft">{s.funding.patient}</p>
          <h4 className="mt-4 text-xs font-semibold text-ink-mute">진료비 지불</h4>
          <p className="mt-1 text-sm leading-relaxed text-ink-soft">{s.funding.payment}</p>
        </Card>
      </div>

      <Card title="의사가 되는 경로" hint="가로축은 고교 졸업 뒤 지난 햇수입니다. 기간이 과목에 따라 다른 구간은 대표값으로 그렸습니다.">
        <PathChart rows={s.tracks.map((t) => ({ title: t.name, sub: t.note, color: accent, track: t }))} />
      </Card>

      <Card title="단계별 설명">
        <ol className="relative space-y-4 border-l-2 border-line pl-5">
          {s.steps.map((st, i) => (
            <li key={st.title} className="relative">
              <span
                className="absolute -left-[31px] top-0 grid h-5 w-5 place-items-center rounded-full text-[10px] font-bold text-white"
                style={{ background: accent }}
                aria-hidden="true"
              >
                {i + 1}
              </span>
              <h4 className="flex flex-wrap items-baseline gap-x-2 text-sm font-semibold text-ink">
                {st.title}
                {st.period && <span className="text-xs font-normal text-ink-mute">{st.period}</span>}
              </h4>
              <p className="mt-0.5 text-sm leading-relaxed text-ink-soft">{st.body}</p>
            </li>
          ))}
        </ol>
      </Card>

      <div className="grid gap-x-10 md:grid-cols-2">
        <Card title="다른 경로">
          <dl className="space-y-3">
            {s.extras.map((e) => (
              <div key={e.title}>
                <dt className="text-sm font-semibold text-ink">{e.title}</dt>
                <dd className="mt-0.5 text-sm leading-relaxed text-ink-soft">{e.body}</dd>
              </div>
            ))}
          </dl>
        </Card>
        <Card title="최근 변화">
          <ul className="space-y-3">
            {s.recent.map((r) => (
              <li key={r.text} className="flex gap-3">
                <span className="w-16 shrink-0 text-xs font-semibold" style={{ color: accent }}>{r.when}</span>
                <span className="text-sm leading-relaxed text-ink-soft">{r.text}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <details className="border-t border-line pt-5 text-sm">
        <summary className="cursor-pointer select-none font-medium text-ink-soft">출처 {s.sources.length}건</summary>
        <ul className="mt-2 space-y-1">
          {s.sources.map((x) => (
            <li key={x.url}>
              <a className="text-xs text-brand underline-offset-2 hover:underline" href={x.url} target="_blank" rel="noreferrer">{x.title}</a>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-2xs leading-relaxed text-ink-faint">2026-11-24 기준으로 정리한 개요입니다. 입시·면허 요건은 자주 바뀌므로 실제 지원 전에는 각 기관의 공식 안내를 확인하세요.</p>
      </details>
    </>
  )
}

// ---------------------------------------------------------------- 도식

function FundingFlow({ system: s, accent }: { system: HealthSystem; accent: string }) {
  return (
    <div className="grid items-stretch gap-2 lg:grid-cols-[minmax(0,3fr)_auto_minmax(0,5fr)_auto_minmax(0,3fr)]" role="img" aria-label={`${s.name}의 의료 재원 흐름: 재원에서 보험자를 거쳐 의료기관으로`}>
      <FlowColumn title="재원">
        {s.funding.sources.map((x) => (
          <div key={x} className="rounded-md bg-paper px-2.5 py-2 text-xs leading-snug text-ink-soft">{x}</div>
        ))}
      </FlowColumn>
      <FlowArrow />
      <FlowColumn title="보험자">
        {s.funding.payers.map((p) => (
          <div key={p.name} className="rounded-md border px-2.5 py-2" style={{ borderColor: `${accent}40`, background: `${accent}0d` }}>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[13px] font-semibold text-ink">{p.name}</span>
              {p.share && <span className="shrink-0 text-xs font-bold" style={{ color: accent }}>{p.share}</span>}
            </div>
            <p className="mt-0.5 text-2xs leading-snug text-ink-mute">{p.who}</p>
          </div>
        ))}
      </FlowColumn>
      <FlowArrow />
      <FlowColumn title="의료기관">
        {[...s.tiers].reverse().map((t) => (
          <div key={t.level} className="rounded-md bg-paper px-2.5 py-2 text-xs leading-snug text-ink-soft">
            <span className="mr-1 font-semibold text-ink">{t.level}</span>
            {t.name}
          </div>
        ))}
      </FlowColumn>
    </div>
  )
}

function FlowColumn({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <h4 className="text-2xs font-semibold text-ink-mute">{title}</h4>
      {children}
    </div>
  )
}

function FlowArrow() {
  return (
    <div className="flex items-center justify-center text-ink-faint" aria-hidden="true">
      <svg viewBox="0 0 24 24" className="h-5 w-5 rotate-90 lg:rotate-0" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M4 12h15M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  )
}

function TierDiagram({ system: s, accent }: { system: HealthSystem; accent: string }) {
  const n = s.tiers.length
  return (
    <>
      <div className="flex flex-col items-center gap-1" role="img" aria-label={`${s.name}의 의료기관 단계`}>
        {s.tiers.map((t, i) => {
          const top = 42 + (58 * i) / n
          const bottom = 42 + (58 * (i + 1)) / n
          return (
            <div
              key={t.level}
              className="flex h-[58px] w-full flex-col items-center justify-center px-[14%] text-center text-white"
              style={{
                background: accent,
                opacity: 1 - i * 0.2,
                clipPath: `polygon(${50 - top / 2}% 0, ${50 + top / 2}% 0, ${50 + bottom / 2}% 100%, ${50 - bottom / 2}% 100%)`,
              }}
            >
              <span className="text-[11px] font-semibold leading-tight">{t.level}</span>
              <span className="max-w-full truncate text-xs font-bold leading-tight">{t.name}</span>
            </div>
          )
        })}
      </div>
      <dl className="mt-3 space-y-1.5">
        {s.tiers.map((t) => (
          <div key={t.level} className="flex gap-2 text-xs leading-relaxed">
            <dt className="w-9 shrink-0 font-semibold text-ink">{t.level}</dt>
            <dd className="text-ink-soft">{t.desc}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2.5 rounded-md bg-paper px-2.5 py-2 text-2xs leading-relaxed text-ink-mute">{s.tierNote}</p>
    </>
  )
}

interface ChartRow {
  title: string
  sub?: string
  color: string
  track: Track
}

/** 단계를 햇수 비례 막대로, 시험·면허를 번호 표식으로 그린다. */
function PathChart({ rows }: { rows: ChartRow[] }) {
  const span = (t: Track) => t.stages.reduce((a, x) => a + x.years, 0)
  const max = Math.max(...rows.map((r) => span(r.track)), 12)
  const ticks = Array.from({ length: Math.floor(max / 2) + 1 }, (_, i) => i * 2)
  const pct = (v: number) => `${(v / max) * 100}%`
  return (
    <div>
      <div className="-mx-1 overflow-x-auto px-1 pb-1">
        <div className="min-w-[640px] space-y-5">
          {rows.map((r) => {
            let at = 0
            return (
              <figure key={r.title + (r.sub ?? '')}>
                <figcaption className="mb-1.5 flex flex-wrap items-baseline gap-x-2">
                  <span className="h-2 w-2 self-center rounded-full" style={{ background: r.color }} aria-hidden="true" />
                  <span className="text-[13px] font-semibold text-ink">{r.title}</span>
                  {r.sub && <span className="text-xs text-ink-mute">{r.sub}</span>}
                </figcaption>
                <div className="relative pt-3.5">
                  {r.track.gates.map((g, i) => (
                    <span
                      key={g.label}
                      className={
                        'absolute top-0 z-[1] grid h-[18px] w-[18px] -translate-x-1/2 place-items-center rounded-full border-2 border-white text-[9px] font-bold shadow-sm ' +
                        (g.license ? 'bg-alert text-white' : 'bg-ink text-white')
                      }
                      style={{ left: pct(g.at) }}
                      title={g.label}
                      aria-hidden="true"
                    >
                      {i + 1}
                    </span>
                  ))}
                  <div className="flex h-9 gap-px overflow-hidden rounded-md">
                    {r.track.stages.map((st: Stage) => {
                      const left = at
                      at += st.years
                      return (
                        <div
                          key={`${st.label}-${left}`}
                          className={'flex min-w-0 flex-col items-center justify-center px-1 text-center ' + STAGE_STYLE[st.kind]}
                          style={{ width: pct(st.years) }}
                          title={`${st.label} ${st.range ?? `${st.years}년`}`}
                        >
                          <span className="max-w-full truncate text-[11px] font-semibold leading-tight">{st.label}</span>
                          <span className="max-w-full truncate text-[10px] leading-tight opacity-85">{st.range ?? `${st.years}년`}</span>
                        </div>
                      )
                    })}
                  </div>
                </div>
                <ol className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5">
                  {r.track.gates.map((g, i) => (
                    <li key={g.label} className="inline-flex items-center gap-1 text-2xs text-ink-soft">
                      <span className={'grid h-3.5 w-3.5 place-items-center rounded-full text-[8px] font-bold text-white ' + (g.license ? 'bg-alert' : 'bg-ink')} aria-hidden="true">
                        {i + 1}
                      </span>
                      {g.label}
                      {g.license && <span className="font-semibold text-alert">면허</span>}
                      <span className="text-ink-faint">{g.at}년차</span>
                    </li>
                  ))}
                </ol>
              </figure>
            )
          })}
          <div className="relative h-5 border-t border-line-strong" aria-hidden="true">
            {ticks.map((t) => (
              <span
                key={t}
                className={
                  'absolute top-1 text-[10px] text-ink-faint ' +
                  (t === 0 ? '' : t >= max ? '-translate-x-full' : '-translate-x-1/2')
                }
                style={{ left: pct(t) }}
              >
                {t === 0 ? '고교 졸업' : `${t}년`}
              </span>
            ))}
          </div>
        </div>
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
        {(Object.keys(STAGE_LABEL) as StageKind[]).map((k) => (
          <li key={k} className="inline-flex items-center gap-1.5 text-2xs text-ink-mute">
            <span className={'h-2.5 w-4 rounded-sm ' + STAGE_STYLE[k]} aria-hidden="true" />
            {STAGE_LABEL[k]}
          </li>
        ))}
      </ul>
    </div>
  )
}
