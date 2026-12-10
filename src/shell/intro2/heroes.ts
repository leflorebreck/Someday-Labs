// HERO OBJECTS — Act 4's authored set (§2): the mountain hotel,
// the ridge café at the top of its lift line, the electric
// motorcycle on a slender road between two peaks, and the colossal
// Scotch-yoke mechanism. Procedural builds in the lookdev style —
// real PBR materials, displacement-sculpted rock bases rising out
// of the cloud sea, aerial-perspective patched. Each hero returns
// a group + a focus point + an update hook for its motion layer.

import type { THREE } from '../../space/render';
import type { AerialHandle } from '../lookdev/aerial';
import { brushed } from '../lookdev/textures';
import { HERO_CAPTIONS } from './copy';

export interface Hero {
  id: keyof typeof HERO_CAPTIONS;
  group: InstanceType<THREE['Group']>;
  /** world-space point the look-target spline biases toward */
  focus: InstanceType<THREE['Vector3']>;
  update(t: number, dt: number): void;
  /** fade the hero's motion-layer objects out of frame (the yours
      act doesn't carry them — I3 §6 fix). 0 live … 1 gone */
  setMotionFade?(k: number): void;
  dispose(): void;
}

// material-fade helper — transparent flips need needsUpdate; armed
// once, unarmed back to opaque when the fade returns to zero
const fadeSet = <M extends { transparent: boolean; opacity: number; needsUpdate: boolean }>(mats: M[]) => {
  let armed = false;
  return (k: number) => {
    if (k <= 0.001) {
      if (armed) for (const m of mats) { m.transparent = false; m.opacity = 1; m.needsUpdate = true; }
      armed = false;
      return;
    }
    if (!armed) for (const m of mats) { m.transparent = true; m.needsUpdate = true; }
    armed = true;
    for (const m of mats) m.opacity = 1 - k;
  };
};

// deterministic value noise (same family as clouds.ts)
const vnoise = (() => {
  const perm = new Uint8Array(512);
  let s = 4243;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const base = [...Array(256)].map(() => Math.floor(rnd() * 256));
  for (let i = 0; i < 512; i++) perm[i] = base[i & 255]!;
  const fade = (t: number) => t * t * (3 - 2 * t);
  const grad = (h: number, x: number, y: number) =>
    ((h & 1) ? -x : x) + ((h & 2) ? -y : y);
  const n2 = (x: number, y: number) => {
    const X = Math.floor(x) & 255, Y = Math.floor(y) & 255;
    // fractional part against the TRUE floor — masking the index
    // before differencing explodes for x,y outside [0,256) (negative
    // pillar heights reach −360) and emits ±60 km vertices
    const xf = x - Math.floor(x), yf = y - Math.floor(y);
    const u = fade(xf), v = fade(yf);
    const aa = perm[perm[X]! + Y]!, ab = perm[perm[X]! + Y + 1]!;
    const ba = perm[perm[X + 1]! + Y]!, bb = perm[perm[X + 1]! + Y + 1]!;
    return ((1 - v) * ((1 - u) * grad(aa, xf, yf) + u * grad(ba, xf - 1, yf))
      + v * ((1 - u) * grad(ab, xf, yf - 1) + u * grad(bb, xf - 1, yf - 1)));
  };
  return (x: number, y: number, oct = 4) => {
    let a = 0, amp = 1, f = 1, norm = 0;
    for (let i = 0; i < oct; i++) { a += amp * n2(x * f, y * f); norm += amp; amp *= 0.5; f *= 2.04; }
    return a / norm * 0.5 + 0.5;
  };
})();

