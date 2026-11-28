/** 대학 학과 탭의 자료형과 순수 함수. 자료는 scripts/univ_build.py 가 만든다. */

/** U 학부 · G 일반대학원 · P 전문대학원 · S 특수대학원 */
export type Level = 'U' | 'G' | 'P' | 'S'
export const LEVELS: Level[] = ['U', 'G', 'P', 'S']
export const LEVEL_LABEL: Record<Level, string> = { U: '학부', G: '일반대학원', P: '전문대학원', S: '특수대학원' }

export interface UDept {
  u: string
  /** 분교 이름(세종·미래·ERICA·글로컬·WISE). 본교는 빈 문자열 */
  campus: string
  level: Level
  /** 대학원 이름(학부는 빈 문자열) */
  unit: string
  college: string
  name: string
  degree: string
  /** 표준분류 소계열 코드(대계열 글자 + 중계열 2자리 + 소계열 3자리) */
  code: string
  /** 대학이 스스로 정한 계열 */
  own: string
  status: string
  kind: string
  quota: number
  grads: number
  night?: boolean
}

export interface UnivData {
  meta: { year: number; asOf: string; source: string; sourceUrl: string; classSource: string; classSourceUrl: string }
  universities: Array<{ id: string; name: string; short: string }>
  majors: Record<string, string>
  groups: Array<{ id: string; label: string; mids: string[] }>
  /** 중계열(3자리)·소계열(6자리) 코드 → 이름 */
  classes: Record<string, string>
  depts: UDept[]
}

const groupCache = new WeakMap<UnivData, Map<string, string>>()

/** 중계열 코드 → 화면 계열 묶음 id */
export function groupOf(data: UnivData, mid: string): string {
  let m = groupCache.get(data)
  if (!m) {
    m = new Map(data.groups.flatMap((g) => g.mids.map((x) => [x, g.id] as const)))
    groupCache.set(data, m)
  }
  return m.get(mid) ?? 'etc'
}

/** 선택 코드('g:<묶음>' · 중계열 · 소계열)에 학과 코드가 드는지 */
export function codeMatches(data: UnivData, deptCode: string, sel: string): boolean {
  if (sel.startsWith('g:')) return groupOf(data, deptCode.slice(0, 3)) === sel.slice(2)
  return deptCode.startsWith(sel)
}

export function classLabel(data: UnivData, sel: string): string {
  if (sel.startsWith('g:')) return data.groups.find((g) => g.id === sel.slice(2))?.label ?? sel
  if (sel.length === 6) {
    const mid = data.classes[sel.slice(0, 3)]
    return mid ? `${mid} › ${data.classes[sel] ?? sel}` : data.classes[sel] ?? sel
  }
  return data.classes[sel] ?? sel
}

/** 띄어쓰기·가운뎃점·점·괄호 차이를 무시하고 비교한다 */
export function normalizeName(s: string): string {
  return s.toLowerCase().replace(/[\s·・.()\-]/g, '')
}

export function matchesQuery(d: UDept, query: string): boolean {
  const q = normalizeName(query)
  if (!q) return true
  return normalizeName(d.name).includes(q)
}
