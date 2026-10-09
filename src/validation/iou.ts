// ─────────────────────────────────────────────────────────────
// DRIFT GATE — geometry preservation check between generation
// and display.
//
// The generated image may improve realism, materials, lighting,
// environment — but it must not silently change the object's
// silhouette, proportions, or gross geometry. The gate compares
// the 3D silhouette pass against the generated image's subject
// mask and computes intersection-over-union.
//
// This is a geometry gate, not a quality score. A beautiful image
// with wrong geometry fails; a faithful one passes even if the
// photorealism is mediocre.
//
// Honest limits: subject segmentation only works where the
// background is separable (studio/seamless renders). When the
// background can't be measured, the gate reports 'unavailable'
// rather than fabricating a score.
// ─────────────────────────────────────────────────────────────

export type DriftStatus = 'pass' | 'fail' | 'unavailable';
export interface DriftResult {
  status: DriftStatus;
  iou?: number;
  threshold: number;
  reason?: string;
}

export interface Mask { width: number; height: number; data: Uint8ClampedArray }

/** binary IoU over two same-size binary masks (bright = set) */
export function maskIoU(a: Mask, b: Mask): number {
  if (a.width !== b.width || a.height !== b.height) return NaN;
  let inter = 0, union = 0;
  const n = a.width * a.height;
  for (let i = 0; i < n; i++) {
    const x = Math.max(a.data[i * 4], a.data[i * 4 + 1], a.data[i * 4 + 2]) > 127;
    const y = Math.max(b.data[i * 4], b.data[i * 4 + 1], b.data[i * 4 + 2]) > 127;
    if (x && y) inter++;
    if (x || y) union++;
  }
  return union ? inter / union : 0;
}

/** threshold — localStorage override `imagine.hybrid.iou`, else 0.85 */
export function iouThreshold(): number {
  try {
    const v = +(localStorage.getItem('imagine.hybrid.iou') ?? '');
    return Number.isFinite(v) && v > 0 && v <= 1 ? v : 0.85;
  } catch { return 0.85; }
}

// ── segmentation ─────────────────────────────────────────────
// Estimate the backdrop from the border ring. If the border is
// uniform (studio render), foreground = pixels far from it. If it
// isn't uniform, segmentation isn't trustworthy → null.

const RESIDUAL_LIMIT = 42;     // border spread after the fit — above this the env is too busy
const FOREGROUND_DIST = 40;    // color distance that counts as subject

