// Accuracy harness — orthographic silhouette masks, IoU, dimension error.
// Deterministic software rasterizer: no WebGL, no DOM, runs in node.
// Geometry comes from the SAME makeMesh the live renderer uses, so the
// masks measure what the user actually sees, not a parallel truth.
import type { Part, SceneNode } from '../space/scene';
import { geometryOf, three } from '../space/render';

type T3Module = Awaited<ReturnType<typeof three>>;

export type View = 'side' | 'front' | 'top';
// u/v axes per view (u right, v up in the mask)
const AXES: Record<View, [number, number]> = { side: [0, 1], front: [2, 1], top: [0, 2] };

export interface Mask {
  w: number; h: number;
  px: Uint8Array;                    // row-major; 1 = covered
  frame: [number, number, number, number]; // [minU, maxU, minV, maxV] meters
}

/** Flat world-space triangle soup for a set of scene nodes. */
export function worldTriangles(T: T3Module, nodes: SceneNode[]): Float32Array {
  const out: number[] = [];
  const nm = new T.Matrix4(), pm = new T.Matrix4(), m = new T.Matrix4();
  const q = new T.Quaternion(), e = new T.Euler(), s = new T.Vector3(), p = new T.Vector3();
  const v = new T.Vector3();
  for (const n of nodes) {
    e.set(0, n.rotationY ?? 0, 0); q.setFromEuler(e);
    s.set(n.scale * n.widthScale, n.scale * n.heightScale, n.scale * (n.depthScale ?? 1));
    nm.compose(p.set(...n.position), q, s);
    for (const part of n.parts) {
      // same local transform makeMesh applies — offset, euler, and the
      // size-driven scales for sphere/cylinder/ring
      const g = geometryOf(T, part as Part);
      const e2 = new T.Euler(...(part.rotate ?? [0, 0, 0]));
      const q2 = new T.Quaternion().setFromEuler(e2);
      const s2 = new T.Vector3(1, 1, 1);
      if (part.size && part.shape === 'sphere') s2.set(1, part.size[1] / part.size[0], part.size[2] / part.size[0]);
      else if (part.size && (part.shape === 'cylinder' || part.shape === 'ring')) s2.z = part.size[2] / part.size[0];
      pm.compose(p.set(...(part.offset ?? [0, 0, 0])), q2, s2);
      m.multiplyMatrices(nm, pm);
      const pos = g.getAttribute('position');
      const idx = g.index;
      const tri = (i: number) => {
        v.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(m);
        out.push(v.x, v.y, v.z);
      };
      const count = idx ? idx.count : pos.count;
      for (let i = 0; i < count; i += 3) { tri(i); tri(i + 1); tri(i + 2); }
    }
  }
  return new Float32Array(out);
}

function boundsOf(tris: Float32Array, view: View): [number, number, number, number] {
  const [au, av] = AXES[view];
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  for (let i = 0; i < tris.length; i += 3) {
    const u = tris[i + au], w = tris[i + av];
    if (u < minU) minU = u; if (u > maxU) maxU = u;
    if (w < minV) minV = w; if (w > maxV) maxV = w;
  }
  return [minU, maxU, minV, maxV];
}

/** Fill one triangle (2D) into the mask. Half-space rasterization. */
function fillTri(px: Uint8Array, w: number, h: number,
  frame: [number, number, number, number],
  a: [number, number], b: [number, number], c: [number, number]) {
  const [minU, maxU, minV, maxV] = frame;
  const su = w / (maxU - minU), sv = h / (maxV - minV);
  const toPx = (u: number, v: number): [number, number] => [(u - minU) * su, (v - minV) * sv];
  const pa = toPx(...a), pb = toPx(...b), pc = toPx(...c);
  const x0 = Math.max(0, Math.floor(Math.min(pa[0], pb[0], pc[0])));
  const x1 = Math.min(w - 1, Math.ceil(Math.max(pa[0], pb[0], pc[0])));
  const y0 = Math.max(0, Math.floor(Math.min(pa[1], pb[1], pc[1])));
  const y1 = Math.min(h - 1, Math.ceil(Math.max(pa[1], pb[1], pc[1])));
  const edge = (p: [number, number], q: [number, number], x: number, y: number) =>
    (x - p[0]) * (q[1] - p[1]) - (y - p[1]) * (q[0] - p[0]);
  const area = edge(pa, pb, pc[0], pc[1]);
  if (area === 0) return;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const d0 = edge(pa, pb, x + 0.5, y + 0.5), d1 = edge(pb, pc, x + 0.5, y + 0.5), d2 = edge(pc, pa, x + 0.5, y + 0.5);
    if ((d0 >= 0 && d1 >= 0 && d2 >= 0) || (d0 <= 0 && d1 <= 0 && d2 <= 0)) px[y * w + x] = 1;
  }
}

