// ACCURACY — Phase 5 QA surface. Runs the checked-in offline
// reference fixtures through extraction + analysis-by-synthesis
// fitting, entirely in-browser (the whole pipeline is pure TS on
// typed arrays — no network). Shows the labeled report — fit-to-input
// is never called accuracy; only held-out views generalize — the
// reference|built overlay, and per-parameter override knobs that
// re-seed the descent.

import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { extract, type ExtractedView } from '../accuracy/extract';
import { refFixtures, fixturePixels } from '../accuracy/fixtures/refs';
import { fitLoft, fitTower, fitPlanform, type FitOutcome, type FitView } from '../accuracy/fit';
import { refMaskOf, builtMask, fitIoU, type ViewSpec } from '../accuracy/build';
import { accuracyReport, overlayRGBA, type AccuracyReport } from '../accuracy/report';
import { Link } from './router';

interface FixtureRun {
  name: string;
  source: 'drawing' | 'photo';
  view: ExtractedView;
  spec: ViewSpec;
  proj: 'side' | 'front' | 'top';
  run: (overrides: Record<string, number>) => FitOutcome;
  fitViews: () => FitView[];
}

interface Row {
  report: AccuracyReport;
  overlay: { rgba: Uint8Array; w: number; h: number };
  params: { name: string; value: number; lo: number; hi: number }[];
}

const SPEC = {
  car: { u: 3.915, v: 1.235, kind: 'photo' as const },
  aircraft: { u: 64.4, v: 70.6, kind: 'drawing' as const },
  tower: { u: 125, v: 324, kind: 'drawing' as const },
};

function buildFixtures(): FixtureRun[] {
  const out: FixtureRun[] = [];
  const carPx = fixturePixels(refFixtures.car);
  const carView = extract(carPx.gray, carPx.width, carPx.height, SPEC.car, { kind: 'photo' }).views[0];
  const carSpec: ViewSpec = { map: { u: 'x', v: 'y' }, u: 3.915, v: 1.235 };
  out.push({
    name: 'car (MX-5 photo)', source: 'photo', view: carView, spec: carSpec, proj: 'side',
    run: (overrides) => fitLoft({
      side: carView, spec: { length: 3.915, width: 1.735, height: 1.235 },
      viewSpecs: { side: carSpec }, widthPrior: 'vehicleTaper',
      wheels: { radiusFrac: 0.27, positionsFrac: [0.2, 0.8], spokeCount: 5 },
      seed: 1, overrides,
    }),
    fitViews: () => [{ view: carView, spec: carSpec, proj: 'side' as const }],
  });
  const acPx = fixturePixels(refFixtures.aircraft);
  const acView = extract(acPx.gray, acPx.width, acPx.height, SPEC.aircraft, { kind: 'drawing' }).views[0];
  const acSpec: ViewSpec & { height?: number; fuselageDiam?: number } =
    { map: { u: 'z', v: 'x' }, u: 64.4, v: 70.6, height: 19.4, fuselageDiam: 6.5 };
  out.push({
    name: 'aircraft (747 silhouette)', source: 'drawing', view: acView, spec: acSpec, proj: 'top',
    run: (overrides) => fitPlanform({ top: acView, spec: acSpec, seed: 1, overrides }),
    fitViews: () => [{ view: acView, spec: acSpec, proj: 'top' as const }],
  });
  const towPx = fixturePixels(refFixtures.tower);
  const towView = extract(towPx.gray, towPx.width, towPx.height, SPEC.tower, { kind: 'drawing' }).views[0];
  const towSpec: ViewSpec = { map: { u: 'z', v: 'y' }, u: 125, v: 324 };
  out.push({
    name: 'tower (Eiffel elevation)', source: 'drawing', view: towView, spec: towSpec, proj: 'front',
    run: (overrides) => fitTower({ elevation: towView, spec: towSpec, seed: 1, overrides }),
    fitViews: () => [{ view: towView, spec: towSpec, proj: 'front' as const }],
  });
  return out;
}

function runFixture(f: FixtureRun, overrides: Record<string, number>): Row {
  const outcome = f.run(overrides);
  const fv = f.fitViews();
  const viewIoUs = fv.map((v) => fitIoU(outcome.built.mesh, v.view, v.spec, v.proj));
  const report = accuracyReport({
    name: f.name, source: f.source, outcome,
    viewNames: fv.map((v) => v.proj), viewIoUs,
    heldOut: { accuracy: null, folds: [] }, // every checked-in fixture is single-view
    specMismatch: !!f.view.specMismatch,
  });
  const ref = refMaskOf(f.view, f.spec);
  const built = builtMask(outcome.built.mesh, f.view, f.spec, f.proj, 256);
  return { report, overlay: overlayRGBA(ref, built), params: outcome.params };
}

function Overlay({ o }: { o: { rgba: Uint8Array; w: number; h: number } }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current, ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    c.width = o.w; c.height = o.h;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(o.rgba), o.w, o.h), 0, 0);
  }, [o]);
  return <canvas ref={ref} style={{ width: '100%', imageRendering: 'pixelated', borderRadius: 6, border: '1px solid var(--hairline)' }} />;
}

