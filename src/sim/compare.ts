// ─────────────────────────────────────────────────────────────
// COMPARE — what actually differed between two experiment runs.
// Parameters changed + measured outcome deltas. When more than
// one parameter moved the explanation says "combined effect" —
// it never invents a single cause.
// ─────────────────────────────────────────────────────────────

import type { Simulation, SimComparison } from '../core/types';

const METRIC_LABELS: Record<string, { label: string; unit?: string; digits?: number }> = {
  apogee: { label: 'max altitude', unit: 'km', digits: 1 },
  vmax: { label: 'max velocity', unit: 'm/s', digits: 0 },
  amax: { label: 'max acceleration', unit: 'g', digits: 1 },
  duration: { label: 'flight time', unit: 's', digits: 1 },
  propUsed: { label: 'propellant burned', unit: 'kg', digits: 0 },
  tBurnout: { label: 'burn time', unit: 's', digits: 1 },
  tApogee: { label: 'time to apogee', unit: 's', digits: 1 },
  maxQ: { label: 'max-Q', unit: 'kPa', digits: 1 },
  tMaxQ: { label: 'time of max-Q', unit: 's', digits: 1 },
  tTarget: { label: 'time to target', unit: 's', digits: 1 },
  targetAlt: { label: 'target altitude', unit: 'km', digits: 1 },
  vImpact: { label: 'touchdown speed', unit: 'm/s', digits: 1 },
  tDeploy: { label: 'time to canopy deployment', unit: 's', digits: 1 },
  // chair-tip metrics — same table, same honesty
  tipT: { label: 'fall time', unit: 's', digits: 2 },
  thetaStar: { label: 'balance angle', unit: '°', digits: 1 },
  omImpact: { label: 'impact rate', unit: 'rad/s', digits: 2 },
  vTopImpact: { label: 'top-edge impact', unit: 'm/s', digits: 1 },
  pushMin: { label: 'push needed', unit: 'rad/s', digits: 2 },
  push: { label: 'push applied', unit: 'rad/s', digits: 2 },
  tilt: { label: 'initial tilt', unit: '°', digits: 1 },
  com: { label: 'COM offset', unit: 'm', digits: 3 },
  mass: { label: 'mass', unit: 'kg', digits: 1 },
  height: { label: 'height', unit: 'm', digits: 2 },
  depth: { label: 'base depth', unit: 'm', digits: 2 },
  // mechanism kinematics — the Scotch-yoke experiment loop
  stroke: { label: 'stroke', unit: 'm', digits: 3 },
  crankRadius: { label: 'crank radius', unit: 'm', digits: 3 },
  rpm: { label: 'crank speed', unit: 'rpm', digits: 0 },
  omega: { label: 'crank rate', unit: 'rad/s', digits: 2 },
  period: { label: 'cycle period', unit: 's', digits: 2 },
  vMax: { label: 'peak slider speed', unit: 'm/s', digits: 2 },
  aMax: { label: 'peak slider accel', unit: 'm/s²', digits: 2 },
  cycles: { label: 'cycles', digits: 0 },
  // business ledger — the authored model's measured outputs
  revMonth: { label: 'revenue / month', unit: '$', digits: 0 },
  costMonth: { label: 'cost / month', unit: '$', digits: 0 },
  marginMonth: { label: 'margin / month', unit: '$', digits: 0 },
  marginPct: { label: 'margin share', unit: '%', digits: 1 },
  breakEvenUnits: { label: 'break-even units', unit: '/mo', digits: 0 },
  unitsMonth: { label: 'units / month', digits: 0 },
  tiers: { label: 'pricing tiers', digits: 0 },
  // garment drape study — the illustrative read's measured outputs
  drapeIndex: { label: 'drape index', unit: '0–1', digits: 2 },
  massG: { label: 'cloth mass', unit: 'g', digits: 0 },
  easeWaist: { label: 'ease at waist', unit: 'cm', digits: 0 },
  hemCm: { label: 'hem sweep', unit: 'cm', digits: 0 },
  lengthCm: { label: 'overall length', unit: 'cm', digits: 0 },
  sleeveCm: { label: 'sleeve length', unit: 'cm', digits: 0 },
  gsm: { label: 'fabric weight', unit: 'gsm', digits: 0 },
  stretchPct: { label: 'fabric stretch', unit: '%', digits: 0 },
};

const humanize = (key: string) => key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase();

// ledger per-tier metrics — t2Rev → 'tier 2 revenue'
const tierMetric = (key: string): { label: string; unit: string } | null => {
  const m = key.match(/^t(\d+)(Rev|Margin)$/);
  return m ? { label: `tier ${m[1]} ${m[2] === 'Rev' ? 'revenue' : 'margin'}`, unit: '$' } : null;
};

/** a metrics table for the compare view — union of numeric metrics
    from both records, labeled, with deltas. Solver output only:
    nothing here is computed against the live world. */
