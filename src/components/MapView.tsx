import { useEffect, useMemo, useRef, useState } from 'react'
import maplibregl, { type Map as MlMap } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import type { Country, ForeignCountry, Institution } from '../types'
import { activeEmergency, activeTertiary, highlightedSgg, isHospital, universityGroups } from '../lib/domain'
import { allIconSpecs, drawIcon, iconId } from '../lib/mapIcons'
import { buildStyle, scopeFor, SUB_HIT_LAYERS, worldFilter } from '../lib/mapStyle'
import { assetUrl, useStore } from '../store'

const BASE = import.meta.env.BASE_URL
type FC = GeoJSON.FeatureCollection
const EMPTY: FC = { type: 'FeatureCollection', features: [] }

/** 경계 파일은 파일마다 한 번만 받아 둔다. 필터나 선택이 바뀔 때마다 받고 파싱하면 화면이 버벅인다. */
const geoCache = new Map<string, Promise<FC>>()
function loadGeo(name: string, prepare?: (gj: FC) => void): Promise<FC> {
  let job = geoCache.get(name)
  if (!job) {
    job = fetch(assetUrl(`geo/${name}`)).then(async (r) => {
      if (!r.ok) throw new Error(`geo/${name} HTTP ${r.status}`)
      const gj = (await r.json()) as FC
      prepare?.(gj)
      return gj
    })
    geoCache.set(name, job)
    job.catch(() => geoCache.delete(name)) // 실패하면 다음 번에 다시 시도한다
  }
  return job
}

/** 일본 경계를 한국과 같은 속성 이름(sggcd·sidocd)으로 맞춘다. 코드가 겹칠 수 있어 'jp' 를 붙인다. */
const prepareJpPref = (gj: FC) => {
  for (const f of gj.features) f.properties = { ...f.properties, sidocd: `jp${f.properties?.prefCode}` }
}
const prepareJpMuni = (gj: FC) => {
  for (const f of gj.features) {
    f.properties = { ...f.properties, sggcd: `jp${f.properties?.code}`, sidocd: `jp${f.properties?.prefCode}` }
  }
}

/** 나라별 경계 파일: macro = 도도부현·성·주, sub = 시구정촌·지급시·카운티 */
const COUNTRY_GEO: Record<ForeignCountry, { macro: [string, string]; sub: [string, string]; prepMacro?: (g: FC) => void; prepSub?: (g: FC) => void }> = {
  JP: { macro: ['jp-pref', 'jp_pref.json'], sub: ['jp-muni', 'jp_muni.json'], prepMacro: prepareJpPref, prepSub: prepareJpMuni },
  CN: { macro: ['cn-prov', 'cn_prov.json'], sub: ['cn-pref', 'cn_pref.json'] },
  US: { macro: ['us-state', 'us_state.json'], sub: ['us-county', 'us_county.json'] },
}

function codeCountry(code: string): Country {
  if (code.startsWith('jp')) return 'JP'
  if (code.startsWith('cn')) return 'CN'
  if (code.startsWith('us')) return 'US'
  return 'KR'
}

/** 하이라이트할 코드에 맞는 경계. 코드가 속한 나라의 작은 행정구역 파일만 받는다. */
async function boundaryFeatures(codes: Set<string>): Promise<FC> {
  const need = new Set([...codes].map(codeCountry))
  const parts = await Promise.all(
    [...need].map((c) => {
      if (c === 'KR') return loadGeo('sgg.json')
      const g = COUNTRY_GEO[c]
      return loadGeo(g.sub[1], g.prepSub)
    }),
  )
  return {
    type: 'FeatureCollection',
    features: parts.flatMap((gj) => gj.features.filter((f) => codes.has(String(f.properties?.sggcd)))),
  }
}

interface LabelBox {
  id: string
  name: string
  x: number
  y: number
  selected: boolean
}

type ScreenBox = { x1: number; y1: number; x2: number; y2: number }

/** [이름, 경도, 위도, 나타나는 줌, 사라지는 줌, 단계(0=시도·성·주, 1=시군구·카운티)] */
type RegionRow = [string, number, number, number, number, 0 | 1]

