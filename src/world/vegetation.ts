// ─────────────────────────────────────────────────────────────
// VEGETATION — deterministic scatter placement. Pure function of
// (spec, seed, laws, tile): same input → same plants, no stored
// geometry. Placement consults the same moisture/biome fields the
// renderer colors with, so plants land where the palette says.
// Species read the local biome code per spot: tropical lows get
// palms, alpine slopes conifers, arid cells dead wood and scrub,
// wet flats broadleaf crowns. Grass/shrub cover is a second,
// denser pass — the "ground cover" ring, not more trees.
// ─────────────────────────────────────────────────────────────

import type { WorldSpec, WorldLaws, SculptStroke } from '../core/worldmodel';
import { hashf3 } from '../core/prng';
import { temperatureAt } from './climate';
import { heightAt } from './terrain';
import { tileStep, tileOrigin, TILE_VERTS, type TileKey } from './tiles';

export interface TreeSpot { x: number; z: number; y: number; scale: number; hue: number }
export type VegSpecies = 'conifer' | 'broadleaf' | 'palm' | 'dead' | 'shrub' | 'grass';
export interface VegSpot extends TreeSpot { species: VegSpecies }

const MAX_SLOPE = 0.55;    // trees don't grow on cliffs
const MIN_MOISTURE = 0.28; // arid cells stay bare
const MAX_TEMP = 38, MIN_TEMP = -12;
const TREEABLE = new Set(['temperate', 'tropical', 'wetland', 'alpine']);
const TREE_SPECIES = new Set<VegSpecies>(['conifer', 'broadleaf', 'palm', 'dead']);

/** per-biome scatter multipliers — how much of each candidate cell
    actually takes. Desert still grows scrub, just no trees. */
const BIOME_DENSITY: Record<string, { trees: number; cover: number }> = {
  temperate: { trees: 1.0, cover: 1.0 },
  tropical: { trees: 1.6, cover: 1.35 },
  wetland: { trees: 1.1, cover: 1.2 },
  alpine: { trees: 0.6, cover: 0.45 },
  tundra: { trees: 0.25, cover: 0.5 },
  desert: { trees: 0.0, cover: 0.4 },
};

const SPECIAL_CODES: Record<number, string> = { 0: 'water', 1: 'rock', 2: 'snow', 3: 'beach' };

/** the declared-biome id under a world point inside this tile, or a
    special surface word ('water'|'rock'|'snow'|'beach') / null. */
function localBiome(biome: Uint8Array | undefined, ids: string[], vi: number): string | null {
  if (!biome) return null;
  const c = biome[vi];
  if (c >= 4) return ids[c - 4] ?? null;
  return SPECIAL_CODES[c] ?? null;
}

/** deterministic per-tile vegetation placement — trees on a coarse
    subgrid, grass/shrub cover on a finer one, both hashed for jitter
    and culled by slope + moisture + temp + local biome. `biome` is
    the tile's classify array; without it species falls back to the
    moisture-only split (the treeSpots-era rule). */
