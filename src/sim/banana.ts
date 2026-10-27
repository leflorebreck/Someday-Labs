// ─────────────────────────────────────────────────────────────
// BANANA DROP — the smallest honest dynamics model in the catalog.
// Free fall from a stated height, impact speed from energy, and an
// outcome word that depends on ripeness (a firm banana survives a
// counter-height drop; an overripe one splits). Terminal velocity
// is irrelevant at these heights — pure ballistic + outcome.
//
// NOT modeled: air resistance, tumbling dynamics, restitution
// detail, squashing deformation. The trajectory is real physics;
// the splat is a qualitative event, not a deformation sim.
// ─────────────────────────────────────────────────────────────

export interface BananaSpec {
  height: number;    // m — release height above the floor
  ripeness: number;  // 0 firm green … 1 overripe
}

export interface BananaPoint { t: number; h: number; v: number; deg: number }

export interface BananaResult {
  ok: boolean;
  issues: string[];
  points: BananaPoint[];
  metrics: Record<string, number | string>;
  events: { t: number; kind: string; detail: string }[];
  warnings: string[];
  solver: string;
  modelVersion: number;
}

export const BANANA_MODEL_VERSION = 1;
const G = 9.81;
const WARNINGS = [
  'ballistic drop — no air drag, no tumble physics, no restitution detail',
  'the landing outcome is a qualitative threshold, not a deformation sim',
];

export function simulateDrop(spec: BananaSpec, dt = 0.02): BananaResult {
  const issues: string[] = [];
  if (!(spec.height > 0)) issues.push('release height must be positive');
  if (!(spec.ripeness >= 0 && spec.ripeness <= 1)) issues.push('ripeness is 0..1');
  if (issues.length)
    return { ok: false, issues, points: [], metrics: {}, events: [], warnings: WARNINGS, solver: 'ballistic drop', modelVersion: BANANA_MODEL_VERSION };

  const tImpact = Math.sqrt((2 * spec.height) / G);
  const vImpact = G * tImpact;
  const points: BananaPoint[] = [];
  const events: { t: number; kind: string; detail: string }[] = [{ t: 0, kind: 'release', detail: `released from ${spec.height.toFixed(2)} m` }];
  // free fall — tumble a little for life
  for (let t = 0; t <= tImpact + dt / 2; t += dt) {
    const tt = Math.min(t, tImpact);
    points.push({ t: +t.toFixed(3), h: Math.max(0, spec.height - 0.5 * G * tt * tt), v: + (G * tt).toFixed(3), deg: Math.min(tt * 140, 52) });
  }
  // rest — a firm one settles, a ripe one gives
  const split = spec.ripeness > 0.72 && spec.height > 0.6;
  const mush = !split && spec.ripeness > 0.45 && spec.height > 1.2;
  events.push({ t: +tImpact.toFixed(3), kind: 'impact', detail: `impact at ${(vImpact * 3.6).toFixed(1)} km/h${split ? ' — the peel split' : mush ? ' — bruised' : ' — held together'}` });
  points.push({ t: +(tImpact + 0.4).toFixed(3), h: 0, v: 0, deg: 90 });

  const metrics: Record<string, number | string> = {
    dropHeight: +spec.height.toFixed(2),
    fallTime: +tImpact.toFixed(2),
    impactSpeed: +(vImpact * 3.6).toFixed(1),  // km/h
    outcome: split ? 'split open' : mush ? 'bruised' : 'intact',
  };
  return { ok: true, issues: [], points, metrics, events, warnings: WARNINGS, solver: 'ballistic drop', modelVersion: BANANA_MODEL_VERSION };
}
