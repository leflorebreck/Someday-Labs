// ─────────────────────────────────────────────────────────────
// GARMENT — the illustrative drape model (Master Phase 8).
//
// A GarmentSpec is canonical state; this model reads it like the
// ledger reads a BusinessModel. The spec's own measures are the
// variables — gsm, stretch and every fit region carry their
// 'stated' | 'assumed' provenance into the run record. An edit
// to the spec re-runs through the same stale/compare machinery
// the rocket and the ledger hold.
//
// HONESTY CONTRACT: the drape read is illustrative exploration —
// an approximation from fabric weight, weave and silhouette. It
// is never a verified tailoring or fit check, and says so on
// every record.
// ─────────────────────────────────────────────────────────────

import type { SimOutcome } from '../core/types';
import { drapeOf, type FitRegion, type GarmentSpec } from '../core/garmentSpec';
import type { EvalResult, FeasModel, Params, VarDef } from './run';

const round = (n: number, d = 2) => { const f = 10 ** d; return Math.round(n * f) / f; };
const num = (n: number, d = 0) => n.toLocaleString(undefined, { maximumFractionDigits: d });

/** assumed size-M base body — ease reads garment minus body */
const BODY: Record<string, number> = { shoulder: 40, chest: 92, waist: 76, hip: 98 };

// param keys are *Cm-suffixed so the generic alias table's
// 'length'/'height' candidates never bind them silently — a
// garment measure moves through garment-edit, not simParams.
const REGION_PARAMS: { key: string; region: FitRegion; label: string }[] = [
  { key: 'shoulderCm', region: 'shoulder', label: 'shoulder width' },
  { key: 'chestCm', region: 'chest', label: 'chest' },
  { key: 'waistCm', region: 'waist', label: 'waist' },
  { key: 'hipCm', region: 'hip', label: 'hip' },
  { key: 'hemCm', region: 'hemSweep', label: 'hem sweep' },
  { key: 'lengthCm', region: 'length', label: 'overall length' },
  { key: 'sleeveCm', region: 'sleeve', label: 'sleeve length' },
];

function garmentVars(g: GarmentSpec): VarDef[] {
  const vars: VarDef[] = [
    { key: 'gsm', label: 'fabric weight', unit: 'gsm', infer: () => g.fabric.weightGsm.value, wasStated: () => g.fabric.weightGsm.source === 'stated' },
    { key: 'stretchPct', label: 'fabric stretch', unit: '%', infer: () => g.fabric.stretchPct.value, wasStated: () => g.fabric.stretchPct.source === 'stated' },
  ];
  for (const { key, region, label } of REGION_PARAMS) {
    const m = g.fit[region];
    if (!m) continue;
    vars.push({ key, label, unit: 'cm', infer: () => m.cm, wasStated: () => m.source === 'stated' });
  }
  return vars;
}

/** params → a spec-shaped read so evaluate() honors stated
    overrides exactly like the scene honors the spec */
function specFromParams(g: GarmentSpec | undefined, p: Params): GarmentSpec | undefined {
  if (!g) return undefined;
  const fit = { ...g.fit };
  for (const { key, region } of REGION_PARAMS) if (p[key] !== undefined && fit[region]) fit[region] = { cm: p[key], source: fit[region]!.source };
  return {
    ...g, fit,
    fabric: {
      ...g.fabric,
      weightGsm: { value: p.gsm ?? g.fabric.weightGsm.value, source: g.fabric.weightGsm.source },
      stretchPct: { value: p.stretchPct ?? g.fabric.stretchPct.value, source: g.fabric.stretchPct.source },
    },
  };
}

const MOVEMENT: Record<string, string> = {
  structured: 'holds its own shape — moves as one piece',
  crisp: 'creases at the fold lines — stands away at the hem',
  fluid: 'skims the body — the hem sways when you walk',
  flowing: 'the fabric leads — it pours and trails',
};

export const garmentModel: FeasModel = {
  id: 'garment',
  match: (w) => !!w.garment,
  fidelity: 'illustrative drape read — an approximation from fabric weight, weave and silhouette, not a fit check',
  uncertainty: 'Weight, weave and cut are single numbers; hand, finish, lining and body shape are outside the read.',
  variables: [],
  /** the garment's own measures are its parameters */
  extendVars: (w) => (w.garment ? garmentVars(w.garment) : []),
  // the spec itself is an input — silhouette, weave, sheen, color
  // and details move the read without touching a param, so a run
  // goes stale whenever the spec does
  depExtra: (w) => w.garment,
  requirements: () => [],
  evaluate: (p, _missing, w): EvalResult => {
    const spec = specFromParams(w?.garment, p);
    const d = spec ? drapeOf(spec) : { index: 0.5, cls: 'crisp' as const, label: 'crisp drape (illustrative)' };
    const waist = p.waistCm, hip = p.hipCm, chest = p.chestCm;
    // rough cloth area: mean circumference (m) × length (m) ×
    // 1.15 fullness — enough for an honest mass estimate
    const circ = [waist ?? 84, hip ?? 100, chest ?? 96].filter(Boolean);
    const areaM2 = circ.length
      ? (circ.reduce((a, b) => a + b, 0) / circ.length / 100) * ((p.lengthCm ?? 80) / 100) * 1.15
      : 0.8;
    const massG = Math.round((p.gsm ?? 160) * areaM2);
    const easeWaist = waist !== undefined ? round(waist - BODY.waist, 0) : undefined;
    const metrics: Record<string, number | string | undefined> = {
      drapeIndex: d.index,
      drapeClass: d.cls,
      massG,
      easeWaist,
      hemCm: p.hemCm, lengthCm: p.lengthCm, sleeveCm: p.sleeveCm,
      gsm: p.gsm, stretchPct: p.stretchPct,
    };
    const outcomes: SimOutcome[] = [
      {
        label: 'drape read', value: `${d.cls} — ${num(d.index * 100)}% fluid`,
        kind: 'derived', note: 'illustrative — approximation, not a fit check',
      },
      {
        label: 'movement', value: MOVEMENT[d.cls],
        kind: 'estimate', note: `${spec?.fabric.name ?? 'cloth'} ${p.gsm ?? '—'} gsm`,
      },
      {
        label: 'est. cloth mass', value: `~${num(massG)} g`,
        kind: 'estimate', note: `${round(areaM2, 2)} m² of cloth at ${num(p.gsm ?? 0)} gsm`,
      },
      ...(easeWaist !== undefined ? [{
        label: 'ease at waist', value: `${easeWaist > 0 ? '+' : ''}${num(easeWaist)} cm`,
        kind: 'derived' as const, note: 'against an assumed size-M base body',
      }] : []),
      ...(p.sleeveCm !== undefined ? [{
        label: 'sleeve', value: `${num(p.sleeveCm)} cm`,
        kind: 'derived' as const, note: 'shoulder seam to cuff',
      }] : []),
    ];
    return {
      metric: d.index, metricLabel: 'drape index', metricUnit: '0–1',
      outcomes, metrics,
      actuals: { drapeIndex: d.index, massG },
      configSnapshot: { ...p },
      solver: 'closed-form drape heuristic — fabric weight, weave, stretch and silhouette',
      modelVersion: 1,
      warnings: [
        'illustrative drape — an approximation from weight and silhouette, never a verified tailoring read',
        'fit measured against an assumed size-M base body — state real measurements to replace it',
      ],
    };
  },
  nextTest: (dominant) => /gsm|weight|fabric/.test(dominant ?? '')
    ? 'Weigh a swatch — the gsm is carrying the whole read.'
    : 'State the real measurements — the assumed size-M base decides the ease numbers.',
};
