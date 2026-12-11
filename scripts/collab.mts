// COLLAB WALKTHROUGH — two people, one idea, real shared state.
// A shares the space; B opens the link; words on either side
// become the same world on both.
import { chromium } from 'playwright'
import { existsSync } from 'node:fs'
const URL = process.env.IMAGINE_URL ?? 'http://localhost:4173'
const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
// P12 — the shared-world gate is founder-owned; the probe stands in
// for an approved build so the collab journey still exercises
await ctx.addInitScript(() => { (globalThis as { __IMAGINE_SHARED_WORLD?: boolean }).__IMAGINE_SHARED_WORLD = true })
const errors: string[] = []
const mk = async () => {
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message))
  await p.route('**/api/imagine/*', (r) => r.fulfill({ status: 200, body: '{"configured":false}' }))
  await p.route(/pollinations\.ai/, (r) => r.fulfill({ status: 403, body: '{}' }))
  return p
}
const A = await mk()
const B = await mk()
const sayA = async (t: string, wait = 3000) => { await A.getByRole('textbox', { name: 'Your thought' }).fill(t); await A.getByRole('textbox', { name: 'Your thought' }).press('Enter'); await A.waitForTimeout(wait) }
const sayB = async (t: string, wait = 3000) => { await B.getByRole('textbox', { name: 'Your thought' }).fill(t); await B.getByRole('textbox', { name: 'Your thought' }).press('Enter'); await B.waitForTimeout(wait) }
const ok = (name: string, cond: boolean) => console.log(`${cond ? '✓' : '✗ FAIL'} ${name}`)

// — DEMO 2, the collaborative sequence —
await A.goto(URL + '/legacy', { waitUntil: 'networkidle' })
await sayA('I want to open a tiny Italian restaurant in Oxford', 5000)

// A opens the shared space, copies the link
await A.getByRole('button', { name: 'Share' }).click()
await A.waitForTimeout(600)
const link = await A.locator('.invite-link').inputValue().catch(() => null)
ok('invite link produced', !!link && /space=/.test(link!))
await A.screenshot({ path: '/tmp/collab-01-invite.png' })

// B opens the link — lands inside A's idea
await B.goto(link!, { waitUntil: 'networkidle' })
await B.waitForTimeout(4000)
const bWorld = await B.evaluate(() => { const h = JSON.parse(localStorage.getItem('imagine.history.v1') ?? 'null'); const head = h?.nodes?.find((n: any) => n.id === h.headId); return head?.world })
ok('B landed inside the idea', /restaurant/i.test(bWorld?.subject ?? ''))
await B.screenshot({ path: '/tmp/collab-02-inside.png' })

// A adds the marble bar — B's world gains it
await A.keyboard.press('Escape')
await sayA('Marble bar')
await B.waitForTimeout(1200)
const bWorld2 = await B.evaluate(() => { const h = JSON.parse(localStorage.getItem('imagine.history.v1') ?? 'null'); const head = h?.nodes?.find((n: any) => n.id === h.headId); return head?.world })
ok("A's bar arrived in B's world", (bWorld2?.objects ?? []).some((o: any) => /bar/.test(o.name)))

// B riffs — the change flows back to A
await sayB('Longer bar')
await A.waitForTimeout(1200)
const aWorld = await A.evaluate(() => { const h = JSON.parse(localStorage.getItem('imagine.history.v1') ?? 'null'); const head = h?.nodes?.find((n: any) => n.id === h.headId); return head?.world })
ok("B's riff changed A's world", (aWorld?.objects ?? []).some((o: any) => /bar/.test(o.name) && ((o.spec?.w ?? 0) > 2 || o.descriptors.includes('longer'))))
await A.screenshot({ path: '/tmp/collab-03-shared.png' })

// presence — each sees the other
const aPresence = await A.locator('.presence').textContent().catch(() => '')
ok('A sees someone here', /\+\s*1/.test(aPresence ?? ''))

// scenario — assumption + run, on the shared idea
await sayA('what if this is a football weekend', 1500)
await sayB('run it')
await A.waitForTimeout(1000)
const simVisible = await A.locator('.sim-card').isVisible().catch(() => false)
ok('scenario card on screen', simVisible)
await A.screenshot({ path: '/tmp/collab-04-scenario.png' })

// branches + compare + choose
await sayA('show me three directions', 3500)
const altCount = await A.locator('.possibility').count()
ok('directions appeared', altCount >= 2)
await sayA("let's go with B")
const aDecisions = await A.evaluate(() => { const h = JSON.parse(localStorage.getItem('imagine.history.v1') ?? 'null'); const head = h?.nodes?.find((n: any) => n.id === h.headId); return head?.world?.decisions })
ok('choice became a decision the idea remembers', (aDecisions ?? []).some((d: any) => d.question === 'which direction'))
await A.screenshot({ path: '/tmp/collab-05-chosen.png' })

// talk log — the conversation lives in the space
await A.keyboard.press('Escape')
await A.waitForTimeout(400)
await A.locator('.presence').click()
await A.waitForTimeout(500)
const talkLines = await A.locator('.talk-log p').count()
ok('conversation attached to the idea', talkLines >= 3)
await A.screenshot({ path: '/tmp/collab-06-together.png' })

console.log('ERRORS:', errors.length ? errors : 'none')
await browser.close()
console.log('collab done')
