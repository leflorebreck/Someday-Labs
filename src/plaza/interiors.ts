// ─────────────────────────────────────────────────────────────
// VENUE INTERIORS — the space behind each colonnade door, in the
// same renderer+camera as the plaza. Each is a real enclosed room
// you walk inside; the tool sheet only opens at its control desk
// (or on a cold deep link). Baseline architecture here — Slice B
// raises these to showcase quality.
// ─────────────────────────────────────────────────────────────

import * as THREE from 'three';
import type { ColliderSeg } from '../core/avatar';
import { aabbSegs } from '../space/walk';
import type { Room } from '../shell/route';

export interface InteriorSpace {
  name: string;
  scene: THREE.Scene;
  colliders: ColliderSeg[];
  floor: (x: number, z: number, py?: number) => number;
  /** where the walker lands inside, facing the room */
  spawn: { x: number; z: number; yaw: number };
  /** walk back through this point to exit (also the door collider gap) */
  exitAt: { x: number; z: number };
  /** meshes carrying userData.tool / userData.exit */
  hitTargets: THREE.Object3D[];
  bounds: { hx: number; hz: number };
  dispose(): void;
}

interface VenueDef {
  size: [number, number, number];          // w, h, d — door on +z wall
  wall: string; floorC: string; ceil: string;
  accent: string; glow: string;
  furnish(scene: THREE.Group, mat: Mats, W: number, D: number, H: number, hits: THREE.Object3D[]): void;
}

type Mats = ReturnType<typeof materials>;
const materials = (d: VenueDef) => ({
  wall: new THREE.MeshStandardMaterial({ color: d.wall, roughness: 0.92 }),
  floor: new THREE.MeshStandardMaterial({ color: d.floorC, roughness: 0.55, metalness: 0.08 }),
  ceil: new THREE.MeshStandardMaterial({ color: d.ceil, roughness: 0.95 }),
  accent: new THREE.MeshStandardMaterial({ color: d.accent, roughness: 0.6, metalness: 0.1 }),
  dark: new THREE.MeshStandardMaterial({ color: '#17181c', roughness: 0.7 }),
  glow: new THREE.MeshBasicMaterial({ color: d.glow }),
});

const box = (m: THREE.Material, sx: number, sy: number, sz: number, x: number, y: number, z: number) => {
  const b = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m);
  b.position.set(x, y, z);
  b.castShadow = b.receiveShadow = true;
  return b;
};

