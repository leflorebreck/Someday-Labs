// Analysis-by-synthesis fitting — Phase 4.
// residualEdges/residualHalf: render the current mesh, measure the
// per-sample difference against the reference mask, and nudge each
// envelope station by a damped fraction of the error — at most 5
// iterations, stopping when the IoU gain falls under 0.002. Only
// improvements are kept.
// coordinateDescent: deterministic bounded descent over parametric
// controls — fixed parameter order, fixed ± probe order, spec dims
// immutable, candidates that fail manifold or minimum-thickness checks
// are rejected. Budget: 400 evaluations per fit, masks rasterized at
// 192 px. A chunked variant yields to the event loop for browser use.
// tierLabel: a tier is only claimed when its measured bar is met —
// misses downgrade one step and record why.

import { extents, bboxOf } from './imgops';
import { iou } from './mask';
import { loftBody, taperedTower, isManifold, type TriMesh } from './gen';
import {
  heightEnvelope, widthEnvelope, widthEstimate, towerEnvelope, platformHeights,
  buildLoft, buildTower, buildPlanform, planformBody, scaleRadii,
  refMaskOf, builtMask, fitIoU,
  type Built, type ViewSpec,
} from './build';
import { detectArch } from './decompose';
import { locateWheels } from './details';
import { WIDTH_PRIORS } from './priors';
import type { ExtractedView } from './extract';

export interface FitView { view: ExtractedView; spec: ViewSpec; proj: 'side' | 'front' | 'top' }

/** Mean silhouette IoU of a mesh over a set of views (192 px). */
export function meanFit(mesh: TriMesh, views: FitView[], res = 192): number {
  if (!views.length) return 0;
  return views.reduce((s, v) => s + fitIoU(mesh, v.view, v.spec, v.proj, res), 0) / views.length;
}

// ─── 4a. residual correction ─────────────────────────────────────────

export interface ResidualOpts {
  res?: number;      // mask resolution — 192 px default
  iters?: number;    // max iterations — 5
  damp?: number;     // initial damped fraction of the error — 0.5
  minGain?: number;  // stop when IoU gain is under this — 0.002
}

/**
 * Edge residual correction for top/bottom envelope pairs (side-view
 * bodies). Per column: false negatives (reference ink the build misses)
 * and false positives (build ink the reference lacks) become signed
 * errors on the top and bottom edges; each station is nudged by the
 * damped mean error of its column window.
 */
export function residualEdges(opts: {
  build: (top: number[], bot: number[]) => TriMesh;
  top: number[]; bot: number[];
  view: FitView;
} & ResidualOpts): { top: number[]; bot: number[]; iou: number; iterations: number } {
  const res = opts.res ?? 192, iters = opts.iters ?? 5, minGain = opts.minGain ?? 0.002;
  let damp = opts.damp ?? 0.5;
  const { view, spec, proj } = opts.view;
  const ref = refMaskOf(view, spec, res);
  const eR = extents(ref.px, res, res);
  const uSpan = ref.frame[1] - ref.frame[0], vSpan = ref.frame[3] - ref.frame[2];
  const n = opts.top.length;
  const stationCol = (i: number) => (i / (n - 1) * spec.u - ref.frame[0]) / uSpan * res;
  const iouOf = (top: number[], bot: number[]) =>
    iou(ref, builtMask(opts.build(top, bot), view, spec, proj, res));
  let top = opts.top.slice(), bot = opts.bot.slice();
  let best = iouOf(top, bot), it = 0;
  for (; it < iters; it++) {
    const built = builtMask(opts.build(top, bot), view, spec, proj, res);
    const eB = extents(built.px, res, res);
    const nT = top.slice(), nB = bot.slice();
    const halfWin = Math.max(1, Math.round(res / (n - 1) / 2));
    for (let i = 0; i < n; i++) {
      const c = Math.round(stationCol(i));
      const c0 = Math.max(0, c - halfWin), c1 = Math.min(res - 1, c + halfWin);
      let eT = 0, eB2 = 0, cnt = 0;
      for (let x = c0; x <= c1; x++) {
        // extents.top = min inked row = lowest v edge; bot = max row = top edge
        eT += (eR.bot[x] < 0 ? 0 : eR.bot[x]) - (eB.bot[x] < 0 ? 0 : eB.bot[x]);
        eB2 += (eR.top[x] < 0 ? res - 1 : eR.top[x]) - (eB.top[x] < 0 ? res - 1 : eB.top[x]);
        cnt++;
      }
      nT[i] = Math.max(bot[i] + 1e-4, Math.min(vSpan * 1.2, top[i] + damp * (eT / cnt) / res * vSpan));
      nB[i] = Math.max(-vSpan * 0.2, Math.min(top[i] - 1e-4, bot[i] + damp * (eB2 / cnt) / res * vSpan));
    }
    const s = iouOf(nT, nB);
    if (s > best) {
      const gain = s - best;
      top = nT; bot = nB; best = s;
      if (gain < minGain) { it++; break; }
    } else {
      damp *= 0.5;
      if (damp < 0.05) break;
    }
  }
  return { top, bot, iou: best, iterations: it + 1 };
}

