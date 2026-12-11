// PREVIEW WORLD — the whole city in one Three.js scene. Every one
// of the eleven places is a region of the same island: the arrival
// terrace on the south rim over the cloud sea, the Center at the
// origin, the Now's trend clusters west, the archive colonnade
// north, the sound pavilion southeast, the street of doors east —
// the cabin courtyard behind the shared door, and your studio at
// the back where Making happens.
//
// Reuses the intro's real pieces: the scattering sky (lookdev/sky),
// the cloud sea, aerial fog, and the stone/brushed PBR maps. Day is
// the intro's last frame — risen morning gold on ivory.
//
// Dynamics owned here: crowd wander + applause ripples, trend-
// cluster growth, Mom's porch edit, door swings, the veil, the
// vessel's flight to New Today, and the Live-at-the-Center dusk.

import type * as THREE_NS from 'three';
import type { T } from './gl';
import { outline, smooth } from './gl';
import { createSky, type SkyHandle } from '../lookdev/sky';
import { createAerial } from '../lookdev/aerial';
import { createCloudSea, type CloudSeaHandle } from '../lookdev/clouds';
import { stoneDeck, brushed } from '../lookdev/textures';
import type { THREE } from '../../space/render';
import { CLUSTERS, TREE_POS, DOORS, FACADE_X, ARCHIVE_X, PROG_SLOTS } from './map';

type V3 = THREE_NS.Vector3;
type Mesh = THREE_NS.Mesh;
type Group = THREE_NS.Group;
const asT = (T: T) => T as unknown as THREE;

export interface AnchorDef {
  id: string;
  p: V3;
  dist: number;                    // reveal distance (m)
  when?: (ctx: AnchorCtx) => boolean;
}
export interface AnchorCtx {
  place: string;
  cluster: number;
  unveil: string;
  live: boolean;
  /** the pedestal object is the nook you just made */
  made: boolean;
  /** the program's state — 'off' without the ?program flag */
  prog: 'off' | 'idle' | 'run' | 'done';
  /** how many program creations have landed in New Today */
  progLanded: number;
}

export interface City {
  scene: THREE_NS.Scene;
  hits: THREE_NS.Object3D[];        // raycast targets — userData.hit on self/ancestor
  anchors: AnchorDef[];
  update(t: number, dt: number, cam: V3): void;
  /** 0 day … 1 full dusk — the Live premiere's environment */
  setDusk(k: number): void;
  exposure(): number;
  crowdPulse(kind: 'applause' | 'laugh'): void;
  gather(k: number): void;
  openDoor(id: string, k: number): void;
  doorState(id: string): number;
  setVeil(k: number): void;
  /** vessel flight pedestal → New Today; driven 0..1 by the controller */
  setFlight(k: number): void;
  /** the program — lift slot i's cloth (0..1); no-op without ?program */
  setProgVeil(i: number, k: number): void;
  /** the program — fly slot i's creation to New Today (0..1) */
  setProgFlight(i: number, k: number): void;
  /** the studio's materialize — pieces ease in staggered; returns total seconds */
  materialize(onPiece?: (i: number) => void, instant?: boolean): number;
  /** "make the window bigger" — the studio window responds live */
  growWindow(): void;
  /** what waits under the veil — the vessel, or the nook you just made */
  setUnveilObject(kind: 'vessel' | 'nook'): void;
  unveilDone(): void;
  dispose(): void;
}

