// General shape vocabulary — parametric generators over triangle meshes.
// Every generator takes parameters only (no entity names), returns a
// closed manifold TriMesh in meters, x = length, y = up, z = width.
// Meshes feed mask.ts's trisMask for silhouette measurement and, later,
// the live renderer through a Part adapter.

export interface TriMesh { pos: Float32Array; idx: Uint32Array }

const mesh = (verts: number[], tris: number[]): TriMesh =>
  ({ pos: new Float32Array(verts), idx: new Uint32Array(tris) });

/** Concatenate meshes (no welding — manifold check is per-mesh anyway). */
export function combine(...ms: TriMesh[]): TriMesh {
  let nv = 0, ni = 0;
  for (const m of ms) { nv += m.pos.length; ni += m.idx.length; }
  const pos = new Float32Array(nv), idx = new Uint32Array(ni);
  let vo = 0, io = 0;
  for (const m of ms) {
    pos.set(m.pos, vo);
    for (let i = 0; i < m.idx.length; i++) idx[io + i] = m.idx[i] + vo / 3;
    vo += m.pos.length; io += m.idx.length;
  }
  return { pos, idx };
}

export function meshBounds(m: TriMesh): { min: [number, number, number]; max: [number, number, number] } {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.pos.length; i += 3)
    for (let a = 0; a < 3; a++) {
      if (m.pos[i + a] < min[a]) min[a] = m.pos[i + a];
      if (m.pos[i + a] > max[a]) max[a] = m.pos[i + a];
    }
  return { min, max };
}

/** Watertight check — every undirected edge shared by exactly 2 faces. */
export function isManifold(m: TriMesh): boolean {
  const edges = new Map<string, number>();
  for (let i = 0; i < m.idx.length; i += 3)
    for (let e = 0; e < 3; e++) {
      const a = m.idx[i + e], b = m.idx[i + (e + 1) % 3];
      const k = a < b ? `${a},${b}` : `${b},${a}`;
      edges.set(k, (edges.get(k) ?? 0) + 1);
    }
  for (const n of edges.values()) if (n !== 2) return false;
  return true;
}

/** Ear-clip triangulation of a simple 2D polygon (CCW), concave-safe. */
export function earClip(poly: [number, number][]): number[] {
  const n = poly.length;
  const idx: number[] = [];
  let area = 0;
  for (let i = 0; i < n; i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % n];
    area += ax * by - bx * ay;
  }
  const ring = [...Array(n).keys()];
  if (area < 0) ring.reverse();
  const cross = (o: number[], a: number[], b: number[]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  let guard = n * n * 4;
  while (ring.length > 3 && guard-- > 0) {
    let clipped = false;
    for (let i = 0; i < ring.length; i++) {
      const i0 = ring[(i + ring.length - 1) % ring.length], i1 = ring[i], i2 = ring[(i + 1) % ring.length];
      const a = poly[i0], b = poly[i1], c = poly[i2];
      if (cross(a, b, c) <= 1e-12) continue;
      let blocked = false;
      for (const j of ring) {
        if (j === i0 || j === i1 || j === i2) continue;
        const p = poly[j];
        if (cross(a, b, p) >= -1e-12 && cross(b, c, p) >= -1e-12 && cross(c, a, p) >= -1e-12) { blocked = true; break; }
      }
      if (blocked) continue;
      idx.push(i0, i1, i2);
      ring.splice(i, 1);
      clipped = true;
      break;
    }
    if (!clipped) break; // degenerate polygon — emit what we have
  }
  if (ring.length === 3) idx.push(ring[0], ring[1], ring[2]);
  return idx;
}

function superellipsePt(a: number, b: number, n: number, t: number): [number, number] {
  const c = Math.cos(t), s = Math.sin(t);
  return [a * Math.sign(c) * Math.abs(c) ** (2 / n), b * Math.sign(s) * Math.abs(s) ** (2 / n)];
}

/**
 * 1. loftBody — sections along x driven by a height envelope (side view:
 * top/bottom y per station, meters) and a width envelope (top view:
 * half-width z per station, meters). Cross-section is a superellipse
 * with exponent crossExp (2 = ellipse, 2.5 = rounded-rect default).
 * Envelopes are absolute meters at `stations` samples along `length`.
 */
