// ─────────────────────────────────────────────────────────────
// WORLD VIEW — the generated world in Three.js. Terrain tiles
// stream in from the worker pool at camera-scaled LOD; water and
// sky read world state (sea level, weather, time) directly.
// Procedural geometry — labeled "generated" everywhere it matters.
// ─────────────────────────────────────────────────────────────

import * as THREE from 'three';
import type { WorldState } from '../core/types';
import { EARTH_LAWS, vibeOf } from '../core/worldmodel';
import { TileStreamer } from './stream';
import { TILE_VERTS, tileId, tileOrigin, tileStep } from './tiles';
import { heightAt, naturalHeight, terrainParamsFor } from './terrain';
import { specBiomes } from './climate';
import { vegSpots, type VegSpecies, type VegSpot } from './vegetation';
import { settlementsFor, type Settlement } from './settlements';
import { landmarksFor } from './landmarks';
import { entrySpotFor } from './entry';
import { three, nodeGroup } from '../space/render';
import { buildScene } from '../space/scene';
import { hashf3 } from '../core/prng';
import { WorldTracer } from './reality';
import { bakeTerrainAO, shadePatches, bounceFor } from './lightmap';
import { presetForTier, qualityCeiling, adaptTier, type WorldQualityPreset } from './quality';
import { vegMaterialParams, shellMaterialParams, WATER_MATERIAL } from './materials';
import type { PostHandle } from '../space/post';
import type { AvatarState, DriveLog } from '../core/worldmodel';
import { bodyFrom, stepAvatar, toState, EYE_HEIGHT, WALK_SPEED, type AvatarBody, type ColliderSeg } from '../avatar/controller';
import { stepDrive, DriveRecorder, type DriveSpec, type DriveEnv, type DriveState } from './drive';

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

const UP = new THREE.Vector3(0, 1, 0);
const SKY_TOP = new THREE.Color('#1b2f52');
const SKY_HORIZON = new THREE.Color('#9fb8cf');
const NIGHT_TOP = new THREE.Color('#04070f');
const NIGHT_HORIZON = new THREE.Color('#16202e');
const PRECIP_N = 4000;          // the weather particle field — presets draw a fraction