export interface CompareRow { key: string; label: string; unit?: string; digits: number; a?: number; b?: number; delta?: number; pct?: number }
export function compareRows(a: Simulation, b: Simulation): CompareRow[] {
  const am = a.metrics ?? {}, bm = b.metrics ?? {};
  const keys = [...new Set([...Object.keys(am), ...Object.keys(bm)])]
    .filter((k) => typeof am[k] === 'number' || typeof bm[k] === 'number');
  return keys.map((key) => {
    const meta = METRIC_LABELS[key] ?? tierMetric(key) ?? undefined;
    const av = am[key], bv = bm[key];
    const row: CompareRow = {
      key,
      label: meta?.label ?? humanize(key),
      unit: meta?.unit,
      digits: meta?.digits ?? 1,
      a: typeof av === 'number' ? av : undefined,
      b: typeof bv === 'number' ? bv : undefined,
    };
    if (row.a !== undefined && row.b !== undefined) {
      row.delta = row.b - row.a;
      if (row.a !== 0) row.pct = (row.delta / Math.abs(row.a)) * 100;
    }
    return row;
  });
}

const fmt = (n: number, unit?: string, digits = 1) =>
  unit === 'km' ? `${(n / 1000).toFixed(digits)} km`
    : unit === 'g' ? `${(n / 9.80665).toFixed(digits)} g`
    : unit === 'kPa' ? `${(n / 1000).toFixed(digits)} kPa`
    : unit === 'N' && Math.abs(n) >= 1000 ? `${(n / 1000).toFixed(digits)} kN`
    : `${n.toLocaleString(undefined, { maximumFractionDigits: digits })}${unit ? ` ${unit}` : ''}`;

export function compareSims(prev: Simulation, cur: Simulation): SimComparison {
  // ── which parameters actually differed: a stated override lives
  // in every run's assumptions once persisted — the honest diff is
  // the VARIABLE VALUES, labeled with the user's own words when a
  // stated assumption covers the changed key ──
  const changed: SimComparison['changed'] = [];
  const prevVars = new Map((prev.variables ?? []).map((v) => [v.key, v]));
  for (const v of cur.variables ?? []) {
    const pv = prevVars.get(v.key);
    if (pv && pv.value != null && v.value != null && Math.abs(pv.value - v.value) > Math.abs(v.value) * 1e-9 + 1e-9)
      // ledger slots renumber when a tier is removed — the same key
      // can hold a differently-named entity. Label both names so the
      // delta reads "signature price → tea price", not a fictitious
      // "tea price changed".
      changed.push({ key: v.key, label: pv.label !== v.label ? `${pv.label} → ${v.label}` : v.label, from: pv.value, to: v.value, unit: v.unit });
  }

  // ── measured deltas on the headline metrics ──
  const deltas: SimComparison['deltas'] = [];
  const pm = prev.metrics ?? {}, cm = cur.metrics ?? {};
  for (const [key, meta] of Object.entries(METRIC_LABELS)) {
    const a = pm[key], b = cm[key];
    if (typeof a === 'number' && typeof b === 'number') {
      deltas.push({ key, label: meta.label, from: a, to: b, delta: b - a, pct: a !== 0 ? (b - a) / Math.abs(a) * 100 : undefined, unit: meta.unit });
    }
  }
  if (typeof pm.targetMet === 'boolean' && typeof cm.targetMet === 'boolean' && pm.targetMet !== cm.targetMet) {
    deltas.push({ key: 'targetMet', label: 'target altitude', from: pm.targetMet ? 1 : 0, to: cm.targetMet ? 1 : 0, delta: cm.targetMet ? 1 : -1 });
  }
  // ledger tiers — added or removed rows are the honest delta too:
  // "the two-tier version" shows t3 revenue disappearing, labeled
  for (const key of Object.keys({ ...pm, ...cm })) {
    if (METRIC_LABELS[key]) continue;
    const meta = tierMetric(key);
    const a = pm[key], b = cm[key];
    if (!meta || (typeof a !== 'number' && typeof b !== 'number')) continue;
    deltas.push({ key, label: meta.label, from: typeof a === 'number' ? a : undefined, to: typeof b === 'number' ? b : undefined, delta: typeof a === 'number' && typeof b === 'number' ? b - a : undefined, unit: meta.unit });
  }

  // ── honest text ──
  const ap = deltas.find((d) => d.key === 'apogee');
  const bits: string[] = [];
  if (ap && ap.delta !== undefined && ap.delta !== 0)
    bits.push(`max altitude moved ${ap.delta > 0 ? '+' : ''}${fmt(ap.delta, 'km')}${ap.pct !== undefined ? ` (${ap.pct > 0 ? '+' : ''}${ap.pct.toFixed(0)}%)` : ''}`);
  const tm = deltas.find((d) => d.key === 'targetMet');
  if (tm) bits.push(cm.targetMet ? 'the run now clears its target' : 'the run no longer clears its target');
  const what = changed.length
    ? changed.map((c) => c.from !== undefined && c.to !== undefined
        ? `${c.label} ${fmt(c.from, c.unit)} → ${fmt(c.to, c.unit)}`
        : c.label).join(' and ')
    : 'no parameter difference detected';
  const cause = changed.length > 1
    ? `${what} changed — the measured difference is their combined effect; the model can't split it without separate runs.`
    : changed.length === 1 ? `${what} changed.` : `No parameter changed — identical inputs give identical results.`;
  // "numerically identical" only means it — when deltas exist but
  // carry no rocket headline metric, the table is the honest answer
  const head = bits.length ? `Between runs, ${bits.join('; ')}.`
    : deltas.length ? 'The table records the measured deltas.'
    : 'The runs are numerically identical.';
  const text = [head, cause].join(' ');
  return { runA: prev.name || prev.id, deltas, changed, text };
}