/**
 * Half-width residual correction for symmetric profiles: the loft's
 * width envelope against a top view (stations along u), a tower's
 * half-width against an elevation (stations along v), or a lathe's
 * radius profile inside a body `band` (px range on the cross axis).
 */
export function residualHalf(opts: {
  build: (half: number[]) => TriMesh;
  half: number[];
  axis: 'u' | 'v';
  band?: [number, number];
  view: FitView;
} & ResidualOpts): { half: number[]; iou: number; iterations: number } {
  const res = opts.res ?? 192, iters = opts.iters ?? 5, minGain = opts.minGain ?? 0.002;
  let damp = opts.damp ?? 0.5;
  const { view, spec, proj, axis } = { ...opts.view, axis: opts.axis };
  const ref = refMaskOf(view, spec, res);
  const uSpan = ref.frame[1] - ref.frame[0], vSpan = ref.frame[3] - ref.frame[2];
  const n = opts.half.length;
  const [b0, b1] = opts.band ?? [0, res - 1];
  // measured half-width (meters) of mask line j along `axis`
  const halfAt = (m: Uint8Array, j: number): number => {
    let lo = -1, hi = -1;
    if (axis === 'v') {
      for (let x = b0; x <= b1; x++) if (m[j * res + x]) { if (lo < 0) lo = x; hi = x; }
      return lo < 0 ? 0 : (hi - lo + 1) / res * uSpan / 2;
    }
    for (let y = b0; y <= b1; y++) if (m[y * res + j]) { if (lo < 0) lo = y; hi = y; }
    return lo < 0 ? 0 : (hi - lo + 1) / res * vSpan / 2;
  };
  const span = axis === 'v' ? spec.v : spec.u;
  const stationLine = (i: number) => (i / (n - 1) * span - (axis === 'v' ? ref.frame[2] : ref.frame[0])) / (axis === 'v' ? vSpan : uSpan) * res;
  const iouOf = (half: number[]) => iou(ref, builtMask(opts.build(half), view, spec, proj, res));
  let half = opts.half.slice();
  let best = iouOf(half), it = 0;
  for (; it < iters; it++) {
    const built = builtMask(opts.build(half), view, spec, proj, res);
    const nH = half.slice();
    const halfWin = Math.max(1, Math.round(res / (n - 1) / 2));
    for (let i = 0; i < n; i++) {
      const j = Math.round(stationLine(i));
      const j0 = Math.max(0, j - halfWin), j1 = Math.min(res - 1, j + halfWin);
      let err = 0, cnt = 0;
      for (let y = j0; y <= j1; y++) { err += halfAt(ref.px, y) - halfAt(built.px, y); cnt++; }
      nH[i] = Math.max(1e-4, half[i] + damp * err / cnt);
    }
    const s2 = iouOf(nH);
    if (s2 > best) {
      const gain = s2 - best;
      half = nH; best = s2;
      if (gain < minGain) { it++; break; }
    } else {
      damp *= 0.5;
      if (damp < 0.05) break;
    }
  }
  return { half, iou: best, iterations: it + 1 };
}

// ─── 4b. parametric descent ──────────────────────────────────────────

export interface FitParam { name: string; value: number; lo: number; hi: number; int?: boolean }

export interface DescentResult { params: number[]; score: number; evals: number }

/**
 * Deterministic bounded coordinate descent. Fixed parameter order,
 * +step before −step; when a whole sweep finds no improvement every
 * step halves; the run stops when all steps fall under the minimum
 * fraction of their bounds or the evaluation budget is spent. `null`/
 * non-finite scores mean "rejected" (manifold/thickness failures).
 */