// ── settlement massing — the spec's style word drives silhouette,
//    palette and detail. A one-off structure word ('tea house',
//    'hotel', 'observatory') resolves through the same table. ──
type RoofKind = 'hip' | 'flat' | 'steep' | 'tier' | 'dome';
interface StyleLook { wall: string; roof: string; roofKind: RoofKind; trunk?: boolean; garden?: boolean; winRows: number }
const STYLE_LOOKS: Record<string, StyleLook> = {
  coastal: { wall: '#e5d9c2', roof: '#b8573c', roofKind: 'hip', winRows: 1 },
  adobe: { wall: '#c9a878', roof: '#b0926a', roofKind: 'flat', winRows: 1 },
  alpine: { wall: '#8a6b48', roof: '#5c4a38', roofKind: 'steep', winRows: 2 },
  treehouse: { wall: '#7a5c3e', roof: '#4a6a3a', roofKind: 'flat', trunk: true, winRows: 1 },
  urban: { wall: '#8d97a5', roof: '#5a6570', roofKind: 'flat', winRows: 8 },
  town: { wall: '#b3a58e', roof: '#7a5a44', roofKind: 'hip', winRows: 2 },
  village: { wall: '#a89a82', roof: '#6f5643', roofKind: 'hip', winRows: 1 },
  undersea: { wall: '#7a8a92', roof: '#3f5a66', roofKind: 'dome', winRows: 1 },
};
const STYLE_WORDS: [RegExp, StyleLook][] = [
  [/\b(?:tea|pagoda|temple|shrine|dojo|zen)\b/, { wall: '#5f4a36', roof: '#37424e', roofKind: 'tier', winRows: 1 }],
  [/\b(?:alpine|chalet|lodge|cabin|hut|bothy|refuge|hermitage|shack)\b/, { wall: '#8a6b48', roof: '#5c4a38', roofKind: 'steep', winRows: 1 }],
  [/\b(?:hotel|inn|tavern|villa|mansion|manor|monastery|bathhouse|hall)\b/, { wall: '#b8a992', roof: '#6b4f3e', roofKind: 'hip', winRows: 3 }],
  [/\b(?:castle|fort|keep)\b/, { wall: '#8d8578', roof: '#4a4f58', roofKind: 'steep', winRows: 2 }],
  [/\b(?:observatory)\b/, { wall: '#9aa4ac', roof: '#5a6570', roofKind: 'dome', winRows: 1 }],
  [/\b(?:windmill|mill|tower|watchtower|silo|minaret|bunker|hangar|station|gatehouse)\b/, { wall: '#9a8f80', roof: '#5c4a38', roofKind: 'steep', winRows: 1 }],
  [/\b(?:barn|farmhouse|stable)\b/, { wall: '#7a5540', roof: '#8a4a38', roofKind: 'hip', winRows: 1 }],
  [/\b(?:greenhouse|conservatory)\b/, { wall: '#8fa8a0', roof: '#a8c8c0', roofKind: 'flat', winRows: 2 }],
  [/\b(?:cottage|farm|house|home)\b/, STYLE_LOOKS.village],
];
function styleLook(style: string, size: string): StyleLook {
  const s = style.toLowerCase();
  if (STYLE_LOOKS[s]) return { ...STYLE_LOOKS[s], garden: s === 'urban' };
  for (const [re, look] of STYLE_WORDS) if (re.test(s)) return look;
  return STYLE_LOOKS[size === 'city' ? 'urban' : 'village'];
}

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
  private waterTiles = new Map<string, THREE.Mesh>();
  private structures = new THREE.Group();
  private landmarkGroup = new THREE.Group();
  private settlementList: Settlement[] = [];
  private beams: THREE.Object3D[] = [];
  private smokes: { spr: THREE.Sprite; x: number; y: number; z: number; ph: number }[] = [];
  private fallMats: THREE.ShaderMaterial[] = [];
  private windowMat: THREE.MeshStandardMaterial | null = null;
  // city skyglow — light pollution: one additive billboard per
  // settlement, lifted over the rooftops. Honest physics: a town's
  // lamps scatter off the air into a visible dome at night; the
  // vibe's saturation pushes it from tungsten toward electric hues.
  private cityGlows: THREE.Sprite[] = [];
  private glowTexC: THREE.CanvasTexture | null = null;
  private glowTexture(): THREE.CanvasTexture {
    if (this.glowTexC) return this.glowTexC;
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const g = cv.getContext('2d')!;
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,255,255,0.85)');
    grad.addColorStop(0.4, 'rgba(255,255,255,0.32)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
    this.glowTexC = new THREE.CanvasTexture(cv);
    return this.glowTexC;
  }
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
  private preset: WorldQualityPreset = presetForTier(2);   // S7 — the coherent tier preset
  private pinnedTier: number | null = null;              // QA/QA-pin: null = adaptive
  private adaptStreak = { low: 0 };                      // sustained-sag counter (per ~1.5 s window)
  private adaptClock = 0;
  private post: PostHandle | null = null;                // S7 — HDR post chain (GTAO+bloom+grain)
  private postPromise: Promise<void> | null = null;
  private postFailed = false;
  private aoClip = new THREE.Box3();                     // GTAO clip box — follows the camera
  private bounce = new THREE.DirectionalLight();         // S7 — LPV-style ground bounce
  private vegMats = new Map<string, THREE.MeshStandardMaterial>();
  private shadeMesh: THREE.Mesh | null = null;           // baked contact AO under shells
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
  private mode: 'build' | 'be' | 'drive' = 'build';
  private body: AvatarBody | null = null;
  // ── P12 drive mode — you drive a placed vehicle on the real
  //    heightfield. Same solver, same 60 Hz step, same inputs the
  //    canonical replay uses — the record reproduces this drive. ──
  private drive: {
    rootId: string;
    group: THREE.Group;
    /** footprint center + box-min in group-local space — the group's
        origin isn't its ground point (buildPlaced seats the box), so
        the per-frame pose maps through these instead of re-boxing */
    centerLocal: THREE.Vector3;
    seatMinY: number;
    start: { x: number; z: number; yaw: number };
    state: DriveState;
    spec: DriveSpec;
    env: DriveEnv;
    recorder: DriveRecorder;
    acc: number;             // fixed-step accumulator — live == replay
    steer: number;           // eased wheel input, recorded quantized
    dist: number;
    prevMode: 'build' | 'be';
  } | null = null;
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
    this.scene.add(this.bounce); this.scene.add(this.bounce.target);
    this.bounce.intensity = 0;              // applyAtmosphere feeds the real sun/albedo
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
    this.scene.add(this.landmarkGroup);
    this.scene.add(this.placedRoot);
    this.buildStructures();
    this.buildLandmarks();
    void this.buildPlaced();
    this.applyAtmosphere();
    this.bind();
    void this.ensurePost();                 // S7 — post chain arrives async; bare render until then
    this.tick();
  }

  /** S7 — the HDR post chain. Async (three/examples import); any
      failure leaves the honest bare render. */
  private ensurePost(): Promise<void> {
    if (this.postPromise) return this.postPromise;
    this.postPromise = (async () => {
      try {
        const [{ createPostChain }, T] = await Promise.all([import('../space/post'), three()]);
        if (this.disposed) return;
        const b = this.preset;
        this.post = await createPostChain(T, this.renderer as never, this.scene, this.camera, {
          msaaSamples: b.msaaSamples, gtao: b.gtao, gtaoSamples: b.gtaoSamples,
          gtaoRadius: b.gtaoRadius, gtaoClip: b.gtaoClip,
          bloom: b.bloom, bloomStrength: b.bloomStrength, bloomThreshold: b.bloomThreshold,
          grain: b.grain, vignette: b.vignette,
        }, this.aoClip, 'aces');
        if (this.disposed) { this.post.dispose(); this.post = null; return; }
        this.applyPreset(this.preset.tier);          // sync passes to the live preset
      } catch { this.postFailed = true; this.post = null; }
    })();
    return this.postPromise;
  }

  /** S7 — apply one coherent tier preset: resolution, post passes,
      bake strength, particle budget. Honest degrade, not a cap. */
  private applyPreset(tier: number) {
    const p = presetForTier(tier);
    this.preset = p;
    this.qualityTier = p.tier;
    const dpr = Math.min(window.devicePixelRatio || 1, p.pixelRatioCap);
    this.renderer.setPixelRatio(dpr);
    if (p.post && !this.post && !this.postFailed) void this.ensurePost();
    if (this.post) {
      this.post.setGtao(p.gtao);
      this.post.updateGtao({ radius: p.gtaoRadius, samples: p.gtaoSamples || 16 });
      this.post.setBloom(p.bloom);
      this.post.setGrain(p.grain);
      this.post.setVignette(p.vignette);
      this.post.composer.setPixelRatio(dpr);
    }
    if (this.terrainUniforms) {
      const u = this.terrainUniforms as Record<string, { value: number }>;
      u.uAOStrength.value = p.bakedAO ? p.aoStrength : 0;
    }
    if (this.precip) this.precip.geometry.setDrawRange(0, Math.floor(PRECIP_N * p.precipScale));
    if (!p.bounceLight) this.bounce.intensity = 0;   // else applyAtmosphere drives it
    if (this.shadeMesh) this.shadeMesh.visible = p.bakedAO;
    this.resize();
  }

  /** QA seam — pin a tier for measurement ('auto' hands control
      back to the adaptive budget). Canonical quality preference
      still caps the ladder. */
  setQuality(t: 'auto' | number) {
    this.pinnedTier = t === 'auto' ? null : Math.max(0, Math.min(2, Math.round(t)));
    if (this.pinnedTier !== null) this.applyPreset(Math.min(this.pinnedTier, qualityCeiling(this.world.reality?.quality)));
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
      for (const wp of this.waterTiles.values()) { this.scene.remove(wp); wp.geometry.dispose(); }
      this.waterTiles.clear();
      this.terrainMatCache?.dispose(); this.terrainMatCache = null;   // spec params feed its uniforms
      this.streamer.invalidate();
      this.buildStructures();   // settlements derive from spec+seed+deltas
      this.buildLandmarks();    // landmarks too
      if (prevTerrain !== w.generation?.spec?.terrain) {
        if (this.cloudDeck) { this.scene.remove(this.cloudDeck); this.cloudDeck.geometry.dispose(); this.cloudDeck = null; }
        this.buildCloudDeck();
      }
    }
    if (changedAtmo || changedSpec) this.applyAtmosphere();   // spec carries the vibe — fog/contrast/haze follow it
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
    if (this.post && this.preset.post) this.post.render();
    else this.renderer.render(this.scene, this.camera);
    return { url: this.canvas.toDataURL('image/png'), tier: 'R0', samples: 1 };
  }

  /** the req base for every tile — spec, seed, deltas live in state */
  private reqBase() {
    const g = this.world.generation!;
    return { spec: g.spec!, seed: g.seed, laws: this.world.laws ?? EARTH_LAWS,
      deltas: { terrain: this.world.deltas?.terrain ?? [], water: this.world.deltas?.water ?? [], regions: this.world.deltas?.regions ?? [] } };
  }

  stats() { return { ...this.streamer.stats, tiles: this.meshes.size, fps: this.fps(), drawMs: this.drawMs(), quality: this.qualityTier, preset: this.preset.name, post: !!(this.post && this.preset.post) }; }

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
      separated stages hide, burning engines glow. A drive pose
      carries x/z/h/yaw in real meters — the driven group rides the
      recorded trajectory with the same seat math the live drive
      used. Presentation only: playback never writes canonical state. */
  setPose(p: import('../space/render').Pose | null): void {
    const rp = p && 'climb' in p ? p : null;   // RocketPose shape
    const dp = p && 'drive' in p ? p : null;   // DrivePose shape
    for (const group of this.placedGroups.values()) {
      const isDriven = !!dp && group.userData.rootId === dp.drive;
      // a live drive owns the group's pose — playback never fights it
      if (this.drive && group.userData.rootId === this.drive.rootId) continue;
      if (isDriven && dp) {
        if (group.userData.dSeatY === undefined) {
          // measure the local footprint once — same seat math as
          // enterDrive, cached on the group
          const kp = group.position.clone(), ky = group.rotation.y;
          group.position.set(0, 0, 0); group.rotation.y = 0; group.updateMatrixWorld(true);
          const b = new THREE.Box3().setFromObject(group);
          group.userData.dCenter = b.getCenter(new THREE.Vector3());
          group.userData.dSeatY = b.min.y;
          group.position.copy(kp); group.rotation.y = ky; group.updateMatrixWorld(true);
        }
        group.userData.drove = true;
        group.traverse((o) => { o.visible = true; });
        const c = (group.userData.dCenter as THREE.Vector3).clone().applyAxisAngle(UP, dp.yaw);
        group.rotation.y = dp.yaw;
        group.position.set(dp.at[0] - c.x, dp.at[1] - (group.userData.dSeatY as number), dp.at[2] - c.z);
        continue;
      }
      if (!rp) {
        group.traverse((o) => { o.visible = true; });
        if (group.userData.seatY !== undefined && !group.userData.physBody)
          group.position.y = group.userData.seatY;
        if (group.userData.drove) {
          // the drive pose released — the canonical placement
          // re-seats the group where the record (or an earlier op)
          // last parked it
          const spot = this.world.placements?.[group.userData.rootId as string];
          if (spot) {
            group.rotation.y = spot.yaw ?? 0;
            const c = (group.userData.dCenter as THREE.Vector3 | undefined)?.clone().applyAxisAngle(UP, group.rotation.y);
            group.position.set(spot.x - (c?.x ?? 0), this.groundAt(spot.x, spot.z) - (group.userData.dSeatY ?? 0), spot.z - (c?.z ?? 0));
          }
          delete group.userData.drove;
        }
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
    this.leaveDrive();   // stepping out of the vehicle first
    if (this.mode === 'build') this.buildCam = { position: this.camera.position.clone(), look: { ...this.look } };
    // S6 — a real point of first contact: the [0,0,0] sentinel or a
    // drowned spawn relocates to the entry vantage (dry, walkable,
    // facing the town); a stated spawn the user set is honored as-is
    const sea = this.world.laws?.seaLevel ?? -Infinity;
    const g0 = this.groundAt(at.position[0], at.position[2]);
    if ((at.position[0] === 0 && at.position[2] === 0) || g0 < sea - 0.2) {
      const e = this.entrySpot();
      at = { ...at, position: e.position, heading: e.heading };
    }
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
    this.leaveDrive();   // a drive ends when you leave — the caller
                         // should leaveDrive() first to keep the log
    const out = this.body ? toState(this.body) : null;
    this.mode = 'build';
    this.body = null;
    this.arriveT = 1;
    if (this.hand) this.hand.visible = false;
    if (this.buildCam) { this.camera.position.copy(this.buildCam.position); this.look = { ...this.buildCam.look }; }
    return out;
  }

  // ── P12 drive mode — the wheel of a placed vehicle ──────────
  /** take the wheel. `spec` is the car's resolved tune (the caller
      derives it from canonical params — the view never guesses).
      False when the placement's group isn't built yet — await
      placedReady() and retry. Inputs record as change-events;
      leaveDrive() returns the log for a `drive-record` commit. */
  enterDrive(rootId: string, spec: DriveSpec): boolean {
    const group = this.placedGroups.get(rootId);
    const spot = this.world.placements?.[rootId];
    if (!group || !spot || !this.world.generation?.spec || this.drive) return false;
    // a Rapier drop session on the same group would fight the drive
    // pose — the drop ends honestly
    if (group.userData.physBody) this.resetPhysics();
    // measure the footprint in local space once — the per-frame pose
    // is then two vector ops, not a bounding-box walk
    const keepPos = group.position.clone(), keepYaw = group.rotation.y;
    group.position.set(0, 0, 0); group.rotation.y = 0; group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(group);
    const centerLocal = box.getCenter(new THREE.Vector3());
    const seatMinY = box.min.y;
    group.position.copy(keepPos); group.rotation.y = keepYaw; group.updateMatrixWorld(true);
    if (this.mode === 'build' && !this.buildCam)
      this.buildCam = { position: this.camera.position.clone(), look: { ...this.look } };
    this.drive = {
      rootId, group, centerLocal, seatMinY,
      start: { x: spot.x, z: spot.z, yaw: spot.yaw ?? 0 },
      state: { t: 0, x: spot.x, z: spot.z, yaw: spot.yaw ?? 0, v: 0, beached: false, contact: 1 },
      spec,
      env: { sea: this.world.laws?.seaLevel ?? -Infinity, gravity: this.world.laws?.gravity ?? 9.81, bounds: this.bounds },
      recorder: new DriveRecorder(),
      acc: 0, steer: 0, dist: 0,
      prevMode: this.mode === 'be' ? 'be' : 'build',
    };
    this.mode = 'drive';
    this.arriveT = 1;
    if (this.hand) this.hand.visible = false;
    this.setEditing(false);
    return true;
  }

  /** step out. Returns the recorded input log — the caller commits
      it as a `drive-record` op (the reducer replays it through the
      same solver and parks the vehicle where the drive ended).
      Entered from Be mode → you're standing beside where the car
      stopped; from Build → back to the build camera. The placed
      group stays at the drive's end pose until the commit lands —
      same solver, same end point, no visible jump. */
  leaveDrive(): DriveLog | null {
    const d = this.drive;
    if (!d) return null;
    this.drive = null;
    d.recorder.finish(d.state.t);
    const log: DriveLog | null = d.recorder.inputs.length
      ? { rootId: d.rootId, start: { ...d.start }, inputs: d.recorder.inputs.slice() }
      : null;
    if (d.prevMode === 'be' && this.body) {
      const fx = Math.cos(d.state.yaw), fz = -Math.sin(d.state.yaw);
      const bx = d.state.x - fz * 2.6, bz = d.state.z + fx * 2.6;   // the driver's side
      this.body.position = [bx, this.groundAt(bx, bz), bz];
      this.body.velocity = [0, 0, 0];
      this.body.heading = d.state.yaw - Math.PI / 2;              // avatar yaw convention (-z at 0)
      this.mode = 'be';
      this.look = { yaw: this.body.heading, pitch: -0.1 };
      if (this.hand) this.hand.visible = true;
    } else {
      this.mode = 'build';
      if (this.buildCam) { this.camera.position.copy(this.buildCam.position); this.look = { ...this.buildCam.look }; }
    }
    return log;
  }

  isDriving() { return !!this.drive; }
  driveRootId() { return this.drive?.rootId ?? null; }

  // ── The Unveiling — a slow arc around the world's heart.
  //    Presentation only: the build camera resumes where the arc
  //    lands; no state moves. ──
  private unveil: {
    t0: number; dur: number;
    cx: number; cy: number; cz: number;
    r: number; a0: number; y0: number;
    onDone?: () => void;
  } | null = null;

  /** start the arc — focus on the terrain's heart, sweep ~150° over
      `durationMs`. False when a world isn't showing or the camera
      belongs to Be/Drive. */
  unveilArc(durationMs: number, onDone?: () => void): boolean {
    if (this.mode !== 'build' || !this.world.generation) return false;
    const cx = 0, cz = 0;
    const cy = this.groundAt(cx, cz) + Math.max(30, this.bounds * 0.06);
    const dx = this.camera.position.x - cx, dz = this.camera.position.z - cz;
    this.unveil = {
      t0: performance.now(), dur: Math.max(1200, durationMs),
      cx, cy, cz,
      r: Math.max(120, Math.hypot(dx, dz)),
      a0: Math.atan2(dz, dx),
      y0: this.camera.position.y,
      onDone,
    };
    return true;
  }
  /** placed groups land async — drive entry waits on this. */
  placedReady() { return this.placedBuilding ?? Promise.resolve(); }

  /** live read-out for the shell's HUD — derived, never canonical. */
  driveHud(): { kmh: number; dist: number; t: number; beached: boolean; contact: number; inputs: number; rootId: string } | null {
    const d = this.drive;
    if (!d) return null;
    return {
      kmh: Math.abs(d.state.v) * 3.6,
      dist: d.dist,
      t: d.state.t,
      beached: d.state.beached,
      contact: d.state.contact,
      inputs: d.recorder.inputs.length,
      rootId: d.rootId,
    };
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
    let spots: VegSpot[] | undefined;
    if (r.tile.level <= 1) {
      // plants only where you'd see them — computed once per tile so
      // the instanced meshes AND the ground-shade bake agree
      spots = vegSpots(this.world.generation!.spec!, this.world.generation!.seed,
        this.world.laws ?? EARTH_LAWS, this.world.deltas?.terrain ?? [], r.tile, r.moisture, r.biome);
      this.addVegetation(r, spots);
      this.addWaterPatch(r); // rivers + raised lakes ride the same tiles
    }
    const geo = this.tileGeometry(r, spots);
    const mesh = new THREE.Mesh(geo, this.terrainMat());
    const [ox, oz] = tileOrigin(r.tile);
    mesh.position.set(ox, 0, oz);
    mesh.userData.tile = key;
    this.meshes.set(key, mesh);
    this.scene.add(mesh);
  }

  // ── per-tile water — rivers follow the channels the hydraulic
  //    pass carved (flow field), spec/delta lakes stand at their own
  //    level. The ocean plane carries sea-level water; patches carry
  //    everything else. Vertices tuck under terrain at dry edges so
  //    shorelines blend instead of clipping. ──
  private addWaterPatch(r: TileResult) {
    const gen = this.world.generation!;
    const spec = gen.spec!;
    const sl = Number.isFinite(spec.water.seaLevel) ? spec.water.seaLevel : (this.world.laws?.seaLevel ?? 0);
    const V = TILE_VERTS, step = tileStep(r.tile.level), [ox, oz] = tileOrigin(r.tile);
    const RIVER_MIN = 90;
    const riversOn = spec.water.rivers > 0 || spec.water.lakes > 0 || spec.water.ocean;
    const surf = new Float32Array(V * V).fill(NaN);
    let wet = 0;
    for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) {
      const o = j * V + i, h = r.height[o], wl = r.water[o], f = r.flow[o];
      if (Number.isFinite(wl) && wl > sl + 0.05 && h < wl) { surf[o] = wl; wet++; continue; }  // raised lake
      if (riversOn && f > RIVER_MIN && h > (Number.isFinite(wl) ? wl : -Infinity) + 0.35) {
        surf[o] = h + Math.min(1.4, 0.18 + Math.log10(f / RIVER_MIN) * 0.6); wet++;             // channel water
      }
    }
    if (!wet) return;
    const pos: number[] = [], depth: number[] = [], idx: number[] = [];
    const vKey = new Map<number, number>();
    const vert = (o: number) => {
      const hit = vKey.get(o);
      if (hit !== undefined) return hit;
      const i = o % V, j = (o / V) | 0, h = r.height[o], s = surf[o];
      const w = Number.isFinite(s);
      vKey.set(o, pos.length / 3);
      pos.push(ox + i * step, w ? s : h - 0.15, oz + j * step);
      depth.push(w ? Math.min(4, Math.max(0, s - h)) : 0);
      return vKey.get(o)!;
    };
    for (let j = 0; j < V - 1; j++) for (let i = 0; i < V - 1; i++) {
      const o = j * V + i;
      const w = [surf[o], surf[o + 1], surf[o + V], surf[o + V + 1]].filter(Number.isFinite).length;
      if (w < 2) continue;
      const a = vert(o), b = vert(o + 1), c = vert(o + V), d = vert(o + V + 1);
      idx.push(a, c, b, b, c, d);
    }
    if (!idx.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('aDepth', new THREE.BufferAttribute(new Float32Array(depth), 1));
    const nrm = new Float32Array(pos.length);
    for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.setIndex(idx);
    const mesh = new THREE.Mesh(g, this.waterMat());
    mesh.userData.noTrace = true;
    this.waterTiles.set(tileId(r.tile), mesh);
    this.scene.add(mesh);
  }

  // H-M1 — one shared terrain material, shader-patched for real
  // surface: per-pixel grain, slope→rock, altitude snow (terrain
  // character decides the line — deserts get none), shore wet band.
  private terrainMatCache: THREE.MeshStandardMaterial | null = null;
  private terrainMat(): THREE.MeshStandardMaterial {
    if (this.terrainMatCache) return this.terrainMatCache;
    const gen = this.world.generation;
    const p = gen?.spec ? terrainParamsFor(gen.spec) : null;   // vibe-scaled params — snowline agrees with the field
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
      // vibe — valley mist + micro-normal strength ride the resolved
      // vector; applyAtmosphere feeds the real numbers every pass
      sh.uniforms.uHaze = { value: 0 };
      sh.uniforms.uHazeAlt = { value: sea + 90 };
      sh.uniforms.uMicro = { value: 0.30 };
      // S7 — baked vertex AO strength (the data lands per-tile as
      // aAO; this only scales it — toggles need no rebuild)
      sh.uniforms.uAOStrength = { value: this.preset.bakedAO ? this.preset.aoStrength : 0 };
      this.terrainUniforms = sh.uniforms as never;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWpos;\nvarying float vH;\nattribute float aAO;\nvarying float vAO;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWpos = (modelMatrix * vec4(position,1.0)).xyz;\nvH = vWpos.y;\nvAO = aAO;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec3 vWpos; varying float vH; varying float vAO;
uniform float uSnow; uniform float uSea;
uniform float uRain; uniform float uSnowAccum;
uniform float uAOStrength;
uniform float uHaze; uniform float uHazeAlt; uniform float uMicro;
uniform sampler2D uCloudTex; uniform float uCloudCover; uniform vec2 uCloudOff; uniform float uCloudScale;
float th21(vec2 p){ p=fract(p*vec2(234.34,435.345)); p+=dot(p,p+34.23); return fract(p.x*p.y); }
float tvn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(th21(i),th21(i+vec2(1,0)),f.x),mix(th21(i+vec2(0,1)),th21(i+vec2(1,1)),f.x),f.y); }
float tGrain; float tSlope; float tWet;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec3 nrm3 = normalize(vNormal);
  float slope = 1.0 - clamp(nrm3.y, 0.0, 1.0);
  float g = tvn(vWpos.xz * 0.35) * 0.55 + tvn(vWpos.xz * 2.4) * 0.30 + tvn(vWpos.xz * 14.0) * 0.15;
  tGrain = g; tSlope = slope;
  diffuseColor.rgb *= 0.88 + g * 0.24;
  // ground breakup — large patch fields drift the tone so flat
  // biome color never reads as a single sheet of paint
  float tPatch = tvn(vWpos.xz * 0.013);
  float tPatch2 = tvn(vWpos.xz * 0.047 + 3.7);
  diffuseColor.rgb *= 0.90 + tPatch * 0.22 + (tPatch2 - 0.5) * 0.10;
  // scree — patchy talus on mid slopes, heavier with altitude;
  // steep faces read as rock, flats keep their biome color
  vec3 rock = vec3(0.44, 0.41, 0.38) * (0.80 + g * 0.35);
  vec3 talus = vec3(0.55, 0.50, 0.44) * (0.78 + g * 0.40);
  float scree = smoothstep(0.10, 0.26, slope) * (1.0 - smoothstep(0.42, 0.62, slope));
  scree *= (0.30 + 0.70 * tPatch2) * (0.55 + 0.45 * smoothstep(uSea + 30.0, uSea + 220.0, vH));
  diffuseColor.rgb = mix(diffuseColor.rgb, talus, scree * 0.6);
  diffuseColor.rgb = mix(diffuseColor.rgb, rock, smoothstep(0.30, 0.62, slope) * 0.9);
  float snow = smoothstep(uSnow, uSnow + 22.0, vH) * (1.0 - smoothstep(0.5, 0.72, slope));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.95, 0.98) * (0.90 + g * 0.10), snow * 0.95);
  float wet = (1.0 - smoothstep(uSea + 0.35, uSea + 2.0, vH)) * step(uSea, vH);
  tWet = wet;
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
  roughnessFactor *= 1.0 - uRain * 0.5;   // wet ground sheens under the sun/moon
  // S7 material pass — grain modulates roughness like it modulates
  // albedo, rock faces run a hair smoother than soil, the wet band
  // glosses at the shoreline
  roughnessFactor = clamp(roughnessFactor * (0.88 + tGrain * 0.25) - tSlope * 0.10 - tWet * 0.30, 0.14, 1.0);`)
        .replace('#include <aomap_fragment>', `#include <aomap_fragment>
  // S7 — baked vertex AO: multiplies indirect light only (the honest
  // AO contract — direct sun still strikes a gully floor)
  reflectedLight.indirectDiffuse *= mix(1.0, vAO, uAOStrength);`)
        .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
  // S7 material pass — world-space micro-relief: the surface grain
  // jitters the normal so light breaks across it. world→view via
  // the transpose of the view matrix's rotation.
  {
    vec3 wN = normalize(transpose(mat3(viewMatrix)) * normal);
    float rn = tvn(vWpos.xz * 3.1) - 0.5;
    float rn2 = tvn(vWpos.zx * 3.1 + 4.7) - 0.5;
    // uMicro rides the vibe's rugged axis — a shattered world's
    // soil glints and facets, a serene meadow stays soft
    wN.xz += vec2(rn, rn2) * uMicro * (1.0 - tSlope * 0.4);
    normal = normalize(mat3(viewMatrix) * wN);
  }`)
        .replace('#include <fog_fragment>', `#ifdef USE_FOG
  // H-M4 — altitude-aware aerial haze: haze follows the path-average
  // altitude between camera and fragment. High viewpoints keep thin
  // air clarity; low paths through valley air stay hazier. Distance
  // still comes from the scene fog uniforms.
  float tfog = smoothstep(fogNear, fogFar, vFogDepth);
  float pathAlt = max(((vH + cameraPosition.y) * 0.5) - uSea, 0.0);
  tfog *= exp(-pathAlt * 0.0011);
  // vibe valley-mist — an extra haze pooling below uHazeAlt that
  // thickens with distance; uHaze=0 leaves the H-M4 field untouched
  tfog += uHaze * (1.0 - smoothstep(0.0, uHazeAlt, pathAlt)) * smoothstep(fogNear * 0.25, fogFar * 0.7, vFogDepth) * 0.55;
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, clamp(tfog, 0.0, 1.0));
#endif`);
    };
    this.terrainMatCache = mat;
    return mat;
  }

  /** canopy/rock shade pools — each veg spot darkens the baked
      vertex AO (and a touch of albedo — leaf litter) under its
      footprint. Same honest-AO contract as the terrain bake:
      indirect light only. Zero extra draw calls — it's in the
      vertices the tile already carries. */
  private static SHADE_RADIUS: Record<VegSpecies, number> = {
    conifer: 3.2, broadleaf: 4.0, palm: 2.4, dead: 1.2,
    shrub: 1.0, grass: 0, stone: 1.7, ruin: 2.0,
  };
  private bakeVegShade(spots: VegSpot[], ao: Float32Array, col: Float32Array, S: number, V: number, ox: number, oz: number, step: number) {
    for (const s of spots) {
      const rad = WorldView.SHADE_RADIUS[s.species] * s.scale;
      if (rad < step * 0.4) continue;
      const i0 = Math.max(0, Math.floor((s.x - rad - ox) / step)), i1 = Math.min(V - 1, Math.ceil((s.x + rad - ox) / step));
      const j0 = Math.max(0, Math.floor((s.z - rad - oz) / step)), j1 = Math.min(V - 1, Math.ceil((s.z + rad - oz) / step));
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const d = Math.hypot(ox + i * step - s.x, oz + j * step - s.z);
          if (d >= rad) continue;
          const f = 1 - d / rad, k = f * f * (3 - 2 * f);
          ao[(j + 1) * S + (i + 1)] *= 1 - 0.5 * k;                     // canopy sky-occlusion
          const o = ((j + 1) * S + (i + 1)) * 3;
          col[o] *= 1 - 0.14 * k; col[o + 1] *= 1 - 0.14 * k; col[o + 2] *= 1 - 0.14 * k;
        }
      }
    }
  }

  private tileGeometry(r: TileResult, spots?: VegSpot[]): THREE.BufferGeometry {
    const V = TILE_VERTS, S = V + 2; // + skirt ring
    const step = tileStep(r.tile.level);
    const skirtDepth = Math.max(2, step * 2.5);
    const pos = new Float32Array(S * S * 3);
    const col = new Float32Array(S * S * 3);
    const nrm = new Float32Array(S * S * 3);
    const ao = new Float32Array(S * S);          // S7 — baked sky-visibility per vertex
    const bake = bakeTerrainAO(r.height, V, step);
    const c = new THREE.Color();
    const gen = this.world.generation!;
    const strokes = this.world.deltas?.terrain ?? [];
    const [ox, oz] = tileOrigin(r.tile);
    const vibe = vibeOf(gen.spec!);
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
        // skirt verts take the edge AO — the fold stays invisible
        ao[j * S + i] = bake[Math.min(V - 1, Math.max(0, jj)) * V + Math.min(V - 1, Math.max(0, ii))];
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
        // vibe palette — saturation/value/warmth shift the whole
        // ground read; identity vibe is a no-op (offsetHSL(0,0,0))
        c.offsetHSL(vibe.warm * 0.015, (vibe.sat - 1) * 0.5, (vibe.val - 1) * 0.35);
        col[o] = c.r; col[o + 1] = c.g; col[o + 2] = c.b;
      }
    }
    if (spots?.length) this.bakeVegShade(spots, ao, col, S, V, ox, oz, step);
    const idx: number[] = [];
    for (let j = 0; j < S - 1; j++) for (let i = 0; i < S - 1; i++) {
      const a = j * S + i, bb = a + 1, cc = a + S, d = cc + 1;
      idx.push(a, cc, bb, bb, cc, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.setAttribute('aAO', new THREE.BufferAttribute(ao, 1));
    g.setIndex(idx);
    return g;
  }

  // ── water + sky ─────────────────────────────────────────────
  // H-M3/S6 — ONE water material shared by the ocean plane and every
  // per-tile river/lake patch: animated wave normals (two scrolling
  // noise octaves), fresnel → sky color at grazing angles, sun glint
  // on the perturbed normal, `aDepth` driving shallow→deep tint,
  // animated shore foam and a shoreline alpha blend. Uniforms are
  // fed by applyAtmosphere — day/night/storm all follow real state.
  private waterUniforms: { uSunDir: { value: THREE.Vector3 }; uSunCol: { value: THREE.Color }; uSkyCol: { value: THREE.Color }; uTime: { value: number }; uWaveAmp: { value: number } } | null = null;
  private waterMatCache: THREE.MeshStandardMaterial | null = null;
  private waterMat(): THREE.MeshStandardMaterial {
    if (this.waterMatCache) return this.waterMatCache;
    const mat = new THREE.MeshStandardMaterial({
      color: '#2e5d7d', transparent: true, opacity: WATER_MATERIAL.opacity,
      roughness: WATER_MATERIAL.roughness, metalness: WATER_MATERIAL.metalness,
    });
    mat.onBeforeCompile = (sh) => {
      const u = {
        uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uSunCol: { value: new THREE.Color(1, 1, 1) },
        uSkyCol: { value: new THREE.Color('#9fb8cf') },
        uTime: { value: 0 },
        uWaveAmp: { value: 1 },
      };
      Object.assign(sh.uniforms, u);
      this.waterUniforms = u;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWpos;\nattribute float aDepth;\nvarying float vDepth;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWpos = (modelMatrix * vec4(position,1.0)).xyz;\nvDepth = aDepth;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec3 vWpos; varying float vDepth;
uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uSkyCol; uniform float uTime;
uniform float uWaveAmp;   // S7 — real wind scales the wave normals
float wGlint;
float wh21(vec2 p){ p=fract(p*vec2(234.34,435.345)); p+=dot(p,p+34.23); return fract(p.x*p.y); }
float wvn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(wh21(i),wh21(i+vec2(1,0)),f.x),mix(wh21(i+vec2(0,1)),wh21(i+vec2(1,1)),f.x),f.y); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec2 wuv = vWpos.xz * 0.045;
  float a1 = wvn(wuv * 1.6 + vec2(uTime * 0.045, uTime * 0.030));
  float a2 = wvn(wuv * 5.2 - vec2(uTime * 0.026, uTime * 0.058));
  vec3 wN = normalize(vec3(((a1 - 0.5) * 0.55 + (a2 - 0.5) * 0.30) * uWaveAmp, 1.0, ((a1 - 0.5) * 0.35 - (a2 - 0.5) * 0.30) * uWaveAmp));
  vec3 wv = normalize(cameraPosition - vWpos);
  float fres = pow(1.0 - max(dot(wv, wN), 0.0), 3.0);
  // depth tint — tea-lit shallows out to open-water blue
  float depth01 = smoothstep(0.0, 3.0, vDepth);
  diffuseColor.rgb = mix(vec3(0.32, 0.50, 0.50), diffuseColor.rgb, depth01);
  diffuseColor.rgb = mix(diffuseColor.rgb, uSkyCol * (0.72 + 0.28 * fres), fres * 0.6);
  // shore foam — animated white flecks over the last ~0.8 m of depth
  float foamBand = smoothstep(0.85, 0.12, vDepth);
  float foam = foamBand * smoothstep(0.35, 0.75, wvn(vWpos.xz * 1.4 + vec2(uTime * 0.5, -uTime * 0.35)));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.90, 0.94, 0.95), foam * 0.85);
  // the waterline dissolves instead of clipping the shore
  diffuseColor.a *= mix(0.3, 1.0, smoothstep(0.02, 0.55, vDepth));
  wGlint = pow(max(dot(reflect(-wv, wN), uSunDir), 0.0), 140.0);
}`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
reflectedLight.directSpecular += wGlint * uSunCol * 1.4;`);
    };
    this.waterMatCache = mat;
    return mat;
  }

  private buildWater() {
    const geo = new THREE.PlaneGeometry(this.bounds * 4, this.bounds * 4, 1, 1);
    geo.rotateX(-Math.PI / 2);
    // open ocean reads deep everywhere — the shore band belongs to
    // the per-tile patches, not the plane
    const depth = new Float32Array(geo.getAttribute('position').count).fill(4);
    geo.setAttribute('aDepth', new THREE.BufferAttribute(depth, 1));
    this.waterPlane = new THREE.Mesh(geo, this.waterMat());
    this.waterPlane.position.set(this.bounds / 2, this.world.laws?.seaLevel ?? 0, this.bounds / 2);
    // the plane IS the ocean — worlds that never stated one keep it
    // off; lake and river water arrives through the per-tile patches
    this.waterPlane.visible = this.world.generation?.spec?.water.ocean === true;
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
        night: { value: 0 }, sunset: { value: 0 } },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `
        varying vec3 vDir; uniform vec3 top, horizon, sunDir, sunColor; uniform float night, sunset;
        float hash13(vec3 p){ p = fract(p*0.1031); p += dot(p, p.zyx+31.32); return fract((p.x+p.y)*p.z); }
        void main(){
          float t = clamp(vDir.y*1.6+0.18, 0., 1.);
          vec3 c = mix(horizon, top, t);
          float s = max(dot(normalize(vDir), normalize(sunDir)), 0.);
          // dawn/dusk — a warm band hugging the horizon on the sun's
          // azimuth; it fades with |elevation|, so deep night is clean
          float az = max(dot(normalize(vec3(vDir.x, 0., vDir.z)), normalize(vec3(sunDir.x, 0., sunDir.z))), 0.);
          float band = smoothstep(0.55, 0.02, abs(vDir.y));
          c = mix(c, vec3(0.98, 0.46, 0.20), sunset * band * (0.22 + 0.78 * pow(az, 2.5)));
          c += vec3(1.0, 0.60, 0.28) * sunset * pow(s, 18.) * 0.55;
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
    const N = PRECIP_N;
    const pos = new Float32Array(N * 3);
    const seed = this.world.generation?.seed ?? 1;
    for (let i = 0; i < N; i++) {
      pos[i * 3] = hashf3(seed ^ 0x9a11, i, 0, 0) * 2 - 1;
      pos[i * 3 + 1] = hashf3(seed ^ 0x9a11, i, 1, 0) * 2 - 1;
      pos[i * 3 + 2] = hashf3(seed ^ 0x9a11, i, 2, 0) * 2 - 1;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.precip = new THREE.Points(g, new THREE.PointsMaterial({
      color: '#c8d4e0', size: 1.4, transparent: true, opacity: 0, sizeAttenuation: true, depthWrite: false }));
    this.precip.frustumCulled = false;
    this.precip.userData.noTrace = true;
    this.scene.add(this.precip);
  }

  /** instanced plants per tile — one merged geometry per species;
      vertex colors bake bark/leaf, instanceColor only jitters
      lightness so the trunk stays bark, not green-tinted. */
  // S6 — the species set reads the biome: conifer/broadleaf joined by
  // palm (tropical shores), dead (cold/arid stands), shrub and grass
  // as the ground-cover ring, plus stone (talus/outcrop) and ruin
  // (broken stubs the vibe scatters). All silhouettes procedural,
  // seeded; the vibe palette tints paint once per tint signature.
  private vibeTint(hex: string): THREE.Color {
    const c = new THREE.Color(hex);
    const v = vibeOf(this.world.generation?.spec ?? { vibe: undefined });
    if (v.words.length)
      c.offsetHSL(v.warm * 0.015, Math.max(-0.4, Math.min(0.4, (v.sat - 1) * 0.5)), Math.max(-0.2, Math.min(0.2, (v.val - 1) * 0.3)));
    return c;
  }

  /** vertex joggle — deterministic surface irregularity. The
      displacement hashes the quantized POSITION, not the vertex
      index, so split verts at the same spot move together — lobes
      deform without cracking; rocks still read faceted. */
  private static joggle(g: THREE.BufferGeometry, amp: number, seedBase: number, topOnly = 0): THREE.BufferGeometry {
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const a = pos.array as Float32Array;
    for (let i = 0; i < pos.count; i++) {
      if (topOnly && a[i * 3 + 1] < topOnly) continue;
      const key = (Math.round(a[i * 3] * 9) + 64) * 97 + (Math.round(a[i * 3 + 1] * 9) + 64) * 389 + (Math.round(a[i * 3 + 2] * 9) + 64) * 7;
      a[i * 3] += (hashf3(seedBase, key, 0, 0) - 0.5) * amp;
      a[i * 3 + 1] += (hashf3(seedBase, key, 1, 0) - 0.5) * amp;
      a[i * 3 + 2] += (hashf3(seedBase, key, 2, 0) - 0.5) * amp;
    }
    g.computeVertexNormals();
    return g;
  }

  private vegGeometry(kind: VegSpecies): THREE.BufferGeometry {
    const v = vibeOf(this.world.generation?.spec ?? { vibe: undefined });
    const key = `${kind}|${v.words.length ? `${v.sat.toFixed(2)}:${v.val.toFixed(2)}:${v.warm.toFixed(2)}` : 'id'}`;
    const hit = this.treeGeoCache.get(key);
    if (hit) return hit;
    const paint = (g: THREE.BufferGeometry, hex: string) => {
      const c = this.vibeTint(hex), n = g.getAttribute('position').count;
      const a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
      g.setAttribute('color', new THREE.BufferAttribute(a, 3));
      return g;
    };
    const merge = (...gs: THREE.BufferGeometry[]) => gs.reduce((a, b) => mergeGeoms(a, b));
    const bark = '#5b4530', leaf = '#3d5c2e';
    let g: THREE.BufferGeometry;
    if (kind === 'conifer') {
      // five jittered tiers + a real trunk — a tapered crown, not a cone stack
      const trunk = paint(new THREE.CylinderGeometry(0.32, 0.62, 5.6, 5).translate(0, 2.8, 0), bark);
      const tiers = [
        [3.1, 4.2, 0.0, 5.6, 0.15], [2.6, 3.9, 0.35, 7.4, -0.2], [2.0, 3.4, -0.3, 9.0, 0.1],
        [1.4, 2.9, 0.15, 10.4, 0.0], [0.8, 2.2, -0.1, 11.6, 0.0],
      ].map(([r, h, ox2, oy, oz2], i) =>
        paint(WorldView.joggle(new THREE.ConeGeometry(r, h, 7).translate(ox2, oy, oz2), 0.16, 0xc0 + i), leaf));
      g = merge(trunk, ...tiers);
    } else if (kind === 'broadleaf') {
      // a branching trunk and an asymmetric multi-lobe crown —
      // branch-level variation, not one blob
      const trunk = paint(new THREE.CylinderGeometry(0.38, 0.66, 4.8, 5).translate(0, 2.4, 0), bark);
      const leader = paint(new THREE.CylinderGeometry(0.16, 0.3, 3.4, 4).rotateZ(0.14).translate(0.4, 5.4, 0), bark);
      const lobes = ([[3.0, 0, 6.9, 0, 0.80], [2.2, 1.9, 7.5, 0.6, 0.78], [1.9, -1.7, 7.3, -0.7, 0.72],
        [1.6, 0.5, 8.7, -0.9, 0.66], [1.3, -0.9, 5.9, 1.0, 0.62]] as const).map(([r, lx, ly, lz, sy], i) =>
        paint(WorldView.joggle(new THREE.IcosahedronGeometry(r, 1).scale(1, sy, 1).translate(lx, ly, lz), 0.4, 0xb0 + i), leaf));
      g = merge(trunk, leader, ...lobes);
    } else if (kind === 'palm') {
      // a leaning trunk with a fan of drooping blades
      const trunk = paint(new THREE.CylinderGeometry(0.22, 0.42, 7.5, 5).rotateZ(0.12).translate(0.4, 3.7, 0), '#8a7350');
      const frond = '#3e7a3a';
      let crown: THREE.BufferGeometry | null = null;
      for (let i = 0; i < 8; i++) {
        const f = new THREE.ConeGeometry(0.42, 3.4 + (i % 3) * 0.5, 4).scale(1, 1, 0.22);
        f.translate(0, 1.7, 0).rotateX(-0.85 - (i % 4) * 0.2).rotateY(i * 0.79);
        f.translate(0.85, 7.4, 0);
        crown = crown ? mergeGeoms(crown, paint(f, frond)) : paint(f, frond);
      }
      g = mergeGeoms(trunk, crown!);
    } else if (kind === 'dead') {
      // a stripped snag — leaning trunk + bare branches, no crown
      const trunk = paint(new THREE.CylinderGeometry(0.16, 0.52, 6.2, 5).rotateZ(0.07).translate(-0.2, 3.0, 0), '#4a3c30');
      const branches = [
        [0.08, 0.16, 2.6, 0.9, 0.9, 4.4, 0, 0],
        [0.06, 0.14, 2.0, -0.7, 1.9, -0.6, 5.2, 0.3],
        [0.05, 0.11, 1.4, 0.8, 0.4, 0.1, 6.0, -0.4],
        [0.05, 0.12, 1.9, -0.5, 2.6, -0.5, 4.6, 0.5],
        [0.04, 0.09, 1.2, 0.6, 3.4, 0.3, 5.5, -0.2],
      ].map(([r1, r2, len, rz, ry, bx, by, bz], i) =>
        paint(WorldView.joggle(new THREE.CylinderGeometry(r1, r2, len, 4).rotateZ(rz).rotateY(ry).translate(bx, by, bz), 0.08, 0xd0 + i), '#453a2e'));
      g = merge(trunk, ...branches);
    } else if (kind === 'shrub') {
      const c1 = paint(WorldView.joggle(new THREE.IcosahedronGeometry(0.85, 1).scale(1.15, 0.62, 1.15).translate(0, 0.5, 0), 0.2, 0xe1), '#46583a');
      const c2 = paint(WorldView.joggle(new THREE.IcosahedronGeometry(0.55, 1).scale(1, 0.6, 1).translate(0.5, 0.4, 0.3), 0.15, 0xe2), '#3d4f33');
      const c3 = paint(WorldView.joggle(new THREE.IcosahedronGeometry(0.42, 1).scale(1, 0.7, 1).translate(-0.45, 0.35, -0.25), 0.13, 0xe3), '#42543a');
      g = merge(c1, c2, c3);
    } else if (kind === 'stone') {
      // a craggy outcrop — joggled icosahedra, broad and low
      const r1 = paint(WorldView.joggle(new THREE.IcosahedronGeometry(1.15, 1).scale(1.3, 0.72, 0.95).translate(0, 0.42, 0), 0.34, 0x51), '#7a756c');
      const r2 = paint(WorldView.joggle(new THREE.IcosahedronGeometry(0.6, 1).scale(1.1, 0.65, 0.9).translate(0.95, 0.25, 0.45), 0.2, 0x52), '#6e6960');
      g = merge(r1, r2);
    } else if (kind === 'ruin') {
      // a broken stub — crumbling wall remnant + a fallen slab
      const wall = paint(WorldView.joggle(new THREE.BoxGeometry(2.4, 1.7, 0.45).translate(0, 0.85, 0), 0.45, 0x61, 1.1), '#8d857a');
      const slab = paint(WorldView.joggle(new THREE.BoxGeometry(1.5, 0.9, 0.4).rotateZ(0.55).rotateY(0.6).translate(1.6, 0.3, 0.5), 0.15, 0x62), '#847d72');
      const stub = paint(WorldView.joggle(new THREE.BoxGeometry(0.5, 1.1, 0.5).rotateY(0.3).translate(-1.1, 0.55, 0.7), 0.12, 0x63), '#8d857a');
      g = merge(wall, slab, stub);
    } else {
      // grass — three crossed blades quads, cheap enough for hundreds
      const p1 = paint(new THREE.PlaneGeometry(1.0, 0.6).translate(0, 0.28, 0), '#6a7f42');
      const p2 = paint(new THREE.PlaneGeometry(1.0, 0.6).rotateY(Math.PI / 2).translate(0, 0.28, 0), '#5f753c');
      const p3 = paint(new THREE.PlaneGeometry(0.7, 0.5).rotateY(Math.PI / 4).translate(0.1, 0.24, 0.1), '#66793f');
      g = merge(p1, p2, p3);
    }
    this.treeGeoCache.set(key, g);
    return g;
  }

  /** S7 material pass — one shared material per species; the params
      come from the materials table (bark stays bark via vertex
      colors, leaves get their own response). */
  private vegMat(kind: VegSpecies): THREE.MeshStandardMaterial {
    let m = this.vegMats.get(kind);
    if (!m) {
      const p = vegMaterialParams(kind);
      m = new THREE.MeshStandardMaterial({ roughness: p.roughness, metalness: p.metalness, vertexColors: true, side: THREE.DoubleSide });
      this.vegMats.set(kind, m);
    }
    return m;
  }

  private addVegetation(r: TileResult, spots: VegSpot[]) {
    if (!spots.length) return;
    const key = tileId(r.tile);
    const bySpecies = new Map<VegSpecies, typeof spots>();
    for (const s of spots) {
      // ground cover is a near-field read — L1 carries trees only
      if ((s.species === 'grass' || s.species === 'shrub') && r.tile.level > 0) continue;
      const l = bySpecies.get(s.species); if (l) l.push(s); else bySpecies.set(s.species, [s]);
    }
    const mat4 = new THREE.Matrix4(), col = new THREE.Color();
    for (const [kind, list] of bySpecies) {
      if (!list.length) continue;
      const m = new THREE.InstancedMesh(this.vegGeometry(kind), this.vegMat(kind), list.length);
      for (let i = 0; i < list.length; i++) {
        const s = list[i];
        // seeded lean + squash — wind-shaped silhouettes, deterministic
        mat4.makeRotationFromEuler(new THREE.Euler((s.hue - 0.5) * 0.06, s.hue * Math.PI * 2, (s.hue - 0.5) * 0.06))
          .multiply(new THREE.Matrix4().makeScale(s.scale, s.scale * (0.9 + s.hue * 0.25), s.scale))
          .setPosition(s.x, s.y, s.z);
        m.setMatrixAt(i, mat4);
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

  /** S7 material pass — shared shell materials from the table;
      instanced pieces of a kind share one material. */
  private shellMats = new Map<string, THREE.MeshStandardMaterial>();
  private shellMat(kind: import('./materials').ShellKind): THREE.MeshStandardMaterial {
    let m = this.shellMats.get(kind);
    if (!m) {
      const p = shellMaterialParams(kind);
      m = new THREE.MeshStandardMaterial({ roughness: p.roughness, metalness: p.metalness });
      this.shellMats.set(kind, m);
    }
    return m;
  }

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
    this.settlementList = [];
    this.windowMat = null;
    this.cityGlows = [];
    if (!gen?.spec?.settlements.length) { this.buildShade(); return; }
    const sea = this.world.laws?.seaLevel ?? 0;
    // layout samples the NATURAL field — the pads flatten heightAt,
    // so planning on the padded field would disagree with the pads
    const natural = (x: number, z: number) =>
      naturalHeight(gen.spec!, gen.seed, this.world.deltas?.terrain ?? [], x, z, this.world.deltas?.regions);
    const sets = settlementsFor(gen.spec, gen.seed, natural, sea);
    this.settlementList = sets;
    // "gardens on every roof" is stated text — the spec keeps it and
    // the renderer honors it for the urban style only
    const roofGardens = /garden|green.?roof/i.test(gen.spec.setting);

    // gather every wall segment + roof + floor across settlements
    const segs: { s: { x0: number; z0: number; x1: number; z1: number; y: number; h: number }; col: string }[] = [];
    interface Piece { x: number; y: number; z: number; w: number; d: number; h: number; yaw: number; col: string }
    const floors: Piece[] = [], hips: Piece[] = [], flats: Piece[] = [], tiers: Piece[] = [], domes: Piece[] = [], posts: Piece[] = [], roofShrubs: Piece[] = [];
    const winP: { x: number; y: number; z: number; yaw: number }[] = [];
    const roadVerts: number[] = [], roadIdx: number[] = [];
    for (const st of sets) {
      const look = styleLook(st.style, st.size);
      if (!roofGardens) look.garden = false;   // stated words only
      for (const s of st.walls) segs.push({ s, col: look.wall });
      this.beWalls.push(...st.walls);
      for (const b of st.buildings) {
        const y = this.groundAt(b.x, b.z);
        floors.push({ x: b.x, y: y - 0.7, z: b.z, w: b.w + 0.6, d: b.d + 0.6, h: 0.7, yaw: b.yaw, col: '#7a7066' });
        if (look.trunk) {
          // treehouse lineage — the building rides a stout trunk
          posts.push({ x: b.x, y: y - 1.6, z: b.z, w: 1.6 + b.w * 0.06, d: 1.6 + b.w * 0.06, h: b.h * 0.5 + 2.4, yaw: 0, col: '#5f4630' });
        }
        const roofCol = look.garden && look.roofKind === 'flat' ? '#4d7040' : look.roof;
        if (look.roofKind === 'dome') {
          flats.push({ x: b.x, y: y + b.h - 0.5, z: b.z, w: b.w + 0.8, d: b.d + 0.8, h: 0.4, yaw: b.yaw, col: look.roof });
          domes.push({ x: b.x, y: y + b.h - 0.1, z: b.z, w: Math.min(b.w, b.d) * 0.62, d: Math.min(b.w, b.d) * 0.62, h: Math.min(b.w, b.d) * 0.5, yaw: 0, col: '#b8c4cc' });
        } else if (look.roofKind === 'tier') {
          // stacked eaves — the tea-house/pagoda read
          hips.push({ x: b.x, y: y + b.h - 0.5, z: b.z, w: b.w + 2.0, d: b.d + 2.0, h: 1.9, yaw: b.yaw, col: roofCol });
          tiers.push({ x: b.x, y: y + b.h + 1.1, z: b.z, w: (b.w + 2.0) * 0.62, d: (b.d + 2.0) * 0.62, h: 1.5, yaw: b.yaw, col: roofCol });
        } else if (look.roofKind === 'flat' || b.floors > 3) {
          flats.push({ x: b.x, y: y + b.h - 0.5, z: b.z, w: b.w + 1.4, d: b.d + 1.4, h: 0.5, yaw: b.yaw, col: roofCol });
          if (look.garden) {
            // rooftop planting — a green slab plus seeded shrubs
            flats.push({ x: b.x, y: y + b.h + 0.02, z: b.z, w: b.w + 1.0, d: b.d + 1.0, h: 0.14, yaw: b.yaw, col: '#4d7040' });
            const nShrub = 1 + ((b.id.length * 7 + b.w) | 0) % 3;
            for (let k = 0; k < nShrub; k++) {
              const frac = 0.2 + 0.6 * hashf3(gen.seed ^ 0xd4a7, k, Math.round(b.x * 10), Math.round(b.z * 10));
              const frac2 = hashf3(gen.seed ^ 0xd4a8, k, Math.round(b.x * 10), Math.round(b.z * 10));
              roofShrubs.push({
                x: b.x + (frac - 0.5) * b.w * 0.7, y: y + b.h + 0.1, z: b.z + (frac2 - 0.5) * b.d * 0.7,
                w: 0.9 + frac2 * 0.8, d: 0.9 + frac2 * 0.8, h: 0.8 + frac * 0.7, yaw: 0, col: '#3f6134',
              });
            }
          }
        } else {
          hips.push({ x: b.x, y: y + b.h - 0.5, z: b.z, w: b.w + 1.4, d: b.d + 1.4, h: look.roofKind === 'steep' ? 4.4 : 2.6, yaw: b.yaw, col: roofCol });
        }
        // windows — small quads on the street face, rows per floor.
        // The material is shared so night glows them all at once.
        const perRow = Math.max(1, Math.min(3, Math.floor(b.w / 3.4)));
        const rows = Math.min(b.floors, look.winRows);
        const c = Math.cos(b.yaw), s2 = Math.sin(b.yaw);
        for (let fl = 0; fl < rows; fl++) {
          for (let k = 0; k < perRow; k++) {
            const lx = (k - (perRow - 1) / 2) * (b.w / (perRow + 0.4));
            const wx = b.x + lx * c - (b.d / 2 + 0.06) * s2;
            const wz = b.z + lx * s2 + (b.d / 2 + 0.06) * c;
            winP.push({ x: wx, y: y + 1.9 + fl * 2.8, z: wz, yaw: b.yaw });
            // rear face too — a building glows from more than one side
            winP.push({ x: b.x + lx * c + (b.d / 2 + 0.06) * s2, y: y + 1.9 + fl * 2.8, z: b.z + lx * s2 - (b.d / 2 + 0.06) * c, yaw: b.yaw + Math.PI });
          }
        }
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
      const wMesh = new THREE.InstancedMesh(box, this.shellMat('wall'), segs.length);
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
      const fMesh = new THREE.InstancedMesh(box, this.shellMat('floor'), slabs.length);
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
      const rMesh = new THREE.InstancedMesh(pyra, this.shellMat('roof'), hips.length);
      hips.forEach((f, i) => {
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -f.yaw);
        m4.compose(v.set(f.x, f.y, f.z), q, sc.set(f.w, f.h, f.d));
        rMesh.setMatrixAt(i, m4); rMesh.setColorAt(i, col.set(f.col));
      });
      rMesh.castShadow = true; this.structures.add(rMesh);
    }
    // second-tier eaves — same pyramid, smaller and raised
    if (tiers.length) {
      const pyra = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4);
      pyra.rotateY(Math.PI / 4); pyra.translate(0, 0.5, 0);
      const tMesh = new THREE.InstancedMesh(pyra, this.shellMat('tier'), tiers.length);
      tiers.forEach((f, i) => {
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -f.yaw);
        m4.compose(v.set(f.x, f.y, f.z), q, sc.set(f.w, f.h, f.d));
        tMesh.setMatrixAt(i, m4); tMesh.setColorAt(i, col.set(f.col));
      });
      this.structures.add(tMesh);
    }
    // domes — observatory/civic silhouettes, half-spheres
    if (domes.length) {
      const dome = new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2);
      const dMesh = new THREE.InstancedMesh(dome, this.shellMat('dome'), domes.length);
      domes.forEach((f, i) => {
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -f.yaw);
        m4.compose(v.set(f.x, f.y, f.z), q, sc.set(f.w, f.h, f.d));
        dMesh.setMatrixAt(i, m4); dMesh.setColorAt(i, col.set(f.col));
      });
      this.structures.add(dMesh);
    }
    // trunks — treehouse-style buildings ride a stout post
    if (posts.length) {
      const post = new THREE.CylinderGeometry(0.5, 0.62, 1, 6); post.translate(0, 0.5, 0);
      const pMesh = new THREE.InstancedMesh(post, this.shellMat('post'), posts.length);
      posts.forEach((f, i) => {
        q.identity();
        m4.compose(v.set(f.x, f.y, f.z), q, sc.set(f.w, f.h, f.d));
        pMesh.setMatrixAt(i, m4); pMesh.setColorAt(i, col.set(f.col));
      });
      this.structures.add(pMesh);
    }
    // rooftop shrubs — the garden roof reads green, not just tinted
    if (roofShrubs.length) {
      const shrub = new THREE.IcosahedronGeometry(0.5, 1); shrub.translate(0, 0.4, 0);
      const sMesh = new THREE.InstancedMesh(shrub, this.shellMat('roofshrub'), roofShrubs.length);
      roofShrubs.forEach((f, i) => {
        q.identity();
        m4.compose(v.set(f.x, f.y, f.z), q, sc.set(f.w, f.h, f.d));
        sMesh.setMatrixAt(i, m4); sMesh.setColorAt(i, col.set(f.col));
      });
      this.structures.add(sMesh);
    }
    // windows — one shared material; applyAtmosphere glows it at
    // night. Emissive (not basic) so the HDR bloom pass catches lit
    // windows like any real light source.
    if (winP.length) {
      const quad = new THREE.PlaneGeometry(0.72, 0.95);
      this.windowMat = new THREE.MeshStandardMaterial({ color: '#2b3a48', emissive: '#ffd489', emissiveIntensity: 0, roughness: 0.55, metalness: 0.1 });
      const wMesh = new THREE.InstancedMesh(quad, this.windowMat, winP.length);
      winP.forEach((p, i) => {
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -p.yaw);
        m4.compose(v.set(p.x, p.y, p.z), q, sc.set(1, 1, 1));
        wMesh.setMatrixAt(i, m4);
      });
      this.structures.add(wMesh);
    }
    // skyglow domes — one additive billboard per settlement hovering
    // just over the roofline; applyAtmosphere keys opacity + color to
    // real darkness and the vibe's electric saturation
    for (const st of sets) {
      const spr = new THREE.Sprite(new THREE.SpriteMaterial({
        map: this.glowTexture(), color: '#ffd489', transparent: true,
        opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      spr.position.set(st.x, this.groundAt(st.x, st.z) + Math.min(60, st.radius * 0.22 + 14), st.z);
      spr.scale.set(st.radius * 2.3, st.radius * 1.15, 1);
      this.structures.add(spr);
      this.cityGlows.push(spr);
    }
    // roads — ribbons hugging the terrain
    if (roadVerts.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(roadVerts), 3));
      g.setIndex(roadIdx); g.computeVertexNormals();
      this.structures.add(new THREE.Mesh(g, Object.assign(this.shellMat('road'), { color: new THREE.Color('#6b6055'), polygonOffset: true, polygonOffsetFactor: -2 })));
    }
    this.buildShade();   // S7 — baked contact AO pools under the shells
  }

  /** S7 — the lightmap for static shells: soft contact-occlusion
      fans under every building footprint, conformed to the terrain,
      merged into ONE mesh (one draw call for the whole town). Same
      honesty contract as the studio's contact discs — real measured
      darkening where a shell meets ground, not a painted shadow. */
  private buildShade() {
    if (this.shadeMesh) { this.scene.remove(this.shadeMesh); this.shadeMesh.geometry.dispose(); (this.shadeMesh.material as THREE.Material).dispose(); this.shadeMesh = null; }
    const patches = shadePatches(this.settlementList);
    if (!patches.length) return;
    const pos: number[] = [], col: number[] = [], idx: number[] = [];
    const SEG = 14;
    for (const p of patches) {
      const base = pos.length / 3;
      pos.push(p.x, this.groundAt(p.x, p.z) + 0.07, p.z);
      col.push(0, 0, 0, p.strength);
      const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
      for (let k = 0; k <= SEG; k++) {
        const a = (k / SEG) * Math.PI * 2;
        const lx = Math.cos(a) * p.rx, lz = Math.sin(a) * p.rz;
        const x = p.x + lx * c - lz * s, z = p.z + lx * s + lz * c;
        pos.push(x, this.groundAt(x, z) + 0.07, z);
        col.push(0, 0, 0, 0);
        if (k) idx.push(base, base + k, base + k + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 4));
    g.setIndex(idx);
    // 4-component color attr → USE_COLOR_ALPHA: per-vertex alpha
    // fades the pool out to nothing at the rim
    const m = new THREE.MeshBasicMaterial({
      color: 0x000000, transparent: true, vertexColors: true,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
    });
    this.shadeMesh = new THREE.Mesh(g, m);
    this.shadeMesh.userData.noTrace = true;
    this.shadeMesh.visible = this.preset.bakedAO;
    this.scene.add(this.shadeMesh);
  }

  // ── S6 landmarks — authored silhouettes for the spec's stated
  //    anchors. Placement is the same pure landmarksFor the terrain
  //    relief reads, so a volcano's cone is where heightAt says. ──
  private buildLandmarks() {
    for (const c of [...this.landmarkGroup.children]) {
      this.landmarkGroup.remove(c);
      c.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose?.(); });
    }
    this.beams = []; this.smokes = []; this.fallMats = [];
    const gen = this.world.generation;
    if (!gen?.spec?.landmarks.length) return;
    const sea = this.world.laws?.seaLevel ?? 0;
    const natural = (x: number, z: number) =>
      naturalHeight(gen.spec!, gen.seed, this.world.deltas?.terrain ?? [], x, z, this.world.deltas?.regions);
    const rock = (hex = '#4a423c', rough = 0.95) => new THREE.MeshStandardMaterial({ color: hex, roughness: rough, metalness: 0 });
    for (const lm of landmarksFor(gen.spec, gen.seed, natural, sea)) {
      const y = this.groundAt(lm.x, lm.z);
      if (lm.kind === 'volcano') {
        // the terrain already carries the cone — dress the crater:
        // a dark rim ring, a heat-glow throat, a lazy smoke column
        const rimR = (lm.relief?.radius ?? 300) * (lm.relief?.crater ?? 0.16);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(rimR * 0.72, rimR * 0.16, 8, 26).rotateX(Math.PI / 2), rock('#3a322e'));
        rim.position.set(lm.x, y + (lm.relief?.height ?? 200) * 0.05, lm.z);
        this.landmarkGroup.add(rim);
        const glow = new THREE.Mesh(new THREE.CircleGeometry(rimR * 0.5, 20).rotateX(-Math.PI / 2),
          new THREE.MeshBasicMaterial({ color: '#ff5a20', transparent: true, opacity: 0.35 }));
        glow.position.set(lm.x, y + 0.5, lm.z);
        this.landmarkGroup.add(glow);
        const puffTex = this.cloudPuffTex ?? this.cloudTexture('puffs');
        for (let i = 0; i < 5; i++) {
          const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, color: '#8a8a90', transparent: true, opacity: 0.3, depthWrite: false }));
          spr.scale.setScalar(26 + i * 14);
          spr.position.set(lm.x, y + i * 30, lm.z);
          this.landmarkGroup.add(spr);
          this.smokes.push({ spr, x: lm.x, y, z: lm.z, ph: i * 0.9 });
        }
      } else if (lm.kind === 'waterfall') {
        const drop = Math.max(8, lm.drop ?? 16), w = 9 * lm.scale;
        // the falling sheet — scrolling streak shader, edge-faded
        const mat = new THREE.ShaderMaterial({
          transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
          uniforms: { uTime: { value: 0 }, uSkyCol: { value: new THREE.Color('#cfe0ec') } },
          vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
          fragmentShader: `
            varying vec2 vUv; uniform float uTime; uniform vec3 uSkyCol;
            float fh(vec2 p){ p=fract(p*vec2(234.34,435.345)); p+=dot(p,p+34.23); return fract(p.x*p.y); }
            void main(){
              float streak = fh(vec2(floor(vUv.x*22.), floor((vUv.y - uTime*0.55)*36.)));
              float a = (0.35 + streak*0.5) * smoothstep(0.,0.25,vUv.x) * smoothstep(1.,0.75,vUv.x);
              vec3 c = mix(uSkyCol, vec3(0.96,0.98,1.0), 0.55 + streak*0.3);
              gl_FragColor = vec4(c, a*0.85);
            }`,
        });
        this.fallMats.push(mat);
        const sheet = new THREE.Mesh(new THREE.PlaneGeometry(w, drop, 6, 8), mat);
        const dx = Math.cos(lm.yaw), dz = Math.sin(lm.yaw);
        sheet.position.set(lm.x + dx * 6, lm.y - drop / 2, lm.z + dz * 6);
        sheet.rotation.y = Math.atan2(dx, dz);
        sheet.userData.noTrace = true;
        this.landmarkGroup.add(sheet);
        // plunge pool + foam collar at the toe
        const base = this.groundAt(lm.x + dx * 14, lm.z + dz * 14);
        const pool = new THREE.Mesh(new THREE.CircleGeometry(w * 1.5, 22).rotateX(-Math.PI / 2),
          new THREE.MeshStandardMaterial({ color: '#2e5d7d', transparent: true, opacity: 0.85, roughness: 0.15 }));
        pool.position.set(lm.x + dx * 14, base + 0.4, lm.z + dz * 14);
        pool.userData.noTrace = true;
        this.landmarkGroup.add(pool);
        const foam = new THREE.Mesh(new THREE.TorusGeometry(w * 0.8, 0.9, 8, 20).rotateX(Math.PI / 2),
          new THREE.MeshBasicMaterial({ color: '#e8f0f4', transparent: true, opacity: 0.7 }));
        foam.position.set(lm.x + dx * 10, base + 0.55, lm.z + dz * 10);
        this.landmarkGroup.add(foam);
      } else if (lm.kind === 'lighthouse') {
        const g = new THREE.Group();
        const rockBase = new THREE.Mesh(new THREE.ConeGeometry(6 * lm.scale, 5, 7).translate(0, 2.5, 0), rock('#4a4440'));
        g.add(rockBase);
        const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.1 * lm.scale, 1.7 * lm.scale, 15 * lm.scale, 10).translate(0, 4 + 7.5 * lm.scale, 0), rock('#e8e2d6', 0.8));
        g.add(tower);
        for (const fy of [0.35, 0.72]) {
          const band = new THREE.Mesh(new THREE.CylinderGeometry((1.7 - fy * 0.6) * lm.scale * 1.04, (1.7 - fy * 0.6) * lm.scale * 1.04, 1.6, 10).translate(0, 4 + 15 * lm.scale * fy, 0), rock('#b33a2e', 0.85));
          g.add(band);
        }
        const gallery = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 1.9, 0.5, 10).translate(0, 4 + 15 * lm.scale + 0.25, 0), rock('#3a4048'));
        g.add(gallery);
        const lamp = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, 1.9, 10).translate(0, 4 + 15 * lm.scale + 1.4, 0),
          new THREE.MeshStandardMaterial({ color: '#ffedb8', emissive: '#ffe9a8', emissiveIntensity: 1.6, roughness: 0.3 }));
        g.add(lamp);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(1.4, 1.6, 10).translate(0, 4 + 15 * lm.scale + 3.1, 0), rock('#3a4048'));
        g.add(cap);
        // the rotating beam — a translucent cone sweeping the sea side
        const beam = new THREE.Mesh(
          new THREE.ConeGeometry(4.5, 60 * lm.scale, 12, 1, true).rotateZ(Math.PI / 2).translate(30 * lm.scale, 0, 0),
          new THREE.MeshBasicMaterial({ color: '#fff3c0', transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false, fog: false }));
        beam.position.set(0, 4 + 15 * lm.scale + 1.4, 0);
        beam.rotation.y = lm.yaw;
        const pivot = new THREE.Group(); pivot.add(beam);
        g.add(pivot);
        this.beams.push(pivot);
        g.position.set(lm.x, y - 0.5, lm.z);
        g.rotation.y = lm.yaw;
        this.landmarkGroup.add(g);
      } else if (lm.kind === 'natural-arch') {
        // a weathered span — half-torus standing on the mesa
        const R = 11 * lm.scale, tube = Math.max(1.8, R * 0.2);
        const arch = new THREE.Mesh(new THREE.TorusGeometry(R, tube, 8, 20, Math.PI), rock('#8a5f42'));
        arch.rotation.y = lm.yaw + hashf3(this.world.generation!.seed, Math.round(lm.x), Math.round(lm.z), 0) * Math.PI;
        arch.position.set(lm.x, y, lm.z);
        this.landmarkGroup.add(arch);
        for (const s of [-1, 1]) {
          const foot = new THREE.Mesh(new THREE.DodecahedronGeometry(tube * 1.5), rock('#7a5340'));
          foot.position.set(lm.x + Math.cos(arch.rotation.y) * R * s, y - tube * 0.4, lm.z - Math.sin(arch.rotation.y) * R * s);
          this.landmarkGroup.add(foot);
        }
      }
    }
  }

  /** the point of first contact — delegates to the pure helper. */
  private entrySpot(): { position: [number, number, number]; heading: number } {
    const gen = this.world.generation!;
    return entrySpotFor(this.groundAt, this.world.laws?.seaLevel ?? -Infinity,
      this.settlementList, this.bounds, gen.seed,
      gen.spec!.terrain === 'floating-islands' ? -40 : -Infinity);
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
    // S6 — sky darkness tracks the sun, not the legibility floor:
    // `vis` keeps a 0.3 floor so dusk terrain stays readable, but
    // the dome only falls to night once the sun is genuinely low —
    // a starfield at 17:30 reads as a bug, not as evening
    const skyDark = Math.min(1, Math.max(0, (0.45 - day) / 0.45));
    mat.uniforms.top.value.copy(SKY_TOP).lerp(NIGHT_TOP, skyDark);
    mat.uniforms.horizon.value.copy(SKY_HORIZON).lerp(NIGHT_HORIZON, skyDark);
    mat.uniforms.night.value = skyDark;
    // S6 — dawn/dusk: a sun-low factor the dome turns into the warm
    // horizon band; it also dyes the key light, the hemi and the
    // cloud deck so the whole scene agrees about golden hour
    const golden = Math.max(0, 1 - Math.abs(elev) * 4) * (elev < -0.14 ? 0 : 1);
    mat.uniforms.sunset.value = golden;
    if (golden > 0.02) {
      mat.uniforms.horizon.value.lerp(new THREE.Color('#e8915a'), golden * 0.4);
      this.sun.color.lerp(new THREE.Color('#ffc07a'), golden * 0.6);
      this.hemi.color.lerp(new THREE.Color('#d8a880'), golden * 0.35);
    }
    // S6 — lit windows read the real light level: warm glow after
    // dusk, dim glass by day. S7: real emissive — the bloom pass
    // catches them like any light source.
    // vibe — the resolved vector shapes the air itself: horizon tone,
    // fog reach, sun warmth and sun/shadow contrast all follow it.
    // Identity vibe leaves every prior number untouched.
    const vibe = vibeOf(this.world.generation?.spec ?? { vibe: undefined });
    const lit = vis < 0.55;
    // VIBE — saturated worlds push electric light: 'neon' (sat×1.5)
    // doubles the glow and drags it from tungsten toward magenta/
    // cyan, so a neon city reads lit, not just dark.
    const vSat = Math.max(0, vibe.sat - 1);
    const lampCol = lit && vSat > 0
      ? new THREE.Color('#ffd489').lerp(new THREE.Color(vibe.warm < 0 ? '#7af0ff' : '#ff5fd0'), Math.min(0.75, vSat))
      : new THREE.Color('#ffd489');
    if (this.windowMat) {
      this.windowMat.emissiveIntensity = lit ? 2.3 * (1 + vSat * 2) : 0;
      this.windowMat.color.set(lit ? '#3a3024' : '#2b3a48');
      this.windowMat.emissive.copy(lampCol);
    }
    for (const g of this.cityGlows) {
      const gm = g.material as THREE.SpriteMaterial;
      gm.opacity = lit ? 0.2 * (0.7 + vSat * 1.2) : 0;
      gm.color.copy(lampCol);
    }
    // cloud layer coverage follows the weather state — 'clouds' is
    // broken cover, storm/fog are near-solid, clear is wisps
    if (this.cloudLayer) {
      const cm = this.cloudLayer.material as THREE.MeshBasicMaterial;
      const cover = { clear: 0.1, clouds: 0.5, rain: 0.75, snow: 0.75, storm: 0.92, fog: 0.85, dust: 0.3 }[weather?.state ?? 'clear'];
      cm.opacity = cover * (0.55 + 0.35 * vis);
      cm.color.set(weather?.state === 'storm' ? '#5a6472' : '#e8edf2').multiplyScalar(0.35 + vis * 0.65);
      if (golden > 0.02) cm.color.lerp(new THREE.Color('#ffb98a'), golden * 0.5);   // golden-hour clouds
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
    // precipitation: rain falls fast + slants on wind, snow drifts,
    // dust hangs as a slow warm haze of particles
    if (this.precip) {
      const pm = this.precip.material as THREE.PointsMaterial;
      const wet = weather?.state === 'rain' || weather?.state === 'storm';
      const cold = weather?.state === 'snow';
      const dusty = weather?.state === 'dust';
      pm.opacity = wet || cold ? (weather?.intensity ?? 0.5) * (wet ? 0.75 : 0.9)
        : dusty ? (weather?.intensity ?? 0.5) * 0.45 : 0;
      pm.size = cold ? 2.4 : dusty ? 3.4 : 1.3;
      pm.color.set(cold ? '#eef2f8' : dusty ? '#d8b078' : '#9fb2c4');
    }
    // weather is real state — dust scatters warm, fog/storm close in
    const dusty = weather?.state === 'dust';
    if (dusty) {
      mat.uniforms.horizon.value.lerp(new THREE.Color('#c9a06a'), 0.55);
      this.sun.color.lerp(new THREE.Color('#e8b87a'), 0.5);
    }
    if (vibe.words.length) {
      (mat.uniforms.horizon.value as THREE.Color).offsetHSL(vibe.warm * 0.02, (vibe.sat - 1) * 0.12, (vibe.val - 1) * 0.08);
      (mat.uniforms.top.value as THREE.Color).offsetHSL(vibe.warm * 0.01, (vibe.sat - 1) * 0.08, 0);
      if (vibe.warm) this.sun.color.offsetHSL(vibe.warm * 0.012, vibe.warm * 0.06, 0);
      // sun-shadow contrast in daylight — a harsh world burns its
      // shadows dark; a serene one keeps the fill generous
      const dayness = Math.min(1, day * 2);
      this.sun.intensity *= 1 + vibe.contrast * 0.28 * dayness;
      this.hemi.intensity *= 1 - vibe.contrast * 0.16 * dayness;
    }
    const fogColor = mat.uniforms.horizon.value as THREE.Color;
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.color.copy(fogColor);
      const fd = vibe.fog;
      const density = (weather?.state === 'fog' || weather?.state === 'storm' ? 0.45 : dusty ? 0.8 : 1) / fd;
      this.scene.fog.near = Math.max(60, this.bounds * 0.8 * density);
      this.scene.fog.far = Math.max(this.scene.fog.near + 150,
        this.bounds * 2.8 * (weather?.state === 'storm' ? 0.7 : dusty ? 0.8 : 1) / Math.sqrt(fd));
    }
    if (this.terrainUniforms) {
      const u = this.terrainUniforms as Record<string, { value: number }>;
      u.uHaze.value = vibe.haze;
      u.uHazeAlt.value = (w.laws?.seaLevel ?? 0) + 60 + vibe.haze * 140;
      u.uMicro.value = 0.30 + Math.abs(vibe.rugged) * 0.24;
    }
    this.waterPlane.position.y = w.laws?.seaLevel ?? 0;
    const wMat = this.waterPlane.material as THREE.MeshStandardMaterial;
    wMat.color.set(weather?.state === 'storm' ? '#263f52' : '#2e5d7d');
    wMat.roughness = weather?.state === 'storm' ? WATER_MATERIAL.stormRoughness : WATER_MATERIAL.roughness;
    // H-M3 water uniforms follow the real sky + sun, not a fixed look
    if (this.waterUniforms) {
      this.waterUniforms.uSunDir.value.copy(lightDir);   // moon glints at night
      this.waterUniforms.uSunCol.value.copy(this.sun.color);
      this.waterUniforms.uSkyCol.value.copy(fogColor);
      // S7 — the world's real wind strength drives the wave field
      this.waterUniforms.uWaveAmp.value = WATER_MATERIAL.waveAmp(this.world.laws?.windBase ?? 4);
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
    // S7 — bounce fill: the sun-lit ground throws light back at the
    // faces the key can't reach (LPV-style ambient boost). Opposite
    // the sun's azimuth, tinted by the stated ground palette, scaled
    // by the FINAL sun intensity (cloud cover dims the bounce too),
    // dead at night — real fill, not a second sun.
    if (this.preset.bounceLight) {
      const groundCol = this.world.generation?.spec ? specBiomes(this.world.generation.spec)[0]?.palette?.ground : undefined;
      const bp = bounceFor(lightDir, this.sun.intensity, this.sun.color, new THREE.Color(groundCol ?? BIOME_FALLBACK));
      this.bounce.color.setRGB(...bp.color);
      this.bounce.intensity = bp.intensity;
      this.bounce.position.set(this.bounds / 2 + bp.dir[0] * 900, bp.dir[1] * 900, this.bounds / 2 + bp.dir[2] * 900);
      this.bounce.target.position.set(this.bounds / 2, 0, this.bounds / 2);
    } else this.bounce.intensity = 0;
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
    if (this.mode === 'drive' && this.drive) {
      // P12 — the wheel. W/↑ throttle · S/↓ brake · A/D steer.
      // The SOLVER sees the recorded (quantized) input — live ==
      // replay bit-for-bit, so the committed run is this drive.
      const d = this.drive;
      const steerTarget = axis(['d', 'arrowright'], ['a', 'arrowleft']);   // a/← = +steer (left)
      d.steer += (steerTarget - d.steer) * Math.min(1, frameDt * 6);
      const input = {
        t: 0,   // filled per step below — recorder + solver share the frame
        throttle: (k.has('w') || k.has('arrowup')) ? 1 : 0,
        brake: (k.has('s') || k.has('arrowdown')) ? 1 : 0,
        steer: Math.round(d.steer * 50) / 50,
      };
      d.acc += frameDt;
      let steps = 0;
      while (d.acc >= 1 / 60 && steps++ < 8) {
        input.t = d.state.t;
        d.recorder.push(d.state.t, input);
        const px = d.state.x, pz = d.state.z;
        d.state = stepDrive(d.state, input, d.spec, 1 / 60, this.groundAt, d.env);
        d.dist += Math.hypot(d.state.x - px, d.state.z - pz);
        d.acc -= 1 / 60;
      }
      if (d.acc > 1 / 60) d.acc = 0;    // a long frame — don't spiral
      // the placed group rides the solver state — the same seat math
      // buildPlaced uses (yaw about the local origin, footprint
      // center on the drive point, box-min on the terrain)
      if (d.group.parent !== this.placedRoot)
        d.group = this.placedGroups.get(d.rootId) ?? d.group;   // a world edit rebuilt the groups mid-drive
      const c = d.centerLocal.clone().applyAxisAngle(UP, d.state.yaw);
      d.group.rotation.y = d.state.yaw;
      d.group.position.set(d.state.x - c.x, this.groundAt(d.state.x, d.state.z) - d.seatMinY, d.state.z - c.z);
      // chase camera — behind + above the car, opening with speed;
      // `look` is written so the shared lookAt + streamer lead stay true
      const fx = Math.cos(d.state.yaw), fz = -Math.sin(d.state.yaw);
      const back = 8 + Math.abs(d.state.v) * 0.35, up = 3.2 + Math.abs(d.state.v) * 0.06;
      const gy = this.groundAt(d.state.x, d.state.z);
      const cx = d.state.x - fx * back, cz = d.state.z - fz * back;
      this.camera.position.set(cx, Math.max(this.groundAt(cx, cz) + 1.4, gy + up), cz);
      const ax = d.state.x + fx * 10, az = d.state.z + fz * 10;
      const tx = ax - this.camera.position.x,
        ty = this.groundAt(ax, az) + 1.2 - this.camera.position.y,
        tz = az - this.camera.position.z;
      this.look.yaw = Math.atan2(-tx, -tz);
      this.look.pitch = Math.atan2(ty, Math.hypot(tx, tz));
      // smoothed speed → the vignette input
      this.speedNorm += (Math.min(1, Math.abs(d.state.v) / 30) - this.speedNorm) * Math.min(1, frameDt * 5);
    } else if (this.mode === 'be' && this.body) {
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
    } else if (this.unveil) {
      // The Unveiling — the build camera sweeps an arc around the
      // world's heart, easing down toward the orbit radius.
      const u = this.unveil;
      const kArc = Math.min(1, (t - u.t0) / u.dur);
      const e = 1 - Math.pow(1 - kArc, 3);
      const a = u.a0 + Math.PI * 0.85 * e;
      this.camera.position.set(
        u.cx + Math.cos(a) * u.r,
        u.y0 + (u.cy + u.r * 0.42 - u.y0) * e,
        u.cz + Math.sin(a) * u.r);
      const tx = u.cx - this.camera.position.x,
        ty = u.cy - this.camera.position.y,
        tz = u.cz - this.camera.position.z;
      this.look.yaw = Math.atan2(-tx, -tz);
      this.look.pitch = Math.atan2(ty, Math.hypot(tx, tz));
      this.vel.set(0, 0, 0);
      if (kArc >= 1) { this.unveil = null; u.onDone?.(); }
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
    // stream around the camera — lead the anchor along the look /
    // velocity direction so Be-mode walking never hits a pop-in wall
    if (this.world.generation) {
      const hSpeed = Math.max(this.body ? Math.hypot(this.body.velocity[0], this.body.velocity[2]) : 0,
        this.drive ? Math.abs(this.drive.state.v) : 0);              // a car outruns a walker — lead further
      const lead = (this.mode === 'be' || this.mode === 'drive') ? Math.min(420, 60 + hSpeed * 12) : 140;
      const hl = Math.hypot(f.x, f.z) || 1;
      this.streamer.update(this.reqBase(), this.camera.position.x + (f.x / hl) * lead, this.camera.position.z + (f.z / hl) * lead, this.bounds);
    }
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
        const wp = this.waterTiles.get(t);
        if (wp) { this.scene.remove(wp); wp.geometry.dispose(); this.waterTiles.delete(t); }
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
      const dusty = this.world.weather?.state === 'dust';
      const fall = cold ? -180 * dt : dusty ? -70 * dt : -900 * dt;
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
    // landmarks alive: lighthouse beams sweep, waterfall sheets run,
    // volcano smoke climbs and recycles
    for (const b of this.beams) b.rotation.y += dt * 0.7;
    for (const m of this.fallMats) m.uniforms.uTime.value = this.waterClock;
    for (const s of this.smokes) {
      const rise = (this.waterClock * 9 + s.ph * 34) % 140;
      s.spr.position.y = s.y + rise;
      (s.spr.material as THREE.SpriteMaterial).opacity = 0.32 * (1 - rise / 140);
      s.spr.position.x = s.x + Math.sin(this.waterClock * 0.3 + s.ph) * 4 + rise * 0.06;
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
    } else if (this.post && this.preset.post) {
      // S7 — HDR post: GTAO clip-boxed to the camera's near field,
      // bloom on >threshold radiance, merged grain/vignette final.
      const c = this.preset.gtaoClip;
      this.aoClip.min.set(this.camera.position.x - c, this.camera.position.y - c, this.camera.position.z - c);
      this.aoClip.max.set(this.camera.position.x + c, this.camera.position.y + c, this.camera.position.z + c);
      this.post.setAoClip(c > 0 ? this.aoClip : null);
      this.post.render(dt);
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    this.frameMs.push(performance.now() - t);
    if (this.frameMs.length > 90) this.frameMs.shift();
    this.adaptQuality();
  };

  /** adaptive quality — the REAL frame rate, evaluated once per
      ~1.5 s window: two consecutive low windows step the whole
      preset down (not a blip), recovery steps back up. The
      canonical quality preference caps the ladder; a QA pin
      freezes it. Honest degradation, not a fake cap. */
  private adaptQuality() {
    if (this.frameTimes.length < 60) return;
    if (this.pinnedTier !== null) return;
    if (++this.adaptClock < 60) return;          // ~one window per second of rAF
    this.adaptClock = 0;
    const ceiling = qualityCeiling(this.world.reality?.quality);
    const next = adaptTier(this.fps(), this.qualityTier, this.adaptStreak, ceiling);
    if (next === this.qualityTier) return;
    this.applyPreset(next);
    this.frameTimes.length = 0;
    this.frameMs.length = 0;
  }

  private resize() {
    const el = this.canvas.parentElement;
    const w = el?.clientWidth ?? 800, h = el?.clientHeight ?? 600;
    if (this.canvas.width !== w * this.renderer.getPixelRatio() || this.canvas.height !== h * this.renderer.getPixelRatio()) {
      this.renderer.setSize(w, h, false);
      this.post?.resize(w, h);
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
    for (const wp of this.waterTiles.values()) { this.scene.remove(wp); wp.geometry.dispose(); }
    this.waterTiles.clear();
    for (const m of this.fallMats) m.dispose();
    for (const g of this.treeGeoCache.values()) g.dispose();
    this.treeGeoCache.clear();
    for (const g of this.peerMarkers.values()) this.scene.remove(g);
    this.peerMarkers.clear();
    for (const t of this.peerTexCache.values()) t.dispose();
    this.peerTexCache.clear();
    this.terrainMatCache?.dispose(); this.terrainMatCache = null;
    for (const m of this.vegMats.values()) m.dispose();
    this.vegMats.clear();
    for (const m of this.shellMats.values()) m.dispose();
    this.shellMats.clear();
    if (this.shadeMesh) { this.shadeMesh.geometry.dispose(); (this.shadeMesh.material as THREE.Material).dispose(); }
    this.post?.dispose(); this.post = null;
    this.tracer?.disengage(this.scene);
    this.phys?.dispose(); this.phys = null;
    this.renderer.dispose();
  }
}
