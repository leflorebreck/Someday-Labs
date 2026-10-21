// ─────────────────────────────────────────────────────────────
// ERODE — two honest approximations, applied to a sampled field
// (margin cells included so borders see their neighbors):
//   thermal  — talus relaxation: too-steep neighbors trade mass
//   hydraulic-lite — D8 downslope flow carves shallow channels
//              and deposits in basins. Real erosion is a global,
//              iterative process; this is the local approximation
//              the tile pass can afford — documented, not hidden.
// ─────────────────────────────────────────────────────────────

export interface Grid { data: Float32Array; size: number; margin: number }

const idx = (g: Grid, x: number, y: number) => y * g.size + x;

/** thermal erosion — relax slopes steeper than `talus` (meters per cell). */
export function thermalErode(g: Grid, talus: number, iterations = 2): void {
  const { data, size, margin } = g;
  const inner = size - margin * 2;
  for (let it = 0; it < iterations; it++) {
    for (let y = margin; y < margin + inner; y++) {
      for (let x = margin; x < margin + inner; x++) {
        const i = idx(g, x, y), h = data[i];
        // steepest neighbor
        let steepest = -1, drop = talus;
        for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,-1],[1,-1],[-1,1]]) {
          const d = h - data[idx(g, x + dx, y + dy)];
          if (d > drop) { drop = d; steepest = idx(g, x + dx, y + dy); }
        }
        if (steepest >= 0) {
          const move = drop * 0.25;
          data[i] -= move; data[steepest] += move;
        }
      }
    }
  }
}

/** hydraulic-lite — route each cell's water to its steepest lower
    neighbor, accumulate, then carve/deposit proportional to flow.
    Deterministic for a fixed field; margin routes off-tile. */
export function hydraulicLite(g: Grid, opts: { carve?: number; deposit?: number } = {}): Float32Array {
  const { data, size } = g;
  const { carve = 0.012, deposit = 0.02 } = opts;
  const flow = new Float32Array(size * size).fill(1); // every cell contributes rain
  // process in descending height order — water flows downhill only
  const order = new Uint32Array(size * size);
  for (let i = 0; i < order.length; i++) order[i] = i;
  const sorted = Array.from(order).sort((a, b) => data[b] - data[a]);
  for (const i of sorted) {
    const x = i % size, y = Math.floor(i / size);
    if (x === 0 || y === 0 || x === size - 1 || y === size - 1) continue;
    let lo = -1, drop = 0;
    for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,-1],[1,-1],[-1,1]]) {
      const j = i + dy * size + dx;
      const d = data[i] - data[j];
      if (d > drop) { drop = d; lo = j; }
    }
    if (lo >= 0) flow[lo] += flow[i];
  }
  // carve channels where flow concentrates; soften flats (deposition)
  const mean = size * size / Math.max(1, sorted.length);
  for (let i = 0; i < data.length; i++) {
    const f = flow[i];
    if (f > 24) data[i] -= Math.min(3, (f - 24) * carve);
    else if (f < mean * 4) data[i] += deposit * 0.5;
  }
  return flow;
}
