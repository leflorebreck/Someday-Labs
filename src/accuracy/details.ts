// DETAIL LOCALIZATION — where small parts sit inside a measured
// silhouette, reported as fractions. Wheels are located from ground
// contact: in a side view the tires are the only part of the car that
// touches the ground line, so runs of bottom-edge columns pinned to
// the lowest row are the wheel contacts. Radius is only partially
// measurable — the wheel disk merges into the body silhouette and only
// the low region around the contact bounds its size.

import type { ExtractedView } from './extract';

export interface WheelDet {
  /** contact center as a fraction of the silhouette's x extent */
  xFrac: number;
  /** estimated radius as a fraction of the silhouette's height —
      from the low region around the contact; floored when the wheel
      is mostly hidden inside the body silhouette */
  rFrac: number;
  /** whether rFrac came from a measurement (vs the floor) */
  measuredRadius: boolean;
}

const R_LO = 0.15, R_HI = 0.35;

/** Locate wheels in a side-view silhouette. Returns null on degenerate
    input or when no plausible ground contacts exist, so callers keep
    their prior placement. Deterministic — pure bitmap scan. */
export function locateWheels(view: ExtractedView): WheelDet[] | null {
  if (!view?.bitmap?.px?.length) return null;
  const { w, h, px } = view.bitmap;
  if (w < 24 || h < 12) return null;
  const bot = new Array<number>(w).fill(-1);
  for (let x = 0; x < w; x++)
    for (let y = h - 1; y >= 0; y--)
      if (px[y * w + x]) { bot[x] = y; break; }
  const base = Math.max(...bot);
  if (base < 0) return null;

  // contact runs — columns whose bottom ink sits at the ground line
  const tol = Math.max(2, Math.round(h * 0.02));
  const margin = Math.round(w * 0.03);
  const runs: [number, number][] = [];
  let cur = -1;
  for (let x = margin; x < w - margin; x++) {
    const c = bot[x] >= base - tol;
    if (c && cur < 0) cur = x;
    if (!c && cur >= 0) { runs.push([cur, x - 1]); cur = -1; }
  }
  if (cur >= 0) runs.push([cur, w - margin - 1]);
  // merge runs split by speckle gaps
  const merged: [number, number][] = [];
  for (const r of runs) {
    const last = merged[merged.length - 1];
    if (last && r[0] - last[1] <= Math.max(3, w * 0.02)) last[1] = r[1];
    else merged.push([...r]);
  }
  // a wheel contact is a bounded island — the low regions on both
  // sides must rise, and the run can't be a flat shadow the full width
  const wheels = merged
    .filter(([a, b]) => b - a + 1 >= 3 && b - a + 1 < w * 0.5)
    .map(([a, b]) => {
      // the low region around the contact bounds the wheel's visible
      // width: extend until the bottom edge climbs well off the ground
      const lift = Math.max(tol * 2, Math.round(h * 0.1));
      let lo = a, hi = b;
      while (lo > margin && bot[lo - 1] >= base - lift) lo--;
      while (hi < w - margin - 1 && bot[hi + 1] >= base - lift) hi++;
      const visR = (hi - lo + 1) / 2;
      const rFrac = visR / h;
      return {
        xFrac: (a + b + 1) / 2 / w,
        rFrac: Math.min(R_HI, Math.max(R_LO, rFrac)),
        measuredRadius: rFrac >= R_LO && rFrac <= R_HI,
      };
    });
  return wheels.length ? wheels : null;
}
