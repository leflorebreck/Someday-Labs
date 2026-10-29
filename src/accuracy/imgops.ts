// Image primitives for silhouette extraction — pure TypeScript on
// typed arrays. No canvas, no DOM, no dependencies. Everything here
// is deterministic.

export interface Bitmap { w: number; h: number; px: Uint8Array }

// ── binarization ─────────────────────────────────────────────

/** Otsu threshold: maximize between-class variance over the 8-bit
    histogram. */
export function otsu(gray: Uint8Array): number {
  const hist = new Float64Array(256);
  for (const v of gray) hist[v]++;
  const total = gray.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = -1, thresh = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) { best = between; thresh = t; }
  }
  return thresh;
}

/**
 * Grayscale → ink mask. Threshold via Otsu; polarity from the border —
 * a light page means dark ink, a dark field means a light subject.
 * Falls back to the luminance mean when Otsu's split is degenerate
 * (one class under 1% of pixels — near-flat scans).
 */
export function binarize(gray: Uint8Array, w: number, h: number): { ink: Uint8Array; thresh: number; polarity: 'dark' | 'light' } {
  let t = otsu(gray);
  const below = gray.reduce((n, v) => n + (v <= t ? 1 : 0), 0);
  const frac = below / gray.length;
  if (frac < 0.01 || frac > 0.99) {
    let m = 0;
    for (const v of gray) m += v;
    t = m / gray.length;
  }
  // border luminance: the frame a drawing sits in says which side is paper
  let bsum = 0, bn = 0;
  for (let x = 0; x < w; x++) { bsum += gray[x] + gray[(h - 1) * w + x]; bn += 2; }
  for (let y = 1; y < h - 1; y++) { bsum += gray[y * w] + gray[y * w + w - 1]; bn += 2; }
  const darkInk = bsum / bn > t;
  const ink = new Uint8Array(gray.length);
  for (let i = 0; i < gray.length; i++) ink[i] = darkInk ? (gray[i] <= t ? 1 : 0) : (gray[i] > t ? 1 : 0);
  return { ink, thresh: t, polarity: darkInk ? 'dark' : 'light' };
}

// ── connected components ─────────────────────────────────────

export interface Comp { id: number; area: number; x0: number; y0: number; x1: number; y1: number }

/** 8-connectivity labeling. Returns label map + per-component stats. */
export function components(px: Uint8Array, w: number, h: number): { labels: Int32Array; comps: Comp[] } {
  const labels = new Int32Array(px.length).fill(-1);
  const comps: Comp[] = [];
  const stack = new Int32Array(px.length);
  for (let s = 0; s < px.length; s++) {
    if (!px[s] || labels[s] >= 0) continue;
    const id = comps.length;
    let sp = 0, area = 0;
    let x0 = w, x1 = -1, y0 = h, y1 = -1;
    stack[sp++] = s; labels[s] = id;
    while (sp) {
      const i = stack[--sp], y = (i / w) | 0, x = i - y * w;
      area++;
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
        const j = ny * w + nx;
        if (px[j] && labels[j] < 0) { labels[j] = id; stack[sp++] = j; }
      }
    }
    comps.push({ id, area, x0, y0, x1, y1 });
  }
  return { labels, comps };
}

/** Keep only the requested component ids. */
export function keepOnly(px: Uint8Array, labels: Int32Array, ids: Set<number>): Uint8Array {
  const out = new Uint8Array(px.length);
  for (let i = 0; i < px.length; i++) if (px[i] && ids.has(labels[i])) out[i] = 1;
  return out;
}

// ── morphology ───────────────────────────────────────────────

/** Binary dilation, r passes of 8-neighborhood spread. */
export function dilate(px: Uint8Array, w: number, h: number, r = 1): Uint8Array {
  let cur = px;
  for (let k = 0; k < r; k++) {
    const out = new Uint8Array(px.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!cur[y * w + x]) continue;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && nx < w && ny >= 0 && ny < h) out[ny * w + nx] = 1;
      }
    }
    cur = out;
  }
  return cur;
}

/** Binary erosion, r passes. */
export function erode(px: Uint8Array, w: number, h: number, r = 1): Uint8Array {
  let cur = px;
  for (let k = 0; k < r; k++) {
    const out = new Uint8Array(px.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!cur[y * w + x]) continue;
      let all = true;
      for (let dy = -1; dy <= 1 && all; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || nx >= w || ny < 0 || ny >= h || !cur[ny * w + nx]) { all = false; break; }
      }
      if (all) out[y * w + x] = 1;
    }
    cur = out;
  }
  return cur;
}

