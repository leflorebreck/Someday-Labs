import { chromium } from 'playwright'
import { existsSync } from 'node:fs'
const URL = process.env.IMAGINE_URL ?? 'http://localhost:5199'
const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors: string[] = []
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message))
await page.route('**/api/imagine/*', (r) => r.fulfill({ status: 200, body: '{"configured":false}' }))
await page.route(/pollinations\.ai/, (r) => r.fulfill({ status: 403, body: '{}' }))
const input = page.locator('.command input')
const say = async (t: string, wait = 3200) => { await input.fill(t); await input.press('Enter'); await page.waitForTimeout(wait) }
const shot = (n: string) => page.screenshot({ path: `/tmp/demo-${n}.png` })

await page.goto(URL + '/play', { waitUntil: 'networkidle' })
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 })
if (await page.locator('.empty-invite').isVisible().catch(() => false)) await page.locator('.empty-invite').click()
await say('I want a premium sparkling water brand', 5000); await shot('01-hero')
await say('Make the bottle white'); await say('Make the liquid red'); await say('Give it a silver cap'); await shot('02-dressed')
await say('Put it on a marble counter'); await shot('03-marble')
await say('Turn it around', 1600); await shot('04-back')
await say('Put it in a grocery store'); await shot('05-grocery')
await say('Make it nighttime'); await shot('06-night')
await say('Let me see it from every angle', 1600); await shot('07-angle')
await say('start over', 800)
await say('I want to open a small Italian restaurant in Oxford', 5000); await shot('08-restaurant')
await say("There's a marble bar"); await say('Make the bar longer'); await shot('09-longer')
await say('Make it nighttime'); await shot('10-restaurant-night')
await say('Show me the interior'); await shot('11-interior')
await say('start over', 800)
await say('a woman walks into a train station in New York at midnight', 6000); await shot('12-story')
await say('Make it a watercolor', 5000); await shot('13-watercolor')
console.log('ERRORS:', errors.length ? errors : 'none')
await browser.close()
console.log('demo done')
