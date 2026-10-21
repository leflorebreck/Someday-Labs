// M10 — simulation in worlds. A placed rocket launches on its
// recorded solver run (the pose lifts the group by real meters),
// then "drop it" releases it to Rapier on the real heightfield.
import { chromium, expect } from '@playwright/test';
import { existsSync } from 'node:fs';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs: string[] = [];
page.on('pageerror', (e) => errs.push(e.stack ?? e.message));
await page.addInitScript(() => { (globalThis as any).__IMAGINE_CONSTRUCT = true; });
await page.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));
await page.goto('http://localhost:5199/play?world=desert-mesa');
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
await page.waitForTimeout(8000);

const input = page.getByRole('textbox', { name: 'Command' });
const say = async (t: string, wait = 2200) => { await input.fill(t); await input.press('Enter'); await page.waitForTimeout(wait); };
await say('clear skies', 1500);
await say('at noon', 1500);
await say('build me a rocket to reach 30 km', 5000);
const nObjects = await page.evaluate('window.__imagine.engine["working"].objects.length');
expect(nObjects).toBeGreaterThan(4);
console.log('objects:', nObjects);

// plant it near spawn — bus path is canonical; the terrain spot comes
// from the world's own sampler
const spot = await page.evaluate(() => {
  const ig = (window as any).__imagine;
  const w = ig.engine.working;
  const s = w.spawn?.points?.[0]?.position ?? [1024, 0, 1024];
  const x = s[0], z = s[2] + 6;
  ig.bus.apply({ kind: 'place-object', id: w.subjectId, at: [x, z] }, 'put it in the world');
  return { x, z, ground: ig.view().groundAt(x, z) };
});
await page.waitForTimeout(2500);
const planted = await page.evaluate(() => {
  const ig = (window as any).__imagine;
  const groups = [...ig.view()['placedGroups'].values()];
  return { n: groups.length, seatY: groups[0]?.userData.seatY, rootId: groups[0]?.userData.rootId };
});
expect(planted.n).toBe(1);
console.log('placed:', planted.rootId, 'seatY', planted.seatY.toFixed(2), 'ground', spot.ground.toFixed(2));

// frame it — object scale
await page.evaluate(({ x, z, ground }) => {
  const v = (window as any).__imagine.view();
  v.camera.position.set(x, ground + 2.5, z + 6);    // 6 m south, eye level — M8's framing
  v.look = { yaw: 0, pitch: -0.15 };
}, { ...spot });
await page.waitForTimeout(800);
await page.screenshot({ path: '/tmp/worldsim-planted.png' });

// ── launch it — the recorded solver run flies the placed group ──
await say('launch it', 4000);
const running = await page.evaluate(() => (window as any).__imagine.engine['working'].simulations?.at(-1)?.model);
expect(running).toBe('rocket');
console.log('run model:', running);
await page.waitForTimeout(2500);
const lifted = await page.evaluate(() => {
  const g = [...(window as any).__imagine.view()['placedGroups'].values()][0];
  return { y: g.position.y, seatY: g.userData.seatY };
});
expect(lifted.y).toBeGreaterThan(lifted.seatY + 4);   // real meters of altitude
console.log('climb:', (lifted.y - lifted.seatY).toFixed(1), 'm above seat');
await page.screenshot({ path: '/tmp/worldsim-climb.png' });
// apogee seek — the pose reaches the recorded peak; stage parts hide
await page.evaluate(() => (window as any).__imagine.engine.seekSimEvent('apogee'));
await page.waitForTimeout(800);
const atApogee = await page.evaluate(() => {
  const g = [...(window as any).__imagine.view()['placedGroups'].values()][0];
  let hidden = 0;
  g.traverse((o: any) => { if (o.userData.entityId && !o.visible) hidden++; });
  return { lift: g.position.y - g.userData.seatY, hidden };
});
console.log('at apogee: +', atApogee.lift.toFixed(0), 'm,', atApogee.hidden, 'separated nodes hidden');
expect(atApogee.lift).toBeGreaterThan(lifted.y - lifted.seatY);
// stopping playback restores the seat — presentation never wrote state
await page.evaluate(() => (window as any).__imagine.engine.stopSim());
await page.waitForTimeout(600);
const seated = await page.evaluate(() => {
  const g = [...(window as any).__imagine.view()['placedGroups'].values()][0];
  let hidden = 0;
  g.traverse((o: any) => { if (o.userData.entityId && !o.visible) hidden++; });
  return { off: Math.abs(g.position.y - g.userData.seatY), hidden };
});
expect(seated.off).toBeLessThan(0.01);
expect(seated.hidden).toBe(0);
console.log('stop → back on the seat, all nodes visible');

// ── drop it — Rapier rigid body on the real heightfield ──
await say('drop it', 1500);   // wasm init can take a moment
await page.waitForFunction(() => {
  const v = (window as any).__imagine.view();
  if (!v.physicsActive()) return false;
  const g = [...v['placedGroups'].values()][0];
  return v['phys']?.pose(g.userData.rootId)?.sleeping === true;
}, undefined, { timeout: 30000 });
const dropped = await page.evaluate(() => {
  const ig = (window as any).__imagine;
  const v = ig.view();
  const g = [...v['placedGroups'].values()][0];
  const pose = v['phys']?.pose(g.userData.rootId);
  return { active: v.physicsActive(), sleeping: pose?.sleeping, y: g.position.y, seatY: g.userData.seatY };
});
expect(dropped.active).toBe(true);
expect(dropped.sleeping).toBe(true);
expect(dropped.y).toBeGreaterThan(dropped.seatY - 0.3);   // settled, not sunk
console.log('rapier: settled at', dropped.y.toFixed(3), 'vs seat', dropped.seatY.toFixed(3));
await page.screenshot({ path: '/tmp/worldsim-dropped.png' });
// reset restores the placed seat exactly
await page.evaluate(() => (window as any).__imagine.view().resetPhysics());
const restored = await page.evaluate(() => {
  const g = [...(window as any).__imagine.view()['placedGroups'].values()][0];
  return Math.abs(g.position.y - g.userData.seatY);
});
expect(restored).toBeLessThan(0.01);
console.log('reset → seat restored');

console.log('pageerrors:', errs.length ? errs.slice(0, 4) : 'none');
expect(errs).toEqual([]);
await browser.close();
console.log('WORLDSIM OK');