interface RegionLabel {
  key: string
  name: string
  x: number
  y: number
  level: 0 | 1
}

const regionCache = new Map<Country, Promise<RegionRow[]>>()
function loadRegionLabels(c: Country): Promise<RegionRow[]> {
  let job = regionCache.get(c)
  if (!job) {
    job = fetch(assetUrl(`geo/labels_${c.toLowerCase()}.json`)).then((r) => {
      if (!r.ok) throw new Error(`labels_${c} HTTP ${r.status}`)
      return r.json() as Promise<RegionRow[]>
    })
    regionCache.set(c, job)
    job.catch(() => regionCache.delete(c))
  }
  return job
}

/**
 * 지역명을 고른다. 기관 라벨과 마커가 먼저 자리를 잡고, 지역명은 남은 빈자리에만 놓는다.
 * 큰 지역을 먼저 놓고, 켜지 않은 나라는 시도·성·주 이름까지만 보여 준다.
 */
function placeRegionLabels(
  map: MlMap,
  sets: Array<{ country: Country; rows: RegionRow[]; sub: boolean }>,
  taken: ScreenBox[],
  markers: Array<{ x: number; y: number }>,
  width: number,
  height: number,
  probe: boolean,
): RegionLabel[] {
  const zoom = map.getZoom()
  const center = map.getCenter().lng
  const b = map.getBounds()
  const CELL = 20
  const occupied = new Set<string>()
  for (const m of markers) {
    if (m.x < -CELL || m.y < -CELL || m.x > width + CELL || m.y > height + CELL) continue
    occupied.add(`${Math.floor(m.x / CELL)}:${Math.floor(m.y / CELL)}`)
  }
  const placed: ScreenBox[] = [...taken]
  const out: RegionLabel[] = []
  /** 그 자리와 위아래·좌우 가까운 자리 중 비어 있는 곳에 놓는다. */
  const tryPlace = (key: string, name: string, px: number, py: number, level: 0 | 1) => {
    const w = [...name].reduce((a, ch) => a + (ch.charCodeAt(0) < 128 ? 6.4 : 12), 0) + 8
    for (const [dx, dy] of [[0, 0], [0, -24], [0, 24], [-w * 0.7, 0], [w * 0.7, 0]]) {
      const x = px + dx
      const y = py + dy
      const box = { x1: x - w / 2, y1: y - 9, x2: x + w / 2, y2: y + 9 }
      if (box.x1 < 2 || box.y1 < 2 || box.x2 > width - 2 || box.y2 > height - 2) continue
      if (placed.some((q) => !(box.x2 < q.x1 || box.x1 > q.x2 || box.y2 < q.y1 || box.y1 > q.y2))) continue
      let hit = false
      for (let cx = Math.floor(box.x1 / CELL); cx <= Math.floor(box.x2 / CELL) && !hit; cx++) {
        for (let cy = Math.floor(box.y1 / CELL); cy <= Math.floor(box.y2 / CELL); cy++) {
          if (occupied.has(`${cx}:${cy}`)) {
            hit = true
            break
          }
        }
      }
      if (hit) continue
      placed.push({ x1: box.x1 - 6, y1: box.y1 - 2, x2: box.x2 + 6, y2: box.y2 + 2 })
      out.push({ key, name, x, y, level })
      return true
    }
    return false
  }
  for (const level of [0, 1] as const) {
    for (const { country, rows, sub } of sets) {
      if (level === 1 && !sub) continue
      for (let i = 0; i < rows.length && out.length < 70; i++) {
        const [name, lon, lat, zMin, zMax, lv] = rows[i]
        if (lv !== level || zoom < zMin || zoom >= zMax || lat < b.getSouth() || lat > b.getNorth()) continue
        const near = lon + 360 * Math.round((center - lon) / 360)
        if (near < b.getWest() || near > b.getEast()) continue
        const p = map.project([near, lat])
        tryPlace(`${country}:${level}:${i}`, name, p.x, p.y, level)
      }
    }
  }
  // 크게 확대하면 지역의 중심이 화면 밖으로 나간다. 화면 곳곳을 짚어 그 자리의 지역 이름을 놓는다.
  if (probe && zoom >= 9.2) {
    const seen = new Set(out.map((l) => l.name))
    const layers = SUB_HIT_LAYERS.filter((id) => map.getLayer(id))
    for (let j = 0; j < 3; j++) {
      for (let i = 0; i < 4; i++) {
        const x = (width * (i + 0.5)) / 4
        const y = (height * (j + 0.5)) / 3
        const props = map.queryRenderedFeatures([x, y], { layers })[0]?.properties
        const raw = props?.sggnm ?? props?.name
        if (!raw) continue
        const name = String(raw).replace(/^.+?시(?=.+구$)/, '')
        if (seen.has(name)) continue
        if (tryPlace(`probe:${name}`, name, x, y, 1)) seen.add(name)
      }
    }
  }
  return out
}

