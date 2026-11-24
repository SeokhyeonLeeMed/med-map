import { useMemo, useState } from 'react'
import { drawIcon, ICON_PX, type IconSpec } from '../lib/mapIcons'

const BASE: IconSpec = { kind: 'hospital', tertiary: false, emergency: false, dental: false, selected: false }

const ROWS: Array<{ label: string; spec: Partial<IconSpec> }> = [
  { label: '병원', spec: {} },
  { label: '의과대학', spec: { kind: 'school' } },
  { label: '치과병원 (가운데 흰 점)', spec: { dental: true } },
  { label: '치과대학 (가운데 흰 점)', spec: { kind: 'school', dental: true } },
  { label: '상급종합 · 特定機能 · 三甲 (바깥 테두리)', spec: { tertiary: true } },
  { label: '권역응급의료센터 (붉은 점)', spec: { emergency: true } },
]

/** 범례 견본을 지도 마커와 같은 그리기 함수로 만든다. 지도와 모양이 어긋나지 않는다. */
function iconUrl(spec: IconSpec): string {
  const image = drawIcon(spec)
  const canvas = document.createElement('canvas')
  canvas.width = ICON_PX
  canvas.height = ICON_PX
  canvas.getContext('2d')?.putImageData(image, 0, 0)
  return canvas.toDataURL('image/png')
}

export function Legend() {
  const [open, setOpen] = useState(false)
  const icons = useMemo(() => (open ? ROWS.map((r) => iconUrl({ ...BASE, ...r.spec })) : []), [open])
  return (
    <div className="pointer-events-auto absolute bottom-3 left-3 z-10 flex max-w-[calc(100%-5rem)] flex-col items-start gap-1.5">
      {open && (
        <div id="map-legend" className="w-[17rem] max-w-full rounded-lg border border-line bg-paper-raised/97 p-3 text-2xs shadow-float backdrop-blur">
          <ul className="space-y-1">
            {ROWS.map((r, i) => (
              <li key={r.label} className="flex items-center gap-2">
                <img src={icons[i]} alt="" width={22} height={22} className="shrink-0" />
                <span className="text-ink-soft">{r.label}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 border-t border-line pt-2 leading-snug text-ink-faint">
            모양과 표식으로도 구별되므로 색을 구분하지 못해도 읽을 수 있습니다. 라벨은 확대 수준에 따라 겹치지 않는 만큼만 보입니다.
          </p>
        </div>
      )}
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls="map-legend"
        className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-paper-raised/95 px-2.5 py-1.5 text-xs font-medium text-ink-soft shadow-float backdrop-blur transition-colors hover:border-line-strong hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
      >
        <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 text-brand" fill="currentColor" aria-hidden="true">
          <circle cx="4" cy="4.5" r="2.2" />
          <rect x="2" y="9.3" width="4.2" height="4.2" rx="1" />
          <path d="M8.5 3.7h6v1.6h-6zM8.5 10.6h6v1.6h-6z" />
        </svg>
        범례 {open ? '접기' : '펼치기'}
      </button>
    </div>
  )
}
