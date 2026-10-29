// Phase 4 probe — measure actual fit outcomes before writing assertions.
import { extract } from '../src/accuracy/extract';
import { refFixtures, fixturePixels } from '../src/accuracy/fixtures/refs';
import { fitLoft, fitPlanform, fitTower, heldOutAccuracy, tierLabel } from '../src/accuracy/fit';
import * as bld from '../src/accuracy/build';
import * as gen from '../src/accuracy/gen';
import { trisMask } from '../src/accuracy/mask';
import { detectArch } from '../src/accuracy/decompose';

const specs = {
  car: { u: 3.915, v: 1.235, kind: 'photo' as const },
  aircraft: { u: 64.4, v: 70.6, kind: 'drawing' as const },
  tower: { u: 125, v: 324, kind: 'drawing' as const },
};

// ── car ──
{
  const f = refFixtures.car, px = fixturePixels(f);
  const r = extract(px.gray, px.width, px.height, specs.car, { kind: 'photo' });
  const v = r.views[0];
  const t0 = Date.now();
  const out = fitLoft({
    side: v, spec: { length: 3.915, width: 1.735, height: 1.235 },
    viewSpecs: { side: { map: { u: 'x', v: 'y' }, u: 3.915, v: 1.235 } },
    widthPrior: 'vehicleTaper',
    wheels: { radiusFrac: 0.27, positionsFrac: [0.2, 0.8], spokeCount: 5 },
    seed: 1,
  });
  console.log(`car: 4a ${out.fitStructural.toFixed(3)} → 4b ${out.fit.toFixed(3)} · evals ${out.evals} · ${Date.now() - t0}ms`);
  console.log('  params:', out.params.map((p) => `${p.name}=${p.value.toFixed(3)}`).join(' '));
  console.log('  manifold:', gen.isManifold(out.built.mesh));
}

// ── 747 ──
{
  const f = refFixtures.aircraft, px = fixturePixels(f);
  const r = extract(px.gray, px.width, px.height, specs.aircraft, { kind: 'drawing' });
  const v = r.views[0];
  const spec = { map: { u: 'z' as const, v: 'x' as const }, u: 64.4, v: 70.6, height: 19.4, fuselageDiam: 6.5 };
  const t0 = Date.now();
  const out = fitPlanform({ top: v, spec, seed: 1 });
  console.log(`747: 4a ${out.fitStructural.toFixed(3)} → 4b ${out.fit.toFixed(3)} · evals ${out.evals} · ${Date.now() - t0}ms`);
  console.log('  notes:', out.built.notes.join(' | '));
  console.log('  params:', out.params.map((p) => `${p.name}=${p.value.toFixed(3)}`).join(' '));
  console.log('  manifold:', gen.isManifold(out.built.mesh));
}

// ── tower ──
{
  const f = refFixtures.tower, px = fixturePixels(f);
  const r = extract(px.gray, px.width, px.height, specs.tower, { kind: 'drawing' });
  const v = r.views[0];
  const a = detectArch(v.bitmap);
  console.log('tower arch detect:', a ? `h ${(a.heightFrac * 324).toFixed(1)}m w ${(a.widthFrac * 125).toFixed(1)}m` : 'none');
  const t0 = Date.now();
  const out = fitTower({ elevation: v, spec: { map: { u: 'z', v: 'y' }, u: 125, v: 324 }, seed: 1 });
  console.log(`tower: 4a ${out.fitStructural.toFixed(3)} → 4b ${out.fit.toFixed(3)} · evals ${out.evals} · ${Date.now() - t0}ms`);
  console.log('  params:', out.params.map((p) => `${p.name}=${p.value.toFixed(3)}`).join(' '));
  console.log('  manifold:', gen.isManifold(out.built.mesh));
}