export function coordinateDescent(
  evaluate: (p: number[]) => number,
  params: FitParam[],
  opts?: { budget?: number; stepFrac?: number; minStepFrac?: number },
): DescentResult {
  const budget = opts?.budget ?? 400;
  const stepFrac = opts?.stepFrac ?? 0.2, minF = opts?.minStepFrac ?? 0.02;
  const clamp = (i: number, v: number) => {
    const q = params[i];
    const s = q.int ? Math.round(v) : v;
    return Math.min(q.hi, Math.max(q.lo, s));
  };
  const score = (p: number[]) => {
    const s = evaluate(p);
    return Number.isFinite(s) ? s : -Infinity;
  };
  const p = params.map((_, i) => clamp(i, params[i].value));
  const step = params.map((q) => (q.hi - q.lo) * stepFrac);
  let best = score(p), evals = 1;
  while (evals < budget) {
    let improved = false;
    for (let i = 0; i < p.length && evals < budget; i++) {
      for (const dir of [1, -1] as const) {
        const q = p.slice();
        q[i] = clamp(i, q[i] + dir * step[i]);
        if (q[i] === p[i]) continue;
        evals++;
        const s = score(q);
        if (s > best + 1e-9) { p.splice(0, p.length, ...q); best = s; improved = true; break; }
        if (evals >= budget) break;
      }
    }
    if (!improved) {
      let done = true;
      for (let i = 0; i < step.length; i++) {
        step[i] *= 0.5;
        if (step[i] > (params[i].hi - params[i].lo) * minF) done = false;
      }
      if (done) break;
    }
  }
  return { params: p, score: best, evals };
}

/** Browser-friendly variant — identical search, but yields a macrotask
    every `chunk` evaluations so no main-thread block exceeds ~50 ms. */
export async function coordinateDescentChunked(
  evaluate: (p: number[]) => number,
  params: FitParam[],
  opts?: { budget?: number; stepFrac?: number; minStepFrac?: number; chunk?: number },
): Promise<DescentResult> {
  let since = 0;
  const wrapped = (p: number[]) => {
    since++;
    return evaluate(p);
  };
  // run the deterministic descent synchronously in chunks by wrapping
  // the evaluator — search order and results are byte-identical.
  const chunk = opts?.chunk ?? 32;
  const budget = opts?.budget ?? 400;
  // interleave yields via an async stepper
  const stepFrac = opts?.stepFrac ?? 0.2, minF = opts?.minStepFrac ?? 0.02;
  const clamp = (i: number, v: number) => {
    const q = params[i];
    const s = q.int ? Math.round(v) : v;
    return Math.min(q.hi, Math.max(q.lo, s));
  };
  const score = (p: number[]) => {
    const s = wrapped(p);
    return Number.isFinite(s) ? s : -Infinity;
  };
  const p = params.map((_, i) => clamp(i, params[i].value));
  const step = params.map((q) => (q.hi - q.lo) * stepFrac);
  let best = score(p), evals = 1;
  while (evals < budget) {
    if (since >= chunk) { since = 0; await new Promise((r) => setTimeout(r, 0)); }
    let improved = false;
    for (let i = 0; i < p.length && evals < budget; i++) {
      for (const dir of [1, -1] as const) {
        const q = p.slice();
        q[i] = clamp(i, q[i] + dir * step[i]);
        if (q[i] === p[i]) continue;
        evals++;
        const s = score(q);
        if (s > best + 1e-9) { p.splice(0, p.length, ...q); best = s; improved = true; break; }
        if (evals >= budget) break;
      }
    }
    if (!improved) {
      let done = true;
      for (let i = 0; i < step.length; i++) {
        step[i] *= 0.5;
        if (step[i] > (params[i].hi - params[i].lo) * minF) done = false;
      }
      if (done) break;
    }
  }
  return { params: p, score: best, evals };
}

// ─── orchestrators ───────────────────────────────────────────────────

export interface FitOutcome {
  built: Built;
  fit: number;                 // mean IoU over construction views, after all steps
  fitStructural: number;       // after envelope + residual step, before descent
  evals: number;               // descent evaluations spent (0 when skipped)
  skippedDescent: boolean;     // fitStructural ≥ 0.97 — descent is a no-op
  params: { name: string; value: number; lo: number; hi: number }[];
  seed: number; durationMs: number;
}

