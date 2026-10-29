// Reference-driven construction — builds parametric meshes from Phase 2
// extraction output through the Phase 3 generators, with honest metrics:
// FIT = IoU on views used for construction; ACCURACY = IoU on held-out
// views. A single-view build reports accuracy as unavailable and marks
// depth unvalidated — a high single-view FIT is never called accuracy.
//
// Spec dims are authoritative ground truth (retrieved, dimension-checked
// ±1%); envelope *fractions* from extraction are normalized to spec.
// The extractor still reports its measured aspect honestly — specMismatch
// views are for the caller to down-weight, not for this builder to hide.
import type { Bitmap } from './imgops';
import { extents, bboxOf, sampleFrac, smooth3, adaptiveKnots, resampleKnots, interpNaN } from './imgops';
import type { ExtractedView } from './extract';
import { loftBody, lathe, planformWing, taperedTower, wheelInstances, combine, soup, translate, type TriMesh } from './gen';
import type { WheelDet } from './details';
import { WIDTH_PRIORS } from './priors';
import { decomposePlanform, outlineOf, detectArch, type PlanformDecomp } from './decompose';
import { trisMask, polyMask, iou, type Mask } from './mask';

export interface ViewSpec {
  /** which world axes the view's image u/v map to (x=len, y=up, z=width) */
  map: { u: 'x' | 'z'; v: 'x' | 'y' | 'z' };
  /** real meters spanned by each image axis */
  u: number; v: number;
}

export interface BuiltPart {
  name: string;
  generator: string;
  measuredAxes: string[];   // e.g. ['length','height'] — came from a view
  priorAxes: string[];      // e.g. ['width'] — came from a prior
}

export interface Built {
  mesh: TriMesh;
  parts: BuiltPart[];
  priorFilled: string[];
  notes: string[];
}

export interface BuildReport {
  mesh: TriMesh;
  parts: BuiltPart[];
  priorFilled: string[];        // axes inferred from priors, not measured
  depthUnvalidated: boolean;    // true when only one view informed the build
  fit: number | null;           // IoU on construction views (shared frame)
  accuracy: number | null;      // IoU on held-out views, or null when none
  notes: string[];
}

const N = 96; // envelope stations (adaptive: denser where curvature is high)

const resample = (a: number[], n: number): number[] => {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const f = i * (a.length - 1) / (n - 1), lo = Math.floor(f);
    out.push(a[lo] + (a[Math.min(a.length - 1, lo + 1)] - a[lo]) * (f - lo));
  }
  return out;
};

/** Height envelope (meters) along x from a view whose v axis is y and
    u axis is x. top_m/bot_m per station, normalized to spec height. */
export function heightEnvelope(v: ExtractedView, spec: ViewSpec): { top: number[]; bot: number[] } {
  const top = resampleKnots(v.profile.top, v.profile.ku, N).map((f) => (1 - f) * spec.v);
  const bot = resampleKnots(v.profile.bot, v.profile.ku, N).map((f) => (1 - f) * spec.v);
  return { top, bot };
}

/** Half-width envelope (meters) along x from a top view. Handles both
    plan orientations: u=x/v=z (fuselage across) or u=z/v=x (nose up). */
export function widthEnvelope(v: ExtractedView, spec: ViewSpec): number[] {
  if (spec.map.v === 'x') {
    // body runs down the image v axis — per-row left/right spans = z extent
    const left = resampleKnots(v.profile.left, v.profile.kv, N), right = resampleKnots(v.profile.right, v.profile.kv, N);
    return left.map((l, i) => Math.max(1e-4, (right[i] - l) / 2 * spec.u));
  }
  const top = resampleKnots(v.profile.top, v.profile.ku, N), bot = resampleKnots(v.profile.bot, v.profile.ku, N);
  return top.map((t, i) => Math.max(1e-4, (bot[i] - t) / 2 * spec.v));
}

/** Half-width per height station (meters) — for towers: a u=z, v=y view. */
export function towerEnvelope(v: ExtractedView, spec: ViewSpec): number[] {
  const left = resampleKnots(v.profile.left, v.profile.kv, N), right = resampleKnots(v.profile.right, v.profile.kv, N);
  return left.map((l, i) => Math.max(1e-4, (right[i] - l) / 2 * spec.u)).reverse(); // y0 at bottom
}