// ── rock base — a displaced pillar/ridge rising out of the sea ──
function rockBase(T: THREE, aerial: AerialHandle, disposables: { dispose(): void }[], opts: {
  topY: number;        // world y of the summit
  topR: number;        // summit radius
  botR: number;        // base radius (down in the clouds)
  h: number;           // pillar height
  squash?: [number, number];  // x/z elliptical squash — a ridge, not a column
  snowLine?: number;   // world y where snow holds
}) {
  const geo = new T.CylinderGeometry(opts.topR, opts.botR, opts.h, 26, 10);
  const p = geo.attributes.position!;
  const col = new Float32Array(p.count * 3);
  const rockA = new T.Color(0x8d8478), rockB = new T.Color(0x59544e);
  const snow = new T.Color(0.93, 0.92, 0.94);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const a = Math.atan2(z, x);
    const r = Math.hypot(x, z);
    // strata: large lobes + small crags
    const n = vnoise(a * 2.6 + 11, y * 0.02) * 0.62 + vnoise(a * 8.2 + 3, y * 0.11) * 0.38;
    const rr = r * (0.80 + n * 0.42);
    p.setX(i, Math.cos(a) * rr);
    p.setZ(i, Math.sin(a) * rr);
    const wy = opts.topY - opts.h / 2 + y;             // world y of this vert
    const t = (wy - (opts.snowLine ?? 1e9)) / 90;
    const c = rockA.clone().lerp(rockB, Math.min(1, n * 0.8 + (0.5 - y / opts.h) * 0.25));
    if (t > 0) c.lerp(snow, Math.min(1, t * (0.75 + vnoise(a * 5, wy * 0.05) * 0.4)));
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new T.BufferAttribute(col, 3));
  if (opts.squash) geo.scale(opts.squash[0], 1, opts.squash[1]);
  geo.computeVertexNormals();
  const mat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.94 });
  aerial.apply(mat);
  disposables.push(geo, mat);
  const m = new T.Mesh(geo, mat);
  m.position.y = opts.topY - opts.h / 2;
  return m;
}

// warm lit-window emissive map — a canvas grid, seeded
function windowTex(T: THREE, cols: number, rows: number, warm = '#ffb469', lit = 0.86) {
  const c = document.createElement('canvas'); c.width = cols * 8; c.height = rows * 12;
  const g = c.getContext('2d')!;
  g.fillStyle = '#171a1f'; g.fillRect(0, 0, c.width, c.height);
  let s = 555;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    if (rnd() > lit) continue;
    const w = 0.55 + rnd() * 0.45;
    g.fillStyle = warm;
    g.globalAlpha = w;
    g.fillRect(x * 8 + 1.5, y * 12 + 3, 5, 6);
  }
  g.globalAlpha = 1;
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  return t;
}

