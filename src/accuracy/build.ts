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
import { extents, bboxOf } from './imgops';
import type { ExtractedView } from './extract';
import { loftBody, lathe, planformWing, taperedTower, wheelInstances, combine, soup, translate, type TriMesh } from './gen';
import { WIDTH_PRIORS } from './priors';
import { decomposePlanform, outlineOf } from './decompose';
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

export interface BuildReport {
  mesh: TriMesh;
  parts: BuiltPart[];
  priorFilled: string[];        // axes inferred from priors, not measured
  depthUnvalidated: boolean;    // true when only one view informed the build
  fit: number | null;           // IoU on construction views (shared frame)
  accuracy: number | null;      // IoU on held-out views, or null when none
  notes: string[];
}

const N = 32; // envelope stations

const interp = (a: number[]): number[] => {
  const out = a.slice();
  let last = NaN;
  for (let i = 0; i < out.length; i++) if (!Number.isNaN(out[i])) { last = out[i]; break; }
  for (let i = 0; i < out.length; i++) {
    if (!Number.isNaN(out[i])) { last = out[i]; continue; }
    let j = i + 1;
    while (j < out.length && Number.isNaN(out[j])) j++;
    const next = j < out.length ? out[j] : last;
    for (let k = i; k < j; k++) out[k] = Number.isNaN(last) ? next : last + (next - last) * (k - i + 1) / (j - i + 1);
    i = j - 1;
  }
  return out.map((v) => (Number.isNaN(v) ? 0 : v));
};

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
  const top = resample(interp(v.profile.top), N).map((f) => (1 - f) * spec.v);
  const bot = resample(interp(v.profile.bot), N).map((f) => (1 - f) * spec.v);
  return { top, bot };
}

/** Half-width envelope (meters) along x from a top view. Handles both
    plan orientations: u=x/v=z (fuselage across) or u=z/v=x (nose up). */
export function widthEnvelope(v: ExtractedView, spec: ViewSpec): number[] {
  if (spec.map.v === 'x') {
    // body runs down the image v axis — per-row left/right spans = z extent
    const left = resample(interp(v.profile.left), N), right = resample(interp(v.profile.right), N);
    return left.map((l, i) => Math.max(1e-4, (right[i] - l) / 2 * spec.u));
  }
  const top = resample(interp(v.profile.top), N), bot = resample(interp(v.profile.bot), N);
  return top.map((t, i) => Math.max(1e-4, (bot[i] - t) / 2 * spec.v));
}

