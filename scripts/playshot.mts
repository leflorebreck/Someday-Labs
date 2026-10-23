// Collaborative play — a peer in Be mode appears in the other
// peer's world as a real marker at their actual position.
import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const ctx = await browser.newContext({ viewport: { width: 1000, height: 650 } });
const host = await ctx.newPage();
const guest = await ctx.newPage();
const errs: string[] = [];
for (const p of [host, guest]) p.on('pageerror', (e) => errs.push(e.message));
for (const p of [host, guest]) await p.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) => r.fulfill({ status: 503, body: '{}' }));

const url = 'http://localhost:5199/play?world=coastal-valley&space=playtest';
await host.goto(url);
await host.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
await host.waitForTimeout(6000);
await guest.goto(url);
await guest.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
await guest.waitForTimeout(5000);

// host enters the world and stands somewhere real
const spot = await host.evaluate(`(() => {
  const v = window.__imagine.view();
  const g = v.groundAt(4200, 4200);
  v.enter({ position: [4200, g, 4200], heading: 1.2, mode: 'walk', speed: 0 });
  return [4200, g, 4200];
})()`);
console.log('host stands at:', spot);
await host.waitForTimeout(3500);   // presence beats ~1s + travel

// the guest should see a peer marker at the same spot
const seen = await guest.evaluate(`(() => {
  const v = window.__imagine.view();
  const out = [];
  for (const [id, g] of v['peerMarkers']) out.push({ id, x: Math.round(g.position.x), y: Math.round(g.position.y), z: Math.round(g.position.z) });
  return out;
})()`);
console.log('guest sees markers:', JSON.stringify(seen));
const near = seen.some((m: { x: number; z: number }) => Math.abs(m.x - 4200) < 5 && Math.abs(m.z - 4200) < 5);
// aim the guest's camera at the marker for the visual proof
await guest.getByRole('textbox', { name: 'Command' }).fill('at noon');
await guest.getByRole('textbox', { name: 'Command' }).press('Enter');
await guest.waitForTimeout(1500);
await guest.evaluate(`(() => {
  const v = window.__imagine.view();
  const m = [...v['peerMarkers'].values()][0];
  if (!m) return;
  const p = m.position;
  v['camera'].position.set(p.x + 14, p.y + 14, p.z + 10);
  const dx = p.x - (p.x + 14), dz = p.z - (p.z + 10);
  v['look'] = { yaw: Math.atan2(-dx, -dz), pitch: -0.6 };
})()`);
await guest.waitForTimeout(1500);
await guest.screenshot({ path: '/tmp/play-guest.png' });

// host leaves Be mode — the marker must go, not linger forever
await host.evaluate(`window.__imagine.view().leave()`);
await host.waitForTimeout(3500);
const after = await guest.evaluate(`window.__imagine.view()['peerMarkers'].size`);
console.log('markers after host left:', after);
console.log('errors:', errs.length ? errs.slice(0, 5) : 'none');
await browser.close();
if (!near || after !== 0 || errs.length) { console.log('PLAY FAIL'); process.exit(1); }
console.log('PLAY OK — peers appear where they stand and leave when they do');
