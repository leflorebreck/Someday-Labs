// GLASS HOUSE — the first hero. A rectilinear pavilion cantilevered
// off a cliff pillar rising out of the cloud sea, glass face east
// toward the sunrise, warm interior light through it. Authored
// procedural build — at ~600 m what reads is silhouette, glass
// reflection and the lit interior.

import type { THREE } from '../../space/render';
import type { AerialHandle } from './aerial';
import { brushed } from './textures';

const nz = (() => {
  let s = 9021;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const g = new Float32Array(256); for (let i = 0; i < 256; i++) g[i] = rnd();
  const at = (x: number, y: number) => g[((x * 61 + y * 131) & 255) | 0]!;
  return (x: number, y: number) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    return at(xi, yi) * (1 - u) * (1 - v) + at(xi + 1, yi) * u * (1 - v) + at(xi, yi + 1) * (1 - u) * v + at(xi + 1, yi + 1) * u * v;
  };
})();

export interface HouseHandle { group: InstanceType<THREE['Group']>; dispose(): void }

export function createHouse(T: THREE, aerial: AerialHandle, opts: {
  pos?: [number, number, number];
  yaw?: number;
} = {}): HouseHandle {
  const g = new T.Group();
  const [px, py, pz] = opts.pos ?? [620, -58, -140];
  const disposables: { dispose(): void }[] = [];
  const track = <U extends { dispose(): void }>(x: U): U => (disposables.push(x), x);

  // ── cliff pillar — displaced column of rock out of the cloud sea ──
  const cliffH = 150;
  const cliffGeo = track(new T.CylinderGeometry(16, 32, cliffH, 22, 9));
  {
    const p = cliffGeo.attributes.position!;
    const col = new Float32Array(p.count * 3);
    const rock = new T.Color(0x91897f), dark = new T.Color(0x5e5a55);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const a = Math.atan2(z, x);
      const r = Math.hypot(x, z);
      const n = nz(a * 3.1, y * 0.05) * 0.5 + nz(a * 9 + 7, y * 0.15) * 0.5;
      const rr = r * (0.82 + n * 0.36);
      p.setX(i, Math.cos(a) * rr); p.setZ(i, Math.sin(a) * rr);
      const t = (y / cliffH + 0.5);
      const c = rock.clone().lerp(dark, Math.min(1, nz(a * 2, y * 0.03) * 0.5 + (1 - t) * 0.3));
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    cliffGeo.setAttribute('color', new T.BufferAttribute(col, 3));
    cliffGeo.computeVertexNormals();
  }
  const cliffMat = track(new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
  aerial.apply(cliffMat);
  const cliff = new T.Mesh(cliffGeo, cliffMat);
  cliff.position.set(px, py - cliffH / 2 - 3, pz);
  g.add(cliff);

  // ── the house ──
  const house = new T.Group();
  house.position.set(px, py, pz);
  house.rotation.y = opts.yaw ?? 0;
  house.scale.setScalar(2.2);                  // readable silhouette at ~230 m
  const LW = 21, LH = 4.4, LD = 9.5;          // long axis = X (east-west)

  const { map: brMap, rough: brRough, metal: brMetal } = brushed(T, 256, '#6b6e73');
  track(brMap); track(brRough); track(brMetal);
  const frame = track(new T.MeshStandardMaterial({
    map: brMap, roughnessMap: brRough, metalnessMap: brMetal,
    color: 0x585c63, metalness: 0.95, roughness: 0.9, envMapIntensity: 1.3,
  }));
  aerial.apply(frame);
  const slab = track(new T.MeshStandardMaterial({ color: 0x9d968c, roughness: 0.85 }));
  aerial.apply(slab);

  // floor slab — cantilevers ~7 m east of the cliff crown
  const floor = new T.Mesh(track(new T.BoxGeometry(LW, 0.55, LD)), slab);
  floor.position.set(2.5, 0.28, 0);
  floor.castShadow = floor.receiveShadow = true;
  house.add(floor);
  // cantilever fins under the overhang
  for (const zz of [-3.4, 0, 3.4]) {
    const fin = new T.Mesh(track(new T.BoxGeometry(9, 0.5, 0.3)), frame);
    fin.position.set(6.5, -0.15, zz);
    house.add(fin);
  }
  // roof slab
  const roof = new T.Mesh(track(new T.BoxGeometry(LW + 1.2, 0.45, LD + 1.2)), slab);
  roof.position.set(2.5, LH + 0.5, 0);
  roof.castShadow = true;
  house.add(roof);

  // glass walls — east face + both ends, floor-to-roof
  const glass = track(new T.MeshPhysicalMaterial({
    color: 0xcfe0ea, transparent: true, opacity: 0.14,
    roughness: 0.03, metalness: 0.0, envMapIntensity: 1.7,
    side: T.DoubleSide, depthWrite: false, clearcoat: 0.7,
  }));
  aerial.apply(glass);
  const mk = (w: number, h: number, x: number, y: number, z: number, ry = 0) => {
    const m = new T.Mesh(track(new T.PlaneGeometry(w, h)), glass);
    m.position.set(x, y, z); m.rotation.y = ry;
    house.add(m); return m;
  };
  mk(LW, LH, 2.5, LH / 2 + 0.55, LD / 2);                    // south face
  mk(LW, LH, 2.5, LH / 2 + 0.55, -LD / 2);                   // north face
  mk(LD, LH, 2.5 + LW / 2, LH / 2 + 0.55, 0, Math.PI / 2);   // east face

  // mullions — slim titanium columns, 2.3 m spacing along the faces
  const mul = (x: number, z: number) => {
    const m = new T.Mesh(track(new T.BoxGeometry(0.14, LH, 0.14)), frame);
    m.position.set(x, LH / 2 + 0.55, z);
    house.add(m);
  };
  for (let x = -8; x <= 13; x += 2.3) { mul(x, LD / 2); mul(x, -LD / 2); }
  for (let z = -LD / 2 + 2.3; z < LD / 2 - 0.5; z += 2.3) mul(13, z);
  // corner posts
  for (const [x, z] of [[-8, LD / 2], [-8, -LD / 2], [13, LD / 2], [13, -LD / 2]]) {
    const m = new T.Mesh(track(new T.BoxGeometry(0.2, LH + 0.2, 0.2)), frame);
    m.position.set(x, LH / 2 + 0.6, z); house.add(m);
  }

  // west end — stone core into the cliff (mass balance)
  const core = new T.Mesh(track(new T.BoxGeometry(6, LH + 0.4, LD)), slab);
  core.position.set(-8.5, LH / 2 + 0.4, 0);
  core.castShadow = true;
  house.add(core);

  // interior — a warm-lit volume behind the glass: emissive inner
  // shell + a lit end wall so the glow has depth, plus a floor wash
  const innerGlow = track(new T.MeshStandardMaterial({
    color: 0x2a2018, emissive: 0xff9a45, emissiveIntensity: 5.2, roughness: 0.9,
  }));
  const inner = new T.Mesh(track(new T.BoxGeometry(LW - 7, LH - 0.7, LD - 1.6)), innerGlow);
  inner.position.set(1.4, LH / 2 + 0.5, 0);
  house.add(inner);
  // interior spill — lights the mullions and slabs from within so the
  // pavilion reads lit even from its shaded (west) side
  const lamp = new T.PointLight(0xffa050, 90, 120, 1.8);
  lamp.position.set(1, LH / 2 + 0.6, 0);
  house.add(lamp);
  // hearth wall — a hot vertical plane at the core edge
  const hearth = new T.Mesh(
    track(new T.PlaneGeometry(LD - 1.4, LH - 0.9)),
    track(new T.MeshStandardMaterial({ color: 0x111111, emissive: 0xffc06a, emissiveIntensity: 5.0 })),
  );
  hearth.position.set(-4.9, LH / 2 + 0.5, 0);
  hearth.rotation.y = Math.PI / 2;
  house.add(hearth);

  g.add(house);
  return { group: g, dispose() { disposables.forEach((d) => d.dispose()); } };
}
