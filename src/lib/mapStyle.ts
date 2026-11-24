import type { LayerSpecification, StyleSpecification } from 'maplibre-gl'
import type { Country } from '../types'

/**
 * 외부 타일 서비스를 쓰지 않는 지도 스타일.
 *
 * 배경 + 경계 GeoJSON 만으로 지도를 그린다. API 키도 사용량 제한도 없고, 정적 호스팅에 그대로 올릴 수 있다.
 * 한국·일본·중국·미국은 행정구역까지 그리고, 그 밖의 나라는 세계 국경선만 그린다.
 * 라벨은 글리프 서버가 필요 없도록 지도 위 DOM 요소로 따로 그린다.
 */
const EMPTY = { type: 'FeatureCollection', features: [] } as const

const COLOR = {
  sea: '#dfe9ec',
  context: '#f0f2ee',
  contextLine: '#bcc6c3',
  land: '#ffffff',
  coast: '#b9c6c2',
  sub: '#d3d9d4',
  macro: ['interpolate', ['linear'], ['zoom'], 3, '#a9b5af', 6, '#7f8c85', 11, '#a3adb0'],
  brand: '#1f6b58',
  alert: '#b93a2e',
} as const

/** 나라별 큰 행정구역·작은 행정구역 소스 */
const MACRO_SOURCES = ['sido', 'jp-pref', 'cn-prov', 'us-state'] as const
const SUB_SOURCES = ['sgg', 'jp-muni', 'cn-pref', 'us-county'] as const

/** 화면 안의 작은 행정구역 이름을 찾는 데 쓰는 투명 면 레이어 */
export const SUB_HIT_LAYERS = SUB_SOURCES.map((src) => `${src}-hit`)

export function buildStyle(base: string): StyleSpecification {
  return {
    version: 8,
    // glyphs 는 넣지 않는다. 텍스트 레이어가 없으므로 글리프 서버가 필요 없고,
    // 키를 undefined 로 두면 스타일 검증에서 거부된다.
    sources: {
      sido: { type: 'geojson', data: `${base}geo/sido.json` },
      sgg: { type: 'geojson', data: `${base}geo/sgg.json` },
      // 다른 나라와 세계 국경은 필요할 때 채운다(MapView). 첫 화면 용량을 늘리지 않기 위해서다.
      world: { type: 'geojson', data: EMPTY as never },
      'jp-pref': { type: 'geojson', data: EMPTY as never },
      'jp-muni': { type: 'geojson', data: EMPTY as never },
      'cn-prov': { type: 'geojson', data: EMPTY as never },
      'cn-pref': { type: 'geojson', data: EMPTY as never },
      'us-state': { type: 'geojson', data: EMPTY as never },
      'us-county': { type: 'geojson', data: EMPTY as never },
      highlight: { type: 'geojson', data: EMPTY as never },
      'emergency-region': { type: 'geojson', data: EMPTY as never },
      institutions: { type: 'geojson', data: EMPTY as never },
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': COLOR.sea } },

      // 수록 국가 밖은 옅은 면과 국경선만 그린다.
      { id: 'world-fill', type: 'fill', source: 'world', paint: { 'fill-color': COLOR.context } },
      {
        id: 'world-line',
        type: 'line',
        source: 'world',
        paint: {
          'line-color': COLOR.contextLine,
          'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.4, 4, 0.7, 8, 1],
        },
      },

      // 수록 국가의 육지 면. 바다·주변국과 또렷이 갈리도록 밝게 둔다.
      ...landLayers(),

      ...SUB_SOURCES.map(
        (src) => ({ id: `${src}-hit`, type: 'fill', source: src, minzoom: 9, paint: { 'fill-opacity': 0 } }) as LayerSpecification,
      ),

      // 선택한 권역 하이라이트
      {
        id: 'region-highlight',
        type: 'fill',
        source: 'highlight',
        paint: { 'fill-color': COLOR.brand, 'fill-opacity': 0.12 },
      },
      {
        id: 'region-highlight-line',
        type: 'line',
        source: 'highlight',
        paint: { 'line-color': COLOR.brand, 'line-width': 1.4, 'line-opacity': 0.6 },
      },

      // 선택한 권역응급의료센터의 공식 관할 권역. 필터 하이라이트와 색을 달리해 섞이지 않게 한다.
      {
        id: 'emergency-region-fill',
        type: 'fill',
        source: 'emergency-region',
        paint: { 'fill-color': COLOR.alert, 'fill-opacity': 0.09 },
      },
      {
        id: 'emergency-region-line',
        type: 'line',
        source: 'emergency-region',
        paint: { 'line-color': COLOR.alert, 'line-width': 1.6, 'line-opacity': 0.6, 'line-dasharray': [3, 2] },
      },

      // 시군구(일본 시구정촌·중국 지급시·미국 카운티) 경계: 확대할수록 또렷해진다
      ...lineLayers('sgg-line', SUB_SOURCES, SUB_LINE_PAINT),

      // 시도(도도부현·성·주) 경계: 축소했을 때 가장 또렷하고, 확대하면 한 발 물러선다
      ...lineLayers('sido-line', MACRO_SOURCES, MACRO_LINE_PAINT),

      // 기관 마커. 확대 배율에 정비례하지 않도록 최소·최대 크기를 두고 보간한다.
      {
        id: 'institutions',
        type: 'symbol',
        source: 'institutions',
        layout: {
          'icon-image': ['get', 'icon'],
          // 세계 지도에서는 점이 겹치지 않게 작게, 가장 확대해도 지나치게 커지지 않게 한다.
          'icon-size': ['interpolate', ['linear'], ['zoom'], 1, 0.26, 3, 0.36, 5, 0.52, 8, 0.66, 11, 0.82, 14, 0.96, 17, 1.04],
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
          'symbol-sort-key': ['get', 'sortKey'],
        },
      },
    ],
  }
}