const input: CSSProperties = {
  width: 72, background: 'var(--surface-1)', border: '1px solid var(--hairline)',
  borderRadius: 6, padding: '4px 8px', color: 'var(--fg-0)', fontSize: 12, outline: 'none',
};

export function Accuracy() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [running, setRunning] = useState(false);
  const fixtures = useRef<FixtureRun[] | null>(null);
  const drafts = useRef<Record<string, Record<string, number>>>({});

  const runAll = useCallback(async () => {
    setRunning(true);
    fixtures.current ??= buildFixtures();
    const out: Row[] = [];
    for (const f of fixtures.current) {
      await new Promise((r) => setTimeout(r, 0)); // yield — fits take ~1s each
      out.push(runFixture(f, drafts.current[f.name] ?? {}));
      setRows(out.slice());
    }
    setRunning(false);
  }, []);

  useEffect(() => {
    const id = setTimeout(() => void runAll(), 0); // defer — fits are heavy; let the page paint first
    return () => clearTimeout(id);
  }, [runAll]);

  const refit = (i: number) => {
    const f = fixtures.current?.[i];
    if (!f || !rows) return;
    const next = rows.slice();
    next[i] = runFixture(f, drafts.current[f.name] ?? {});
    setRows(next);
  };

  return (
    <div className="home" style={{ padding: '72px 5vw', maxWidth: 1080 }}>
      <Link to="/" className="wordmark">someday<span className="wordmark-dot">.</span></Link>
      <h1 style={{ margin: '12px 0 4px', fontSize: 26, fontWeight: 600 }}>Accuracy report</h1>
      <p style={{ color: 'var(--fg-2)', margin: '0 0 28px', fontSize: 13, maxWidth: 720 }}>
        Offline fixtures fitted from measured silhouettes. <b>FIT is fit-to-input</b> — it measures
        agreement with the reference the fit optimized, so it is not accuracy. Only a held-out
        view counts as generalization; every fixture here is single-view, so ACCURACY is null and
        the unmeasured axis is labeled prior-filled.
      </p>

      <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: 13, marginBottom: 32 }}>
        <thead>
          <tr style={{ textAlign: 'left', color: 'var(--fg-2)' }}>
            {['Fixture', 'FIT to input', 'Held-out ACCURACY', 'Evals', 'Tier', 'Notes'].map((h) => (
              <th key={h} style={{ padding: '6px 10px', borderBottom: '1px solid var(--hairline)', fontWeight: 500 }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows?.map((r) => (
            <tr key={r.report.name}>
              <td style={{ padding: '8px 10px', borderBottom: '1px solid var(--hairline)' }}>{r.report.name}</td>
              <td style={{ padding: '8px 10px', borderBottom: '1px solid var(--hairline)', fontVariantNumeric: 'tabular-nums' }}>
                {r.report.fitStructural.toFixed(3)} → <b>{r.report.fitToInput.toFixed(3)}</b>
              </td>
              <td style={{ padding: '8px 10px', borderBottom: '1px solid var(--hairline)' }}>
                {r.report.heldOut.accuracy === null ? 'null (single view)' : r.report.heldOut.accuracy.toFixed(3)}
              </td>
              <td style={{ padding: '8px 10px', borderBottom: '1px solid var(--hairline)' }}>{r.report.evals}</td>
              <td style={{ padding: '8px 10px', borderBottom: '1px solid var(--hairline)' }}><b>{r.report.tier.tier}</b></td>
              <td style={{ padding: '8px 10px', borderBottom: '1px solid var(--hairline)', color: 'var(--fg-2)' }}>
                {r.report.tier.reasons.join('; ') || (r.report.skippedDescent ? 'descent skipped (≥0.97)' : '—')}
                {r.report.tier.priorFilledAxes.length ? ` · prior-filled: ${r.report.tier.priorFilledAxes.join(', ')}` : ''}
              </td>
            </tr>
          )) ?? (
            <tr><td colSpan={6} style={{ padding: '18px 10px', color: 'var(--fg-2)' }}>running fits…</td></tr>
          )}
        </tbody>
      </table>

      {rows?.map((r, i) => (
        <section key={r.report.name} style={{ marginBottom: 40 }}>
          <h2 style={{ fontSize: 17, fontWeight: 600, margin: '0 0 4px' }}>{r.report.name}</h2>
          <p style={{ color: 'var(--fg-2)', fontSize: 12, margin: '0 0 12px' }}>
            reference | overlay — dark agree · <span style={{ color: '#dc3c3c' }}>red the build missed</span> · <span style={{ color: '#3cb43c' }}>green the build added</span>
          </p>
          <Overlay o={r.overlay} />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end', marginTop: 12 }}>
            {r.params.map((p) => (
              <label key={p.name} style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 11, color: 'var(--fg-2)' }}>
                {p.name} <span style={{ fontSize: 10, opacity: 0.7 }}>{p.lo}–{p.hi}</span>
                <input style={input} type="number" step="any" key={`${p.name}-${p.value}`} defaultValue={+p.value.toFixed(4)}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    (drafts.current[r.report.name] ??= {})[p.name] = v;
                  }} />
              </label>
            ))}
            {r.params.length > 0 && (
              <button className="btn secondary" style={{ fontSize: 12, padding: '6px 14px' }}
                disabled={running} onClick={() => refit(i)}>
                refit with overrides
              </button>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}