/** Closing: dilate then erode — seals gaps ≤ 2r without growing bounds. */
export const close = (px: Uint8Array, w: number, h: number, r: number) => erode(dilate(px, w, h, r), w, h, r);

// ── fills ────────────────────────────────────────────────────

/** Flood fill on `free` pixels (free[i] truthy) starting from every
    border free pixel. Returns the reachability mask. */
export function borderFlood(free: Uint8Array, w: number, h: number): Uint8Array {
  const reach = new Uint8Array(free.length);
  const stack: number[] = [];
  const push = (i: number) => { if (free[i] && !reach[i]) { reach[i] = 1; stack.push(i); } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (stack.length) {
    const i = stack.pop()!, y = (i / w) | 0, x = i - y * w;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && nx < w && ny >= 0 && ny < h) push(ny * w + nx);
    }
  }
  return reach;
}

/** Ink mask → solid silhouette: everything the exterior flood can't
    reach (ink + enclosed holes), restricted to the largest component. */
export function fillSilhouette(ink: Uint8Array, w: number, h: number, closeR = 2): Uint8Array {
  const sealed = close(ink, w, h, closeR);
  const free = sealed.map((v) => (v ? 0 : 1));
  const reach = borderFlood(free, w, h);
  const solid = reach.map((v) => (v ? 0 : 1));   // ink + enclosed = unreachable
  const { labels, comps } = components(solid, w, h);
  if (!comps.length) return solid;
  const big = comps.reduce((a, b) => (b.area > a.area ? b : a));
  return keepOnly(solid, labels, new Set([big.id]));
}

// ── extents ──────────────────────────────────────────────────

export interface Extents {
  top: Int32Array; bot: Int32Array;       // per column x → first/last ink row (−1 = none)
  left: Int32Array; right: Int32Array;    // per row y → first/last ink col
}

/** Row/column ink extents — robust for lattices and open line work
    where flood-fill methods see mostly gaps. */
export function extents(px: Uint8Array, w: number, h: number): Extents {
  const top = new Int32Array(w).fill(-1), bot = new Int32Array(w).fill(-1);
  const left = new Int32Array(h).fill(-1), right = new Int32Array(h).fill(-1);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!px[y * w + x]) continue;
    if (top[x] < 0) top[x] = y;
    bot[x] = y;
    if (left[y] < 0) left[y] = x;
    right[y] = x;
  }
  return { top, bot, left, right };
}

/** Rebuild a silhouette from column extents: fill [top[x], bot[x]]. */
export function extentsMask(ex: Extents, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let x = 0; x < w; x++) {
    if (ex.top[x] < 0) continue;
    for (let y = ex.top[x]; y <= ex.bot[x]; y++) out[y * w + x] = 1;
  }
  return out;
}

// ── geometry helpers ─────────────────────────────────────────

export function bboxOf(px: Uint8Array, w: number, h: number): { x0: number; y0: number; x1: number; y1: number } | null {
  let x0 = w, x1 = -1, y0 = h, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!px[y * w + x]) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return x1 < 0 ? null : { x0, y0, x1, y1 };
}

export function crop(px: Uint8Array, w: number, x0: number, y0: number, cw: number, ch: number): Uint8Array {
  const out = new Uint8Array(cw * ch);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) out[y * cw + x] = px[(y0 + y) * w + x0 + x];
  return out;
}

/** Mirror horizontally — the orientation the drawing chose is never
    assumed; callers compare IoU and keep the better. */
export function mirror(px: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(px.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + (w - 1 - x)] = px[y * w + x];
  return out;
}

/** Resample to 64×64 then IoU — size-independent comparison used for
    flip decisions and quick plausibility checks. */
export function maskIoU(a: Bitmap, b: Bitmap): number {
  const N = 64;
  const at = (m: Bitmap, x: number, y: number) => m.px[Math.min(m.h - 1, y) * m.w + Math.min(m.w - 1, x)] ? 1 : 0;
  let inter = 0, union = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const ax = Math.floor(x * a.w / N), ay = Math.floor(y * a.h / N);
    const bx = Math.floor(x * b.w / N), by = Math.floor(y * b.h / N);
    const av = at(a, ax, ay), bv = at(b, bx, by);
    if (av && bv) inter++;
    if (av || bv) union++;
  }
  return union ? inter / union : 0;
}

/**
 * Frame artifacts: a drawn ground/baseline stroke at the silhouette's
 * bottom edge (spans markedly wider than the structure above it) and
 * thin caption tails below the mass. Returns the mask minus those rows.
 * Honest cleanup — the tower's legs stay; the ruled line under them goes.
 */
