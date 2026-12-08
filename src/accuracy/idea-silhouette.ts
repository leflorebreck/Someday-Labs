// SILHOUETTE COMPARATOR — the photo→twin verification gate.
// DOM-free: renders the twin's OWN compiled geometry through the same
// makeMesh path the live view uses (worldTriangles/trisMask), then
// compares against a reference silhouette at canonical front/side
// views. All masks are normalized (content-cropped, center-padded,
// resampled) before IoU so framing differences don't lie.
//
// The gate: front AND side overlap ≥ 0.9 → the twin honestly matches
// its reference. Anything lower is reported, never hidden.

import type { IdeaState } from '../idea/types.ts';
import { ideaToWorld } from '../idea/compile.ts';
import { buildScene } from '../space/scene.ts';
import { worldTriangles, trisMask, type Mask } from './mask.ts';
import type { Bitmap } from './imgops.ts';
import { binarize } from './imgops.ts';
import { emptyWorld } from '../core/world.ts';
import { three } from '../space/render.ts';

export const OVERLAP_GATE = 0.9;

// ── mask helpers ─────────────────────────────────────────────

/** crop a binary mask to its content bounding box */
export function contentBox(px: Uint8Array, w: number, h: number): { x0: number; y0: number; x1: number; y1: number } | null {
  let x0 = w, x1 = -1, y0 = h, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!px[y * w + x]) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return x1 < 0 ? null : { x0, y0, x1, y1 };
}

/** normalize to res×res: content-crop → square-pad (centered) →
    nearest-neighbour resample. Size/offset-independent comparison. */
export function normMask(px: Uint8Array, w: number, h: number, res = 96): Uint8Array {
  const out = new Uint8Array(res * res);
  const b = contentBox(px, w, h);
  if (!b) return out;
  const cw = b.x1 - b.x0 + 1, ch = b.y1 - b.y0 + 1;
  const side = Math.max(cw, ch);
  const offX = Math.floor((side - cw) / 2), offY = Math.floor((side - ch) / 2);
  for (let y = 0; y < res; y++) for (let x = 0; x < res; x++) {
    const sx = Math.floor(x * side / res) + b.x0 - offX;
    const sy = Math.floor(y * side / res) + b.y0 - offY;
    if (sx >= 0 && sx < w && sy >= 0 && sy < h && px[sy * w + sx]) out[y * res + x] = 1;
  }
  return out;
}

/** IoU of two normalized masks (same res required) */
export function normIoU(a: Uint8Array, b: Uint8Array): number {
  let inter = 0, union = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] && b[i]) inter++;
    if (a[i] || b[i]) union++;
  }
  return union ? inter / union : 0;
}

/** Mask (mask.ts, meter frame) or Bitmap (imgops) → normalized square mask */
export function normOf(m: Mask | Bitmap, res = 96): Uint8Array {
  return normMask(m.px, m.w, m.h, res);
}

// ── reference image → silhouette ─────────────────────────────

/** RGBA image → grayscale → binarized silhouette bitmap.
    Handles two honest cases:
      - transparent-background renders (alpha < 32 = empty)
      - ordinary photos (Otsu luminance split; border decides polarity) */
export function maskFromRGBA(rgba: Uint8Array | Uint8ClampedArray, w: number, h: number): Bitmap {
  const gray = new Uint8Array(w * h);
  let transparent = 0;
  for (let i = 0; i < w * h; i++) if (rgba[i * 4 + 3] < 32) transparent++;
  if (transparent > w * h * 0.3) {
    // alpha-defined silhouette — solid wherever the render drew
    for (let i = 0; i < w * h; i++) gray[i] = rgba[i * 4 + 3] >= 32 ? 0 : 255;
  } else {
    for (let i = 0; i < w * h; i++)
      gray[i] = Math.round(0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]);
  }
  const { ink } = binarize(gray, w, h);
  return { w, h, px: ink };
}

// ── twin-side silhouettes ────────────────────────────────────

type ThreeModule = Awaited<ReturnType<typeof three>>;

/** canonical front + side silhouettes of an idea's compiled world */
export async function ideaMasks(idea: IdeaState, res = 128): Promise<{ front: Mask; side: Mask; tris: Float32Array }> {
  const T: ThreeModule = await three();
  const w = ideaToWorld(idea, emptyWorld(1));
  const scene = buildScene(w);
  const tris = worldTriangles(T, scene.nodes);
  return {
    front: trisMask(tris, 'front', res),
    side: trisMask(tris, 'side', res),
    tris,
  };
}

/** overlap scores vs reference silhouettes. `refs` carries whatever
    views exist — a single photo yields one view; the missing view is
    reported as unavailable, never guessed. */
export async function overlapOfIdea(
  idea: IdeaState,
  refs: { front?: Bitmap | Mask; side?: Bitmap | Mask },
  res = 128,
): Promise<{ front: number | null; side: number | null }> {
  const twin = await ideaMasks(idea, res);
  const score = (t: Mask, r?: Bitmap | Mask) => (r ? normIoU(normOf(t, res), normOf(r, res)) : null);
  return { front: score(twin.front, refs.front), side: score(twin.side, refs.side) };
}

/** the honesty gate: both available views must reach 0.9 */
export function gateVerdict(ov: { front: number | null; side: number | null }): {
  passed: boolean; verified: boolean; detail: string;
} {
  const parts: string[] = [];
  for (const v of ['front', 'side'] as const) {
    const s = ov[v];
    parts.push(s == null ? `${v}: n/a` : `${v}: ${(s * 100).toFixed(1)}%`);
  }
  const scored = [ov.front, ov.side].filter((x): x is number => x != null);
  const verified = scored.length > 0;
  const passed = scored.length === 2 && scored.every((s) => s >= OVERLAP_GATE);
  return { passed, verified, detail: parts.join(' · ') };
}
