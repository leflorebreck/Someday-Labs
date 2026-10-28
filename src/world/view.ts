// ─────────────────────────────────────────────────────────────
// WORLD VIEW — the generated world in Three.js. Terrain tiles
// stream in from the worker pool at camera-scaled LOD; water and
// sky read world state (sea level, weather, time) directly.
// Procedural geometry — labeled "generated" everywhere it matters.
// ─────────────────────────────────────────────────────────────

import * as THREE from 'three';
import type { WorldState } from '../core/types';
import { EARTH_LAWS } from '../core/worldmodel';
import { TileStreamer } from './stream';
import { TILE_VERTS, tileId, tileOrigin, tileStep } from './tiles';
import { heightAt, naturalHeight, TERRAIN_PARAMS } from './terrain';
import { specBiomes } from './climate';
import { treeSpots } from './vegetation';
import { settlementsFor } from './settlements';
import { three, nodeGroup } from '../space/render';
import { buildScene } from '../space/scene';
import { hashf3 } from '../core/prng';
import { WorldTracer } from './reality';
import type { AvatarState } from '../core/worldmodel';
import { bodyFrom, stepAvatar, toState, EYE_HEIGHT, WALK_SPEED, type AvatarBody, type ColliderSeg } from '../avatar/controller';

/** merge two indexed BufferGeometries (position/normal only) —
    enough for the two-primitive tree; no three/examples dep. */
