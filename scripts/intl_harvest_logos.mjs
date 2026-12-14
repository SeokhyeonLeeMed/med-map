// 미국·중국 기관 누리집 첫 화면에서 로고 하나를 골라 받는다(SVG 우선).
//
// 기관마다 첫 화면을 한 번만 연다(크롤링 아님). 후보 요소마다 점수를 매긴다.
//   + 'logo' 표시(id·class·alt·src·aria-label, 위로 4단계), 홈으로 가는 링크 안, 머리말(<header>·화면 위쪽 160px) 안
//   - 너무 작은 아이콘·소셜 단추·큰 배너·화면 아래쪽
// 점수가 비슷하면 SVG(인라인 <svg>, .svg 파일, CSS 배경 SVG)를 비트맵보다 먼저 고른다.
// 인라인 SVG 는 페이지 CSS 로 칠한 색이 빠지지 않도록 계산된 fill·stroke 등을 속성으로 박아 저장한다.
// 고른 요소의 화면 캡처(shot.png)도 함께 남긴다(원본 파일을 못 받을 때·확인용).
//
// 누리집이 해외 접속을 막거나(지역 차단·Cloudflare·403) 도메인이 없어졌으면, targets 의 주소를 Internet Archive
// 보관본(https://web.archive.org/web/2026if_/<주소>, 도구 막대 없는 형태)으로 바꿔 다시 돌린다(intl_web_logos.py wayback).
//
// 사용: node scripts/intl_harvest_logos.mjs <targets.json> [동시 탭 수=6]
//   targets.json = [{ "id": "us-h-...", "name": "...", "urls": ["https://..."] }, ...]
// 결과: .cache/intl_harvest/<id>/pick.<ext>, shot.png 와 .cache/intl_harvest/result.json
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
// 한국 기관처럼 다른 묶음은 MEDMAP_HARVEST_DIR 로 결과 폴더를 따로 둔다(result.json 이 섞이지 않게).
const outDir = process.env.MEDMAP_HARVEST_DIR ? path.resolve(process.env.MEDMAP_HARVEST_DIR) : path.join(root, '.cache', 'intl_harvest')
const resultPath = path.join(outDir, 'result.json')
const targets = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
const workers = Number(process.argv[3] || 6)
fs.mkdirSync(outDir, { recursive: true })
const result = fs.existsSync(resultPath) ? JSON.parse(fs.readFileSync(resultPath, 'utf8')) : {}
const save = () => fs.writeFileSync(resultPath, JSON.stringify(result, null, 1))

