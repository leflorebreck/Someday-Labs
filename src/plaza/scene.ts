// ─────────────────────────────────────────────────────────────
// PLAZA SCENE — the Center, drawn. Daylight, human architecture:
// a colonnade of arches around a glowing Main Stage, light
// pathways out to the rim districts, and one quiet door-marker
// per published creation. Ivory / titanium / warm stone — the
// shell's palette in three dimensions, no sky-city blocks.
//
// Everything is procedural and deterministic — the same layout
// draws the same plaza. Marker count is O(spots); pedestals,
// slabs and glow-frames are instanced so 50+ creations stay a
// handful of draw calls.
// ─────────────────────────────────────────────────────────────

import * as THREE from 'three';
import type { ColliderSeg } from '../core/avatar';
import { boxSegs } from '../space/walk';
import { steps, venues } from './venues';
import {
  STAGE, STAGE_PED, NEW_TODAY_R, COLONNADE_R, RIM_R, GATE_R,
  districtAngle, type PlazaLayout, type PlazaSpot,
} from './placement';

// ── palette — the shell tokens as daylight ───────────────────
const STONE = new THREE.Color('#d9d2c4');        // warm ivory paving
const STONE_DEEP = new THREE.Color('#c7bfae');   // tread / dais
const COLUMN = new THREE.Color('#e4ded1');
const GLOW = new THREE.Color('#f2e3c2');         // the stage's warm light (not First Light — that's UI)
const SKY_TOP = new THREE.Color('#6694bc');
const SKY_HORIZON = new THREE.Color('#ffe9ce');

export interface PlazaSceneHandle {
  group: THREE.Group;
  colliders: ColliderSeg[];
  /** the face a snapshot's poster goes on — slug → plane */
  posterFace(slug: string): THREE.Mesh | null;
  /** raycast targets for click-to-enter, in spots order */
  hitTargets(): THREE.Object3D[];
  spotOf(hit: THREE.Intersection): string | null;
  dispose(): void;
}

const mat = {
  stone: new THREE.MeshStandardMaterial({ color: STONE, roughness: 0.96, metalness: 0 }),
  tread: new THREE.MeshStandardMaterial({ color: STONE_DEEP, roughness: 0.9, metalness: 0 }),
  column: new THREE.MeshStandardMaterial({ color: COLUMN, roughness: 0.85, metalness: 0 }),
  slab: new THREE.MeshStandardMaterial({ color: '#ece7da', roughness: 0.7, metalness: 0 }),
  glow: new THREE.MeshBasicMaterial({ color: GLOW }),
  path: new THREE.MeshBasicMaterial({ color: GLOW, transparent: true, opacity: 0.34 }),
};

/** gradient dome — sky as light, not imagery */
function skyDome(): THREE.Mesh {
  const g = new THREE.SphereGeometry(320, 24, 16);
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: SKY_TOP }, horizon: { value: SKY_HORIZON } },
    vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `uniform vec3 top, horizon; varying vec3 vP;
      void main(){
        vec3 ray = normalize(vP);
        float t = 1. - exp(-3.5 * max(0., ray.y));
        float alignment = max(0., dot(ray, normalize(vec3(-.85,.58,-.68))));
        vec3 sky = mix(horizon, top, t);
        sky += vec3(1.,.74,.42) * (.45 * pow(alignment, 9.) + 1.3 * pow(alignment, 210.));
        gl_FragColor = vec4(sky, 1.);
        #include <colorspace_fragment>
      }`,
  });
  const dome = new THREE.Mesh(g, m);
  dome.name = 'sky';
  return dome;
}