const defs: Record<Room, VenueDef> = {
  Music: {
    size: [13, 4.6, 9],
    wall: '#4a3430', floorC: '#5a3a2a', ceil: '#2e2320', accent: '#8a4a26', glow: '#ffb45e',
    furnish(g, m, W, D, _H, hits) {
      // acoustic baffles alternate felt/stone on the side walls
      for (let i = 0; i < 5; i++) {
        g.add(box(m.dark, 0.14, 2.6, 1.1, -W / 2 + 0.25, 2.1, -D / 2 + 1.4 + i * 1.5));
        g.add(box(m.accent, 0.14, 2.6, 1.1, W / 2 - 0.25, 2.1, -D / 2 + 1.4 + i * 1.5));
      }
      // control desk — the tool object
      const desk = box(m.dark, 3.4, 1.05, 1.1, 0, 0.52, -D / 2 + 1.6);
      desk.userData.tool = true;
      hits.push(desk);
      g.add(desk, box(m.glow, 3.0, 0.06, 0.5, 0, 1.12, -D / 2 + 1.6));
      for (const x of [-2.6, 2.6]) g.add(box(m.dark, 0.8, 1.4, 0.7, x, 0.7, -D / 2 + 1.4));   // monitors
    },
  },
  Film: {
    size: [14, 5.2, 10],
    wall: '#141920', floorC: '#10141a', ceil: '#0c1016', accent: '#2e445f', glow: '#cfe4ff',
    furnish(g, m, W, D, H, hits) {
      // the screen — a real emissive wall plane (plays shots in B)
      const screen = box(m.glow, W - 4, 3.4, 0.12, 0, H / 2, -D / 2 + 0.35);
      screen.userData.tool = true;
      hits.push(screen);
      g.add(screen);
      for (let r = 0; r < 3; r++) for (let s = -2; s <= 2; s++) {
        const seat = box(m.accent, 1.1, 0.5, 0.9, s * 1.9, 0.55 + r * 0.28, -1.2 + r * 2.1);
        seat.userData.seat = true;
        g.add(seat);
        g.add(box(m.accent, 1.1, 0.8, 0.16, s * 1.9, 0.95 + r * 0.28, -0.75 + r * 2.1));
      }
      for (let r = 0; r < 3; r++) g.add(box(m.dark, W - 2.5, 0.28 * (r + 1), 2.05, 0, 0.14 * (r + 1), -1.2 + r * 2.1)); // risers
    },
  },
  Story: {
    size: [12, 5, 9],
    wall: '#3d4636', floorC: '#4e4438', ceil: '#2b2f26', accent: '#54674c', glow: '#e8e0be',
    furnish(g, m, W, D, _H, hits) {
      // shelf walls left and right — a library's texture
      for (let i = 0; i < 4; i++) {
        g.add(box(m.accent, 0.6, 3.6, 1.5, -W / 2 + 0.45, 1.8, -D / 2 + 1.2 + i * 1.75));
        g.add(box(m.accent, 0.6, 3.6, 1.5, W / 2 - 0.45, 1.8, -D / 2 + 1.2 + i * 1.75));
      }
      const lectern = box(m.accent, 0.9, 1.15, 0.7, 0, 0.57, -D / 2 + 2.2);
      lectern.userData.tool = true;
      hits.push(lectern);
      g.add(lectern, box(m.dark, 3.2, 0.9, 1.6, 0, 0.45, -D / 2 + 0.7)); // reading table
      g.add(box(m.glow, 0.3, 0.5, 0.3, -1.2, 1.15, -D / 2 + 0.7));        // lamp
    },
  },
  Orchestra: {
    size: [16, 6.4, 12],
    wall: '#54322a', floorC: '#6b4226', ceil: '#33201c', accent: '#68334a', glow: '#ffd98a',
    furnish(g, m, W, D, H, hits) {
      // stage platform + podium — the tool object is the podium
      g.add(box(m.dark, W - 4, 0.5, 4, 0, 0.25, -D / 2 + 2.2));
      const podium = box(m.accent, 1.1, 0.9, 0.9, 0, 0.95, -D / 2 + 3.4);
      podium.userData.tool = true;
      hits.push(podium);
      g.add(podium);
      // audience arcs — ringed seat rows facing the stage
      for (let r = 0; r < 3; r++) for (let i = -3 - r; i <= 3 + r; i++) {
        const a = i * 0.17, rad = 5.4 + r * 1.6;
        const x = Math.sin(a) * rad, z = -D / 2 + 4.4 + Math.cos(a) * rad;
        const seat = box(m.accent, 0.9, 0.45, 0.8, x, 0.3, z);
        seat.rotation.y = a;
        seat.userData.seat = true;
        g.add(seat);
      }
      // organ pipes along the back wall
      for (let i = 0; i < 9; i++) g.add(box(m.accent, 0.28, 2 + Math.sin(i / 8 * Math.PI) * 1.6, 0.28, -2.4 + i * 0.6, H - 2.2, -D / 2 + 0.5));
    },
  },
};