// studio backdrops aren't flat — they fall off top-to-bottom and the
// corners vignette. Fit bg(x,y) = a + b·x + c·y per channel over the
// border ring, then foreground = deviation from the predicted field.
// If the border can't be explained by a smooth gradient, the
// environment is genuinely complex → refuse to segment, honestly.
export function subjectMask(img: Mask): Mask | null {
  const { width: W, height: H, data } = img;
  const px = (x: number, y: number) => [data[(y * W + x) * 4], data[(y * W + x) * 4 + 1], data[(y * W + x) * 4 + 2]];
  const pts: { x: number; y: number; c: number[] }[] = [];
  for (let x = 0; x < W; x += 4) { pts.push({ x, y: 0, c: px(x, 0) }); pts.push({ x, y: H - 1, c: px(x, H - 1) }); }
  for (let y = 0; y < H; y += 4) { pts.push({ x: 0, y, c: px(0, y) }); pts.push({ x: W - 1, y, c: px(W - 1, y) }); }

  // least squares for [a, b, c] per channel — normal equations
  const fit = (ch: number): [number, number, number] => {
    let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, n = pts.length, sz = 0, sxz = 0, syz = 0;
    const nx = W - 1, ny = H - 1;
    for (const p of pts) {
      const x = p.x / nx, y = p.y / ny, z = p.c[ch];
      sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y; sz += z; sxz += x * z; syz += y * z;
    }
    // solve 3×3 normal equations directly
    const m = [[n, sx, sy], [sx, sxx, sxy], [sy, sxy, syy]];
    const v = [sz, sxz, syz];
    for (let i = 0; i < 3; i++) {
      let piv = i;
      for (let r = i + 1; r < 3; r++) if (Math.abs(m[r][i]) > Math.abs(m[piv][i])) piv = r;
      [m[i], m[piv]] = [m[piv], m[i]]; [v[i], v[piv]] = [v[piv], v[i]];
      if (Math.abs(m[i][i]) < 1e-9) return [NaN, 0, 0];
      for (let r = i + 1; r < 3; r++) { const f = m[r][i] / m[i][i]; for (let c = i; c < 3; c++) m[r][c] -= f * m[i][c]; v[r] -= f * v[i]; }
    }
    const c3 = v[2] / m[2][2], c2 = (v[1] - m[1][2] * c3) / m[1][1], c1 = (v[0] - m[0][1] * c2 - m[0][2] * c3) / m[0][0];
    return [c1, c2, c3];
  };
  const coefs = [fit(0), fit(1), fit(2)];
  if (coefs.some(([a]) => !Number.isFinite(a))) return null;

  // residual spread — how far border pixels sit from the fitted field
  const nx = W - 1, ny = H - 1;
  const bg = (x: number, y: number, ch: number) => coefs[ch][0] + coefs[ch][1] * (x / nx) + coefs[ch][2] * (y / ny);
  let maxDev = 0;
  for (const p of pts) maxDev = Math.max(maxDev, Math.hypot(p.c[0] - bg(p.x, p.y, 0), p.c[1] - bg(p.x, p.y, 1), p.c[2] - bg(p.x, p.y, 2)));
  if (maxDev > RESIDUAL_LIMIT) return null;            // busy environment — can't segment honestly

  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    const d = Math.hypot(data[i] - bg(x, y, 0), data[i + 1] - bg(x, y, 1), data[i + 2] - bg(x, y, 2));
    out[i] = out[i + 1] = out[i + 2] = d > FOREGROUND_DIST ? 255 : 0;
    out[i + 3] = 255;
  }
  return { width: W, height: H, data: out };
}

// ── browser decode helpers ────────────────────────────────────

async function toMask(src: Blob | string): Promise<Mask | null> {
  try {
    const bmp = await createImageBitmap(typeof src === 'string' ? await (await fetch(src)).blob() : src);
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(bmp, 0, 0);
    const d = ctx.getImageData(0, 0, c.width, c.height);
    return { width: d.width, height: d.height, data: d.data };
  } catch { return null; }
}

function resizeMask(m: Mask, w: number, h: number): Mask | null {
  const c = document.createElement('canvas');
  c.width = m.width; c.height = m.height;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.putImageData(new ImageData(new Uint8ClampedArray(m.data), m.width, m.height), 0, 0);
  const c2 = document.createElement('canvas');
  c2.width = w; c2.height = h;
  const ctx2 = c2.getContext('2d');
  if (!ctx2) return null;
  ctx2.drawImage(c, 0, 0, w, h);
  const d = ctx2.getImageData(0, 0, w, h);
  return { width: w, height: h, data: d.data };
}

/** gate: 3D silhouette blob vs generated image → pass/fail/unavailable */
export async function driftGate(silhouette: Blob, imageUrl: string, threshold = iouThreshold()): Promise<DriftResult> {
  const ref = await toMask(silhouette);
  if (!ref) return { status: 'unavailable', threshold, reason: 'reference silhouette unreadable' };
  const gen = await toMask(imageUrl);
  if (!gen) return { status: 'unavailable', threshold, reason: 'generated image unreadable' };
  const genMask = subjectMask(gen);
  if (!genMask) return { status: 'unavailable', threshold, reason: 'background not segmentable — complex environment' };
  const refScaled = resizeMask(ref, genMask.width, genMask.height);
  if (!refScaled) return { status: 'unavailable', threshold, reason: 'mask resize failed' };
  const iou = maskIoU(refScaled, genMask);
  return { status: iou >= threshold ? 'pass' : 'fail', iou, threshold };
}