function mergeGeoms(a: THREE.BufferGeometry, b: THREE.BufferGeometry): THREE.BufferGeometry {
  const pa = a.getAttribute('position').array as Float32Array;
  const pb = b.getAttribute('position').array as Float32Array;
  const na = a.getAttribute('normal').array as Float32Array;
  const nb = b.getAttribute('normal').array as Float32Array;
  const pos = new Float32Array(pa.length + pb.length); pos.set(pa); pos.set(pb, pa.length);
  const nrm = new Float32Array(na.length + nb.length); nrm.set(na); nrm.set(nb, na.length);
  // some source geoms are non-indexed (icospheres) — emit a sequence
  const va = pa.length / 3, vb = pb.length / 3;
  const ia = a.getIndex()?.array as ArrayLike<number> | undefined;
  const ib = b.getIndex()?.array as ArrayLike<number> | undefined;
  const la = ia?.length ?? va, lb = ib?.length ?? vb;
  const idx = new Uint16Array(la + lb);
  for (let i = 0; i < la; i++) idx[i] = ia ? ia[i] : i;
  for (let i = 0; i < lb; i++) idx[la + i] = (ib ? ib[i] : i) + va;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  const ca = a.getAttribute('color')?.array as Float32Array | undefined;
  const cb = b.getAttribute('color')?.array as Float32Array | undefined;
  if (ca && cb) {
    const col = new Float32Array(ca.length + cb.length); col.set(ca); col.set(cb, ca.length);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}
import type { TileResult } from './generate';

// ── biome → base color (procedural palette, not satellite truth) ──
const CODE_COLOR: Record<number, string> = {
  0: '#2a4d6e', // water (under the water plane anyway)
  1: '#7d7a72', // rock
  2: '#eef1f4', // snow
  3: '#cfc39a', // beach
};
const BIOME_FALLBACK = '#5a6b42';

const SKY_TOP = new THREE.Color('#1b2f52');
const SKY_HORIZON = new THREE.Color('#9fb8cf');
const NIGHT_TOP = new THREE.Color('#04070f');
const NIGHT_HORIZON = new THREE.Color('#16202e');

/** H-M8 — the quality budget, pure so acceptance can hold it honest:
      below 30 real fps step down a tier, above 55 step back up,
      bounded [0..2] (tier 2 = device pixel ratio, 0 = 1×). */
export function nextQualityTier(fps: number, tier: number): number {
  if (fps > 0 && fps < 30) return Math.max(0, tier - 1);
  if (fps > 55) return Math.min(2, tier + 1);
  return tier;
}

export class WorldView {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private streamer: TileStreamer;
  private meshes = new Map<string, THREE.Mesh>();
  private waterPlane!: THREE.Mesh;
  private skyDome!: THREE.Mesh;
  private cloudLayer: THREE.Mesh | null = null;
  private precip: THREE.Points | null = null;
  private trees = new Map<string, THREE.InstancedMesh>();
  private treeGeoCache = new Map<string, THREE.BufferGeometry>();
  private structures = new THREE.Group();
  private placedRoot = new THREE.Group();       // M8: built objects planted in the world
  private placedGroups = new Map<string, THREE.Group>();  // placement rootId → its group
  private placedSeq = 0;
  private placedBuilding: Promise<void> | null = null;
  private phys: import('./physics').WorldPhysics | null = null;   // M10: live Rapier session
  private beWalls: ColliderSeg[] = [];
  private objectWalls: ColliderSeg[] = [];
  private waterClock = 0;
  private cloudDrift = new THREE.Vector2();
  private terrainUniforms: Record<string, { value: unknown }> | null = null;
  private clockOffset = 0;      // seconds of live time drift (speed ≠ 0)
  private lastDateTime: string | undefined;
  private atmoT = 0;            // throttle for applyAtmosphere
  private rainT = 0;            // H-M7 — smoothed ground wetness
  private snowT = 0;            // H-M7 — smoothed snow accumulation
  private qualityTier = 2;      // 2 = full, 1 = reduced, 0 = minimal
  private lastT = performance.now();
  private sun = new THREE.DirectionalLight();
  private hemi = new THREE.HemisphereLight();
  private world: WorldState;
  private bounds: number;
  private keys = new Set<string>();
  private vel = new THREE.Vector3();
  private look = { yaw: Math.PI * 0.75, pitch: -0.35 };
  private editing = false;   // a brush tool is active — drag edits terrain, not the camera
  // ── Be mode — the camera rides a kinematic avatar on the terrain ──
  private mode: 'build' | 'be' = 'build';
  private body: AvatarBody | null = null;
  private jumpLatch = false;
  private flyLatch = false;
  private buildCam: { position: THREE.Vector3; look: { yaw: number; pitch: number } } | null = null;
  // ── M6 presence: comfort, arrival, self-presence ─────────────
  private comfort = { fov: 60, bob: false, vignette: true };
  private bobPhase = 0;
  private speedNorm = 0;                  // smoothed 0..1 for vignette
  private arriveT = 1;                    // 1 = settled; <1 = arriving
  private arriveFrom: { pos: THREE.Vector3; look: { yaw: number; pitch: number } } | null = null;
  private hand: THREE.Group | null = null;
  private portals = new THREE.Group();
  private raycaster = new THREE.Raycaster();
  private brushRing: THREE.Mesh | null = null;
  private tracer: WorldTracer | null = null;      // M9: R1 path tracing, engaged via world.reality.tier
  private lastCamPos = new THREE.Vector3();
  private lastCamLook = { yaw: 0, pitch: 0 };
  private disposers: (() => void)[] = [];
  private raf = 0;
  private frameMs: number[] = [];      // render() call cost — CPU side
  private frameTimes: number[] = [];   // rAF wall-clock stamps — real fps
  private canvas: HTMLCanvasElement;
  disposed = false;

  constructor(canvas: HTMLCanvasElement, world: WorldState) {
    this.canvas = canvas;
    this.world = world;
    this.bounds = world.generation?.extents.sizeMeters ?? 2048;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.5, this.bounds * 4);
    // start above the relief — spawn high, look down into the world
    this.camera.position.set(this.bounds * 0.5, Math.max(500, this.bounds * 0.38), this.bounds * 0.5 + this.bounds * 0.34);
    this.look = { yaw: 0, pitch: -0.5 }; // forward -z → toward the world's center
    this.scene.add(this.sun); this.scene.add(this.sun.target);
    this.scene.add(this.hemi);
    this.scene.add(this.portals);
    this.buildSky();
    this.buildWater();
    this.buildCloudDeck();
    this.buildCloudLayer();
    this.buildPrecip();
    this.scene.fog = new THREE.Fog(SKY_HORIZON.getHex(), this.bounds * 0.8, this.bounds * 2.8);
    this.streamer = new TileStreamer();
    this.streamer.onTile((r) => this.addTile(r));
    this.scene.add(this.structures);
    this.scene.add(this.placedRoot);
    this.buildStructures();
    void this.buildPlaced();
    this.applyAtmosphere();
    this.bind();
    this.tick();
  }

  // ── world state ────────────────────────────────────────────
  setWorld(w: WorldState) {
    const changedSpec = JSON.stringify(this.world.generation) !== JSON.stringify(w.generation)
      || JSON.stringify(this.world.deltas) !== JSON.stringify(w.deltas);
    const changedAtmo = JSON.stringify(this.world.weather) !== JSON.stringify(w.weather)
      || JSON.stringify(this.world.time) !== JSON.stringify(w.time)
      || this.world.laws?.seaLevel !== w.laws?.seaLevel;
    const changedObjects = JSON.stringify(this.world.objects) !== JSON.stringify(w.objects)
      || JSON.stringify(this.world.placements ?? null) !== JSON.stringify(w.placements ?? null);
    const prevTerrain = this.world.generation?.spec?.terrain;
    const prevTier = this.world.reality?.tier ?? 'R0';
    this.world = w;
    const tier = w.reality?.tier ?? 'R0';
    if (tier !== prevTier) this.applyReality(tier);
    else if ((changedSpec || changedObjects) && this.tracer?.state === 'on')
      this.tracer.refresh(this.scene, this.camera);   // geometry moved — rebuild the BVH
    if (changedSpec || changedObjects) void this.buildPlaced();
    if (changedSpec) {
      for (const m of this.meshes.values()) { this.scene.remove(m); m.geometry.dispose(); }
      this.meshes.clear();
      for (const tr of this.trees.values()) { this.scene.remove(tr); tr.dispose(); }
      this.trees.clear();
      this.terrainMatCache?.dispose(); this.terrainMatCache = null;   // spec params feed its uniforms
      this.streamer.invalidate();
      this.buildStructures();   // settlements derive from spec+seed+deltas
      if (prevTerrain !== w.generation?.spec?.terrain) {
        if (this.cloudDeck) { this.scene.remove(this.cloudDeck); this.cloudDeck.geometry.dispose(); this.cloudDeck = null; }
        this.buildCloudDeck();
      }
    }
    if (changedAtmo) this.applyAtmosphere();
  }

  // ── M9 reality tiers ─────────────────────────────────────────
  /** world.reality.tier drove a change — engage or drop the tracer. */
  private applyReality(tier: string) {
    if (tier === 'R1' || tier === 'R2') {
      // R2 is the extended tier — 3× the near field, deeper bounces,
      // a finer environment capture. Same bounded-tracer honesty.
      const ext = tier === 'R2';
      if (this.tracer && (this.tracer.nearRadius > 400) !== ext) {
        this.tracer.disengage(this.scene); this.tracer = null;
      }
      this.tracer ??= new WorldTracer(this.renderer,
        ext ? { nearRadius: 1200, bounces: 5, envRes: 1024 } : {});
      void this.tracer.engage(this.scene, this.camera);
    } else {
      this.tracer?.disengage(this.scene);
      this.tracer = null;
    }
  }

  /** honest render status for the chrome — requested vs actual. */
  realityStatus(): { tier: string; tracing: boolean; samples: number; note?: string } {
    const tier = this.world.reality?.tier ?? 'R0';
    if ((tier !== 'R1' && tier !== 'R2') || !this.tracer) return { tier, tracing: false, samples: 0 };
    if (this.tracer.state === 'unavailable')
      return { tier, tracing: false, samples: 0, note: `${tier} unavailable — ${this.tracer.lastError || 'no WebGL2 + float targets'} · staying on R0` };
    if (this.tracer.state === 'building')
      return { tier, tracing: false, samples: 0, note: 'building the bounded trace scene…' };
    return { tier, tracing: true, samples: this.tracer.samples };
  }

  /** photo mode — a converged (R1) or straight (R0) frame of the
      live view, with the tier + sample count attached honestly. */
  async capturePhoto(): Promise<{ url: string; tier: string; samples: number } | null> {
    if (this.tracer?.active) {
      await this.tracer.converge(256, 20000);
      if (this.disposed) return null;
      const shot = await this.tracer.capture();      // render + denoise + readback in one task
      if (shot) return { url: shot.url, tier: this.world.reality?.tier ?? 'R1', samples: shot.samples };
    }
    this.renderer.render(this.scene, this.camera);
    return { url: this.canvas.toDataURL('image/png'), tier: 'R0', samples: 1 };
  }

  /** the req base for every tile — spec, seed, deltas live in state */
  private reqBase() {
    const g = this.world.generation!;
    return { spec: g.spec!, seed: g.seed, laws: this.world.laws ?? EARTH_LAWS,
      deltas: { terrain: this.world.deltas?.terrain ?? [], water: this.world.deltas?.water ?? [], regions: this.world.deltas?.regions ?? [] } };
  }

  stats() { return { ...this.streamer.stats, tiles: this.meshes.size, fps: this.fps(), drawMs: this.drawMs(), quality: this.qualityTier }; }

  // ── duck-typed SpatialView surface — world mode has no entity
  //    picking yet (M5 brush raycast adds it); no-op honestly ──
  pick(): null { return null; }
  beginDrag(): null { return null; }
  dragTo(): void {}
  endDrag(): null { return null; }
  cancelDrag(): void {}
  setSelected(): void {}
  /** playback pose → placed assemblies. A rocket pose carries h in
      REAL meters — the planted group flies its recorded altitude;
      separated stages hide, burning engines glow. Presentation only:
      playback never writes canonical state. */
  setPose(p: import('../space/render').Pose | null): void {
    const rp = p && 'climb' in p ? p : null;   // RocketPose shape
    for (const group of this.placedGroups.values()) {
      if (!rp) {
        group.traverse((o) => { o.visible = true; });
        if (group.userData.seatY !== undefined && !group.userData.physBody)
          group.position.y = group.userData.seatY;
        continue;
      }
      group.traverse((o) => {
        const eid = o.userData.entityId as string | undefined;
        if (eid) o.visible = !rp.hide.includes(eid);
      });
      if (!group.userData.physBody)
        group.position.y = group.userData.seatY + Math.max(0, rp.h);
      // burning engine — honest emissive on the recorded thrust stage
      for (const child of group.children) {
        const eid = child.userData.entityId as string | undefined;
        const burning = eid ? rp.burn.includes(eid) : false;
        child.traverse((o) => {
          const m = o as THREE.Mesh;
          const mat = m.material as THREE.MeshStandardMaterial | undefined;
          if (mat && 'emissive' in mat) mat.emissive?.set(burning ? '#ff7a30' : '#000000');
        });
      }
    }
  }
  setGhost(): void {}
  frameEntity(): void {}

  // ── M10 physics — Rapier rigid bodies on real terrain ────────
  /** Drop test: release the placed assembly above its seat and let
      Rapier settle it on a real heightfield patch of this terrain.
      Presentation-level like a playback pose — canonical placement
      never moves; the next placement write or `resetPhysics()`
      restores it. Returns false when Rapier can't load (honest). */
  async dropPlaced(rootId?: string): Promise<boolean> {
    // bodies bind to settled groups — a rebuild landing during wasm
    // init disposes the session it raced, so wait it out and retry once
    for (let attempt = 0; attempt < 2; attempt++) {
      await this.placedBuilding;
      if (!this.placedGroups.size) return false;
      if (!this.phys) this.phys = await (await import('./physics')).WorldPhysics.create(this.world.laws?.gravity ?? 9.81);
      if (!this.phys) return false;
      if (!this.placedBuilding) break;
      this.resetPhysics();
    }
    const phys = this.phys!;
    const ids = rootId ? [rootId] : [...this.placedGroups.keys()];
    const targets = ids.map((id) => this.placedGroups.get(id)).filter((g): g is THREE.Group => !!g && !g.userData.physBody);
    if (!targets.length || !this.world.generation) return targets.length > 0;
    for (const group of targets) {
      const box = new THREE.Box3().setFromObject(group);
      const cx = (box.min.x + box.max.x) / 2, cy = (box.min.y + box.max.y) / 2, cz = (box.min.z + box.max.z) / 2;
      phys.addGround(cx, cz, Math.max(96, (box.max.x - box.min.x) * 8), 48, this.groundAt);
      const centerLocal = new THREE.Vector3(cx, cy, cz).sub(group.position)
        .applyQuaternion(group.quaternion.clone().invert());
      phys.dropBody(group.userData.rootId, [cx, cy, cz],
        [(box.max.x - box.min.x) / 2, (box.max.y - box.min.y) / 2, (box.max.z - box.min.z) / 2],
        [group.quaternion.x, group.quaternion.y, group.quaternion.z, group.quaternion.w]);
      group.userData.physBody = true;
      group.userData.centerLocal = centerLocal;
      group.userData.restPos = group.position.clone();
      group.userData.restQuat = group.quaternion.clone();
    }
    return true;
  }

  /** physics session ends — groups return to their placed seats */
  resetPhysics() {
    this.phys?.dispose(); this.phys = null;
    for (const group of this.placedGroups.values()) {
      if (group.userData.restPos) group.position.copy(group.userData.restPos);
      if (group.userData.restQuat) group.quaternion.copy(group.userData.restQuat);
      group.userData.physBody = false;
    }
  }

  physicsActive() { return !!this.phys; }
  resetView() {
    this.camera.position.set(this.bounds * 0.5, Math.max(500, this.bounds * 0.38), this.bounds * 0.5 + this.bounds * 0.34);
    this.look = { yaw: 0, pitch: -0.5 };
  }
  /** fly the camera to a world position; in Be mode this teleports
      the avatar onto the ground there instead. */
  flyTo(x: number, z: number, alt = 120) {
    if (this.mode === 'be' && this.body) { this.teleport(x, z); return; }
    this.camera.position.set(x, alt, z + alt * 1.2);
  }

  // ── M6 Be mode ─────────────────────────────────────────────
  /** terrain height at a world point — the controller's ground. */
  groundAt = (x: number, z: number) => {
    const gen = this.world.generation;
    if (!gen?.spec) return 0;   // mid-swap worlds (collab sync) have no terrain yet
    return heightAt(gen.spec, gen.seed, this.world.deltas?.terrain ?? [], x, z, this.world.deltas?.regions);
  };

  /** step into the world at `at` (canonical avatar or spawn point).
      The build camera is remembered so leaving returns you to it.
      The entrance glides from the build camera down to the eyes in
      ~1.1 s — any input skips it; reduced motion skips entirely. */
  enter(at: AvatarState) {
    if (this.mode === 'build') this.buildCam = { position: this.camera.position.clone(), look: { ...this.look } };
    this.mode = 'be';
    this.body = bodyFrom(at);
    // never spawn under the ground
    const g = this.groundAt(at.position[0], at.position[2]);
    if (this.body.position[1] < g) this.body.position[1] = g;
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (this.buildCam && !reduced) {
      this.arriveFrom = { pos: this.buildCam.position.clone(), look: { ...this.buildCam.look } };
      this.arriveT = 0;
    } else this.arriveT = 1;
    this.look = { yaw: at.heading, pitch: 0 };
    this.setEditing(false);
    this.ensureHand();
  }

  /** back to the build camera; returns the avatar's canonical slice
      so the caller can persist where you were standing. */
  leave(): AvatarState | null {
    const out = this.body ? toState(this.body) : null;
    this.mode = 'build';
    this.body = null;
    this.arriveT = 1;
    if (this.hand) this.hand.visible = false;
    if (this.buildCam) { this.camera.position.copy(this.buildCam.position); this.look = { ...this.buildCam.look }; }
    return out;
  }

  // ── comfort + self-presence (M6) ────────────────────────────
  setComfort(c: Partial<{ fov: number; bob: boolean; vignette: boolean }>) {
    this.comfort = { ...this.comfort, ...c };
    if (typeof c.fov === 'number' && Math.abs(this.camera.fov - c.fov) > 0.5) {
      this.camera.fov = c.fov; this.camera.updateProjectionMatrix();
    }
  }
  /** smoothed normalized speed 0..1 — the shell's vignette reads it */
  avatarSpeedNorm() { return this.speedNorm; }
  getComfort() { return { ...this.comfort }; }
  arriving() { return this.arriveT < 1; }

  /** minimal self-presence — a glowing wrist tool at the edge of
      view, not a fake body. First-person only, always. */
  private ensureHand() {
    if (this.hand) { this.hand.visible = this.mode === 'be'; return; }
    const g = new THREE.Group();
    const band = new THREE.Mesh(
      new THREE.TorusGeometry(0.055, 0.016, 8, 24),
      new THREE.MeshStandardMaterial({ color: '#1c2733', roughness: 0.5, emissive: '#38D6F5', emissiveIntensity: 0.35 }));
    band.rotation.x = Math.PI * 0.42; band.rotation.y = -0.4;
    g.add(band);
    const tip = new THREE.Mesh(
      new THREE.SphereGeometry(0.014, 10, 8),
      new THREE.MeshStandardMaterial({ color: '#38D6F5', emissive: '#38D6F5', emissiveIntensity: 1.6 }));
    tip.position.set(0.045, 0.028, -0.02);
    g.add(tip);
    g.position.set(0.3, -0.27, -0.62);
    g.rotation.z = -0.15;
    this.hand = g;
    this.camera.add(g);
    this.scene.add(this.camera);   // camera children render once parented into the scene
  }

  teleport(x: number, z: number) {
    if (!this.body) return;
    this.body.position = [x, this.groundAt(x, z), z];
    this.body.velocity = [0, 0, 0];
  }

  /** live avatar (derived; canonical only when `leave`/save writes it) */
  avatar(): AvatarState | null { return this.body ? toState(this.body) : null; }
  isBe() { return this.mode === 'be'; }

  // ── collaborative play — remote peers as real markers ────────
  // A peer is a capsule + name where their presence last reported
  // them; stale peers drop with the presence window. Ephemeral —
  // never canonical state.
  private peerMarkers = new Map<string, THREE.Group>();
  private peerTexCache = new Map<string, THREE.CanvasTexture>();

  private peerLabel(name: string): THREE.CanvasTexture {
    let tex = this.peerTexCache.get(name);
    if (tex) return tex;
    const cv = document.createElement('canvas');
    cv.width = 256; cv.height = 64;
    const ctx = cv.getContext('2d')!;
    ctx.font = '600 30px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(8,12,20,0.62)';
    const w = Math.min(240, ctx.measureText(name).width + 36);
    ctx.beginPath(); ctx.roundRect(128 - w / 2, 8, w, 48, 12); ctx.fill();
    ctx.fillStyle = '#e6edf6';
    ctx.fillText(name, 128, 33);
    tex = new THREE.CanvasTexture(cv);
    this.peerTexCache.set(name, tex);
    return tex;
  }

  private peerMarker(name: string, color = '#7ea3cc', emblem = 'figure'): THREE.Group {
    const g = new THREE.Group();
    // original presence forms — figure / orb / monolith, never a
    // copied franchise silhouette
    const geo = emblem === 'orb' ? new THREE.SphereGeometry(0.42, 18, 14)
      : emblem === 'monolith' ? new THREE.BoxGeometry(0.44, 1.5, 0.3)
      : new THREE.CapsuleGeometry(0.32, 1.05, 6, 12);
    const body = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.85 }));
    body.position.y = emblem === 'orb' ? 1.05 : 0.85;
    g.add(body);
    // gaze wedge — a short emissive fin on the face side so you can
    // read which way they're looking without a fake face
    const fin = new THREE.Mesh(
      new THREE.ConeGeometry(0.09, 0.3, 8),
      new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.9 }));
    fin.rotation.x = Math.PI / 2;
    fin.position.set(0, 1.52, -0.36);
    g.add(fin);
    const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.peerLabel(name), transparent: true, depthTest: false }));
    spr.scale.set(2.4, 0.6, 1);
    spr.position.y = 2.25;
    g.add(spr);
    g.userData.color = color;
    return g;
  }

  /** peers with a reported position get a marker; absent/stale ones
      lose it. Called by the shell with the live presence list. */
  setPeers(peers: { id: string; name: string; pos?: [number, number, number]; heading?: number; mode?: string; color?: string; emblem?: string }[]) {
    const seen = new Set<string>();
    for (const p of peers) {
      if (!p.pos) continue;
      seen.add(p.id);
      let g = this.peerMarkers.get(p.id);
      if (!g) { g = this.peerMarker(p.name, p.color, p.emblem); this.peerMarkers.set(p.id, g); this.scene.add(g); }
      else if (p.color && g.userData.color !== p.color) {   // recolor in place
        g.userData.color = p.color;
        for (const c of g.children) if (c instanceof THREE.Mesh) {
          const m = c.material as THREE.MeshStandardMaterial;
          m.color.set(p.color); m.emissive?.set(p.color);
        }
      }
      g.position.set(p.pos[0], p.pos[1], p.pos[2]);
      g.rotation.y = p.heading ?? 0;
    }
    for (const [id, g] of this.peerMarkers) {
      if (seen.has(id)) continue;
      this.scene.remove(g);
      for (const c of g.children) if (c instanceof THREE.Mesh) { c.geometry.dispose(); (c.material as THREE.Material).dispose(); }
      this.peerMarkers.delete(id);
    }
  }

  // ── M6 portals — derived markers into other worlds. Purely
  // presentational: the shell owns the list and the proximity check.
  private portalList: { id: string; label: string; x: number; z: number }[] = [];
  private portalSpin = 0;

  setPortals(list: { id: string; label: string; x: number; z: number }[]) {
    if (JSON.stringify(list.map((p) => p.id)) === JSON.stringify(this.portalList.map((p) => p.id))) return;
    this.portalList = list;
    for (const c of [...this.portals.children]) {
      this.portals.remove(c);
      c.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
    }
    for (const p of list) {
      const g = new THREE.Group();
      const y = this.groundAt(p.x, p.z);
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(1.5, 0.09, 10, 40),
        new THREE.MeshStandardMaterial({ color: '#12202c', roughness: 0.4, emissive: '#38D6F5', emissiveIntensity: 1.2 }));
      ring.position.y = 1.7;
      g.add(ring);
      const pool = new THREE.Mesh(
        new THREE.CircleGeometry(1.9, 28),
        new THREE.MeshBasicMaterial({ color: '#38D6F5', transparent: true, opacity: 0.16, depthWrite: false }));
      pool.rotation.x = -Math.PI / 2; pool.position.y = 0.04;
      g.add(pool);
      const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.peerLabel(p.label), transparent: true, depthTest: false }));
      spr.scale.set(3, 0.75, 1); spr.position.y = 3.6;
      g.add(spr);
      g.position.set(p.x, y, p.z);
      g.userData.ring = ring;
      this.portals.add(g);
    }
  }
  getPortals() { return this.portalList; }

  // ── M5 brushes — raycast the terrain, preview the stroke ────
  /** world (x,z) under a viewport fraction, or null off-terrain. */
  terrainHit(fx: number, fy: number): [number, number] | null {
    this.raycaster.setFromCamera(new THREE.Vector2(fx * 2 - 1, -(fy * 2 - 1)), this.camera);
    const hits = this.raycaster.intersectObjects([...this.meshes.values()], false);
    return hits.length ? [hits[0].point.x, hits[0].point.z] : null;
  }

  /** ground point under the camera's forward — "here" for commands. */
  lookTarget(): [number, number] | null {
    this.raycaster.setFromCamera(new THREE.Vector2(0, 0), this.camera);
    const hits = this.raycaster.intersectObjects([...this.meshes.values()], false);
    return hits.length ? [hits[0].point.x, hits[0].point.z] : null;
  }

  /** brush mode on/off — while editing, pointer drags are strokes,
      not camera orbits (right-drag still orbits). */
  setEditing(on: boolean) { this.editing = on; if (!on) this.setBrushCursor(null); }

  /** the brush ring follows the terrain point under the cursor. */
  setBrushCursor(pos: [number, number] | null, radius = 30) {
    if (!pos) { if (this.brushRing) this.brushRing.visible = false; return; }
    if (!this.brushRing) {
      this.brushRing = new THREE.Mesh(
        new THREE.RingGeometry(0.9, 1, 48).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: '#e8d9a0', transparent: true, opacity: 0.85, depthWrite: false }));
      this.scene.add(this.brushRing);
    }
    const gen = this.world.generation!;
    const y = heightAt(gen.spec!, gen.seed, this.world.deltas?.terrain ?? [], pos[0], pos[1], this.world.deltas?.regions);
    this.brushRing.position.set(pos[0], y + 0.6, pos[1]);
    this.brushRing.scale.setScalar(radius);
    this.brushRing.visible = true;
  }
  /** real frame rate — rAF intervals, vsync-capped in a live browser.
      (The old stat read 1000/render-call-ms — a CPU-cost figure that
      claimed to be fps and overstated the rate ~40×.) */
  private fps() {
    const ft = this.frameTimes;
    if (ft.length < 2) return 0;
    const span = ft[ft.length - 1] - ft[0];
    return span > 0 ? Math.round(((ft.length - 1) * 1000) / span) : 0;
  }
  /** render() call cost in ms — what the GPU-bound main thread pays. */
  private drawMs() {
    const ms = this.frameMs;
    return ms.length ? +(ms.reduce((a, b) => a + b, 0) / ms.length).toFixed(1) : 0;
  }

  // ── tiles ───────────────────────────────────────────────────
  private addTile(r: TileResult) {
    const key = tileId(r.tile);
    if (this.meshes.has(key)) return;
    if (r.tile.level <= 1) this.addTrees(r); // trees only where you'd see them
    const geo = this.tileGeometry(r);
    const mesh = new THREE.Mesh(geo, this.terrainMat());
    const [ox, oz] = tileOrigin(r.tile);
    mesh.position.set(ox, 0, oz);
    mesh.userData.tile = key;
    this.meshes.set(key, mesh);
    this.scene.add(mesh);
  }

  // H-M1 — one shared terrain material, shader-patched for real
  // surface: per-pixel grain, slope→rock, altitude snow (terrain
  // character decides the line — deserts get none), shore wet band.
  private terrainMatCache: THREE.MeshStandardMaterial | null = null;
  private terrainMat(): THREE.MeshStandardMaterial {
    if (this.terrainMatCache) return this.terrainMatCache;
    const gen = this.world.generation;
    const p = gen?.spec ? TERRAIN_PARAMS[gen.spec.terrain] : null;
    const sea = this.world.laws?.seaLevel ?? 0;
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0 });
    const snowLine = p && p.amp >= 300 ? sea + p.base + p.amp * 0.5 : 1e9;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uSnow = { value: snowLine };
      sh.uniforms.uSea = { value: sea };
      sh.uniforms.uCloudTex = { value: this.cloudPuffTex };
      sh.uniforms.uCloudCover = { value: 0 };
      sh.uniforms.uCloudOff = { value: new THREE.Vector2() };
      // plane bounds*3 centered bounds/2, repeat 6 → uv = p·(2/b)+2
      sh.uniforms.uCloudScale = { value: 2 / this.bounds };
      sh.uniforms.uRain = { value: 0 };
      sh.uniforms.uSnowAccum = { value: 0 };
      this.terrainUniforms = sh.uniforms as never;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWpos;\nvarying float vH;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWpos = (modelMatrix * vec4(position,1.0)).xyz;\nvH = vWpos.y;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec3 vWpos; varying float vH;
