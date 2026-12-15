import { useEffect, useMemo, useState } from 'react'
import type { Dataset, Hospital, Institution, MedicalSchool, SourceRef } from '../types'
import {
  activeEmergency,
  activeTertiary,
  isHospital,
  collegeLabel,
  networksOf,
  pastEmergency,
  recruitmentFor,
  type RecruitmentSummary,
  universityGroups,
} from '../lib/domain'
import { JP_STAFF_ROWS } from '../lib/japan'
import { assetUrl, useStore } from '../store'
import { latestQuotaYear } from '../lib/training'

type Tab = '개요' | '수련' | '진료조직' | '관련기관' | '출처'

export function DetailPanel({ institution }: { institution: Institution }) {
  const data = useStore((s) => s.data)!
  const select = useStore((s) => s.select)
  const [tab, setTab] = useState<Tab>('개요')

  // Esc 로 상세 패널을 닫는다. 검색창이나 입력에 포커스가 있을 때는 그쪽이 먼저 처리한다.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement
      if (e.key !== 'Escape' || el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return
      // 위에 열린 대화상자가 있으면 그쪽이 먼저 닫히도록 둔다.
      if (document.querySelector('[role="dialog"]')) return
      select(null)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [select])
  const hospital = isHospital(institution)
  const japan = institution.country === 'JP'
  // 미국·중국은 제도가 달라 빌드 때 정한 항목(intl)을 그대로 보여 준다.
  const intl = !!institution.intl
  // 예방의학과처럼 의과대학이 모집 단위인 경우가 있어, 자료가 있는 대학에도 수련 탭을 둔다.
  const schoolHasTraining = !hospital && (data.recruitment[institution.id]?.length ?? 0) > 0
  // 일본은 수련 정보를 싣지 않는다(조사 범위 밖).
  const tabs: Tab[] = intl
    ? ['개요', '관련기관', '출처']
    : japan
    ? hospital
      ? ['개요', '진료조직', '관련기관', '출처']
      : ['개요', '관련기관', '출처']
    : hospital
      ? ['개요', '수련', '진료조직', '관련기관', '출처']
      : schoolHasTraining
        ? ['개요', '수련', '관련기관', '출처']
        : ['개요', '관련기관', '출처']
  // 병원에서 '진료조직' 탭을 보다가 의과대학으로 넘어가면 그 탭이 없다. 빈 화면 대신 개요를 보여 준다.
  const activeTab: Tab = tabs.includes(tab) ? tab : '개요'
  // 로고 파일을 못 읽으면 머리글자 표식으로 돌아간다. 기관마다 따로 기억한다.
  const [logoFailed, setLogoFailed] = useState<string | null>(null)
  const showLogo = !!institution.logo && logoFailed !== institution.id
  // 의과·치과대학이 함께 있는 대학은 하나의 대학으로 보이고, 단과대학 탭으로 오간다.
  const group = hospital ? undefined : universityGroups(data.schools).get(institution.id)

  return (
    <aside className="flex h-full flex-col bg-paper-raised" aria-label="기관 상세 정보">
      <header className="border-b border-line px-4 pb-3.5 pt-4">
        <div className="flex items-start gap-3">
          {!showLogo && <Monogram institution={institution} />}
          <div className="min-w-0 flex-1">
            {showLogo && (
              <img
                key={institution.id}
                src={assetUrl(institution.logo!)}
                alt={`${institution.officialName} 로고`}
                onError={() => setLogoFailed(institution.id)}
                title={isHospital(institution) ? institution.logoNote : undefined}
                className={
                  'mb-2 h-12 w-auto max-w-full object-contain object-left lg:h-16' +
                  (institution.logoOnDark ? ' rounded bg-[#26313d] px-2 py-1.5' : '')
                }
              />
            )}
            {showLogo && isHospital(institution) && institution.logoNote && (
              <p className="-mt-1 mb-1.5 text-[10px] text-ink-faint">소속 대학 로고</p>
            )}
            <h2 className="text-base font-bold leading-snug tracking-tight text-ink">
              {group ? group.universityName : institution.officialName}
            </h2>
            {!group && institution.englishName && (
              <p className="text-2xs leading-snug text-ink-mute" lang="en" data-testid="english-name">
                {institution.englishName}
              </p>
            )}
            <p className="mt-0.5 text-2xs text-ink-mute">
              {institution.sggName ?? '소재지 미확인'}
              {hospital && institution.commonName !== institution.officialName && ` · ${institution.commonName}`}
            </p>
          </div>
          <button
            onClick={() => select(null)}
            aria-label="상세 패널 닫기"
            className="-mr-1 -mt-1 rounded p-1.5 text-ink-mute hover:bg-paper-sunk hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
          >
            <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d="M3.5 3.5 L12.5 12.5 M12.5 3.5 L3.5 12.5" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <Badges institution={institution} hideKind={!!group} />
        {group && (
          <div className="mt-2.5" role="tablist" aria-label="단과대학">
            <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${group.members.length}, minmax(0, 1fr))` }}>
              {group.members.map((m) => {
                const on = m.id === institution.id
                const dental = m.discipline === 'dental'
                return (
                  <button
                    key={m.id}
                    role="tab"
                    aria-selected={on}
                    // 탭을 바꾸면 그 단과대학 위치를 지도 가운데로 옮긴다.
                    onClick={() => !on && select(m.id, true, true)}
                    className={
                      'rounded border px-2 py-1.5 text-xs transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand ' +
                      (on
                        ? dental
                          ? 'border-dental bg-dental text-white font-semibold'
                          : 'border-school bg-school text-white font-semibold'
                        : 'border-line-strong bg-paper text-ink-soft hover:border-ink-faint')
                    }
                  >
                    {collegeLabel(m)}
                  </button>
                )
              })}
            </div>
            <p className="mt-1 text-2xs text-ink-faint">
              {group.sameCampus
                ? '같은 캠퍼스에 있어 지도에는 대학 하나로 표시합니다. 탭을 고르면 그 단과대학 위치로 옮깁니다.'
                : '캠퍼스가 달라 지도에는 단과대학마다 따로 표시합니다. 탭을 고르면 그 캠퍼스로 옮깁니다.'}
            </p>
          </div>
        )}
      </header>

      <nav className="flex shrink-0 gap-0.5 border-b border-line px-2" role="tablist">
        {tabs.map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={activeTab === t}
            onClick={() => setTab(t)}
            className={
              '-mb-px border-b-2 px-2.5 py-2 text-xs transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand ' +
              (activeTab === t ? 'border-brand font-semibold text-ink' : 'border-transparent text-ink-mute hover:text-ink')
            }
          >
            {t}
          </button>
        ))}
      </nav>

      <div className="flex-1 overflow-y-auto px-4 py-3 text-sm">
        {activeTab === '개요' &&
          (intl ? (
            <IntlOverview institution={institution} />
          ) : hospital ? (
            japan ? <JapanHospitalOverview h={institution} /> : <HospitalOverview h={institution} />
          ) : (
            <SchoolOverview s={institution} />
          ))}
        {activeTab === '수련' && <Training institutionId={institution.id} data={data} />}
        {activeTab === '진료조직' &&
          hospital &&
          (japan ? <JapanOrganization h={institution} /> : <Organization h={institution} data={data} />)}
        {activeTab === '관련기관' && <Related institution={institution} data={data} />}
        {activeTab === '출처' && <Sources institution={institution} data={data} />}
      </div>
    </aside>
  )
}

/** 미국·중국 기관의 개요. 항목은 scripts/us_build.py · cn_build.py 가 정한다. */
function IntlOverview({ institution: x }: { institution: Institution }) {
  const hospital = isHospital(x)
  const web = hospital ? x.homepage : x.universityUrl
  return (
    <dl>
      {x.intl!.rows.map((r) => (
        <Field key={r.label} label={r.label}>
          {r.value}
          {r.note && <p className="text-2xs leading-snug text-ink-faint">{r.note}</p>}
        </Field>
      ))}
      {hospital && x.address.value && <Field label="주소">{x.address.value}</Field>}
      {hospital && x.phone && <Field label="전화">{x.phone}</Field>}
      {hospital && x.beds.length > 0 && (
        <Field label="병상 수">
          <span className="text-[15px] font-semibold tabular-nums">{x.beds[0].value.toLocaleString('ko-KR')}</span>
          <span className="ml-1 text-2xs text-ink-mute">{x.beds[0].kind} · {x.beds[0].asOf} 기준</span>
        </Field>
      )}
      {!hospital && x.founded.value && (
        <Field label="설립·인증">
          <span className="tabular-nums">{x.founded.value}</span>
          {x.founded.note && <p className="text-2xs leading-snug text-ink-faint">{x.founded.note}</p>}
        </Field>
      )}
      <Field label="소재지">{x.sggName ?? <Unknown />}</Field>
      {web && (
        <Field label="홈페이지">
          <a className="break-all text-brand underline" href={web} target="_blank" rel="noreferrer">{web}</a>
        </Field>
      )}
      <Field label="위치">
        {x.coord.lat != null && (
          <span className="text-2xs tabular-nums text-ink-mute">{x.coord.lat.toFixed(4)}, {x.coord.lon!.toFixed(4)}</span>
        )}
        {x.coord.precision !== 'exact' && <span className="ml-1 text-2xs text-amber-700">근사 위치</span>}
        {x.coord.note && <p className="text-2xs leading-snug text-ink-faint">{x.coord.note}</p>}
      </Field>
    </dl>
  )
}

function Monogram({ institution }: { institution: Institution }) {
  return (
    <div
      className={
        'grid h-12 w-12 shrink-0 place-items-center rounded-lg border text-[13px] font-semibold ' +
        (isHospital(institution)
          ? 'border-brand/25 bg-brand-soft text-brand'
          : 'border-school/25 bg-[#f5efe4] text-school')
      }
      aria-hidden="true"
    >
      {monogramText(institution.officialName)}
    </div>
  )
}

/** 영문 이름은 머리글자 둘, 그 밖에는 앞 두 글자 */
function monogramText(name: string): string {
  const clean = name.replace(/^(의료법인|재단법인|학교법인|사회복지법인|国立大学法人|公立大学法人|学校法人|国立研究開発法人|地方独立行政法人|公益財団法人)\s*/, '')
  if (/^[A-Za-z]/.test(clean)) {
    const words = clean.split(/[\s-]+/).filter((w) => /^[A-Z]/.test(w))
    return (words.length > 1 ? words[0][0] + words[1][0] : clean.slice(0, 2)).toUpperCase()
  }
  return clean.slice(0, 2)
}

function Badges({ institution, hideKind = false }: { institution: Institution; hideKind?: boolean }) {
  if (institution.intl) {
    const country = institution.country === 'CN' ? '중국' : '미국'
    const dental = institution.discipline === 'dental'
    return (
      <div className="mt-2 flex flex-wrap gap-1">
        <Badge tone="plain">{country}</Badge>
        {institution.intl.badges.map((b, i) => (
          <Badge key={b} tone={i === 0 ? (dental ? 'dental' : isHospital(institution) ? 'brand' : 'school') : 'plain'}>{b}</Badge>
        ))}
        {institution.coord.status !== '확인됨' && <Badge tone="warn">좌표 {institution.coord.status}</Badge>}
      </div>
    )
  }
  if (!isHospital(institution)) {
    return (
      <div className="mt-2 flex flex-wrap gap-1">
        {institution.country === 'JP' && <Badge tone="plain">일본</Badge>}
        {!hideKind && (
          <Badge tone={institution.discipline === 'dental' ? 'dental' : 'school'}>{institution.schoolKind}</Badge>
        )}
        {institution.jp?.establishmentType && <Badge tone="plain">{institution.jp.establishmentType}</Badge>}
      </div>
    )
  }
  if (institution.country === 'JP') {
    const jp = institution.jp
    return (
      <div className="mt-2 flex flex-wrap gap-1">
        <Badge tone="plain">일본</Badge>
        {jp?.tokutei && <Badge tone="brand">特定機能病院{jp.tokutei.category !== 'その他' ? ` ${jp.tokutei.category}` : ''}</Badge>}
        {jp?.role && <Badge tone="plain">{jp.role === '本院' ? '大学病院 本院' : `大学病院 ${jp.role}`}</Badge>}
        {institution.discipline === 'dental' && <Badge tone="dental">{jp?.roleLabel ?? '歯科 병원'}</Badge>}
        {institution.discipline === 'both' && <Badge tone="dental">医歯 통합 (歯科 부문)</Badge>}
        {institution.coord.status !== '확인됨' && <Badge tone="warn">좌표 {institution.coord.status}</Badge>}
      </div>
    )
  }
  const t = activeTertiary(institution)
  const e = activeEmergency(institution)
  return (
    <div className="mt-2 flex flex-wrap gap-1">
      {institution.discipline === 'dental' && <Badge tone="dental">치과병원</Badge>}
      {t && <Badge tone="brand">상급종합병원</Badge>}
      {e.length > 0 && <Badge tone="alert">권역응급의료센터</Badge>}
      {institution.universityRelations.length > 0 && <Badge tone="plain">대학병원</Badge>}
      {institution.institutionKind && <Badge tone="plain">{institution.institutionKind}</Badge>}
      {institution.coord.status !== '확인됨' && <Badge tone="warn">좌표 {institution.coord.status}</Badge>}
    </div>
  )
}

function Badge({
  tone,
  children,
}: {
  tone: 'brand' | 'alert' | 'plain' | 'school' | 'dental' | 'warn'
  children: React.ReactNode
}) {
  const cls = {
    brand: 'border-brand/30 bg-brand-soft text-brand',
    alert: 'border-alert/25 bg-[#fbeceb] text-alert',
    plain: 'border-line-strong bg-paper-sunk text-ink-soft',
    school: 'border-school/25 bg-[#f5efe4] text-school',
    dental: 'border-dental/25 bg-[#e9f0f7] text-dental',
    warn: 'border-amber-300 bg-amber-50 text-amber-800',
  }[tone]
  return <span className={`rounded-sm border px-1.5 py-0.5 text-2xs font-medium ${cls}`}>{children}</span>
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[84px_1fr] gap-x-3 gap-y-0.5 border-b border-line/70 py-2 last:border-0">
      <dt className="text-xs leading-5 text-ink-mute">{label}</dt>
      <dd className="min-w-0 leading-5">{children}</dd>
    </div>
  )
}

function Unknown({ what = '미확인' }: { what?: string }) {
  return <span className="text-ink-faint">{what}</span>
}

function HospitalOverview({ h }: { h: Hospital }) {
  const t = activeTertiary(h)
  const e = activeEmergency(h)
  const past = pastEmergency(h)
  return (
    <dl>
      <Field label="종별">
        {h.hiraKind ? (
          <>
            <span className="font-semibold">{h.hiraKind}</span>
            <span className="ml-1 text-2xs text-ink-mute">심평원 공시 종별 · {h.address.asOf ?? ''} 기준</span>
          </>
        ) : (
          <Unknown what="종별 미확인" />
        )}
      </Field>
      <Field label="지정">
        {t ? (
          <span>
            상급종합병원 <span className="text-2xs text-ink-mute">({t.term}, {t.validFrom}~{t.validTo}, {t.careRegion})</span>
          </span>
        ) : (
          <Unknown what="상급종합병원 지정 없음" />
        )}
      </Field>
      <Field label="권역응급">
        {e.length === 0 ? (
          <Unknown what="현재 지정 없음" />
        ) : (
          <ul className="space-y-0.5">
            {e.map((x) => (
              <li key={x.termId}>
                관할 <strong className="font-semibold">{x.emergencyRegionName}</strong>{' '}
                <span className="text-2xs text-ink-mute">({x.validFrom}~{x.validTo})</span>
                {x.newlyDesignated && <span className="ml-1 text-2xs text-brand">신규</span>}
                {x.pendingUntil && <span className="ml-1 text-2xs text-amber-700">조건부 ~{x.pendingUntil}</span>}
              </li>
            ))}
          </ul>
        )}
        {past.length > 0 && (
          <ul className="mt-1 space-y-0.5">
            {past.map((x) => (
              <li key={x.termId} className="text-2xs text-ink-faint">
                지난 지정 · {x.emergencyRegionName} ({x.validFrom}~{x.validTo})
              </li>
            ))}
          </ul>
        )}
      </Field>
      <Field label="주소">
        {h.address.value ? (
          <>
            <span>{h.address.value}</span>
            {h.address.postcode && <span className="ml-1 text-2xs text-ink-mute">({h.address.postcode})</span>}
          </>
        ) : (
          <Unknown what="공식 주소 미확인" />
        )}
        {h.coord.lat != null && (
          <div className="text-2xs text-ink-faint">
            {h.coord.lat.toFixed(5)}, {h.coord.lon!.toFixed(5)}
            {h.coord.precision && h.coord.precision !== 'exact' && ` · ${h.coord.precision}`}
          </div>
        )}
        {h.coord.note && <p className="text-2xs leading-snug text-ink-faint">{h.coord.note}</p>}
      </Field>
      {h.phone && <Field label="전화">{h.phone}</Field>}
      <Field label="병상 수">
        {h.beds.length === 0 ? (
          <Unknown />
        ) : (
          h.beds.map((b, i) => (
            <div key={i} className={i > 0 ? 'mt-1' : ''}>
              <span className="text-[15px] font-semibold tabular-nums">{b.value.toLocaleString('ko-KR')}</span>
              <span className="ml-1 text-2xs text-ink-mute">{b.kind} · {b.asOf} 기준 · {b.status}</span>
              {b.note && <p className="text-2xs leading-snug text-ink-faint">{b.note}</p>}
            </div>
          ))
        )}
        {h.bedDetail && Object.keys(h.bedDetail.breakdown).length > 0 && (
          <ul className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-2xs text-ink-mute">
            {Object.entries(h.bedDetail.breakdown).map(([k, v]) => (
              <li key={k}>
                {k} <span className="tabular-nums text-ink-soft">{v}</span>
              </li>
            ))}
          </ul>
        )}
      </Field>
      <Field label="개설일">{h.openedOn ?? <Unknown />}</Field>
      <Field label="연혁">
        {h.history.value ? (
          <span className="text-xs leading-relaxed">
            {h.history.value}
            <span className="ml-1 text-2xs text-ink-mute">({h.history.status})</span>
          </span>
        ) : (
          <Unknown what="서술형 연혁 미확인" />
        )}
      </Field>
      <Field label="홈페이지">{h.homepage ? <a className="text-brand underline" href={h.homepage} target="_blank" rel="noreferrer">{h.homepage}</a> : <Unknown />}</Field>
    </dl>
  )
}

function JapanHospitalOverview({ h }: { h: Hospital }) {
  const jp = h.jp!
  return (
    <dl>
      <Field label="구분">
        {jp.roleLabel ?? '대학과 무관한 병원'}
        {jp.university && <span className="ml-1 text-2xs text-ink-mute">· {jp.university}</span>}
        {jp.roleNote && <p className="text-2xs leading-snug text-ink-faint">{jp.roleNote}</p>}
      </Field>
      <Field label="特定機能病院">
        {jp.tokutei ? (
          <span>
            {jp.tokutei.category === 'その他' ? '그 밖의 특정기능병원' : `특정기능병원 ${jp.tokutei.category}`}
            <span className="ml-1 text-2xs text-ink-mute">
              ({jp.tokutei.approvedOn ?? '승인일 미확인'} 승인 · {jp.tokutei.asOf} 명부)
            </span>
          </span>
        ) : (
          <Unknown what="승인 없음" />
        )}
      </Field>
      <Field label="설치 주체">{jp.establisher ?? <Unknown />}</Field>
      <Field label="주소">
        {h.address.value ?? <Unknown what="주소 미확인" />}
        {h.coord.lat != null && (
          <div className="text-2xs text-ink-faint">
            {h.coord.lat.toFixed(5)}, {h.coord.lon!.toFixed(5)}
          </div>
        )}
        {h.coord.note && <p className="text-2xs leading-snug text-ink-faint">{h.coord.note}</p>}
      </Field>
      <Field label="병상 (정원)">
        {h.bedDetail ? (
          <>
            <span className="text-[15px] font-semibold tabular-nums">{h.bedDetail.total.toLocaleString('ko-KR')}</span>
            <span className="ml-1 text-2xs text-ink-mute">許可病床 · {h.bedDetail.asOf} 기준</span>
            <ul className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-2xs text-ink-mute">
              {Object.entries(h.bedDetail.breakdown).map(([k, v]) => (
                <li key={k}>
                  {k} <span className="tabular-nums text-ink-soft">{v}</span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <Unknown />
        )}
      </Field>
      <Field label="의사 수">
        {jp.staff?.doctorsFull != null ? (
          <>
            <span className="text-[15px] font-semibold tabular-nums">{Math.round(jp.staff.doctorsFull)}</span>
            <span className="ml-1 text-2xs text-ink-mute">상근 · {jp.staffAsOf} 기준 (진료조직 탭에 전체 의료인)</span>
          </>
        ) : (
          <Unknown />
        )}
      </Field>
      <Field label="개설">
        {jp.founded.value ? (
          <>
            <span className="font-num">{jp.founded.value}</span>
            <span className="ml-1 text-2xs text-ink-mute">({jp.founded.status})</span>
            {jp.founded.note && <p className="text-2xs leading-snug text-ink-faint">{jp.founded.note}</p>}
          </>
        ) : (
          <Unknown />
        )}
      </Field>
      <Field label="홈페이지">
        {h.homepage ? (
          <a className="break-all text-brand underline" href={h.homepage} target="_blank" rel="noreferrer">
            {h.homepage}
          </a>
        ) : (
          <Unknown />
        )}
      </Field>
    </dl>
  )
}

/** 일본 병원의 조직(진료과)과 의료인 수. 과목별 전문의 수는 공개 자료에 없다. */
function JapanOrganization({ h }: { h: Hospital }) {
  const jp = h.jp!
  const depts = h.departments.items
  const fmt = (v: number | null | undefined) => (v == null ? '—' : Number.isInteger(v) ? v : v.toFixed(1))
  return (
    <div className="space-y-4">
      <section>
        <h4 className="mb-1.5 text-xs font-semibold">의료인 수</h4>
        {jp.staff ? (
          <>
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-line text-2xs text-ink-mute">
                  <th scope="col" className="py-1 text-left font-medium">직종</th>
                  <th scope="col" className="py-1 text-right font-medium">상근</th>
                  <th scope="col" className="py-1 text-right font-medium">비상근 (상근 환산)</th>
                </tr>
              </thead>
              <tbody>
                {JP_STAFF_ROWS.map((r) => (
                  <tr key={r.key} className="border-b border-line/60">
                    <td className="py-1">{r.label}</td>
                    <td className="py-1 text-right tabular-nums">{fmt(jp.staff![`${r.key}Full`])}</td>
                    <td className="py-1 text-right tabular-nums">{fmt(jp.staff![`${r.key}Part`])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-1.5 text-2xs leading-relaxed text-ink-faint">
              病床機能報告 施設票의 '施設全体' 값({jp.staffAsOf} 시점)입니다. 한국 자료의 '총 의사 수'와 집계 기준이 달라 바로
              견주지 마세요.
              {jp.staffNote && ` ${jp.staffNote}`}
            </p>
          </>
        ) : (
          <p className="text-xs text-ink-faint">미확인 — 病床機能報告에 이 병원의 보고가 없습니다.</p>
        )}
      </section>
      <section>
        <h4 className="mb-1.5 flex items-baseline gap-2 text-xs font-semibold">
          진료과목
          {depts.length > 0 && <span className="text-2xs font-normal text-ink-mute">{depts.length}개</span>}
        </h4>
        {depts.length === 0 ? (
          <p className="text-xs text-ink-faint">미확인</p>
        ) : (
          <ul className="flex flex-wrap gap-1">
            {depts.map((d) => (
              <li key={d.name} className="rounded-sm border border-line bg-paper px-1.5 py-0.5 text-2xs text-ink-soft">
                {d.name}
              </li>
            ))}
          </ul>
        )}
        {h.departments.note && <p className="mt-1.5 text-2xs leading-relaxed text-ink-faint">{h.departments.note}</p>}
      </section>
    </div>
  )
}

function SchoolOverview({ s }: { s: MedicalSchool }) {
  return (
    <dl>
      <Field label="구분">{s.schoolKind}</Field>
      <Field label="소재지">{s.sggName ?? <Unknown />}</Field>
      <Field label="설립">
        {s.founded.value ? (
          <>
            <span className="font-num">{s.founded.value}</span>
            {s.founded.status !== '확인됨' && <span className="ml-1 text-2xs text-ink-mute">({s.founded.status})</span>}
            {s.founded.note && <p className="text-2xs leading-snug text-ink-faint">{s.founded.note}</p>}
          </>
        ) : (
          <Unknown />
        )}
      </Field>
      {s.quota.map((q) => (
        <Field key={q.admissionYear} label={`${q.admissionYear}학년도`}>
          {q.value == null ? (
            <Unknown />
          ) : (
            <>
              <span className="text-[15px] font-semibold tabular-nums">{q.value}</span>
              <span className="ml-1 text-2xs text-ink-mute">명 · {q.kind}</span>
            </>
          )}
          {q.note && <p className="text-2xs leading-snug text-ink-faint">{q.note}</p>}
        </Field>
      ))}
      <Field label="대학">
        {s.universityUrl ? <a className="text-brand underline" href={s.universityUrl} target="_blank" rel="noreferrer">{s.universityUrl}</a> : <Unknown />}
      </Field>
      {s.country !== 'JP' && (
        <Field label={s.discipline === 'dental' ? '치과대학' : '의과대학'}>
          {s.schoolUrl ? <a className="text-brand underline" href={s.schoolUrl} target="_blank" rel="noreferrer">{s.schoolUrl}</a> : <Unknown />}
        </Field>
      )}
      <Field label="위치 정밀도">
        <span className="text-2xs text-ink-mute">{s.coord.precision ?? s.coord.status}</span>
        {s.coord.note && <p className="text-2xs leading-snug text-ink-faint">{s.coord.note}</p>}
      </Field>
    </dl>
  )
}

function Training({ institutionId, data }: { institutionId: string; data: Dataset }) {
  const state = useStore((s) => s.recruitmentState)
  const retry = useStore((s) => s.loadRecruitment)
  const summaries = useMemo(() => recruitmentFor(institutionId, data), [institutionId, data])
  const select = useStore((s) => s.select)
  const setView = useStore((s) => s.setView)
  const coverage = useStore((s) => s.coverage)

  if (state === 'loading' || state === 'idle') {
    return (
      <div className="space-y-2" aria-busy="true">
        <p className="text-xs text-ink-mute">정원·모집 자료를 불러오는 중입니다…</p>
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-5 animate-pulse rounded bg-paper-sunk" />
        ))}
      </div>
    )
  }
  if (state === 'error') {
    return (
      <p className="rounded border border-alert/30 bg-[#fbeceb] p-3 text-xs leading-relaxed text-alert">
        정원·모집 자료를 불러오지 못했습니다.{' '}
        <button onClick={() => void retry()} className="underline">
          다시 시도
        </button>
      </p>
    )
  }
  if (summaries.length === 0) {
    return (
      <p className="rounded border border-line bg-paper-sunk p-3 text-xs leading-relaxed text-ink-mute">
        이 기관의 전공의 정원·모집 자료를 확보하지 못했습니다. 0명이라는 뜻이 아니라 <strong>자료 미확인</strong> 상태입니다.
      </p>
    )
  }
  return (
    <div className="space-y-4">
      <p className="flex items-center justify-between gap-2 border-b border-line pb-2 text-2xs text-ink-mute">
        전국 정원과 견주어 보려면
        <button
          onClick={() => setView('training')}
          className="shrink-0 rounded-sm border border-line-strong px-2 py-0.5 text-2xs font-medium text-ink-soft hover:border-brand hover:text-brand"
        >
          {latestQuotaYear(coverage)} 수련 탭 열기
        </button>
      </p>
      {summaries.length > 1 && <YearSummary summaries={summaries} />}
      {summaries.map((s, idx) => (
        // 시점이 여럿이라 가장 최근 것만 펼쳐 두고 나머지는 접는다.
        <details key={`${s.unitId}-${s.year}-${s.term}`} open={idx === 0} className="group">
          <summary className="mb-2 cursor-pointer list-none">
          <h4 className="flex flex-wrap items-baseline gap-x-2 text-xs font-semibold">
            <span className="text-ink-faint transition-transform group-open:rotate-90">›</span>
            <span>{s.year}년 {s.term}</span>
            {s.status !== '확인됨' && (
              <span className="rounded-sm border border-amber-300 bg-amber-50 px-1 py-px text-[10px] font-normal text-amber-800">
                {s.status}
              </span>
            )}
            {s.integratedTraining && (
              <span className="rounded-sm border border-line-strong px-1 py-px text-[10px] font-normal text-ink-mute">
                통합수련 · 모집 단위 「{s.unitName}」
              </span>
            )}
            <span className="ml-auto text-2xs font-normal text-ink-mute">
              인턴 {s.intern.quota ?? '—'} · 레지던트 {s.resident.total ?? '—'}
            </span>
          </h4>
          </summary>
          {s.integratedTraining && (
            <p className="mb-2 text-2xs leading-snug text-ink-faint">
              이 수치는 병원 하나가 아니라 통합수련 단위 전체의 모집인원입니다. 소속 병원:{' '}
              {s.memberHospitalIds.map((id, i) => {
                const m = data.hospitals.find((x) => x.id === id)
                return m ? (
                  <span key={id}>
                    {i > 0 && ', '}
                    <button className="text-brand underline" onClick={() => select(id)}>{m.commonName}</button>
                  </span>
                ) : null
              })}
            </p>
          )}
          <div className="mb-2 grid grid-cols-2 gap-2">
            <Stat label={`인턴 ${s.quotaKind}`} value={s.intern.quota} unit="명" unknown={s.intern.quota == null} />
            <Stat label={`레지던트 ${s.quotaKind}`} value={s.resident.total} unit="명" unknown={s.resident.total == null} />
          </div>
          {s.resident.total !== null && !s.resident.specialtyBreakdownKnown && (
            <p className="mb-2 text-2xs leading-snug text-ink-faint">전공과별 내역은 확인하지 못했습니다. 위 수치는 총원입니다.</p>
          )}
          {s.breakdown && (
            <ul className="mb-2 flex flex-wrap gap-x-3 gap-y-0.5 text-2xs text-ink-mute">
              {Object.entries(s.breakdown).map(([k, v]) => (
                <li key={k}>
                  {k} <span className="tabular-nums text-ink-soft">{v}</span>
                </li>
              ))}
            </ul>
          )}
          {s.resident.bySpecialty.length > 0 && (
            <table className="w-full border-collapse text-xs">
              <caption className="pb-1 text-left text-2xs text-ink-mute">전공과별 {s.quotaKind}</caption>
              <thead>
                <tr className="border-b border-line text-2xs text-ink-mute">
                  <th scope="col" className="py-1 text-left font-medium">전공과</th>
                  <th scope="col" className="py-1 text-right font-medium">{s.quotaKind}</th>
                  <th scope="col" className="py-1 text-right font-medium">탄력운영</th>
                </tr>
              </thead>
              <tbody>
                {s.resident.bySpecialty.map((r) => (
                  <tr key={r.specialty} className="border-b border-line/60">
                    <td className="py-1">{r.specialty}</td>
                    <td className="py-1 text-right tabular-nums">{r.quota}</td>
                    <td className="py-1 text-right text-2xs text-ink-mute">{r.flexible ? '가능' : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="mt-2 text-2xs leading-snug text-ink-faint">
            {s.quotaKind} 0명은 확인된 값이며 미확인과 다릅니다. 지원자 수·합격자 수·실제 임용 인원은 모두 미확인입니다.
            정원과 실제 모집인원은 서로 다른 지표입니다.
            {s.sourceIds.length > 0 && <> 출처: {s.sourceIds.map((id) => sourceTitle(data, id)).join(' · ')}</>}
          </p>
        </details>
      ))}
    </div>
  )
}

/** 연도별 추이를 한눈에 보는 작은 표. 아래 상세 블록보다 먼저 보여 준다. */
function YearSummary({ summaries }: { summaries: RecruitmentSummary[] }) {
  const rows = [...summaries].sort((a, b) => a.year - b.year || a.term.localeCompare(b.term, 'ko'))
  const max = Math.max(...rows.flatMap((s) => [s.intern.quota ?? 0, s.resident.total ?? 0]), 1)
  return (
    <section className="rounded border border-line bg-paper p-2.5">
      <h4 className="mb-1.5 text-2xs font-semibold uppercase tracking-wider text-ink-faint">연도별 추이</h4>
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="border-b border-line text-2xs text-ink-mute">
            <th scope="col" className="py-1 text-left font-medium">연도·학기</th>
            <th scope="col" className="py-1 text-left font-medium">지표</th>
            <th scope="col" className="py-1 text-right font-medium">인턴</th>
            <th scope="col" className="py-1 text-right font-medium">레지던트</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={`${s.year}-${s.term}-${s.unitId ?? ''}`} className="border-b border-line/60">
              <td className="py-1 whitespace-nowrap">{s.year} {s.term}</td>
              <td className="py-1 text-2xs text-ink-mute">{s.quotaKind}</td>
              <td className="py-1 text-right">
                <Bar value={s.intern.quota} max={max} />
              </td>
              <td className="py-1 text-right">
                <Bar value={s.resident.total} max={max} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-1.5 text-2xs leading-snug text-ink-faint">
        '정원'은 한 해에 배정된 수, '모집인원'은 한 차례 모집에서 뽑는 수입니다. 두 지표를 바로 견주지 마세요.
      </p>
    </section>
  )
}

function Bar({ value, max }: { value: number | null; max: number }) {
  if (value == null) return <span className="text-2xs text-ink-faint">—</span>
  const pct = Math.max(2, Math.round((value / max) * 100))
  return (
    <span className="inline-flex items-center justify-end gap-1.5">
      <span className="hidden h-1.5 rounded-sm bg-brand/25 sm:block" style={{ width: `${pct * 0.5}px` }} />
      <span className="tabular-nums">{value}</span>
    </span>
  )
}

function sourceTitle(data: Dataset, id: string): string {
  return data.sources.find((s) => s.id === id)?.title ?? id
}

function Stat({ label, value, unit, unknown }: { label: string; value: number | null; unit: string; unknown: boolean }) {
  return (
    <div className="rounded border border-line bg-paper px-2.5 py-2">
      <div className="text-2xs text-ink-mute">{label}</div>
      {unknown ? (
        <div className="mt-0.5 text-sm text-ink-faint">미확인</div>
      ) : (
        <div className="mt-0.5 text-xl font-semibold leading-none tabular-nums text-ink">
          {value}
          <span className="ml-0.5 text-2xs font-normal text-ink-mute">{unit}</span>
        </div>
      )}
    </div>
  )
}

function Organization({ h, data }: { h: Hospital; data: Dataset }) {
  // 모집 공고에 나온 전공과목. 진료과목 전체와 다르므로 따로 표시한다.
  const recruited = useMemo(() => {
    const set = new Set<string>()
    for (const r of data.recruitment[h.id] ?? []) {
      if (r.specialty && r.specialty !== '전공과별 미확인') set.add(r.specialty)
    }
    return set
  }, [h.id, data])

  const depts = h.departments.items
  const withSpecialists = depts.filter((d) => (d.specialists ?? 0) > 0)
  const withoutSpecialists = depts.filter((d) => !d.specialists)
  const st = h.staffing

  return (
    <div className="space-y-4">
      <section>
        <h4 className="mb-1.5 flex items-baseline gap-2 text-xs font-semibold">
          진료과목
          {depts.length > 0 && (
            <span className="text-2xs font-normal text-ink-mute">{depts.length}개 과목</span>
          )}
        </h4>
        {depts.length === 0 ? (
          <p className="text-xs text-ink-faint">{h.departments.status} — 심평원 신고 진료과목을 확인하지 못했습니다.</p>
        ) : (
          <>
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-line text-2xs text-ink-mute">
                  <th scope="col" className="py-1 text-left font-medium">과목</th>
                  <th scope="col" className="py-1 text-right font-medium">전문의 수</th>
                  <th scope="col" className="py-1 text-right font-medium">전공의 정원·모집</th>
                </tr>
              </thead>
              <tbody>
                {withSpecialists.map((d) => (
                  <tr key={d.code + d.name} className="border-b border-line/60">
                    <td className="py-1">{d.name}</td>
                    <td className="py-1 text-right tabular-nums">{d.specialists}</td>
                    <td className="py-1 text-right text-2xs text-ink-mute">{recruited.has(d.name) ? '있음' : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {withoutSpecialists.length > 0 && (
              <div className="mt-2">
                <p className="mb-1 text-2xs text-ink-mute">전문의 수가 0으로 신고된 과목 {withoutSpecialists.length}개</p>
                <ul className="flex flex-wrap gap-1">
                  {withoutSpecialists.map((d) => (
                    <li
                      key={d.code + d.name}
                      className="rounded-sm border border-line bg-paper px-1.5 py-0.5 text-2xs text-ink-faint"
                    >
                      {d.name}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {h.departments.note && (
              <p className="mt-1.5 text-2xs leading-relaxed text-ink-faint">{h.departments.note}</p>
            )}
          </>
        )}
      </section>

      <section>
        <h4 className="mb-1.5 text-xs font-semibold">인력</h4>
        {st.status === '미확인' ? (
          <p className="text-xs text-ink-faint">미확인 — 공식 자료로 확인한 인력 수가 없습니다.</p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2">
              <Stat label="총 의사 수" value={st.totalDoctors ?? null} unit="명" unknown={st.totalDoctors == null} />
              <Stat label="전문의 수" value={st.totalSpecialists ?? null} unit="명" unknown={st.totalSpecialists == null} />
              <Stat label="재직 인턴" value={st.internsOnDuty ?? null} unit="명" unknown={st.internsOnDuty == null} />
              <Stat label="재직 레지던트" value={st.residentsOnDuty ?? null} unit="명" unknown={st.residentsOnDuty == null} />
            </div>
            {st.dental && (
              <>
                <p className="mb-1 mt-3 text-2xs font-medium text-ink-mute">치과의사 (의과와 따로 셈)</p>
                <div className="grid grid-cols-2 gap-2">
                  <Stat label="치과 전문의" value={st.dental.specialists} unit="명" unknown={st.dental.specialists == null} />
                  <Stat label="치과 일반의" value={st.dental.general} unit="명" unknown={st.dental.general == null} />
                  <Stat label="재직 치과 인턴" value={st.dental.interns} unit="명" unknown={st.dental.interns == null} />
                  <Stat label="재직 치과 레지던트" value={st.dental.residents} unit="명" unknown={st.dental.residents == null} />
                </div>
              </>
            )}
            <p className="mt-1.5 text-2xs leading-relaxed text-ink-faint">{st.note}</p>
          </>
        )}
      </section>

      <section>
        <h4 className="mb-1 text-xs font-semibold">운영 센터</h4>
        <p className="text-xs leading-relaxed text-ink-faint">
          {h.centers.note ?? h.centers.status} 암센터·심뇌혈관센터처럼 병원이 스스로 이름 붙인 센터 조직은
          공식 명부에 없어 아직 수집하지 않았습니다.
        </p>
      </section>
    </div>
  )
}

/** 관련기관 목록의 한 줄 */
interface LinkRow {
  id: string
  tag: string
}

function LinkList({
  rows,
  nameOf,
  select,
  currentId,
}: {
  rows: LinkRow[]
  nameOf: (id: string) => string
  select: (id: string | null) => void
  currentId?: string
}) {
  return (
    <ul className="space-y-1">
      {rows.map((r) => {
        const current = r.id === currentId
        return (
          <li key={r.id}>
            <button
              onClick={() => !current && select(r.id)}
              aria-current={current ? 'true' : undefined}
              className={
                'flex w-full items-start gap-2 rounded border px-2.5 py-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand ' +
                (current ? 'border-brand/40 bg-brand-soft/50' : 'border-line hover:border-brand/40 hover:bg-brand-soft/40')
              }
            >
              <span className="min-w-0 flex-1 text-xs leading-snug">
                {nameOf(r.id)}
                {current && <span className="ml-1 text-2xs text-ink-mute">(보는 중)</span>}
              </span>
              <span className="shrink-0 rounded-sm border border-line-strong px-1 py-px text-[10px] text-ink-mute">{r.tag}</span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

function Related({ institution, data }: { institution: Institution; data: Dataset }) {
  const select = useStore((s) => s.select)
  const nameOf = (id: string) =>
    data.hospitals.find((h) => h.id === id)?.officialName ?? data.schools.find((s) => s.id === id)?.officialName ?? id
  const groups = universityGroups(data.schools)
  const relsOf = (id: string) => data.relations.filter((r) => r.fromId === id || r.toId === id)
  const hospitalRows = (schoolId: string, label?: string): LinkRow[] =>
    relsOf(schoolId)
      .filter((r) => r.relationType !== SAME_UNIVERSITY)
      .map((r) => ({
        id: r.fromId === schoolId ? r.toId : r.fromId,
        tag: label ? `${label} · ${r.relationType}` : r.relationType,
      }))
  // 같은 대학교의 대학원(보건대학원 등). 병원이 아니므로 단과대학과 함께 보여 준다.
  const gradRows = (schoolId: string): LinkRow[] =>
    relsOf(schoolId)
      .filter((r) => r.relationType === SAME_UNIVERSITY)
      .map((r) => ({ id: r.fromId === schoolId ? r.toId : r.fromId, tag: '대학원' }))

  // 의과·치과대학이 함께 있는 대학: 단과대학 모두와, 단과대학마다의 대학병원·치과병원을 한꺼번에 보여 준다.
  const group = !isHospital(institution) ? groups.get(institution.id) : undefined
  if (group) {
    const grads = group.members.flatMap((m) => gradRows(m.id)).filter((r, i, a) => a.findIndex((x) => x.id === r.id) === i)
    const colleges: LinkRow[] = [...group.members.map((m) => ({ id: m.id, tag: collegeLabel(m) })), ...grads]
    const seen = new Set<string>()
    const hospitals = group.members
      .flatMap((m) => hospitalRows(m.id, collegeLabel(m)))
      .filter((r) => !seen.has(r.id) && seen.add(r.id))
    return (
      <div className="space-y-4">
        <section>
          <h4 className="mb-1.5 text-xs font-semibold">
            {group.universityName} 단과대학{grads.length > 0 ? ' · 대학원' : ''}
          </h4>
          <LinkList rows={colleges} nameOf={nameOf} select={select} currentId={institution.id} />
        </section>
        {hospitals.length > 0 && (
          <section>
            <h4 className="mb-1.5 text-xs font-semibold">
              {hospitals.some((r) => !isUniversityHospitalType(r.tag)) ? '대학병원 · 치과병원 · 협력 병원' : '대학병원 · 치과병원'}
            </h4>
            <LinkList rows={hospitals} nameOf={nameOf} select={select} />
          </section>
        )}
      </div>
    )
  }

  const rels = relsOf(institution.id)
  const nets = isHospital(institution) ? networksOf(institution.id, data) : []
  // 병원: 이 병원의 대학이 의과·치과를 함께 둔 대학이면 같은 대학의 다른 단과대학과 그 병원들도 보여 준다.
  const sameUniv: LinkRow[] = []
  if (isHospital(institution)) {
    const listed = new Set<string>([institution.id, ...rels.map((r) => (r.fromId === institution.id ? r.toId : r.fromId))])
    const seenGroups = new Set<string>()
    for (const r of rels) {
      const g = groups.get(r.fromId === institution.id ? r.toId : r.fromId)
      if (!g || seenGroups.has(g.key)) continue
      seenGroups.add(g.key)
      for (const m of g.members) {
        if (!listed.has(m.id)) {
          listed.add(m.id)
          sameUniv.push({ id: m.id, tag: collegeLabel(m) })
        }
        for (const h of [...gradRows(m.id), ...hospitalRows(m.id, collegeLabel(m))]) {
          if (!listed.has(h.id)) {
            listed.add(h.id)
            sameUniv.push(h)
          }
        }
      }
    }
  }
  // 병원끼리의 관계(위탁 운영, 산하 기관)는 대학 관계와 따로 보여 준다.
  const hospitalRels = rels.filter((r) => r.fromType === 'hospital' && r.toType === 'hospital')
  const operateRels = hospitalRels.filter((r) => r.relationType !== SUBSIDIARY)
  const subsidiaryRels = hospitalRels.filter((r) => r.relationType === SUBSIDIARY)
  // 대학 쪽에서 본 같은 대학교 대학원은 병원 목록과 나눈다.
  const gradRels = isHospital(institution) ? [] : rels.filter((r) => r.relationType === SAME_UNIVERSITY)
  const schoolRels = rels.filter((r) => !hospitalRels.includes(r) && !gradRels.includes(r))
  if (rels.length === 0 && nets.length === 0 && sameUniv.length === 0)
    return <p className="text-xs text-ink-faint">자료로 확인된 관련 기관이 없습니다.</p>
  return (
    <div className="space-y-4">
      {schoolRels.length > 0 && (
        <section>
          <h4 className="mb-1.5 text-xs font-semibold">{isHospital(institution) ? '대학' : '부속·교육·협력 병원'}</h4>
          <RelationList rels={schoolRels} institution={institution} nameOf={nameOf} select={select} />
        </section>
      )}
      {gradRels.length > 0 && (
        <section>
          <h4 className="mb-1.5 text-xs font-semibold">같은 대학교 대학원</h4>
          <RelationList rels={gradRels} institution={institution} nameOf={nameOf} select={select} />
        </section>
      )}
      {operateRels.length > 0 && (
        <section>
          <h4 className="mb-1.5 text-xs font-semibold">운영 관계</h4>
          <RelationList rels={operateRels} institution={institution} nameOf={nameOf} select={select} />
        </section>
      )}
      {subsidiaryRels.length > 0 && (
        <section>
          <h4 className="mb-1.5 text-xs font-semibold">소속</h4>
          <RelationList rels={subsidiaryRels} institution={institution} nameOf={nameOf} select={select} />
        </section>
      )}
      {sameUniv.length > 0 && (
        <section>
          <h4 className="mb-1.5 text-xs font-semibold">같은 대학의 다른 단과대학 · 병원</h4>
          <LinkList rows={sameUniv} nameOf={nameOf} select={select} />
        </section>
      )}
      {nets.map((n) => (
        <section key={n.id}>
          <h4 className="mb-1.5 flex flex-wrap items-baseline gap-x-2 text-xs font-semibold">
            같은 계열 · {n.name}
            <span className="rounded-sm border border-line-strong px-1 py-px text-[10px] font-normal text-ink-mute">{n.kind}</span>
          </h4>
          <ul className="space-y-1">
            {n.memberIds
              .filter((id) => id !== institution.id)
              .map((id) => (
                <li key={id}>
                  <button
                    onClick={() => select(id)}
                    className="flex w-full items-start gap-2 rounded border border-line px-2.5 py-2 text-left hover:border-brand/40 hover:bg-brand-soft/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
                  >
                    <span className="min-w-0 flex-1 text-xs leading-snug">{nameOf(id)}</span>
                  </button>
                </li>
              ))}
          </ul>
          {n.note && <p className="mt-1 text-2xs leading-snug text-ink-faint">{n.note}</p>}
        </section>
      ))}
    </div>
  )
}

// 병원이 아닌 같은 대학교의 대학원(서울대학교보건대학원 등)과 그 대학의 의과대학을 잇는 관계. 대학병원으로 세지 않는다.
const SAME_UNIVERSITY = '같은 대학교'
// 한 기관을 이루는 산하 기관(국립암센터 → 국립암센터연구소). 병원끼리의 관계로 둔다.
const SUBSIDIARY = '산하 기관'

// 대학병원으로 세는 관계 유형(실습·교류 협약은 빼고). tag 는 '의과대학 · 부속병원'처럼 앞에 단과대학이 붙을 수 있다.
function isUniversityHospitalType(tag: string): boolean {
  return /부속|교육협력|위탁운영/.test(tag)
}

function RelationList({
  rels,
  institution,
  nameOf,
  select,
}: {
  rels: Dataset['relations']
  institution: Institution
  nameOf: (id: string) => string
  select: (id: string | null) => void
}) {
  return (
    <ul className="space-y-1">
      {rels.map((r, i) => {
        const otherId = r.fromId === institution.id ? r.toId : r.fromId
        return (
          <li key={i}>
            <button
              onClick={() => select(otherId)}
              className="flex w-full items-start gap-2 rounded border border-line px-2.5 py-2 text-left hover:border-brand/40 hover:bg-brand-soft/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
            >
              <span className="min-w-0 flex-1 text-xs leading-snug">{nameOf(otherId)}</span>
              <span className="shrink-0 rounded-sm border border-line-strong px-1 py-px text-[10px] text-ink-mute">
                {r.fromType === 'hospital' && r.toId === institution.id && r.relationType === '위탁운영병원'
                  ? '위탁 운영 기관'
                  : r.fromType === 'hospital' && r.toId === institution.id && r.relationType === SUBSIDIARY
                    ? '상위 기관'
                    : r.relationType}
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

function Sources({ institution, data }: { institution: Institution; data: Dataset }) {
  const ids = new Set<string>()
  if (isHospital(institution)) {
    if (institution.coord.sourceId) ids.add(institution.coord.sourceId)
    if (institution.address.sourceId) ids.add(institution.address.sourceId)
    for (const x of institution.history.sourceIds ?? [institution.history.sourceId]) if (x) ids.add(x)
    if (institution.departments.sourceId) ids.add(institution.departments.sourceId)
    if (institution.bedDetail) ids.add(institution.bedDetail.sourceId)
    institution.beds.forEach((b) => ids.add(b.sourceId))
    if (institution.designations.tertiary) ids.add(institution.designations.tertiary.sourceId)
    institution.designations.emergency.forEach((e) => ids.add(e.sourceId))
    const jp = institution.jp
    if (jp?.tokutei) ids.add(jp.tokutei.sourceId)
    if (jp?.founded.sourceId) ids.add(jp.founded.sourceId)
    if (jp?.staffSourceId) ids.add(jp.staffSourceId)
    for (const id of institution.intl?.sourceIds ?? []) ids.add(id)
    for (const n of networksOf(institution.id, data)) ids.add(n.sourceId)
  } else {
    if (institution.coord.sourceId) ids.add(institution.coord.sourceId)
    ids.add(institution.sourceId)
    if (institution.founded.sourceId) ids.add(institution.founded.sourceId)
    institution.quota.forEach((q) => ids.add(q.sourceId))
  }
  for (const r of data.recruitment[institution.id] ?? []) ids.add(r.sourceId)
  const list = data.sources.filter((s) => ids.has(s.id))
  return (
    <ul className="space-y-2.5">
      {list.map((s: SourceRef) => (
        <li key={s.id} className="border-b border-line/70 pb-2.5 last:border-0">
          <p className="text-xs font-medium leading-snug">{s.title}</p>
          <p className="mt-0.5 text-2xs text-ink-mute">
            {s.publisher} · {s.kind}
            {s.publishedOn && ` · ${s.publishedOn} 공표`}
            {s.asOf && ` · ${s.asOf} 기준`}
            {s.retrievedOn && ` · ${s.retrievedOn} 확인`}
          </p>
          {s.url && (
            <a className="mt-0.5 block break-all text-2xs text-brand underline" href={s.url} target="_blank" rel="noreferrer">
              {s.url}
            </a>
          )}
          {s.localFile && <p className="mt-0.5 text-2xs text-ink-faint">로컬 자료: {s.localFile}</p>}
          {s.note && <p className="mt-0.5 text-2xs leading-snug text-ink-faint">{s.note}</p>}
        </li>
      ))}
    </ul>
  )
}