/** Platform heights: sharp steps in the width envelope (fractions of height). */
export function platformHeights(halfW: number[], stepFrac = 0.15): number[] {
  const out: number[] = [];
  for (let i = 1; i < halfW.length - 1; i++) {
    const d = halfW[i - 1] - halfW[i];
    if (d > halfW[i - 1] * stepFrac && halfW[i + 1] <= halfW[i] * 1.02)
      out.push(1 - i / (halfW.length - 1));
  }
  return out;
}

/** Half-width (meters) along x derived from a front view (u=z, v=y):
    for each x-station, the section's mid-height picks the width the
    front silhouette reports at that height. A real cross-view
    measurement — prior-free. */
export function widthFromFront(v: ExtractedView, spec: ViewSpec, env: { top: number[]; bot: number[] }, height: number): number[] {
  const lf = resampleKnots(v.profile.left, v.profile.kv, N), rf = resampleKnots(v.profile.right, v.profile.kv, N);
  return env.top.map((t, i) => {
    // width at the section's mid-height — where a convex section shows
    // its widest z-extent in the front silhouette
    const f = Math.min(1, Math.max(0, ((t + env.bot[i]) / 2) / height));
    const j = Math.min(N - 1, Math.round(f * (N - 1)));
    return Math.max(1e-4, (rf[j] - lf[j]) / 2 * spec.u);
  });
}

/**
 * Width-axis estimate shared by buildLoft/fitLoft: top view wins, else
 * a front view calibrates the named prior's *shape* (the front view
 * caps width per station's height band but cannot localize it along
 * length), else the prior alone — tagged priorWidth honestly.
 */
export function widthEstimate(opts: {
  top?: ExtractedView | null; front?: ExtractedView | null;
  viewSpecs: { top?: ViewSpec; front?: ViewSpec };
  spec: { width: number; height: number };
  widthPrior?: keyof typeof WIDTH_PRIORS;
  env: { top: number[]; bot: number[] };
}): { halfW: number[]; priorWidth: boolean; note?: string } {
  const n = opts.env.top.length;
  if (opts.top && opts.viewSpecs.top) return { halfW: widthEnvelope(opts.top, opts.viewSpecs.top), priorWidth: false };
  const prior = WIDTH_PRIORS[opts.widthPrior ?? 'flat'];
  const shape = prior.halfW(n, opts.spec.width, opts.env);
  if (opts.front && opts.viewSpecs.front) {
    const cap = widthFromFront(opts.front, opts.viewSpecs.front, opts.env, opts.spec.height);
    const scale = Math.max(...cap) / Math.max(1e-6, Math.max(...shape));
    return {
      halfW: shape.map((w, i) => Math.max(1e-4, Math.min(cap[i], w * scale))),
      priorWidth: true,
      note: 'width: prior shape calibrated to the front view (band-capped)',
    };
  }
  return { halfW: shape, priorWidth: true };
}

/** Build a lofted body + optional wheels from a side view; width comes
    from a top view when present, else a front view's width-at-height,
    else the named prior (priorFilled). `sections` re-samples the
    envelopes; `rideShift` raises/lowers the bottom envelope as a
    fraction of spec height; `widthScale` scales half-widths. */
