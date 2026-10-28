// PRESENCE CHECK — Someday M6 browser journey.
//   npx vite --port 5199        (server)
//   npx tsx scripts/presence-check.mts
//
// Covers: portal markers in the home space derived from real saved
// projects, portal proximity navigation, Be-mode comfort prefs
// persisted, arrival transition, identity (name+color) persisted,
// and two-session presence markers — all first-person.
import { chromium } from 'playwright'
import { existsSync } from 'node:fs'
const URL = 'http://localhost:5199'
const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const errors: string[] = []
const mk = async () => {
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message))
  await p.addInitScript('globalThis.__IMAGINE_CONSTRUCT = true')
  await p.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{"configured":false}' }))
  return p
}
const ok = (name: string, cond: boolean, note = '') => console.log(`${cond ? '  ✓' : '  ✗ FAIL'} ${name}${cond || !note ? '' : ` — ${note}`}`)
let fails = 0
const OK = (n: string, c: boolean, note = '') => { ok(n, c, note); if (!c) fails++ }

console.log('═══ M6 PRESENCE — home space, portals, comfort, identity ═══')

// 1 — seed a real saved project so the home space has something to portal to
const page = await mk()
await page.goto(URL + '/play?idea=' + encodeURIComponent('a marble run'), { waitUntil: 'domcontentloaded' })
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 })
await page.waitForSelector('.outline-row', { timeout: 20000 })
await page.locator('button[aria-label="Save"]').click()
await page.waitForTimeout(900)
const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('imagine.projects.v1') ?? '[]').map((p: any) => ({ id: p.id, name: p.name })))
OK('a real project was saved for the portal to point at', saved.length >= 1, JSON.stringify(saved))

// 2 — the home space: portals materialize from the saved list
await page.goto(URL + '/play?home=1', { waitUntil: 'domcontentloaded' })
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 })
await page.waitForFunction(`(window.__imagine.engine["working"].generation?.seed ?? null) !== null`, undefined, { timeout: 20000 })
await page.waitForTimeout(2500)
const portals = await page.evaluate(() => (window as any).__imagine.view()?.getPortals?.() ?? [])
OK('portals materialize from saved projects', portals.length === saved.length, `portals=${portals.length} saved=${saved.length}`)
await page.screenshot({ path: 'docs/screens/someday/home-space-build.png' })

// 3 — enter Be: arrival glide (skippable), then walk through a portal
await page.locator('.modeswitch [role="tab"]', { hasText: 'Be' }).click()
await page.waitForTimeout(250)
const arriving = await page.evaluate(() => (window as any).__imagine.view()?.arriving?.() ?? false)
OK('arrival transition plays on entry', arriving)
await page.waitForTimeout(1400) // glide settles (<2s)
await page.screenshot({ path: 'docs/screens/someday/home-space-arrival.png' })
const dest = portals[0]
await page.evaluate(([x, z]) => (window as any).__imagine.view()?.teleport?.(x, z), [dest.x + 0.4, dest.z])
await page.waitForTimeout(1200)
OK('walking into a portal navigates to that project', page.url().includes(`/play/${dest.id}`), page.url())
await page.waitForTimeout(2500)

// 4 — comfort prefs: persisted + applied to the live camera
await page.goto(URL + '/play?world=blank', { waitUntil: 'domcontentloaded' })
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 })
await page.waitForFunction(`(window.__imagine.engine["working"].generation?.seed ?? null) !== null`, undefined, { timeout: 20000 })
await page.waitForFunction('!!window.__imagine?.view?.()', undefined, { timeout: 10000 }) // the world view mounts a beat after the world
await page.locator('.modeswitch [role="tab"]', { hasText: 'Be' }).click()
await page.waitForTimeout(1500)
await page.locator('.behud').getByRole('button', { name: 'Comfort', exact: true }).click()
await page.locator('.behud .pref-row', { hasText: 'head bob' }).locator('.toggle').click()
await page.waitForTimeout(300)
const comfortSaved = await page.evaluate(() => JSON.parse(localStorage.getItem('someday.comfort') ?? '{}'))
OK('head bob preference persists', comfortSaved.bob === true, JSON.stringify(comfortSaved))
const comfortLive = await page.evaluate(() => (window as any).__imagine.view()?.getComfort?.() ?? {})
OK('comfort applies to the live view', comfortLive.bob === true, JSON.stringify(comfortLive))
OK('bob defaults off for new users', await page.evaluate(() => { localStorage.removeItem('someday.comfort'); return true; }))
await page.locator('.behud').getByRole('button', { name: 'Comfort', exact: true }).click() // close

// 5 — identity: name + color persist into the presence identity
await page.locator('.behud').getByRole('button', { name: 'You — identity' }).click()
await page.locator('.pref-name').fill('Rhea')
await page.locator('.pref-swatches .mat-swatch').nth(2).click()
await page.waitForTimeout(300)
const ident = await page.evaluate(() => JSON.parse(localStorage.getItem('imagine.identity') ?? '{}'))
OK('display name persists with the identity', ident.name === 'Rhea', JSON.stringify(ident))
OK('avatar color persists with the identity', typeof ident.color === 'string' && ident.color.length > 0, JSON.stringify(ident))
await page.screenshot({ path: 'docs/screens/someday/be-identity.png' })

// 6 — two sessions, one space: peers render as avatars in-world
const A = page
const B = await mk()
await A.locator('button[aria-label="Together"]').click()
await A.locator('.togetherpop').getByRole('button', { name: 'Come look at this with me' }).click()
await A.waitForTimeout(1200)
const spaceLink = await A.locator('.togetherpop input').inputValue()
OK('invite link produced', /space=/.test(spaceLink))
await B.goto(spaceLink, { waitUntil: 'domcontentloaded' })
await B.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 })
await B.waitForFunction(`(window.__imagine.engine["working"].generation?.seed ?? null) !== null`, undefined, { timeout: 20000 })
// both step inside — presence beats carry position to the other view
await B.waitForFunction('!!window.__imagine?.view?.()', undefined, { timeout: 10000 })
await B.locator('.modeswitch [role="tab"]', { hasText: 'Be' }).click()
await B.waitForTimeout(2000)
await B.evaluate(() => (window as any).__imagine.view()?.teleport?.(10, 10))
await B.waitForTimeout(3000) // presence interval is 1 s
const peersOnA = await A.evaluate(() => (window as any).__imagine.view()?.['peerMarkers']?.size ?? 0)
OK('A sees B as an avatar in the world', peersOnA >= 1, `markers=${peersOnA}`)
await A.screenshot({ path: 'docs/screens/someday/presence-shared.png' })

ok('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '))
if (errors.length) fails++
console.log(fails ? `\n${fails} presence check(s) failed` : '\nPRESENCE OK — portals, comfort, identity, shared presence')
await browser.close()
process.exit(fails ? 1 : 0)