/** Half-width per height station (meters) — for towers: a u=z, v=y view. */
export function towerEnvelope(v: ExtractedView, spec: ViewSpec): number[] {
  const left = resample(interp(v.profile.left), N), right = resample(interp(v.profile.right), N);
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

/** Build a lofted body + optional wheels from a side view; width comes
    from a top view when present, else the named prior (priorFilled). */
export function buildLoft(opts: {
  side: ExtractedView | null; top: ExtractedView | null;
  spec: { length: number; width: number; height: number };
  viewSpecs: { side: ViewSpec; top?: ViewSpec };
  widthPrior?: keyof typeof WIDTH_PRIORS;
  wheels?: { radiusFrac: number; positionsFrac: number[]; spokeCount?: number };
  crossExp?: number;
}): { mesh: TriMesh; parts: BuiltPart[]; priorFilled: string[] } {
  if (!opts.side) throw new Error('buildLoft needs a side view');
  const env = heightEnvelope(opts.side, opts.viewSpecs.side);
  let halfW: number[], priorFilled: string[] = [];
  if (opts.top && opts.viewSpecs.top) halfW = widthEnvelope(opts.top, opts.viewSpecs.top);
  else {
    const prior = WIDTH_PRIORS[opts.widthPrior ?? 'flat'];
    halfW = prior.halfW(N, opts.spec.width, env);
    priorFilled = ['width'];
  }
  const parts: BuiltPart[] = [{
    name: 'body', generator: 'loftBody',
    measuredAxes: ['length', 'height'], priorAxes: priorFilled.slice(),
  }];
  const meshes: TriMesh[] = [loftBody({ top: env.top, bot: env.bot, halfW, length: opts.spec.length, crossExp: opts.crossExp })];
  if (opts.wheels) {
    const r = opts.spec.height * opts.wheels.radiusFrac;
    const positions: [number, number, number][] = [];
    for (const f of opts.wheels.positionsFrac) {
      const x = f * opts.spec.length;
      const zi = Math.min(N - 1, Math.round(f * (N - 1)));
      const z = halfW[zi] - r * 0.4;
      positions.push([x, r, z], [x, r, -z]);
    }
    meshes.push(wheelInstances({ positions, radius: r, width: opts.spec.width * 0.12, spokeCount: opts.wheels.spokeCount }));
    parts.push({ name: 'wheels', generator: 'wheelInstances', measuredAxes: [], priorAxes: ['position', 'radius'] });
  }
  return { mesh: combine(...meshes), parts, priorFilled };
}

/** Build a body of revolution + planform wings from a top silhouette —
    the 747 path: opening isolates the fuselage, the rest becomes wings. */
export function buildPlanform(opts: {
  top: ExtractedView; spec: ViewSpec & { height?: number };
  thicknessFrac?: number; dihedral?: number;
}): { mesh: TriMesh; parts: BuiltPart[]; priorFilled: string[] } {
  const d = decomposePlanform(opts.top.bitmap);
  const spec = opts.spec;
  // meters/px — uniform scale from the ink bbox width, not the crop
  const bb = bboxOf(opts.top.bitmap.px, opts.top.bitmap.w, opts.top.bitmap.h);
  const s = bb ? spec.u / (bb.x1 - bb.x0 + 1) : 1;
  const meshes: TriMesh[] = [];
  const parts: BuiltPart[] = [];
  const priorFilled = ['height'];
  if (d) {
    // body radius profile along its axis, in meters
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
  return { mesh: combine(...meshes), parts, priorFilled };
}

/** Build a tapered tower from an elevation view (u=z width, v=y height). */
export function buildTower(opts: {
  elevation: ExtractedView; spec: ViewSpec; legCount?: number;
}): { mesh: TriMesh; parts: BuiltPart[]; priorFilled: string[] } {
  const halfW = towerEnvelope(opts.elevation, opts.spec);
  const plats = platformHeights(halfW).map((f) => f * opts.spec.v);
  const mesh = taperedTower({ halfW, height: opts.spec.v, legCount: opts.legCount ?? 4, platforms: plats });
  return {
    mesh,
    parts: [{ name: 'tower', generator: 'taperedTower', measuredAxes: ['width', 'height'], priorAxes: ['depth'] }],
    priorFilled: ['depth'],
  };
}

/** Construct an ExtractedView-shaped input directly from a bitmap — used
    to feed rendered masks (synthetic fixtures, held-out views) through
    the same build path as real extractions. */
export function viewFromMask(bm: Bitmap, spec: ViewSpec, cfg?: { envSamples?: number }): ExtractedView {
  const n = cfg?.envSamples ?? 32;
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
  const profile = { top: [] as number[], bot: [] as number[], left: [] as number[], right: [] as number[] };
  for (let i = 0; i < n; i++) {
    const x = Math.min(bm.w - 1, Math.round(bb.x0 + i * (bw - 1) / (n - 1)));
    profile.top.push(ex.top[x] < 0 ? NaN : (ex.top[x] - bb.y0) / (bh - 1));
    profile.bot.push(ex.bot[x] < 0 ? NaN : (ex.bot[x] - bb.y0) / (bh - 1));
    const y = Math.min(bm.h - 1, Math.round(bb.y0 + i * (bh - 1) / (n - 1)));
    profile.left.push(ex.left[y] < 0 ? NaN : (ex.left[y] - bb.x0) / (bw - 1));
    profile.right.push(ex.right[y] < 0 ? NaN : (ex.right[y] - bb.x0) / (bw - 1));
  }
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

/** Measure a built mesh against the reference mask of a construction
    view. The mesh is registered to the reference by aligning the
    projected (u,v) bbox centers — centering is registration, not shape:
    a z-symmetric mesh centered at 0 and a polyline drawn 0..u describe
    the same silhouette. */
export function fitIoU(mesh: TriMesh, v: ExtractedView, spec: ViewSpec, view: 'side' | 'front' | 'top', res = 256): number {
  const ref = refMaskOf(v, spec, res);
  const axisMap: Record<string, number> = { x: 0, y: 1, z: 2 };
  const au = axisMap[spec.map.u], av = axisMap[spec.map.v];
  // reference polyline (u,v) bounds
  let ru0 = Infinity, ru1 = -Infinity, rv0 = Infinity, rv1 = -Infinity;
  for (const [pu, pv] of v.polyline) {
    ru0 = Math.min(ru0, pu); ru1 = Math.max(ru1, pu);
    rv0 = Math.min(rv0, pv); rv1 = Math.max(rv1, pv);
  }
  // built mesh projected bounds
  let mu0 = Infinity, mu1 = -Infinity, mv0 = Infinity, mv1 = -Infinity;
  for (let i = 0; i < mesh.pos.length; i += 3) {
    mu0 = Math.min(mu0, mesh.pos[i + au]); mu1 = Math.max(mu1, mesh.pos[i + au]);
    mv0 = Math.min(mv0, mesh.pos[i + av]); mv1 = Math.max(mv1, mesh.pos[i + av]);
  }
  const du = (ru0 + ru1) / 2 - (mu0 + mu1) / 2, dv = (rv0 + rv1) / 2 - (mv0 + mv1) / 2;
  const t: [number, number, number] = [0, 0, 0];
  t[au] = du; t[av] = dv;
  const built = trisMask(soup(translate(mesh, t)), view, res, ref.frame, [au, av]);
  return iou(ref, built);
}