export function buildLoft(opts: {
  side: ExtractedView | null; top: ExtractedView | null; front?: ExtractedView | null;
  spec: { length: number; width: number; height: number };
  viewSpecs: { side: ViewSpec; top?: ViewSpec; front?: ViewSpec };
  widthPrior?: keyof typeof WIDTH_PRIORS;
  wheels?: { radiusFrac: number; positionsFrac: number[]; spokeCount?: number };
  /** measured ground contacts (locateWheels) — replaces prior
      positions; a wheel's radius uses its measured rFrac when the
      detection marked it measured, else radiusFrac prior */
  wheelsMeasured?: WheelDet[];
  crossExp?: number; sections?: number; rideShift?: number; widthScale?: number;
  /** pre-corrected envelopes (from residual fitting) — skips extraction;
      `priorWidth` marks a prior-derived halfW so labeling stays honest */
  envelopes?: { top: number[]; bot: number[]; halfW: number[]; priorWidth?: boolean };
}): Built {
  if (!opts.side) throw new Error('buildLoft needs a side view');
  const env = opts.envelopes ? { top: opts.envelopes.top.slice(), bot: opts.envelopes.bot.slice() } : heightEnvelope(opts.side, opts.viewSpecs.side);
  const notes: string[] = [];
  let halfW: number[], priorFilled: string[] = [];
  if (opts.envelopes) {
    halfW = opts.envelopes.halfW;
    if (opts.envelopes.priorWidth) priorFilled = ['width'];
  } else {
    const we = widthEstimate({ top: opts.top, front: opts.front, viewSpecs: opts.viewSpecs, spec: opts.spec, widthPrior: opts.widthPrior, env });
    halfW = we.halfW;
    if (we.priorWidth) priorFilled = ['width'];
    if (we.note) notes.push(we.note);
  }
  if (opts.widthScale && opts.widthScale !== 1) halfW = halfW.map((w) => Math.max(1e-4, w * opts.widthScale!));
  if (opts.rideShift) {
    const dy = opts.rideShift * opts.spec.height;
    env.bot = env.bot.map((b, i) => Math.min(env.top[i] - 1e-4, b + dy));
  }
  const S = Math.max(8, Math.min(N, Math.round(opts.sections ?? N)));
  const top = resample(env.top, S), bot = resample(env.bot, S), hw = resample(halfW, S);
  const parts: BuiltPart[] = [{
    name: 'body', generator: 'loftBody',
    measuredAxes: ['length', 'height'], priorAxes: priorFilled.slice(),
  }];
  const meshes: TriMesh[] = [loftBody({ top, bot, halfW: hw, length: opts.spec.length, crossExp: opts.crossExp })];
  if (opts.wheels) {
    const det = opts.wheelsMeasured?.length ? opts.wheelsMeasured : null;
    const spots = det
      ? det.map((d) => ({ f: d.xFrac, r: (d.measuredRadius ? d.rFrac : opts.wheels!.radiusFrac) * opts.spec.height }))
      : opts.wheels.positionsFrac.map((f) => ({ f, r: opts.wheels!.radiusFrac * opts.spec.height }));
    // group by radius — wheelInstances builds one radius per call
    const groups = new Map<number, [number, number, number][]>();
    for (const s of spots) {
      const x = s.f * opts.spec.length;
      const zi = Math.min(S - 1, Math.round(s.f * (S - 1)));
      const z = hw[zi] - s.r * 0.4;
      const g = groups.get(s.r) ?? groups.set(s.r, []).get(s.r)!;
      g.push([x, s.r, z], [x, s.r, -z]);
    }
    for (const [r, ps] of groups)
      meshes.push(wheelInstances({ positions: ps, radius: r, width: opts.spec.width * 0.12, spokeCount: opts.wheels.spokeCount }));
    const radiusMeasured = !!det && det.every((d) => d.measuredRadius);
    parts.push({
      name: 'wheels', generator: 'wheelInstances',
      measuredAxes: det ? (radiusMeasured ? ['position', 'radius'] : ['position']) : [],
      priorAxes: det ? (radiusMeasured ? [] : ['radius']) : ['position', 'radius'],
    });
    if (det) notes.push(`wheels at [${det.map((d) => d.xFrac.toFixed(2)).join(', ')}] by ground-contact analysis`);
  }
  return { mesh: combine(...meshes), parts, priorFilled, notes };
}

/** Build a body of revolution + planform wings from a top silhouette —
    opening isolates the body, the rest becomes wings. When the spec
    carries `fuselageDiam` it is authoritative: the measured band only
    supplies the radius *profile*, scaled to the spec diameter, and the
    raw measurement is reported as a cross-check in `notes`. */
export interface PlanformBody {
  d: PlanformDecomp;
  /** measured body radius profile, meters, ascending-x (lathe order) —
      NOT spec-scaled; `scaleRadii` applies the spec diameter */
  radii: number[];
  /** body band in bitmap px along the cross-body axis — columns when
      bodyAxis 'v', rows when 'u' (for band-limited residual measure) */
  bandPx: [number, number];
  yc: number; s: number;
}