// ══ MOUNTAIN HOTEL — "A hotel above the weather. Every window lit."
export function createHotel(T: THREE, aerial: AerialHandle, pos: [number, number, number]): Hero {
  const g = new T.Group();
  const disposables: { dispose(): void }[] = [];
  const track = <U extends { dispose(): void }>(x: U): U => (disposables.push(x), x);
  const [px, , pz] = pos;

  // broad ridge the hotel sits on — elongated, snow near the crown
  const ridge = rockBase(T, aerial, disposables, {
    topY: pos[1], topR: 90, botR: 240, h: 560, squash: [1.7, 0.72], snowLine: pos[1] - 60,
  });
  ridge.position.x = px; ridge.position.z = pz;
  g.add(ridge);

  const hotel = new T.Group();
  hotel.position.set(px, pos[1], pz);
  hotel.rotation.y = -0.5;
  g.add(hotel);

  const stone = track(new T.MeshStandardMaterial({ color: 0x6f6a62, roughness: 0.9 }));
  aerial.apply(stone);
  const slate = track(new T.MeshStandardMaterial({ color: 0x3c3f45, roughness: 0.72, metalness: 0.15 }));
  aerial.apply(slate);
  const winT = windowTex(T, 14, 5);
  disposables.push(winT);
  const winMat = track(new T.MeshStandardMaterial({
    color: 0x1c1e22, emissive: 0xffffff, emissiveMap: winT,
    emissiveIntensity: 3.4, roughness: 0.4, metalness: 0.1,
  }));
  aerial.apply(winMat);

  // main block — stepped tiers into the ridge
  const W = 64, D = 26, H = 15;
  const tiers: [number, number, number, number][] = [
    [W, H, D, 0],          // main floor
    [W * 0.72, H * 0.8, D * 0.86, H],      // second tier
    [W * 0.4, H * 0.66, D * 0.7, H + H * 0.8], // crown
  ];
  for (const [w, h, d, y] of tiers) {
    const b = new T.Mesh(track(new T.BoxGeometry(w, h, d)), stone);
    b.position.set(0, y + h / 2, 0);
    hotel.add(b);
    // window band — south-east face catches the approach view
    const band = new T.Mesh(track(new T.PlaneGeometry(w * 0.92, h * 0.62)), winMat);
    band.position.set(0, y + h * 0.5, d / 2 + 0.06);
    hotel.add(band);
    const band2 = new T.Mesh(track(new T.PlaneGeometry(d * 0.8, h * 0.62)), winMat);
    band2.position.set(w / 2 + 0.06, y + h * 0.5, 0);
    band2.rotation.y = Math.PI / 2;
    hotel.add(band2);
  }
  // pitched slate roofs
  for (const [w, d, y] of [[W + 3, D + 3, H], [W * 0.72 + 2, D * 0.86 + 2, H * 1.8]] as const) {
    const r = new T.Mesh(track(new T.BoxGeometry(w, 1.2, d)), slate);
    r.position.set(0, y + 0.6, 0);
    hotel.add(r);
  }
  // entry glow + chimney smoke hint
  const entry = new T.Mesh(track(new T.PlaneGeometry(6, 4)),
    track(new T.MeshStandardMaterial({ color: 0x1a1a1a, emissive: 0xffc987, emissiveIntensity: 4 })));
  entry.position.set(-W * 0.28, 3, D / 2 + 0.07);
  hotel.add(entry);

  return {
    id: 'hotel', group: g,
    focus: new T.Vector3(px, pos[1] + 16, pz),
    update() { /* windows hold — the light layer is the sun + drift */ },
    dispose() { disposables.forEach((d) => d.dispose()); },
  };
}