uniform float uSnow; uniform float uSea;
uniform float uRain; uniform float uSnowAccum;
uniform sampler2D uCloudTex; uniform float uCloudCover; uniform vec2 uCloudOff; uniform float uCloudScale;
float th21(vec2 p){ p=fract(p*vec2(234.34,435.345)); p+=dot(p,p+34.23); return fract(p.x*p.y); }
float tvn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(th21(i),th21(i+vec2(1,0)),f.x),mix(th21(i+vec2(0,1)),th21(i+vec2(1,1)),f.x),f.y); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec3 nrm3 = normalize(vNormal);
  float slope = 1.0 - clamp(nrm3.y, 0.0, 1.0);
  float g = tvn(vWpos.xz * 0.35) * 0.55 + tvn(vWpos.xz * 2.4) * 0.30 + tvn(vWpos.xz * 14.0) * 0.15;
  diffuseColor.rgb *= 0.88 + g * 0.24;
  vec3 rock = vec3(0.44, 0.41, 0.38) * (0.80 + g * 0.35);
  diffuseColor.rgb = mix(diffuseColor.rgb, rock, smoothstep(0.30, 0.62, slope) * 0.9);
  float snow = smoothstep(uSnow, uSnow + 22.0, vH) * (1.0 - smoothstep(0.5, 0.72, slope));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.95, 0.98) * (0.90 + g * 0.10), snow * 0.95);
  float wet = (1.0 - smoothstep(uSea + 0.35, uSea + 2.0, vH)) * step(uSea, vH);
  diffuseColor.rgb *= 1.0 - wet * 0.32;
  // H-M5 — the puff layer casts a real shadow: same texture, same
  // world coords, drifting with the wind
  float csh = texture2D(uCloudTex, vWpos.xz * uCloudScale + uCloudOff).a;
  diffuseColor.rgb *= 1.0 - csh * uCloudCover * 0.38;
  // H-M7 — rain darkens the ground for real; falling snow sticks to
  // flatter surfaces first, independent of the climate snow line
  diffuseColor.rgb *= 1.0 - uRain * 0.3;
  float accum = uSnowAccum * (1.0 - smoothstep(0.28, 0.6, slope));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.95, 0.98) * (0.90 + g * 0.10), accum * 0.92);
}`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor *= 1.0 - uRain * 0.5;   // wet ground sheens under the sun/moon`)
        .replace('#include <fog_fragment>', `#ifdef USE_FOG
  // H-M4 — altitude-aware aerial haze: haze follows the path-average
  // altitude between camera and fragment. High viewpoints keep thin
  // air clarity; low paths through valley air stay hazier. Distance
  // still comes from the scene fog uniforms.
  float tfog = smoothstep(fogNear, fogFar, vFogDepth);
  float pathAlt = max(((vH + cameraPosition.y) * 0.5) - uSea, 0.0);
  tfog *= exp(-pathAlt * 0.0011);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, tfog);
#endif`);
    };
    this.terrainMatCache = mat;
    return mat;
  }

  private tileGeometry(r: TileResult): THREE.BufferGeometry {
    const V = TILE_VERTS, S = V + 2; // + skirt ring
    const step = tileStep(r.tile.level);
    const skirtDepth = Math.max(2, step * 2.5);
    const pos = new Float32Array(S * S * 3);
    const col = new Float32Array(S * S * 3);
    const nrm = new Float32Array(S * S * 3);
    const c = new THREE.Color();
    const gen = this.world.generation!;
    const strokes = this.world.deltas?.terrain ?? [];
    const [ox, oz] = tileOrigin(r.tile);
    const palette = specBiomes(gen.spec!).map((b) => b.palette?.ground ?? BIOME_FALLBACK);

    const h = (i: number, j: number) => r.height[Math.min(V - 1, Math.max(0, j)) * V + Math.min(V - 1, Math.max(0, i))];
    const b = (i: number, j: number) => r.biome[Math.min(V - 1, Math.max(0, j)) * V + Math.min(V - 1, Math.max(0, i))];
    const m = (i: number, j: number) => r.moisture[Math.min(V - 1, Math.max(0, j)) * V + Math.min(V - 1, Math.max(0, i))];
    // world-space height — continuous across tile borders by
    // construction; edge verts use it so normals never diverge
    const regions = this.world.deltas?.regions;
    const hw = (i: number, j: number) => heightAt(gen.spec!, gen.seed, strokes, ox + i * step, oz + j * step, regions);

    for (let j = 0; j < S; j++) {
      for (let i = 0; i < S; i++) {
        const ii = i - 1, jj = j - 1; // skirt ring indexes -1..V
        const skirt = ii < 0 || jj < 0 || ii >= V || jj >= V;
        const y = h(ii, jj) + (skirt ? -skirtDepth : 0);
        const o = (j * S + i) * 3;
        pos[o] = ii * step; pos[o + 1] = y; pos[o + 2] = jj * step;
        // analytic normal from the continuous field — skirts get the
        // surface normal so the skirt fold doesn't skew shading
        const dhdx = (hw(ii + 1, jj) - hw(ii - 1, jj)) / (2 * step);
        const dhdz = (hw(ii, jj + 1) - hw(ii, jj - 1)) / (2 * step);
        const inv = 1 / Math.hypot(dhdx, 1, dhdz);
        nrm[o] = -dhdx * inv; nrm[o + 1] = inv; nrm[o + 2] = -dhdz * inv;
        const code = b(ii, jj);
        // code 4+i indexes the spec's declared biomes — read its palette
        const base = CODE_COLOR[code] ?? palette[code - 4] ?? BIOME_FALLBACK;
        c.set(base);
        // moisture modulates ground color toward wet-dark
        c.multiplyScalar(0.82 + m(ii, jj) * 0.3);
        col[o] = c.r; col[o + 1] = c.g; col[o + 2] = c.b;
      }
    }
    const idx: number[] = [];
    for (let j = 0; j < S - 1; j++) for (let i = 0; i < S - 1; i++) {
      const a = j * S + i, bb = a + 1, cc = a + S, d = cc + 1;
      idx.push(a, cc, bb, bb, cc, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.setIndex(idx);
    return g;
  }

  // ── water + sky ─────────────────────────────────────────────
  // H-M3 — water: animated wave normals (two scrolling noise octaves),
  // fresnel → sky color at grazing angles, sun glint on the perturbed
  // normal. Uniforms are fed by applyAtmosphere — day/night/storm all
  // follow real state. Still one quad — honest bound, labeled.
  private waterUniforms: { uSunDir: { value: THREE.Vector3 }; uSunCol: { value: THREE.Color }; uSkyCol: { value: THREE.Color }; uTime: { value: number } } | null = null;
  private buildWater() {
    const geo = new THREE.PlaneGeometry(this.bounds * 4, this.bounds * 4, 1, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({
      color: '#2e5d7d', transparent: true, opacity: 0.82, roughness: 0.18, metalness: 0.05,
    });
    mat.onBeforeCompile = (sh) => {
      const u = {
        uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uSunCol: { value: new THREE.Color(1, 1, 1) },
        uSkyCol: { value: new THREE.Color('#9fb8cf') },
        uTime: { value: 0 },
      };
      Object.assign(sh.uniforms, u);
      this.waterUniforms = u;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWpos;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWpos = (modelMatrix * vec4(position,1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec3 vWpos;
uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uSkyCol; uniform float uTime;
float wGlint;
float wh21(vec2 p){ p=fract(p*vec2(234.34,435.345)); p+=dot(p,p+34.23); return fract(p.x*p.y); }
float wvn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(wh21(i),wh21(i+vec2(1,0)),f.x),mix(wh21(i+vec2(0,1)),wh21(i+vec2(1,1)),f.x),f.y); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec2 wuv = vWpos.xz * 0.045;
  float a1 = wvn(wuv * 1.6 + vec2(uTime * 0.045, uTime * 0.030));
  float a2 = wvn(wuv * 5.2 - vec2(uTime * 0.026, uTime * 0.058));
  vec3 wN = normalize(vec3((a1 - 0.5) * 0.55 + (a2 - 0.5) * 0.30, 1.0, (a1 - 0.5) * 0.35 - (a2 - 0.5) * 0.30));
  vec3 wv = normalize(cameraPosition - vWpos);
  float fres = pow(1.0 - max(dot(wv, wN), 0.0), 3.0);
  diffuseColor.rgb = mix(diffuseColor.rgb, uSkyCol * (0.72 + 0.28 * fres), fres * 0.6);
  wGlint = pow(max(dot(reflect(-wv, wN), uSunDir), 0.0), 140.0);
}`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
reflectedLight.directSpecular += wGlint * uSunCol * 1.4;`);
    };
    this.waterPlane = new THREE.Mesh(geo, mat);
    this.waterPlane.position.set(this.bounds / 2, this.world.laws?.seaLevel ?? 0, this.bounds / 2);
    this.waterPlane.userData.noTrace = true;   // one 4×bounds quad — the R1 env capture carries it
    this.scene.add(this.waterPlane);
  }

  private cloudDeck: THREE.Mesh | null = null;

  /** floating-island worlds get a cloud deck below the terrain —
      a heightfield cannot overhang, so the void reads as cloud.
      Honest approximation, labeled in the spec. */
  private buildCloudDeck() {
    if (this.world.generation?.spec?.terrain !== 'floating-islands') return;
    const geo = new THREE.PlaneGeometry(this.bounds * 3, this.bounds * 3, 1, 1);
    geo.rotateX(-Math.PI / 2);
    this.cloudDeck = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      color: '#dfe6ee', transparent: true, opacity: 0.88, roughness: 1, metalness: 0,
    }));
    // the void floor is −80 (terrain.ts); the deck sits just above it
    this.cloudDeck.position.set(this.bounds / 2, -40, this.bounds / 2);
    this.cloudDeck.userData.noTrace = true;
    this.scene.add(this.cloudDeck);
  }

  private buildSky() {
    const geo = new THREE.SphereGeometry(this.bounds * 3.2, 24, 12);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: SKY_TOP.clone() }, horizon: { value: SKY_HORIZON.clone() },
        sunDir: { value: new THREE.Vector3(0.5, 0.6, 0.5) }, sunColor: { value: new THREE.Color('#fff2d8') },
        night: { value: 0 } },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `
        varying vec3 vDir; uniform vec3 top, horizon, sunDir, sunColor; uniform float night;
        float hash13(vec3 p){ p = fract(p*0.1031); p += dot(p, p.zyx+31.32); return fract((p.x+p.y)*p.z); }
        void main(){
          float t = clamp(vDir.y*1.6+0.18, 0., 1.);
          vec3 c = mix(horizon, top, t);
          float s = max(dot(normalize(vDir), normalize(sunDir)), 0.);
          c += sunColor * (pow(s, 350.)*3. + pow(s, 24.)*0.28);
          // moon — a small pale disc opposite the sun
          float m = max(dot(normalize(vDir), -normalize(sunDir)), 0.);
          c += vec3(0.75, 0.8, 0.9) * pow(m, 900.) * 2.2 * night;
          // stars — hashed cells, fade with the night term
          vec3 cell = floor(normalize(vDir) * 180.);
          float star = step(0.9985, hash13(cell));
          c += vec3(0.9, 0.93, 1.) * star * night * smoothstep(0., 0.25, vDir.y);
          gl_FragColor = vec4(c, 1.);
        }`,
    });
    this.skyDome = new THREE.Mesh(geo, mat);
    this.skyDome.position.set(this.bounds / 2, 0, this.bounds / 2);
    this.skyDome.userData.noTrace = true;      // shader dome — traced via the env capture, not the BVH
    this.scene.add(this.skyDome);
  }

  /** overcast layer — a noise-textured plane above the terrain.
      Coverage + opacity follow weather.state; drifts on wind. */
  // H-M5 — two real cloud layers: soft clustered cumulus puffs low,
  // thin cirrus streaks high. The same puff texture feeds a terrain
  // cloud-shadow term so the ground darkens under cover — honest
  // correspondence, not decoration.
  private cloudPuffTex: THREE.CanvasTexture | null = null;
  private cirrusLayer: THREE.Mesh | null = null;

  private cloudTexture(kind: 'puffs' | 'cirrus'): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 128;
    const ctx = cv.getContext('2d')!;
    const img = ctx.createImageData(128, 128);
    const seed = this.world.generation?.seed ?? 1;
    if (kind === 'cirrus') {
      // thin stretched noise — streaks along the wind
      for (let j = 0; j < 128; j++) for (let i = 0; i < 128; i++) {
        let a = 0, amp = 1, fx = 1 / 24, fy = 1 / 6;
        for (let o = 0; o < 3; o++) {
          const x = i * fx, y = j * fy, xi = Math.floor(x), yi = Math.floor(y);
          const xf = x - xi, yf = y - yi, W = 128 * fx, H = 128 * fy;
          const h = (a0: number, b0: number) => hashf3(seed ^ 0xc1d5, (a0 % W + W) % W | 0, (b0 % H + H) % H | 0, o);
          const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
          a += amp * (h(xi, yi) * (1 - u) * (1 - v) + h(xi + 1, yi) * u * (1 - v) + h(xi, yi + 1) * (1 - u) * v + h(xi + 1, yi + 1) * u * v);
          amp *= 0.5; fx *= 1.7; fy *= 1.7;
        }
        const p = (j * 128 + i) * 4;
        img.data[p] = img.data[p + 1] = img.data[p + 2] = 255;
        img.data[p + 3] = Math.max(0, Math.min(255, (a - 0.5) * 260));
      }
    } else {
      // soft clustered puffs — jittered blob centers on a wrapped grid
      for (let j = 0; j < 128; j++) for (let i = 0; i < 128; i++) {
        let a = 0;
        for (let gy = 0; gy < 4; gy++) for (let gx = 0; gx < 4; gx++) {
          const jx = hashf3(seed ^ 0xc10d, gx, gy, 0) * 26, jz = hashf3(seed ^ 0xc11e, gx, gy, 1) * 26;
          const r = 7 + hashf3(seed ^ 0xc12f, gx, gy, 2) * 11;
          const cx = gx * 32 + jx, cy = gy * 32 + jz;
          // wrapped distance so puffs tile
          let dx = Math.abs(i - cx); if (dx > 64) dx = 128 - dx;
          let dy = Math.abs(j - cy); if (dy > 64) dy = 128 - dy;
          const d = Math.hypot(dx, dy) / r;
          if (d < 1) { const t = 1 - d * d * (3 - 2 * d); a = Math.max(a, t); }
        }
        const p = (j * 128 + i) * 4;
        img.data[p] = img.data[p + 1] = img.data[p + 2] = 255;
        img.data[p + 3] = Math.min(255, a * 300);
      }
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }

  private buildCloudLayer() {
    const seed = this.world.generation?.seed ?? 1;
    void seed;
    this.cloudPuffTex = this.cloudTexture('puffs');
    this.cloudPuffTex.repeat.set(6, 6);
    this.cloudLayer = new THREE.Mesh(
      new THREE.PlaneGeometry(this.bounds * 3, this.bounds * 3).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: this.cloudPuffTex, transparent: true, opacity: 0, depthWrite: false, fog: false }));
    this.cloudLayer.position.set(this.bounds / 2, Math.max(600, this.bounds * 0.35), this.bounds / 2);
    this.cloudLayer.userData.noTrace = true;
    this.scene.add(this.cloudLayer);
    // high cirrus — thinner, higher, slower
    const cirTex = this.cloudTexture('cirrus');
    cirTex.repeat.set(3, 3);
    this.cirrusLayer = new THREE.Mesh(
      new THREE.PlaneGeometry(this.bounds * 4, this.bounds * 4).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: cirTex, transparent: true, opacity: 0, depthWrite: false, fog: false }));
    this.cirrusLayer.position.set(this.bounds / 2, Math.max(900, this.bounds * 0.55), this.bounds / 2);
    this.cirrusLayer.userData.noTrace = true;
    this.scene.add(this.cirrusLayer);
  }

  /** precipitation — points recycled inside a camera-centered box.
      Count + drift encode the weather state honestly. */
  private buildPrecip() {
    const N = 4000;
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = Math.random() * 2 - 1;
      pos[i * 3 + 1] = Math.random() * 2 - 1;
      pos[i * 3 + 2] = Math.random() * 2 - 1;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.precip = new THREE.Points(g, new THREE.PointsMaterial({
      color: '#c8d4e0', size: 1.4, transparent: true, opacity: 0, sizeAttenuation: true, depthWrite: false }));
    this.precip.frustumCulled = false;
    this.precip.userData.noTrace = true;
    this.scene.add(this.precip);
  }

  /** instanced trees per tile — canopy cone + trunk cylinder merged
      into one geometry; per-instance color jitters the canopy. */
  // H-M2 — two seeded species: conifer (layered cones) on dry/high
  // ground and broadleaf (clustered crowns) where moisture allows.
  // Vertex colors bake bark/leaf; instanceColor only jitters lightness
  // so the trunk stays bark, not green-tinted.
  private treeGeometry(kind: 'conifer' | 'broadleaf'): THREE.BufferGeometry {
    const hit = this.treeGeoCache.get(kind);
    if (hit) return hit;
    const paint = (g: THREE.BufferGeometry, hex: string) => {
      const c = new THREE.Color(hex), n = g.getAttribute('position').count;
      const a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
      g.setAttribute('color', new THREE.BufferAttribute(a, 3));
      return g;
    };
    const bark = '#5b4530', leaf = '#3d5c2e';
    let g: THREE.BufferGeometry;
    if (kind === 'conifer') {
      const trunk = paint(new THREE.CylinderGeometry(0.35, 0.6, 5.2, 5).translate(0, 2.6, 0), bark);
      const c1 = paint(new THREE.ConeGeometry(2.9, 4.6, 7).translate(0, 6.0, 0), leaf);
      const c2 = paint(new THREE.ConeGeometry(2.2, 3.8, 7).translate(0, 8.6, 0), leaf);
      const c3 = paint(new THREE.ConeGeometry(1.4, 3.0, 6).translate(0, 10.8, 0), leaf);
      g = mergeGeoms(mergeGeoms(trunk, c1), mergeGeoms(c2, c3));
    } else {
      const trunk = paint(new THREE.CylinderGeometry(0.4, 0.65, 5.0, 5).translate(0, 2.5, 0), bark);
      const c1 = paint(new THREE.IcosahedronGeometry(2.8, 1).scale(1, 0.82, 1).translate(0, 6.4, 0), leaf);
      const c2 = paint(new THREE.IcosahedronGeometry(2.0, 1).translate(1.5, 7.3, 0.6), leaf);
      const c3 = paint(new THREE.IcosahedronGeometry(1.7, 1).translate(-1.3, 7.2, -0.7), leaf);
      g = mergeGeoms(mergeGeoms(trunk, c1), mergeGeoms(c2, c3));
    }
    this.treeGeoCache.set(kind, g);
    return g;
  }

  private addTrees(r: TileResult) {
    const gen = this.world.generation!;
    const spots = treeSpots(gen.spec!, gen.seed, this.world.laws ?? EARTH_LAWS,
      this.world.deltas?.terrain ?? [], r.tile, r.moisture);
    if (!spots.length) return;
    // species: the spot's own tile moisture decides — wet ground gets
    // broadleaf crowns, dry slopes stay conifer. Alpine/boreal specs
    // bias conifer; tropical/temperate bias broadleaf.
    const V = TILE_VERTS, step = tileStep(r.tile.level), [ox, oz] = tileOrigin(r.tile);
    const mAt = (x: number, z: number) => {
      const i = Math.min(V - 1, Math.max(0, Math.round((x - ox) / step)));
      const j = Math.min(V - 1, Math.max(0, Math.round((z - oz) / step)));
      return r.moisture[j * V + i];
    };
    const biomes = gen.spec!.biomes;
    const cold = biomes.some((b) => /alpine|boreal|taiga|tundra/.test(b));
    const lush = biomes.some((b) => /tropical|temperate|mediterranean/.test(b));
    const split: Record<'conifer' | 'broadleaf', typeof spots> = { conifer: [], broadleaf: [] };
    for (const s of spots) {
      const moist = mAt(s.x, s.z);
      const kind = moist > (cold ? 0.72 : lush ? 0.38 : 0.55) ? 'broadleaf' : 'conifer';
      split[kind].push(s);
    }
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0, vertexColors: true });
    const mat4 = new THREE.Matrix4(), col = new THREE.Color(), key = tileId(r.tile);
    for (const kind of ['conifer', 'broadleaf'] as const) {
      const list = split[kind];
      if (!list.length) continue;
      const m = new THREE.InstancedMesh(this.treeGeometry(kind), mat, list.length);
      for (let i = 0; i < list.length; i++) {
        const s = list[i];
        // seeded lean + squash — wind-shaped silhouettes, deterministic
        mat4.makeRotationFromEuler(new THREE.Euler((s.hue - 0.5) * 0.06, s.hue * Math.PI * 2, (s.hue - 0.5) * 0.06))
          .multiply(new THREE.Matrix4().makeScale(s.scale, s.scale * (0.9 + s.hue * 0.25), s.scale))
          .setPosition(s.x, s.y, s.z);
        m.setMatrixAt(i, mat4);
        // lightness jitter only — bark/canopy keep their vertex colors
        col.setScalar(0.86 + s.hue * 0.28);
        m.setColorAt(i, col);
      }
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      this.trees.set(`${key}:${kind}`, m);
      this.scene.add(m);
    }
  }

  // ── M7 settlements — instanced architecture, enterable shells ──
  private static STYLE_WALL: Record<string, string> = {
    coastal: '#e5d9c2', adobe: '#c9a878', alpine: '#8a6b48', treehouse: '#7a5c3e' };
  private static STYLE_ROOF: Record<string, string> = {
    coastal: '#b8573c', adobe: '#b0926a', alpine: '#5c4a38', treehouse: '#4a6a3a' };

  /** rebuild settlements from spec+seed — pure data, deterministic. */
  private buildStructures() {
    for (const c of [...this.structures.children]) {
      this.structures.remove(c);
      c.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        const mat = m.material as THREE.Material | undefined; if (mat) mat.dispose();
      });
    }
    this.beWalls = [];
    const gen = this.world.generation;
    if (!gen?.spec?.settlements.length) return;
    const sea = this.world.laws?.seaLevel ?? 0;
    // layout samples the NATURAL field — the pads flatten heightAt,
    // so planning on the padded field would disagree with the pads
    const natural = (x: number, z: number) =>
      naturalHeight(gen.spec!, gen.seed, this.world.deltas?.terrain ?? [], x, z, this.world.deltas?.regions);
    const sets = settlementsFor(gen.spec, gen.seed, natural, sea);

    // gather every wall segment + roof + floor across settlements
    const segs: { s: { x0: number; z0: number; x1: number; z1: number; y: number; h: number }; col: string }[] = [];
    interface Piece { x: number; y: number; z: number; w: number; d: number; h: number; yaw: number; col: string }
    const floors: Piece[] = [], hips: Piece[] = [], flats: Piece[] = [];
    const roadVerts: number[] = [], roadIdx: number[] = [];
    for (const st of sets) {
      const wallCol = WorldView.STYLE_WALL[st.style] ?? '#9a8f80';
      const roofCol = WorldView.STYLE_ROOF[st.style] ?? '#6a5a48';
      for (const s of st.walls) segs.push({ s, col: wallCol });
      this.beWalls.push(...st.walls);
      for (const b of st.buildings) {
        const y = this.groundAt(b.x, b.z);
        floors.push({ x: b.x, y: y - 0.7, z: b.z, w: b.w + 0.6, d: b.d + 0.6, h: 0.7, yaw: b.yaw, col: '#7a7066' });
        const roofH = st.style === 'alpine' ? 4.2 : 2.6;
        const flat = st.style === 'adobe' || st.style === 'treehouse' || b.floors > 3;
        (flat ? flats : hips).push({ x: b.x, y: y + b.h - 0.5, z: b.z, w: b.w + 1.4, d: b.d + 1.4, h: flat ? 0.5 : roofH, yaw: b.yaw, col: roofCol });
      }
      for (const r of st.roads) {
        const base = roadVerts.length / 3;
        for (let i = 0; i < r.points.length; i++) {
          const [ax, az] = r.points[Math.max(0, i - 1)];
          const [bx, bz] = r.points[Math.min(r.points.length - 1, i + 1)];
          const dx = bx - ax, dz = bz - az, dl = Math.hypot(dx, dz) || 1;
          const nx = -dz / dl * r.width / 2, nz = dx / dl * r.width / 2;
          const [px, pz] = r.points[i];
          const gy = this.groundAt(px, pz) + 0.18;
          roadVerts.push(px - nx, gy, pz - nz, px + nx, gy, pz + nz);
          if (i) { const o = base + i * 2; roadIdx.push(o - 2, o, o - 1, o - 1, o, o + 1); }
        }
      }
    }
    const col = new THREE.Color(), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
    const box = new THREE.BoxGeometry(1, 1, 1); box.translate(0, 0.5, 0);
    // walls — one instanced box, scaled to each segment
    if (segs.length) {
      const wMesh = new THREE.InstancedMesh(box, new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 }), segs.length);
      segs.forEach(({ s, col: c }, i) => {
        const len = Math.hypot(s.x1 - s.x0, s.z1 - s.z0) || 0.01;
        const yaw = -Math.atan2(s.z1 - s.z0, s.x1 - s.x0);
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
        m4.compose(v.set((s.x0 + s.x1) / 2, s.y - 1.2, (s.z0 + s.z1) / 2), q, sc.set(len, s.h + 1.2, 0.35));
        wMesh.setMatrixAt(i, m4); wMesh.setColorAt(i, col.set(c));
      });
      wMesh.castShadow = true; this.structures.add(wMesh);
    }
    // floors + flat roofs share the box
    const slabs = [...floors, ...flats];
    if (slabs.length) {
      const fMesh = new THREE.InstancedMesh(box, new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 }), slabs.length);
      slabs.forEach((f, i) => {
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -f.yaw);
        m4.compose(v.set(f.x, f.y, f.z), q, sc.set(f.w, f.h, f.d));
        fMesh.setMatrixAt(i, m4); fMesh.setColorAt(i, col.set(f.col));
      });
      fMesh.castShadow = true; this.structures.add(fMesh);
    }
    // hip roofs — square pyramids aligned to the footprint
    if (hips.length) {
      const pyra = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4);
      pyra.rotateY(Math.PI / 4); pyra.translate(0, 0.5, 0);
      const rMesh = new THREE.InstancedMesh(pyra, new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0 }), hips.length);
      hips.forEach((f, i) => {
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -f.yaw);
        m4.compose(v.set(f.x, f.y, f.z), q, sc.set(f.w, f.h, f.d));
        rMesh.setMatrixAt(i, m4); rMesh.setColorAt(i, col.set(f.col));
      });
      rMesh.castShadow = true; this.structures.add(rMesh);
    }
    // roads — ribbons hugging the terrain
    if (roadVerts.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(roadVerts), 3));
      g.setIndex(roadIdx); g.computeVertexNormals();
      this.structures.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: '#6b6055', roughness: 1, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2 })));
    }
  }

  // ── M8 placed objects — assemblies planted in the world ──────
  /** `world.placements` keys a root id (entity or the subject itself —
      subjects have no object row) to a terrain spot. Rendered with the
      same node→mesh path as the object scene. Async (three.js +
      optional GLB); a stale build self-cancels via placedSeq. The
      in-flight build is tracked so physics/poses never bind to a
      group that's about to be replaced. */
  private buildPlaced() {
    const run = this.doBuildPlaced();
    this.placedBuilding = run;
    void run.finally(() => { if (this.placedBuilding === run) this.placedBuilding = null; });
  }
  private async doBuildPlaced() {
    const seq = ++this.placedSeq;
    const placements = this.world.placements ?? {};
    const T = await three();
    if (seq !== this.placedSeq || this.disposed) return;
    for (const c of [...this.placedRoot.children]) {
      this.placedRoot.remove(c);
      c.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose?.(); });
    }
    this.objectWalls = [];                                     // object colliders rebuild wholesale
    this.placedGroups.clear();
    this.phys?.dispose(); this.phys = null;                    // placement rebuild ends a drop session
    if (!Object.keys(placements).length || !this.world.generation) return;
    const spec = buildScene(this.world);
    const nodeById = new Map(spec.nodes.map((n) => [n.id, n]));
    const objs = new Map(this.world.objects.map((o) => [o.id, o]));
    const subtree = (rootId: string) => new Set(this.world.objects
      .filter((o) => { let cur = o.id, d = 0; while (d++ < 24) { if (cur === rootId) return true; const p = objs.get(cur)?.parent; if (!p) break; cur = p; } return false; })
      .map((o) => o.id));
    for (const [rootId, spot] of Object.entries(placements)) {
      const group = new THREE.Group();
      for (const id of subtree(rootId)) {
        const n = nodeById.get(id);
        if (!n) continue;
        const ng = await nodeGroup(T, n, spec);
        ng.userData.entityId = id;           // pose playback names entities
        group.add(ng);
      }
      if (!group.children.length) continue;
      group.userData.rootId = rootId;
      this.placedGroups.set(rootId, group);
      // yaw first, then seat the rotated footprint center on the spot —
      // assemblies whose scene origin isn't their ground plane still land
      // honestly (the box min touches the terrain)
      group.rotation.y = spot.yaw ?? 0;
      group.updateMatrixWorld(true);
      const seat = new THREE.Box3().setFromObject(group);
      const scx = (seat.min.x + seat.max.x) / 2, scz = (seat.min.z + seat.max.z) / 2;
      group.position.set(spot.x - scx, this.groundAt(spot.x, spot.z) - seat.min.y, spot.z - scz);
      group.userData.seatY = group.position.y;
      this.placedRoot.add(group);
      // a placed thing is solid — its bounding footprint becomes walls
      // so you can't walk through the rocket (door-less box is honest)
      const box = new THREE.Box3().setFromObject(group);
      const cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2;
      const hx = Math.max(0.3, (box.max.x - box.min.x) / 2), hz = Math.max(0.3, (box.max.z - box.min.z) / 2);
      const yb = box.min.y, ht = Math.max(0.5, box.max.y - box.min.y);
      this.objectWalls.push(
        { x0: cx - hx, z0: cz + hz, x1: cx + hx, z1: cz + hz, y: yb, h: ht },
        { x0: cx + hx, z0: cz + hz, x1: cx + hx, z1: cz - hz, y: yb, h: ht },
        { x0: cx + hx, z0: cz - hz, x1: cx - hx, z1: cz - hz, y: yb, h: ht },
        { x0: cx - hx, z0: cz - hz, x1: cx - hx, z1: cz + hz, y: yb, h: ht });
    }
  }

  /** time + weather → sun position, sky tint, fog, water level. */
  private applyAtmosphere() {
    const w = this.world;
    const time = w.time, weather = w.weather;
    const base = time ? new Date(time.dateTime).getHours() + new Date(time.dateTime).getMinutes() / 60 : 12;
    const hour = (base + this.clockOffset / 3600) % 24;
    const dayT = ((hour - 5.5) / 14) * Math.PI; // ~05:30 → 0, ~19:30 → π (M4: modulate by season/latitude)
    const elev = Math.sin(dayT), azim = Math.cos(dayT) * 1.6;
    const sunDir = new THREE.Vector3(Math.sin(azim + 0.6), Math.max(elev, -0.15), Math.cos(azim + 0.6)).normalize();
    const day = Math.max(0, elev);
    // dusk keeps a usable twilight floor — near-black is honest but unreadable
    const vis = 0.3 + day * 0.7;
    // H-M7 — after dusk the key light is the moon, which the sky
    // shader draws opposite the sun — so the light comes from the
    // same place the moon visibly is, not the sunken sun's path
    const lightDir = elev <= 0 ? sunDir.clone().multiplyScalar(-1) : sunDir;
    this.sun.position.copy(lightDir).multiplyScalar(1000).add(new THREE.Vector3(this.bounds / 2, 0, this.bounds / 2));
    this.sun.target.position.set(this.bounds / 2, 0, this.bounds / 2);
    this.sun.intensity = 0.5 + day * 2.6;
    this.sun.color.set(day > 0.25 ? '#fff4e0' : day > 0.05 ? '#ffd9a8' : '#a8b8d8'); // moonlight after dusk
    // grazing sun barely lights up-facing terrain — the hemisphere
    // carries twilight so the scene stays legible after dusk
    this.hemi.intensity = 0.85 + day * 0.75;
    this.hemi.color.copy(new THREE.Color('#4a5878')).lerp(new THREE.Color('#bcd4e8'), Math.min(1, day * 2.2));
    this.hemi.groundColor.set('#4a4038');
    const mat = this.skyDome.material as THREE.ShaderMaterial;
    mat.uniforms.sunDir.value.copy(sunDir);
    mat.uniforms.top.value.copy(SKY_TOP).lerp(NIGHT_TOP, 1 - vis);
    mat.uniforms.horizon.value.copy(SKY_HORIZON).lerp(NIGHT_HORIZON, 1 - vis);
    mat.uniforms.night.value = 1 - vis;
    // cloud layer coverage follows the weather state — 'clouds' is
    // broken cover, storm/fog are near-solid, clear is wisps
    if (this.cloudLayer) {
      const cm = this.cloudLayer.material as THREE.MeshBasicMaterial;
      const cover = { clear: 0.1, clouds: 0.5, rain: 0.75, snow: 0.75, storm: 0.92, fog: 0.85, dust: 0.3 }[weather?.state ?? 'clear'];
      cm.opacity = cover * (0.55 + 0.35 * vis);
      cm.color.set(weather?.state === 'storm' ? '#5a6472' : '#e8edf2').multiplyScalar(0.35 + vis * 0.65);
      if (this.cirrusLayer) {
        const cm2 = this.cirrusLayer.material as THREE.MeshBasicMaterial;
        cm2.opacity = (0.15 + cover * 0.4) * (0.5 + 0.5 * vis);
        cm2.color.set(weather?.state === 'storm' ? '#6a7482' : '#eef1f6').multiplyScalar(0.45 + vis * 0.55);
      }
      // cloud shadow dims the ground under heavy cover — both the
      // hemisphere-level light loss and the per-pixel puff shadow
      this.sun.intensity *= 1 - cover * 0.45;
      this.hemi.intensity *= 1 - cover * 0.2;
      if (this.terrainUniforms) (this.terrainUniforms as Record<string, { value: number }>).uCloudCover.value = cover;
    }
    // precipitation: rain falls fast + slants on wind, snow drifts
    if (this.precip) {
      const pm = this.precip.material as THREE.PointsMaterial;
      const wet = weather?.state === 'rain' || weather?.state === 'storm';
      const cold = weather?.state === 'snow';
      pm.opacity = wet || cold ? (weather?.intensity ?? 0.5) * (wet ? 0.75 : 0.9) : 0;
      pm.size = cold ? 2.4 : 1.3;
      pm.color.set(cold ? '#eef2f8' : '#9fb2c4');
    }
    // weather is real state — dust scatters warm, fog/storm close in
    const dusty = weather?.state === 'dust';
    if (dusty) {
      mat.uniforms.horizon.value.lerp(new THREE.Color('#c9a06a'), 0.55);
      this.sun.color.lerp(new THREE.Color('#e8b87a'), 0.5);
    }
    const fogColor = mat.uniforms.horizon.value as THREE.Color;
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.color.copy(fogColor);
      const density = weather?.state === 'fog' || weather?.state === 'storm' ? 0.45 : dusty ? 0.8 : 1;
      this.scene.fog.near = this.bounds * 0.8 * density;
      this.scene.fog.far = this.bounds * 2.8 * (weather?.state === 'storm' ? 0.7 : dusty ? 0.8 : 1);
    }
    this.waterPlane.position.y = w.laws?.seaLevel ?? 0;
    const wMat = this.waterPlane.material as THREE.MeshStandardMaterial;
    wMat.color.set(weather?.state === 'storm' ? '#263f52' : '#2e5d7d');
    wMat.roughness = weather?.state === 'storm' ? 0.45 : 0.18;
    // H-M3 water uniforms follow the real sky + sun, not a fixed look
    if (this.waterUniforms) {
      this.waterUniforms.uSunDir.value.copy(lightDir);   // moon glints at night
      this.waterUniforms.uSunCol.value.copy(this.sun.color);
      this.waterUniforms.uSkyCol.value.copy(fogColor);
    }
    // H-M7 — wet ground + snow accumulation track the real weather,
    // smoothed: rain wets in ~a second and dries on the same clock,
    // snow settles on flatter ground while it falls
    const rain = weather?.state === 'rain' || weather?.state === 'storm' ? (weather?.intensity ?? 0.5) : 0;
    const snowing = weather?.state === 'snow' ? (weather?.intensity ?? 0.5) : 0;
    this.rainT += (rain - this.rainT) * 0.28;
    this.snowT += (snowing - this.snowT) * 0.28;
    if (this.terrainUniforms) {
      const u = this.terrainUniforms as Record<string, { value: number }>;
      u.uRain.value = this.rainT;
      u.uSnowAccum.value = this.snowT;
    }
    this.renderer.toneMappingExposure = (weather?.state === 'storm' ? 0.9 : 1.15) * (0.6 + vis * 0.55);
  }

  // ── controls — drag look + WASD/QE fly ─────────────────────
  private bind() {
    const el = this.canvas.parentElement ?? this.canvas;
    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => { if ((e.button === 0 && !this.editing) || e.button === 2) { down = { x: e.clientX, y: e.clientY }; el.setPointerCapture?.(e.pointerId); } };
    const onMove = (e: PointerEvent) => {
      if (!down) return;
      this.look.yaw -= (e.clientX - down.x) * 0.004;
      this.look.pitch = Math.max(-1.4, Math.min(1.4, this.look.pitch - (e.clientY - down.y) * 0.004));
      down = { x: e.clientX, y: e.clientY };
    };
    const onUp = () => { down = null; };
    const onKey = (e: KeyboardEvent, on: boolean) => { if (!(e.target instanceof HTMLInputElement)) { if (on) this.keys.add(e.key.toLowerCase()); else this.keys.delete(e.key.toLowerCase()); } if (on) this.arriveT = 1; };
    const skipArrive = () => { this.arriveT = 1; };
    const kd = (e: KeyboardEvent) => onKey(e, true), ku = (e: KeyboardEvent) => onKey(e, false);
    el.addEventListener('pointerdown', onDown as EventListener);
    el.addEventListener('pointerdown', skipArrive);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    this.disposers.push(() => {
      el.removeEventListener('pointerdown', onDown as EventListener);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('keydown', kd);
      window.removeEventListener('keyup', ku);
    });
  }

  private tick = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.tick);
    const t = performance.now();
    this.frameTimes.push(t);
    if (this.frameTimes.length > 90) this.frameTimes.shift();
    const frameDt = Math.min(0.1, (t - this.lastT) / 1000);
    const f = new THREE.Vector3(-Math.sin(this.look.yaw) * Math.cos(this.look.pitch), Math.sin(this.look.pitch), -Math.cos(this.look.yaw) * Math.cos(this.look.pitch));
    const k = this.keys;
    const axis = (neg: string[], pos: string[]) => (pos.some((x) => k.has(x)) ? 1 : 0) - (neg.some((x) => k.has(x)) ? 1 : 0);
    if (this.mode === 'be' && this.body) {
      // Be — the controller owns position; the camera rides the eyes
      const jump = k.has(' ') && !this.jumpLatch; this.jumpLatch = k.has(' ');
      const toggleFly = k.has('f') && !this.flyLatch; this.flyLatch = k.has('f');
      this.body = stepAvatar(this.body, {
        forward: axis(['s', 'arrowdown'], ['w', 'arrowup']), strafe: axis(['a', 'arrowleft'], ['d', 'arrowright']),
        up: this.body.mode === 'walk' ? (jump ? 1 : 0) : axis(['e', 'c'], ['q', ' ']),
        sprint: k.has('shift'), yaw: this.look.yaw, toggleFly,
      }, frameDt, this.groundAt, this.world.laws ?? EARTH_LAWS, this.world.laws?.seaLevel ?? -Infinity,
        this.beWalls.length + this.objectWalls.length ? [...this.beWalls, ...this.objectWalls] : []);
      const eye = this.body.mode === 'swim' ? 0.4 : EYE_HEIGHT;
      // smoothed speed → vignette input + bob amplitude
      const hSpeed = Math.hypot(this.body.velocity[0], this.body.velocity[2]);
      this.speedNorm += (Math.min(1, hSpeed / 10) - this.speedNorm) * Math.min(1, frameDt * 5);
      let camY = this.body.position[1] + eye;
      // optional head bob — off by default, walks only, amplitude
      // follows real speed so it never pumps while you stand still
      if (this.comfort.bob && this.body.mode === 'walk' && this.body.grounded && hSpeed > 0.2) {
        this.bobPhase += hSpeed * frameDt * 2.2;
        camY += Math.sin(this.bobPhase) * 0.045 * Math.min(1, hSpeed / WALK_SPEED);
        if (this.hand) { this.hand.position.y = -0.27 + Math.sin(this.bobPhase * 0.5) * 0.012; }
      }
      this.camera.position.set(this.body.position[0], camY, this.body.position[2]);
      // arrival glide — from the remembered build camera down to the
      // eyes; ~1.1 s, eased, skipped by any input or reduced motion
      if (this.arriveT < 1 && this.arriveFrom) {
        this.arriveT = Math.min(1, this.arriveT + frameDt / 1.1);
        const e = 1 - Math.pow(1 - this.arriveT, 3);
        this.camera.position.lerpVectors(this.arriveFrom.pos, this.camera.position, e);
        const fromYaw = this.arriveFrom.look.yaw;
        const toYaw = this.look.yaw;
        this.look = {
          yaw: fromYaw + ((toYaw - fromYaw + Math.PI * 3) % (Math.PI * 2) - Math.PI) * e,
          pitch: this.arriveFrom.look.pitch + (0 - this.arriveFrom.look.pitch) * e,
        };
        if (this.arriveT >= 1) this.arriveFrom = null;
      }
    } else {
      // Build — free fly
      const sp = (k.has('shift') ? 480 : 140) * (1 / 60);
      const r = new THREE.Vector3().crossVectors(f, new THREE.Vector3(0, 1, 0)).normalize();
      this.vel.addScaledVector(f, sp * axis(['s', 'arrowdown'], ['w', 'arrowup']));
      this.vel.addScaledVector(r, sp * axis(['a', 'arrowleft'], ['d', 'arrowright']));
      this.vel.y += sp * axis(['e'], ['q', ' ']);
      this.camera.position.add(this.vel);
      this.vel.multiplyScalar(0.82);
      this.camera.position.y = Math.max(this.camera.position.y, -500);
    }
    const lookAt = this.camera.position.clone().add(f);
    this.camera.lookAt(lookAt);
    // stream around the camera
    // a mid-swap world can lack generation (collab sync landing) —
    // the view is about to be replaced; skip this frame's stream
    if (this.world.generation) this.streamer.update(this.reqBase(), this.camera.position.x, this.camera.position.z, this.bounds);
    // evict far tiles (and their trees) — paused while tracing: R1
    // reparents near-field meshes into its trace scene, and disposing
    // geometry the BVH owns would corrupt the trace. Re-home rebuilds.
    const tracing = this.tracer?.active;
    if (!tracing) for (const [key, mesh] of this.meshes) {
      const t = mesh.userData.tile as string;
      if (!this.streamer.wanted.has(t)) {
        this.scene.remove(mesh); mesh.geometry.dispose(); this.meshes.delete(key);
        for (const tk of [...this.trees.keys()].filter((k) => k === key || k.startsWith(key + ':'))) {
          const tr = this.trees.get(tk)!; this.scene.remove(tr); tr.dispose(); this.trees.delete(tk);
        }
      }
    }
    // live world time — speed≠0 drifts the clock; atmosphere follows.
    // A canonical dateTime change (user slid the clock) is authoritative —
    // tracked here because the reducer may mutate the same object.
    const dt = Math.min(0.1, (t - this.lastT) / 1000);
    this.lastT = t;
    const dateTime = this.world.time?.dateTime;
    if (dateTime !== this.lastDateTime) { this.lastDateTime = dateTime; this.clockOffset = 0; }
    const speed = this.world.time?.speed ?? 0;
    if (speed !== 0) {
      this.clockOffset += dt * speed;
      this.atmoT += dt;
      if (this.atmoT > 0.25) { this.atmoT = 0; this.applyAtmosphere(); }
    }
    // water shimmer — a low swell; displacement is honest movement
    this.waterClock += dt;
    if (this.waterUniforms) this.waterUniforms.uTime.value = this.waterClock;
    // cloud drift — the puff layer + its ground shadow share one offset
    const wind = (this.world.laws?.windBase ?? 4) * 0.00004;
    this.cloudDrift.x += dt * wind; this.cloudDrift.y += dt * wind * 0.6;
    if (this.cloudPuffTex) { this.cloudPuffTex.offset.set(this.cloudDrift.x, this.cloudDrift.y); }
    if (this.terrainUniforms) (this.terrainUniforms.uCloudOff as { value: THREE.Vector2 }).value.copy(this.cloudDrift);
    this.waterPlane.position.y = (this.world.laws?.seaLevel ?? 0) + Math.sin(this.waterClock * 0.6) * 0.15;
    // precipitation falls through the camera box
    if (this.precip && (this.precip.material as THREE.PointsMaterial).opacity > 0.01) {
      const cold = this.world.weather?.state === 'snow';
      const fall = cold ? -180 * dt : -900 * dt;
      const wind = (this.world.laws?.windBase ?? 4) * dt * 2;
      const attr = this.precip.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < attr.count; i++) {
        attr.array[i * 3 + 1] += fall + (cold ? Math.sin(this.waterClock * 2 + i) * 0.4 : 0);
        attr.array[i * 3] += wind;
        if (attr.array[i * 3 + 1] < -1) attr.array[i * 3 + 1] += 2;
        if (attr.array[i * 3] > 1) attr.array[i * 3] -= 2;
      }
      attr.needsUpdate = true;
      // the box follows the camera — 120m³ of falling weather
      const s = 60;
      this.precip.scale.set(s, s, s);
      this.precip.position.copy(this.camera.position);
    }
    // cloud drift on wind
    if (this.cloudLayer) {
      const tex = (this.cloudLayer.material as THREE.MeshBasicMaterial).map;
      if (tex) { tex.offset.x += dt * 0.003 * (1 + (this.world.laws?.windBase ?? 0) / 8); }
    }
    // M10 — live Rapier session: dropped assemblies settle onto the
    // terrain heightfield; body pose maps back through the seat offset
    if (this.phys) {
      this.phys.step(frameDt);
      for (const group of this.placedGroups.values()) {
        if (!group.userData.physBody) continue;
        const p = this.phys.pose(group.userData.rootId as string);
        if (!p) continue;
        group.quaternion.set(p.rot[0], p.rot[1], p.rot[2], p.rot[3]);
        const off = (group.userData.centerLocal as THREE.Vector3).clone().applyQuaternion(group.quaternion);
        group.position.set(p.pos[0] - off.x, p.pos[1] - off.y, p.pos[2] - off.z);
      }
    }
    this.resize();
    // portal rings breathe — slow spin + emissive pulse
    if (this.portals.children.length) {
      this.portalSpin += dt;
      for (const g of this.portals.children) {
        const ring = g.userData.ring as THREE.Mesh | undefined;
        if (ring) { ring.rotation.z = this.portalSpin * 0.25; (ring.material as THREE.MeshStandardMaterial).emissiveIntensity = 1 + Math.sin(this.portalSpin * 1.4) * 0.35; }
      }
    }
    if (this.tracer?.active) {
      // R1 — progressive path tracing; camera motion resets
      // accumulation, long travel re-homes the near field
      if (!this.lastCamPos.equals(this.camera.position)
        || this.lastCamLook.yaw !== this.look.yaw || this.lastCamLook.pitch !== this.look.pitch) {
        this.lastCamPos.copy(this.camera.position);
        this.lastCamLook = { ...this.look };
        this.tracer.onCameraMove(this.camera, this.scene);
      }
      this.tracer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    this.frameMs.push(performance.now() - t);
    if (this.frameMs.length > 90) this.frameMs.shift();
    this.adaptQuality();
  };

  /** adaptive quality — drop pixel ratio when the REAL frame rate
      sags below the budget, restore when it recovers. Honest
      degradation, not a fake cap. */
  private adaptQuality() {
    if (this.frameTimes.length < 60) return;
    const next = nextQualityTier(this.fps(), this.qualityTier);
    if (next === this.qualityTier) return;
    this.qualityTier = next;
    this.renderer.setPixelRatio(next === 1 ? 1.25 : next === 0 ? 1 : Math.min(2, window.devicePixelRatio));
    this.frameTimes.length = 0;
    this.frameMs.length = 0;
  }

  private resize() {
    const el = this.canvas.parentElement;
    const w = el?.clientWidth ?? 800, h = el?.clientHeight ?? 600;
    if (this.canvas.width !== w * this.renderer.getPixelRatio() || this.canvas.height !== h * this.renderer.getPixelRatio()) {
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    for (const d of this.disposers) d();
    this.streamer.dispose();
    for (const m of this.meshes.values()) { this.scene.remove(m); m.geometry.dispose(); }
    this.meshes.clear();
    for (const tr of this.trees.values()) { this.scene.remove(tr); tr.dispose(); }
    this.trees.clear();
    for (const g of this.treeGeoCache.values()) g.dispose();
    this.treeGeoCache.clear();
    for (const g of this.peerMarkers.values()) this.scene.remove(g);
    this.peerMarkers.clear();
    for (const t of this.peerTexCache.values()) t.dispose();
    this.peerTexCache.clear();
    this.terrainMatCache?.dispose(); this.terrainMatCache = null;
    this.tracer?.disengage(this.scene);
    this.phys?.dispose(); this.phys = null;
    this.renderer.dispose();
  }
}