const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))])
const extOf = (ct, url) => {
  if (/svg/.test(ct)) return '.svg'
  if (/png/.test(ct)) return '.png'
  if (/gif/.test(ct)) return '.gif'
  if (/webp/.test(ct)) return '.webp'
  if (/jpe?g/.test(ct)) return '.jpg'
  if (/avif/.test(ct)) return '.avif'
  const m = /\.(svg|png|gif|webp|jpe?g|avif)(\?|#|$)/i.exec(url)
  return m ? `.${m[1].toLowerCase().replace('jpeg', 'jpg')}` : '.bin'
}

// 페이지 안에서 돈다: 후보를 모아 점수를 매긴다.
function scan() {
  const LOGO = /logo|brand|wordmark|site-?title|navbar-brand|site-?name|header-?name|masthead|标志|标识|院徽|ロゴ/i
  const BAD = /ia-wordmark|wayback|internet archive|archive\.org\/(static|images)|facebook|twitter|instagram|youtube|linkedin|tiktok|weibo|wechat|weixin|douyin|search|menu|close|hamburger|arrow|chevron|caret|icon-|social|share|phone|mail|play|flag|qr|二维码|微信|微博|banner|slide|swiper|carousel|award|badge|rank|magnet|leapfrog|usnews|partner|accredit|joint ?commission|epic|mychart|app-?store|google-?play/i
  const out = []
  // Internet Archive 보관본(web.archive.org/web/<시각>if_/<원래 주소>)이면 원래 주소 기준으로 판단한다.
  const unwrap = (href) => {
    const u = new URL(href, location.href)
    const m = /^\/web\/\d+[a-z_]*\/(https?:\/\/.+)$/.exec(u.pathname + u.search)
    return m ? new URL(m[1]) : u
  }
  const origin = unwrap(location.href).origin
  const label = (el) => {
    const parts = []
    for (let e = el, d = 0; e && d < 4; e = e.parentElement, d++) {
      parts.push(e.id, e.className?.baseVal ?? e.className, e.getAttribute?.('alt'), e.getAttribute?.('title'), e.getAttribute?.('aria-label'))
      if (e.tagName === 'IMG') parts.push(e.getAttribute('src'))
    }
    return parts.filter((x) => typeof x === 'string' && x).join(' ')
  }
  const homeLink = (el) => {
    const a = el.closest('a')
    if (!a) return false
    try {
      const u = unwrap(a.getAttribute('href') || '')
      return u.origin === origin && /^\/?(index\.(s?html?|php|aspx?|jsp))?$/i.test(u.pathname.replace(/^\/(en|en-us|cn|zh|zh-cn)\/?$/i, '/')) && !u.hash.length
    } catch {
      return false
    }
  }
  const inHeader = (el) => !!el.closest('header, [role="banner"], .header, #header, .site-header, nav, .navbar, .top, #top, .head, #head')
  const score = (el, r, kind, lab) => {
    const top = r.top + window.scrollY
    if (r.width < 30 || r.height < 14 || r.width > 900 || r.height > 320) return -99
    let s = 0
    if (LOGO.test(lab)) s += 5
    if (homeLink(el)) s += 4
    if (inHeader(el)) s += 2
    if (top < 170) s += 3
    else if (top < 400) s += 1
    else if (top > 1200) s -= 4
    if (r.left < 520) s += 1
    if (BAD.test(lab)) s -= 6
    if (r.width < 60 && r.height < 40) s -= 3
    if (r.width / r.height > 1.4) s += 1 // 가로로 긴 로고(이름이 같이 있는 것)
    return s
  }
  for (const img of document.querySelectorAll('img, picture source')) {
    if (img.tagName !== 'IMG') continue
    const r = img.getBoundingClientRect()
    const lab = label(img)
    const src = img.currentSrc || img.src
    if (!src) continue
    const sv = /\.svg(\?|#|$)/i.test(src) || src.startsWith('data:image/svg')
    out.push({ kind: sv ? 'img-svg' : 'img', src, lab: lab.slice(0, 160), r: [r.left, r.top + scrollY, r.width, r.height], s: score(img, r, 'img', lab), nw: img.naturalWidth, nh: img.naturalHeight })
  }
  let k = 0
  for (const svg of document.querySelectorAll('svg')) {
    if (svg.parentElement?.closest('svg')) continue
    const r = svg.getBoundingClientRect()
    const lab = label(svg)
    const s = score(svg, r, 'svg', lab)
    if (s < 3) continue
    svg.setAttribute('data-harvest', String(k))
    out.push({ kind: 'svg-inline', ref: k++, lab: lab.slice(0, 160), r: [r.left, r.top + scrollY, r.width, r.height], s })
  }
  for (const el of document.querySelectorAll('a, h1, div, span, i, strong, p, li')) {
    const st = getComputedStyle(el)
    if (!/url\(/.test(st.backgroundImage)) continue
    const lab = label(el)
    if (!LOGO.test(lab) && !homeLink(el)) continue
    const m = /url\(["']?([^"')]+)/.exec(st.backgroundImage)
    if (!m) continue
    const src = new URL(m[1], document.baseURI).href
    const r = el.getBoundingClientRect()
    const sprite = st.backgroundPosition && !/^(0(px|%)? ?){1,2}$|center|^50%/.test(st.backgroundPosition.trim())
    out.push({ kind: /\.svg(\?|#|$)/i.test(src) ? 'bg-svg' : 'bg', src, sprite, lab: lab.slice(0, 160), r: [r.left, r.top + scrollY, r.width, r.height], s: score(el, r, 'bg', lab) })
  }
  const icons = []
  for (const ln of document.querySelectorAll('link[rel*="apple-touch-icon"], link[rel="icon"], link[rel="shortcut icon"]')) {
    const href = ln.getAttribute('href')
    if (href) icons.push({ src: new URL(href, document.baseURI).href, sizes: ln.getAttribute('sizes') || '', rel: ln.getAttribute('rel') })
  }
  return { cands: out.filter((c) => c.s > -50), icons, title: document.title }
}

// 페이지 안에서 돈다: 고른 인라인 SVG 를 계산된 스타일을 박은 독립 파일로 만든다.
function inlineSvg(ref) {
  const svg = document.querySelector(`svg[data-harvest="${ref}"]`)
  if (!svg) return null
  const PROPS = ['fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-linecap', 'stroke-linejoin', 'opacity', 'display', 'visibility', 'font-family', 'font-size', 'font-weight', 'letter-spacing', 'stop-color', 'stop-opacity', 'clip-rule']
  const c = svg.cloneNode(true)
  const src = [svg, ...svg.querySelectorAll('*')]
  const dst = [c, ...c.querySelectorAll('*')]
  src.forEach((el, i) => {
    const cs = getComputedStyle(el)
    const d = dst[i]
    for (const p of PROPS) {
      const v = cs.getPropertyValue(p)
      if (v && !(p === 'display' && v !== 'none') && !(p === 'visibility' && v === 'visible')) d.setAttribute(p, v)
    }
    d.removeAttribute('class')
    d.removeAttribute('style')
  })
  for (const u of c.querySelectorAll('use')) {
    const ref2 = (u.getAttribute('href') || u.getAttribute('xlink:href') || '').replace(/^.*#/, '')
    const sym = ref2 && document.getElementById(ref2)
    if (sym && !c.querySelector('#' + CSS.escape(ref2))) {
      const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs')
      defs.appendChild(sym.cloneNode(true))
      c.insertBefore(defs, c.firstChild)
    }
  }
  const r = svg.getBoundingClientRect()
  c.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  c.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink')
  if (!c.getAttribute('viewBox')) c.setAttribute('viewBox', `0 0 ${r.width} ${r.height}`)
  c.setAttribute('width', String(Math.round(r.width)))
  c.setAttribute('height', String(Math.round(r.height)))
  c.removeAttribute('data-harvest')
  return c.outerHTML
}

// Chrome 은 http 주소를 https 로 올려 보내다 실패하면 ERR_BLOCKED_BY_CLIENT 를 낸다(중국 병원 누리집 다수가 http 전용).
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--disable-features=HttpsUpgrades,HttpsFirstBalancedModeAutoEnable,HttpsFirstModeV2ForTypicallySecureUsers,HttpsFirstBalancedMode'],
})
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 2,
  locale: 'en-US',
  ignoreHTTPSErrors: true,
  userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36',
})

async function harvest(t) {
  const dir = path.join(outDir, t.id)
  fs.mkdirSync(dir, { recursive: true })
  const rec = { name: t.name, tried: [], date: new Date().toISOString().slice(0, 10) }
  // 열리지 않으면 http ↔ https 를 바꿔 한 번 더 연다.
  const flip = (u) => (u.startsWith('https://') ? 'http://' + u.slice(8) : u.startsWith('http://') ? 'https://' + u.slice(7) : null)
  const urls = [...t.urls]
  for (let ui = 0; ui < urls.length; ui++) {
    const url = urls[ui]
    const page = await ctx.newPage()
    page.on('dialog', (d) => d.dismiss().catch(() => {}))
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 })
      await page.waitForTimeout(3500)
      // Cloudflare 등의 확인 화면이면 스스로 넘어갈 때까지 조금 더 기다린다.
      for (let i = 0; i < 5 && /just a moment|attention required|checking your browser|请稍候|安全验证/i.test(await page.title().catch(() => '')); i++) {
        await page.waitForTimeout(3000)
      }
      // 쿠키 동의 창이 로고를 가리면 닫는다.
      await page.locator('button:has-text("Accept"), button:has-text("I agree"), button:has-text("同意")').first().click({ timeout: 800 }).catch(() => {})
      const found = await withTimeout(page.evaluate(scan), 15000)
      const ranked = found.cands
        // 같은 로고의 흰색판(어두운 배경용)보다 기본판을 먼저 고른다.
        .map((c) => ({ ...c, rank: c.s + (/svg/.test(c.kind) ? 2 : 0) - (c.sprite ? 3 : 0) - (/white|reverse|inverse|knockout|wht|negative|footer|反白/i.test(c.lab) ? 2 : 0) }))
        .sort((a, b) => b.rank - a.rank)
      rec.tried.push({ url, final: page.url(), title: found.title.slice(0, 120), top: ranked.slice(0, 4).map((c) => ({ kind: c.kind, s: c.s, lab: c.lab.slice(0, 80), src: c.src?.slice(0, 200) })) })
      let pick = null
      for (const c of ranked.slice(0, 5)) {
        if (c.s < 5) break
        try {
          let body, ext
          if (c.kind === 'svg-inline') {
            const html = await page.evaluate(inlineSvg, c.ref)
            if (!html || html.length < 200) continue
            body = Buffer.from(html)
            ext = '.svg'
          } else if (c.src.startsWith('data:')) {
            const m = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(c.src)
            body = m[2] ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3]))
            ext = extOf(m[1], '')
          } else {
            const r = await ctx.request.get(c.src, { timeout: 25000, headers: { Referer: page.url() } }).catch(() => null)
            if (r?.ok()) {
              body = await r.body()
              ext = extOf(r.headers()['content-type'] ?? '', c.src)
            } else {
              // 바깥 요청이 막히면(봇 차단·핫링크 차단) 페이지 안에서 같은 주소를 받는다.
              const got = await withTimeout(
                page.evaluate(async (u) => {
                  const res = await fetch(u, { credentials: 'include' })
                  if (!res.ok) return null
                  const b = new Uint8Array(await res.arrayBuffer())
                  let s = ''
                  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
                  return { ct: res.headers.get('content-type') || '', b64: btoa(s) }
                }, c.src),
                20000,
              ).catch(() => null)
              if (got) {
                body = Buffer.from(got.b64, 'base64')
                ext = extOf(got.ct, c.src)
              } else if (c.s >= 8) {
                // 그래도 안 되면 그 요소를 화면에서 찍는다(비트맵).
                const [x, y, w, h] = c.r
                body = await page.screenshot({ clip: { x, y, width: w, height: h }, fullPage: true, omitBackground: true, timeout: 15000 })
                ext = '.png'
                c.kind += '+shot'
              } else continue
            }
          }
          if (body.length < 150 || ext === '.bin') continue
          for (const f of fs.readdirSync(dir)) if (f.startsWith('pick.')) fs.unlinkSync(path.join(dir, f))
          fs.writeFileSync(path.join(dir, 'pick' + ext), body)
          const [x, y, w, h] = c.r
          await page.screenshot({ path: path.join(dir, 'shot.png'), clip: { x: Math.max(0, x - 2), y: Math.max(0, y - 2), width: w + 4, height: h + 4 }, fullPage: true, timeout: 15000 }).catch(() => {})
          pick = { file: 'pick' + ext, kind: c.kind, src: c.src?.slice(0, 300) ?? null, s: c.s, lab: c.lab.slice(0, 120), box: c.r.map(Math.round), sprite: !!c.sprite, page: page.url() }
          break
        } catch {
          /* 다음 후보 */
        }
      }
      if (!pick) {
        // 로고 요소를 못 찾으면 큰 apple-touch-icon 이라도(정사각 문장 표식).
        const icon = found.icons.find((i) => /apple-touch/.test(i.rel)) || found.icons.find((i) => /(1[5-9]\d|[2-9]\d\d)x/.test(i.sizes))
        if (icon) {
          const r = await ctx.request.get(icon.src, { timeout: 20000 }).catch(() => null)
          if (r?.ok()) {
            const body = await r.body()
            const ext = extOf(r.headers()['content-type'] ?? '', icon.src)
            if (body.length > 500 && ext !== '.bin') {
              fs.writeFileSync(path.join(dir, 'pick' + ext), body)
              pick = { file: 'pick' + ext, kind: 'touch-icon', src: icon.src.slice(0, 300), s: 0, page: page.url() }
            }
          }
        }
      }
      if (pick) {
        rec.pick = pick
        await page.close().catch(() => {})
        break
      }
    } catch (e) {
      rec.tried.push({ url, error: e.message.split('\n')[0].slice(0, 140) })
      const alt = flip(url)
      if (alt && !urls.includes(alt) && !/NAME_NOT_RESOLVED/.test(e.message)) urls.splice(ui + 1, 0, alt)
    }
    await page.close().catch(() => {})
  }
  result[t.id] = rec
}

// HARVEST_REDO=1 은 전부, HARVEST_RETRY=1 은 로고를 못 받은 곳만 다시 연다.
const queue = targets.filter((t) => !result[t.id] || process.env.HARVEST_REDO || (process.env.HARVEST_RETRY && !result[t.id].pick))
console.log(`대상 ${targets.length} · 새로 열 곳 ${queue.length} · 동시 ${workers}`)
let done = 0
await Promise.all(
  Array.from({ length: workers }, async () => {
    while (queue.length) {
      const t = queue.shift()
      await withTimeout(harvest(t), 200000).catch((e) => {
        result[t.id] = { name: t.name, error: String(e.message).slice(0, 100) }
      })
      done++
      if (done % 20 === 0) {
        save()
        const got = Object.values(result).filter((r) => r.pick).length
        console.log(`  ${done} 곳 · 로고 받은 곳 누적 ${got}`)
      }
    }
  }),
)
save()
await browser.close()
const vals = targets.map((t) => result[t.id]).filter(Boolean)
const by = {}
for (const r of vals) by[r.pick?.kind ?? 'none'] = (by[r.pick?.kind ?? 'none'] || 0) + 1
console.log('완료', JSON.stringify(by))
