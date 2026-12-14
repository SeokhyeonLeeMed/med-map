// 한국 로고 SVG 후보 확인 시트. 지금 비트맵인 기관마다 현재 로고와 SVG 후보(나무위키 .cache/kr_namu/<id>/n*.svg,
// 누리집 .cache/kr_harvest/<id>/pick.svg)를 바둑판 배경 위에 나란히 놓고 쪽마다 PNG 로 찍는다.
// 사람이 보고 맞는 후보만 data/curation/logo-manifest.json 에 적는다(scripts/kr_svg_logos.py).
//
// 사용: node scripts/kr_logo_sheet.mjs <ids.json>     ids = [{ id, name, aliases?: [...], current: "logos/…png" }]
// 결과: .cache/kr_sheet/p<n>.png, .cache/kr_sheet/index.json (칸 번호 → 파일)
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium } from 'playwright'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.join(root, '.cache', 'kr_sheet')
fs.rmSync(out, { recursive: true, force: true })
fs.mkdirSync(out, { recursive: true })
const ids = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
// 나무위키 결과는 여러 번 나눠 받은 파일(results*.json)을 합친다. 성공한 것이 우선한다.
const namu = {}
for (const f of fs.readdirSync(path.join(root, '.cache', 'kr_namu')).filter((f) => /^results.*\.json$/.test(f)).sort()) {
  for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(path.join(root, '.cache', 'kr_namu', f), 'utf8')))) {
    if (v.ok || !namu[k]) namu[k] = v
  }
}
// 문서 안의 그림 가운데 이 기관 것만 고른다: 그림 설명(alt)에서 '로고·심볼…'을 뺀 이름이 기관 이름과 겹쳐야 한다.
// (지역 휘장·국기·SNS 아이콘이나 다른 병원 로고는 뺀다.)
const squash = (s) => String(s || '').replace(/\(.*?\)|의료법인|재단법인|학교법인|사회복지법인|\s/g, '')
const LOGO_WORDS = /로고|심볼|심벌|엠블럼|엠블렘|시그니처|워드마크|CI|UI|BI|White|Black|화이트|블랙|가로|세로|국문|영문|\s/gi
const mine = (alt, names) => {
  if (/휘장|국기|아이콘/.test(alt)) return false
  const a = squash(alt.replace(LOGO_WORDS, ''))
  return a.length >= 2 && names.some((n) => n && (n.includes(a) || a.includes(n)))
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const rows = []
const index = {}
for (const x of ids) {
  const cands = []
  const names = [x.name, namu[x.id]?.docTitle, ...(x.aliases ?? [])].map(squash).filter(Boolean)
  for (const im of namu[x.id]?.imgs ?? []) {
    if (im.file && mine(im.alt, names)) cands.push({ file: path.join(root, '.cache', 'kr_namu', x.id, im.file), label: `N ${im.file} ${im.alt}` })
  }
  const pick = path.join(root, '.cache', 'kr_harvest', x.id, 'pick.svg')
  if (fs.existsSync(pick)) cands.push({ file: pick, label: 'W pick.svg' })
  if (!cands.length) continue
  rows.push({ ...x, cands })
}
const PER = 14
const pages = []
for (let i = 0; i < rows.length; i += PER) {
  const html = rows
    .slice(i, i + PER)
    .map((r, j) => {
      const n = i + j
      index[n] = { id: r.id, name: r.name, cands: r.cands.map((c) => c.file) }
      const cur = pathToFileURL(path.join(root, 'public', r.current)).href
      const cells = r.cands
        .map((c, k) => `<figure><div class="b"><img src="${pathToFileURL(c.file).href}"></div><figcaption>${k}: ${esc(c.label).slice(0, 60)}</figcaption></figure>`)
        .join('')
      return `<section><h3>#${n} ${esc(r.name)} <small>${esc(r.id)}</small></h3><div class="row"><figure class="cur"><div class="b"><img src="${cur}"></div><figcaption>지금(비트맵)</figcaption></figure>${cells}</div></section>`
    })
    .join('')
  pages.push(`<!doctype html><meta charset="utf-8"><style>
body{font:12px sans-serif;margin:8px;width:1500px}section{border-bottom:1px solid #ccc;padding:4px 0}h3{margin:2px 0;font-size:13px}small{color:#888;font-weight:normal}
.row{display:flex;flex-wrap:wrap;gap:6px}figure{margin:0;width:180px}.cur{outline:2px solid #e66}
.b{height:70px;display:flex;align-items:center;justify-content:center;background:repeating-conic-gradient(#ddd 0 25%,#fff 0 50%) 0 0/12px 12px}
.b img{max-width:170px;max-height:64px}figcaption{font-size:10px;color:#444;word-break:break-all;height:26px;overflow:hidden}</style>${html}`)
}
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1520, height: 900 } })
for (let p = 0; p < pages.length; p++) {
  const f = path.join(out, `p${p}.html`)
  fs.writeFileSync(f, pages[p])
  await page.goto(pathToFileURL(f).href)
  await page.waitForTimeout(800)
  await page.screenshot({ path: path.join(out, `p${p}.png`), fullPage: true })
}
await browser.close()
fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify(index, null, 1))
console.log(`${rows.length}곳 · ${pages.length}쪽 → ${out}`)