/** Decompose a plan-view silhouette and measure the body's radius
    profile + lateral band. Shared by buildPlanform and the fit
    orchestrator so both see identical measurements. */
export function planformBody(top: ExtractedView, spec: ViewSpec & { height?: number }, stations = 24): PlanformBody | null {
  const d = decomposePlanform(top.bitmap);
  if (!d) return null;
  const bb = bboxOf(top.bitmap.px, top.bitmap.w, top.bitmap.h);
  const s = bb ? spec.u / (bb.x1 - bb.x0 + 1) : 1;
  const ex = extents(d.body.mask, top.bitmap.w, top.bitmap.h);
  const radii: number[] = [];
  if (d.bodyAxis === 'v') {
    for (let i = 0; i < stations; i++) {
      const y = Math.round(d.body.bbox.y0 + i * (d.body.bbox.y1 - d.body.bbox.y0) / (stations - 1));
      const l = ex.left[y], r = ex.right[y];
      radii.push(l < 0 || r < 0 ? 1e-3 : Math.max(1e-3, (r - l) / 2 * s));
    }
  } else {
    for (let i = 0; i < stations; i++) {
      const x = Math.round(d.body.bbox.x0 + i * (d.body.bbox.x1 - d.body.bbox.x0) / (stations - 1));
      const t = ex.top[x], b = ex.bot[x];
      radii.push(t < 0 || b < 0 ? 1e-3 : Math.max(1e-3, (b - t) / 2 * s));
    }
  }
  radii.reverse(); // collected in image order (high x → low x) — lathe wants ascending x
  // body band in u-meters: band pixel range → spec scale (polyline convention)
  const u0 = d.bodyAxis === 'v' ? d.body.bbox.x0 : d.body.bbox.y0;
  const u1 = d.bodyAxis === 'v' ? d.body.bbox.x1 : d.body.bbox.y1;
  const bandPx: [number, number] = [u0, u1];
  return { d, radii, bandPx, yc: (spec.height ?? spec.u * 0.1) / 2, s };
}

/** Scale a measured radius profile so its max equals the spec radius.
    Returns the applied factor and the unscaled measured diameter. */
export function scaleRadii(radii: number[], diam: number): { k: number; measuredDiam: number } {
  const m = Math.max(...radii);
  const k = diam / 2 / Math.max(1e-6, m);
  for (let i = 0; i < radii.length; i++) radii[i] *= k;
  return { k, measuredDiam: m * 2 };
}

