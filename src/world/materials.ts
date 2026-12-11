// ─────────────────────────────────────────────────────────────
// MATERIALS — the S7 PBR pass. Pure parameter tables the view
// resolves into MeshStandardMaterial instances; the gate holds
// them honest without a renderer. Values follow the material
// pipeline already in the renderers (roughness/metalness/color),
// tuned per surface kind.
// ─────────────────────────────────────────────────────────────

import type { VegSpecies } from './vegetation';

export interface PBRParams { roughness: number; metalness: number; envMapIntensity?: number }

/** vegetation — leaves read matte-to-waxy; dead wood is the roughest.
    Double-sided coverage stays on the thin species (grass blades,
    palm fronds) as before — geometry truth, not a material knob. */
export const VEG_MATERIAL: Record<VegSpecies, PBRParams> = {
  conifer:   { roughness: 0.86, metalness: 0 },
  broadleaf: { roughness: 0.80, metalness: 0 },
  palm:      { roughness: 0.78, metalness: 0 },
  dead:      { roughness: 0.97, metalness: 0 },
  shrub:     { roughness: 0.90, metalness: 0 },
  grass:     { roughness: 0.94, metalness: 0 },
  stone:     { roughness: 0.88, metalness: 0 },
  ruin:      { roughness: 0.86, metalness: 0 },
};
export const vegMaterialParams = (s: VegSpecies): PBRParams => VEG_MATERIAL[s];

/** settlement shell parts — keyed by the instanced-piece kind the
    view batches. Roofs carry a hair of specular (fired tile, sheet
    metal); domes keep their civic metal; roads stay near-rough. */
export type ShellKind = 'wall' | 'floor' | 'roof' | 'tier' | 'dome' | 'post' | 'roofshrub' | 'road';
export const SHELL_MATERIAL: Record<ShellKind, PBRParams> = {
  wall:      { roughness: 0.84, metalness: 0 },
  floor:     { roughness: 0.95, metalness: 0 },
  roof:      { roughness: 0.78, metalness: 0.04 },
  tier:      { roughness: 0.74, metalness: 0.04 },
  dome:      { roughness: 0.40, metalness: 0.35 },
  post:      { roughness: 0.95, metalness: 0 },
  roofshrub: { roughness: 0.92, metalness: 0 },
  road:      { roughness: 0.92, metalness: 0 },
};
export const shellMaterialParams = (k: ShellKind): PBRParams => SHELL_MATERIAL[k];

/** water — base params the shader patch animates. `waveAmp` scales
    the procedural wave-normal strength with the world's real wind. */
export const WATER_MATERIAL = {
  roughness: 0.18,
  stormRoughness: 0.45,
  metalness: 0.05,
  opacity: 0.82,
  /** windBase (m/s) → wave-normal amplitude multiplier */
  waveAmp: (windBase: number) => 0.55 + Math.max(0, windBase) * 0.09,
};
