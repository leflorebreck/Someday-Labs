// ─────────────────────────────────────────────────────────────
// GENERATE — the per-tile pipeline (§7). Pure and serializable:
// (spec, seed, deltas, tile) → transferable fields. The worker
// and the main-thread fallback both call this — same function,
// same bytes, so headless tests exercise the real path.
// ─────────────────────────────────────────────────────────────

import type { WorldSpec, WorldDeltas, WorldLaws } from '../core/worldmodel';
import { EARTH_LAWS } from '../core/worldmodel';
import { heightAt } from './terrain';
import { thermalErode, hydraulicLite, type Grid } from './erode';
import { temperatureAt, moistureAt, biomeAt, specBiomes, BIOME_CODES } from './climate';
import { TILE_VERTS, tileStep, tileOrigin, type TileKey } from './tiles';
import { lakesFor, type LakeSpec } from './water';

const MARGIN = 4; // samples of border context for erosion/hydrology

export interface TileRequest {
  spec: WorldSpec;
  seed: number;
  laws?: WorldLaws;
  deltas: Pick<WorldDeltas, 'terrain' | 'water' | 'regions'>;
  tile: TileKey;
}

export interface TileResult {
  tile: TileKey;
  height: Float32Array;    // TILE_VERTS², interior only
  flow: Float32Array;      // D8 accumulation on the same samples
  temp: Float32Array;
  moisture: Float32Array;
  biome: Uint8Array;       // BIOME_CODES.* or 4+index into spec biomes
  water: Float32Array;     // surface height where water, else NaN
  ms: { sample: number; erode: number; classify: number };
}

export function generateTile(req: TileRequest): TileResult {
  const t0 = Date.now();
  const { spec, seed, tile, deltas } = req;
  const laws = req.laws ?? EARTH_LAWS;
  const N = TILE_VERTS + MARGIN * 2;
  const step = tileStep(tile.level);
  const [ox, oz] = tileOrigin(tile);
  const grid: Grid = { data: new Float32Array(N * N), size: N, margin: MARGIN };

  // 1 ─ sample the procedural base + sculpt deltas, margin included
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const x = ox + (i - MARGIN) * step, z = oz + (j - MARGIN) * step;
      grid.data[j * N + i] = heightAt(spec, seed, deltas.terrain, x, z, deltas.regions ?? []);
    }
  }
  const t1 = Date.now();

  // 2 ─ erosion passes (talus scale follows cell spacing)
  thermalErode(grid, Math.max(2.5, step * 0.7), 2);
  const flowFull = hydraulicLite(grid);
  const t2 = Date.now();

  // 3 ─ classify each interior sample
  const V = TILE_VERTS;
  const height = new Float32Array(V * V);
  const flow = new Float32Array(V * V);
  const temp = new Float32Array(V * V);
  const moisture = new Float32Array(V * V);
  const biome = new Uint8Array(V * V);
  const water = new Float32Array(V * V);
  const biomes = specBiomes(spec);
  const seaLevel = laws.seaLevel;
  const lakes = lakesFor(spec, seed, deltas.regions ?? []);

  for (let j = 0; j < V; j++) {
    for (let i = 0; i < V; i++) {
      const gi = (j + MARGIN) * N + (i + MARGIN), o = j * V + i;
      const h = grid.data[gi], f = flowFull[gi];
      height[o] = h;
      flow[o] = f;
      // local slope (m/m) — north neighbor difference
      const up = (grid.data[gi] - grid.data[gi - N]) / step;
      temp[o] = temperatureAt(spec, laws, h, Math.max(0, up));
      moisture[o] = moistureAt(spec, f, Math.max(0, -up) * 0.06);
      water[o] = waterLevel(spec, deltas, ox + i * step, oz + j * step, seaLevel, lakes);
      if (h <= water[o]) biome[o] = BIOME_CODES.WATER;
      else if (temp[o] < -4) biome[o] = BIOME_CODES.SNOW;
      else if (h < water[o] + 1.6) biome[o] = BIOME_CODES.BEACH;
      else if (Math.abs(up) > 1.1 || h > 3200) biome[o] = BIOME_CODES.ROCK;
      else biome[o] = 4 + biomeAt(biomes, temp[o], moisture[o], h);
    }
  }
  return { tile, height, flow, temp, moisture, biome, water,
    ms: { sample: t1 - t0, erode: t2 - t1, classify: Date.now() - t2 } };
}

/** standing water surface — sea level plus placed lakes and lake
    edits (a lake sets its own level; drain removes water in its
    radius). Spec lakes are placed discs at their own levels, so a
    spring above sea level reads as a pond, not a hole to the ocean. */
function waterLevel(spec: WorldSpec, deltas: Pick<WorldDeltas, 'water'>, x: number, z: number, seaLevel: number, lakes: LakeSpec[] = []): number {
  // the spec declares sea level; the reducer mirrors it into laws at
  // generate time, so prefer the spec value and fall back to laws
  const sl = Number.isFinite(spec.water.seaLevel) ? spec.water.seaLevel : seaLevel;
  let level = spec.water.ocean || spec.water.lakes > 0 ? sl : -Infinity;
  for (const l of lakes) {
    const d = Math.hypot(x - l.x, z - l.z);
    if (d < l.radius) level = Math.max(level, l.level);
  }
  for (const e of deltas.water) {
    const d = Math.hypot(x - e.center[0], z - e.center[1]);
    if (d > e.radius) continue;
    if (e.kind === 'drain') level = -Infinity;
    else level = Math.max(level, e.level ?? sl + 0.5);
  }
  return level;
}