// A repeatable two-metre limestone module. One texture and one draw for the
// entire court, including the cut joints and the small variations between slabs.
function paving() {
  const size = 512;
  const data = new Uint8Array(size * size * 4);
  let seed = 41;
  const noise = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x + (y % 256 < 128 ? 128 : 0)) % size;
    const tile = Math.floor(u / 256) + 2 * Math.floor(y / 128);
    const joint = u % 256 === 0 || y % 128 === 0;
    const vein = Math.sin(x * Math.PI / 64 + 2 * Math.sin(y * Math.PI / 128));
    const tone = 237 + Math.sin(tile * 17) * 5 + vein * 2 + (noise() - 0.5) * 12 - (joint ? 48 : 0);
    const i = 4 * (y * size + x);
    data[i] = data[i + 1] = data[i + 2] = tone;
    data[i + 3] = 255;
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(190 / 4, 190 / 4);
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function ring(r0: number, r1: number, y: number, color = GLOW, opacity = 0.5): THREE.Mesh {
  const g = new THREE.RingGeometry(r0, r1, 96);
  const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity });
  const mesh = new THREE.Mesh(g, m);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = y;
  return mesh;
}

/** a light pathway — a hairline of light leading somewhere, no
    signage, per the one-world spec */
function pathStrip(fromR: number, toR: number, angle: number): THREE.Mesh {
  const len = toR - fromR;
  const g = new THREE.PlaneGeometry(1.05, len);
  const mesh = new THREE.Mesh(g, mat.path);
  mesh.rotation.x = -Math.PI / 2;
  mesh.rotation.z = -angle;   // plane's local +y runs the length; aim it along angle
  const mid = (fromR + toR) / 2;
  mesh.position.set(mid * Math.sin(angle), 0.025, -mid * Math.cos(angle));
  return mesh;
}

/** an arch — half-torus standing vertical. The colonnade and the
    district gates are the same grammar at two scales. */
function arch(radius: number, tube: number, material: THREE.Material): THREE.Mesh {
  const g = new THREE.TorusGeometry(radius, tube, 10, 28, Math.PI);
  return new THREE.Mesh(g, material);
}

const SEG4 = (x: number, z: number, hx: number, hz: number, yaw: number, y0: number, h: number) =>
  boxSegs(x, z, hx, hz, yaw, y0, h) ?? [];

/** the whole place for a layout. Rebuilt wholesale when the feed
    changes — 200 markers is still a sub-millisecond layout solve
    and a few instanced draws. */