export function buildWorld(T: T, renderer: THREE_NS.WebGLRenderer): City {
  const scene = new T.Scene();
  const hits: THREE_NS.Object3D[] = [];
  const anchors: AnchorDef[] = [];
  const spinners: THREE_NS.Object3D[] = [];   // objects with userData.spin — idle rotation
  const disc: { dispose(): void }[] = [];
  const track = <U extends { dispose(): void }>(x: U): U => (disc.push(x), x);
  const geo = <U extends THREE_NS.BufferGeometry>(g: U): U => track(g);
  const mat = <U extends THREE_NS.Material>(m: U): U => track(m);

  const rnd = (() => { let s = 20260314; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();

  // ══════════ SKY + LIGHT — the intro's final frame ══════════
  const TT = asT(T);
  const sky: SkyHandle = createSky(TT, renderer, { width: 768, height: 384, sunI: 1.12, mie: 3.0e-3, mieG: 0.79 });
  const DAY_EL = 15.0, DAY_AZ = -33;   // the risen morning the journey ends on
  sky.setSun(DAY_EL, DAY_AZ);
  sky.update(true);
  scene.background = sky.texture;
  scene.environment = sky.env;
  scene.environmentIntensity = 1.0;
  scene.fog = new T.Fog(0xe6ddca, 150, 1400);
  const fogDay = new T.Color(0xe6ddca), fogDusk = new T.Color(0x9aa4b8);

  const aerial = createAerial(TT);
  aerial.u.sunDir.value.copy(sky.sunDir);
  aerial.u.sun.value.setRGB(1.30, 0.74, 0.38);
  aerial.u.amb.value.setRGB(0.22, 0.27, 0.36);
  aerial.u.hd.value = 4.0e-5;
  aerial.u.hf.value = 300;

  const sun = new T.DirectionalLight(0xf3c98b, 2.6);
  sun.position.copy(sky.sunDir).multiplyScalar(300);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -70; sun.shadow.camera.right = 70;
  sun.shadow.camera.top = 70; sun.shadow.camera.bottom = -70;
  sun.shadow.camera.far = 500;
  sun.shadow.bias = -0.0004;
  sun.target.position.set(0, 0, 0);
  scene.add(sun, sun.target);
  const hemi = new T.HemisphereLight(0x9fb2c8, 0x6a5c48, 1.05);
  scene.add(hemi);
  const bounce = new T.DirectionalLight(0xe8d9bd, 0.35);
  bounce.position.set(-140, 60, 30);
  scene.add(bounce, bounce.target);

  // the cloud sea the island floats over
  const clouds: CloudSeaHandle = createCloudSea(TT, aerial, {
    verts: 96, size: 4200, topY: -62, center: [0, 0], wispCount: 6,
  });
  scene.add(clouds.mesh, clouds.wisps);

  // ══════════ SHARED MATERIALS ══════════
  const { map: stoneMap } = stoneDeck(TT); track(stoneMap);
  stoneMap.repeat.set(30, 30);
  const { map: brMap, rough: brRough, metal: brMetal } = brushed(TT);
  track(brMap); track(brRough); track(brMetal);
  const ti = mat(new T.MeshStandardMaterial({ map: brMap, roughnessMap: brRough, metalnessMap: brMetal, color: 0xb8bcc2, roughness: 1, metalness: 1, envMapIntensity: 1.1 }));
  const stone = mat(new T.MeshStandardMaterial({ color: '#d7d0bf', roughness: 0.9 }));
  const ivory = mat(new T.MeshStandardMaterial({ color: '#efe9db', roughness: 0.72 }));
  const ivoryWarm = mat(new T.MeshStandardMaterial({ color: '#f0e7d2', roughness: 0.6, emissive: '#e8d4a4', emissiveIntensity: 0.22 }));
  const wallMat = mat(new T.MeshStandardMaterial({ color: '#e6dfd0', roughness: 0.85 }));
  const wood = mat(new T.MeshStandardMaterial({ color: '#7d6449', roughness: 0.85 }));
  const woodDark = mat(new T.MeshStandardMaterial({ color: '#5e4a36', roughness: 0.9 }));
  const sage = mat(new T.MeshStandardMaterial({ color: '#87907a', roughness: 0.95 }));
  const glowWarm = mat(new T.MeshStandardMaterial({ color: '#f2e3c0', emissive: '#e8c98e', emissiveIntensity: 1.6, roughness: 0.5 }));
  const glassVeil = mat(new T.MeshStandardMaterial({ color: '#cfe0e6', transparent: true, opacity: 0.35, roughness: 0.15, depthWrite: false }));

  const box = (w: number, h: number, d: number, m: THREE_NS.Material, x = 0, y = 0, z = 0, parent: THREE_NS.Object3D = scene) => {
    const me = new T.Mesh(geo(new T.BoxGeometry(w, h, d)), m);
    me.position.set(x, y, z);
    me.castShadow = me.receiveShadow = true;
    parent.add(me);
    return me;
  };
  const cyl = (r0: number, r1: number, h: number, seg: number, m: THREE_NS.Material, x = 0, y = 0, z = 0, parent: THREE_NS.Object3D = scene) => {
    const me = new T.Mesh(geo(new T.CylinderGeometry(r0, r1, h, seg)), m);
    me.position.set(x, y, z);
    me.castShadow = me.receiveShadow = true;
    parent.add(me);
    return me;
  };

  // ══════════ THE ISLAND ══════════
  const ISLAND_R = 105;
  const ground = new T.Mesh(
    geo(new T.CircleGeometry(ISLAND_R, 96)),
    mat(new T.MeshStandardMaterial({ map: stoneMap, color: '#e2dcc9', roughness: 0.95 })),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  ground.userData.hit = 'walk';
  scene.add(ground);
  hits.push(ground);

  // skirt — the rock the city floats on
  const skirt = new T.Mesh(
    geo(new T.CylinderGeometry(ISLAND_R, 62, 60, 72, 4, true)),
    mat(new T.MeshStandardMaterial({ color: '#8b857a', roughness: 1 })),
  );
  skirt.position.y = -30.01;
  skirt.material.side = T.DoubleSide;
  scene.add(skirt);
  const under = new T.Mesh(geo(new T.CircleGeometry(63, 48)), skirt.material);
  under.rotation.x = Math.PI / 2;
  under.position.y = -60;
  scene.add(under);

  // ══════════ ARRIVAL TERRACE — the intro's last frame ══════════
  // pale deck + titanium fascia + a low glass rail on the rim sides,
  // open to the north where the city begins
  {
    const w = 34, d = 18, cx = 0, cz = 87;
    const deck = box(w, 0.5, d, stone, cx, -0.25, cz);
    deck.material = mat(new T.MeshStandardMaterial({ map: stoneMap, color: '#f0eadd', roughness: 0.9 }));
    (deck.material as THREE_NS.MeshStandardMaterial).map!.repeat.set(8, 5);
    const fascia = box(w + 0.4, 0.4, d + 0.4, ti, cx, -0.62, cz);
    fascia.castShadow = false;
    const railH = 1.05;
    const glassMat = mat(new T.MeshPhysicalMaterial({
      color: 0xdfe8ee, transparent: true, opacity: 0.16, roughness: 0.05,
      side: T.DoubleSide, depthWrite: false, clearcoat: 0.5,
    }));
    const rail = (x0: number, z0: number, x1: number, z1: number) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const yaw = Math.atan2(z1 - z0, x1 - x0);
      const mid = new T.Vector3((x0 + x1) / 2, 0, (z0 + z1) / 2);
      const ch = box(len, 0.12, 0.08, ti, mid.x, 0.06, mid.z); ch.rotation.y = -yaw; ch.castShadow = false;
      const gl = box(len, railH, 0.02, glassMat, mid.x, 0.12 + railH / 2, mid.z); gl.rotation.y = -yaw; gl.castShadow = false;
      const cap = box(len, 0.05, 0.06, ti, mid.x, railH + 0.14, mid.z); cap.rotation.y = -yaw; cap.castShadow = false;
    };
    const hw = w / 2 - 0.3, hd = cz + d / 2 - 0.3, hn = cz - d / 2 + 0.3;
    rail(cx - hw, hd, cx + hw, hd);            // south — the rim edge
    rail(cx - hw, hd, cx - hw, hn + 2.2);      // west
    rail(cx + hw, hd, cx + hw, hn + 2.2);      // east
    // short returns at the north corners — the rest stays open
    rail(cx - hw, hn + 2.2, cx - hw + 3.4, hn);
    rail(cx + hw, hn + 2.2, cx + hw - 3.4, hn);
  }

  // ══════════ CITY FABRIC ══════════
  // paths — warm sightline strips
  const pathMat = mat(new T.MeshStandardMaterial({ color: '#ece2c8', roughness: 0.6, emissive: '#d9c193', emissiveIntensity: 0.3 }));
  const path = (x0: number, z0: number, x1: number, z1: number, w = 2.2) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const p = box(len, 0.04, w, pathMat, (x0 + x1) / 2, 0.025, (z0 + z1) / 2);
    p.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
    p.castShadow = false;
    p.userData.hit = 'walk';
    hits.push(p);
    return p;
  };
  path(0, 16, 0, 76);                    // arrival axis
  path(-15, -2, -37, -5.5);              // to the Now
  path(-10, -9, -21, -31);               // to New Today
  path(6, 9, 24, 29);                    // to the sound pavilion
  path(13, 1, 31, 8);                    // to the street
  path(-3, -14, -1, -39);                // to the archive
  // the two glowing sightlines — Now and New Today
  const sight = (x0: number, z0: number, x1: number, z1: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const s = new T.Mesh(geo(new T.PlaneGeometry(len, 0.28)),
      mat(new T.MeshBasicMaterial({ color: '#f0d9a8', transparent: true, opacity: 0.5, depthWrite: false })));
    s.rotation.x = -Math.PI / 2;
    s.rotation.z = Math.atan2(z1 - z0, x1 - x0);
    s.position.set((x0 + x1) / 2, 0.055, (z0 + z1) / 2);
    scene.add(s);
    return s;
  };
  sight(-14.5, -2, -37, -5.5);
  sight(-9.5, -9, -20.5, -31);

  // plaza floor — a lighter disc under the crowd
  const plaza = new T.Mesh(geo(new T.CircleGeometry(15.5, 64)), mat(new T.MeshStandardMaterial({ color: '#eae2cd', roughness: 0.85 })));
  plaza.rotation.x = -Math.PI / 2; plaza.position.y = 0.012; plaza.receiveShadow = true;
  plaza.userData.hit = 'walk'; hits.push(plaza);
  scene.add(plaza);

  // colonnade arcs around the plaza — instanced columns, gaps at paths
  {
    const colGeo = geo(new T.CylinderGeometry(0.16, 0.19, 4.2, 12));
    const capGeo = geo(new T.BoxGeometry(0.46, 0.14, 0.46));
    const n = 20;
    const cols = new T.InstancedMesh(colGeo, ivory, n);
    const caps = new T.InstancedMesh(capGeo, ivory, n);
    cols.castShadow = cols.receiveShadow = caps.castShadow = true;
    const dummy = new T.Object3D();
    let k = 0;
    // leave arcs open where the paths leave the plaza
    const gaps = [0.0, 1.05, 2.35, 3.45, 4.35, 5.3];       // radians — gap centers
    for (let i = 0; i < n; i++) {
      const th = (i / n) * Math.PI * 2;
      if (gaps.some((g) => Math.abs(Math.atan2(Math.sin(th - g), Math.cos(th - g))) < 0.16)) { dummy.scale.setScalar(0.001); }
      else dummy.scale.setScalar(1);
      dummy.position.set(Math.cos(th) * 17, 2.1, Math.sin(th) * 17);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix(); cols.setMatrixAt(k, dummy.matrix);
      dummy.position.y = 4.32; dummy.updateMatrix(); caps.setMatrixAt(k, dummy.matrix);
      k++;
    }
    scene.add(cols, caps);
    disc.push(cols, caps);
  }

  // buildings — quiet ivory masses on the island's shoulder ring
  {
    const spots: [number, number, number, number, number][] = [
      // x, z, w, h, d
      [-72, -48, 14, 9, 10], [-58, -63, 10, 7, 9], [-30, -72, 12, 8, 10],
      [22, -80, 11, 6, 9], [38, -62, 11, 7, 9], [62, -44, 12, 8, 10],
      [80, 8, 10, 6, 9], [78, 32, 9, 6, 8],
      [58, 56, 12, 7, 10], [28, 72, 11, 6, 9], [-30, 70, 10, 6, 9],
      [-56, 52, 12, 8, 10], [-74, 22, 11, 7, 9], [-70, -28, 9, 6, 8],
    ];
    for (const [x, z, w, h, d] of spots) {
      const b = box(w, h, d, wallMat, x, h / 2, z);
      b.rotation.y = (rnd() - 0.5) * 0.6;
      // a warm window band — someone home
      const win = box(w * 0.62, 0.5, 0.06, glowWarm, 0, h * 0.55, d / 2 + 0.04, b);
      win.castShadow = false;
    }
  }

  // trees — sage canopies along the walks
  {
    const spots: [number, number][] = [
      [6, 26], [-7, 38], [5, 52], [-5, 64], [16, -16], [-20, 8],
      [22, 20], [-26, -22], [14, -30], [-34, 12], [36, 20], [30, -4],
      [-48, -24], [-16, -44], [18, -48], [48, -22],
    ];
    const trunkGeo = geo(new T.CylinderGeometry(0.09, 0.13, 1.6, 8));
    const canGeo = geo(new T.IcosahedronGeometry(1.15, 1));
    const trunks = new T.InstancedMesh(trunkGeo, wood, spots.length);
    const cans = new T.InstancedMesh(canGeo, sage, spots.length);
    trunks.castShadow = cans.castShadow = true;
    const dummy = new T.Object3D();
    spots.forEach(([x, z], i) => {
      const s = 0.85 + rnd() * 0.5;
      dummy.position.set(x, 0.8 * s, z); dummy.scale.setScalar(s); dummy.rotation.y = rnd() * 6;
      dummy.updateMatrix(); trunks.setMatrixAt(i, dummy.matrix);
      dummy.position.y = (1.6 + 0.9) * s; dummy.scale.setScalar(s * (0.9 + rnd() * 0.4));
      dummy.updateMatrix(); cans.setMatrixAt(i, dummy.matrix);
    });
    scene.add(trunks, cans);
    disc.push(trunks, cans);
  }

  // lamps — slim poles with warm heads, no individual lights
  {
    const spots: [number, number][] = [
      [3.2, 30], [-3.2, 48], [3.2, 66], [16, 0.5], [-16, 1],
      [-1, -18], [8.5, 12], [34, 12.5], [34, 4.5], [-24, -3.8],
      [24, 33], [-16, -32],
    ];
    const poleGeo = geo(new T.CylinderGeometry(0.05, 0.07, 3.1, 8));
    const headGeo = geo(new T.SphereGeometry(0.14, 10, 8));
    const poles = new T.InstancedMesh(poleGeo, ti, spots.length);
    const heads = new T.InstancedMesh(headGeo, glowWarm, spots.length);
    poles.castShadow = true;
    const dummy = new T.Object3D();
    spots.forEach(([x, z], i) => {
      dummy.position.set(x, 1.55, z); dummy.scale.setScalar(1); dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix(); poles.setMatrixAt(i, dummy.matrix);
      dummy.position.y = 3.18; dummy.updateMatrix(); heads.setMatrixAt(i, dummy.matrix);
    });
    scene.add(poles, heads);
    disc.push(poles, heads);
  }

  // ══════════ THE CENTER ══════════
  const mainStage = new T.Group();
  {
    const base = cyl(4.4, 4.8, 0.55, 72, stone, 0, 0.275, 0, mainStage);
    void base;
    const top = new T.Mesh(geo(new T.CircleGeometry(4.25, 72)),
      mat(new T.MeshStandardMaterial({ color: '#efe8d7', roughness: 0.55, emissive: '#e9d7ae', emissiveIntensity: 0.42 })));
    top.rotation.x = -Math.PI / 2; top.position.y = 0.56; mainStage.add(top);
    const rim = new T.Mesh(geo(new T.TorusGeometry(4.32, 0.045, 12, 128)), glowWarm);
    rim.rotation.x = -Math.PI / 2; rim.position.y = 0.56; mainStage.add(rim);
    const shaft = new T.Mesh(
      geo(new T.CylinderGeometry(2.3, 2.9, 11, 48, 1, true)),
      mat(new T.MeshBasicMaterial({ color: '#f4e2bd', transparent: true, opacity: 0.035, side: T.DoubleSide, depthWrite: false })));
    shaft.position.y = 6.1; mainStage.add(shaft);
    mainStage.userData.hit = 'act:live';
    hits.push(mainStage);
  }
  scene.add(mainStage);
  const stageGlow = new T.PointLight(0xf0d9a8, 18, 16, 1.8);
  stageGlow.position.set(0, 2.4, 0);
  scene.add(stageGlow);
  anchors.push({ id: 'stage', p: new T.Vector3(0, 5.2, 0), dist: 15, when: (c) => c.place === 'center' && !c.live });

  // the featured creation
  const ped = new T.Group();
  ped.position.set(2.0, 0, 6.0);
  {
    const column = cyl(0.42, 0.5, 1.05, 40, ivory, 0, 0.525, 0, ped);
    void column;
  }
  const artifact = new T.Mesh(
    geo(new T.TorusKnotGeometry(0.15, 0.05, 120, 16)),
    mat(new T.MeshStandardMaterial({ color: '#d9b57e', metalness: 0.75, roughness: 0.28, emissive: '#a97f3f', emissiveIntensity: 0.25 })),
  );
  artifact.position.y = 1.32; artifact.castShadow = true;
  ped.add(artifact);
  ped.userData.hit = 'view:featured';
  hits.push(ped);
  scene.add(ped);
  anchors.push({ id: 'featured', p: new T.Vector3(2.0, 1.75, 6.0), dist: 6.5 });

  // ── the crowd — the luminous figures, kept from the first cut ──
  const packed = /packed/.test(location.search);
  // ?program — the dais carries five cloths instead of one
  const program = /program/.test(location.search);
  const N = packed ? 420 : 84;
  const figureGeo = geo(new T.CapsuleGeometry(0.14, 0.8, 4, 10));
  const figureMat = mat(new T.MeshStandardMaterial({
    color: '#f4efe2', emissive: '#e5d2a6', emissiveIntensity: 0.42, roughness: 0.55,
  }));
  const crowd = new T.InstancedMesh(figureGeo, figureMat, N);
  crowd.instanceMatrix.setUsage(T.DynamicDrawUsage);
  crowd.castShadow = true;
  const figures: { r: number; r0: number; th: number; ph: number; sp: number; s: number; lift: number; tone: THREE_NS.Color }[] = [];
  {
    const tone = new T.Color();
    for (let i = 0; i < N; i++) {
      const r = packed ? 5.1 + rnd() * 9.8 : 6.3 + rnd() * 4.2;
      let th = rnd() * Math.PI * 2;
      while (Math.sin(th) * r > 4.0) th = rnd() * Math.PI * 2;
      tone.set('#f4efe2').lerp(new T.Color('#e6c98f'), rnd() * 0.7);
      crowd.setColorAt(i, tone);
      figures.push({ r, r0: r, th, ph: rnd() * Math.PI * 2, sp: (0.03 + rnd() * 0.05) * (rnd() < 0.5 ? 1 : -1), s: 0.85 + rnd() * 0.35, lift: 0, tone: tone.clone() });
    }
    crowd.instanceColor!.needsUpdate = true;
  }
  scene.add(crowd);

  // ── the invention arcade — ?packed also fills the rim with creations ──
  // a living plaza: plinths of everyone's work between the crowd and the
  // walks, gaps kept at the paths out
  if (packed) {
    const pathGaps = [0.0, 1.05, 2.35, 3.45, 4.35, 5.3];
    const spots: { x: number; z: number; yaw: number; kind: number }[] = [];
    for (let band = 0; band < 2; band++) {
      const n = band === 0 ? 30 : 26;
      for (let i = 0; i < n; i++) {
        const th = (i / n) * Math.PI * 2 + band * 0.11 + (rnd() - 0.5) * 0.06;
        if (pathGaps.some((g) => Math.abs(Math.atan2(Math.sin(th - g), Math.cos(th - g))) < 0.17)) continue;
        const r = (band === 0 ? 19.5 : 26.5) + rnd() * 3.4;
        spots.push({ x: Math.cos(th) * r, z: Math.sin(th) * r, yaw: rnd() * Math.PI * 2, kind: Math.floor(rnd() * 5) });
      }
    }
    const plinthGeo = geo(new T.CylinderGeometry(0.55, 0.62, 1.0, 20));
    const plinths = new T.InstancedMesh(plinthGeo, ivory, spots.length);
    plinths.castShadow = plinths.receiveShadow = true;
    const brass = mat(new T.MeshStandardMaterial({ color: '#c9a35c', metalness: 0.7, roughness: 0.3 }));
    const walnut = mat(new T.MeshStandardMaterial({ color: '#6e4f33', roughness: 0.75 }));
    const sageM = mat(new T.MeshStandardMaterial({ color: '#8a9a7b', roughness: 0.8 }));
    const glowM = mat(new T.MeshStandardMaterial({ color: '#f4efe2', emissive: '#ffd98a', emissiveIntensity: 0.9, roughness: 0.4 }));
    // five archetypes — same instancing discipline as everything else here
    const makers: { geo: THREE_NS.BufferGeometry; mat: THREE_NS.Material; y: number; s: number }[] = [
      { geo: geo(new T.TorusKnotGeometry(0.32, 0.1, 64, 10)), mat: brass, y: 1.5, s: 1 },               // a vessel
      { geo: geo(new T.SphereGeometry(0.32, 16, 12)), mat: glowM, y: 1.85, s: 1 },                      // a lamp
      { geo: geo(new T.BoxGeometry(0.72, 0.9, 0.6)), mat: ivory, y: 1.5, s: 1 },                        // a building model
      { geo: geo(new T.CylinderGeometry(0.3, 0.38, 0.8, 14)), mat: walnut, y: 1.42, s: 1 },             // a machine
      { geo: geo(new T.ConeGeometry(0.4, 0.85, 4)), mat: sageM, y: 1.45, s: 1 },                        // a form study
    ];
    const insts = makers.map((m) => {
      const im = new T.InstancedMesh(m.geo, m.mat, spots.filter((s) => s.kind === makers.indexOf(m)).length || 1);
      im.castShadow = true;
      scene.add(im);
      return { im, k: 0 };
    });
    const d2 = new T.Object3D();
    spots.forEach((s, i) => {
      d2.position.set(s.x, 0.5, s.z); d2.scale.setScalar(1); d2.rotation.set(0, s.yaw, 0); d2.updateMatrix();
      plinths.setMatrixAt(i, d2.matrix);
      const m = makers[s.kind]!;
      d2.position.set(s.x, m.y, s.z); d2.updateMatrix();
      insts[s.kind]!.im.setMatrixAt(insts[s.kind]!.k++, d2.matrix);
    });
    scene.add(plinths);
  }

  const crowdDummy = new T.Object3D();
  const crowdColor = new T.Color();
  const crowdGold = new T.Color('#ffe6b0');
  let gatherK = 0;
  const pulses: { t0: number; speed: number; band: number }[] = [];

  // ══════════ THE NOW — clusters that grow ══════════
  {
    const pad = new T.Mesh(geo(new T.CircleGeometry(17, 48)), mat(new T.MeshStandardMaterial({ color: '#e6dfc9', roughness: 0.9 })));
    pad.rotation.x = -Math.PI / 2; pad.position.set(-45, 0.014, -9); pad.receiveShadow = true;
    pad.userData.hit = 'walk'; hits.push(pad);
    scene.add(pad);
  }
  interface ClusterHandle { members: Mesh[]; i: number }
  const clusterHandles: ClusterHandle[] = [];
  CLUSTERS.forEach((c, ci) => {
    const g = new T.Group();
    g.position.set(c.pos[0], 0, c.pos[1]);
    const ring = new T.Mesh(geo(new T.RingGeometry(2.6, 3.0, 40)),
      mat(new T.MeshBasicMaterial({ color: '#ecd9ae', transparent: true, opacity: 0.55, depthWrite: false })));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03;
    g.add(ring);
    const members: Mesh[] = [];
    for (let i = 0; i < c.members; i++) {
      const a = rnd() * Math.PI * 2, rr = 0.4 + rnd() * 2.0;
      const hgt = 0.45 + rnd() * 1.9;
      const kind = i % 3;
      const m = new T.Mesh(
        kind === 0 ? geo(new T.CylinderGeometry(0.2 + rnd() * 0.26, 0.3 + rnd() * 0.3, hgt, 10))
          : kind === 1 ? geo(new T.BoxGeometry(0.36 + rnd() * 0.4, hgt, 0.36 + rnd() * 0.4))
            : geo(new T.SphereGeometry(0.26 + rnd() * 0.22, 14, 10)),
        i % 4 === 0 ? glowWarm : (i % 4 === 1 ? ivory : i % 4 === 2 ? stone : ivoryWarm),
      );
      m.position.set(Math.cos(a) * rr, hgt / 2 + 0.02, Math.sin(a) * rr);
      m.castShadow = m.receiveShadow = true;
      m.userData.baseY = m.position.y;
      m.userData.order = i;
      members.push(m); g.add(m);
    }
    g.userData.hit = `cluster:${ci}`;
    hits.push(g);
    scene.add(g);
    clusterHandles.push({ members, i: ci });
    anchors.push({
      id: `cluster-${ci}`, p: new T.Vector3(c.pos[0], 2.2, c.pos[1]), dist: 15,
      when: (ctx) => (ctx.place === 'now' || ctx.place === 'nowInside') && ctx.cluster !== ci,
    });
    // moment cards float in-cluster — shown only when you're inside it
    c.moments.forEach((_, mi) => {
      const a = (mi / c.moments.length) * Math.PI * 2 + 0.5;
      anchors.push({
        id: `moment-${ci}-${mi}`,
        p: new T.Vector3(c.pos[0] + Math.cos(a) * 4.4, 2.1, c.pos[1] + Math.sin(a) * 4.4),
        dist: 9,
        when: (ctx) => ctx.place === 'nowInside' && ctx.cluster === ci,
      });
    });
  });

  // the family tree — pedestals linked by light, original → newest
  {
    TREE_POS.forEach(([x, z], i) => {
      const p = new T.Group(); p.position.set(x, 0, z);
      cyl(0.34, 0.42, 0.9 + i * 0.06, 24, ivory, 0, (0.9 + i * 0.06) / 2, 0, p);
      const leaf = new T.Mesh(
        geo(new T.TorusKnotGeometry(0.12 + i * 0.008, 0.04, 80, 12)),
        mat(new T.MeshStandardMaterial({ color: '#d9b57e', metalness: 0.7, roughness: 0.3, emissive: '#b98a4a', emissiveIntensity: 0.3 + i * 0.1 })),
      );
      leaf.position.y = 1.1 + i * 0.06; leaf.castShadow = true;
      leaf.userData.spin = 0.25 + i * 0.06;
      spinners.push(leaf);
      p.add(leaf);
      if (i === 0) { p.userData.hit = 'act:tree'; hits.push(p); }
      scene.add(p);
      anchors.push({ id: `tree-${i}`, p: new T.Vector3(x, 1.75, z), dist: 6.5, when: (c) => c.place === 'tree' });
      if (i > 0) {
        const [px, pz] = TREE_POS[i - 1]!;
        const len = Math.hypot(x - px, z - pz);
        const link = new T.Mesh(geo(new T.PlaneGeometry(len, 0.14)),
          mat(new T.MeshBasicMaterial({ color: '#ecd9ae', transparent: true, opacity: 0.5, depthWrite: false })));
        link.rotation.x = -Math.PI / 2; link.rotation.z = Math.atan2(z - pz, x - px);
        link.position.set((x + px) / 2, 0.05, (z + pz) / 2);
        scene.add(link);
      }
    });
  }

  // ══════════ NEW TODAY — the shelf where the fresh lands ══════════
  const newToday = new T.Group();
  newToday.position.set(-25, 0, -36);
  {
    box(9, 0.5, 3.4, stone, 0, 0.25, 0, newToday);
    box(8.4, 0.06, 3.0, ivoryWarm, 0, 0.53, 0, newToday).castShadow = false;
    const landing = new T.Mesh(geo(new T.RingGeometry(0.5, 0.62, 40)),
      mat(new T.MeshBasicMaterial({ color: '#f0d9a8', transparent: true, opacity: 0.7, depthWrite: false })));
    landing.rotation.x = -Math.PI / 2; landing.position.set(0, 0.58, 0);
    newToday.add(landing);
    cyl(0.36, 0.44, 1.0, 24, ivory, -3.0, 1.0, -0.4, newToday);
    // a thing that landed yesterday
    const yester = new T.Mesh(geo(new T.IcosahedronGeometry(0.24, 0)),
      mat(new T.MeshStandardMaterial({ color: '#e8dbc2', roughness: 0.35, emissive: '#d9c193', emissiveIntensity: 0.3 })));
    yester.position.set(-3.0, 1.75, -0.4); yester.castShadow = true;
    newToday.add(yester);
  }
  newToday.userData.hit = 'go:newtoday';
  hits.push(newToday);
  scene.add(newToday);
  anchors.push({ id: 'newtoday', p: new T.Vector3(-25, 1.9, -36), dist: 9, when: (c) => c.place === 'newtoday' });

  // ══════════ A SOUND'S HOME ══════════
  const soundHome = new T.Group();
  soundHome.position.set(27, 0, 31);
  {
    // pavilion — four columns, a thin roof, open sides
    for (const [dx, dz] of [[-2.6, -2.6], [2.6, -2.6], [-2.6, 2.6], [2.6, 2.6]])
      cyl(0.14, 0.17, 3.6, 12, ivory, dx, 1.8, dz, soundHome);
    box(6.6, 0.22, 6.6, ivory, 0, 3.7, 0, soundHome);
    const padD = new T.Mesh(geo(new T.CircleGeometry(4.6, 48)), mat(new T.MeshStandardMaterial({ color: '#eae0c6', roughness: 0.85 })));
    padD.rotation.x = -Math.PI / 2; padD.position.y = 0.02; padD.receiveShadow = true;
    soundHome.add(padD);
    // the sound itself — a ring of rising bars, warm
    const bars = new T.Group();
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const h = 0.3 + Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.6)) * 1.5;
      const b = box(0.12, h, 0.12, i % 5 === 0 ? glowWarm : ivoryWarm, Math.cos(a) * 0.9, h / 2 + 0.35, Math.sin(a) * 0.9, bars);
      b.castShadow = false;
    }
    cyl(0.5, 0.6, 0.7, 24, stone, 0, 0.35, 0, bars);
    soundHome.add(bars);
    bars.userData.hit = 'act:use-sound';
    hits.push(bars);
    // the spread — a disc map with lights where it has traveled
    const spread = new T.Mesh(geo(new T.CircleGeometry(2.2, 48)),
      mat(new T.MeshStandardMaterial({ color: '#d9d2bd', roughness: 0.7 })));
    spread.rotation.x = -Math.PI / 2; spread.position.set(0, 0.06, 4.4);
    spread.receiveShadow = true;
    soundHome.add(spread);
    const dots = new T.InstancedMesh(geo(new T.SphereGeometry(0.05, 8, 6)), glowWarm, 26);
    const dummy = new T.Object3D();
    for (let i = 0; i < 26; i++) {
      const a = rnd() * Math.PI * 2, r = 0.4 + rnd() * 1.6;
      dummy.position.set(Math.cos(a) * r, 0.09, 4.4 + Math.sin(a) * r);
      dummy.scale.setScalar(0.6 + rnd() * 1.3);
      dummy.updateMatrix(); dots.setMatrixAt(i, dummy.matrix);
    }
    soundHome.add(dots);
    disc.push(dots);
  }
  scene.add(soundHome);
  anchors.push({ id: 'sound', p: new T.Vector3(27, 2.6, 31), dist: 14, when: (c) => c.place === 'sound' });

  // ══════════ THE NEIGHBORHOOD — a street of doors ══════════
  const doors = new Map<string, { group: Group; openK: number; target: number }>();
  {
    // the street itself
    const strip = box(9, 0.05, 56, stone, 38.5, 0.03, 5);
    strip.userData.hit = 'walk'; hits.push(strip);
    // facade wall at x=43 with openings per door; wall runs z −22 → 32
    const sorted = [...DOORS].sort((a, b) => a.z - b.z);
    const widths: Record<string, number> = { org: 2.8, cabin: 1.5, mine: 1.2, new: 1.2 };
    let z0 = -22;
    for (const d of sorted) {
      const w = widths[d.id]!;
      const z1 = d.z - w / 2 - 0.15;
      if (z1 > z0) box(0.5, 5.2, z1 - z0, wallMat, FACADE_X, 2.6, (z0 + z1) / 2);
      // lintel above the opening
      box(0.5, 5.2 - 2.5, w + 0.3, wallMat, FACADE_X, (5.2 + 2.5) / 2, d.z);
      // pilasters — proud of the wall face so they read
      cyl(0.12, 0.14, 5.0, 10, ivory, FACADE_X - 0.55, 2.5, d.z - w / 2 - 0.35);
      cyl(0.12, 0.14, 5.0, 10, ivory, FACADE_X - 0.55, 2.5, d.z + w / 2 + 0.35);
      z0 = d.z + w / 2 + 0.15;
    }
    if (z0 < 32) box(0.5, 5.2, 32 - z0, wallMat, FACADE_X, 2.6, (z0 + 32) / 2);
    // eave line
    box(0.9, 0.28, 56, wallMat, FACADE_X, 5.3, 5);

    for (const d of sorted) {
      const w = widths[d.id]!;
      const hinge = new T.Group();
      hinge.position.set(FACADE_X, 0, d.z - w / 2);
      if (d.kind === 'new') {
        // no slab yet — just the frame and light beyond
        const frame = new T.Mesh(geo(new T.TorusGeometry(w / 2 + 0.12, 0.05, 8, 24, Math.PI)),
          mat(new T.MeshBasicMaterial({ color: '#f0e0b8', transparent: true, opacity: 0.8 })));
        frame.position.set(0, 2.3, w / 2);
        frame.rotation.x = Math.PI / 2; frame.rotation.z = 0;
        hinge.add(frame);
      } else {
        const slabMat = d.kind === 'private'
          ? glassVeil
          : d.kind === 'org' ? wood : woodDark;
        // one slab hinged at the south jamb (org reads as a double door
        // by being wider — one slab keeps the swing honest)
        const slab = box(0.09, 2.3, w - 0.08, slabMat, 0.045, 1.2, w / 2, hinge);
        slab.castShadow = true;
        // a warm seam inside shared/org doors — someone is home
        if (d.kind !== 'private') {
          const seam = new T.Mesh(geo(new T.PlaneGeometry(w - 0.1, 2.3)),
            mat(new T.MeshBasicMaterial({ color: '#f4dfa8', transparent: true, opacity: 0.32, side: T.DoubleSide })));
          seam.position.set(0.5, 1.2, w / 2);
          seam.rotation.y = -Math.PI / 2;
          hinge.add(seam);
        }
      }
      // a figure inside the shared door — someone is inside
      if (d.id === 'cabin') {
        const fig = new T.Mesh(geo(new T.CapsuleGeometry(0.15, 0.85, 4, 10)),
          mat(new T.MeshStandardMaterial({ color: '#d3dbd7', emissive: '#4fae9f', emissiveIntensity: 0.4, roughness: 0.55 })));
        fig.position.set(2.6, 0.62, w / 2);
        hinge.add(fig);
      }
      scene.add(hinge);
      doors.set(d.id, { group: hinge, openK: 0, target: 0 });
      hinge.userData.hit = `door:${d.id}`;
      hits.push(hinge);
      anchors.push({ id: `door-${d.id}`, p: new T.Vector3(FACADE_X - 0.9, 3.1, d.z), dist: 14, when: (c) => c.place === 'hood' });
    }
  }

  // ── interiors behind the wall ──
  // org hall — a working room
  {
    const g = new T.Group();
    // floor + walls (open ceiling — the sky lights it)
    const fl = box(20, 0.1, 16, stone, 54, 0.05, -9, g); fl.userData.hit = 'walk'; hits.push(fl);
    box(0.4, 4.4, 16, wallMat, 64, 2.2, -9, g);
    box(20, 4.4, 0.4, wallMat, 54, 2.2, -17, g);
    box(20, 4.4, 0.4, wallMat, 54, 2.2, -1, g);
    // a long shared table + stools
    box(7, 0.12, 1.6, wood, 54, 0.95, -9, g);
    for (const dx of [-3, -1, 1, 3]) box(0.3, 0.9, 1.3, woodDark, 54 + dx, 0.45, -9, g);
    for (const dz of [-1.4, 1.4]) for (const dx of [-2, 0, 2])
      cyl(0.22, 0.22, 0.55, 12, woodDark, 54 + dx, 0.28, -9 + dz, g);
    // three at work
    for (const [x, z] of [[52.5, -10.5], [55.5, -7.4], [56.5, -10.2]] as [number, number][]) {
      const fig = new T.Mesh(geo(new T.CapsuleGeometry(0.15, 0.85, 4, 10)), figureMat);
      fig.position.set(x, 0.62, z); fig.castShadow = true; g.add(fig);
    }
    const lamp = new T.PointLight(0xf0d9a8, 10, 14, 1.8); lamp.position.set(54, 3, -9); g.add(lamp);
    scene.add(g);
  }
  // the empty lot — a new space beginning
  {
    const g = new T.Group();
    const fl = box(18, 0.08, 13, mat(new T.MeshStandardMaterial({ color: '#d5cdb4', roughness: 1 })), 53, 0.04, 25, g);
    fl.userData.hit = 'walk'; hits.push(fl);
    box(0.4, 3.6, 13, wallMat, 62, 1.8, 25, g);
    box(18, 3.6, 0.4, wallMat, 53, 1.8, 18.6, g);
    box(18, 3.6, 0.4, wallMat, 53, 1.8, 31.4, g);
    for (const [x, z] of [[49, 21], [58, 21], [49, 29], [58, 29]] as [number, number][])
      cyl(0.05, 0.05, 1.1, 8, woodDark, x, 0.55, z, g);
    // string lines between stakes — the outline of a first room
    const lineMat = mat(new T.MeshBasicMaterial({ color: '#f0e0b8', transparent: true, opacity: 0.7 }));
    const line = (x0: number, z0: number, x1: number, z1: number) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const m = new T.Mesh(geo(new T.PlaneGeometry(len, 0.03)), lineMat);
      m.rotation.x = -Math.PI / 2; m.rotation.z = Math.atan2(z1 - z0, x1 - x0);
      m.position.set((x0 + x1) / 2, 1.06, (z0 + z1) / 2);
      g.add(m);
    };
    line(49, 21, 58, 21); line(58, 21, 58, 29); line(58, 29, 49, 29); line(49, 29, 49, 21);
    scene.add(g);
  }

  // ══════════ YOUR STUDIO — where Making happens ══════════
  // a private room behind the facade, past the shared garden:
  // bare warm floor, one window of morning light, quiet.
  const woodFloor = mat(new T.MeshStandardMaterial({ color: '#a08159', roughness: 0.9 }));
  const walnut = mat(new T.MeshStandardMaterial({ color: '#6b4c30', roughness: 0.78 }));
  const weave = mat(new T.MeshStandardMaterial({ color: '#d9c9a4', roughness: 1 }));
  const cushionMat = mat(new T.MeshStandardMaterial({ color: '#e5d7b8', roughness: 0.9 }));
  {
    const g = new T.Group();
    const fl = box(16.4, 0.1, 11.4, woodFloor, 54, 0.05, 40.2, g);
    fl.userData.hit = 'walk'; hits.push(fl);
    // walls — open ceiling, the sky lights the room
    box(0.4, 3.4, 11.4, wallMat, 46, 1.7, 40.2, g);
    box(0.4, 3.4, 11.4, wallMat, 62, 1.7, 40.2, g);
    box(16.4, 3.4, 0.4, wallMat, 54, 1.7, 45.9, g);
    // south wall with an open doorway at x 57.0–58.6
    box(11, 3.4, 0.4, wallMat, 51.5, 1.7, 34.5, g);
    box(3.4, 3.4, 0.4, wallMat, 60.3, 1.7, 34.5, g);
    box(1.9, 1.1, 0.4, wallMat, 57.8, 2.85, 34.5, g);
    cyl(0.1, 0.11, 2.3, 10, ivory, 57.0, 1.15, 34.3, g);
    cyl(0.1, 0.11, 2.3, 10, ivory, 58.6, 1.15, 34.3, g);
    // a quiet stone walk up to the door — expected, not processed
    const walk = box(1.6, 0.04, 4.2, stone, 57.8, 0.03, 32.4, g);
    walk.castShadow = false; walk.userData.hit = 'walk'; hits.push(walk);
    scene.add(g);
  }

  // the one window — a warm slot of morning on the far wall.
  // "make the window bigger" widens all of this live.
  const winG = new T.Group();
  const winGlowMat = mat(new T.MeshStandardMaterial({ color: '#f6e8c4', emissive: '#f0d9a0', emissiveIntensity: 1.35, roughness: 0.4 }));
  {
    winG.position.set(53.5, 0, 45.62);
    const glass = box(1.5, 1.4, 0.05, winGlowMat, 0, 1.8, 0, winG);
    glass.castShadow = false;
    // frame + mullions
    box(1.66, 0.07, 0.08, walnut, 0, 2.54, 0.01, winG).castShadow = false;
    box(1.66, 0.07, 0.08, walnut, 0, 1.06, 0.01, winG).castShadow = false;
    box(0.07, 1.55, 0.08, walnut, -0.79, 1.8, 0.01, winG).castShadow = false;
    box(0.07, 1.55, 0.08, walnut, 0.79, 1.8, 0.01, winG).castShadow = false;
    box(0.045, 1.4, 0.05, walnut, 0, 1.8, 0.02, winG).castShadow = false;
    box(1.5, 0.045, 0.05, walnut, 0, 1.8, 0.02, winG).castShadow = false;
    box(1.8, 0.06, 0.16, walnut, 0, 1.02, 0.06, winG).castShadow = false;   // sill
    scene.add(winG);
  }
  // the light it pours — a slanted shaft and a warm pool on the boards
  const shaftMat = mat(new T.MeshBasicMaterial({ color: '#f4dfa8', transparent: true, opacity: 0.07, side: T.DoubleSide, depthWrite: false }));
  const shaft = new T.Mesh(geo(new T.PlaneGeometry(1.6, 5.4)), shaftMat);
  shaft.position.set(53.5, 1.7, 43.4); shaft.rotation.x = -1.18;
  scene.add(shaft);
  const patchMat = mat(new T.MeshBasicMaterial({ color: '#f4dfa8', transparent: true, opacity: 0.16, depthWrite: false }));
  const patch = new T.Mesh(geo(new T.CircleGeometry(0.9, 36)), patchMat);
  patch.rotation.x = -Math.PI / 2; patch.scale.set(1, 1.6, 1);
  patch.position.set(53.5, 0.115, 42.4);
  scene.add(patch);
  const winLight = new T.PointLight(0xf2d9a4, 9, 13, 1.8);
  winLight.position.set(53.5, 2.1, 44.4);
  scene.add(winLight);
  let winK = 0, winTarget = 0;

  // ── the reading nook — pieces that materialize in front of you ──
  // each is a group rooted at the floor: arrival = spring scale-up +
  // a small drop, staggered so it reads as building, not popping.
  interface Piece { g: Group; baseY: number; d0: number; started: boolean }
  const pieces: Piece[] = [];
  const piece = (g: Group, d0: number) => {
    g.scale.setScalar(0.001);
    pieces.push({ g, baseY: g.position.y, d0, started: false });
  };
  {
    const rug = new T.Group(); rug.position.set(54.4, 0.115, 41.9);
    box(3.4, 0.03, 2.6, weave, 0, 0, 0, rug).castShadow = false;
    piece(rug, 0); scene.add(rug);

    const shelf = new T.Group(); shelf.position.set(56.4, 0.1, 45.45);
    box(1.6, 2.0, 0.34, walnut, 0, 1.0, 0, shelf);                       // body on the far wall
    box(1.5, 0.05, 0.28, woodDark, 0, 0.55, -0.12, shelf).castShadow = false;
    box(1.5, 0.05, 0.28, woodDark, 0, 1.12, -0.12, shelf).castShadow = false;
    box(1.5, 0.05, 0.28, woodDark, 0, 1.68, -0.12, shelf).castShadow = false;
    piece(shelf, 0.32); scene.add(shelf);

    const books = new T.Group(); books.position.set(56.4, 0.1, 45.4);
    const bookMats = [ivoryWarm, sage, woodDark, winGlowMat];
    [[-0.45, 0.75, -0.16], [-0.28, 0.75, -0.16], [0.3, 0.75, -0.16],
     [-0.3, 1.32, -0.16], [0.42, 1.32, -0.16], [-0.1, 1.88, -0.16]].forEach(([x, y, z], i) => {
      box(0.14, 0.3 + (i % 3) * 0.06, 0.2, bookMats[i % bookMats.length]!, x!, y!, z!, books);
    });
    piece(books, 0.66); scene.add(books);

    const chair = new T.Group(); chair.position.set(54.6, 0.1, 41.4);
    box(0.56, 0.09, 0.54, walnut, 0, 0.45, 0, chair);
    box(0.56, 0.62, 0.08, walnut, 0, 0.9, -0.26, chair);
    box(0.5, 0.06, 0.46, cushionMat, 0, 0.53, 0, chair).castShadow = false;
    for (const [lx, lz] of [[-0.23, -0.22], [0.23, -0.22], [-0.23, 0.22], [0.23, 0.22]] as [number, number][])
      cyl(0.028, 0.028, 0.44, 8, woodDark, lx, 0.22, lz, chair);
    piece(chair, 0.95); scene.add(chair);

    const table = new T.Group(); table.position.set(52.3, 0.1, 41.5);
    cyl(0.3, 0.3, 0.05, 20, walnut, 0, 0.56, 0, table);
    cyl(0.04, 0.05, 0.54, 10, woodDark, 0, 0.28, 0, table);
    cyl(0.18, 0.2, 0.04, 16, woodDark, 0, 0.02, 0, table);
    cyl(0.05, 0.04, 0.09, 12, glowWarm, 0.08, 0.63, 0.05, table).castShadow = false;
    piece(table, 1.24); scene.add(table);

    const lamp = new T.Group(); lamp.position.set(57.4, 0.1, 42.8);
    cyl(0.17, 0.2, 0.05, 16, woodDark, 0, 0.025, 0, lamp);
    cyl(0.025, 0.03, 1.55, 8, woodDark, 0, 0.8, 0, lamp);
    const lampHead = new T.Mesh(geo(new T.SphereGeometry(0.11, 14, 10)), glowWarm);
    lampHead.position.y = 1.62; lamp.add(lampHead);
    const lampLight = new T.PointLight(0xf0d9a8, 0, 7, 1.8);
    lampLight.position.y = 1.66; lamp.add(lampLight);
    piece(lamp, 1.5); scene.add(lamp);
    lamp.userData.light = lampLight;
  }
  const MAT_DUR = 0.9;
  const MAT_TOTAL = 0.32 * 5 + MAT_DUR;
  let matT = -1;                              // <0 idle
  let matCb: ((i: number) => void) | undefined;
  const backOut = (s: number) => { const c = 1.70158, u = s - 1; return 1 + (c + 1) * u * u * u + c * u * u; };
  const cabinG = new T.Group();
  {
    // courtyard ground — garden, not paving
    const fl = box(28, 0.08, 20, mat(new T.MeshStandardMaterial({ color: '#c9bfa4', roughness: 1 })), 58, 0.04, 8, cabinG);
    fl.userData.hit = 'walk'; hits.push(fl);
    // low garden walls — the sky stays in the room
    box(0.4, 1.3, 20, wallMat, 72, 0.65, 8, cabinG);
    box(28, 1.3, 0.4, wallMat, 58, 0.65, 18, cabinG);
    box(28, 1.3, 0.4, wallMat, 58, 0.65, -2, cabinG);
    const warm = new T.PointLight(0xf2d9a4, 14, 20, 1.8);
    warm.position.set(56, 3.4, 8); cabinG.add(warm);

    // ── the cabin (carried over from the first cut) ──
    const cabin = new T.Group();
    cabin.position.set(59, 0, 8);
    cabin.rotation.y = -Math.PI / 2;         // porch + door face west, toward the shared door
    const add = (m: Mesh, parent: THREE_NS.Object3D = cabin) => { m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };
    const stoneM = mat(new T.MeshStandardMaterial({ color: '#9a9284', roughness: 1 }));
    add(new T.Mesh(geo(new T.BoxGeometry(6.2, 0.4, 4.6)), stoneM)).position.y = 0.2;
    add(new T.Mesh(geo(new T.BoxGeometry(5.6, 2.6, 4.0)), wood)).position.y = 1.7;
    const tri = new T.Shape();
    tri.moveTo(-2.8, 0); tri.lineTo(2.8, 0); tri.lineTo(0, 1.22); tri.closePath();
    const gableGeo = geo(new T.ExtrudeGeometry(tri, { depth: 0.12, bevelEnabled: false }));
    add(new T.Mesh(gableGeo, wood)).position.set(0, 3.0, 2.0);
    add(new T.Mesh(gableGeo, wood)).position.set(0, 3.0, -2.12);
    const roof = new T.Group();
    const slabGeo = geo(new T.BoxGeometry(6.4, 0.14, 2.65));
    const slabL = new T.Mesh(slabGeo, woodDark); slabL.rotation.x = 0.55; slabL.position.set(0, 3.62, -1.18);
    const slabR = new T.Mesh(slabGeo, woodDark); slabR.rotation.x = -0.55; slabR.position.set(0, 3.62, 1.18);
    const ridge = new T.Mesh(geo(new T.BoxGeometry(6.4, 0.1, 0.34)), woodDark); ridge.position.set(0, 4.3, 0);
    slabL.castShadow = slabR.castShadow = ridge.castShadow = true;
    roof.add(slabL, slabR, ridge);
    cabin.add(roof);
    add(new T.Mesh(geo(new T.BoxGeometry(0.5, 1.5, 0.5)), stoneM)).position.set(1.7, 4.0, -0.7);
    add(new T.Mesh(geo(new T.BoxGeometry(0.95, 1.9, 0.09)), woodDark)).position.set(-1.2, 1.37, 2.02);
    const winMat = mat(new T.MeshStandardMaterial({ color: '#f4e5bb', roughness: 0.3, emissive: '#efd9a4', emissiveIntensity: 0.8 }));
    add(new T.Mesh(geo(new T.BoxGeometry(1.0, 0.8, 0.07)), winMat)).position.set(1.1, 1.95, 2.02);
    add(new T.Mesh(geo(new T.BoxGeometry(0.07, 0.8, 1.0)), winMat)).position.set(2.82, 1.95, -0.6);
    // the porch — Mom's
    const porch = new T.Group();
    const deckM = new T.Mesh(geo(new T.BoxGeometry(4.4, 0.16, 1.7)), wood); deckM.position.set(0.4, 0.44, 2.9);
    const postGeo = geo(new T.CylinderGeometry(0.07, 0.07, 2.0, 12));
    for (const px of [-1.4, 0.4, 2.2]) {
      const post = new T.Mesh(postGeo, woodDark); post.position.set(px, 1.42, 3.55); porch.add(post);
    }
    const pslab = new T.Mesh(geo(new T.BoxGeometry(4.7, 0.1, 2.0)), woodDark);
    pslab.rotation.x = -0.09; pslab.position.set(0.4, 2.44, 2.95);
    const step = new T.Mesh(geo(new T.BoxGeometry(1.4, 0.14, 0.5)), stoneM); step.position.set(-1.2, 0.2, 3.95);
    porch.add(deckM, pslab, step);
    porch.traverse((o) => { const m = o as Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    cabin.add(porch);
    cabinG.add(cabin);

    // Mom at the porch — teal-lit (the porch faces west, toward the door)
    const mom = new T.Mesh(geo(new T.CapsuleGeometry(0.16, 0.85, 4, 10)),
      mat(new T.MeshStandardMaterial({ color: '#d3dbd7', emissive: '#4fae9f', emissiveIntensity: 0.45, roughness: 0.55 })));
    mom.position.set(55.9, 0.62, 8.2); mom.castShadow = true;
    cabinG.add(mom);

    cabin.updateWorldMatrix(true, true);
    roof.add(outline(T, roof, 0x4a90e0));      // my selection — blue
    porch.add(outline(T, porch, 0x2fb3a6));    // Mom's edit — teal
    cabin.userData.porch = porch;

    anchors.push({ id: 'sel', p: new T.Vector3(57.4, 4.35, 6.1), dist: 14, when: (c) => c.place === 'cabin' });
    anchors.push({ id: 'mom', p: new T.Vector3(55.9, 2.15, 8.2), dist: 14, when: (c) => c.place === 'cabin' });
    anchors.push({ id: 'note', p: new T.Vector3(56.9, 2.5, 6.8), dist: 10, when: (c) => c.place === 'cabin' });
  }
  scene.add(cabinG);

  // ── the veiled creation — on the Main Stage at the plaza's heart ──
  // the unveiling is the brand's signature public moment: the cloth
  // waits at the dais's south edge, the crowd ring all around it
  const unveilPed = new T.Group();
  unveilPed.position.set(0, 0.56, 2.4);
  {
    cyl(0.55, 0.64, 0.9, 48, mat(new T.MeshStandardMaterial({ color: '#cfc7b4', roughness: 0.6 })), 0, 0.45, 0, unveilPed);
    cyl(0.72, 0.78, 0.08, 48, stone, 0, 0.04, 0, unveilPed);
  }
  const profile: [number, number][] = [
    [0.0, 0.0], [0.28, 0.0], [0.33, 0.05], [0.24, 0.13], [0.18, 0.3],
    [0.19, 0.44], [0.26, 0.5], [0.21, 0.55], [0.12, 0.58], [0.0, 0.58],
  ];
  const vesselMat = mat(new T.MeshStandardMaterial({ color: '#f0ead9', roughness: 0.32, metalness: 0.05 }));
  const vessel = new T.Mesh(geo(new T.LatheGeometry(profile.map(([x, y]) => new T.Vector2(x, y)), 56)), vesselMat);
  vessel.position.y = 0.9; vessel.castShadow = true;
  unveilPed.add(vessel);
  const veilGeo = geo(new T.ConeGeometry(0.58, 1.2, 64, 10, true));
  {
    const vp = veilGeo.attributes.position!;
    for (let i = 0; i < vp.count; i++) {
      const vy = vp.getY(i);
      const w = 1 - (vy + 0.6) / 1.2;
      vp.setX(i, vp.getX(i)! + Math.sin(vy * 9 + i * 1.7) * 0.035 * w);
      vp.setZ(i, vp.getZ(i)! + Math.cos(vy * 7 + i * 2.3) * 0.035 * w);
    }
    veilGeo.computeVertexNormals();
  }
  const veilMat = mat(new T.MeshStandardMaterial({
    color: '#e9e4d8', roughness: 0.92, side: T.DoubleSide, transparent: true, opacity: 0.72, depthWrite: false,
  }));
  const veil = new T.Mesh(veilGeo, veilMat);
  const veilBase = 1.46;
  veil.position.y = veilBase; veil.castShadow = true;
  unveilPed.add(veil);
  // the maquette of what you made — when the unveiling carries your own
  // creation, this is what waits under the cloth instead of the vessel
  const nookMini = new T.Group();
  nookMini.visible = false;
  {
    cyl(0.4, 0.44, 0.05, 32, stone, 0, 0.925, 0, nookMini);
    box(0.1, 0.42, 0.34, walnut, 0.14, 1.16, -0.12, nookMini);          // the walnut shelf
    box(0.3, 0.3, 0.03, winGlowMat, -0.1, 1.15, -0.19, nookMini);      // the window, still glowing
    box(0.16, 0.05, 0.16, walnut, -0.04, 1.0, 0.1, nookMini);          // the chair
    box(0.16, 0.18, 0.04, walnut, -0.04, 1.09, 0.03, nookMini);
    cyl(0.012, 0.012, 0.3, 6, woodDark, 0.2, 1.1, 0.13, nookMini);     // the lamp
    const mh = new T.Mesh(geo(new T.SphereGeometry(0.035, 10, 8)), glowWarm);
    mh.position.set(0.2, 1.28, 0.13); nookMini.add(mh);
  }
  unveilPed.add(nookMini);
  let flyObj: THREE_NS.Object3D = vessel;
  unveilPed.userData.hit = 'act:unveil';
  if (!program) hits.push(unveilPed);
  if (program) unveilPed.visible = false;
  scene.add(unveilPed);
  anchors.push({
    id: 'veil', p: new T.Vector3(0, 2.7, 2.4), dist: 9,
    when: (c) => (c.place === 'center' || c.place === 'unveil') && c.unveil === 'idle' && c.prog === 'off',
  });
  anchors.push({
    // in program mode the nook rides slot 0 — its chip sits on that plinth
    id: 'made', p: program ? new T.Vector3(-25 + PROG_SLOTS[0]![0], 1.9, -36 + PROG_SLOTS[0]![1]) : new T.Vector3(-25, 1.9, -36), dist: 10,
    when: (c) => c.place === 'newtoday' && c.made && (c.prog === 'off' || c.progLanded > 0),
  });
  // a key light arrives when the unveiling begins
  const unveilKey = new T.SpotLight(0xfff0d8, 0, 18, 0.7, 0.9, 1.4);
  unveilKey.position.set(3.6, 7.0, 8.2);
  unveilKey.target.position.set(0, 1.3, 2.4);
  unveilKey.castShadow = false;
  scene.add(unveilKey, unveilKey.target);

  // ── the program — five cloths on the dais (?program) ──
  // the same unveiling, staged as a bill: a shallow arc of small
  // pedestals along the dais's audience edge. Each waits under its
  // own cloth, lifts in turn, and flies to a plinth in New Today —
  // the environment paces it (key light, crowd lean), no count UI.
  interface ProgSlot {
    g: Group; obj: THREE_NS.Object3D;
    veil: Mesh; veilMat: THREE_NS.MeshStandardMaterial; veilBase: number;
    veilK: number; flightK: number; from: V3; to: V3; landed: boolean;
  }
  const progSlots: ProgSlot[] = [];
  if (program) {
    // five plinths wait on the New Today shelf — the front row,
    // clear of yesterday's piece and the landing ring behind it
    PROG_SLOTS.forEach(([sx, sz]) => {
      cyl(0.3, 0.36, 0.7, 24, ivory, sx, 0.53 + 0.35, sz, newToday);
    });
    const progBrass = mat(new T.MeshStandardMaterial({ color: '#d9b57e', metalness: 0.75, roughness: 0.28, emissive: '#a97f3f', emissiveIntensity: 0.22 }));
    const progCopper = mat(new T.MeshStandardMaterial({ color: '#c9885c', metalness: 0.8, roughness: 0.32, emissive: '#8a4b28', emissiveIntensity: 0.2 }));
    const progSage = mat(new T.MeshStandardMaterial({ color: '#8a9a7b', roughness: 0.8 }));
    const progPedMat = mat(new T.MeshStandardMaterial({ color: '#cfc7b4', roughness: 0.6 }));
    // one cloth shape, jittered the same way as the single veil's
    const progVeilGeo = geo(new T.ConeGeometry(0.52, 1.1, 56, 8, true));
    {
      const vp = progVeilGeo.attributes.position!;
      for (let i = 0; i < vp.count; i++) {
        const vy = vp.getY(i);
        const w = 1 - (vy + 0.55) / 1.1;
        vp.setX(i, vp.getX(i)! + Math.sin(vy * 9 + i * 1.7) * 0.03 * w);
        vp.setZ(i, vp.getZ(i)! + Math.cos(vy * 7 + i * 2.3) * 0.03 * w);
      }
      progVeilGeo.computeVertexNormals();
    }
    // the five creations — distinct silhouettes + palettes so each
    // reads as different work on the bill
    const mkObj: (() => THREE_NS.Object3D)[] = [
      () => {  // Morning Vessel — the lathe, ivory
        const m = new T.Mesh(geo(new T.LatheGeometry(profile.map(([x, y]) => new T.Vector2(x, y)), 44)), vesselMat);
        m.castShadow = true; return m;
      },
      () => {  // Overhand Knot — brass
        const m = new T.Mesh(geo(new T.TorusKnotGeometry(0.19, 0.065, 100, 14)), progBrass);
        m.castShadow = true; return m;
      },
      () => {  // Cloud Tower — stacked titanium + a warm tip
        const g = new T.Group();
        box(0.44, 0.3, 0.44, ti, 0, 0.15, 0, g);
        box(0.3, 0.34, 0.3, ti, 0, 0.47, 0, g);
        box(0.18, 0.5, 0.18, ti, 0, 0.88, 0, g);
        const tip = new T.Mesh(geo(new T.SphereGeometry(0.09, 12, 8)), glowWarm);
        tip.position.y = 1.2; g.add(tip);
        return g;
      },
      () => {  // Ring, twice — two interlocked copper rings
        const g = new T.Group();
        const rg = geo(new T.TorusGeometry(0.22, 0.065, 14, 48));
        const a = new T.Mesh(rg, progCopper); a.position.set(-0.11, 0.3, 0); a.rotation.y = 0.5;
        const b = new T.Mesh(rg, progCopper); b.position.set(0.13, 0.34, 0); b.rotation.y = -0.55; b.rotation.z = 0.35;
        a.castShadow = b.castShadow = true;
        g.add(a, b); return g;
      },
      () => {  // Form Study no. 5 — the cone that leans, sage
        const m = new T.Mesh(geo(new T.ConeGeometry(0.34, 0.74, 4)), progSage);
        m.rotation.y = Math.PI / 4; m.rotation.z = 0.12;
        m.castShadow = true; return m;
      },
    ];
    const restY = [0.93, 1.17, 0.9, 0.9, 1.27];
    for (let i = 0; i < PROG_SLOTS.length; i++) {
      const th = Math.PI / 2 + (i - 2) * 0.62;      // arc bulging toward the crowd
      const px = Math.cos(th) * 2.7, pz = Math.sin(th) * 2.7;
      const g = new T.Group(); g.position.set(px, 0.56, pz);
      cyl(0.42, 0.5, 0.9, 36, progPedMat, 0, 0.45, 0, g);
      cyl(0.56, 0.62, 0.07, 36, stone, 0, 0.035, 0, g);
      const obj = mkObj[i]!();
      obj.position.y = restY[i]!;
      obj.userData.hit = `progview:${i}`;
      g.add(obj);
      const vm = mat(new T.MeshStandardMaterial({
        color: '#e9e4d8', roughness: 0.92, side: T.DoubleSide, transparent: true, opacity: 0.72, depthWrite: false,
      }));
      const v = new T.Mesh(progVeilGeo, vm);
      const veilBase = 1.45;
      v.position.y = veilBase; v.castShadow = true;
      g.add(v);
      g.userData.hit = 'act:unveil';
      scene.add(g);
      hits.push(g, obj);
      progSlots.push({
        g, obj, veil: v, veilMat: vm, veilBase,
        veilK: 0, flightK: -1, landed: false,
        from: new T.Vector3(), to: new T.Vector3(),
      });
      // the name chip waits at its landing plinth until it lands
      anchors.push({
        id: `prog-${i}`, p: new T.Vector3(-25 + PROG_SLOTS[i]![0], 1.8, -36 + PROG_SLOTS[i]![1]), dist: 12,
        when: (c) => c.place === 'newtoday' && c.progLanded > i && !(i === 0 && c.made),
      });
    }
    anchors.push({
      id: 'progveil', p: new T.Vector3(0, 2.75, 1.4), dist: 10,
      when: (c) => (c.place === 'center' || c.place === 'unveil') && c.prog === 'idle',
    });
    anchors.push({
      id: 'progdone', p: new T.Vector3(0, 2.4, 0.6), dist: 10,
      when: (c) => (c.place === 'center' || c.place === 'unveil') && c.prog === 'done',
    });
  }

  // ══════════ THE ARCHIVE — a colonnade timeline ══════════
  {
    const g = new T.Group(); g.position.set(0, 0, -46);
    // two column rows + a beam — a memory portico
    for (let x = -14; x <= 14; x += 4) {
      cyl(0.18, 0.22, 4.4, 14, ivory, x, 2.2, -1.8, g);
      cyl(0.18, 0.22, 4.4, 14, ivory, x, 2.2, 1.8, g);
    }
    box(30.5, 0.4, 4.6, ivory, 0, 4.7, 0, g);
    box(29.5, 0.1, 4.0, glowWarm, 0, 4.45, 0, g).castShadow = false;
    const padA = box(30, 0.08, 4.4, stone, 0, 0.04, 0, g);
    padA.userData.hit = 'walk'; hits.push(padA);
    ARCHIVE_X.forEach((x, i) => {
      const p = new T.Group(); p.position.set(x, 0, 0);
      cyl(0.34, 0.42, 1.0, 24, ivory, 0, 0.5, 0, p);
      const m = new T.Mesh(
        i === 3
          ? geo(new T.IcosahedronGeometry(0.3, 0))
          : geo(new T.TorusKnotGeometry(0.13, 0.045, 90, 12)),
        mat(new T.MeshStandardMaterial({ color: '#d9b57e', metalness: 0.7, roughness: 0.3, emissive: '#b98a4a', emissiveIntensity: 0.2 + i * 0.12 })),
      );
      m.position.y = 1.35; m.castShadow = true; m.userData.spin = 0.3;
      spinners.push(m);
      p.add(m);
      p.userData.hit = 'act:otd';
      hits.push(p);
      g.add(p);
      anchors.push({ id: `arch-${i}`, p: new T.Vector3(x, 1.85, -46), dist: 11, when: (c) => c.place === 'archive' });
    });
    anchors.push({ id: 'otd', p: new T.Vector3(0, 3.9, -46), dist: 12, when: (c) => c.place === 'archive' });
    scene.add(g);
  }

  // ══════════ DYNAMICS ══════════
  let dusk = 0, lastEl = DAY_EL;
  let now_t = 0;
  const vel = new T.Vector3();
  const flightFrom = new T.Vector3(0, 1.46, 2.4);
  const flightTo = new T.Vector3(-25, 1.25, -36);
  let flightK = -1;                       // <0 idle, 0..1 flying
  let veilK = 0;

  const city: City = {
    scene, hits, anchors,
    setDusk(k) { dusk = k; },
    exposure() { return 1.12 - dusk * 0.35; },
    crowdPulse(kind) { pulses.push({ t0: now_t, speed: kind === 'applause' ? 10 : 6.5, band: kind === 'applause' ? 1.5 : 2.4 }); },
    gather(k) { gatherK = k; },
    openDoor(id, k) { const d = doors.get(id); if (d) d.target = k; },
    doorState(id) { return doors.get(id)?.openK ?? 0; },
    setVeil(k) { veilK = k; },
    setFlight(k) { flightK = k; },
    setProgVeil(i, k) { const s = progSlots[i]; if (s) s.veilK = k; },
    setProgFlight(i, k) {
      const s = progSlots[i];
      if (!s || s.landed) return;
      if (s.flightK < 0) {
        // freeze the span at launch: pedestal top → its own plinth
        // in New Today, keeping the same sit the cloth covered
        s.from.copy(s.g.position).add(s.obj.position);
        s.to.set(-25 + PROG_SLOTS[i]![0], 1.23 + s.obj.position.y - 0.9, -36 + PROG_SLOTS[i]![1]);
      }
      s.flightK = k;
    },
    materialize(onPiece, instant) {
      matCb = onPiece;
      for (const p of pieces) { p.started = false; p.g.scale.setScalar(0.001); p.g.position.y = p.baseY + 0.5; }
      matT = instant ? 99 : 0;
      return MAT_TOTAL;
    },
    growWindow() { winTarget = Math.min(1, winTarget + 0.5); },
    setUnveilObject(kind) {
      const nook = kind === 'nook';
      if (program && progSlots.length) {
        // in the program your creation goes first — slot 0's cloth
        // covers the nook maquette instead of the vessel
        if (nook) {
          const s0 = progSlots[0]!;
          s0.obj.visible = false;
          nookMini.position.y = 0;
          s0.g.add(nookMini);
          nookMini.visible = true;
          nookMini.userData.hit = 'progview:0';
          hits.push(nookMini);
          s0.obj = nookMini;
        }
        return;
      }
      vessel.visible = !nook;
      nookMini.visible = nook;
      flyObj = nook ? nookMini : vessel;
    },
    unveilDone() { /* the vessel rests in New Today; the stage pedestal stays bare */ },

    update(t, dt, cam) {
      now_t = t;
      // sky + sun track the dusk schedule (Live moves the sun down)
      const el = DAY_EL - dusk * 18;
      if (Math.abs(el - lastEl) > 0.05) {
        sky.setSun(el, DAY_AZ);
        sky.update();
        if (scene.environment !== sky.env) scene.environment = sky.env;
        lastEl = el;
      }
      aerial.u.sunDir.value.copy(sky.sunDir);
      sun.position.copy(sky.sunDir).multiplyScalar(300);
      sun.intensity = 2.6 * (1 - dusk * 0.78);
      hemi.intensity = 1.05 * (1 - dusk * 0.55);
      stageGlow.intensity = 18 + dusk * 46 + gatherK * 8;
      (scene.fog as THREE_NS.Fog).color.lerpColors(fogDay, fogDusk, dusk);

      clouds.update(t, cam);

      // crowd — wander, gather for the premiere, ride applause waves
      for (let i = 0; i < N; i++) {
        const f = figures[i]!;
        f.th += f.sp * dt;
        const r = f.r0 - gatherK * (f.r0 - 5.6);
        if (Math.sin(f.th) * r > 4.4 && gatherK < 0.5) f.sp = -f.sp;
        // applause — a wavefront of lift + warm color
        let lift = 0, lit = 0;
        for (const p of pulses) {
          const front = (t - p.t0) * p.speed;
          if (front > 20) continue;
          const d2 = (f.r0 - front) / p.band;
          const k2 = Math.exp(-d2 * d2);
          lift += k2 * 0.4; lit = Math.max(lit, k2);
        }
        f.lift += (lift - f.lift) * Math.min(1, dt * 10);
        crowdDummy.position.set(
          Math.cos(f.th) * r,
          (0.6 + Math.sin(t * 1.05 + f.ph) * 0.045) * f.s + f.lift,
          Math.sin(f.th) * r,
        );
        crowdDummy.scale.setScalar(f.s);
        crowdDummy.rotation.y = -f.th;
        crowdDummy.updateMatrix();
        crowd.setMatrixAt(i, crowdDummy.matrix);
        if (lit > 0.01 || f.lift > 0.01) {
          crowdColor.copy(f.tone).lerp(crowdGold, Math.min(1, lit * 1.2));
          crowd.setColorAt(i, crowdColor);
        } else crowd.setColorAt(i, f.tone);
      }
      crowd.instanceMatrix.needsUpdate = true;
      if (crowd.instanceColor) crowd.instanceColor.needsUpdate = true;
      for (let i = pulses.length - 1; i >= 0; i--) if ((t - pulses[i]!.t0) * pulses[i]!.speed > 22) pulses.splice(i, 1);

      // clusters grow — members sprout on a slow round-robin
      for (const c of clusterHandles) {
        const n = c.members.length;
        const cycle = 12;                    // seconds per full growth loop
        const tt = (t + c.i * 4.7) % cycle;
        c.members.forEach((m, i) => {
          const age = tt - (i / n) * cycle * 0.7;
          const k = smooth(0, 1.2, age);     // rising
          const sway = Math.sin(t * 0.8 + i * 1.9) * 0.015;
          m.scale.setScalar(Math.max(0.001, 0.15 + 0.85 * k));
          m.position.y = (m.userData.baseY as number) + sway;
        });
      }

      // Mom's patient edit on the porch
      const porch = (cabinG.children.find((o) => o.userData.porch)?.userData.porch) as Group | undefined;
      if (porch) {
        porch.position.x = Math.sin(t * 0.55) * 0.045;
        porch.position.z = Math.max(0, Math.sin(t * 0.28)) * 0.08;
      }

      // doors ease toward their targets
      for (const [, d] of doors) {
        d.openK += (d.target - d.openK) * Math.min(1, dt * 5);
        d.group.rotation.y = d.openK * 1.35;
      }

      // the materialize — pieces ease in staggered, spring-settled
      if (matT >= 0) {
        matT += dt;
        pieces.forEach((p, i) => {
          const s = Math.min(1, Math.max(0, (matT - p.d0) / MAT_DUR));
          if (s > 0 && !p.started) { p.started = true; matCb?.(i); }
          const e = backOut(s);
          p.g.scale.setScalar(Math.max(0.001, e));
          p.g.position.y = p.baseY + (1 - e) * 0.5;
          const li = p.g.userData.light as THREE_NS.PointLight | undefined;
          if (li) li.intensity = 5 * s;
          if (s >= 1) { p.g.scale.setScalar(1); p.g.position.y = p.baseY; }
        });
        if (matT > MAT_TOTAL + 1) matT = -1;
      }

      // the window grows when asked — glass, frame, shaft, pool, light
      winK += (winTarget - winK) * Math.min(1, dt * 3.2);
      if (winK > 0.001) {
        winG.scale.x = 1 + winK * 0.8;
        shaft.scale.x = 1 + winK * 0.8;
        shaftMat.opacity = 0.07 + winK * 0.07;
        patch.scale.x = 1 + winK * 1.1;
        patchMat.opacity = 0.16 + winK * 0.08;
        winLight.intensity = 9 + winK * 9;
      }

      // the veil lifts
      veil.position.y = veilBase + veilK * 2.6;
      veil.rotation.y = veilK * 0.9;
      veil.scale.x = veil.scale.z = 1 + veilK * 0.12;
      veilMat.opacity = 0.72 * (1 - veilK);
      veil.visible = veilK < 1;

      // the program — per-cloth lift, per-creation flight; the key
      // light follows whichever pedestal is mid-reveal so the quiet
      // hold between lifts reads as a held breath, not dead time
      let progActive: ProgSlot | null = null;
      for (const s of progSlots) {
        s.veil.position.y = s.veilBase + s.veilK * 2.2;
        s.veil.rotation.y = s.veilK * 0.9;
        s.veil.scale.x = s.veil.scale.z = 1 + s.veilK * 0.12;
        s.veilMat.opacity = 0.72 * (1 - s.veilK);
        s.veil.visible = s.veilK < 1;
        if (s.veilK > 0.02 && !s.landed) progActive = s;
        if (s.flightK >= 0) {
          const k = s.flightK;
          vel.copy(s.from).lerp(s.to, k);
          vel.y = s.from.y + (s.to.y - s.from.y) * k + Math.sin(k * Math.PI) * 5.2;
          s.obj.position.set(vel.x - s.g.position.x, vel.y - s.g.position.y, vel.z - s.g.position.z);
          s.obj.rotation.y = k * 6;
          if (k >= 1) {
            // land it on its own plinth — re-parent at the world spot
            scene.attach(s.obj);
            s.obj.position.copy(s.to);
            s.obj.rotation.set(0, 0.6, 0);
            s.flightK = -1; s.landed = true;
          }
        }
      }
      if (progActive) unveilKey.target.position.set(progActive.g.position.x, 1.3, progActive.g.position.z);
      unveilKey.intensity = veilK > 0.02 || progActive ? 55 : 0;

      // the flight to New Today — the vessel, or the nook you just made
      if (flightK >= 0) {
        const k = flightK;
        vel.copy(flightFrom).lerp(flightTo, k);
        vel.y = flightFrom.y + (flightTo.y - flightFrom.y) * k + Math.sin(k * Math.PI) * 6;
        flyObj.position.set(vel.x - unveilPed.position.x, vel.y - unveilPed.position.y, vel.z - unveilPed.position.z);
        flyObj.rotation.y = k * 6;
        if (k >= 1) {
          // land it on the shelf — re-parent at the world spot
          scene.attach(flyObj);
          flyObj.position.copy(flightTo);
          flyObj.rotation.set(0, 0.6, 0);
          flightK = -1;
        }
      }

      // idle spins
      artifact.rotation.y = t * 0.4;
      for (const o of spinners) o.rotation.y = t * (o.userData.spin as number);
    },

    dispose() {
      sky.dispose(); clouds.dispose();
      for (const d of disc) d.dispose();
      scene.traverse((o) => {
        const m = o as Mesh;
        if (m.isMesh) { m.geometry?.dispose(); }
      });
    },
  };
  return city;
}