export function loftBody(opts: {
  top: number[]; bot: number[]; halfW: number[];
  length: number; crossExp?: number; ringPts?: number;
}): TriMesh {
  const n = opts.crossExp ?? 2.5, R = opts.ringPts ?? 16;
  const S = Math.min(opts.top.length, opts.bot.length, opts.halfW.length);
  const L = opts.length, verts: number[] = [], tris: number[] = [];
  const ringOf = (i: number): number => {
    const base = verts.length / 3;
    const x = S > 1 ? i * L / (S - 1) : 0;
    const yT = opts.top[i], yB = opts.bot[i], hz = opts.halfW[i];
    const yc = (yT + yB) / 2, hy = Math.max(1e-4, (yT - yB) / 2);
    for (let k = 0; k < R; k++) {
      const [z, dy] = superellipsePt(Math.max(1e-4, hz), hy, n, k * 2 * Math.PI / R);
      verts.push(x, yc + dy, z);
    }
    return base;
  };
  const rings: number[] = [];
  for (let i = 0; i < S; i++) rings.push(ringOf(i));
  for (let i = 0; i < S - 1; i++)
    for (let k = 0; k < R; k++) {
      const a = rings[i] + k, b = rings[i] + (k + 1) % R;
      const c = rings[i + 1] + k, d = rings[i + 1] + (k + 1) % R;
      tris.push(a, c, b, b, c, d);
    }
  // end caps — fan to a center vertex
  for (const [ring, flip] of [[rings[0], true], [rings[S - 1], false]] as const) {
    const c = verts.length / 3;
    let cx = 0, cy = 0, cz = 0;
    for (let k = 0; k < R; k++) { cx += verts[(ring + k) * 3]; cy += verts[(ring + k) * 3 + 1]; cz += verts[(ring + k) * 3 + 2]; }
    verts.push(cx / R, cy / R, cz / R);
    for (let k = 0; k < R; k++)
      if (flip) tris.push(c, ring + (k + 1) % R, ring + k);
      else tris.push(c, ring + k, ring + (k + 1) % R);
  }
  return mesh(verts, tris);
}

/** 2. lathe — body of revolution around the x axis at height `y`.
    radii: per-station radius in meters along `length`. */
export function lathe(opts: { radii: number[]; length: number; y?: number; ringPts?: number }): TriMesh {
  const R = opts.ringPts ?? 20, S = opts.radii.length, L = opts.length, yc = opts.y ?? 0;
  const verts: number[] = [], tris: number[] = [];
  for (let i = 0; i < S; i++) {
    const x = S > 1 ? i * L / (S - 1) : 0, r = Math.max(1e-4, opts.radii[i]);
    for (let k = 0; k < R; k++) {
      const t = k * 2 * Math.PI / R;
      verts.push(x, yc + r * Math.sin(t), r * Math.cos(t));
    }
  }
  for (let i = 0; i < S - 1; i++)
    for (let k = 0; k < R; k++) {
      const a = i * R + k, b = i * R + (k + 1) % R, c = (i + 1) * R + k, d = (i + 1) * R + (k + 1) % R;
      tris.push(a, c, b, b, c, d);
    }
  for (const [ring, flip] of [[0, true], [(S - 1) * R, false]] as const) {
    const c = verts.length / 3, x = ring === 0 ? 0 : L;
    verts.push(x, yc, 0);
    for (let k = 0; k < R; k++)
      if (flip) tris.push(c, ring + (k + 1) % R, ring + k);
      else tris.push(c, ring + k, ring + (k + 1) % R);
  }
  return mesh(verts, tris);
}

/**
 * 3. planformWing — a wing or tailplane outline (x,z planform polygon in
 * meters) extruded symmetric ±thickness/2 in y, seated at height y with
 * optional dihedral (upward slope along span, radians — applies away
 * from the polygon's z centroid).
 */
export function planformWing(opts: {
  polygon: [number, number][]; thickness: number; y?: number; dihedral?: number;
}): TriMesh {
  const t = opts.thickness / 2, y0 = opts.y ?? 0, dih = opts.dihedral ?? 0;
  let zc = 0;
  for (const [, z] of opts.polygon) zc += z;
  zc /= opts.polygon.length;
  const lift = (z: number) => y0 + Math.tan(dih) * Math.abs(z - zc);
  const n = opts.polygon.length, verts: number[] = [], tris: number[] = [];
  for (const [x, z] of opts.polygon) verts.push(x, lift(z) - t, z);
  for (const [x, z] of opts.polygon) verts.push(x, lift(z) + t, z);
  const top = earClip(opts.polygon);
  for (let i = 0; i < top.length; i += 3) {
    tris.push(n + top[i], n + top[i + 1], n + top[i + 2]);       // top face
    tris.push(top[i + 2], top[i + 1], top[i]);                    // bottom (flipped)
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    tris.push(i, j, n + i, j, n + j, n + i);                      // side walls
  }
  return mesh(verts, tris);
}