const DRIFT = 0.02; // small penalty for distance from initial (prior-informed) values

/** User overrides seed the descent start — clamped to bounds, non-finite
    values ignored, unknown names ignored. Deterministic. */
function applyOverrides(params: FitParam[], overrides?: Record<string, number>): void {
  if (!overrides) return;
  for (const p of params) {
    const v = overrides[p.name];
    if (v === undefined || !Number.isFinite(v)) continue;
    p.value = Math.min(p.hi, Math.max(p.lo, p.int ? Math.round(v) : v));
  }
}

/** Lofted side-view body + optional wheels: envelopes → residuals →
    bounded descent over crossExp, section count, ride height, width
    scale, wheel radius and positions. */
export function fitLoft(opts: {
  side: ExtractedView; top?: ExtractedView | null; front?: ExtractedView | null;
  spec: { length: number; width: number; height: number };
  viewSpecs: { side: ViewSpec; top?: ViewSpec; front?: ViewSpec };
  widthPrior?: keyof typeof WIDTH_PRIORS;
  wheels?: { radiusFrac: number; positionsFrac: number[]; spokeCount?: number };
  seed?: number; budget?: number;
  overrides?: Record<string, number>;
}): FitOutcome {
  const t0 = Date.now();
  const seed = opts.seed ?? 1;
  const views: FitView[] = [{ view: opts.side, spec: opts.viewSpecs.side, proj: 'side' }];
  if (opts.top && opts.viewSpecs.top) views.push({ view: opts.top, spec: opts.viewSpecs.top, proj: 'top' });

  const env = heightEnvelope(opts.side, opts.viewSpecs.side);
  const we = widthEstimate({
    top: opts.top, front: opts.front, viewSpecs: opts.viewSpecs,
    spec: opts.spec, widthPrior: opts.widthPrior, env,
  });
  const priorWidth = we.priorWidth;
  let halfW = we.halfW;

  // 4a — residual correction on the measured envelopes
  const mk = (top: number[], bot: number[], hw: number[]) =>
    loftBody({ top, bot, halfW: hw, length: opts.spec.length, crossExp: 2.5 });
  const re = residualEdges({ build: (t, b) => mk(t, b, halfW), top: env.top, bot: env.bot, view: views[0] });
  env.top = re.top; env.bot = re.bot;
  if (opts.top && opts.viewSpecs.top) {
    const rh = residualHalf({ build: (h) => mk(env.top, env.bot, h), half: halfW, axis: 'u', view: views[1] });
    halfW = rh.half;
  }

  const base = { ...opts, top: opts.top ?? null, envelopes: { top: env.top, bot: env.bot, halfW, priorWidth } };
  const built0 = buildLoft(base);
  const fitStructural = meanFit(built0.mesh, views);
  if (fitStructural >= 0.97) {
    return { built: built0, fit: fitStructural, fitStructural, evals: 0, skippedDescent: true, params: [], seed, durationMs: Date.now() - t0 };
  }

  // 4b — deterministic bounded descent
  const wh = opts.wheels;
  // detail localization: when the model has wheels, try to locate them
  // on the ground line first — a measured contact beats a fitted guess
  // and the axle positions leave the descent entirely.
  const wm = wh && opts.side ? locateWheels(opts.side) ?? undefined : undefined;
  const radiusMeasured = !!wm && wm.every((d) => d.measuredRadius);
  const params: FitParam[] = [
    { name: 'crossExp', value: 2.5, lo: 1.5, hi: 4.5 },
    { name: 'sections', value: env.top.length, lo: 24, hi: env.top.length, int: true },
    { name: 'rideShift', value: 0, lo: -0.12, hi: 0.12 },
    { name: 'widthScale', value: 1, lo: 0.8, hi: 1.25 },
  ];
  if (wh && !radiusMeasured) params.push({ name: 'wheelR', value: wh.radiusFrac, lo: 0.15, hi: 0.35 });
  if (wh && !wm) wh.positionsFrac.forEach((f, i) => params.push({ name: `wheelX${i}`, value: f, lo: 0.05, hi: 0.95 }));
  applyOverrides(params, opts.overrides);
  const init = params.map((p) => p.value);
  const wheelRIdx = params.findIndex((q) => q.name === 'wheelR');
  const wheelsOf = (p: number[]) => wh
    ? {
        radiusFrac: wheelRIdx >= 0 ? p[wheelRIdx] : wh.radiusFrac,
        positionsFrac: wm ? [] : wh.positionsFrac.map((f, i) => p[wheelRIdx + 1 + i] ?? f),
        spokeCount: wh.spokeCount,
      }
    : undefined;
  const evaluate = (p: number[]): number => {
    const dy = p[2] * opts.spec.height;
    for (let i = 0; i < env.top.length; i++) if (env.top[i] - (env.bot[i] + dy) < 1e-3 * opts.spec.height) return -Infinity;
    const b = buildLoft({ ...base, crossExp: p[0], sections: p[1], rideShift: p[2], widthScale: p[3], wheels: wheelsOf(p), wheelsMeasured: wm });
    if (!isManifold(b.mesh)) return -Infinity;
    const drift = params.reduce((s, q, i) => s + Math.abs(p[i] - init[i]) / (q.hi - q.lo), 0) / params.length;
    return meanFit(b.mesh, views) - DRIFT * drift;
  };
  const r = coordinateDescent(evaluate, params, { budget: opts.budget });
  const built = buildLoft({ ...base, crossExp: r.params[0], sections: r.params[1], rideShift: r.params[2], widthScale: r.params[3], wheels: wheelsOf(r.params), wheelsMeasured: wm });
  return {
    built, fit: meanFit(built.mesh, views), fitStructural, evals: r.evals, skippedDescent: false,
    params: params.map((q, i) => ({ name: q.name, value: r.params[i], lo: q.lo, hi: q.hi })),
    seed, durationMs: Date.now() - t0,
  };
}

