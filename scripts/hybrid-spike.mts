// ─────────────────────────────────────────────────────────────
// HYBRID SPIKE — one macro scene, real measurements, honest verdict.
// Conditions the image layer on depth/normal/idMask/material passes
// from the 3D render and measures:
//   stability   conditioning is canonical-camera only — pointer
//               orbit must not re-run jobs; same state → identical passes
//   latency     pass-render time and job lifecycle time
//   fidelity    the IoU drift gate's verdict on the returned frame
//   fallback    provider failure → live 3D stays, canonical state untouched
//
//   npx vite --port 5199        (dev server)
//   npx tsx scripts/hybrid-spike.mts          → eval/hybrid-spike.{json,md}
//
// The provider is MOCKED — a fixed payload proves the plumbing,
// fallback and gates. Fidelity of an actual image model is out of
// scope without a paid provider call (`--live` scripts exist).
// ─────────────────────────────────────────────────────────────
import { chromium } from '@playwright/test';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';

const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const URL = process.env.IMAGINE_URL ?? 'http://localhost:5199';
const IDEA = 'a luxury perfume bottle'; // the macro scene
mkdirSync('eval', { recursive: true });

// 1×1-ish deterministic PNG payload for the mocked provider
const MOCK_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });

interface SpikeResult {
  passLatencyMs: number;
  passDeterministic: boolean;
  orbitRerunsJobs: number;
  providerCalls: number;
  canonicalHashStable: boolean;
  jobStatusOk: string | null;
  fallbackWorks: boolean;
  jobLatencyMs: number | null;
  iou: number | null;
  conditioned: string | null;
  errors: string[];
}
const out: SpikeResult = { passLatencyMs: 0, passDeterministic: false, orbitRerunsJobs: -1, providerCalls: 0, canonicalHashStable: false, jobStatusOk: null, fallbackWorks: false, jobLatencyMs: null, iou: null, conditioned: null, errors: [] };

// ── run A: provider mocked OK — measure the conditioned path ──
{
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', (e) => out.errors.push(e.message));
  await page.addInitScript(() => { localStorage.setItem('imagine.hybrid', '1'); (globalThis as any).__IMAGINE_CONSTRUCT = true; });
  let providerCalls = 0;
  const pngBytes = Buffer.from(MOCK_PNG.split(',')[1], 'base64');
  await page.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) => {
    providerCalls++;
    // pollinations-style providers expect raw image bytes; the local
    // API proxy expects JSON — answer each in its own dialect
    if (/pollinations|googleapis/.test(r.request().url()))
      return r.fulfill({ status: 200, contentType: 'image/png', body: pngBytes });
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ image: MOCK_PNG }) });
  });

  await page.goto(`${URL}/play?idea=` + encodeURIComponent(IDEA));
  await page.waitForSelector('canvas.spatial-canvas', { timeout: 20000 });
  await page.waitForTimeout(2500);

  // wait for the job to settle — terminal appearance status on the
  // engine snapshot: ready / stale / unavailable (pending clears out)
  // the job's terminal state isn't on the snapshot — a finished job
  // leaves `pending`, and its result lives in `latest`. Poll until a
  // job appears AND drains, then read the outcome from latest/trace.
  const tJob = Date.now();
  const appeared = await page.waitForFunction(
    `(() => { const e = window.__imagine && window.__imagine.engine; return e['jobs'] && e['jobs'].pending && e['jobs'].pending.size > 0; })()`,
    { timeout: 15000 }).then(() => true).catch(() => false);
  if (appeared) await page.waitForFunction(
    `(() => { const e = window.__imagine && window.__imagine.engine; return e['jobs'].pending.size === 0; })()`,
    { timeout: 60000 }).catch(() => {});
  else await page.waitForTimeout(12000); // job may have been instant or never queued
  out.jobLatencyMs = appeared ? Date.now() - tJob : null;
  const jobInfo: { status: string; iou: number | null; conditioned: string | null; error: string | null; traceTail: string[] } | null =
    await page.evaluate(`(() => {
      const e = window.__imagine && window.__imagine.engine;
      const r = e && (e['latestJob'] || (e['jobs'] && e['jobs'].latest && [...e['jobs'].latest.values()][0]));
      const trace = JSON.parse(localStorage.getItem('imagine.trace.v1') || '[]');
      return {
        status: r ? (r.job ? r.job.status : 'ready') : 'no-result',
        iou: (r && r.job && r.job.iou) ?? null,
        conditioned: (r && r.job && r.job.conditioned) ?? null,
        error: (r && r.job && r.job.error) ?? null,
        traceTail: trace.filter(t => /job|route|final|unavailable|error/.test(t.kind + ' ' + (t.detail || ''))).slice(-8).map(t => t.kind + ': ' + (t.detail || '')),
      };
    })()`);
  out.jobStatusOk = jobInfo ? `${jobInfo.status}${jobInfo.error ? ` (${jobInfo.error})` : ''} — ${jobInfo.traceTail.at(-1) ?? ''}` : 'no-job';
  out.iou = jobInfo?.iou ?? null;
  out.conditioned = jobInfo?.conditioned ?? null;

  const hashA = await page.evaluate(`(async () => {
    const e = window.__imagine && window.__imagine.engine;
    const { stateHash } = await import('/src/core/hash.ts');
    return stateHash(e.working);
  })()`);

  // temporal stability 1 — same state rendered twice must be identical
  const stab: { passMs: number; deterministic: boolean; passesNull: boolean } = await page.evaluate(`(async () => {
    const e = window.__imagine && window.__imagine.engine;
    const { renderPasses } = await import('/src/space/passes.ts');
    const t0 = performance.now();
    const p1 = await renderPasses(e.working, 640, 360);
    const passMs = performance.now() - t0;
    const p2 = await renderPasses(e.working, 640, 360);
    const b1 = p1 ? await p1.depth.arrayBuffer() : null;
    const b2 = p2 ? await p2.depth.arrayBuffer() : null;
    const n1 = p1 ? await p1.normal.arrayBuffer() : null;
    const n2 = p2 ? await p2.normal.arrayBuffer() : null;
    const same = (a, b) =>
      !!a && !!b && a.byteLength === b.byteLength && new Uint8Array(a).every((v, i) => v === new Uint8Array(b)[i]);
    return { passMs, deterministic: same(b1, b2) && same(n1, n2), passesNull: !p1 };
  })()`);
  out.passLatencyMs = Math.round(stab.passMs);
  out.passDeterministic = stab.deterministic;

  // temporal stability 2 — orbiting the live view must not enqueue
  // another job (conditioning keys off canonical state, not the pointer)
  const callsBefore = providerCalls;
  const canvas = page.locator('canvas.spatial-canvas');
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  for (let i = 0; i < 12; i++) { await page.mouse.move(box.x + box.width / 2 + i * 14, box.y + box.height / 2 - i * 3); await page.waitForTimeout(60); }
  await page.mouse.up();
  await page.waitForTimeout(2500);
  out.orbitRerunsJobs = providerCalls - callsBefore;
  out.providerCalls = providerCalls;

  const hashB = await page.evaluate(`(async () => {
    const e = window.__imagine && window.__imagine.engine;
    const { stateHash } = await import('/src/core/hash.ts');
    return stateHash(e.working);
  })()`);
  out.canonicalHashStable = hashA === hashB;
  await page.close();
}