/** Orthographic silhouette of a world-space triangle soup (x,y,z ×3/vertex). */
export function trisMask(tris: Float32Array, view: View, res = 256,
  frame?: [number, number, number, number],
  axes?: [number, number]): Mask {
  const [au, av] = axes ?? AXES[view];
  const f = frame ?? (() => {
    const [a, b, c, d] = boundsOf(tris, view), pad = Math.max(b - a, d - c) * 0.03 + 1e-6;
    return [a - pad, b + pad, c - pad, d + pad] as [number, number, number, number];
  })();
  const px = new Uint8Array(res * res);
  for (let i = 0; i < tris.length; i += 9)
    fillTri(px, res, res, f, [tris[i + au], tris[i + av]], [tris[i + 3 + au], tris[i + 3 + av]], [tris[i + 6 + au], tris[i + 6 + av]]);
  return { w: res, h: res, px, frame: f };
}

/** Orthographic silhouette of scene nodes, in a shared meter frame. */
export function orthoMask(T: T3Module, nodes: SceneNode[], view: View, res = 256,
  frame?: [number, number, number, number]): Mask {
  return trisMask(worldTriangles(T, nodes), view, res, frame);
}

/** Rasterize an outline polygon (u,v points in meters) into a frame.
    Even-odd scanline fill — correct for arbitrary simple polygons,
    including concave notches (a fan fill overpaints them). */
export function polyMask(poly: [number, number][], res: number,
  frame: [number, number, number, number]): Mask {
  const px = new Uint8Array(res * res);
  const [minU, maxU, minV, maxV] = frame;
  const su = res / (maxU - minU), sv = res / (maxV - minV);
  const n = poly.length;
  const xs: number[] = [];
  for (let y = 0; y < res; y++) {
    const vy = minV + (y + 0.5) / sv;
    xs.length = 0;
    for (let i = 0; i < n; i++) {
      const a = poly[i], b = poly[(i + 1) % n];
      if ((a[1] <= vy && b[1] > vy) || (b[1] <= vy && a[1] > vy))
        xs.push(a[0] + ((vy - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
    }
    xs.sort((p, q) => p - q);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const xa = Math.max(0, Math.ceil((xs[i] - minU) * su - 0.5));
      const xb = Math.min(res - 1, Math.floor((xs[i + 1] - minU) * su - 0.5));
      for (let x = xa; x <= xb; x++) px[y * res + x] = 1;
    }
  }
  return { w: res, h: res, px, frame };
}

/** Intersection over union. Masks must share frame and resolution. */
export function iou(a: Mask, b: Mask): number {
  if (a.w !== b.w || a.h !== b.h) throw new Error('mask size mismatch');
  let inter = 0, union = 0;
  for (let i = 0; i < a.px.length; i++) {
    if (a.px[i] && b.px[i]) inter++;
    if (a.px[i] || b.px[i]) union++;
  }
  return union ? inter / union : 0;
}

/** Measured silhouette span in meters (occupied bbox). NaN when empty. */
export function measuredSize(m: Mask): [number, number] {
  let x0 = m.w, x1 = -1, y0 = m.h, y1 = -1;
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
    if (!m.px[y * m.w + x]) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return [NaN, NaN];
  const [minU, maxU, minV, maxV] = m.frame;
  return [(x1 - x0 + 1) / m.w * (maxU - minU), (y1 - y0 + 1) / m.h * (maxV - minV)];
}

/** Fraction of pixels covered — sanity check for empty/near-empty masks. */
export function coverage(m: Mask): number {
  let n = 0; for (const p of m.px) n += p;
  return n / m.px.length;
}
