// ─────────────────────────────────────────────────────────────
// VEGETATION — deterministic scatter placement. Pure function of
// (spec, seed, laws, tile): same input → same trees, no stored
// geometry. Placement consults the same moisture field the
// renderer colors with, so trees land where the palette says.
// ─────────────────────────────────────────────────────────────

import type { WorldSpec, WorldLaws, SculptStroke } from '../core/worldmodel';
import { hashf3 } from '../core/prng';
import { temperatureAt } from './climate';
import { heightAt } from './terrain';
import { tileStep, tileOrigin, TILE_VERTS, type TileKey } from './tiles';

export interface TreeSpot { x: number; z: number; y: number; scale: number; hue: number }

const MAX_SLOPE = 0.55;    // trees don't grow on cliffs
const MIN_MOISTURE = 0.28; // arid cells stay bare
const MAX_TEMP = 38, MIN_TEMP = -12;
const TREEABLE = new Set(['temperate', 'tropical', 'wetland', 'alpine']);

/** deterministic per-tile tree placement — sampled on a coarse
    subgrid, hashed for jitter, culled by slope + moisture + temp. */
export function treeSpots(spec: WorldSpec, seed: number, laws: WorldLaws, strokes: SculptStroke[], tile: TileKey, moisture: Float32Array): TreeSpot[] {
  if (!spec.biomes.some((b) => TREEABLE.has(b))) return [];
  const step = tileStep(tile.level);
  const [ox, oz] = tileOrigin(tile);
  const n = Math.max(2, Math.floor(TILE_VERTS / 8)); // ~1 tree per 8 verts
  const out: TreeSpot[] = [];
  const sea = spec.water.ocean || spec.water.lakes > 0 ? spec.water.seaLevel : -Infinity;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      // deterministic jitter inside each subgrid cell
      const jx = hashf3(seed ^ 0x71ee, tile.x * 131 + i, tile.z * 131 + j, tile.level);
      const jz = hashf3(seed ^ 0x72ff, tile.x * 137 + i, tile.z * 137 + j, tile.level);
      const x = ox + (i + jx) * (TILE_VERTS / n) * step;
      const z = oz + (j + jz) * (TILE_VERTS / n) * step;
      const y = heightAt(spec, seed, strokes, x, z);
      if (y <= sea + 2) continue; // underwater / surf
      const gx = (heightAt(spec, seed, strokes, x + step, z) - y) / step;
      const gz = (heightAt(spec, seed, strokes, x, z + step) - y) / step;
      if (Math.hypot(gx, gz) > MAX_SLOPE) continue;
      const vi = Math.min(TILE_VERTS - 1, Math.max(0, Math.round((z - oz) / step))) * TILE_VERTS
        + Math.min(TILE_VERTS - 1, Math.max(0, Math.round((x - ox) / step)));
      if (moisture[vi] < MIN_MOISTURE) continue;
      const temp = temperatureAt(spec, laws, y, Math.hypot(gx, gz));
      if (temp < MIN_TEMP || temp > MAX_TEMP) continue;
      // a second hash thins the stand — forests clump, not uniform
      if (hashf3(seed ^ 0x73aa, Math.round(x * 0.5), Math.round(z * 0.5), tile.level) > 0.62) continue;
      out.push({ x, z, y, scale: 0.7 + jx * 0.9, hue: jz });
    }
  }
  return out;
}
