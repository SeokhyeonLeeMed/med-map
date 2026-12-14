/**
 * 한국 기관 누리집 첫 화면(과 영문 누리집 첫 화면)에서 공식 영문 명칭 후보를 모은다(조사용).
 * 기관마다 첫 화면을 한 번씩만 연다. 결과: .cache/kr_en/results.json
 *   node scripts/kr_homepage_en.mjs <targets.json> [동시 탭 수=5]    targets = [{ id, urls: [...] }]
 */
import { chromium } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

const OUT = path.resolve('.cache/kr_en')
fs.mkdirSync(OUT, { recursive: true })
const resultsPath = path.join(OUT, 'results.json')
const targets = JSON.parse(fs.readFileSync(process.argv[2], 'utf-8'))
const workers = Number(process.argv[3] || 5)
const results = fs.existsSync(resultsPath) ? JSON.parse(fs.readFileSync(resultsPath, 'utf-8')) : {}
const NAV = Number(process.env.MEDMAP_NAV_TIMEOUT || 30000) // 느린 누리집 재시도용
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))])

function collect() {
  const txt = (s) => (s || '').replace(/\s+/g, ' ').trim()
  const meta = (sel) => txt(document.querySelector(sel)?.getAttribute('content'))
  const copy = []
  for (const el of document.querySelectorAll('footer, address, p, span, div, li, small')) {
    if (el.children.length > 6) continue
    const t = txt(el.textContent)
    if (t.length < 300 && /(©|ⓒ|\(c\)|copyright)/i.test(t) && /[A-Za-z]{4}/.test(t) && !copy.includes(t)) copy.push(t)
    if (copy.length > 6) break
  }
  const alts = [...document.querySelectorAll('img[alt], a[title], [aria-label]')]
    .map((e) => txt(e.getAttribute('alt') || e.getAttribute('title') || e.getAttribute('aria-label')))
    .filter((a) => /^[A-Za-z][A-Za-z .,'’&()\-]{8,80}$/.test(a))
  const eng = [...document.querySelectorAll('a[href]')]
    .filter((a) => /^(eng|english|en|영문|영문홈페이지|global|international)$/i.test(txt(a.textContent)) || /\/(eng|en|english)(\/|\.|$|index)/i.test(a.getAttribute('href') || '') || /^https?:\/\/(eng|english|en)\./i.test(a.href))
    .map((a) => a.href).filter((h) => /^https?:/.test(h))
  return { url: location.href, title: txt(document.title), siteName: meta('meta[property="og:site_name"]'), ogTitle: meta('meta[property="og:title"]'), copy, alts: [...new Set(alts)].slice(0, 12), eng: [...new Set(eng)].slice(0, 4) }
}

// http 전용 누리집을 Chrome 의 https 자동 전환이 ERR_BLOCKED_BY_CLIENT 로 막으므로 끈다.
const browser = await chromium.launch({ channel: 'chrome', args: ['--disable-features=HttpsUpgrades,HttpsFirstBalancedModeAutoEnable,HttpsFirstModeV2ForTypicallySecureUsers,HttpsFirstBalancedMode'] })
const ctx = await browser.newContext({ locale: 'ko-KR', ignoreHTTPSErrors: true, userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' })
const queue = targets.filter((t) => !results[t.id]?.ok)
async function visit(page, url) {
  try {
    await withTimeout(page.goto(url, { waitUntil: 'domcontentloaded', timeout: NAV }), NAV + 5000)
  } catch (err) {
    // 첫 화면이 스크립트로 다른 주소로 넘기면 goto 가 '중단'으로 끝난다. 넘어간 화면을 그대로 읽는다.
    if (!/interrupted|destroyed|frame was detached/i.test(String(err.message))) throw err
  }
  await page.waitForTimeout(3000)
  try {
    return await withTimeout(page.evaluate(collect), 10000)
  } catch {
    await page.waitForTimeout(3000)
    return await withTimeout(page.evaluate(collect), 10000)
  }
}
async function worker() {
  while (queue.length) {
    const t = queue.shift()
    const page = await ctx.newPage()
    const rec = { ok: false, pages: [], errors: [] }
    for (const u of t.urls) {
      try {
        const main = await visit(page, u)
        rec.pages.push(main)
        for (const e of main.eng.slice(0, 2)) {
          try { rec.pages.push(await visit(page, e)) } catch (err) { rec.errors.push(e + ' ' + String(err.message).slice(0, 60)) }
        }
        rec.ok = true
        break
      } catch (err) { rec.errors.push(u + ' ' + String(err.message).slice(0, 60)) }
    }
    results[t.id] = rec
    fs.writeFileSync(resultsPath, JSON.stringify(results, null, 1))
    console.log(t.id, rec.ok ? rec.pages.map((p) => p.title).join(' || ').slice(0, 150) : 'X ' + rec.errors.join('; '))
    await page.close().catch(() => {})
  }
}
await Promise.all(Array.from({ length: workers }, worker))
await browser.close()
