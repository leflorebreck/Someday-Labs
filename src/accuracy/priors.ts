// Missing-view priors — most references give one view. When an axis is
// unmeasured, a documented prior supplies the envelope, scaled to the
// spec dimension. The result is tagged priorFilled and the inferred
// axes are reported — an inferred axis is never presented as measured.

export interface PriorCtx { top: number[]; bot: number[] }   // height envelope in meters

export interface AxisPrior {
  name: string;
  doc: string;
  /** half-width (z) in meters per length station */
  halfW: (stations: number, specWidth: number, ctx?: PriorCtx) => number[];
}

const ramp = (n: number, pts: [number, number][]): number[] => {
  // piecewise-linear normalized profile through control points [frac, value]
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const f = i / (n - 1);
    let j = 0;
    while (j < pts.length - 2 && f > pts[j + 1][0]) j++;
    const [f0, v0] = pts[j], [f1, v1] = pts[j + 1];
    out.push(v0 + (v1 - v0) * (f - f0) / Math.max(1e-9, f1 - f0));
  }
  return out;
};

export const WIDTH_PRIORS: Record<string, AxisPrior> = {
  /** Front-to-rear taper typical of ground vehicles: narrower nose,
      full width across the cabin, tapering tail. */
  vehicleTaper: {
    name: 'vehicleTaper',
    doc: 'ground-vehicle front/rear taper — nose 62%, cabin 100%, tail 70%',
    halfW: (n, w) => ramp(n, [[0, 0.62], [0.22, 0.92], [0.5, 1], [0.78, 0.95], [1, 0.7]]).map((v) => v * w / 2),
  },
  /** Body of revolution — the missing width equals the measured height
      at each station (fuselages, bottles, columns). Requires ctx. */
  circular: {
    name: 'circular',
    doc: 'revolution body — width mirrors the measured height envelope',
    halfW: (n, w, ctx) => {
      if (!ctx) return WIDTH_PRIORS.flat.halfW(n, w);
      return ctx.top.map((t, i) => Math.max(1e-4, (t - ctx.bot[i]) / 2));
    },
  },
  /** Uniform section — the honest default when nothing else is known. */
  flat: {
    name: 'flat',
    doc: 'constant width at the spec value',
    halfW: (n, w) => new Array(n).fill(w / 2),
  },
};
