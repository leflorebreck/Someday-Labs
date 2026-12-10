// ─────────────────────────────────────────────────────────────
// WORLD QUALITY — S7 tier presets. One coherent preset per tier:
// what is on, what is off, and the frame rate the tier is built
// to hold. Pure data + pure helpers so the gate can hold the
// ladder honest — no renderer, no DOM.
// ─────────────────────────────────────────────────────────────

export interface WorldQualityPreset {
  tier: number;
  name: 'minimal' | 'balanced' | 'high';
  /** render resolution ceiling — min(devicePixelRatio, cap) */
  pixelRatioCap: number;
  /** MSAA samples on the composer's HDR target (WebGL2 only) */
  msaaSamples: number;
  /** the post chain engages at all — off means a bare renderer.render */
  post: boolean;
  /** screen-space ambient occlusion (GTAO, clip-boxed to the near field) */
  gtao: boolean;
  gtaoSamples: number;
  gtaoRadius: number;        // meters — near-field creases, not terrain-scale
  gtaoClip: number;          // half-extent of the AO clip box around the camera
  /** bloom on >threshold radiance only — sun disc, glints, lit windows */
  bloom: boolean;
  bloomStrength: number;
  bloomThreshold: number;
  /** baked vertex AO on terrain + contact patches under static shells */
  bakedAO: boolean;
  aoStrength: number;
  /** LPV-style bounce fill from the sun-lit ground */
  bounceLight: boolean;
  /** the cloud layer's real shadow on the ground */
  cloudShadows: boolean;
  /** fraction of the precipitation field drawn */
  precipScale: number;
  /** final-pass grain + vignette (0 = clean frame) */
  grain: number;
  vignette: number;
  /** the sustained frame rate this tier is built to hold */
  targetFps: number;
}

export const WORLD_QUALITY: WorldQualityPreset[] = [
  {
    // minimal — a bare raster: no composer at all. The bakes stay on
    // (they cost nothing per frame — the data is in the vertices).
    tier: 0, name: 'minimal',
    pixelRatioCap: 1, msaaSamples: 0, post: false,
    gtao: false, gtaoSamples: 0, gtaoRadius: 0.6, gtaoClip: 0,
    bloom: false, bloomStrength: 0, bloomThreshold: 1.6,
    bakedAO: true, aoStrength: 0.5,
    bounceLight: true, cloudShadows: true,
    precipScale: 0.5, grain: 0, vignette: 0,
    targetFps: 30,
  },
  {
    // balanced — the walk bar's Medium: real post, lean AO.
    tier: 1, name: 'balanced',
    pixelRatioCap: 1.5, msaaSamples: 0, post: true,
    gtao: true, gtaoSamples: 8, gtaoRadius: 0.7, gtaoClip: 140,
    bloom: true, bloomStrength: 0.22, bloomThreshold: 1.6,
    bakedAO: true, aoStrength: 0.55,
    bounceLight: true, cloudShadows: true,
    precipScale: 0.8, grain: 0.012, vignette: 0.18,
    targetFps: 30,
  },
  {
    // high — the walk bar's High: full post + MSAA.
    tier: 2, name: 'high',
    pixelRatioCap: 2, msaaSamples: 4, post: true,
    gtao: true, gtaoSamples: 16, gtaoRadius: 0.8, gtaoClip: 180,
    bloom: true, bloomStrength: 0.26, bloomThreshold: 1.6,
    bakedAO: true, aoStrength: 0.6,
    bounceLight: true, cloudShadows: true,
    precipScale: 1, grain: 0.016, vignette: 0.2,
    targetFps: 60,
  },
];

export function presetForTier(tier: number): WorldQualityPreset {
  return WORLD_QUALITY[Math.max(0, Math.min(WORLD_QUALITY.length - 1, Math.round(tier)))];
}

/** the canonical reality.quality preference caps the adaptive tier:
    'high' still degrades under sustained sag — the fps budget wins
    over the preference. */
export function qualityCeiling(pref?: 'auto' | 'high' | 'balanced' | 'performance'): number {
  if (pref === 'performance') return 0;
  if (pref === 'balanced') return 1;
  return 2; // auto + high both ride the full ladder
}

/** sustained-sag degrade. A single bad window is a blip — streaming
    hiccups shouldn't strip the look — so the tier only steps down
    after two consecutive windows below the floor (~2 s). Recovery
    steps up one window at a time; the preference ceiling caps it.
    `streak` is mutable caller state so the loop stays allocation-free. */
export function adaptTier(fps: number, tier: number, streak: { low: number }, ceiling = 2): number {
  const t = Math.min(tier, ceiling);
  if (fps > 0 && fps < 30) {
    streak.low++;
    return streak.low >= 2 ? Math.max(0, t - 1) : t;
  }
  streak.low = 0;
  if (fps > 55) return Math.min(ceiling, t + 1);
  return t;
}