// ══ RIDGE CAFÉ + LIFT — "A café at the top of the lift."
export function createCafe(T: THREE, aerial: AerialHandle, pos: [number, number, number]): Hero {
  const g = new T.Group();
  const disposables: { dispose(): void }[] = [];
  const track = <U extends { dispose(): void }>(x: U): U => (disposables.push(x), x);
  const [px, py, pz] = pos;

  const ridge = rockBase(T, aerial, disposables, {
    topY: py, topR: 46, botR: 130, h: 620, squash: [1.5, 0.6], snowLine: py - 40,
  });
  ridge.position.x = px; ridge.position.z = pz;
  g.add(ridge);

  const { map: brMap, rough: brRough, metal: brMetal } = brushed(T, 256, '#7c8087');
  track(brMap); track(brRough); track(brMetal);
  const steel = track(new T.MeshStandardMaterial({
    map: brMap, roughnessMap: brRough, metalnessMap: brMetal,
    color: 0x9aa0a8, metalness: 0.9, roughness: 0.75, envMapIntensity: 1.2,
  }));
  aerial.apply(steel);
  const timber = track(new T.MeshStandardMaterial({ color: 0x6e5942, roughness: 0.88 }));
  aerial.apply(timber);

  const cafe = new T.Group();
  cafe.position.set(px, py, pz);
  cafe.rotation.y = 0.35;
  g.add(cafe);

  // hut — timber walls, shed roof, one warm glass face + a deck
  const hut = new T.Mesh(track(new T.BoxGeometry(14, 5.6, 9)), timber);
  hut.position.y = 2.8;
  cafe.add(hut);
  const roof = new T.Mesh(track(new T.BoxGeometry(15.4, 0.6, 10.4)),
    track(new T.MeshStandardMaterial({ color: 0x4a4d54, roughness: 0.8 })));
  aerial.apply(roof.material as InstanceType<THREE['Material']>);
  roof.position.y = 5.9; roof.rotation.z = 0.09;
  cafe.add(roof);
  const glow = new T.Mesh(track(new T.PlaneGeometry(10, 3.4)),
    track(new T.MeshStandardMaterial({ color: 0x141414, emissive: 0xffb46a, emissiveIntensity: 3.2 })));
  glow.position.set(0, 2.7, 4.56);
  cafe.add(glow);
  const deck = new T.Mesh(track(new T.BoxGeometry(20, 0.4, 12)), timber);
  deck.position.set(2, 0.1, 3);
  cafe.add(deck);

  // lift line — terminal wheel, two pylons running down into the
  // sea, cable, chairs riding the line (motion layer 4)
  const liftTop = new T.Vector3(px + 10, py + 1.2, pz - 2);
  const liftEnd = new T.Vector3(px - 210, py - 330, pz - 120);
  const lift = new T.Group();
  g.add(lift);
  const nPyl = 3;
  const pylPts: InstanceType<THREE['Vector3']>[] = [];
  for (let i = 1; i <= nPyl; i++) {
    const t = i / (nPyl + 0.6);
    const p = liftTop.clone().lerp(liftEnd, t);
    p.y += Math.sin(t * Math.PI) * 8;                 // the line sags between pylons
    pylPts.push(p);
    const mast = new T.Mesh(track(new T.CylinderGeometry(0.6, 1.1, 26, 8)), steel);
    mast.position.set(p.x, p.y - 13, p.z);
    lift.add(mast);
    const arm = new T.Mesh(track(new T.BoxGeometry(5.5, 0.5, 0.5)), steel);
    arm.position.set(p.x, p.y, p.z);
    lift.add(arm);
  }
  // cable — a line through the points
  const cableCurve = new T.CatmullRomCurve3([liftTop, ...pylPts, liftEnd]);
  const cable = new T.Mesh(track(new T.TubeGeometry(cableCurve, 60, 0.09, 4)), steel);
  lift.add(cable);
  // chairs — small frames that ride the curve
  const chairs: InstanceType<THREE['Group']>[] = [];
  const chairMat = track(new T.MeshStandardMaterial({ color: 0x2e3238, roughness: 0.6, metalness: 0.5 }));
  aerial.apply(chairMat);
  for (let i = 0; i < 5; i++) {
    const ch = new T.Group();
    const seat = new T.Mesh(track(new T.BoxGeometry(1.7, 0.9, 0.5)), chairMat);
    const stem = new T.Mesh(track(new T.BoxGeometry(0.12, 2.4, 0.12)), chairMat);
    stem.position.y = 1.3;
    ch.add(seat, stem);
    ch.userData.u = i / 5;
    lift.add(ch); chairs.push(ch);
  }

  return {
    id: 'cafe', group: g,
    focus: new T.Vector3(px, py + 5, pz),
    // the motion layer is the whole lift line — pylons, cable, chairs
    // (steel is lift-only; the hut and deck ride timber)
    setMotionFade: fadeSet([steel, chairMat]),
    update(t) {
      for (const ch of chairs) {
        const u = (ch.userData.u + t * 0.012) % 1;
        const p = cableCurve.getPointAt(u);
        ch.position.set(p.x, p.y - 2.6, p.z);
      }
    },
    dispose() { disposables.forEach((d) => d.dispose()); },
  };
}

