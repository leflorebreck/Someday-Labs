// ─────────────────────────────────────────────────────────────
// ASSEMBLY CHECK — structural attachment in a real browser.
// Chair journey (fresh world, deterministic domain plan): add a
// free member → attach/detach by voice → member rides the tip
// playback. Then a clean reload into a café: side-face drop →
// attach-entity with a measured offset, lineage chip, reload
// persistence.
//
//   npx vite --port 5199   (in another shell)
//   npx tsx scripts/assembly-check.mts
// ─────────────────────────────────────────────────────────────
import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
const errs: string[] = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.addInitScript(() => { (globalThis as any).__IMAGINE_CONSTRUCT = true; });
await page.route(/pollinations\.ai|googleapis\.com/, (r) => r.fulfill({ status: 403, body: '{}' }));
// deterministic plans only — the LLM assembly proxy is optional;
// offline, the deterministic domain plans own the parts list
await page.route(/\/api\/imagine\//, (r) => r.fulfill({ status: 403, body: '{}' }));
await page.goto('http://localhost:5199/legacy');
const input = page.getByRole('textbox', { name: 'Your thought' });
const say = async (t: string, wait = 1800) => { await input.fill(t); await input.press('Enter'); await page.waitForTimeout(wait); };
let pass = 0, fail = 0;
const ok = (label: string, cond: boolean) => { console.log(`  ${cond ? '✓' : '✗ FAIL'} ${label}`); if (cond) pass++; else fail++; };
const objs = () => page.evaluate(() => {
  const h = JSON.parse(localStorage.getItem('imagine.history.v1') ?? 'null');
  const node = h?.nodes.find((n: any) => n.id === h.headId);
  return (node?.world?.objects ?? []).map((o: any) => ({ id: o.id, name: o.name, parent: o.parent, off: o.attachOffset, yaw: o.attachYaw, rot: o.rotateY, label: o.label }));
});
const world = () => page.evaluate(() => {
  const h = JSON.parse(localStorage.getItem('imagine.history.v1') ?? 'null');
  const node = h?.nodes.find((n: any) => n.id === h.headId);
  return node?.world ?? null;
});

// ── chair: a free member joins a generated assembly ─────────
await say('build a chair', 3600);
const canvas = page.locator('canvas.spatial-canvas');
await canvas.waitFor({ timeout: 15000 });
await page.waitForTimeout(1200);
let os = await objs();
const seat = os.find((o: any) => o.name === 'seat');
const back = os.find((o: any) => o.name === 'back');
ok('chair parts generated', !!seat && !!back);
console.log('    chair world:', os.map((o: any) => o.name).join(', '));

await say('add a pillow');
os = await objs();
const pillow = os.find((o: any) => o.name === 'pillow');
ok('a free member was added to the chair', !!pillow);

await say('attach the pillow to the back');
os = await objs();
let p = os.find((o: any) => o.id === pillow?.id);
ok('voice attach joined a real part', !!p?.parent && p.parent === back?.id);

await say('detach the pillow');
os = await objs();
p = os.find((o: any) => o.id === pillow?.id);
ok('voice detach freed the member', !p?.parent);

// attach for the ride — the member tips with the recorded pose
await say('attach the pillow to the seat');
os = await objs();
p = os.find((o: any) => o.id === pillow?.id);
ok('re-attach landed', p?.parent === seat?.id);
await say('tip it backward until it falls', 2600);
const run = await page.evaluate(() => {
  const h = JSON.parse(localStorage.getItem('imagine.history.v1') ?? 'null');
  const node = h?.nodes.find((n: any) => n.id === h.headId);
  return node?.world?.simulations?.at(-1) ?? null;
});
ok('a chair run recorded', run?.model === 'chair');
const playBtn = page.getByRole('button', { name: /play/i }).first();
if (await playBtn.count()) { await playBtn.click(); await page.waitForTimeout(900); }
await page.screenshot({ path: '/tmp/imagine-asm-motion.png' });
os = await objs();
p = os.find((o: any) => o.id === pillow?.id);
ok('the join survived the sim commit', p?.parent === seat?.id);

// ── café: the side-face drop gesture (fresh world) ──────────
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForTimeout(600);
await say('imagine a small café with a marble bar and a round table', 3400);
await canvas.waitFor({ timeout: 15000 });
await page.waitForTimeout(800);
os = await objs();
const bar = os.find((o: any) => /bar/.test(o.name));
const table = os.find((o: any) => /table/.test(o.name));
ok('bar + table exist', !!bar && !!table);

const box = (await canvas.boundingBox())!;
const chip = page.locator('.select-chip.gesture');
let attachedByHand = false;
for (let gy = 0.3; gy <= 0.85 && !attachedByHand; gy += 0.1) {
  for (let gx = 0.2; gx <= 0.85 && !attachedByHand; gx += 0.1) {
    const x = box.x + box.width * gx, y = box.y + box.height * gy;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 10, y + 6, { steps: 2 });
    const grabLabel = (await chip.count()) ? await chip.textContent() : '';
    if (!grabLabel || !/\b(grabbed|moving) table\b/.test(grabLabel)) { await page.mouse.up(); await page.waitForTimeout(100); continue; }
    console.log('    grabbed:', grabLabel);
    for (let sx = -360; sx <= 420 && !attachedByHand; sx += 45) {
      for (let sy = -200; sy <= 260 && !attachedByHand; sy += 45) {
        await page.mouse.move(x + sx, y + sy, { steps: 3 });
        const label = (await chip.count()) ? await chip.textContent() : '';
        if (label && /attach table to /.test(label)) {
          console.log('    side-face target:', label);
          attachedByHand = true;
        }
      }
    }
    await page.mouse.up();
    await page.waitForTimeout(400);
  }
}
await page.waitForTimeout(1500);
os = await objs();
let t = os.find((o: any) => o.id === table!.id);
ok('side-drop attached the table', attachedByHand && t?.parent === bar!.id);
ok('gesture attach measured a local offset', !!t?.off && t.off.length === 3);
await page.screenshot({ path: '/tmp/imagine-asm-attached.png' });