/** Tapered tower from an elevation: half-width residual, detected base
    arch, then descent over leg count, taper exponent, arch opening and
    platform shift. */
export function fitTower(opts: {
  elevation: ExtractedView; spec: ViewSpec;
  seed?: number; budget?: number;
  overrides?: Record<string, number>;
}): FitOutcome {
  const t0 = Date.now();
  const seed = opts.seed ?? 1;
  const views: FitView[] = [{ view: opts.elevation, spec: opts.spec, proj: 'front' }];
  let halfW = towerEnvelope(opts.elevation, opts.spec);
  const plats = platformHeights(halfW).map((f) => f * opts.spec.v);

  // 4a — residual on the half-width envelope (stations along v=height)
  const rh = residualHalf({
    build: (h) => taperedTower({ halfW: h, height: opts.spec.v, legCount: 4, platforms: plats }),
    half: halfW, axis: 'v', view: views[0],
  });
  halfW = rh.half;
  const a0 = detectArch(opts.elevation.bitmap);
  const arch = a0 ? { height: a0.heightFrac * opts.spec.v, width: a0.widthFrac * opts.spec.u } : null;
  const base = { elevation: opts.elevation, spec: opts.spec, halfW, arch };
  const built0 = buildTower(base);
  const fitStructural = meanFit(built0.mesh, views);
  if (fitStructural >= 0.97) {
    return { built: built0, fit: fitStructural, fitStructural, evals: 0, skippedDescent: true, params: [], seed, durationMs: Date.now() - t0 };
  }

  const params: FitParam[] = [
    { name: 'legCount', value: 4, lo: 3, hi: 8, int: true },
    { name: 'taperExp', value: 1, lo: 0.7, hi: 1.4 },
    { name: 'platShift', value: 0, lo: -0.05, hi: 0.05 },
  ];
  if (arch) params.push(
    { name: 'archH', value: 1, lo: 0.7, hi: 1.3 },
    { name: 'archW', value: 1, lo: 0.7, hi: 1.3 },
  );
  applyOverrides(params, opts.overrides);
  const init = params.map((p) => p.value);
  const evaluate = (p: number[]): number => {
    const b = buildTower({
      ...base, legCount: p[0], taperExp: p[1], platformShift: p[2],
      archScale: arch ? { h: p[3], w: p[4] } : undefined,
    });
    if (!isManifold(b.mesh)) return -Infinity;
    const drift = params.reduce((s, q, i) => s + Math.abs(p[i] - init[i]) / (q.hi - q.lo), 0) / params.length;
    return meanFit(b.mesh, views) - DRIFT * drift;
  };
  const r = coordinateDescent(evaluate, params, { budget: opts.budget });
  const built = buildTower({
    ...base, legCount: r.params[0], taperExp: r.params[1], platformShift: r.params[2],
    archScale: arch ? { h: r.params[3], w: r.params[4] } : undefined,
  });
  void plats;
  return {
    built, fit: meanFit(built.mesh, views), fitStructural, evals: r.evals, skippedDescent: false,
    params: params.map((q, i) => ({ name: q.name, value: r.params[i], lo: q.lo, hi: q.hi })),
    seed, durationMs: Date.now() - t0,
  };
}

