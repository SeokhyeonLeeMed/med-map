/**
 * 한국 기관의 나무위키 문서를 한 번씩 열어 세 가지를 모은다(조사용, 결과는 .cache/kr_namu/).
 *   1) 정보 상자의 영문 명칭 줄  2) 정보 상자 안의 그림(SVG 는 내려받는다)  3) 교육협력·위탁운영 등 관계 문장
 * 나무위키는 헤드리스 브라우저를 막으므로 창을 띄우되 화면 밖에 둔다. 그림은 같은 세션 + Referer 로만 받힌다.
 *   node scripts/kr_namu.mjs <targets.json> [동시 탭 수=3]     targets = [{ id, titles: ["문서 제목 후보", ...] }]
 */
import { chromium } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

const OUT = path.resolve('.cache/kr_namu')
fs.mkdirSync(OUT, { recursive: true })
const targets = JSON.parse(fs.readFileSync(process.argv[2], 'utf-8'))
// 둘로 나눠 돌릴 때는 결과 파일을 따로 둔다(MEDMAP_NAMU_RESULTS=results2.json) — 나중에 합친다.
const resultsPath = path.join(OUT, process.env.MEDMAP_NAMU_RESULTS || 'results.json')
const results = fs.existsSync(resultsPath) ? JSON.parse(fs.readFileSync(resultsPath, 'utf-8')) : {}

const browser = await chromium.launch({
  channel: 'chrome', headless: false,
  args: ['--disable-blink-features=AutomationControlled', '--window-position=-2400,-2400',
    // 화면 밖 창은 가려진 창으로 보고 타이머를 늦추므로 끈다.
    '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'],
})
const ctx = await browser.newContext({ locale: 'ko-KR' })
const KEYS = /교육협력|협력병원|위탁|수탁|부속|산하|계열|운영하는|운영한다|소속|의과대학|의학전문대학원|치과대학|교육병원|수련병원|분원|개명|명칭/

const queue = targets.filter((t) => !results[t.id]?.ok)
async function one(t) {
  const page = await ctx.newPage()
  let rec = { ok: false, tried: [] }
  for (const title of t.titles) {
    try {
      const resp = await page.goto('https://namu.wiki/w/' + encodeURIComponent(title), { waitUntil: 'domcontentloaded', timeout: 45000 })
      await page.waitForTimeout(2500)
      const status = resp?.status()
      rec.tried.push([title, status])
      if (status !== 200) continue
      const info = await page.evaluate(() => {
        const h = [...document.querySelectorAll('h2, h3')].find((e) => /^\s*1\./.test(e.textContent || ''))
        const before = (el) => !h || (el.compareDocumentPosition(h) & Node.DOCUMENT_POSITION_FOLLOWING)
        const imgs = [...document.querySelectorAll('img')]
          .map((i) => ({ el: i, src: i.getAttribute('data-src') || i.getAttribute('src') || '', alt: i.alt || '' }))
          .filter((x) => /i\.namu\.wiki\/i\//.test(x.src) && before(x.el))
          .map((x) => ({ src: x.src.startsWith('//') ? 'https:' + x.src : x.src, alt: x.alt }))
        const text = document.body.innerText
        return { docTitle: document.title.replace(/ - 나무위키$/, ''), imgs, text }
      })
      const lines = info.text.split('\n').map((s) => s.trim()).filter(Boolean)
      const i0 = lines.findIndex((l) => l === info.docTitle)
      const head = lines.slice(0, 80)
      const english = head.filter((l) => /^[A-Za-z][A-Za-z0-9 .,'’&()\-·:]{6,}$/.test(l) && !/^(CC BY|Cloudflare)/.test(l))
      const cat = (lines.find((l) => l.startsWith('분류')) || '').slice(0, 300)
      const snippets = []
      const body = info.text.replace(/\s+/g, ' ')
      for (const m of body.matchAll(new RegExp(KEYS, 'g'))) {
        const s = body.slice(Math.max(0, m.index - 90), m.index + 120)
        if (!snippets.some((x) => x.includes(s.slice(60, 150)))) snippets.push(s)
        if (snippets.length >= 14) break
      }
      rec = { ok: true, title, docTitle: info.docTitle, english, category: cat, intro: lines.slice(Math.max(0, i0), i0 + 40).join(' | ').slice(0, 1500), imgs: info.imgs, snippets, tried: rec.tried }
      // 정보 상자 SVG 는 받아 둔다(같은 세션 + Referer).
      const dir = path.join(OUT, t.id)
      fs.mkdirSync(dir, { recursive: true })
      let n = 0
      for (const im of info.imgs) {
        if (!/\.svg(\?|$)/.test(im.src)) continue
        try {
          const r = await page.request.get(im.src, { headers: { Referer: 'https://namu.wiki/' }, timeout: 30000 })
          if (r.ok()) {
            const f = `n${n++}.svg`
            fs.writeFileSync(path.join(dir, f), await r.body())
            im.file = f
          }
        } catch {}
      }
      break
    } catch (e) {
      rec.tried.push([title, String(e.message).slice(0, 80)])
    }
  }
  results[t.id] = rec
  fs.writeFileSync(resultsPath, JSON.stringify(results, null, 1))
  console.log(t.id, rec.ok ? rec.docTitle : 'X', rec.ok ? rec.english.slice(0, 2).join(' / ') : JSON.stringify(rec.tried))
  await page.close()
}
async function worker() {
  while (queue.length) {
    await one(queue.shift())
    await new Promise((r) => setTimeout(r, 1000))
  }
}
await Promise.all(Array.from({ length: Number(process.argv[3] || 3) }, worker))
await browser.close()