export function buildPlanform(opts: {
  top: ExtractedView; spec: ViewSpec & { height?: number; fuselageDiam?: number };
  thicknessFrac?: number; dihedral?: number;
  /** wing-shape controls for fitting: chord scale (x about part
      centroid), span scale (z about the body axis), sweep shear
      (x += sweep·z), uniform scale on smaller (tail) parts */
  chordScale?: number; spanScale?: number; sweep?: number; tailScale?: number;
  /** pre-corrected fuselage radius profile (from residual fitting) */
  radii?: number[];
}): Built {
  const d = decomposePlanform(opts.top.bitmap);
  const spec = opts.spec;
  // meters/px — uniform scale from the ink bbox width, not the crop
  const bb = bboxOf(opts.top.bitmap.px, opts.top.bitmap.w, opts.top.bitmap.h);
  const s = bb ? spec.u / (bb.x1 - bb.x0 + 1) : 1;
  const meshes: TriMesh[] = [];
  const parts: BuiltPart[] = [];
  const priorFilled = ['height'];
  const notes: string[] = [];
  if (d) {
    const ex = extents(d.body.mask, opts.top.bitmap.w, opts.top.bitmap.h);
    const radii: number[] = [];
    const stations = 24;
    if (d.bodyAxis === 'v') {
      for (let i = 0; i < stations; i++) {
        const y = Math.round(d.body.bbox.y0 + i * (d.body.bbox.y1 - d.body.bbox.y0) / (stations - 1));
        const l = ex.left[y], r = ex.right[y];
        radii.push(l < 0 || r < 0 ? 1e-3 : Math.max(1e-3, (r - l) / 2 * s));
      }
    } else {
      for (let i = 0; i < stations; i++) {
        const x = Math.round(d.body.bbox.x0 + i * (d.body.bbox.x1 - d.body.bbox.x0) / (stations - 1));
        const t = ex.top[x], b = ex.bot[x];
        radii.push(t < 0 || b < 0 ? 1e-3 : Math.max(1e-3, (b - t) / 2 * s));
      }
    }
    const yc = (spec.height ?? spec.u * 0.1) / 2;
    radii.reverse(); // collected in image order (high x → low x) — lathe wants ascending x
    if (opts.radii) radii.splice(0, radii.length, ...opts.radii);
    if (spec.fuselageDiam && spec.fuselageDiam > 0) {
      // spec diameter is the value; the measured band is the profile
      // shape + a cross-check reported in notes, never the authority.
      const measured = Math.max(...radii) * 2;
      const k = spec.fuselageDiam / 2 / Math.max(1e-6, Math.max(...radii));
      for (let i = 0; i < radii.length; i++) radii[i] *= k;
      notes.push(`fuselage: spec Ø${spec.fuselageDiam.toFixed(2)}m (measured band ${measured.toFixed(2)}m, ${(Math.abs(measured / spec.fuselageDiam - 1) * 100).toFixed(0)}% dev — cross-check only)`);
    }
    meshes.push(lathe({ radii, length: spec.v, y: yc }));
    parts.push({ name: 'body', generator: 'lathe', measuredAxes: ['length', 'width'], priorAxes: ['height'] });
    // wings: each large remainder component → a planformWing
    const th = spec.v * (opts.thicknessFrac ?? 0.012);
    const x0v = d.bodyAxis === 'v' ? d.body.bbox.y0 : d.body.bbox.x0;
    const x1v = d.bodyAxis === 'v' ? d.body.bbox.y1 : d.body.bbox.x1;
    const spanV = x1v - x0v;
    const zc = d.bodyAxis === 'v'
      ? (d.body.bbox.x0 + d.body.bbox.x1) / 2 : (d.body.bbox.y0 + d.body.bbox.y1) / 2;
    d.others.slice(0, 4).forEach((p, i) => {
      const poly = outlineOf({ w: opts.top.bitmap.w, h: opts.top.bitmap.h, px: p.mask });
      if (poly.length < 3) return;
      // image-top maps to world-x=length (nose at high x): the mask's v
      // axis increases upward, opposite to the image's downward v.
      const mapped: [number, number][] = poly.map(([u, vv]) =>
        d.bodyAxis === 'v'
          ? [(x1v - vv) / spanV * spec.v, (u - zc) * s]
          : [(x1v - u) / spanV * spec.v, (vv - zc) * s]);
      // fitting transforms — main surfaces get chord/span/sweep,
      // smaller parts get the uniform tail scale
      const cs = i < 2 ? (opts.chordScale ?? 1) : (opts.tailScale ?? 1);
      const ss = i < 2 ? (opts.spanScale ?? 1) : (opts.tailScale ?? 1);
      const sw = i < 2 ? (opts.sweep ?? 0) : 0;
      if (cs !== 1 || ss !== 1 || sw !== 0) {
        let cx = 0; for (const [px2] of mapped) cx += px2; cx /= mapped.length;
        for (const pt of mapped) {
          pt[0] = cx + (pt[0] - cx) * cs + sw * pt[1];
          pt[1] *= ss;
        }
      }
      meshes.push(planformWing({ polygon: mapped, thickness: th, y: yc * 0.9, dihedral: opts.dihedral ?? 0.05 }));
      parts.push({ name: `planform-${i}`, generator: 'planformWing', measuredAxes: ['length', 'width'], priorAxes: ['height', 'thickness'] });
    });
  } else {
    // no decomposition — honest single lathe from the width envelope
    const halfW = widthEnvelope(opts.top, spec);
    const yc = (spec.height ?? spec.u * 0.1) / 2;
    meshes.push(lathe({ radii: halfW, length: spec.v, y: yc }));
    parts.push({ name: 'body', generator: 'lathe', measuredAxes: ['length', 'width'], priorAxes: ['height'] });
  }
  return { mesh: combine(...meshes), parts, priorFilled, notes };
}