/**
 * 4. taperedTower — loft a regular polygonal section (legCount sides)
 * up the y axis, half-width following widthEnv (meters at `stations`
 * height fractions). Platforms: thin square slabs at the given heights,
 * spanning the local envelope width + 8%.
 */
export function taperedTower(opts: {
  halfW: number[]; height: number; legCount?: number; platforms?: number[]; platformThk?: number;
  /** base opening: below arch.height the section is replaced by
      legCount corner columns whose inner gap measures arch.width */
  arch?: { height: number; width: number };
}): TriMesh {
  const sides = Math.max(3, opts.legCount ?? 4);
  const S = opts.halfW.length, H = opts.height;
  // circumradius for a flat-faced section whose PROJECTED half-width is
  // exactly hw — otherwise a square reads ~29% narrow in silhouette
  const circum = (hw: number) => Math.max(1e-4, hw) / Math.cos(Math.PI / sides);
  const hwAt = (f: number) => {
    const fi = Math.min(S - 1 - 1e-9, Math.max(0, f * (S - 1)));
    const i0 = Math.floor(fi);
    return opts.halfW[i0] + (opts.halfW[i0 + 1] - opts.halfW[i0]) * (fi - i0);
  };
  const arch = opts.arch && opts.arch.height > 0 && opts.arch.width > 0
    ? { height: Math.min(opts.arch.height, H * 0.9), width: Math.min(opts.arch.width, hwAt(0) * 1.8) }
    : null;
  const yBase = arch ? arch.height : 0;
  const verts: number[] = [], tris: number[] = [];
  for (let i = 0; i < S; i++) {
    const f = S > 1 ? i / (S - 1) : 0;
    const y = yBase + f * (H - yBase), r = circum(hwAt(y / H));
    for (let k = 0; k < sides; k++) {
      const t = k * 2 * Math.PI / sides + Math.PI / sides;
      verts.push(r * Math.cos(t), y, r * Math.sin(t));
    }
  }
  for (let i = 0; i < S - 1; i++)
    for (let k = 0; k < sides; k++) {
      const a = i * sides + k, b = i * sides + (k + 1) % sides, c = (i + 1) * sides + k, d = (i + 1) * sides + (k + 1) % sides;
      tris.push(a, b, c, b, d, c);
    }
  const cap = (ring: number, down: boolean) => {
    const c = verts.length / 3;
    let cx = 0, cy = 0, cz = 0;
    for (let k = 0; k < sides; k++) { cx += verts[(ring + k) * 3]; cy += verts[(ring + k) * 3 + 1]; cz += verts[(ring + k) * 3 + 2]; }
    verts.push(cx / sides, cy / sides, cz / sides);
    for (let k = 0; k < sides; k++)
      if (down) tris.push(c, ring + k, ring + (k + 1) % sides);
      else tris.push(c, ring + (k + 1) % sides, ring + k);
  };
  cap(0, true); cap((S - 1) * sides, false);
  const body = mesh(verts, tris);
  const legs: TriMesh[] = [];
  if (arch) {
    // corner columns sized so the projected opening equals arch.width:
    // outer edge at the base envelope, inner gap = arch.width
    const hw0 = Math.max(1e-4, opts.halfW[0]);
    const s = Math.max(1e-3, (hw0 - arch.width / 2) / 2);
    const r0 = circum(hw0);
    for (let k = 0; k < sides; k++) {
      const t = k * 2 * Math.PI / sides + Math.PI / sides;
      const cx = (Math.max(0, r0 * Math.abs(Math.cos(t)) - s)) * Math.sign(Math.cos(t));
      const cz = (Math.max(0, r0 * Math.abs(Math.sin(t)) - s)) * Math.sign(Math.sin(t));
      legs.push(boxMesh(2 * s, yBase, 2 * s, [cx, yBase / 2, cz]));
    }
  }
  const slabs = (opts.platforms ?? []).map((py) => {
    const f = Math.min(1, Math.max(0, py / H));
    const fi = f * (S - 1), i0 = Math.floor(fi);
    const hw = (opts.halfW[i0] + (opts.halfW[Math.min(S - 1, i0 + 1)] - opts.halfW[i0]) * (fi - i0)) * 1.08;
    const th = opts.platformThk ?? H * 0.006;
    return boxMesh(hw * 2, th, hw * 2, [0, py, 0]);
  });
  return combine(body, ...legs, ...slabs);
}