// ── synthetic recovery + LOVO ──
{
  const N = 96, L = 4, W = 1.8, H = 1.5;
  const env = (i: number) => {
    const t = i / (N - 1);
    return {
      top: H * (0.35 + 0.65 * Math.min(1, t * 2.4) * (t < 0.85 ? 1 : 1 - (t - 0.85) * 3)),
      bot: 0,
      hw: (W / 2) * (0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, t * 1.2))),
    };
  };
  const top2: number[] = [], bot2: number[] = [], hw: number[] = [];
  for (let i = 0; i < N; i++) { const e = env(i); top2.push(e.top); bot2.push(e.bot); hw.push(e.hw); }
  const truth = gen.loftBody({ top: top2, bot: bot2, halfW: hw, length: L, crossExp: 2.5 });
  const sq = (cx: number, cy: number, span: number): [number, number, number, number] =>
    [cx - span / 2, cx + span / 2, cy - span / 2, cy + span / 2];
  const sFrame = sq(L / 2, L / 2, L * 1.15);
  const tFrame = sq(L / 2, 0, L * 1.15);
  const fFrame = sq(0, W * 0.55, W * 1.25);
  const sideRef = trisMask(gen.soup(truth), 'side', 256, sFrame);
  const topRef = trisMask(gen.soup(truth), 'top', 256, tFrame);
  const frontRef = trisMask(gen.soup(truth), 'front', 256, fFrame);
  const sideView = bld.viewFromMask({ w: 256, h: 256, px: sideRef.px }, { map: { u: 'x', v: 'y' }, u: L, v: H });
  const topView = bld.viewFromMask({ w: 256, h: 256, px: topRef.px }, { map: { u: 'x', v: 'z' }, u: L, v: W });
  const frontView = bld.viewFromMask({ w: 256, h: 256, px: frontRef.px }, { map: { u: 'z', v: 'y' }, u: W, v: H });
  const vs = {
    side: { map: { u: 'x' as const, v: 'y' as const }, u: L, v: H },
    top: { map: { u: 'x' as const, v: 'z' as const }, u: L, v: W },
    front: { map: { u: 'z' as const, v: 'y' as const }, u: W, v: H },
  };
  const t0 = Date.now();
  const out = fitLoft({
    side: sideView, top: topView, front: frontView,
    spec: { length: L, width: W, height: H },
    viewSpecs: { side: vs.side, top: vs.top, front: vs.front },
    seed: 7,
  });
  console.log(`synthetic: 4a ${out.fitStructural.toFixed(3)} → 4b ${out.fit.toFixed(3)} · evals ${out.evals} · ${Date.now() - t0}ms`);

  const allViews = [
    { name: 'side', view: sideView, spec: vs.side, proj: 'side' as const },
    { name: 'top', view: topView, spec: vs.top, proj: 'top' as const },
    { name: 'front', view: frontView, spec: vs.front, proj: 'front' as const },
  ];
  const lovo = heldOutAccuracy(allViews, (inc) => {
    if (!inc.has('side')) return null;
    const o = fitLoft({
      side: sideView,
      top: inc.has('top') ? topView : null,
      front: inc.has('front') ? frontView : null,
      widthPrior: 'vehicleTaper',
      spec: { length: L, width: W, height: H },
      viewSpecs: { side: vs.side, top: vs.top, front: vs.front },
      seed: 7,
    });
    return o.built.mesh;
  });
  console.log('  LOVO folds:', lovo.folds.map((f) => `${f.heldOut}:${f.iou.toFixed(3)}`).join(' '), `→ ACCURACY ${lovo.accuracy?.toFixed(3)}`);
  const rep = tierLabel({ source: 'drawing', fit: out.fit, accuracy: lovo.accuracy, views: 3, priorFilledAxes: [], evals: out.evals, seed: 7, durationMs: 0 });
  console.log('  tier:', rep.tier, rep.reasons);
}

// ── degenerate inputs ──
{
  const empty = bld.viewFromMask({ w: 64, h: 64, px: new Uint8Array(64 * 64) }, { map: { u: 'x', v: 'y' }, u: 4, v: 1.5 });
  const o1 = fitLoft({ side: empty, spec: { length: 4, width: 1.8, height: 1.5 }, viewSpecs: { side: { map: { u: 'x', v: 'y' }, u: 4, v: 1.5 } }, seed: 1 });
  console.log('empty mask:', o1.fit.toFixed(3), 'evals', o1.evals);
  const px = new Uint8Array(64 * 64); px[33 * 64 + 20] = 1;
  const one = bld.viewFromMask({ w: 64, h: 64, px }, { map: { u: 'x', v: 'y' }, u: 4, v: 1.5 });
  const o2 = fitLoft({ side: one, spec: { length: 4, width: 1.8, height: 1.5 }, viewSpecs: { side: { map: { u: 'x', v: 'y' }, u: 4, v: 1.5 } }, seed: 1 });
  console.log('single px:', o2.fit.toFixed(3), 'evals', o2.evals);
}
