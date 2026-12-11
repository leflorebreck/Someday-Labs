// H-M9 — cross-device-style sync: two pages in SEPARATE browser
// contexts (no BroadcastChannel between them) exchange ops through
// the LAN relay.
import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';

const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const relay = spawn('npx', ['tsx', 'scripts/relay.mts'], { env: { ...process.env, PORT: '8790' } });
await new Promise((r) => setTimeout(r, 2500));

const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const errs: string[] = [];
// two separate contexts — nothing local can bridge them
const ctx1 = await browser.newContext({ viewport: { width: 900, height: 600 } });
const ctx2 = await browser.newContext({ viewport: { width: 900, height: 600 } });
// P12 — the shared-world gate is founder-owned; the probe stands in
// for an approved build so the LAN journey still exercises
for (const c of [ctx1, ctx2]) await c.addInitScript(() => { (globalThis as { __IMAGINE_SHARED_WORLD?: boolean }).__IMAGINE_SHARED_WORLD = true; });
const p1 = await ctx1.newPage();
const p2 = await ctx2.newPage();
for (const p of [p1, p2]) p.on('pageerror', (e) => errs.push(e.message));
for (const p of [p1, p2]) await p.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) => r.fulfill({ status: 503, body: '{}' }));

const url = 'http://localhost:5199/play?world=desert-mesa&space=h9space&relay=ws://localhost:8790';
await p1.goto(url);
await p1.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
await p2.goto(url);
await p2.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
await p2.waitForTimeout(5000);

const hour1 = await p1.evaluate(`new Promise((r) => window.__imagine.engine.subscribe((s) => r(s.world?.time?.dateTime)))`);
console.log('host time:', hour1);
// guest issues a command — the op must replicate through the relay
await p2.getByRole('textbox', { name: 'Command' }).fill('make it night');
await p2.getByRole('textbox', { name: 'Command' }).press('Enter');
await p2.waitForTimeout(3000);
const hour2 = await p1.evaluate(`new Promise((r) => window.__imagine.engine.subscribe((s) => r(s.world?.time?.dateTime)))`);
console.log('host time after guest op:', hour2);
const peers = await p1.evaluate(`new Promise((r) => window.__imagine.engine.subscribe((s) => r(s.presence?.length ?? 0)))`);
console.log('host sees peers:', peers);
await p1.screenshot({ path: '/tmp/h9-lan.png' });
console.log('errors:', errs.length ? errs : 'none');
relay.kill();
await browser.close();
if (hour1 === hour2) { console.log('H-M9 FAIL — no sync'); process.exit(1); }
console.log('H-M9 OK — ops crossed contexts over the relay');