// lineage chip — select the table, the chip names its carrier
{
  const sel = page.locator('.select-chip');
  let chipText: string | null = null;
  if (t?.parent === bar!.id) {
    pick:
    for (let gy = 0.25; gy <= 0.9; gy += 0.09) {
      for (let gx = 0.15; gx <= 0.9; gx += 0.08) {
        await page.mouse.click(box.x + box.width * gx, box.y + box.height * gy);
        await page.waitForTimeout(120);
        const tx = (await sel.count()) ? await sel.textContent() : null;
        if (tx && /\btable\b/.test(tx)) { chipText = tx; break pick; }
      }
    }
  }
  console.log('    chip:', chipText ?? '(table never selected)');
  ok('selection chip names the carrier', !!chipText && /·\s*bar\b/.test(chipText));
}

// voice parity in the same scene
await say('detach the table');
os = await objs();
t = os.find((o: any) => o.id === table!.id);
ok('voice detach cleared the join', !t?.parent);
await say('attach the table to the bar');
os = await objs();
t = os.find((o: any) => o.id === table!.id);
ok('voice attach wrote the parent id', t?.parent === bar!.id);
ok('voice attach left the offset unmeasured', t?.off === undefined);
ok('the join frame is recorded', typeof t?.yaw === 'number');

// a carrier's turn swings the member — the join holds, the yaw
// delta is what the scene composes
await say('turn the bar 45 degrees', 2000);
os = await objs();
t = os.find((o: any) => o.id === table!.id);
const turned = os.find((o: any) => o.id === bar!.id);
ok('carrier turn keeps the join', t?.parent === bar!.id && Math.abs((turned?.rot ?? 0) - Math.PI / 4) < 0.05);
await page.screenshot({ path: '/tmp/imagine-asm-swing.png' });

// persistence — reload, the join survives history restore.
// the canonical check is the stored world, not the canvas
await page.reload();
await page.waitForTimeout(2500);
os = await objs();
console.log('    restored world:', JSON.stringify(os));
t = os.find((o: any) => o.name === 'table');
const bar2 = os.find((o: any) => /bar/.test(o.name));
ok('the join survives reload', !!t && !!bar2 && t.parent === bar2.id);

// ── labels: canonical text decal'd onto the product ─────────
// a fresh product world — "the label should say …" writes to the
// subject, a component gets its own words, reload keeps both
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForTimeout(600);
await say('imagine a sparkling water bottle', 3400);
await canvas.waitFor({ timeout: 15000 });
await say('the label should say FIZZ');
await say('make the label gold');
let wl = await world();
ok('subject label lands with case preserved', wl?.subjectLabel?.content === 'FIZZ');
ok('label color merges without erasing', wl?.subjectLabel?.color === 'gold' && wl?.subjectLabel?.content === 'FIZZ');
await say('label the bottle POP');
wl = await world();
ok('explicit target edits the same label', wl?.subjectLabel?.content === 'POP');
await page.screenshot({ path: '/tmp/imagine-label.png' });
await page.reload();
await page.waitForTimeout(2500);
wl = await world();
ok('the label survives reload', wl?.subjectLabel?.content === 'POP' && wl?.subjectLabel?.color === 'gold');
await say('remove the label');
wl = await world();
ok('label removal is canonical', !wl?.subjectLabel);

await page.screenshot({ path: '/tmp/imagine-asm-final.png' });
console.log('pageerrors:', errs.length ? errs : 'none');
await browser.close();
console.log(fail ? `ASSEMBLY: ${fail} FAILED` : `ASSEMBLY OK (${pass} checks)`);
process.exit(fail ? 1 : 0);