/** axis-aligned box, cx full size, centered at `at` */
export function boxMesh(sx: number, sy: number, sz: number, at: [number, number, number]): TriMesh {
  const [hx, hy, hz] = [sx / 2, sy / 2, sz / 2];
  const v = [
    -hx, -hy, -hz, hx, -hy, -hz, hx, hy, -hz, -hx, hy, -hz,
    -hx, -hy, hz, hx, -hy, hz, hx, hy, hz, -hx, hy, hz,
  ].map((c, i) => c + at[i % 3]);
  return mesh(v, [
    0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7,   // -z +z faces
    0, 1, 5, 0, 5, 4, 2, 3, 7, 2, 7, 6,   // -y +y faces
    0, 4, 7, 0, 7, 3, 1, 2, 6, 1, 6, 5,   // -x +x faces
  ]);
}

/**
 * 5. wheelInstances — cylinder + hub + optional spokes, instanced at
 * positions (meters). Axis along z (wheels roll along x).
 */
export function wheelInstances(opts: {
  positions: [number, number, number][];
  radius: number; width: number; spokeCount?: number; ringPts?: number;
}): TriMesh {
  const R = opts.ringPts ?? 16, r = opts.radius, w = opts.width;
  const one: TriMesh[] = [];
  // tire cylinder along z
  const verts: number[] = [], tris: number[] = [];
  for (const z of [-w / 2, w / 2])
    for (let k = 0; k < R; k++) {
      const t = k * 2 * Math.PI / R;
      verts.push(r * Math.cos(t), r * Math.sin(t), z);
    }
  for (let k = 0; k < R; k++) {
    const a = k, b = (k + 1) % R, c = R + k, d = R + (k + 1) % R;
    tris.push(a, c, b, b, c, d);
  }
  for (const [ring, flip] of [[0, true], [R, false]] as const) {
    const c = verts.length / 3;
    verts.push(0, 0, ring === 0 ? -w / 2 : w / 2);
    for (let k = 0; k < R; k++)
      if (flip) tris.push(c, ring + (k + 1) % R, ring + k);
      else tris.push(c, ring + k, ring + (k + 1) % R);
  }
  one.push(mesh(verts, tris));
  // hub disc
  one.push(discMesh(r * 0.55, w * 1.02, R));
  // spokes — thin boxes in the wheel plane
  const spokes = opts.spokeCount ?? 0;
  for (let s = 0; s < spokes; s++) {
    const t = s * Math.PI / spokes;
    const sp = boxMesh(r * 1.7, r * 0.14, w * 0.7, [0, 0, 0]);
    // rotate about z
    for (let i = 0; i < sp.pos.length; i += 3) {
      const x = sp.pos[i], y = sp.pos[i + 1];
      sp.pos[i] = x * Math.cos(t) - y * Math.sin(t);
      sp.pos[i + 1] = x * Math.sin(t) + y * Math.cos(t);
    }
    one.push(sp);
  }
  const proto = combine(...one);
  return combine(...opts.positions.map((p) => translate(proto, p)));
}

function discMesh(r: number, w: number, R: number): TriMesh {
  const verts: number[] = [], tris: number[] = [];
  for (const z of [-w / 2, w / 2])
    for (let k = 0; k < R; k++) {
      const t = k * 2 * Math.PI / R;
      verts.push(r * Math.cos(t), r * Math.sin(t), z);
    }
  for (let k = 0; k < R; k++) {
    const a = k, b = (k + 1) % R, c = R + k, d = R + (k + 1) % R;
    tris.push(a, c, b, b, c, d);
  }
  for (const [ring, flip] of [[0, true], [R, false]] as const) {
    const c = verts.length / 3;
    verts.push(0, 0, ring === 0 ? -w / 2 : w / 2);
    for (let k = 0; k < R; k++)
      if (flip) tris.push(c, ring + (k + 1) % R, ring + k);
      else tris.push(c, ring + k, ring + (k + 1) % R);
  }
  return mesh(verts, tris);
}

/** Expand an indexed mesh to flat triangle soup (9 floats/tri) for trisMask. */
export function soup(m: TriMesh): Float32Array {
  const out = new Float32Array(m.idx.length * 3);
  for (let i = 0; i < m.idx.length; i++) {
    const v = m.idx[i] * 3;
    out[i * 3] = m.pos[v]; out[i * 3 + 1] = m.pos[v + 1]; out[i * 3 + 2] = m.pos[v + 2];
  }
  return out;
}

export function translate(m: TriMesh, p: [number, number, number]): TriMesh {
  const pos = new Float32Array(m.pos);
  for (let i = 0; i < pos.length; i += 3) { pos[i] += p[0]; pos[i + 1] += p[1]; pos[i + 2] += p[2]; }
  return { pos, idx: m.idx };
}