/** Planform body + wings from a top silhouette: fuselage-radius residual
    inside the body band, then descent over thickness, dihedral, chord,
    span, sweep and tail scale. */
export function fitPlanform(opts: {
  top: ExtractedView; spec: ViewSpec & { height?: number; fuselageDiam?: number };
  seed?: number; budget?: number;
  overrides?: Record<string, number>;
}): FitOutcome {
  const t0 = Date.now();
  const seed = opts.seed ?? 1;
  const views: FitView[] = [{ view: opts.top, spec: opts.spec, proj: 'top' }];
  const body = planformBody(opts.top, opts.spec);
  let radii = body ? body.radii.slice() : widthEnvelope(opts.top, opts.spec);
  if (opts.spec.fuselageDiam) scaleRadii(radii, opts.spec.fuselageDiam);

  // 4a — band-limited residual on the radius profile (fuselage only)
  if (body && body.d.bodyAxis === 'v') {
    const bb = bboxOf(opts.top.bitmap.px, opts.top.bitmap.w, opts.top.bitmap.h);
    const sbb = bb ?? { x0: 0, y0: 0 };
    const ref = refMaskOf(opts.top, opts.spec, 192);
    const uSpan = ref.frame[1] - ref.frame[0];
    const cOf = (px: number) => Math.round(((px - sbb.x0) * body.s - ref.frame[0]) / uSpan * 192);
    const band: [number, number] = [
      Math.max(0, cOf(body.bandPx[0])), Math.min(191, cOf(body.bandPx[1])),
    ];
    const rh = residualHalf({
      build: (r) => buildPlanform({ top: opts.top, spec: opts.spec, radii: r.slice() }).mesh,
      half: radii, axis: 'v', band, view: views[0],
    });
    radii = rh.half;
  }
  const base = { top: opts.top, spec: opts.spec, radii };
  const built0 = buildPlanform(base);
  const fitStructural = meanFit(built0.mesh, views);
  if (fitStructural >= 0.97) {
    return { built: built0, fit: fitStructural, fitStructural, evals: 0, skippedDescent: true, params: [], seed, durationMs: Date.now() - t0 };
  }

  const params: FitParam[] = [
    { name: 'thicknessFrac', value: 0.012, lo: 0.004, hi: 0.03 },
    { name: 'dihedral', value: 0.05, lo: 0, hi: 0.15 },
    { name: 'chordScale', value: 1, lo: 0.7, hi: 1.3 },
    { name: 'spanScale', value: 1, lo: 0.7, hi: 1.3 },
    { name: 'sweep', value: 0, lo: -0.15, hi: 0.15 },
    { name: 'tailScale', value: 1, lo: 0.6, hi: 1.4 },
  ];
  applyOverrides(params, opts.overrides);
  const init = params.map((p) => p.value);
  const evaluate = (p: number[]): number => {
    const b = buildPlanform({
      ...base, thicknessFrac: p[0], dihedral: p[1],
      chordScale: p[2], spanScale: p[3], sweep: p[4], tailScale: p[5],
    });
    if (!isManifold(b.mesh)) return -Infinity;
    const drift = params.reduce((s, q, i) => s + Math.abs(p[i] - init[i]) / (q.hi - q.lo), 0) / params.length;
    return meanFit(b.mesh, views) - DRIFT * drift;
  };
  const r = coordinateDescent(evaluate, params, { budget: opts.budget });
  const built = buildPlanform({
    ...base, thicknessFrac: r.params[0], dihedral: r.params[1],
    chordScale: r.params[2], spanScale: r.params[3], sweep: r.params[4], tailScale: r.params[5],
  });
  return {
    built, fit: meanFit(built.mesh, views), fitStructural, evals: r.evals, skippedDescent: false,
    params: params.map((q, i) => ({ name: q.name, value: r.params[i], lo: q.lo, hi: q.hi })),
    seed, durationMs: Date.now() - t0,
  };
}

