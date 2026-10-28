// SOMEDAY SHOTS — captures every changed screen into
// docs/screens/someday/ at desktop + mobile for design review.
//   npx vite --port 5199
//   npx tsx scripts/someday-shots.mts
import { chromium } from 'playwright'
import { existsSync, mkdirSync } from 'node:fs'
const URL = 'http://localhost:5199'
const OUT = 'docs/screens/someday'
mkdirSync(OUT, { recursive: true })
const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) })
const errors: string[] = []
const mk = async (w: number, h: number) => {
  const page = await (await browser.newContext({ viewport: { width: w, height: h } })).newPage()
  page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message))
  await page.addInitScript('globalThis.__IMAGINE_CONSTRUCT = true')
  await page.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{"configured":false}' }))
  return page
}

// ── entry ──
const home = await mk(1440, 900)
await home.goto(URL + '/', { waitUntil: 'networkidle' })
await home.waitForTimeout(900)
await home.screenshot({ path: `${OUT}/entry-1440.png` })
const homeM = await mk(390, 844)
await homeM.goto(URL + '/', { waitUntil: 'networkidle' })
await homeM.waitForTimeout(900)
await homeM.screenshot({ path: `${OUT}/entry-390.png` })

// ── workspace: object scene, selbar+inspector, shortcuts ──
const ws = await mk(1440, 900)
await ws.goto(URL + '/play?idea=' + encodeURIComponent('a marble run'), { waitUntil: 'domcontentloaded' })
await ws.waitForSelector('.outline-row', { timeout: 20000 })
await ws.waitForTimeout(3200)
await ws.screenshot({ path: `${OUT}/workspace-1440.png` })
await ws.locator('.outline-row').first().click()
await ws.waitForTimeout(500)
await ws.keyboard.press('?')
await ws.waitForTimeout(400)
await ws.screenshot({ path: `${OUT}/workspace-selected-keys.png` })
await ws.keyboard.press('?')
// present mode — chrome hidden
await ws.keyboard.press('Tab')
await ws.waitForTimeout(400)
await ws.screenshot({ path: `${OUT}/workspace-present.png` })
await ws.keyboard.press('Tab')

// ── workspace mobile ──
const wsM = await mk(390, 844)
await wsM.goto(URL + '/play?idea=' + encodeURIComponent('a marble run'), { waitUntil: 'domcontentloaded' })
await wsM.waitForSelector('.outline-row', { timeout: 20000 }).catch(() => {})
await wsM.waitForTimeout(3200)
await wsM.screenshot({ path: `${OUT}/workspace-390.png` })

// ── world: build + be hud ──
const w = await mk(1440, 900)
await w.goto(URL + '/play?world=alpine-lake', { waitUntil: 'domcontentloaded' })
await w.waitForFunction(`(window.__imagine?.engine?.["working"]?.generation?.seed ?? null) !== null`, undefined, { timeout: 25000 })
await w.waitForTimeout(3500)
await w.screenshot({ path: `${OUT}/world-build.png` })
await w.waitForFunction('!!window.__imagine?.view?.()', undefined, { timeout: 10000 })
await w.locator('.modeswitch [role="tab"]', { hasText: 'Be' }).click()
await w.waitForTimeout(2200)
await w.screenshot({ path: `${OUT}/world-be.png` })
// comfort popover
await w.locator('.behud').getByRole('button', { name: 'Comfort', exact: true }).click()
await w.waitForTimeout(400)
await w.screenshot({ path: `${OUT}/world-be-comfort.png` })

// ── library ──
const lib = await mk(1440, 900)
await lib.goto(URL + '/library', { waitUntil: 'networkidle' })
await lib.waitForTimeout(600)
await lib.screenshot({ path: `${OUT}/library-1440.png` })

console.log(errors.length ? `errors: ${errors.join(' | ')}` : 'all shots captured, no page errors')
await browser.close()
process.exit(errors.length ? 1 : 0)
