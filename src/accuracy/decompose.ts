// Part decomposition — two paths.
// (a) The vision model returns a structured part list (validated against
//     a schema, one retry, single-body fallback). The model is injected,
//     like the Phase 1 classifier — tests use fakes.
// (b) Geometric decomposition for planforms: morphological opening of
//     the silhouette with a long structuring element along the body axis
//     isolates the body; silhouette minus body splits into wings/tail.
import { components, keepOnly, dilate, extents, simplify, bboxOf, type Bitmap } from './imgops';

export const GENERATORS = ['loftBody', 'lathe', 'planformWing', 'taperedTower', 'wheelInstances'] as const;
export type GeneratorName = (typeof GENERATORS)[number];

export interface PartSpec {
  name: string;
  role: string;
  generator: GeneratorName;
  /** bbox as fractions of the whole object [u0, v0, u1, v1], 0..1 */
  bbox: [number, number, number, number];
  symmetric: boolean;
  count: number;
}

/** Schema validation — mirrors classify.ts's strictness. */
export function parsePartList(raw: unknown): PartSpec[] | null {
  if (!Array.isArray(raw) || !raw.length || raw.length > 24) return null;
  const out: PartSpec[] = [];
  for (const p of raw) {
    if (typeof p !== 'object' || p === null) return null;
    const o = p as Record<string, unknown>;
    if (typeof o.name !== 'string' || !o.name) return null;
    if (typeof o.role !== 'string' || !o.role) return null;
    if (!GENERATORS.includes(o.generator as GeneratorName)) return null;
    if (!Array.isArray(o.bbox) || o.bbox.length !== 4 || !o.bbox.every((n) => typeof n === 'number' && n >= -0.05 && n <= 1.05)) return null;
    const count = typeof o.count === 'number' && o.count >= 1 && o.count <= 64 ? Math.round(o.count) : 1;
    out.push({
      name: o.name, role: o.role, generator: o.generator as GeneratorName,
      bbox: o.bbox as [number, number, number, number],
      symmetric: o.symmetric === true, count,
    });
  }
  return out;
}

/** Model-driven decomposition. One retry on invalid output, then an
    honest single-body fallback. `model` is injected. */
export async function decomposeWithModel(
  model: (prompt: string) => Promise<string>,
  imageDesc: string,
): Promise<{ parts: PartSpec[]; source: 'model' | 'fallback' }> {
  const prompt = `Analyze this reference image (${imageDesc}). Decompose the object into parts for parametric reconstruction. Respond with ONLY a JSON array; each element: {"name": string, "role": string, "generator": one of ${GENERATORS.join('|')}, "bbox": [u0,v0,u1,v1] as 0..1 fractions of the whole object in this view, "symmetric": boolean, "count": integer}.`;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const txt = await model(prompt);
      const m = txt.match(/\[[\s\S]*\]/);
      const parts = m && parsePartList(JSON.parse(m[0]));
      if (parts) return { parts, source: 'model' };
    } catch { /* retry once */ }
  }
  return { parts: [{ name: 'body', role: 'body', generator: 'loftBody', bbox: [0, 0, 1, 1], symmetric: false, count: 1 }], source: 'fallback' };
}

export interface PlanformPart { mask: Uint8Array; bbox: { x0: number; y0: number; x1: number; y1: number }; area: number }
export interface PlanformDecomp {
  body: PlanformPart;
  others: PlanformPart[];
  /** which image axis the body's length runs along: 'v' = nose-up plan */
  bodyAxis: 'u' | 'v';
}

/** Geometric decomposition of a plan-view silhouette: the body is the
    opening with a long element along the body axis (~40% of body
    length); everything left splits into connected wing/tail parts. */