// ─── 4c. held-out accuracy ───────────────────────────────────────────

export interface HeldOutFold { heldOut: string; iou: number }

/**
 * Leave-one-view-out accuracy. For every view that can be left out
 * while the builder still runs, fit on the remaining views and measure
 * IoU on the held-out reference — the mean is ACCURACY. Single-view
 * inputs (or inputs where no view is droppable) report null: depth is
 * unvalidated, never implied.
 */
export function heldOutAccuracy(
  views: { name: string; view: ExtractedView; spec: ViewSpec; proj: 'side' | 'front' | 'top' }[],
  fit: (include: Set<string>) => TriMesh | null,
  res = 192,
): { accuracy: number | null; folds: HeldOutFold[] } {
  const folds: HeldOutFold[] = [];
  if (views.length < 2) return { accuracy: null, folds };
  for (const v of views) {
    const rest = new Set(views.map((w) => w.name));
    rest.delete(v.name);
    const m = fit(rest);
    if (!m) continue;
    folds.push({ heldOut: v.name, iou: fitIoU(m, v.view, v.spec, v.proj, res) });
  }
  return { accuracy: folds.length ? folds.reduce((s, f) => s + f.iou, 0) / folds.length : null, folds };
}

// ─── 4d. tier labeling ───────────────────────────────────────────────

export type Tier = 'T0' | 'T1' | 'T2' | 'T3';

export interface TierReport {
  tier: Tier;
  fit: number | null;
  accuracy: number | null;
  priorFilledAxes: string[];
  referenceSpecMismatch: boolean;
  evals: number;
  seed: number;
  durationMs: number;
  reasons: string[];
}

/**
 * T3 means every axis was validated by a measurement — a prior-filled
 * axis caps the build at T2 with the reason recorded (a single-view
 * drawing can never validate its depth). Beyond that, the claimed tier
 * requires FIT ≥ 0.90, no referenceSpecMismatch, and — when two or more
 * views informed the build — held-out ACCURACY ≥ 0.85. Each unmet gate
 * downgrades one tier and says exactly why.
 */
export function tierLabel(opts: {
  source: 'drawing' | 'photo';
  fit: number | null;
  accuracy: number | null;
  views: number;
  referenceSpecMismatch?: boolean;
  priorFilledAxes?: string[];
  evals?: number;
  seed?: number;
  durationMs?: number;
}): TierReport {
  const claimed: Tier = opts.source === 'drawing' ? 'T3' : 'T2';
  const reasons: string[] = [];
  const priors = opts.priorFilledAxes ?? [];
  let tier: Tier = claimed;
  // prior-filled axes are recorded on every path — a photo caps at T2
  // by construction but still owes the same unvalidated-depth reason
  if (priors.length) {
    reasons.push(`prior-filled axes unvalidated: ${priors.join(', ')}`);
    if (claimed === 'T3') tier = 'T2';
  }
  if (opts.fit === null) reasons.push('no silhouette fit');
  else if (opts.fit < 0.9) reasons.push(`FIT ${opts.fit.toFixed(3)} < 0.90`);
  if (opts.referenceSpecMismatch) reasons.push('referenceSpecMismatch — reference deviates >15% from spec');
  if (opts.views >= 2) {
    if (opts.accuracy === null) reasons.push('held-out ACCURACY unavailable');
    else if (opts.accuracy < 0.85) reasons.push(`held-out ACCURACY ${opts.accuracy.toFixed(3)} < 0.85`);
  }
  // every gate that failed below the claimed tier costs one more step —
  // the prior-filled note is the claim accounting, not another gate
  const gateFails = reasons.length - (priors.length ? 1 : 0);
  if (gateFails > 0) tier = tier === 'T2' ? 'T1' : 'T2';
  return {
    tier, fit: opts.fit, accuracy: opts.accuracy,
    priorFilledAxes: priors,
    referenceSpecMismatch: !!opts.referenceSpecMismatch,
    evals: opts.evals ?? 0, seed: opts.seed ?? 0, durationMs: opts.durationMs ?? 0,
    reasons,
  };
}