const SUB_LINE_PAINT = {
  'line-color': COLOR.sub,
  'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.2, 8, 0.5, 10, 0.9, 13, 1.3],
  'line-opacity': ['interpolate', ['linear'], ['zoom'], 4.5, 0, 6, 0.45, 9, 0.8, 11, 1],
} as const

const MACRO_LINE_PAINT = {
  'line-color': COLOR.macro,
  'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.35, 3, 0.55, 5, 0.85, 7, 1.25, 10, 1.7, 13, 2.1],
  'line-opacity': ['interpolate', ['linear'], ['zoom'], 2, 0.75, 5, 1, 11, 0.8, 14, 0.55],
} as const

/** 나라별 육지 면과 해안선. 기존 레이어 ID(sido-fill·coastline 등)는 그대로 둔다. */
function landLayers(): LayerSpecification[] {
  return MACRO_SOURCES.flatMap((src) => [
    {
      id: src === 'sido' ? 'sido-fill' : `${src}-fill`,
      type: 'fill',
      source: src,
      paint: { 'fill-color': COLOR.land, 'fill-opacity': 1 },
    } as LayerSpecification,
    {
      id: src === 'sido' ? 'coastline' : `${src}-coast`,
      type: 'line',
      source: src,
      paint: { 'line-color': COLOR.coast, 'line-width': 0.9, 'line-opacity': 0.9 },
    } as LayerSpecification,
  ])
}

function lineLayers(id: string, sources: readonly string[], paint: object): LayerSpecification[] {
  return sources.map((src, i) => ({ id: i === 0 ? id : `${id}-${src}`, type: 'line', source: src, paint }) as LayerSpecification)
}

type Bounds = [[number, number], [number, number]]

/** 첫 화면 범위. 기관이 있는 본토와 제주를 꽉 채운다. 울릉·독도는 밀어서 볼 수 있다. */
export const KOREA_BOUNDS: Bounds = [
  [125.3, 33.05],
  [129.75, 38.65],
]

/** 일본 본토(홋카이도~오키나와 본섬). 오가사와라 등 먼 섬은 밀어서 본다. */
export const JAPAN_BOUNDS: Bounds = [
  [127.6, 26.0],
  [145.9, 45.6],
]

/** 한국과 일본을 함께 볼 때 */
export const BOTH_BOUNDS: Bounds = [
  [125.0, 26.0],
  [145.9, 45.6],
]

/** 중국을 켰을 때: 아시아 전역 */
export const ASIA_BOUNDS: Bounds = [
  [28, -12],
  [156, 58],
]

/**
 * 미국을 켰을 때: 태평양을 가운데 둔 세계 지도.
 * 경도를 180 넘게 잡아 동아시아와 미국이 끊기지 않고 나란히 보인다.
 */
export const WORLD_BOUNDS: Bounds = [
  [35, -42],
  [318, 72],
]

export interface MapScope {
  bounds: Bounds
  /** 행정구역까지 그릴 나라. 나머지는 국경선만 */
  detail: Country[]
  /** 세계 국경선을 그릴지 */
  world: boolean
}

/**
 * 고른 나라에 맞는 지도 범위.
 * 미국이 있으면 세계, 중국이 있으면 아시아, 일본은 일본(한국과 함께면 동아시아), 한국만이면 한국.
 */
export function scopeFor(countries: readonly string[]): MapScope {
  const has = (c: Country) => countries.includes(c)
  if (has('US')) return { bounds: WORLD_BOUNDS, detail: ['KR', 'JP', 'CN', 'US'], world: true }
  if (has('CN')) return { bounds: ASIA_BOUNDS, detail: ['KR', 'JP', 'CN'], world: true }
  if (has('JP')) return { bounds: has('KR') ? BOTH_BOUNDS : JAPAN_BOUNDS, detail: ['KR', 'JP'], world: true }
  return { bounds: KOREA_BOUNDS, detail: ['KR'], world: false }
}

/** 행정구역을 따로 그리는 나라는 세계 국경 레이어에서 뺀다(해안선이 이중으로 보이지 않게). */
export function worldFilter(detail: readonly Country[]): unknown[] {
  const iso: Record<Country, string[]> = { KR: ['KOR'], JP: ['JPN'], CN: ['CHN'], US: ['USA', 'PRI'] }
  return ['!', ['in', ['get', 'iso'], ['literal', detail.flatMap((c) => iso[c])]]]
}
