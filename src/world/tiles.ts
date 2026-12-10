// ─────────────────────────────────────────────────────────────
// TILES — the world as a streaming grid. A tile is TILE_VERTS²
// samples at level-scaled spacing; level 0 is the finest. LOD
// selection by camera distance; skirts hide LOD T-junctions.
// ─────────────────────────────────────────────────────────────

export const TILE_VERTS = 65;            // 64×64 quads per tile
export const TILE_BASE_STEP = 4;         // meters between verts at L0
export const TILE_BASE_METERS = (TILE_VERTS - 1) * TILE_BASE_STEP; // 256m

export interface TileKey { x: number; z: number; level: number }
export const tileId = (t: TileKey) => `${t.level}:${t.x}:${t.z}`;

export const tileStep = (level: number) => TILE_BASE_STEP * (1 << level);
export const tileMeters = (level: number) => TILE_BASE_METERS * (1 << level);

/** world-space origin (south-west corner) of a tile. */
export const tileOrigin = (t: TileKey): [number, number] =>
  [t.x * tileMeters(t.level), t.z * tileMeters(t.level)];

/** the ring of tiles around world (x,z) at a given level, radius in tiles. */
export function tilesAround(x: number, z: number, level: number, radius: number, bounds: number): TileKey[] {
  const m = tileMeters(level);
  const cx = Math.floor(x / m), cz = Math.floor(z / m);
  const lim = Math.floor(bounds / m);
  const out: TileKey[] = [];
  for (let dz = -radius; dz <= radius; dz++)
    for (let dx = -radius; dx <= radius; dx++) {
      const tx = cx + dx, tz = cz + dz;
      // world content is origin-centered — the grid must cover the
      // negative half too, not just one overshoot tile; a settlement
      // at x<0 otherwise stands at the edge of nothing
      if (tx >= -lim && tz >= -lim && tx <= lim && tz <= lim) out.push({ x: tx, z: tz, level });
    }
  return out;
}

/** LOD policy — near field fine, horizon coarse. */
export function lodForDistance(d: number): number {
  if (d < 350) return 0;
  if (d < 900) return 1;
  if (d < 2200) return 2;
  return 3;
}
