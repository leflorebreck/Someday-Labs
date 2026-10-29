// Silhouette extraction — grayscale in, spec-scaled polylines and
// envelope profiles out. Pure TypeScript on typed arrays; every
// tunable lives in CFG. The output feeds Phase 3's body loft and
// Phase 4's fitting, so honesty is structural: unusable inputs are
// rejected with a reason, never guessed into silhouettes.
import {
  binarize, components, keepOnly, dilate, fillSilhouette, extents, extentsMask,
  bboxOf, crop, mirror, maskIoU, simplify, trimBaseStroke, stripShadowBand,
  interpNaN, sampleFrac, smooth3, adaptiveKnots,
  type Bitmap,
} from './imgops';

export const CFG = {
  keepFracOfLargest: 0.02,   // annotation removal: keep comps ≥ 2% of the largest
  thinAspect: 14,            // bbox aspect above this = line-like (dimension lines, borders)
  linkRadius: 2,             // connectivity test radius — touching structure isn't annotation
  splitDilate: 3,            // merge radius when splitting a sheet into views
  splitMinFrac: 0.05,        // a view must cover ≥5% of the image
  cropMargin: 4,
  closeR: 2,                 // fill-method sealing radius
  minInkFrac: 0.06,          // below this the crop is too sparse to trust
  fillLo: 0.18, fillHi: 0.98,// plausible filled/bbox — outside → extents method
  aspectReject: 0.55,        // |measured/spec − 1| beyond → reject
  aspectMismatch: 0.15,      // beyond → flag referenceSpecMismatch, down-weight, never stretch
  borderWarn: 0.25,          // silhouette touching the crop edge over this fraction
  borderReject: 0.7,         // …across most of its extent → reject
  minViewPx: 10,             // a view must span at least this many px each way
  simplifyTolFrac: 0.008,    // Douglas-Peucker tolerance / max bbox dimension
  envSamples: 96,            // envelope profile resolution (curvature-adaptive knots)
};

export interface ExtractedView {
  crop: { x0: number; y0: number; x1: number; y1: number };  // in source pixels
  bitmap: Bitmap;                        // cleaned silhouette, crop space
  polyline: [number, number][];          // spec units when spec given, else pixels
  profile: { top: number[]; bot: number[]; left: number[]; right: number[]; ku?: number[]; kv?: number[] }; // bbox fractions; ku/kv = adaptive knot positions when non-uniform
  method: 'fill' | 'extents';
  flipped: boolean;
  confidence: number;
  aspect: number;
  /** aspect deviated >15% from spec — reference disagrees, down-weight, never stretched */
  specMismatch?: boolean;
  /** frame artifacts removed before measurement (drawn ground lines, caption tails, photo shadow) */
  artifacts?: string[];
}

export interface ExtractionResult {
  views: ExtractedView[];
  rejected: { reason: string; crop?: { x0: number; y0: number; x1: number; y1: number } }[];
  polarity: 'dark' | 'light';
  inkFrac: number;
}

export interface ExtractSpec { u: number; v: number }   // real meters for this view's axes

/**
 * Full pipeline: binarize → de-annotate → split views → silhouette per
 * view (fill vs extents by fill ratio) → sanity/scale → confidence.
 * `spec` is the real span of the view's axes (side: L×H, front: W×H,
 * top: L×W) — when given, the polyline lands in meters and the aspect
 * check runs; without it, output stays in pixels.
 */
