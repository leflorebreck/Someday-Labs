// I1 TERRAIN FETCH — downloads a grid of Terrarium-format elevation
// tiles covering the Mt. Sneffels region of the San Juan Mountains
// (Colorado) into public/lookdev/terrain/, plus a manifest the
// runtime uses to stitch them. Sources at this zoom are USGS NED
// 1/3 arc-second (~10 m) — public domain (USGS 3DEP family),
// served from the AWS open-data terrain-tiles bucket.
//
//   npx tsx scripts/i1-terrain-fetch.mts
//
// Manifest layout: grid is tiles x∈[x0,x0+cols), y∈[y0,y0+rows),
// north-up. Each tile is a 256×256 terrarium PNG:
//   elevation_m = R*256 + G + B/256 − 32768

import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const Z = 13;
// Mt. Sneffels (38.0038 N, −107.7923 W) sits near the middle of this
// grid; the range runs NW→SE, so a 5×4 window catches Sneffels plus
// the Dallas/Whitehouse summits to the east.
const X0 = 1643, Y0 = 3157, COLS = 5, ROWS = 4;

const OUT = join(process.cwd(), 'public/lookdev/terrain');
mkdirSync(OUT, { recursive: true });

const sources = new Set<string>();
let ok = 0, fail = 0;
for (let row = 0; row < ROWS; row++) {
  for (let col = 0; col < COLS; col++) {
    const x = X0 + col, y = Y0 + row;
    const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${x}/${y}.png`;
    const file = join(OUT, `${x}_${y}.png`);
    if (existsSync(file)) { ok++; continue; }
    const res = await fetch(url);
    if (!res.ok) { console.error(`✗ ${x}/${y} HTTP ${res.status}`); fail++; continue; }
    for (const [k, v] of res.headers) if (k.includes('imagery-sources')) sources.add(v);
    writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    ok++;
  }
}

const manifest = {
  z: Z, x0: X0, y0: Y0, cols: COLS, rows: ROWS,
  tilePx: 256,
  format: 'terrarium', // elev_m = R*256 + G + B/256 − 32768
  region: 'Mt. Sneffels / Dallas Divide, San Juan Mountains, Colorado',
  files: [...Array(ROWS)].flatMap((_, r) => [...Array(COLS)].map((_, c) => `${X0 + c}_${Y0 + r}.png`)),
};
writeFileSync(join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log(`tiles: ${ok} ok, ${fail} failed → ${OUT}`);
console.log(`upstream DEM sources: ${[...sources].join(', ') || '(see tile metadata)'}`);
process.exit(fail ? 1 : 0);
