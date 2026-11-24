// 미국·중국 로고 확인 시트. 누리집·有来医生에서 새로 받은 로고(.cache/intl_harvest/sources.json)를
// 기관 이름과 함께 바둑판 배경 위에 늘어놓고 쪽마다 PNG 로 찍는다. 사람이 보고 맞지 않는 것을
// data/curation/intl-web-logo-reject.json 에 적는다.
// 함께 흰 글자 로고(불투명 화소가 거의 흰색)를 판정해 .cache/intl_harvest/light.json 에 남긴다(어두운 판 위에 놓는다).
//
// 사용: node scripts/intl_logo_sheet.mjs [--all]
// 결과: .cache/intl_sheet/p<n>.png, .cache/intl_sheet/index.json
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium } from 'playwright'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.join(root, '.cache', 'intl_sheet')
fs.rmSync(out, { recursive: true, force: true })
fs.mkdirSync(out, { recursive: true })
const sources = JSON.parse(fs.readFileSync(path.join(root, '.cache', 'intl_harvest', 'sources.json'), 'utf8'))
const all = process.argv.includes('--all')
// 이미 눈으로 본 것(같은 기관·같은 파일)은 다시 늘어놓지 않는다. --all 이면 전부.
const reviewedPath = path.join(root, '.cache', 'intl_harvest', 'reviewed.json')
const reviewed = fs.existsSync(reviewedPath) ? JSON.parse(fs.readFileSync(reviewedPath, 'utf8')) : {}
const items = []
for (const f of ['us.json', 'cn.json']) {
  const doc = JSON.parse(fs.readFileSync(path.join(root, 'public', 'data', f), 'utf8'))
  for (const x of [...doc.schools, ...doc.hospitals]) {
    if (!x.logo) continue
    if (!all && !sources[x.id]) continue
    const rv = reviewed[x.id]
    const src = (k) => (k === 'youlai' ? 'youlai' : 'web')
    if (!all && rv && src(rv.kind) === src(sources[x.id]?.kind) && rv.page === undefined) continue
    items.push({ id: x.id, name: x.officialName, logo: x.logo, kind: sources[x.id]?.kind ?? 'wiki' })
  }
}
const PER = 48
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const pages = []
for (let i = 0; i < items.length; i += PER) {
  const cells = items
    .slice(i, i + PER)
    .map(
      (x, j) =>
        `<figure data-file="${esc(path.basename(x.logo))}"><div class="b"><img src="${pathToFileURL(path.join(root, 'public', x.logo)).href}"></div><figcaption><b>${i + j}</b> ${esc(x.name.slice(0, 34))}<i>${esc(x.kind)}</i></figcaption></figure>`,
    )
    .join('')
  const html = `<!doctype html><meta charset=utf-8><style>
body{margin:0;font:11px/1.25 'Malgun Gothic',sans-serif;display:grid;grid-template-columns:repeat(8,186px);background:#fff}
figure{margin:0;height:124px;border:1px solid #ddd;display:flex;flex-direction:column}
.b{flex:1;display:flex;align-items:center;justify-content:center;background:repeating-conic-gradient(#eee 0 25%,#fff 0 50%) 0 0/14px 14px}
img{max-width:172px;max-height:74px}
figcaption{padding:2px 4px;height:30px;overflow:hidden;color:#222}figcaption b{color:#c00}figcaption i{color:#06c;margin-left:4px;font-style:normal}
</style>${cells}`
  const fp = path.join(out, `p${pages.length}.html`)
  fs.writeFileSync(fp, html)
  pages.push(fp)
}

// file:// 그림을 캔버스로 읽으려면(흰 글자 판정) 파일 간 접근을 허용해야 한다.
const browser = await chromium.launch({ channel: 'chrome', args: ['--allow-file-access-from-files'] })
const page = await browser.newPage({ viewport: { width: 1488, height: 900 } })
const light = {}
for (const [n, fp] of pages.entries()) {
  await page.goto(pathToFileURL(fp).href)
  await page.waitForTimeout(1200)
  const res = await page.evaluate(async () => {
    const out = {}
    for (const fig of document.querySelectorAll('figure')) {
      const img = fig.querySelector('img')
      if (!img.complete || !img.naturalWidth) continue
      const c = document.createElement('canvas')
      const w = 160
      const h = Math.max(1, Math.round((img.naturalHeight / img.naturalWidth) * w))
      c.width = w
      c.height = h
      const g = c.getContext('2d')
      try {
        g.drawImage(img, 0, 0, w, h)
        const d = g.getImageData(0, 0, w, h).data
        let n = 0
        let lum = 0
        for (let i = 0; i < d.length; i += 4) {
          if (d[i + 3] < 128) continue
          n++
          lum += (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255
        }
        const transparent = 1 - n / (w * h)
        if (n > 50 && lum / n > 0.9 && transparent > 0.15) {
          out[fig.dataset.file] = true
          fig.querySelector('.b').style.background = '#26313d' // 앱에서처럼 어두운 판 위에 놓고 본다
        }
      } catch {
        /* 캔버스 오염 */
      }
    }
    return out
  })
  Object.assign(light, res)
  await page.screenshot({ path: path.join(out, `p${n}.png`), fullPage: true })
}
await browser.close()
fs.writeFileSync(path.join(root, '.cache', 'intl_harvest', 'light.json'), JSON.stringify(light, null, 1))
fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify(items.map((x, i) => ({ n: i, ...x })), null, 1))
console.log(`시트 ${pages.length}쪽 · 로고 ${items.length} · 흰 글자 ${Object.keys(light).length}`)