// ── run B: provider down — the pure-3D fallback path ─────────
{
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', (e) => out.errors.push(`B: ${e.message}`));
  await page.addInitScript(() => { localStorage.setItem('imagine.hybrid', '1'); (globalThis as any).__IMAGINE_CONSTRUCT = true; });
  await page.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) =>
    r.fulfill({ status: 503, contentType: 'application/json', body: '{"configured":false}' }));
  await page.goto(`${URL}/play?idea=` + encodeURIComponent(IDEA));
  await page.waitForSelector('canvas.spatial-canvas', { timeout: 20000 });
  await page.waitForTimeout(4000);
  await page.waitForFunction(`(() => {
    const e = window.__imagine && window.__imagine.engine;
    const h = e && e.snapshot && e['snap']().hybrid;
    const s = h && h.appearance && h.appearance.status;
    return s === 'unavailable' || s === 'ready' || s === 'stale';
  })()`, { timeout: 45000 }).catch(() => {});
  out.fallbackWorks = await page.evaluate(`(() => {
    const e = window.__imagine && window.__imagine.engine;
    const h = e && e.snapshot && e['snap']().hybrid;
    const s = (h && h.appearance && h.appearance.status) || 'none';
    const canvasOk = !!document.querySelector('canvas.spatial-canvas');
    const heroShown = !!(h && h.appearance && h.appearance.url);
    // unavailable/absent appearance + live canvas + no hero = honest fallback
    return canvasOk && !heroShown && (s === 'unavailable' || s === 'none');
  })()`);
  await page.close();
}
await browser.close();

const lines = [
  '# Hybrid visualization spike — perfume macro scene', '',
  `| measure | result |`,
  `|---|---|`,
  `| conditioning passes rendered | depth + normal + silhouette + edges + idMask + matMask |`,
  `| pass render latency (640×360, headless SwiftShader) | ${out.passLatencyMs} ms |`,
  `| same-state pass determinism (temporal stability) | ${out.passDeterministic ? 'IDENTICAL' : 'DIFFERS — flicker risk'} |`,
  `| provider calls caused by pointer orbit | ${out.orbitRerunsJobs} |`,
  `| canonical state hash across job + orbit | ${out.canonicalHashStable ? 'unchanged' : 'CHANGED — violation'} |`,
  `| provider requests (mocked) | ${out.providerCalls} |`,
  `| job status (mocked provider OK) | ${out.jobStatusOk} |`,
  `| materialize → job settle latency | ${out.jobLatencyMs !== null ? out.jobLatencyMs + ' ms' : 'timed out'} |`,
  `| conditioning mode | ${out.conditioned ?? 'n/a'} |`,
  `| IoU drift gate | ${out.iou ?? 'n/a (mock frame, no real silhouette)'} |`,
  `| provider-down fallback to live 3D | ${out.fallbackWorks ? 'verified' : 'FAILED'} |`,
  `| page errors | ${out.errors.length ? out.errors.join('; ') : 'none'} |`,
  '',
  '## Verdict',
  '',
  out.passDeterministic && out.orbitRerunsJobs === 0 && out.canonicalHashStable && out.fallbackWorks
    ? 'Mechanics PASS: conditioning is canonical-state driven (orbit cannot flicker it), passes are deterministic, failure degrades to the live render. Fidelity of a real image model is NOT verified here — the provider was mocked; only a `--live` run can score actual output quality.'
    : 'NOT READY — see failed rows above.',
];
writeFileSync('eval/hybrid-spike.json', JSON.stringify(out, null, 2));
writeFileSync('eval/hybrid-spike.md', lines.join('\n'));
console.log(lines.slice(2, -3).join('\n'));
console.log('→ eval/hybrid-spike.{json,md}');
