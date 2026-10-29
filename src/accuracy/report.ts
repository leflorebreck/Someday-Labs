// Accuracy report — Phase 5. One labeled record per build:
//   fitToInput  — IoU against the silhouette the extractor measured.
//                 This is fit-to-input, never accuracy: the fit
//                 optimizes exactly this number, so it cannot validate
//                 anything.
//   heldOut     — leave-one-view-out IoU. The only number that counts
//                 as generalization. null when fewer than two views
//                 exist (depth stays unvalidated).
// overlayRGBA composites reference vs built masks for inspection —
// the same image the docs/accuracy debug renders use.

import type { Mask } from './mask';
import { tierLabel, type FitOutcome, type HeldOutFold, type TierReport } from './fit';

export interface ReportView {
  name: string;
  role: 'fitting' | 'held-out';
  iou: number;
}

export interface AccuracyReport {
  name: string;
  source: 'drawing' | 'photo';
  /** IoU vs the measured input silhouette — fit-to-input, NOT accuracy. */
  fitToInput: number;
  fitStructural: number;
  /** Held-out generalization — null when fewer than two views exist. */
  heldOut: { accuracy: number | null; folds: HeldOutFold[] };
  views: ReportView[];
  tier: TierReport;
  evals: number;
  skippedDescent: boolean;
  durationMs: number;
  notes: string[];
}

/** Build the labeled report for one fit outcome. `viewIoUs` are the
    per-construction-view IoUs in the same order as `viewNames`. */
export function accuracyReport(opts: {
  name: string;
  source: 'drawing' | 'photo';
  outcome: FitOutcome;
  viewNames: string[];
  viewIoUs: number[];
  heldOut: { accuracy: number | null; folds: HeldOutFold[] };
  specMismatch: boolean;
}): AccuracyReport {
  const o = opts.outcome;
  const tier = tierLabel({
    source: opts.source, fit: o.fit, accuracy: opts.heldOut.accuracy,
    views: opts.viewNames.length, referenceSpecMismatch: opts.specMismatch,
    priorFilledAxes: o.built.priorFilled, evals: o.evals,
    seed: o.seed, durationMs: o.durationMs,
  });
  return {
    name: opts.name, source: opts.source,
    fitToInput: o.fit, fitStructural: o.fitStructural,
    heldOut: opts.heldOut,
    views: (opts.viewNames.map((name, i): ReportView => ({ name, role: 'fitting', iou: opts.viewIoUs[i] ?? 0 })) as ReportView[])
      .concat(opts.heldOut.folds.map((f): ReportView => ({ name: f.heldOut, role: 'held-out', iou: f.iou }))),
    tier, evals: o.evals, skippedDescent: o.skippedDescent,
    durationMs: o.durationMs, notes: o.built.notes,
  };
}

/** The measured table — same columns the plan doc reports. */
export function reportMarkdown(reports: AccuracyReport[]): string {
  const rows = [
    '| Fixture | FIT (to input) | Held-out ACCURACY | Evals | Tier | Notes |',
    '|---|---:|---:|---:|---|---|',
  ];
  for (const r of reports) {
    const acc = r.heldOut.accuracy === null ? 'null (single view)' : r.heldOut.accuracy.toFixed(3);
    const notes = [
      r.skippedDescent ? 'descent skipped (structural ≥0.97)' : '',
      ...r.tier.reasons,
    ].filter(Boolean).join('; ') || '—';
    rows.push(`| ${r.name} | ${r.fitStructural.toFixed(3)} → ${r.fitToInput.toFixed(3)} | ${acc} | ${r.evals} | ${r.tier.tier} | ${notes} |`);
  }
  return rows.join('\n');
}

/**
 * Reference|built overlay: left half renders the reference mask in
 * dark ink; right half marks agreement (dark), false negatives
 * (ref ink the build missed — red) and false positives (build ink
 * beyond the ref — green). White background. Deterministic.
 */
export function overlayRGBA(ref: Mask, built: Mask, res = 256): { rgba: Uint8Array; w: number; h: number } {
  const w = res * 2 + 8, h = res;
  const rgba = new Uint8Array(w * h * 4).fill(255);
  for (let i = 0; i < res * res; i++) {
    const x = i % res, y = (i / res) | 0;
    const a = ref.px[i] ?? 0, b = built.px[i] ?? 0;
    const li = (y * w + x) * 4;
    const v = a ? 30 : 235;
    rgba[li] = rgba[li + 1] = rgba[li + 2] = v; rgba[li + 3] = 255;
    const ri = (y * w + x + res + 8) * 4;
    if (a && b) { rgba[ri] = rgba[ri + 1] = rgba[ri + 2] = 30; }
    else if (a) { rgba[ri] = 220; rgba[ri + 1] = 60; rgba[ri + 2] = 60; }
    else if (b) { rgba[ri] = 60; rgba[ri + 1] = 180; rgba[ri + 2] = 60; }
    else { rgba[ri] = rgba[ri + 1] = rgba[ri + 2] = 235; }
    rgba[ri + 3] = 255;
  }
  return { rgba, w, h };
}