export function trimBaseStroke(sil: Uint8Array, w: number, h: number): { px: Uint8Array; trimmed: boolean } {
  const out = sil.slice();
  const rowSpan = (y: number) => {
    let x0 = -1, x1 = -1;
    for (let x = 0; x < w; x++) if (out[y * w + x]) { if (x0 < 0) x0 = x; x1 = x; }
    return x0 < 0 ? 0 : x1 - x0 + 1;
  };
  const clearRow = (y: number) => { for (let x = 0; x < w; x++) out[y * w + x] = 0; };
  let maxSpan = 0;
  for (let y = 0; y < h; y++) maxSpan = Math.max(maxSpan, rowSpan(y));
  if (!maxSpan) return { px: out, trimmed: false };
  let trimmed = false;
  // caption tail: a skinny run below the mass is annotation ONLY if it
  // drops abruptly — a tapering cone (747 tail) also ends in 1-px rows.
  const tailTrim = () => {
    let y = h - 1;
    while (y >= 0 && rowSpan(y) === 0) y--;
    const tailStart = y + 1;
    let run = 0;
    while (y >= 0 && rowSpan(y) < Math.max(2, maxSpan * 0.15)) { run++; y--; }
    if (run > 0 && y >= 0 && rowSpan(y) > maxSpan * 0.3) {
      for (let k = tailStart - 1; k > y; k--) clearRow(k);
      trimmed = true;
    }
  };
  tailTrim();
  // baseline stroke: bottom rows whose ink extremes reach past the
  // structure's own L/R extremes (a ruled ground line under the legs —
  // verified on the Eiffel fixture: the legs end at x28–103, the drawn
  // baseline reaches x4). ≤5 rows eaten, never a tapering cone.
  let yb = h - 1;
  while (yb >= 0 && rowSpan(yb) === 0) yb--;
  if (yb > 30) {
    let L = w, R = -1;
    for (let y = Math.max(0, yb - 24); y <= yb - 5; y++)
      for (let x = 0; x < w; x++) if (out[y * w + x]) { L = Math.min(L, x); R = Math.max(R, x); }
    if (R > L) {
      const tol = Math.max(3, (R - L) * 0.12);
      let y = yb, removed = 0;
      while (y > yb - 24 && removed < 5) {
        let x0 = -1, x1 = -1;
        for (let x = 0; x < w; x++) if (out[y * w + x]) { if (x0 < 0) x0 = x; x1 = x; }
        if (x0 < 0) { y--; continue; }
        if (x0 < L - tol || x1 > R + tol) { clearRow(y); removed++; trimmed = true; y--; }
        else break;
      }
    }
  }
  return { px: out, trimmed };
}

/** Ground-contact shadow: in a photo, the asphalt shadow under the
    subject binarizes as sparse-but-wide ink in the bottom band. Strip
    rows that are wide (>60% of max span) yet sparse (<50% filled) or
    thin tails (<8%), within the bottom fifth — keeps dense rows (the
    object's real contact line) and narrow blobs (wheels, feet). */
export function stripShadowBand(sil: Uint8Array, w: number, h: number): { px: Uint8Array; trimmed: boolean } {
  const out = sil.slice();
  const rowSpan = (y: number) => {
    let x0 = -1, x1 = -1;
    for (let x = 0; x < w; x++) if (out[y * w + x]) { if (x0 < 0) x0 = x; x1 = x; }
    return x0 < 0 ? 0 : x1 - x0 + 1;
  };
  let maxSpan = 0;
  for (let y = 0; y < h; y++) maxSpan = Math.max(maxSpan, rowSpan(y));
  if (!maxSpan) return { px: out, trimmed: false };
  let trimmed = false;
  const bandTop = Math.floor(h * 0.8);
  for (let y = h - 1; y >= bandTop; y--) {
    const span = rowSpan(y);
    if (span === 0) continue;
    const fill = (() => { let n = 0; for (let x = 0; x < w; x++) n += out[y * w + x]; return n; })();
    if ((span > maxSpan * 0.6 && fill < span * 0.5) || span < maxSpan * 0.08) {
      for (let x = 0; x < w; x++) out[y * w + x] = 0;
      trimmed = true;
    }
  }
  return { px: out, trimmed };
}

/** Douglas-Peucker simplification, tolerance in pixels. */
/** Linear interpolation through NaN gaps (edge values held at ends). */
export function interpNaN(a: number[]): number[] {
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
}