export function buildPlazaScene(layout: PlazaLayout): PlazaSceneHandle {
  const group = new THREE.Group();
  group.name = 'plaza';
  const colliders: ColliderSeg[] = [];
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { geometry?: THREE.BufferGeometry; material?: THREE.Material | THREE.Material[] }>(m: T): T => {
    if (m.geometry) disposables.push(m.geometry);
    const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
    for (const x of mats) if (!Object.values(mat).includes(x as never)) disposables.push(x);
    return m;
  };

  // ── light — a late-afternoon sun, honest and warm ──
  const hemi = new THREE.HemisphereLight(0xd6e7ff, 0xc3a889, 1.35);
  const sun = new THREE.DirectionalLight(0xffe3ba, 2.65);
  sun.position.set(-85, 58, -68);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -72, right: 72, top: 72, bottom: -72, near: 8, far: 220 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = 0.035;
  sun.shadow.bias = -0.00018;
  sun.shadow.radius = 2;
  disposables.push(sun.shadow);
  group.add(hemi, sun, track(skyDome()));

  // ── ground + inlay rings ──
  const limestone = mat.stone.clone();
  limestone.map = paving();
  disposables.push(limestone.map);
  const ground = track(new THREE.Mesh(new THREE.CircleGeometry(95, 96), limestone));
  ground.receiveShadow = true;
  ground.rotation.x = -Math.PI / 2;
  group.add(ground);
  group.add(track(ring(NEW_TODAY_R - 0.5, NEW_TODAY_R + 0.5, 0.02, GLOW, 0.28)));
  group.add(track(ring(COLONNADE_R - 1.6, COLONNADE_R + 1.6, 0.018, new THREE.Color('#b9b2a2'), 0.4)));
  group.add(track(ring(RIM_R - 5, RIM_R + 14, 0.012, new THREE.Color('#b9b2a2'), 0.12)));

  // ── the Main Stage — a low dais under a glowing proscenium ──
  const dais = track(new THREE.Mesh(new THREE.CylinderGeometry(6.4, 6.9, 0.35, 56), mat.tread));
  dais.position.set(STAGE.x, 0.175, STAGE.z);
  const glowDisc = track(new THREE.Mesh(new THREE.CircleGeometry(5.2, 48), new THREE.MeshBasicMaterial({ color: GLOW, transparent: true, opacity: 0.3 })));
  glowDisc.rotation.x = -Math.PI / 2;
  glowDisc.position.set(STAGE.x, 0.36, STAGE.z);
  const glowRing = track(new THREE.Mesh(new THREE.TorusGeometry(5.4, 0.07, 8, 72), mat.glow));
  glowRing.rotation.x = Math.PI / 2;
  glowRing.position.set(STAGE.x, 0.42, STAGE.z);
  const stageArch = track(arch(4.4, 0.2, mat.column));
  stageArch.position.set(STAGE.x, 0.35, STAGE.z);   // spans the dais, chord along x
  const archGlow = track(arch(4.0, 0.05, mat.glow));
  archGlow.position.set(STAGE.x, 0.35, STAGE.z + 0.01);
  const stageLight = new THREE.PointLight(0xffe9c0, 60, 30, 1.8);
  stageLight.position.set(STAGE.x, 4.2, STAGE.z);
  group.add(dais, glowDisc, glowRing, stageArch, archGlow, stageLight);

  // ── the colonnade — instanced columns + arch lintels ──
  const COLS = 28;
  const colGeom = new THREE.CylinderGeometry(0.3, 0.36, 6.4, 24);
  const capGeom = new THREE.BoxGeometry(0.9, 0.28, 0.9);
  const columns = new THREE.InstancedMesh(colGeom, mat.column, COLS);
  const caps = new THREE.InstancedMesh(capGeom, mat.column, COLS);
  const lintelGeom = new THREE.TorusGeometry(Math.PI * COLONNADE_R / COLS, 0.16, 8, 18, Math.PI);
  const lintels = new THREE.InstancedMesh(lintelGeom, mat.column, COLS);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(1, 1, 1), P = new THREE.Vector3();
  for (let i = 0; i < COLS; i++) {
    // Center the south arrival walk under an arch rather than on a column.
    const a = ((i + 0.5) / COLS) * Math.PI * 2;
    const x = COLONNADE_R * Math.sin(a), z = -COLONNADE_R * Math.cos(a);
    M.compose(P.set(x, 3.2, z), Q.identity(), S); columns.setMatrixAt(i, M);
    M.compose(P.set(x, 6.55, z), Q, S); caps.setMatrixAt(i, M);
    // lintel arcs to the next column — chord along the tangent at
    // the midpoint angle: rotateY = −a2 turns local +x tangential
    const a2 = ((i + 1) / COLS) * Math.PI * 2;
    const mx = COLONNADE_R * Math.sin(a2), mz = -COLONNADE_R * Math.cos(a2);
    Q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -a2);
    M.compose(P.set(mx, 6.4, mz), Q, S); lintels.setMatrixAt(i, M);
    colliders.push({ x0: x, z0: z, x1: x, z1: z, y: 0, h: 6.4 });   // a point-seg — the capsule rounds it into a column
  }
  group.add(columns, caps, lintels);
  disposables.push(colGeom, capGeom, lintelGeom);

  const doors = venues.map(v => {
    const bay = new THREE.Group();
    bay.position.set(v.x, 0, v.z);
    bay.rotation.y = v.yaw;
    group.add(bay);
    for (const { depth, height } of steps) {
      const tread = track(new THREE.Mesh(new THREE.BoxGeometry(4, height, depth), mat.tread));
      tread.position.set(0, height / 2, depth / 2);
      bay.add(tread);
    }
    const sign = document.createElement('canvas');
    sign.width = 512; sign.height = 768;
    const ctx = sign.getContext('2d')!;
    const gradient = ctx.createLinearGradient(0, 0, 0, 768);
    gradient.addColorStop(0, v.color); gradient.addColorStop(1, '#19191c');
    ctx.fillStyle = gradient; ctx.fillRect(0, 0, 512, 768);
    ctx.strokeStyle = ctx.fillStyle = '#ffebc8'; ctx.lineWidth = 3; ctx.textAlign = 'center';
    ctx.strokeRect(18, 18, 476, 732);
    ctx.font = '64px Georgia'; ctx.fillText(v.room, 256, 414);
    for (let j = 0; j < 12; j++) {
      ctx.beginPath(); ctx.ellipse(256, 235, 89, 24, j * Math.PI / 12, 0, Math.PI * 2); ctx.stroke();
    }
    const map = new THREE.CanvasTexture(sign);
    map.colorSpace = THREE.SRGBColorSpace;
    disposables.push(map);
    const door = track(new THREE.Mesh(new THREE.BoxGeometry(3.6, 5.4, .16), new THREE.MeshBasicMaterial({ map })));
    door.position.y = 3.34;
    door.userData.room = v.room;
    bay.add(door);
    colliders.push(...SEG4(v.x, v.z, 1.8, .08, -v.yaw, 0, 6));
    return door;
  });

  // ── rim districts — terrace, pathway, gate ──
  for (const d of layout.districts) {
    const a = districtAngle(d, layout.districts);
    const [gx, gz] = [GATE_R * Math.sin(a), -GATE_R * Math.cos(a)];
    group.add(track(pathStrip(8, GATE_R - 5, a)));
    const terrace = track(new THREE.Mesh(new THREE.CircleGeometry(11, 40), mat.tread));
    terrace.rotation.x = -Math.PI / 2;
    const [tx, tz] = [RIM_R * Math.sin(a), -RIM_R * Math.cos(a)];
    terrace.position.set(tx, 0.015, tz);
    group.add(terrace);
    // the gate — two pylons + a standing arch, emissive seam
    const post = new THREE.BoxGeometry(0.5, 6.4, 0.5);
    const tangent = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    for (const s of [-1, 1]) {
      const p = track(new THREE.Mesh(post, mat.column));
      p.position.set(gx + tangent.x * 3.4 * s, 3.2, gz + tangent.z * 3.4 * s);
      group.add(p);
      colliders.push({ x0: p.position.x, z0: p.position.z, x1: p.position.x, z1: p.position.z, y: 0, h: 6.4 });
    }
    const gate = track(arch(3.4, 0.22, mat.column));
    gate.position.set(gx, 0.1, gz);
    gate.rotation.y = -a;                // chord along the tangent — you pass through toward the stage
    const gateGlow = track(arch(3.05, 0.05, mat.glow));
    gateGlow.position.copy(gate.position);
    gateGlow.rotation.y = gate.rotation.y;
    group.add(gate, gateGlow);
    disposables.push(post);
  }
  // the walk in from the south — a pathway home, not a district
  group.add(track(pathStrip(8, GATE_R - 6, Math.PI)));

  // ── the markers — one door per published creation ──
  const spots = layout.spots;
  const pedGeom = new THREE.BoxGeometry(1.35, 0.42, 0.62);
  const slabGeom = new THREE.BoxGeometry(1.12, 2.1, 0.09);
  const frameGeom = new THREE.PlaneGeometry(1.3, 2.28);
  const glowMat = new THREE.MeshBasicMaterial({ color: GLOW, transparent: true, opacity: 0.4, side: THREE.DoubleSide });
  const peds = new THREE.InstancedMesh(pedGeom, mat.tread, Math.max(1, spots.length));
  const slabs = new THREE.InstancedMesh(slabGeom, mat.slab, Math.max(1, spots.length));
  const frames = new THREE.InstancedMesh(frameGeom, glowMat, Math.max(1, spots.length));
  const E = new THREE.Euler();
  const faces = new Map<string, THREE.Mesh>();
  const posterGeom = new THREE.PlaneGeometry(1.0, 1.28);
  spots.forEach((s, i) => {
    E.set(0, s.yaw, 0); Q.setFromEuler(E);
    const scale = s.fresh ? 0.92 : 1;
    M.compose(P.set(s.x, 0.21, s.z), Q, S.set(scale, 1, scale)); peds.setMatrixAt(i, M);
    M.compose(P.set(s.x, 0.42 + 1.05 * scale, s.z), Q, S.set(scale, scale, 1)); slabs.setMatrixAt(i, M);
    M.compose(P.set(s.x - Math.sin(s.yaw) * 0.075 * scale, 0.42 + 1.05 * scale, s.z - Math.cos(s.yaw) * 0.075 * scale), Q, S.set(scale, scale, scale));
    frames.setMatrixAt(i, M);
    // a poster plane is only spent when a poster exists — the view
    // fills its material; till then it stays invisible
    const face = new THREE.Mesh(posterGeom, new THREE.MeshStandardMaterial({ color: '#f3efe5', roughness: 0.6 }));
    face.visible = false;
    face.position.set(s.x + Math.sin(s.yaw) * 0.06 * scale, 0.42 + 1.18 * scale, s.z + Math.cos(s.yaw) * 0.06 * scale);
    face.rotation.y = s.yaw;
    face.scale.setScalar(scale);
    face.userData.slug = s.slug;
    faces.set(s.slug, face);
    disposables.push(face.material as THREE.Material);
    group.add(face);
    colliders.push(...SEG4(s.x, s.z, 0.62 * scale, 0.3, s.yaw, 0, 2.4));
  });
  group.add(peds, slabs, frames);
  group.traverse(object => {
    if (object instanceof THREE.Mesh && object.material instanceof THREE.MeshStandardMaterial) {
      object.receiveShadow = true;
      object.castShadow = object !== ground && !(object.geometry instanceof THREE.CircleGeometry);
    }
  });
  disposables.push(pedGeom, slabGeom, frameGeom, posterGeom, glowMat);
  peds.count = slabs.count = frames.count = spots.length;

  return {
    group,
    colliders,
    posterFace: (slug) => faces.get(slug) ?? null,
    hitTargets: () => [slabs, peds, ...faces.values(), ...doors],
    spotOf: (hit) => hit.instanceId !== undefined && spots[hit.instanceId] ? spots[hit.instanceId]!.slug
      : (hit.object.userData.slug as string | undefined) ?? null,
    dispose: () => {
      for (const d of disposables) d.dispose();
      frames.dispose(); peds.dispose(); slabs.dispose();
      columns.dispose(); caps.dispose(); lintels.dispose();
    },
  };
}

