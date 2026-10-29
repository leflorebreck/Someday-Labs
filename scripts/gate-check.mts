// LIVE DRIFT-GATE CHECK — Phase 1.2. Runs the real hybrid refinement
// path (renderPasses → Gemini /represent → driftGate) on 5 catalog
// objects and reports the IoU distribution + pass/fail at the current
// threshold. Consumes real provider quota — deliberately small n.
// Usage: npx tsx scripts/gate-check.mts

import { chromium } from '@playwright/test';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { CATALOG, catalogGrounding } from '../src/core/catalog';
import { applyIntents, emptyWorld } from '../src/core/world';

const OBJECTS = ['table', 'sofa', 'desk lamp', 'wine bottle', 'laptop'] as const;

// Runs in the browser — kept as a string so esbuild's keepNames transform
// can't inject helpers that don't exist in page context.
const GATE = String.raw`(async (w) => {
  const { renderPasses } = await import('/src/space/passes.ts');
  const { driftGate } = await import('/src/validation/iou.ts');
  const { compilePrompt } = await import('/src/generation/prompt.ts');
  const toURL = (blob) => new Promise((res) => { const f = new FileReader(); f.onload = () => res(f.result); f.readAsDataURL(blob); });
  const STRICT = 'Preserve the geometry, silhouette and proportions exactly as shown in the reference render — change only materials, finish, lighting and setting as described.';
  const passes = await renderPasses(w);
  if (!passes) return { error: 'no passes' };
  const shaded = await toURL(passes.shaded);
  const silhouette = await toURL(passes.silhouette);
  const prompt = compilePrompt(w) + '\n\n' + STRICT;
  const gen = async (p) => {
    const res = await fetch('/api/imagine/represent', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: p, reference: shaded, width: 1280, height: 720 }) });
    if (!res.ok) return { err: res.status + ' ' + ((await res.json().catch(() => ({}))).error ?? '') };
    const body = await res.json();
    return typeof body.image === 'string' ? body.image : null;
  };
  let r0 = await gen(prompt);
  if (r0 && typeof r0 === 'object') return { error: 'provider: ' + r0.err, shaded, silhouette };
  let url = r0;
  if (!url) return { error: 'provider returned no image', shaded, silhouette };
  let gate = await driftGate(passes.silhouette, url);
  let retried = false;
  if (gate.status === 'fail') {
    retried = true;
    const r1 = await gen(prompt + '\n\nThe subject\'s silhouette, proportions and component layout must match the reference render exactly — change surface qualities and lighting only, never the form.');
    const tighter = typeof r1 === 'object' ? null : r1;
    if (tighter) {
      const g2 = await driftGate(passes.silhouette, tighter);
      if (g2.status !== 'fail' || g2.iou > gate.iou) { url = tighter; gate = g2; }
    }
  }
  return { iou: gate.iou, threshold: gate.threshold, status: gate.status, retried, url, shaded, silhouette };
})`;

const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await b.newPage();
page.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 200)));
await page.goto('http://localhost:5173/play');
await page.waitForSelector('canvas', { timeout: 30000 }).catch(() => {});
await page.waitForTimeout(2500);

mkdirSync('eval/gate', { recursive: true });
const results: { object: string; iou: number | null; status: string; retried: boolean; files: string[] }[] = [];

for (const name of OBJECTS) {
  const entry = CATALOG.find((c) => c.concept === name)!;
  const g = catalogGrounding(`a ${name}`, entry);
  const world = applyIntents(emptyWorld(1), [{ type: 'set-grounding', grounding: g }, { type: 'build-grounded' }]);
  console.log(`\n■ ${name} — ${world.objects.length} parts`);
  const r = await page.evaluate(`window.__w = ${JSON.stringify(world)}; ${GATE}(window.__w)`).catch((e) => ({ error: String(e).slice(0, 160) })) as any;
  if ('error' in r) { console.log(`  ${r.error}`); results.push({ object: name, iou: null, status: String(r.error), retried: false, files: [] }); continue; }
  const files: string[] = [];
  for (const [k, url] of [['ref', r.shaded], ['gen', r.url], ['mask', r.silhouette]] as const) {
    if (!url) continue;
    const f = `eval/gate/${name.replace(/\s+/g, '-')}-${k}.png`;
    writeFileSync(f, Buffer.from((url as string).split(',')[1], 'base64'));
    files.push(f);
  }
  console.log(`  IoU ${r.iou?.toFixed(3)} · ${r.status} @ ${r.threshold} ${r.retried ? '· retried' : ''}`);
  results.push({ object: name, iou: r.iou ?? null, status: r.status, retried: r.retried, files });
}

await b.close();
const ious = results.map((r) => r.iou).filter((v): v is number => v !== null);
console.log('\n── distribution ──');
console.log('ious:', ious.map((v) => v.toFixed(3)).join(', '));
if (ious.length) console.log(`min ${Math.min(...ious).toFixed(3)} · max ${Math.max(...ious).toFixed(3)} · mean ${(ious.reduce((a, b) => a + b, 0) / ious.length).toFixed(3)}`);
console.log(`pass ${results.filter((r) => r.status === 'pass').length}/${results.length} · retried ${results.filter((r) => r.retried).length}`);
writeFileSync('eval/gate/results.json', JSON.stringify(results, null, 2));
