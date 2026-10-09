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
};

const fmt = (n: number, unit?: string, digits = 1) =>
  unit === 'km' ? `${(n / 1000).toFixed(digits)} km`
    : unit === 'g' ? `${(n / 9.80665).toFixed(digits)} g`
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
      changed.push({ key: v.key, label: v.label, from: pv.value, to: v.value, unit: v.unit });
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
  const text = [bits.length ? `Between runs, ${bits.join('; ')}.` : 'The runs are numerically identical.', cause].join(' ');
  return { runA: prev.name || prev.id, deltas, changed, text };
}