export function decomposePlanform(sil: Bitmap, bodyFrac = 0.4): PlanformDecomp | null {
  const { w, h, px } = sil;
  void bodyFrac;
  // Per-axis ink-run profiles: for 'v' the body's length runs along
  // image v, so each column's longest ink run tells us if the column is
  // body (run ≈ body length) or wing (run ≈ chord). The body band is the
  // contiguous lines ≥85% of the max run. Verified on the 747 fixture:
  // wing columns run 17-70 px, the tube runs 187-310 px.
  const runProfile = (axis: 'u' | 'v') => {
    const A = axis === 'v' ? w : h, B = axis === 'v' ? h : w;
    const r = new Array<number>(A).fill(0);
    for (let a = 0; a < A; a++) {
      let best = 0, cur = 0;
      for (let b = 0; b < B; b++) {
        const on = axis === 'v' ? px[b * w + a] : px[a * w + b];
        cur = on ? cur + 1 : 0;
        if (cur > best) best = cur;
      }
      r[a] = best;
    }
    return r;
  };
  const bandOf = (r: number[], extent: number) => {
    let maxRun = 0, peak = 0;
    for (let a = 0; a < r.length; a++) if (r[a] > maxRun) { maxRun = r[a]; peak = a; }
    if (!maxRun) return null;
    let lo = peak, hi = peak;
    while (lo > 0 && r[lo - 1] >= maxRun * 0.85) lo--;
    while (hi < r.length - 1 && r[hi + 1] >= maxRun * 0.85) hi++;
    return { lo, hi, maxRun, thin: (hi - lo + 1) / maxRun, coverage: maxRun / extent };
  };
  const cV = bandOf(runProfile('v'), h), cU = bandOf(runProfile('u'), w);
  if (!cV && !cU) return null;
  // the body axis is whichever candidate covers MORE of the silhouette
  // along its run — a fuselage spans nose to tail (~97% for the 747);
  // a wing band covers only its span fraction (~67%). Thinness breaks ties.
  const axis: 'u' | 'v' = !cU ? 'v' : !cV ? 'u'
    : Math.abs(cV.coverage - cU.coverage) > 0.05
      ? (cV.coverage > cU.coverage ? 'v' : 'u')
      : (cV.thin <= cU.thin ? 'v' : 'u');
  const band = axis === 'v' ? cV! : cU!;
  const bodyMask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = axis === 'v' ? x : y;
    if (px[y * w + x] && a >= band.lo && a <= band.hi) bodyMask[y * w + x] = 1;
  }
  const bodyGrown = dilate(bodyMask, w, h, 2);
  // body extent along its axis
  let e0 = axis === 'v' ? h : w, e1 = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (bodyMask[y * w + x]) {
    const b = axis === 'v' ? y : x;
    if (b < e0) e0 = b; if (b > e1) e1 = b;
  }
  const body: PlanformPart = {
    mask: bodyGrown,
    bbox: axis === 'v' ? { x0: band.lo, y0: e0, x1: band.hi, y1: e1 } : { x0: e0, y0: band.lo, x1: e1, y1: band.hi },
    area: bodyMask.reduce((n, v) => n + v, 0),
  };
  const rest = new Uint8Array(w * h);
  for (let i = 0; i < rest.length; i++) if (px[i] && !bodyGrown[i]) rest[i] = 1;
  const rc = components(rest, w, h);
  const others: PlanformPart[] = rc.comps
    .filter((c) => c.area > w * h * 0.005)
    .map((c) => ({ mask: keepOnly(rest, rc.labels, new Set([c.id])), bbox: { x0: c.x0, y0: c.y0, x1: c.x1, y1: c.y1 }, area: c.area }))
    .sort((a, b) => b.area - a.area);
  return { body, others, bodyAxis: axis };
}

/** Base-arch detection for tower elevations: contiguous rows starting
    at the silhouette's bottom where the central u-band is empty while
    both flanks carry ink — legs standing around an opening. Returns
    fractions of the ink bbox, or null when no arch is present. */
export function detectArch(sil: Bitmap): { heightFrac: number; widthFrac: number } | null {
  const { w, h, px } = sil;
  const bb = bboxOf(px, w, h);
  if (!bb) return null;
  const bw = bb.x1 - bb.x0 + 1, bh = bb.y1 - bb.y0 + 1;
  if (bw < 12 || bh < 16) return null;
  const c0 = Math.round(bb.x0 + bw * 0.3), c1 = Math.round(bb.x0 + bw * 0.7);
  const widths: number[] = [];
  let rows = 0;
  const limit = bb.y0 + Math.floor(bh * 0.4); // arch must start within the bottom 40%
  for (let y = bb.y1; y >= limit; y--) {
    let left = false, right = false, center = 0;
    for (let x = bb.x0; x <= bb.x1; x++) {
      if (!px[y * w + x]) continue;
      if (x < c0) left = true;
      else if (x > c1) right = true;
      else center++;
    }
    if (!left || !right) break;          // not a two-flank row — arch ends
    if (center > bw * 0.06) break;       // structure across the middle — ends
    // widest empty run inside [c0,c1]
    let best = 0, cur = 0;
    for (let x = c0; x <= c1; x++) { cur = px[y * w + x] ? 0 : cur + 1; if (cur > best) best = cur; }
    widths.push(best);
    rows++;
  }
  if (rows < Math.max(4, bh * 0.05)) return null;
  widths.sort((a, b) => a - b);
  const width = widths[widths.length >> 1] / bw;
  return { heightFrac: rows / bh, widthFrac: width };
}

/** Column-extents outline of a bitmap as a [u,v] polygon (px units),
    Douglas-Peucker simplified — for planformWing polygons. */
export function outlineOf(sil: Bitmap, tolFrac = 0.02): [number, number][] {
  const { w, h, px } = sil;
  const ex = extents(px, w, h);
  let x0 = w, x1 = -1, y0 = h, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[y * w + x]) {
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return [];
  const raw: [number, number][] = [];
  for (let x = x0; x <= x1; x++) if (ex.top[x] >= 0) raw.push([x, ex.top[x]]);
  for (let x = x1; x >= x0; x--) if (ex.bot[x] >= 0) raw.push([x, ex.bot[x]]);
  return simplify(raw, Math.max(x1 - x0 + 1, y1 - y0 + 1) * tolFrac);
}