/** Linear sample of `a` at fractional position f ∈ [0,1]; NaN-preserving. */
export function sampleFrac(a: number[], f: number): number {
  const g = Math.min(a.length - 1, Math.max(0, f * (a.length - 1)));
  const lo = Math.floor(g), hi = Math.min(a.length - 1, lo + 1);
  if (Number.isNaN(a[lo]) || Number.isNaN(a[hi])) return NaN;
  return a[lo] + (a[hi] - a[lo]) * (g - lo);
}

/** One [0.25,0.5,0.25] smoothing pass — endpoints held, NaN skipped. */
export function smooth3(a: number[]): number[] {
  const out = a.slice();
  for (let i = 1; i < a.length - 1; i++) {
    if (Number.isNaN(a[i]) || Number.isNaN(a[i - 1]) || Number.isNaN(a[i + 1])) continue;
    out[i] = (a[i - 1] + 2 * a[i] + a[i + 1]) / 4;
  }
  return out;
}

/** Curvature-adaptive knot fractions in [0,1], endpoints pinned. Knots
    concentrate where the combined second difference of the profiles is
    high; degenerate (flat) inputs fall back to uniform spacing. */
export function adaptiveKnots(profiles: number[][], n: number): number[] {
  const len = profiles[0]?.length ?? 0;
  if (len < 3 || n < 3) return Array.from({ length: Math.max(2, n) }, (_, i) => i / (Math.max(2, n) - 1));
  const curv = new Array<number>(len).fill(0);
  let maxC = 0;
  for (let i = 1; i < len - 1; i++) {
    let c = 0;
    for (const p of profiles) c += Math.abs(p[i - 1] - 2 * p[i] + p[i + 1]);
    curv[i] = c;
    if (c > maxC) maxC = c;
  }
  if (maxC <= 0) return Array.from({ length: n }, (_, i) => i / (n - 1));
  // blur curvature so the boost covers a small neighborhood, not a point
  const bc = new Array<number>(len).fill(0);
  for (let i = 0; i < len; i++) {
    let s = 0, cnt = 0;
    for (let d = -3; d <= 3; d++) { const j = i + d; if (j >= 0 && j < len) { s += curv[j]; cnt++; } }
    bc[i] = s / cnt;
  }
  const W = new Array<number>(len).fill(0);
  for (let i = 1; i < len; i++) W[i] = W[i - 1] + 1 + 40 * bc[i] / maxC;
  const total = W[len - 1];
  const out: number[] = [];
  let i = 0;
  for (let k = 0; k < n; k++) {
    const target = k * total / (n - 1);
    while (i < len - 1 && W[i + 1] < target) i++;
    const span = (W[i + 1] ?? total) - W[i];
    const f = span > 0 ? i + (target - W[i]) / span : i;
    out.push(Math.min(1, f / (len - 1)));
  }
  out[0] = 0; out[n - 1] = 1;
  return out;
}

/** Resample a profile measured at non-uniform knot fractions onto n
    uniform samples — NaN gaps interpolated first, then piecewise-linear
    between (knot[i], value[i]) pairs. Uniform fallback without knots. */
export function resampleKnots(a: number[], knots: number[] | undefined, n: number): number[] {
  const vals = interpNaN(a);
  const out: number[] = [];
  if (!knots || knots.length !== a.length) {
    for (let i = 0; i < n; i++) {
      const f = i * (vals.length - 1) / (n - 1), lo = Math.floor(f);
      out.push(vals[lo] + (vals[Math.min(vals.length - 1, lo + 1)] - vals[lo]) * (f - lo));
    }
    return out;
  }
  for (let i = 0; i < n; i++) {
    const f = i / (n - 1);
    let j = 0;
    while (j < knots.length - 2 && knots[j + 1] < f) j++;
    const k0 = knots[j], k1 = knots[j + 1];
    const t = k1 > k0 ? Math.min(1, Math.max(0, (f - k0) / (k1 - k0))) : 0;
    out.push(vals[j] + (vals[j + 1] - vals[j]) * t);
  }
  return out;
}

export function simplify(pts: [number, number][], tol: number): [number, number][] {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let dmax = 0, idx = -1;
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const len = Math.hypot(bx - ax, by - ay);
    for (let i = a + 1; i < b; i++) {
      // a closed contour's endpoints often coincide — a zero-length
      // chord must measure distance to the point, not the (empty) line
      const d = len < 1e-9
        ? Math.hypot(pts[i][0] - ax, pts[i][1] - ay)
        : Math.abs((by - ay) * pts[i][0] - (bx - ax) * pts[i][1] + bx * ay - by * ax) / len;
      if (d > dmax) { dmax = d; idx = i; }
    }
    if (dmax > tol && idx > 0) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