/** Build a tapered tower from an elevation view (u=z width, v=y
    height). The base arch is detected from the reference (empty center
    between inked legs) unless `arch` overrides; `taperExp` reshapes the
    envelope about its base (1 = measured). */
export function buildTower(opts: {
  elevation: ExtractedView; spec: ViewSpec; legCount?: number;
  taperExp?: number;
  arch?: { height: number; width: number } | null;
  archScale?: { h: number; w: number };
  /** pre-corrected half-width envelope (from residual fitting) */
  halfW?: number[]; platformShift?: number;
}): Built {
  let halfW = opts.halfW ? opts.halfW.slice() : towerEnvelope(opts.elevation, opts.spec);
  if (opts.taperExp && opts.taperExp !== 1) {
    const w0 = Math.max(1e-6, halfW[0]);
    halfW = halfW.map((w) => w0 * Math.pow(Math.max(1e-6, w / w0), opts.taperExp!));
  }
  const plats = platformHeights(halfW).map((f) => f * opts.spec.v + (opts.platformShift ?? 0) * opts.spec.v);
  const notes: string[] = [];
  let arch = opts.arch;
  if (arch === undefined) {
    const a = detectArch(opts.elevation.bitmap);
    if (a) arch = { height: a.heightFrac * opts.spec.v, width: a.widthFrac * opts.spec.u };
  }
  if (arch && opts.archScale) arch = { height: arch.height * opts.archScale.h, width: arch.width * opts.archScale.w };
  if (arch) notes.push(`arch cut: ${arch.width.toFixed(1)}m × ${arch.height.toFixed(1)}m`);
  const mesh = taperedTower({ halfW, height: opts.spec.v, legCount: opts.legCount ?? 4, platforms: plats, arch: arch ?? undefined });
  return {
    mesh,
    parts: [{ name: 'tower', generator: 'taperedTower', measuredAxes: ['width', 'height'], priorAxes: ['depth'] }],
    priorFilled: ['depth'],
    notes,
  };
}

/** Construct an ExtractedView-shaped input directly from a bitmap — used
    to feed rendered masks (synthetic fixtures, held-out views) through
    the same build path as real extractions. */
export function viewFromMask(bm: Bitmap, spec: ViewSpec, cfg?: { envSamples?: number }): ExtractedView {
  const n = cfg?.envSamples ?? 96;
  // Rendered masks (trisMask) put v=0 at row 0; extraction's convention
  // (like photo pixels) puts the high-v edge at row 0. Flip rows so
  // extents/profiles/polyline mean the same thing downstream.
  const px = new Uint8Array(bm.px.length);
  for (let y = 0; y < bm.h; y++) for (let x = 0; x < bm.w; x++) px[y * bm.w + x] = bm.px[(bm.h - 1 - y) * bm.w + x];
  const ex = extents(px, bm.w, bm.h);
  const bmp = { w: bm.w, h: bm.h, px };
  bm = bmp;
  const bb = bboxOf(bm.px, bm.w, bm.h) ?? { x0: 0, y0: 0, x1: bm.w - 1, y1: bm.h - 1 };
  const bw = bb.x1 - bb.x0 + 1, bh = bb.y1 - bb.y0 + 1;
  const topF = new Array<number>(bw), botF = new Array<number>(bw);
  for (let i = 0; i < bw; i++) {
    const x = bb.x0 + i;
    topF[i] = ex.top[x] < 0 ? NaN : (ex.top[x] - bb.y0) / (bh - 1);
    botF[i] = ex.bot[x] < 0 ? NaN : (ex.bot[x] - bb.y0) / (bh - 1);
  }
  const leftF = new Array<number>(bh), rightF = new Array<number>(bh);
  for (let i = 0; i < bh; i++) {
    const y = bb.y0 + i;
    leftF[i] = ex.left[y] < 0 ? NaN : (ex.left[y] - bb.x0) / (bw - 1);
    rightF[i] = ex.right[y] < 0 ? NaN : (ex.right[y] - bb.x0) / (bw - 1);
  }
  const kx = adaptiveKnots([interpNaN(topF), interpNaN(botF)], n);
  const ky = adaptiveKnots([interpNaN(leftF), interpNaN(rightF)], n);
  const profile = {
    top: smooth3(kx.map((f) => sampleFrac(topF, f))),
    bot: smooth3(kx.map((f) => sampleFrac(botF, f))),
    left: smooth3(ky.map((f) => sampleFrac(leftF, f))),
    right: smooth3(ky.map((f) => sampleFrac(rightF, f))),
    ku: kx, kv: ky,
  };
  const raw: [number, number][] = [];
  for (let x = bb.x0; x <= bb.x1; x++) if (ex.top[x] >= 0) raw.push([x - bb.x0, ex.top[x] - bb.y0]);
  for (let x = bb.x1; x >= bb.x0; x--) if (ex.bot[x] >= 0) raw.push([x - bb.x0, ex.bot[x] - bb.y0]);
  const s = spec.u / bw;
  const polyline = raw.map(([px2, py2]): [number, number] => [px2 * s, (bh - 1 - py2) * s]);
  return {
    crop: { x0: bb.x0, y0: bb.y0, x1: bb.x1, y1: bb.y1 },
    bitmap: bm, polyline, profile,
    method: 'fill', flipped: false, confidence: 1, aspect: bw / bh,
  };
}