/** 화면 좌표에서 겹치는 라벨을 솎아낸다. 중요한 기관부터 자리를 잡는다. */
function placeLabels(
  candidates: Array<{ id: string; name: string; x: number; y: number; rank: number; selected: boolean }>,
  width: number,
  height: number,
  limit: number,
): { labels: LabelBox[]; boxes: ScreenBox[] } {
  const placed: ScreenBox[] = []
  const out: LabelBox[] = []
  const sorted = [...candidates].sort((a, b) => Number(b.selected) - Number(a.selected) || a.rank - b.rank)
  for (const c of sorted) {
    if (out.length >= limit) break
    if (c.x < -40 || c.y < -20 || c.x > width + 40 || c.y > height + 20) continue
    // 영문 이름은 한 글자가 좁다.
    const unit = /^[\x00-\x7f]+$/.test(c.name) ? 6.2 : 11
    const w = c.name.length * unit + 12
    const h = 18
    const box = { x1: c.x - w / 2, y1: c.y + 10, x2: c.x + w / 2, y2: c.y + 10 + h }
    const hit = placed.some((p) => !(box.x2 < p.x1 || box.x1 > p.x2 || box.y2 < p.y1 || box.y1 > p.y2))
    if (hit && !c.selected) continue
    placed.push(box)
    out.push({ id: c.id, name: c.name, x: c.x, y: c.y, selected: c.selected })
  }
  return { labels: out, boxes: placed }
}