export function extract(
  gray: Uint8Array, w: number, h: number,
  spec: ExtractSpec | null = null,
  opts: { refMask?: Bitmap; cfg?: Partial<typeof CFG>; kind?: 'drawing' | 'photo' } = {},
): ExtractionResult {
  const C = { ...CFG, ...opts.cfg };
  const rejected: ExtractionResult['rejected'] = [];
  const { ink, polarity } = binarize(gray, w, h);
  const inkFrac = ink.reduce((n, v) => n + v, 0) / ink.length;

  // ── 2. annotation removal ──
  const first = components(ink, w, h);
  if (!first.comps.length) return { views: [], rejected: [{ reason: 'empty image' }], polarity, inkFrac };
  const largest = first.comps.reduce((a, b) => (b.area > a.area ? b : a));
  // Keep by size first, then rescue connected components: lattice
  // bracing is thin and elongated exactly like dimension lines — the
  // honest discriminator is isolation. Annotations stand alone; a
  // structure's lines touch the structure.
  const keep = new Set<number>();
  for (const c of first.comps) if (c.area >= largest.area * C.keepFracOfLargest) keep.add(c.id);
  const keptMask = keepOnly(ink, first.labels, keep);
  for (const c of first.comps) {
    if (keep.has(c.id)) continue;
    const cm = keepOnly(ink, first.labels, new Set([c.id]));
    const grown = dilate(cm, w, h, C.linkRadius);
    let touches = false;
    for (let i = 0; i < grown.length; i++) if (grown[i] && keptMask[i]) { touches = true; break; }
    if (touches) { keep.add(c.id); continue; }
    const bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1;
    const elong = Math.max(bw, bh) / Math.max(1, Math.min(bw, bh));
    if (elong > C.thinAspect || c.area < largest.area * C.keepFracOfLargest) continue; // isolated text/rules
    keep.add(c.id);   // isolated but substantial — probably a second view
  }
  if (!keep.size) return { views: [], rejected: [{ reason: 'only annotations found' }], polarity, inkFrac };
  const clean = keepOnly(ink, first.labels, keep);

  // ── 3. split sheet into views ──
  const merged = dilate(clean, w, h, C.splitDilate);
  const parts = components(merged, w, h);
  const viewBoxes: { x0: number; y0: number; x1: number; y1: number }[] = [];
  for (const c of parts.comps) {
    if (c.area < w * h * C.splitMinFrac) continue;
    // component bbox on the dilated mask, shrunk back to clean ink
    const region = keepOnly(clean, parts.labels, new Set([c.id]));
    const bb = bboxOf(region, w, h);
    if (!bb) continue;
    if (bb.x1 - bb.x0 < C.minViewPx || bb.y1 - bb.y0 < C.minViewPx) continue;
    viewBoxes.push(bb);
  }
  // sparse line work may dilate to less than the image-area threshold —
  // fall back to the whole ink bbox as a single view rather than fail
  if (!viewBoxes.length) {
    const bb = bboxOf(clean, w, h);
    if (bb && bb.x1 - bb.x0 >= C.minViewPx && bb.y1 - bb.y0 >= C.minViewPx) viewBoxes.push(bb);
  }
  if (!viewBoxes.length) return { views: [], rejected: [{ reason: 'nothing survives annotation removal' }], polarity, inkFrac };

  // ── 4–7. per-view silhouette ──
  const views: ExtractedView[] = [];
  for (const bb of viewBoxes) {
    const m = C.cropMargin;
    const x0 = Math.max(0, bb.x0 - m), y0 = Math.max(0, bb.y0 - m);
    const x1 = Math.min(w - 1, bb.x1 + m), y1 = Math.min(h - 1, bb.y1 + m);
    const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
    const inkCrop = crop(clean, w, x0, y0, cw, ch);

    // (a) fill method — correct interiors, fails open on line drawings
    const filled = fillSilhouette(inkCrop, cw, ch, C.closeR);
    const fbb = bboxOf(filled, cw, ch);
    const fillRatio = fbb ? components(filled, cw, ch).comps[0]?.area ?? 0 : 0;
    const fArea = fbb ? (fbb.x1 - fbb.x0 + 1) * (fbb.y1 - fbb.y0 + 1) : 0;
    const ratio = fArea ? fillRatio / fArea : 0;
    const inkInCrop = inkCrop.reduce((n, v) => n + v, 0) / inkCrop.length;

    let method: 'fill' | 'extents' = 'fill';
    let sil = filled;
    if (inkInCrop < C.minInkFrac || !fbb || ratio < C.fillLo || ratio > C.fillHi) {
      // (b) extents — the outer envelope, robust for lattices/line work
      method = 'extents';
      const ex = extents(inkCrop, cw, ch);
      sil = extentsMask(ex, cw, ch);
      const eComps = components(sil, cw, ch);
      if (eComps.comps.length > 1) {
        const big = eComps.comps.reduce((a, b) => (b.area > a.area ? b : a));
        sil = keepOnly(sil, eComps.labels, new Set([big.id]));
      }
    }
    // frame artifacts: photo ground shadows under the subject, then
    // drawn ground-line strokes / caption tails (verified on the Eiffel
    // fixture — a baseline rule 30% wider than the legs inflated the
    // measured aspect to 0.52; the legs alone match the 0.39 spec)
    const artifacts: string[] = [];
    if (opts.kind === 'photo') {
      const st = stripShadowBand(sil, cw, ch);
      if (st.trimmed) { sil = st.px; artifacts.push('shadow-band'); }
    }
    {
      const tr = trimBaseStroke(sil, cw, ch);
      if (tr.trimmed) { sil = tr.px; artifacts.push('base-stroke'); }
    }
    const sbb = bboxOf(sil, cw, ch);
    if (!sbb) { rejected.push({ reason: 'empty silhouette', crop: { x0, y0, x1, y1 } }); continue; }

    // ── 5. orientation ──
    let flipped = false;
    if (opts.refMask && maskIoU({ w: cw, h: ch, px: mirror(sil, cw, ch) }, opts.refMask)
        > maskIoU({ w: cw, h: ch, px: sil }, opts.refMask)) {
      sil = mirror(sil, cw, ch);
      flipped = true;
    }

    // ── 6. contour + envelopes ──
    const ex = extents(sil, cw, ch);
    const bw = sbb.x1 - sbb.x0 + 1, bh = sbb.y1 - sbb.y0 + 1;
    const aspect = bw / bh;
    const raw: [number, number][] = [];
    for (let x = sbb.x0; x <= sbb.x1; x++) if (ex.top[x] >= 0) raw.push([x - sbb.x0, ex.top[x] - sbb.y0]);
    for (let x = sbb.x1; x >= sbb.x0; x--) if (ex.bot[x] >= 0) raw.push([x - sbb.x0, ex.bot[x] - sbb.y0]);
    const tol = Math.max(bw, bh) * C.simplifyTolFrac;
    const simplified = simplify(raw, tol);
    // Uniform scale anchored on u — never stretch an axis to fit the
    // spec. If the silhouette's aspect disagrees with the spec it keeps
    // its measured shape and the mismatch is reported, not hidden.
    const s = spec ? spec.u / bw : 1;
    const polyline = simplified.map(([px2, py2]): [number, number] => [px2 * s, (bh - 1 - py2) * s]);

    // Full-resolution envelopes, then curvature-adaptive knots (shared
    // per axis pair so top/bot sample the same stations) + one light
    // smoothing pass.
    const topF = new Array<number>(bw), botF = new Array<number>(bw);
    for (let i = 0; i < bw; i++) {
      const x = sbb.x0 + i;
      topF[i] = ex.top[x] < 0 ? NaN : (ex.top[x] - sbb.y0) / (bh - 1);
      botF[i] = ex.bot[x] < 0 ? NaN : (ex.bot[x] - sbb.y0) / (bh - 1);
    }
    const leftF = new Array<number>(bh), rightF = new Array<number>(bh);
    for (let i = 0; i < bh; i++) {
      const y = sbb.y0 + i;
      leftF[i] = ex.left[y] < 0 ? NaN : (ex.left[y] - sbb.x0) / (bw - 1);
      rightF[i] = ex.right[y] < 0 ? NaN : (ex.right[y] - sbb.x0) / (bw - 1);
    }
    const kx = adaptiveKnots([interpNaN(topF), interpNaN(botF)], C.envSamples);
    const ky = adaptiveKnots([interpNaN(leftF), interpNaN(rightF)], C.envSamples);
    const profile = {
      top: smooth3(kx.map((f) => sampleFrac(topF, f))),
      bot: smooth3(kx.map((f) => sampleFrac(botF, f))),
      left: smooth3(ky.map((f) => sampleFrac(leftF, f))),
      right: smooth3(ky.map((f) => sampleFrac(rightF, f))),
      ku: kx, kv: ky,
    };

    // ── 7. sanity + confidence ──
    let confidence = 1;
    let specMismatch = false;
    if (spec) {
      const dev = Math.abs(aspect / (spec.u / spec.v) - 1);
      if (dev > C.aspectReject) { rejected.push({ reason: `aspect ${aspect.toFixed(2)} vs spec ${(spec.u / spec.v).toFixed(2)}`, crop: { x0, y0, x1, y1 } }); continue; }
      if (dev > C.aspectMismatch) { specMismatch = true; confidence *= 0.7; }
    }
    // border contact: silhouette pixels on the crop's own edge
    let edge = 0;
    for (let x = 0; x < cw; x++) edge += sil[x] + sil[(ch - 1) * cw + x];
    for (let y = 0; y < ch; y++) edge += sil[y * cw] + sil[y * cw + cw - 1];
    const contact = edge / (2 * bw + 2 * bh);
    if (contact > C.borderReject) { rejected.push({ reason: 'silhouette bleeds off the frame', crop: { x0, y0, x1, y1 } }); continue; }
    if (contact > C.borderWarn) confidence -= 0.25;
    if (method === 'extents') confidence -= 0.1;
    // photos carry perspective, shadows, reflections — cap below drawings
    if (opts.kind === 'photo') confidence = Math.min(confidence, 0.8);
    views.push({ crop: { x0, y0, x1, y1 }, bitmap: { w: cw, h: ch, px: sil }, polyline, profile, method, flipped, confidence: Math.max(0, confidence), aspect, specMismatch, artifacts: artifacts.length ? artifacts : undefined });
  }
  return { views, rejected, polarity, inkFrac };
}