/** Reference mask for a view, drawn from its extracted polyline into a
    shared meter frame. `frameU/frameV` in spec meters. */
export function refMaskOf(v: ExtractedView, spec: ViewSpec, res = 256): Mask {
  const frame: [number, number, number, number] = [-spec.u * 0.06, spec.u * 1.06, -spec.v * 0.06, spec.v * 1.06];
  return polyMask(v.polyline, res, frame);
}

/** Registration offset aligning the mesh's projected (u,v) bbox center
    to the reference polyline's — centering is registration, not shape:
    a z-symmetric mesh centered at 0 and a polyline drawn 0..u describe
    the same silhouette. */
export function registerOffset(mesh: TriMesh, v: ExtractedView, spec: ViewSpec): [number, number, number] {
  const axisMap: Record<string, number> = { x: 0, y: 1, z: 2 };
  const au = axisMap[spec.map.u], av = axisMap[spec.map.v];
  let ru0 = Infinity, ru1 = -Infinity, rv0 = Infinity, rv1 = -Infinity;
  for (const [pu, pv] of v.polyline) {
    ru0 = Math.min(ru0, pu); ru1 = Math.max(ru1, pu);
    rv0 = Math.min(rv0, pv); rv1 = Math.max(rv1, pv);
  }
  let mu0 = Infinity, mu1 = -Infinity, mv0 = Infinity, mv1 = -Infinity;
  for (let i = 0; i < mesh.pos.length; i += 3) {
    mu0 = Math.min(mu0, mesh.pos[i + au]); mu1 = Math.max(mu1, mesh.pos[i + au]);
    mv0 = Math.min(mv0, mesh.pos[i + av]); mv1 = Math.max(mv1, mesh.pos[i + av]);
  }
  const t: [number, number, number] = [0, 0, 0];
  if (Number.isFinite(ru0) && Number.isFinite(mu0)) {
    t[au] = (ru0 + ru1) / 2 - (mu0 + mu1) / 2;
    t[av] = (rv0 + rv1) / 2 - (mv0 + mv1) / 2;
  }
  return t;
}

/** The built silhouette mask of a mesh in the reference's shared frame. */
export function builtMask(mesh: TriMesh, v: ExtractedView, spec: ViewSpec, view: 'side' | 'front' | 'top', res = 256): Mask {
  const ref = refMaskOf(v, spec, res);
  const axisMap: Record<string, number> = { x: 0, y: 1, z: 2 };
  const au = axisMap[spec.map.u], av = axisMap[spec.map.v];
  return trisMask(soup(translate(mesh, registerOffset(mesh, v, spec))), view, res, ref.frame, [au, av]);
}

/** Measure a built mesh against the reference mask of a construction
    view (registered via {@link registerOffset}). */
export function fitIoU(mesh: TriMesh, v: ExtractedView, spec: ViewSpec, view: 'side' | 'front' | 'top', res = 256): number {
  return iou(refMaskOf(v, spec, res), builtMask(mesh, v, spec, view, res));
}