// ── the premiere — a creation waiting under its cloth ─────────
// A small pedestal on the dais's south edge carrying the work's
// face — the same poster its door-marker wears — under an opaque
// cloth. The view lifts the cloth, holds the reveal, then flies
// the card to the marker where the creation already stands.
export interface PremiereHandle {
  group: THREE.Group;
  /** the cloth — rises, spins, fades as the lift runs */
  veil: THREE.Mesh;
  veilMat: THREE.MeshStandardMaterial;
  /** rest height of the cloth */
  veilBase: number;
  /** the creation's face — the poster texture lands here */
  face: THREE.Mesh;
  /** the card's backing — flies with it */
  backing: THREE.Mesh;
  /** materials faded out during the departure flight */
  fadeMats: THREE.Material[];
  /** a key light that blooms while the veil lifts */
  key: THREE.SpotLight;
  colliders: ColliderSeg[];
  dispose(): void;
}

export function buildPremiere(spot: PlazaSpot): PremiereHandle {
  const group = new THREE.Group();
  group.name = 'premiere';
  group.position.set(STAGE_PED.x, 0.35, STAGE_PED.z);
  group.userData.premiere = spot.slug;
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { geometry?: THREE.BufferGeometry; material?: THREE.Material | THREE.Material[] }>(m: T): T => {
    if (m.geometry) disposables.push(m.geometry);
    const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
    for (const x of mats) disposables.push(x);
    return m;
  };

  // dedicated materials — the flight fades them, and nothing that
  // shares the plaza's palette may fade with it
  const pedMat = new THREE.MeshStandardMaterial({ color: STONE_DEEP, roughness: 0.9, transparent: true });
  const footMat = new THREE.MeshStandardMaterial({ color: COLUMN, roughness: 0.85, transparent: true });
  const slabMat = new THREE.MeshStandardMaterial({ color: '#ece7da', roughness: 0.7, transparent: true });
  const standMat = new THREE.MeshStandardMaterial({ color: '#ece7da', roughness: 0.7, transparent: true });
  const cardMat = new THREE.MeshStandardMaterial({ color: '#f3efe5', roughness: 0.6, transparent: true });
  disposables.push(pedMat, footMat, slabMat, standMat, cardMat);

  // the pedestal — the plaza's pedestal grammar at stage scale
  const ped = track(new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 0.9, 36), pedMat));
  ped.position.y = 0.45;
  const foot = track(new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.62, 0.07, 36), footMat));
  foot.position.y = 0.035;
  group.add(ped, foot);

  // the work's face — a card standing on the pedestal. The view
  // fills its texture; till then it's a quiet blank.
  const face = track(new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.72), cardMat));
  face.position.set(0, 1.32, 0.1);
  face.rotation.x = -0.06;
  const backing = track(new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.78, 0.05), slabMat));
  backing.position.set(0, 1.3, 0.055);
  const stand = track(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.34, 0.1), standMat));
  stand.position.set(0, 1.06, 0.02);
  group.add(face, backing, stand);

  // the cloth — opaque, jittered like a thrown dropcloth, draped
  // past the pedestal's rim so nothing underneath shows
  const veilGeo = new THREE.ConeGeometry(0.66, 1.6, 48, 8, true);
  disposables.push(veilGeo);
  {
    const vp = veilGeo.attributes.position;
    for (let i = 0; i < vp.count; i++) {
      const vy = vp.getY(i);
      const w = 1 - (vy + 0.8) / 1.6;
      vp.setX(i, vp.getX(i) + Math.sin(vy * 9 + i * 1.7) * 0.03 * w);
      vp.setZ(i, vp.getZ(i) + Math.cos(vy * 7 + i * 2.3) * 0.03 * w);
    }
    veilGeo.computeVertexNormals();
  }
  const veilMat = new THREE.MeshStandardMaterial({
    color: '#e9e4d8', roughness: 0.92, side: THREE.DoubleSide, transparent: true, opacity: 1, depthWrite: false,
  });
  disposables.push(veilMat);
  const veil = track(new THREE.Mesh(veilGeo, veilMat));
  const veilBase = 1.6;
  veil.position.y = veilBase;
  group.add(veil);

  // a key light that sleeps until the lift — same gesture as the
  // stage's own light, tighter
  const key = new THREE.SpotLight(0xfff0d8, 0, 14, 0.6, 0.9, 1.4);
  key.position.set(1.8, 4.4, 3.4);
  key.target.position.set(0, 1.2, 0);
  group.add(key, key.target);

  const fadeMats = [cardMat, slabMat, standMat, pedMat, footMat];

  const colliders = SEG4(STAGE_PED.x, STAGE_PED.z, 0.55, 0.55, 0, 0, 2.6);
  return {
    group, veil, veilMat, veilBase, face, backing, fadeMats, key, colliders,
    dispose: () => { for (const d of disposables) d.dispose(); },
  };
}