export function buildInterior(room: Room): InteriorSpace {
  const d = defs[room];
  const mat = materials(d);
  const [W, H, D] = d.size;
  const scene = new THREE.Scene();
  const group = new THREE.Group();
  scene.add(group);
  scene.fog = new THREE.Fog(new THREE.Color(d.wall).multiplyScalar(0.25), 30, 80);
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);
  const hits: THREE.Object3D[] = [];

  const hemi = new THREE.HemisphereLight(0xfff2dd, 0x2a2018, 0.85);
  const key = new THREE.PointLight(d.glow, 42, 26, 1.7);
  key.position.set(0, H - 1.4, -1);
  const doorLight = new THREE.PointLight(0xffe9c0, 9, 8, 2);
  doorLight.position.set(0, 2.6, D / 2 - 0.5);
  group.add(hemi, key, doorLight);

  const floor = box(mat.floor, W, 0.2, D, 0, -0.1, 0);
  floor.receiveShadow = true;
  group.add(floor);
  group.add(box(mat.ceil, W, 0.2, D, 0, H + 0.1, 0));

  const doorW = 1.6, doorH = 2.6;
  const wall = (sx: number, sy: number, sz: number, x: number, y: number, z: number) => {
    const b = box(mat.wall, sx, sy, sz, x, y, z);
    group.add(b);
    return b;
  };
  // north wall + sides
  wall(W, H, 0.3, 0, H / 2, -D / 2);
  wall(0.3, H, D, -W / 2, H / 2, 0);
  wall(0.3, H, D, W / 2, H / 2, 0);
  // south wall leaves the doorway open
  wall(W / 2 - doorW / 2, H, 0.3, -(W / 2 + doorW / 2) / 2, H / 2, D / 2);
  wall(W / 2 - doorW / 2, H, 0.3, (W / 2 + doorW / 2) / 2, H / 2, D / 2);
  wall(doorW, H - doorH, 0.3, 0, doorH + (H - doorH) / 2, D / 2);
  // the door itself stands ajar — walkable gap, visible edge
  const door = box(mat.accent, 0.08, doorH, doorW * 0.7, doorW / 2 - 0.06, doorH / 2, D / 2 - doorW * 0.32);
  door.userData.exit = true;
  hits.push(door);
  group.add(door);

  d.furnish(group, mat, W, D, H, hits);

  group.traverse(o => { if (o instanceof THREE.Mesh) { track(o.geometry); } });
  Object.values(mat).forEach(track);

  const colliders: ColliderSeg[] = [
    // walls minus the doorway (gap at |x| < doorW/2 on +z wall)
    { x0: -W / 2, z0: -D / 2, x1: W / 2, z1: -D / 2, y: 0, h: H },
    { x0: -W / 2, z0: -D / 2, x1: -W / 2, z1: D / 2, y: 0, h: H },
    { x0: W / 2, z0: -D / 2, x1: W / 2, z1: D / 2, y: 0, h: H },
    { x0: -W / 2, z0: D / 2, x1: -doorW / 2, z1: D / 2, y: 0, h: H },
    { x0: doorW / 2, z0: D / 2, x1: W / 2, z1: D / 2, y: 0, h: H },
  ];
  // furniture colliders — measured boxes off the built meshes
  group.updateMatrixWorld(true);
  const bb = new THREE.Box3();
  group.traverse(o => {
    if (!(o instanceof THREE.Mesh) || o === door || o === floor) return;
    const p = o.position;
    if (Math.abs(p.y) > H || Math.abs(p.x) > W / 2 - 0.2 || Math.abs(p.z) > D / 2 - 0.2) return;
    bb.setFromObject(o);
    const s = aabbSegs(bb.min.x, bb.min.z, bb.max.x, bb.max.z, bb.min.y, bb.max.y - bb.min.y);
    if (s) colliders.push(...s);
  });

  return {
    name: `venue:${room}`,
    scene, colliders,
    floor: () => 0,
    spawn: { x: 0, z: D / 2 - 1.1, yaw: 0 },
    exitAt: { x: 0, z: D / 2 - 0.9 },
    hitTargets: hits,
    bounds: { hx: W / 2 - 0.35, hz: D / 2 - 0.35 },
    dispose: () => disposables.forEach(x => x.dispose()),
  };
}
