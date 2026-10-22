// ─────────────────────────────────────────────────────────────
// CHALLENGES — a declared goal evaluated against recorded runs.
// The challenge is canonical state (undoable, shareable); the
// verdict is derived honestly from the latest run that recorded
// the metric — never a fake pass, never an invented number.
// ─────────────────────────────────────────────────────────────

import type { WorldState, Simulation } from '../core/types';
import type { WorldChallenge } from '../core/worldmodel';

export interface ChallengeVerdict {
  met: boolean;
  value: number;        // the recorded value — the metric's own units
  run: Simulation;
}

/** the newest run that actually recorded this metric — older runs
    don't count, metrics never recorded don't pass. */
export function challengeVerdict(w: WorldState): ChallengeVerdict | null {
  const c = w.challenge;
  if (!c) return null;
  for (const r of [...(w.simulations ?? [])].reverse()) {
    const v = (r.metrics as Record<string, number> | undefined)?.[c.metric];
    if (typeof v === 'number' && Number.isFinite(v))
      return { met: c.direction === 'at-least' ? v >= c.target : v <= c.target, value: v, run: r };
  }
  return null;
}

// words → metric keys the solvers actually record
const METRIC_WORDS: [RegExp, string][] = [
  [/^(?:reach|apogee|altitude|height|high)/i, 'apogee'],
  [/^(?:speed|velocity|fast)/i, 'maxVelocity'],
  [/^(?:duration|time|long|stay up)/i, 'duration'],
  [/^(?:g|acceler)/i, 'maxAcceleration'],
];
const UNITS: Record<string, number> = {
  km: 1000, m: 1, s: 1, 'm/s': 1, ft: 0.3048, min: 60,
};

/** parse "challenge: reach 30 km" / "the goal is apogee over 30km"
    / "aim for under 60 s" → a challenge or null. `defaultMetric`
    fills the metric word when the utterance doesn't name one
    (rockets default to apogee). */
export function parseChallenge(text: string, defaultMetric = 'apogee'): WorldChallenge | null {
  const t = text.trim();
  const m = t.match(/^(?:challenge[:\s]+|the goal is|aim for|the target is)\s*(.+)$/i);
  if (!m) return null;
  if (/^(?:none|nothing|no goal|clear)/i.test(m[1])) return null;   // clear handled by caller words
  const rest = m[1];
  const num = rest.match(/([\d][\d.,]*)\s*(km|m\/s|ft|min|m|s)\b/i);
  if (!num) return null;
  const target = parseFloat(num[1].replace(/,/g, '')) * (UNITS[num[2].toLowerCase()] ?? 1);
  let metric = defaultMetric;
  for (const [re, key] of METRIC_WORDS) if (re.test(rest)) { metric = key; break; }
  const direction = /under|below|within|at most|less than|no more/i.test(rest) ? 'at-most' : 'at-least';
  return { metric, target, direction, label: rest.slice(0, 80) };
}

export const isChallengeClear = (text: string) =>
  /^(?:clear|drop|remove|forget)(?: the)? (?:challenge|goal|target)\b/i.test(text.trim());
