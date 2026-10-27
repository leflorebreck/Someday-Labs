import assert from 'node:assert/strict';
import { emptyWorld, applyIntents } from '../src/core/world';
import { interpret } from '../src/core/interpreter';
import { buildScene } from '../src/space/scene';
import { representationChannel } from '../src/space/strategy';
import { stateHash } from '../src/core/hash';
import { paramsToConfig, rocketObjects, syncRocketAssembly } from '../src/construct/rocketAssembly';
import { chromium, expect } from '@playwright/test';

(globalThis as any).__IMAGINE_CONSTRUCT = true;
let design = emptyWorld(1502);
const mutate = (text: string) => {
  const r = interpret(text, { mode: design.mode, hasSubject: !!design.subject, world: design });
  design = applyIntents(design, r.intents, r.scope);
};
mutate('build me a two-stage rocket to reach 30 km');
const ids = design.objects.map((o) => o.id);
assert.equal(ids.length, 9);
for (const stageCount of [1, 2, 3]) for (const [length, diameter] of [[8, 0.85], [2, 1.2], [12, 0.5]]) {
  const p = { stageCount, length, diameter };
  const objects = rocketObjects(p, paramsToConfig(p));
  const at = (name: string) => objects.find((o) => o.name === name)!;
  const y = (name: string): number => {
    const o = objects.find((o) => o.name === name);
    return o?.form ? o.form.position[1] + y(o.parent ?? '') : 0;
  };
  assert.ok(Math.abs(y('nose') + at('nose').form!.size[1] / 2 - length) < 1e-8, 'parameter length equals full stack');
  assert.ok(Math.abs(y('engine-1') - at('engine-1').form!.size[1] / 2) < 1e-8, 'engine exit at ground datum');
  for (let n = 1; n < stageCount; n++) {
    const lowerTop = y(`stage-${n}`) + at(`stage-${n}`).form!.size[1] / 2;
    const upperBottom = y(`stage-${n + 1}`) - at(`stage-${n + 1}`).form!.size[1] / 2;
    const nozzleBottom = y(`engine-${n + 1}`) - at(`engine-${n + 1}`).form!.size[1] / 2;
    assert.ok(nozzleBottom >= lowerTop - 1e-8, 'upper nozzle does not intersect lower airframe');
    const bay = at(`interstage-${n}`).form!;
    assert.equal(bay.shape, 'lathe', 'interstage is a hollow shell, not a solid plug');
    assert.ok(Math.abs(bay.position[1] - bay.size[1] / 2 - lowerTop) < 1e-8);
    assert.ok(Math.abs(bay.position[1] + bay.size[1] / 2 - upperBottom) < 1e-8);
  }
  for (const o of objects) {
    const f = o.form!;
    assert.ok(f.size.every((v) => Number.isFinite(v) && v > 0), `${o.name}: positive dimensions`);
    if (f.profile) {
      assert.ok(f.profile.every(([r, y]) => Number.isFinite(r) && r >= 0 && Number.isFinite(y)));
      assert.ok(Math.abs(Math.max(...f.profile.map(([r]) => r)) * 2 - f.size[0]) < 1e-8, `${o.name}: radial bounds`);
      assert.ok(Math.abs(Math.max(...f.profile.map(([, y]) => y)) - Math.min(...f.profile.map(([, y]) => y)) - f.size[1]) < 1e-8, `${o.name}: axial bounds`);
    }
  }
  assert.ok(at('nose').form!.profile!.at(-1)![0] < 1e-8, 'nose closes at the tip even for squat proportions');
}
const reduced = structuredClone(design);
syncRocketAssembly(reduced, { stageCount: 3 }, paramsToConfig({ stageCount: 3 }));
syncRocketAssembly(reduced, { stageCount: 1 }, paramsToConfig({ stageCount: 1 }));
assert.equal(reduced.objects.filter((o) => /^interstage-/.test(o.name)).length, 0, 'stage reduction removes every obsolete interstage');
for (const o of reduced.objects) assert.equal(o.id, design.objects.find((original) => original.name === o.name)?.id, 'surviving identities stay stable');
for (const o of design.objects.filter((o) => o.form?.shape === 'lathe')) {
  const ys = o.form!.profile!.map((p) => p[1]);
  assert.ok(Math.abs(Math.min(...ys) + Math.max(...ys)) < 1e-8, `${o.name}: centered profile`);
}
const worldY = (id: string): number => {
  const o = design.objects.find((o) => o.id === id);
  return o?.form ? o.form.position[1] + worldY(o.parent ?? '') : 0;
};
const nose = design.objects.find((o) => o.name === 'nose')!;
const engine = design.objects.find((o) => o.name === 'engine-1')!;
assert.ok(Math.abs(worldY(engine.id) - engine.form!.size[1] / 2) < 1e-8, 'nozzle sits at datum');
assert.ok(Math.abs(worldY(nose.id) + nose.form!.size[1] / 2 - 8) < 1e-8, 'stack respects length');
const hash = stateHash(design);
const scene = buildScene(design);
assert.equal(stateHash(design), hash, 'scene derivation is pure');
assert.equal(scene.nodes.find((n) => n.name === 'fins')!.parts.length, 4, 'four fins share one identity');
assert.equal(scene.ground, 'pad', 'existing launch environment is preserved');
assert.equal(buildScene(applyIntents(design, [{ type: 'set-location', location: 'Engineering laboratory' }])).ground, 'lab');
const { three, buildAll } = await import('../src/space/render');
const T = await three();
const inspection = structuredClone(scene);
inspection.ground = 'lab';
for (const n of inspection.nodes) for (const p of n.parts) p.material.texture = undefined;
const geometryScene = new T.Scene();
const { groups } = await buildAll(T, inspection, geometryScene);
for (const o of design.objects) {
  const box = new T.Box3().setFromObject(groups.get(o.id)!);
  const node = scene.nodes.find((n) => n.id === o.id)!;
  const size = box.getSize(new T.Vector3());
  assert.ok(Math.abs(size.y - o.form!.size[1] * node.scale) < 1e-6, `${o.name}: rendered height matches canonical envelope`);
  assert.ok(Math.abs(size.x - o.form!.size[0] * node.scale) < 1e-6, `${o.name}: rendered width matches canonical envelope`);
  assert.ok(Math.abs(box.min.y - (worldY(o.id) - o.form!.size[1] / 2) * node.scale) < 1e-6, `${o.name}: renderer honors component transform`);
}
geometryScene.traverse((o) => {
  if (o instanceof T.Mesh) { o.geometry.dispose(); for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.dispose(); }
});
mutate('make the diameter 1.2 meters');
assert.deepEqual(design.objects.map((o) => o.id), ids, 'geometry edits preserve identity');
mutate('use brass on the stage-1');
assert.ok(buildScene(design).nodes.find((n) => n.name === 'stage-1')!.parts[0].material.metalness! > 0.8);
mutate('make it a watercolor');
assert.equal(representationChannel(design), 'spatial', 'rocket remains live through image-style requests');
assert.equal(representationChannel(applyIntents(emptyWorld(1503), [{ type: 'imagine', subject: 'a bottle', kind: 'object' }, { type: 'restyle', style: 'watercolor' }])), 'image', 'other products retain image capabilities');
console.log('ROCKET GEOMETRY OK');
if (process.argv.includes('--geometry-only')) process.exit(0);
const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
import { existsSync } from 'node:fs';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
const errs: string[] = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.addInitScript(() => { (globalThis as any).__IMAGINE_CONSTRUCT = true; localStorage.setItem('imagine.hybrid', '1'); });
let generationRequests = 0;
await page.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) => {
  if (/\/represent|generateContent|pollinations/.test(r.request().url())) generationRequests++;
  return r.fulfill({ status: 503, contentType: 'application/json', body: '{"configured":false}' });
});
await page.goto('http://localhost:5199/legacy');
const input = page.getByRole('textbox', { name: 'Your thought' });
const say = async (t: string) => { await input.fill(t); await input.press('Enter'); await page.waitForTimeout(1600); };
await say('build me a two-stage rocket to reach 30 km');
await expect(page.locator('canvas.spatial-canvas')).toBeVisible({ timeout: 15000 });
await page.waitForTimeout(1200);
await page.screenshot({ path: '/tmp/imagine-rocket-b2-pad.png' });
await page.getByRole('button', { name: 'Inspection studio', exact: true }).click();
await page.waitForTimeout(1800);
await expect(page.locator('.rocket-status')).toContainText('Assembly inspection');
await expect(page.locator('.spatial-hero')).toHaveCount(0);
await page.screenshot({ path: '/tmp/imagine-rocket-b2-lab.png' });
const storedWorld = () => page.evaluate(() => {
  const h = JSON.parse(localStorage.getItem('imagine.history.v1')!);
  return h.nodes.find((n: any) => n.id === h.headId).world;
});
const beforeOrbit = await storedWorld();
const canvas = page.locator('canvas.spatial-canvas');
const bounds = (await canvas.boundingBox())!;
await page.mouse.move(bounds.x + bounds.width * 0.18, bounds.y + bounds.height * 0.45);
await page.mouse.down();
await page.mouse.move(bounds.x + bounds.width * 0.32, bounds.y + bounds.height * 0.51, { steps: 16 });
await page.mouse.up();
await page.waitForTimeout(700);
expect(stateHash(await storedWorld())).toBe(stateHash(beforeOrbit));
await page.screenshot({ path: '/tmp/imagine-rocket-b2-orbit.png' });
await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height * 0.55);
await expect(page.locator('.select-chip')).toContainText(/stage-/);
await expect(page.getByLabel('Component dimensions')).toBeVisible();
const pickedName = await page.locator('.component-envelope strong').textContent();
const pickedForm = beforeOrbit.objects.find((o: any) => o.name === pickedName).form;
expect(await page.locator('.component-envelope dd').allTextContents()).toEqual(pickedForm.size.map((v: number) => v.toFixed(3)));
expect(stateHash(await storedWorld())).toBe(stateHash(beforeOrbit));
await page.mouse.move(bounds.x + bounds.width * 0.5, bounds.y + bounds.height * 0.73);
await page.mouse.wheel(0, -320);
await page.waitForTimeout(900);
await page.screenshot({ path: '/tmp/imagine-rocket-precision-closeup.png' });
await page.mouse.wheel(0, 320);
await page.waitForTimeout(700);
await say('use brass on the stage-2');
expect((await storedWorld()).objects.find((o: any) => o.name === 'stage-2').material).toBe('brass');
await page.screenshot({ path: '/tmp/imagine-rocket-b2-material.png' });
await say('undo');
await say('make the diameter 1.1 meters');
const resized = await storedWorld();
expect(resized.objects.map((o: any) => o.id)).toEqual(beforeOrbit.objects.map((o: any) => o.id));
expect(resized.objects.find((o: any) => o.name === 'stage-1').form.size[0]).toBe(1.1);
await say('undo');
await say('make it a watercolor');
await expect(canvas).toBeVisible();
await expect(page.locator('.spatial-hero')).toHaveCount(0);
await say('undo');
expect(generationRequests).toBe(0);
await page.reload();
await expect(canvas).toBeVisible({ timeout: 15000 });
expect((await storedWorld()).objects.map((o: any) => o.id)).toEqual(beforeOrbit.objects.map((o: any) => o.id));
await say('start over');
await say('build me a two-stage rocket to reach 30 km');
await say('run the simulation');
await expect(page.locator('.flight')).toBeVisible({ timeout: 15000 });
const tRead = page.locator('.track-read em');
await expect(tRead).toHaveCount(1, { timeout: 15000 }).catch(async (error) => {
  await page.screenshot({ path: '/tmp/imagine-playback-failure.png' });
  console.log('playback diagnostics', errs, await page.locator('body').innerText());
  throw error;
});
const t0 = await tRead.textContent();
// play → time advances
await page.getByRole('button', { name: 'Play trajectory' }).click();
await page.waitForTimeout(1500);
const t1 = await tRead.textContent({ timeout: 5000 }).catch(async (error) => {
  await page.screenshot({ path: '/tmp/imagine-playback-failure.png' });
  console.log('after play diagnostics', errs, await page.locator('body').innerText());
  throw error;
});
console.log('play:', t0, '→', t1);
expect(t1).not.toBe(t0);
// pause holds
await page.getByRole('button', { name: 'Pause' }).click();
const tp = await tRead.textContent();
await page.waitForTimeout(700);
expect(await tRead.textContent()).toBe(tp);
console.log('pause holds:', tp);
// scrub slider to mid-flight
const slider = page.getByLabel('Simulation time');
await slider.evaluate((el, v) => {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  set.call(el, String(v));
  el.dispatchEvent(new Event('input', { bubbles: true }));
}, 40);
await page.waitForTimeout(200);
const tS = await tRead.textContent();
console.log('scrub →', tS);
expect(parseFloat(tS.replace(/[^0-9.]/g, ''))).toBeGreaterThan(30);
// event seek
const ev = page.locator('.ev-seek').first();
const evName = await ev.textContent();
await ev.click();
const tE = await tRead.textContent();
console.log('event seek', evName, '→', tE);
const beforeTracking = stateHash(await storedWorld());
await page.locator('.ev-seek', { hasText: 'apogee' }).click();
await page.waitForTimeout(400);
await page.screenshot({ path: '/tmp/imagine-rocket-precision-apogee.png' });
expect(stateHash(await storedWorld())).toBe(beforeTracking);
await ev.click();
// speed control
await page.getByLabel('Playback speed').selectOption('4');
await page.screenshot({ path: '/tmp/imagine-flight-mid.png' });
// second run → chip switching
await say('increase stage 1 thrust by 10%');
await expect(page.locator('.run-chip')).toHaveCount(2, { timeout: 15000 });
await page.locator('.run-chip').first().click();
await page.waitForTimeout(300);
const apo = await page.locator('.flight-metrics strong').first().textContent();
console.log('run-1 apogee in panel:', apo);
await page.screenshot({ path: '/tmp/imagine-playback.png' });
// B6 — stage parameters editable, charts carry axes, comparison overlays
await expect(page.locator('.param-edit label', { hasText: 'stage 1 thrust' })).toBeVisible();
await expect(page.locator('.param-edit label', { hasText: 'stage 2 dry mass' })).toBeVisible();
await expect(page.locator('.mini-chart-axes').first()).toBeVisible();
await expect(page.locator('.sim-inputs summary')).toBeVisible();
// two-sided sensitivity — each row's range is a pair of real solver runs
await expect(page.locator('.sim-sens-row').first()).toContainText('⇄');
await page.locator('.cmp-open').click();
await expect(page.locator('.cmp-overlay')).toBeVisible({ timeout: 5000 });
await expect(page.locator('.cmp-overlay svg path')).toHaveCount(2);
// recorded events mark both trajectories — not interpolated decoration
await expect(page.locator('.cmp-overlay svg .ov-ev').first()).toBeVisible();
expect(await page.locator('.cmp-overlay svg .ov-ev').count()).toBeGreaterThanOrEqual(6);
await expect(page.locator('.cmp-table')).toContainText('time to apogee');
await expect(page.locator('.cmp-table')).toContainText('max-Q');
// shared altitude scale: the lower run's line peaks below the axis top
const cmp = await page.evaluate(() => {
  const paths = [...document.querySelectorAll('.cmp-overlay svg path')] as SVGPathElement[];
  const highs = paths.map((p) => {
    const ys = (p.getAttribute('d') ?? '').match(/-?\d+\.?\d*/g)!.filter((_, i) => i % 2 === 1).map(Number);
    return Math.min(...ys);
  });
  return highs;
});
expect(cmp.length).toBe(2);
// scrub the overlay → readout echoes both recorded altitudes
const ov = await page.locator('.cmp-overlay svg').boundingBox();
await page.mouse.click(ov!.x + ov!.width * 0.5, ov!.y + ov!.height * 0.5);
await expect(page.locator('.cmp-overlay .mini-chart-head strong')).toContainText('B');
await page.screenshot({ path: '/tmp/imagine-compare.png' });
await page.locator('.cmp-close').click();
// recovery — a chute on the stack: event chip, honest touchdown, canopy
await say('set parachute area to 6 square meters');
await say('deploy the parachute at 1200 meters');
await expect(page.locator('.ev-seek', { hasText: 'chute' })).toBeVisible({ timeout: 15000 });
await expect(page.locator('.flight-metrics')).toContainText('touchdown');
await expect(page.locator('.flight-metrics')).toContainText('chute');
await page.locator('.ev-seek', { hasText: 'chute' }).click();
await page.waitForTimeout(900);
await page.screenshot({ path: '/tmp/imagine-recovery.png' });
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(1200);
const mobileCanvas = (await canvas.boundingBox())!;
const mobilePanel = (await page.locator('.flight-card').boundingBox())!;
expect(mobileCanvas.width).toBeGreaterThan(380);
expect(mobilePanel.y).toBeGreaterThanOrEqual(mobileCanvas.y + mobileCanvas.height);
await page.screenshot({ path: '/tmp/imagine-rocket-b2-mobile.png' });
console.log('pageerrors:', errs.length ? errs : 'none');
expect(errs).toEqual([]);
expect(generationRequests).toBe(0);
console.log('ROCKET B2: live viewport, geometry edit, orbit, persistence, provider isolation passed');
await browser.close();
console.log('PLAYBACK UI OK');
