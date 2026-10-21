// ─────────────────────────────────────────────────────────────
// CLIMATE + HYDROLOGY → BIOME — per-sample classification.
// Temperature: spec base − altitude lapse. Moisture: spec climate
// + orographic lift where flow concentrates. Biome: the envelope
// in BASE_BIOMES that contains (temp, moisture, elevation).
// Procedural classification — labeled as such, never "simulated".
// ─────────────────────────────────────────────────────────────

import type { WorldSpec, WorldLaws, Biome } from '../core/worldmodel';
import { BASE_BIOMES } from '../core/worldmodel';

export const BIOME_CODES = {
  WATER: 0, ROCK: 1, SNOW: 2, BEACH: 3,
  // biomes start at 4 = index into biomes[] + 4
} as const;

export function temperatureAt(spec: WorldSpec, laws: WorldLaws, h: number, slopeUp: number): number {
  const lapse = 6.5 / 1000; // °C per meter
  const seasonAdj = { spring: -4, summer: 6, autumn: -2, winter: -16 }[spec.climate.season];
  // latitude shifts the annual mean; elevation drops it
  const latAdj = (Math.abs(spec.climate.latitude) - 30) * -0.55;
  return laws.baseTemperature + seasonAdj + latAdj - h * lapse - slopeUp * 0.5;
}

export function moistureAt(spec: WorldSpec, flow: number, rainShadow: number): number {
  const base = spec.climate.moisture ?? 0.5;
  const riverWet = Math.min(0.35, Math.log10(1 + flow) * 0.09);
  return Math.max(0, Math.min(1, base + riverWet - rainShadow));
}

/** pick the best-fit declared biome; fall back to temperate. */
export function biomeAt(biomes: Biome[], temp: number, moisture: number, elev: number): number {
  let best = 0, bestScore = Infinity;
  for (let i = 0; i < biomes.length; i++) {
    const b = biomes[i];
    const tScore = temp < b.temp[0] ? b.temp[0] - temp : temp > b.temp[1] ? temp - b.temp[1] : 0;
    const mScore = moisture < b.moisture[0] ? b.moisture[0] - moisture : moisture > b.moisture[1] ? moisture - b.moisture[1] : 0;
    const eScore = b.elevation ? (elev < b.elevation[0] ? (b.elevation[0] - elev) / 1000 : elev > b.elevation[1] ? (elev - b.elevation[1]) / 1000 : 0) : 0;
    const score = tScore * 0.12 + mScore * 0.9 + eScore;
    if (score < bestScore) { bestScore = score; best = i; }
  }
  return best;
}

/** the biomes a spec actually uses — spec ids resolved over the base set. */
export const specBiomes = (spec: WorldSpec): Biome[] => {
  const declared = spec.biomes.map((id) => BASE_BIOMES.find((b) => b.id === id)).filter((b): b is Biome => !!b);
  return declared.length ? declared : [BASE_BIOMES[0]];
};
