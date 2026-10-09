// first-time feel: bare openings, taste corrections, feasibility language
import { chromium } from 'playwright'
import { existsSync } from 'node:fs'
const URL = 'http://localhost:4173'
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
await page.route('**/api/imagine/*', (r) => r.fulfill({ status: 200, body: '{"configured":false}' }))
await page.route(/pollinations\.ai/, (r) => r.fulfill({ status: 403 }))
const input = page.getByRole('textbox', { name: 'Your thought' })
const say = async (t: string, wait = 3200) => { await input.fill(t); await input.press('Enter'); await page.waitForTimeout(wait) }
const subject = () => page.locator('.thought-name').textContent()

await page.goto(URL, { waitUntil: 'networkidle' })
await page.screenshot({ path: '/tmp/taste-00-empty.png' })

// bare noun-phrase opening — no verb, no mode selection
await say('a city in 2100', 5000)
console.log('subject:', (await subject())?.trim())
await page.screenshot({ path: '/tmp/taste-01-city.png' })

// taste corrections on a product
await say('start over', 1000)
await say('i want a premium sparkling water brand', 4500)
await say('give it a gold cap', 3200)
await say('less gold', 3200)
await say('warmer', 3200)
await page.screenshot({ path: '/tmp/taste-02-warmer.png' })
await say('too busy', 3200)

// feasibility language
await say('start over', 1000)
await say('i want to open a 30-room boutique hotel in oxford', 4500)
await say('what would have to be true for this to work', 3500)
console.log('req card:', await page.locator('.sim-card').isVisible())
await page.screenshot({ path: '/tmp/taste-03-requirements.png' })
await say('optimize for cost', 3500)
await page.screenshot({ path: '/tmp/taste-04-optimize.png' })

// what-if opening
await say('start over', 1000)
await say('what if we built a hotel on mars', 5000)
console.log('mars subject:', (await subject())?.trim())
await page.screenshot({ path: '/tmp/taste-05-mars.png' })

console.log('ERRORS:', errors.length ? errors : 'none')
await browser.close()