export function vegSpots(spec: WorldSpec, seed: number, laws: WorldLaws, strokes: SculptStroke[], tile: TileKey, moisture: Float32Array, biome?: Uint8Array): VegSpot[] {
  const ids = spec.biomes;
  let treeD = 0, coverD = 0, counted = 0;
  for (const b of ids) {
    const d = BIOME_DENSITY[b];
    if (d) { treeD += d.trees; coverD += d.cover; counted++; }
  }
  if (!counted) return [];
  treeD /= counted; coverD /= counted;
  const step = tileStep(tile.level);
  const [ox, oz] = tileOrigin(tile);
  const out: VegSpot[] = [];
  const sea = spec.water.ocean || spec.water.lakes > 0 ? spec.water.seaLevel : -Infinity;
  const vi = (x: number, z: number) =>
    Math.min(TILE_VERTS - 1, Math.max(0, Math.round((z - oz) / step))) * TILE_VERTS
    + Math.min(TILE_VERTS - 1, Math.max(0, Math.round((x - ox) / step)));
  const gates = (x: number, z: number, minMoist: number, maxSlope = MAX_SLOPE) => {
    const y = heightAt(spec, seed, strokes, x, z);
    if (y <= sea + 0.8) return null;                    // underwater / surf
    const gx = (heightAt(spec, seed, strokes, x + step, z) - y) / step;
    const gz = (heightAt(spec, seed, strokes, x, z + step) - y) / step;
    const slope = Math.hypot(gx, gz);
    if (slope > maxSlope) return null;
    const v = vi(x, z);
    if (moisture[v] < minMoist) return null;
    const lb = localBiome(biome, ids, v);
    if (lb === 'water' || lb === 'beach' || lb === 'rock' || lb === 'snow') return null;
    const temp = temperatureAt(spec, laws, y, slope);
    if (temp < MIN_TEMP || temp > MAX_TEMP) return null;
    return { y, slope, temp, lb, moist: moisture[v] };
  };

  // ── trees ──────────────────────────────────────────────
  const cold = ids.some((b) => /alpine|boreal|taiga|tundra/.test(b));
  const lush = ids.some((b) => /tropical|temperate|mediterranean/.test(b));
  if (treeD > 0 && ids.some((b) => TREEABLE.has(b))) {
    const n = Math.max(2, Math.floor(TILE_VERTS / 7)); // ~1 tree candidate per 7 verts
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const jx = hashf3(seed ^ 0x71ee, tile.x * 131 + i, tile.z * 131 + j, tile.level);
        const jz = hashf3(seed ^ 0x72ff, tile.x * 137 + i, tile.z * 137 + j, tile.level);
        const x = ox + (i + jx) * (TILE_VERTS / n) * step;
        const z = oz + (j + jz) * (TILE_VERTS / n) * step;
        const g = gates(x, z, MIN_MOISTURE);
        if (!g || g.y <= sea + 2) continue;
        // a second hash thins the stand — forests clump, not uniform;
        // biome density scales the keep rate
        const clump = hashf3(seed ^ 0x73aa, Math.round(x * 0.5), Math.round(z * 0.5), tile.level);
        if (clump > Math.min(0.96, 0.62 * treeD)) continue;
        // species — local biome first, the moisture split as fallback
        let species: VegSpecies;
        if (g.lb === 'tropical') species = g.y < sea + 90 && g.moist > 0.45 ? 'palm' : 'broadleaf';
        else if (g.lb === 'alpine' || g.lb === 'tundra') species = 'conifer';
        else if (g.lb === 'wetland') species = 'broadleaf';
        else if (g.temp < -4 && hashf3(seed ^ 0x77d5, tile.x * 97 + i, tile.z * 97 + j, tile.level) < 0.22) species = 'dead';
        else species = g.moist > (cold ? 0.72 : lush ? 0.38 : 0.55) ? 'broadleaf' : 'conifer';
        out.push({ x, z, y: g.y, scale: 0.7 + jx * 0.9, hue: jz, species });
      }
    }
  }

  // ── ground cover — grass tufts + shrubs, the near-field ring ──
  if (coverD > 0) {
    const n = Math.max(3, Math.floor(TILE_VERTS / 3.4)); // ~19 cells ≈ 360 candidates
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const jx = hashf3(seed ^ 0x51aa, tile.x * 149 + i, tile.z * 149 + j, tile.level);
        const jz = hashf3(seed ^ 0x52bb, tile.x * 151 + i, tile.z * 151 + j, tile.level);
        const x = ox + (i + jx) * (TILE_VERTS / n) * step;
        const z = oz + (j + jz) * (TILE_VERTS / n) * step;
        const g = gates(x, z, 0.14, 0.62);
        if (!g) continue;
        const roll = hashf3(seed ^ 0x53cc, Math.round(x * 1.7), Math.round(z * 1.7), tile.level);
        // lush biomes keep most candidates; arid biomes thin to scrub
        if (roll > Math.min(0.9, 0.42 * coverD)) continue;
        // dry or cold cells → shrubs; moist → grass
        const species: VegSpecies = (g.moist < 0.32 || g.temp < 0) ? 'shrub'
          : hashf3(seed ^ 0x54dd, Math.round(x * 1.3), Math.round(z * 1.3), tile.level) < 0.78 ? 'grass' : 'shrub';
        out.push({ x, z, y: g.y, scale: 0.55 + jx * 0.75, hue: jz, species });
      }
    }
  }
  return out;
}

/** deterministic per-tile tree placement — the S-era signature kept
    for callers that only want the tree layer. Same input → same
    trees; a world with no treeable biome still scatters none. */
export function treeSpots(spec: WorldSpec, seed: number, laws: WorldLaws, strokes: SculptStroke[], tile: TileKey, moisture: Float32Array): TreeSpot[] {
  if (!spec.biomes.some((b) => TREEABLE.has(b))) return [];
  return vegSpots(spec, seed, laws, strokes, tile, moisture)
    .filter((s) => TREE_SPECIES.has(s.species))
    .map(({ x, z, y, scale, hue }) => ({ x, z, y, scale, hue }));
}