export function MapView({ shown }: { shown: Institution[] }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MlMap | null>(null)
  const [ready, setReady] = useState(false)
  const [labels, setLabels] = useState<LabelBox[]>([])
  const [regionLabels, setRegionLabels] = useState<RegionLabel[]>([])
  const [regionRows, setRegionRows] = useState<Partial<Record<Country, RegionRow[]>>>({})
  const [mapError, setMapError] = useState<string | null>(null)
  const [emergencyRegions, setEmergencyRegions] = useState<string[]>([])

  const data = useStore((s) => s.data)
  const selectedId = useStore((s) => s.selectedId)
  const flyToken = useStore((s) => s.flyToken)
  const subRegions = useStore((s) => s.filters.subRegions)
  const countries = useStore((s) => s.filters.countries)
  const select = useStore((s) => s.select)

  const features = useMemo(() => {
    // 의과·치과대학이 같은 캠퍼스에 있는 대학은 마커 하나(대학 이름)로 합친다.
    // 다른 캠퍼스면 단과대학마다 따로 두고 이름에 단과대학을 붙인다.
    const groups = data ? universityGroups(data.schools) : new Map()
    const shownIds = new Set(shown.map((i) => i.id))
    const merged = new Map<string, { name: string; memberIds: string[] }>()
    const hidden = new Set<string>()
    for (const g of new Set(groups.values())) {
      if (!g.sameCampus) continue
      const visible = g.members.filter((m: Institution) => shownIds.has(m.id))
      if (visible.length < 2) continue
      // 지금 고른 단과대학이 있으면 그 마커를 대표로 둔다(선택 표시와 좌표가 맞도록).
      const lead = visible.find((m: Institution) => m.id === selectedId) ?? visible[0]
      merged.set(lead.id, { name: g.universityName, memberIds: visible.map((m: Institution) => m.id) })
      for (const m of visible) if (m.id !== lead.id) hidden.add(m.id)
    }
    const placed = shown.filter((i) => i.coord.lat != null && i.coord.lon != null && !hidden.has(i.id))
    const offsets = spreadCoincident(placed)
    return placed.map((i) => {
      const hospital = isHospital(i)
      const group = merged.get(i.id)
      // 일본 特定機能病院·중국 三甲은 한국 상급종합병원과 같은 진한 표식으로 그린다(범례에 함께 적는다).
      const tertiary = hospital ? !!activeTertiary(i) || !!i.jp?.tokutei || !!i.intl?.traits.includes('cn3A') : false
      const emergency = hospital ? activeEmergency(i).length > 0 : false
      const name = hospital
        ? i.commonName || i.officialName
        : group
          ? group.name
          : i.intl
            ? i.discipline === 'dental' ? i.officialName : i.universityName
            : `${i.universityName} ${i.schoolKind}`
      const selected = group ? group.memberIds.includes(selectedId ?? '') : i.id === selectedId
      // 중요한 기관일수록 작은 값 → 라벨과 아이콘에서 우선권을 갖는다.
      const rank = (tertiary ? 0 : emergency ? 1 : hospital ? 2 : 1.5) * 1000 - (hospital ? i.beds[0]?.value ?? 0 : 0) / 100
      return {
        type: 'Feature' as const,
        id: i.id,
        properties: {
          id: i.id,
          name,
          rank,
          sortKey: rank,
          selected,
          icon: iconId({
            kind: hospital ? 'hospital' : 'school',
            tertiary,
            emergency,
            // 의과·치과를 합친 대학 마커는 의과 표식을 쓴다.
            dental: i.discipline === 'dental' && !group,
            selected,
          }),
        },
        geometry: { type: 'Point' as const, coordinates: offsets.get(i.id) ?? [i.coord.lon!, i.coord.lat!] },
      }
    })
  }, [shown, selectedId, data])

  // 지도 초기화 (한 번만)
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return
    let map: MlMap
    try {
      map = new maplibregl.Map({
        container: containerRef.current,
        style: buildStyle(BASE),
        bounds: scopeFor(useStore.getState().filters.countries).bounds,
        fitBoundsOptions: { padding: 36 },
        minZoom: 0.4,
        maxZoom: 17,
        attributionControl: false,
      })
    } catch (e) {
      setMapError(e instanceof Error ? e.message : '지도를 초기화하지 못했습니다')
      return
    }
    mapRef.current = map
    // 출처 표시는 범례와 겹치지 않도록 확대·축소 버튼 아래(오른쪽 아래)에 둔다.
    map.addControl(
      new maplibregl.AttributionControl({
        compact: true,
        customAttribution:
          '경계: <a href="https://github.com/vuski/admdongkor" target="_blank" rel="noreferrer">admdongkor</a> (통계청 SGIS, CC BY 4.0) · 国土数値情報 N03 · <a href="https://www.geoboundaries.org/" target="_blank" rel="noreferrer">geoBoundaries</a> (US Census, OCHA) · <a href="https://www.naturalearthdata.com/" target="_blank" rel="noreferrer">Natural Earth</a> · 기관 정보·좌표: 건강보험심사평가원, 医療情報ネット, CMS, 일부 좌표 © OpenStreetMap contributors (ODbL). 경계는 위치 참고용이며 영유권에 대한 입장을 뜻하지 않습니다.',
      }),
      'bottom-right',
    )
    // 출처 표시는 처음부터 펼쳐지면 지도를 가리므로 ⓘ 단추로 접어 둔다.
    const collapseAttribution = () => {
      const el = containerRef.current?.querySelector('.maplibregl-ctrl-attrib')
      el?.classList.remove('maplibregl-compact-show')
      el?.removeAttribute('open')
    }
    map.once('load', collapseAttribution)
    map.once('idle', collapseAttribution)
    // 나침반: 지도를 돌리거나(오른쪽 끌기·두 손가락) 기울인 뒤 누르면 북쪽이 위로 오게 되돌린다.
    map.addControl(new maplibregl.NavigationControl({ showCompass: true, visualizePitch: true }), 'bottom-right')
    map.on('error', (e) => {
      const msg = (e as unknown as { error?: Error }).error?.message
      if (msg) setMapError(msg)
    })
    map.on('load', () => {
      for (const spec of allIconSpecs()) {
        const id = iconId(spec)
        if (!map.hasImage(id)) map.addImage(id, drawIcon(spec), { pixelRatio: 2 })
      }
      setReady(true)
    })
    map.on('click', 'institutions', (e) => {
      const f = e.features?.[0]
      if (f?.properties?.id) select(String(f.properties.id), false)
    })
    map.on('mouseenter', 'institutions', () => {
      map.getCanvas().style.cursor = 'pointer'
    })
    map.on('mouseleave', 'institutions', () => {
      map.getCanvas().style.cursor = ''
    })
    return () => {
      map.remove()
      mapRef.current = null
    }
  }, [select])

  const countryKey = [...countries].sort().join(',')

  // 지도 범위에 맞춰 경계를 채운다.
  // 큰 행정구역은 범위 안의 나라 모두, 작은 행정구역은 켠 나라만, 그 밖의 나라는 국경선만 그린다.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    const on = countryKey.split(',') as Country[]
    const scope = scopeFor(on)
    let cancelled = false
    const put = (id: string, gj: FC) => {
      if (!cancelled) (map.getSource(id) as maplibregl.GeoJSONSource | undefined)?.setData(gj)
    }
    const fail = (e: unknown) => {
      if (!cancelled) setMapError(e instanceof Error ? e.message : String(e))
    }

    for (const layer of ['world-fill', 'world-line']) map.setFilter(layer, worldFilter(scope.detail) as never)
    if (scope.world) loadGeo('world.json').then((g) => put('world', g)).catch(fail)
    else put('world', EMPTY)

    for (const c of ['JP', 'CN', 'US'] as ForeignCountry[]) {
      const g = COUNTRY_GEO[c]
      if (scope.detail.includes(c)) loadGeo(g.macro[1], g.prepMacro).then((x) => put(g.macro[0], x)).catch(fail)
      else put(g.macro[0], EMPTY)
      if (on.includes(c)) loadGeo(g.sub[1], g.prepSub).then((x) => put(g.sub[0], x)).catch(fail)
      else put(g.sub[0], EMPTY)
    }
    return () => {
      cancelled = true
    }
  }, [countryKey, ready])

  // 지도 범위 안 나라의 지역명을 받아 둔다. 실패해도 지도는 그대로 쓸 수 있으므로 조용히 넘어간다.
  useEffect(() => {
    if (!ready) return
    let cancelled = false
    for (const c of scopeFor(countryKey.split(',')).detail) {
      loadRegionLabels(c)
        .then((rows) => {
          if (!cancelled) setRegionRows((cur) => (cur[c] ? cur : { ...cur, [c]: rows }))
        })
        .catch(() => undefined)
    }
    return () => {
      cancelled = true
    }
  }, [countryKey, ready])

  // 나라 선택이 바뀌면 그 범위가 화면에 꽉 차게 옮긴다. 처음 그릴 때는 이미 맞춰 두었으므로 건너뛴다.
  const lastCountryKey = useRef(countryKey)
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready || lastCountryKey.current === countryKey) return
    lastCountryKey.current = countryKey
    map.fitBounds(scopeFor(countryKey.split(',')).bounds, { padding: 36, duration: 800, bearing: map.getBearing() })
  }, [countryKey, ready])

  // 마커 갱신
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    const src = map.getSource('institutions') as maplibregl.GeoJSONSource | undefined
    src?.setData({ type: 'FeatureCollection', features })
  }, [features, ready])

  // 권역 하이라이트
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready || !data) return
    const codes = highlightedSgg(data.regions, new Set(subRegions))
    const src = map.getSource('highlight') as maplibregl.GeoJSONSource | undefined
    if (!src) return
    if (codes.size === 0) {
      src.setData({ type: 'FeatureCollection', features: [] })
      return
    }
    let cancelled = false
    boundaryFeatures(codes)
      .then((fc) => {
        if (!cancelled) src.setData(fc)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [subRegions, ready, data])

  // 권역응급의료센터를 고르면 그 센터가 맡은 공식 관할 권역을 지도에 칠한다.
  // 기관이 있는 지리적 권역이나 필터로 고른 권역과는 다른 개념이므로 색을 달리한다.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready || !data) return
    const src = map.getSource('emergency-region') as maplibregl.GeoJSONSource | undefined
    if (!src) return
    const hospital = data.hospitals.find((h) => h.id === selectedId)
    const regionIds = hospital
      ? [...new Set(activeEmergency(hospital).map((e) => e.emergencyRegionId).filter(Boolean))]
      : []
    setEmergencyRegions(
      hospital ? [...new Set(activeEmergency(hospital).map((e) => e.emergencyRegionName))] : [],
    )
    if (regionIds.length === 0) {
      src.setData({ type: 'FeatureCollection', features: [] })
      return
    }
    const codes = highlightedSgg(data.regions, new Set(regionIds as string[]))
    let cancelled = false
    boundaryFeatures(codes)
      .then((fc) => {
        if (!cancelled) src.setData(fc)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [selectedId, ready, data])

  // 선택한 기관이 화면 밖이면 그 위치로 옮긴다. 패널 폭만큼 치우쳐 보이지 않도록 보정한다.
  // 기관을 새로 고를 때(flyToken 변화)만 움직인다. 필터를 바꿀 때마다 지도가 튀지 않게 shown 에는 묶지 않는다.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready || !selectedId || flyToken === 0 || !data) return
    const target: Institution | undefined =
      data.hospitals.find((h) => h.id === selectedId) ?? data.schools.find((s) => s.id === selectedId)
    if (target?.coord.lat == null || target.coord.lon == null) return
    const point: [number, number] = [target.coord.lon, target.coord.lat]
    // 상세 패널에 가린 영역 밖으로 보이도록 화면 중심을 옮긴다.
    // 넓은 화면은 오른쪽 패널만큼, 좁은 화면은 아래 시트만큼 비켜 둔다.
    const canvas = map.getCanvas()
    const wide = window.matchMedia('(min-width: 1024px)').matches
    const offset: [number, number] = wide ? [0, 0] : [0, -canvas.clientHeight * 0.22]
    // 단과대학 탭을 바꿨을 때는 화면 안에 있어도 그 단과대학을 가운데로 옮긴다.
    if (useStore.getState().flyCenter || !map.getBounds().contains(point) || map.getZoom() < 9) {
      map.easeTo({ center: point, zoom: Math.max(map.getZoom(), 10.5), offset, duration: 650 })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, flyToken, ready])

  // 라벨 배치
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    const recompute = (e?: { type?: string }) => {
      const canvas = map.getCanvas()
      const w = canvas.clientWidth
      const h = canvas.clientHeight
      const zoom = map.getZoom()
      const limit = zoom < 3 ? 10 : zoom < 5 ? 16 : zoom < 7 ? 22 : zoom < 9 ? 34 : zoom < 11 ? 60 : 140
      const centerLng = map.getCenter().lng
      const cands = features.map((f) => {
        const [lon, lat] = f.geometry.coordinates as [number, number]
        // 태평양 중심 지도에서는 같은 지점이 여러 세계 사본에 있으므로 화면 중심에 가까운 쪽에 라벨을 둔다.
        const p = map.project([lon + 360 * Math.round((centerLng - lon) / 360), lat])
        return {
          id: String(f.properties.id),
          name: String(f.properties.name),
          x: p.x,
          y: p.y,
          rank: Number(f.properties.rank),
          selected: Boolean(f.properties.selected),
        }
      })
      const placedLabels = placeLabels(cands, w, h, limit)
      setLabels(placedLabels.labels)
      const on = countryKey.split(',') as Country[]
      const sets = scopeFor(on).detail.flatMap((c) => {
        const rows = regionRows[c]
        return rows ? [{ country: c, rows, sub: on.includes(c) }] : []
      })
      // 화면을 짚어 이름을 찾는 일은 움직임이 멈췄을 때만 한다.
      setRegionLabels(placeRegionLabels(map, sets, placedLabels.boxes, cands, w, h, e?.type !== 'move'))
    }
    recompute()
    map.on('move', recompute)
    map.on('moveend', recompute)
    map.on('idle', recompute)
    map.on('resize', recompute)
    return () => {
      map.off('move', recompute)
      map.off('moveend', recompute)
      map.off('idle', recompute)
      map.off('resize', recompute)
    }
  }, [features, ready, selectedId, regionRows, countryKey])

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" data-testid="map" />
      {mapError && (
        <div className="pointer-events-auto absolute inset-x-4 top-16 z-20 rounded-lg border border-alert/30 bg-white/95 p-3 text-sm text-alert shadow-float">
          지도를 불러오지 못했습니다. {mapError}
          <button className="ml-2 underline" onClick={() => window.location.reload()}>
            새로고침
          </button>
        </div>
      )}
      {emergencyRegions.length > 0 && (
        <p
          data-testid="emergency-region-caption"
          className="pointer-events-none absolute right-3 top-3 z-10 rounded-lg border border-alert/25 bg-paper-raised/95 px-2.5 py-1.5 text-2xs text-alert shadow-float backdrop-blur"
        >
          권역응급의료센터 관할 권역 <strong className="font-semibold">{emergencyRegions.join(' · ')}</strong>
        </p>
      )}
      {/* 지역명은 기관 라벨 아래에 연하게 깐다 */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" data-testid="region-labels" aria-hidden="true">
        {regionLabels.map((l) => (
          <div
            key={l.key}
            className={
              'absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap ' +
              (l.level === 0
                ? 'text-xs font-semibold tracking-[0.06em] text-[#71807a]/65'
                : 'text-[11px] font-medium text-[#7f8d87]/70')
            }
            style={{ left: l.x, top: l.y, textShadow: '0 0 3px #fff, 0 0 3px #fff' }}
          >
            {l.name}
          </div>
        ))}
      </div>
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        {labels.map((l) => (
          <span
            key={l.id}
            className={
              'absolute -translate-x-1/2 whitespace-nowrap rounded-md px-1.5 text-2xs leading-[1.45] ' +
              (l.selected
                ? 'bg-brand font-semibold text-white shadow-float'
                : 'bg-white/85 font-medium text-ink-soft shadow-[0_0_0_1px_rgba(20,40,34,0.05)]')
            }
            style={{ left: l.x, top: l.y + 10 }}
          >
            {l.name}
          </span>
        ))}
      </div>
    </div>
  )
}

/**
 * 좌표가 완전히 겹치는 기관들을 작은 원 위로 흩어 놓는다.
 *
 * 시군구 대표점을 쓰는 의과대학들처럼 같은 점에 모이면 하나만 눌리기 때문이다.
 * 표시 전용 보정이며 데이터의 좌표는 그대로 두고, 상세 패널에는 원래 값을 보여 준다.
 */
function spreadCoincident(items: Institution[]): Map<string, [number, number]> {
  const groups = new Map<string, Institution[]>()
  for (const i of items) {
    const key = `${i.coord.lat!.toFixed(4)},${i.coord.lon!.toFixed(4)}`
    groups.set(key, [...(groups.get(key) ?? []), i])
  }
  const out = new Map<string, [number, number]>()
  for (const group of groups.values()) {
    if (group.length < 2) continue
    const radius = 0.0016 // 약 160 m
    group.forEach((inst, idx) => {
      const angle = (2 * Math.PI * idx) / group.length
      out.set(inst.id, [
        inst.coord.lon! + radius * Math.cos(angle) * 1.25,
        inst.coord.lat! + radius * Math.sin(angle),
      ])
    })
  }
  return out
}