// ══ MOTORCYCLE + ROAD — "An electric motorcycle for mountain roads."
export function createMoto(T: THREE, aerial: AerialHandle, pos: [number, number, number]): Hero {
  const g = new T.Group();
  const disposables: { dispose(): void }[] = [];
  const track = <U extends { dispose(): void }>(x: U): U => (disposables.push(x), x);
  const [px, py, pz] = pos;

  // two pinnacles; a slender road deck rides the saddle between them
  const pkA = rockBase(T, aerial, disposables, { topY: py + 30, topR: 70, botR: 190, h: 700, squash: [1.15, 0.95], snowLine: py - 90 });
  pkA.position.set(px - 90, pkA.position.y, pz - 330);
  g.add(pkA);
  const pkB = rockBase(T, aerial, disposables, { topY: py + 45, topR: 84, botR: 210, h: 720, squash: [1.0, 1.25], snowLine: py - 70 });
  pkB.position.set(px + 60, pkB.position.y, pz + 320);
  g.add(pkB);

  // the road — a thin ribbon on tall viaduct piers, S-curving over
  // the saddle between the two summits
  const roadPts = [
    new T.Vector3(px - 140, py + 26, pz - 520),
    new T.Vector3(px - 96, py + 30, pz - 260),
    new T.Vector3(px - 20, py + 20, pz - 60),
    new T.Vector3(px + 30, py + 26, pz + 140),
    new T.Vector3(px + 70, py + 42, pz + 430),
  ];
  const roadCurve = new T.CatmullRomCurve3(roadPts);
  const roadMat = track(new T.MeshStandardMaterial({ color: 0x3a3c3f, roughness: 0.92 }));
  aerial.apply(roadMat);
  const N = 90, RW = 3.4;
  const rgeo = new T.BufferGeometry();
  const rv: number[] = []; const ri: number[] = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const p = roadCurve.getPointAt(u);
    const tg = roadCurve.getTangentAt(u);
    const side = new T.Vector3(-tg.z, 0, tg.x).normalize().multiplyScalar(RW);
    rv.push(p.x - side.x, p.y, p.z - side.z, p.x + side.x, p.y, p.z + side.z);
    if (i < N) { const a = i * 2; ri.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  rgeo.setAttribute('position', new T.Float32BufferAttribute(rv, 3));
  rgeo.setIndex(ri);
  rgeo.computeVertexNormals();
  const road = new T.Mesh(rgeo, roadMat);
  road.material.side = T.DoubleSide;
  g.add(road);
  // viaduct piers under the low spans
  const pierMat = track(new T.MeshStandardMaterial({ color: 0x55585e, roughness: 0.9 }));
  aerial.apply(pierMat);
  for (const u of [0.35, 0.5, 0.62]) {
    const p = roadCurve.getPointAt(u);
    const pier = new T.Mesh(track(new T.CylinderGeometry(1.6, 2.4, 200, 8)), pierMat);
    pier.position.set(p.x, p.y - 100, p.z);
    g.add(pier);
  }
  // edge markers — thin pale posts, the scale cue
  for (let i = 0; i <= 26; i++) {
    const u = i / 26;
    const p = roadCurve.getPointAt(u);
    const tg = roadCurve.getTangentAt(u);
    const side = new T.Vector3(-tg.z, 0, tg.x).normalize().multiplyScalar(RW + 0.4);
    const post = new T.Mesh(track(new T.BoxGeometry(0.24, 1.5, 0.24)), pierMat);
    post.position.set(p.x + side.x, p.y + 0.75, p.z + side.z);
    g.add(post);
  }

  // the motorcycle — authored silhouette: wheels, trellis frame,
  // tank/tail, bar; matte graphite body, no badges (§9)
  const bike = new T.Group();
  const dark = track(new T.MeshStandardMaterial({ color: 0x24262b, roughness: 0.5, metalness: 0.6 }));
  aerial.apply(dark);
  const tire = track(new T.MeshStandardMaterial({ color: 0x141518, roughness: 0.95 }));
  aerial.apply(tire);
  const wgeo = track(new T.TorusGeometry(0.55, 0.17, 8, 20));
  for (const wx of [-0.8, 0.85]) {
    const w = new T.Mesh(wgeo, tire);
    w.position.set(wx, 0.55, 0);
    bike.add(w);
  }
  const frame = new T.Mesh(track(new T.BoxGeometry(1.5, 0.34, 0.22)), dark);
  frame.position.set(0.05, 0.72, 0);
  bike.add(frame);
  const tail = new T.Mesh(track(new T.BoxGeometry(0.7, 0.3, 0.3)), dark);
  tail.position.set(-0.75, 0.98, 0);
  tail.rotation.z = 0.1;
  bike.add(tail);
  const bar = new T.Mesh(track(new T.BoxGeometry(0.1, 0.5, 0.72)), dark);
  bar.position.set(0.78, 1.05, 0);
  bike.add(bar);
  // the headlight — the moving light the caption promises; emissive
  // hot enough to cross the bloom threshold
  const lampMat = track(new T.MeshStandardMaterial({ color: 0x111111, emissive: 0xfff2d8, emissiveIntensity: 60 }));
  const lamp = new T.Mesh(track(new T.SphereGeometry(0.16, 10, 8)), lampMat);
  lamp.position.set(0.95, 0.95, 0);
  bike.add(lamp);
  const tailLMat = track(new T.MeshStandardMaterial({ color: 0x220000, emissive: 0xff3020, emissiveIntensity: 30 }));
  const tailL = new T.Mesh(track(new T.SphereGeometry(0.07, 8, 6)), tailLMat);
  tailL.position.set(-1.12, 0.95, 0);
  bike.add(tailL);
  const rider = new T.Mesh(track(new T.CapsuleGeometry(0.26, 0.6, 4, 8)), dark);
  rider.position.set(-0.15, 1.35, 0);
  rider.rotation.z = -0.5;
  bike.add(rider);
  g.add(bike);

  const focus = new T.Vector3();
  return {
    id: 'moto', group: g,
    focus,
    // the motion layer is the bike + its lights (all bike-only mats)
    setMotionFade: fadeSet([dark, tire, lampMat, tailLMat]),
    update(t) {
      const u = (0.12 + t * 0.011) % 0.86;
      const p = roadCurve.getPointAt(u);
      const tg = roadCurve.getTangentAt(u);
      bike.position.set(p.x, p.y + 0.02, p.z);
      bike.rotation.y = Math.atan2(-tg.z, tg.x);
      focus.copy(bike.position).add(new T.Vector3(0, 1.5, 0));
    },
    dispose() { disposables.forEach((d) => d.dispose()); },
  };
}

// ══ SCOTCH-YOKE COLOSSUS — "A machine that turns a circle into a line."
export function createMechanism(T: THREE, aerial: AerialHandle, pos: [number, number, number]): Hero {
  const g = new T.Group();
  const disposables: { dispose(): void }[] = [];
  const track = <U extends { dispose(): void }>(x: U): U => (disposables.push(x), x);
  const [px, py, pz] = pos;

  // broad flat mesa
  const mesa = rockBase(T, aerial, disposables, {
    topY: py, topR: 150, botR: 260, h: 520, squash: [1.3, 0.9], snowLine: py - 120,
  });
  mesa.position.x = px; mesa.position.z = pz;
  g.add(mesa);

  const brass = track(new T.MeshStandardMaterial({ color: 0xa8842f, roughness: 0.38, metalness: 1.0, envMapIntensity: 1.5 }));
  aerial.apply(brass);
  const steelM = track(new T.MeshStandardMaterial({ color: 0x878c94, roughness: 0.45, metalness: 1.0, envMapIntensity: 1.3 }));
  aerial.apply(steelM);
  const darkSteel = track(new T.MeshStandardMaterial({ color: 0x3f444b, roughness: 0.55, metalness: 0.9 }));
  aerial.apply(darkSteel);

  const M = new T.Group();
  M.position.set(px, py, pz);
  M.rotation.y = 2.25;                    // present the yoke profile to the approach
  g.add(M);
  const H = 110;                          // building height
  const R = 26;                           // flywheel radius

  // A-frame gantry — two trussed legs + crossbeam
  for (const sx of [-R - 16, R + 16]) {
    const leg = new T.Mesh(track(new T.BoxGeometry(4.5, H, 4.5)), darkSteel);
    leg.position.set(sx, H / 2, 0);
    M.add(leg);
    const brace = new T.Mesh(track(new T.BoxGeometry(4, H * 0.86, 3)), darkSteel);
    brace.position.set(sx * 1.24, H * 0.4, 0);
    brace.rotation.z = sx > 0 ? -0.24 : 0.24;
    M.add(brace);
  }
  const beam = new T.Mesh(track(new T.BoxGeometry((R + 16) * 2 + 9, 5, 5)), darkSteel);
  beam.position.set(0, H - 2, 0);
  M.add(beam);

  // the flywheel — rim + hub + spokes, brass catching the sun
  const wheel = new T.Group();
  wheel.position.set(0, 34, 0);
  M.add(wheel);
  const rim = new T.Mesh(track(new T.TorusGeometry(R, 2.6, 10, 42)), brass);
  wheel.add(rim);
  const hub = new T.Mesh(track(new T.CylinderGeometry(4.5, 4.5, 6, 16)), steelM);
  hub.rotation.x = Math.PI / 2;
  wheel.add(hub);
  for (let i = 0; i < 6; i++) {
    const sp = new T.Mesh(track(new T.BoxGeometry(1.6, R * 2 - 4, 1.6)), brass);
    sp.rotation.z = (i / 6) * Math.PI;
    wheel.add(sp);
  }
  // the crank pin — fixed radius on the wheel, rides the yoke slot
  const pin = new T.Mesh(track(new T.CylinderGeometry(2.2, 2.2, 7, 12)), steelM);
  pin.rotation.x = Math.PI / 2;
  pin.position.set(R * 0.62, 0, 0);
  wheel.add(pin);

  // the yoke — a horizontal slot the pin rides; the crank's x is
  // absorbed by the slot, its y becomes the rod's pure linear motion
  const yoke = new T.Group();
  M.add(yoke);
  const slotL = R * 0.62 * 2 + 14, slotG = 5.2;   // slot length, pin gap
  const cheekT = new T.Mesh(track(new T.BoxGeometry(slotL, 2.6, 6)), steelM);
  cheekT.position.y = slotG / 2 + 1.3;
  const cheekB = cheekT.clone(); cheekB.position.y = -slotG / 2 - 1.3;
  const capL = new T.Mesh(track(new T.BoxGeometry(3, slotG + 5.2, 6)), steelM);
  capL.position.x = -slotL / 2 + 1.5;
  const capR = capL.clone(); capR.position.x = slotL / 2 - 1.5;
  yoke.add(cheekT, cheekB, capL, capR);
  // the piston rod — the line the circle becomes
  const rod = new T.Mesh(track(new T.CylinderGeometry(1.8, 1.8, 52, 12)), brass);
  rod.position.y = slotG / 2 + 3.9 + 26;
  yoke.add(rod);
  const rodCap = new T.Mesh(track(new T.BoxGeometry(7, 4, 7)), steelM);
  rodCap.position.y = slotG / 2 + 3.9 + 52;
  yoke.add(rodCap);
  // guide rails the yoke rides — keeps the motion purely vertical
  for (const gx of [-slotL / 2 - 4, slotL / 2 + 4]) {
    const guide = new T.Mesh(track(new T.BoxGeometry(1.6, 56, 6)), darkSteel);
    guide.position.set(gx, 62, 0);
    M.add(guide);
  }

  return {
    id: 'machine', group: g,
    focus: new T.Vector3(px, py + 42, pz),
    update(t) {
      const th = t * 0.30;                        // ~3°/s — slow, massive
      wheel.rotation.z = th;
      // real scotch-yoke kinematics: the pin's y (R·sinθ) drives the
      // yoke; its x slides inside the slot
      yoke.position.set(0, 34 + Math.sin(th) * (R * 0.62), 0);
    },
    dispose() { disposables.forEach((d) => d.dispose()); },
  };
}
