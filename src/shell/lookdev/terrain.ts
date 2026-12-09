// TERRAIN — the real San Juan summits. USGS NED 1/3″ elevation
// (public domain) in terrarium PNG tiles, stitched into one
// heightfield, displaced into a mesh, vertex-colored rock/snow by
// slope+elevation+noise, aerial-perspective patched. Parts below
// the cloud-sea top sink out of sight; a rim skirt guarantees the
// mesh edge never stands in air.

import type { THREE } from '../../space/render';
import type { AerialHandle } from './aerial';

interface Manifest { z: number; x0: number; y0: number; cols: number; rows: number; tilePx: number; files: string[] }

const noise2 = (() => {
  let s = 4242;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const g = new Float32Array(256);
  for (let i = 0; i < 256; i++) g[i] = rnd();
  const at = (x: number, y: number) => g[((x * 73 + y * 149) & 255) | 0]!;
  const f = (x: number, y: number) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    return at(xi, yi) * (1 - u) * (1 - v) + at(xi + 1, yi) * u * (1 - v) + at(xi, yi + 1) * (1 - u) * v + at(xi + 1, yi + 1) * u * v;
  };
  return (x: number, y: number, oct = 4) => {
    let a = 0, amp = 1, fr = 1, n = 0;
    for (let i = 0; i < oct; i++) { a += amp * f(x * fr, y * fr); n += amp; amp *= 0.5; fr *= 2.1; }
    return a / n;
  };
})();

async function decodeTiles(): Promise<{ field: Float32Array; w: number; h: number } | null> {
  try {
    const man = await (await fetch('/lookdev/terrain/manifest.json')).json() as Manifest;
    const P = man.tilePx, W = man.cols * P, H = man.rows * P;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    const imgs = await Promise.all(man.files.map(async (f, i) => {
      const img = new Image();
      img.src = `/lookdev/terrain/${f}`;
      await img.decode();
      return { img, i };
    }));
    for (const { img, i } of imgs) g.drawImage(img, (i % man.cols) * P, Math.floor(i / man.cols) * P);
    const px = g.getImageData(0, 0, W, H).data;
    const field = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++)
      field[i] = px[i * 4]! * 256 + px[i * 4 + 1]! + px[i * 4 + 2]! / 256 - 32768;
    return { field, w: W, h: H };
  } catch {
    return null; // procedural fallback happens in the caller
  }
}

export interface TerrainHandle { mesh: InstanceType<THREE['Mesh']>; dispose(): void }

export async function createTerrain(T: THREE, aerial: AerialHandle, opts: {
  stride?: number;            // downsample step in source px
  cx?: number; cz?: number;   // world center (m)
  elevOffset?: number;        // worldY = elev * vScale + elevOffset
  vScale?: number;            // vertical exaggeration
  yaw?: number;               // radians about Y
} = {}): Promise<TerrainHandle> {
  const stride = opts.stride ?? 4;
  const data = await decodeTiles();

  let field: Float32Array, W: number, H: number, mPerPxX: number, mPerPxY: number;
  if (data) {
    field = data.field; W = data.w; H = data.h;
    // z13 at lat ~38°: ~15.1 m/px in longitude, ~11.7 m/px in latitude
    mPerPxX = 15.1; mPerPxY = 11.7;
  } else {
    // procedural ridge fallback — two summits, erosion-flavored fbm
    W = 512; H = 384; mPerPxX = 24; mPerPxY = 24;
    field = new Float32Array(W * H);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const x = (i - W / 2) / W * 2, y = (j - H / 2) / H * 2;
      const ridge = 1 - Math.abs(noise2(x * 2.2 + 9, y * 3.1 - 4, 5) * 2 - 1); // ridged fbm
      const broad = noise2(x * 0.9 + 31, y * 0.7 + 17, 3);
      field[j * W + i] = 2050 + broad * 700 + Math.pow(ridge, 1.6) * 1500;
    }
  }

  const gw = Math.floor(W / stride), gh = Math.floor(H / stride);
  const geo = new T.PlaneGeometry(1, 1, gw - 1, gh - 1);
  geo.rotateX(-Math.PI / 2); // +X stays east, plane z = field row (south+)
  const pos = geo.attributes.position!;
  const colors = new Float32Array(pos.count * 3);
  const off = opts.elevOffset ?? -2540;
  const vs = opts.vScale ?? 1.0;
  const sx = W * mPerPxX, sz = H * mPerPxY;

  // palette (linear-ish hand-tuned): warm dawn rock, talus, snow
  const rockA = new T.Color(0x4b4a4c), rockB = new T.Color(0x6e6259);
  const talus = new T.Color(0x7a7066), snow = new T.Color(0.94, 0.93, 0.95);

  const el = (i: number, j: number) => field[Math.min(H - 1, Math.max(0, j)) * W + Math.min(W - 1, Math.max(0, i))]!;

  for (let vi = 0; vi < pos.count; vi++) {
    const i = vi % gw, j = Math.floor(vi / gw);
    const e = el(i * stride, j * stride) ?? 0;
    let y = e * vs + off;
    // rim skirt — the outer 7% of the mesh plunges under the cloud
    // sea so the field's edge never stands in air
    const rim = Math.min(i, gw - 1 - i, j, gh - 1 - j) / (gw * 0.07);
    if (rim < 1) y -= (1 - rim) * (1 - rim) * 900;
    pos.setXYZ(vi, (i / (gw - 1) - 0.5) * sx, y, (j / (gh - 1) - 0.5) * sz);

    // slope from local gradient (in elevation units / m)
    const ex = (el((i + 1) * stride, j * stride) - el((i - 1) * stride, j * stride)) * vs;
    const ez = (el(i * stride, (j + 1) * stride) - el(i * stride, (j - 1) * stride)) * vs;
    const slope = Math.sqrt(ex * ex / (mPerPxX * stride * 2) ** 2 + ez * ez / (mPerPxY * stride * 2) ** 2);

    // snow: altitude + slope + noisy snowline (~3200 m real ⇒ +660 rel)
    const snowLine = 660 + noise2(i * 0.06, j * 0.06, 3) * 260;
    const snowy = Math.min(1, Math.max(0,
      (y - snowLine) / 160 * 0.9 + (0.62 - slope) * 1.15));
    const n = noise2(i * 0.15, j * 0.15, 4);
    const rockMix = rockA.clone().lerp(rockB, n);
    if (slope < 0.35 && y < snowLine + 120) rockMix.lerp(talus, 0.55 * (1 - slope / 0.35));
    const c = rockMix.lerp(snow, Math.min(1, Math.max(0, snowy + n * 0.16 - 0.08)));
    // under the cloud sea — read as depth, not a lit surface
    if (y < -120) c.multiplyScalar(0.55);
    colors[vi * 3] = c.r; colors[vi * 3 + 1] = c.g; colors[vi * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new T.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const mat = new T.MeshStandardMaterial({
    vertexColors: true, roughness: 0.93, metalness: 0.0,
  });
  aerial.apply(mat);
  const mesh = new T.Mesh(geo, mat);
  mesh.position.set(opts.cx ?? 12000, 0, opts.cz ?? 300);
  mesh.rotation.y = opts.yaw ?? 0.30;
  mesh.frustumCulled = false;
  return { mesh, dispose() { geo.dispose(); mat.dispose(); } };
}
