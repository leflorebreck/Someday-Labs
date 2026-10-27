// The user's rally-car demo through the default shell, with construction
// disabled. Run against :5199; providers are mocked.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium, expect } from '@playwright/test';

const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({
  headless: true, args: ['--enable-unsafe-swiftshader'],
  ...(existsSync(chrome) ? { executablePath: chrome } : {}),
});
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => { (globalThis as any).__IMAGINE_CONSTRUCT = false; });
  await page.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) =>
    r.fulfill({ status: 503, contentType: 'application/json', body: '{"configured":false}' }));
  await page.goto(`${process.env.IMAGINE_URL ?? 'http://localhost:5199'}/play`);
  await page.waitForFunction('!!window.__imagine?.engine');
  const say = async (text: string) => {
    await page.locator('.command input').fill(text);
    await page.locator('.command input').press('Enter');
  };
  const world = () => page.evaluate('JSON.parse(JSON.stringify(window.__imagine.engine.working))');
  const waitRuns = (n: number) => page.waitForFunction(
    `window.__imagine.engine.working.simulations?.length === ${n}`);
  await say('a rally car');
  await expect(page.getByRole('button', { name: 'Lap it — run the simulation', exact: true })).toBeVisible();
  await page.waitForSelector('canvas.spatial-canvas');
  await say('lap it');
  await waitRuns(1);
  const first = (await world()).simulations[0];
  assert.equal(first.model, 'vehicle');
  assert.equal(first.status, 'completed');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await page.waitForTimeout(1800);
  const pose = await page.evaluate(`(() => {
    let s; const off = window.__imagine.engine.subscribe(x => { s = x; }); off();
    return { pose: s.pose, playback: s.playback };
  })()`);
  assert.ok(pose.playback.playing && pose.pose.t > 0);
  assert.equal(pose.pose.vehicle, (await world()).objects[0].id);
  assert.deepEqual((await world()).simulations[0], first, 'playback preserves the recorded run');
  await page.screenshot({ path: '/tmp/imagine-rally-playback.png' });
  const visible = await page.evaluate(`(() => {
    const view = window.__imagine.view();
    for(let x=-0.9;x<0.9;x+=0.01) for(let y=-0.8;y<0.8;y+=0.01)
      if(view.pick(x,y) === window.__imagine.engine.working.objects[0].id) return true;
    return false;
  })()`);
  assert.ok(visible, 'car stays inside the playback viewport');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await say('give it more power');
  await waitRuns(2);
  const tuned = await world();
  assert.equal(tuned.objects.length, 1, 'power must not become a component');
  assert.ok(Math.abs(tuned.simParams.power - 242) < 1e-8);
  assert.ok(tuned.simulations[1].metrics.lapTime < first.metrics.lapTime);
  assert.deepEqual(tuned.simulations[0], first);
  await say('lap it again');
  await waitRuns(3);
  assert.ok(Math.abs((await world()).simulations[2].configSnapshot.power - 242) < 1e-8);
  await page.waitForTimeout(1500); // persist coalesced history before reload
  await page.reload();
  await page.waitForFunction('window.__imagine?.engine.working.simulations?.length === 3');
  assert.equal((await world()).objects.length, 1);
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  assert.deepEqual(errors, []);
  console.log('RALLY OK — default app: create, lap, playback, tune, repeat, reload; zero page errors');
} finally {
  await browser.close();
}
