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
import { heightAt } from './terrain';
import { specBiomes } from './climate';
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

export class WorldView {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private streamer: TileStreamer;
  private meshes = new Map<string, THREE.Mesh>();
  private waterPlane!: THREE.Mesh;
  private skyDome!: THREE.Mesh;
  private sun = new THREE.DirectionalLight();
  private hemi = new THREE.HemisphereLight();
  private world: WorldState;
  private bounds: number;
  private keys = new Set<string>();
  private vel = new THREE.Vector3();
  private look = { yaw: Math.PI * 0.75, pitch: -0.35 };
  private disposers: (() => void)[] = [];
  private raf = 0;
  private frameMs: number[] = [];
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
    this.buildSky();
    this.buildWater();
    this.buildCloudDeck();
    this.scene.fog = new THREE.Fog(SKY_HORIZON.getHex(), this.bounds * 0.8, this.bounds * 2.8);
    this.streamer = new TileStreamer();
    this.streamer.onTile((r) => this.addTile(r));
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
    const prevTerrain = this.world.generation?.spec?.terrain;
    this.world = w;
    if (changedSpec) {
      for (const m of this.meshes.values()) { this.scene.remove(m); m.geometry.dispose(); }
      this.meshes.clear();
      this.streamer.invalidate();
      if (prevTerrain !== w.generation?.spec?.terrain) {
        if (this.cloudDeck) { this.scene.remove(this.cloudDeck); this.cloudDeck.geometry.dispose(); this.cloudDeck = null; }
        this.buildCloudDeck();
      }
    }
    if (changedAtmo) this.applyAtmosphere();
  }

  /** the req base for every tile — spec, seed, deltas live in state */
  private reqBase() {
    const g = this.world.generation!;
    return { spec: g.spec!, seed: g.seed, laws: this.world.laws ?? EARTH_LAWS,
      deltas: { terrain: this.world.deltas?.terrain ?? [], water: this.world.deltas?.water ?? [] } };
  }

  stats() { return { ...this.streamer.stats, tiles: this.meshes.size, fps: this.fps() }; }

  // ── duck-typed SpatialView surface — world mode has no entity
  //    picking yet (M5 brush raycast adds it); no-op honestly ──
  pick(): null { return null; }
  beginDrag(): null { return null; }
  dragTo(): void {}
  endDrag(): null { return null; }
  cancelDrag(): void {}
  setSelected(): void {}
  setPose(): void {}
  setGhost(): void {}
  frameEntity(): void {}
  resetView() {
    this.camera.position.set(this.bounds * 0.5, Math.max(500, this.bounds * 0.38), this.bounds * 0.5 + this.bounds * 0.34);
    this.look = { yaw: 0, pitch: -0.5 };
  }
  /** fly the camera to a world position (map/teleport seam, M6) */
  flyTo(x: number, z: number, alt = 120) {
    this.camera.position.set(x, alt, z + alt * 1.2);
  }
  private fps() {
    const ms = this.frameMs;
    return ms.length ? Math.round(1000 / (ms.reduce((a, b) => a + b, 0) / ms.length)) : 0;
  }

  // ── tiles ───────────────────────────────────────────────────
  private addTile(r: TileResult) {
    const key = tileId(r.tile);
    if (this.meshes.has(key)) return;
    const geo = this.tileGeometry(r);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0 });
    const mesh = new THREE.Mesh(geo, mat);
    const [ox, oz] = tileOrigin(r.tile);
    mesh.position.set(ox, 0, oz);
    mesh.userData.tile = key;
    this.meshes.set(key, mesh);
    this.scene.add(mesh);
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
    const hw = (i: number, j: number) => heightAt(gen.spec!, gen.seed, strokes, ox + i * step, oz + j * step);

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
  private buildWater() {
    const geo = new THREE.PlaneGeometry(this.bounds * 4, this.bounds * 4, 1, 1);
    geo.rotateX(-Math.PI / 2);
    this.waterPlane = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      color: '#2e5d7d', transparent: true, opacity: 0.82, roughness: 0.18, metalness: 0.05,
    }));
    this.waterPlane.position.set(this.bounds / 2, this.world.laws?.seaLevel ?? 0, this.bounds / 2);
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
    this.scene.add(this.cloudDeck);
  }

  private buildSky() {
    const geo = new THREE.SphereGeometry(this.bounds * 3.2, 24, 12);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: SKY_TOP.clone() }, horizon: { value: SKY_HORIZON.clone() },
        sunDir: { value: new THREE.Vector3(0.5, 0.6, 0.5) }, sunColor: { value: new THREE.Color('#fff2d8') } },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `
        varying vec3 vDir; uniform vec3 top, horizon, sunDir, sunColor;
        void main(){
          float t = clamp(vDir.y*1.6+0.18, 0., 1.);
          vec3 c = mix(horizon, top, t);
          float s = max(dot(normalize(vDir), normalize(sunDir)), 0.);
          c += sunColor * (pow(s, 350.)*3. + pow(s, 24.)*0.28);
          gl_FragColor = vec4(c, 1.);
        }`,
    });
    this.skyDome = new THREE.Mesh(geo, mat);
    this.skyDome.position.set(this.bounds / 2, 0, this.bounds / 2);
    this.scene.add(this.skyDome);
  }

  /** time + weather → sun position, sky tint, fog, water level. */
  private applyAtmosphere() {
    const w = this.world;
    const time = w.time, weather = w.weather;
    const hour = time ? new Date(time.dateTime).getHours() + new Date(time.dateTime).getMinutes() / 60 : 12;
    const dayT = ((hour - 5.5) / 14) * Math.PI; // ~05:30 → 0, ~19:30 → π (M4: modulate by season/latitude)
    const elev = Math.sin(dayT), azim = Math.cos(dayT) * 1.6;
    const sunDir = new THREE.Vector3(Math.sin(azim + 0.6), Math.max(elev, -0.15), Math.cos(azim + 0.6)).normalize();
    const day = Math.max(0, elev);
    // dusk keeps a usable twilight floor — near-black is honest but unreadable
    const vis = 0.3 + day * 0.7;
    this.sun.position.copy(sunDir).multiplyScalar(1000).add(new THREE.Vector3(this.bounds / 2, 0, this.bounds / 2));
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
    this.renderer.toneMappingExposure = (weather?.state === 'storm' ? 0.9 : 1.15) * (0.6 + vis * 0.55);
  }

  // ── controls — drag look + WASD/QE fly ─────────────────────
  private bind() {
    const el = this.canvas.parentElement ?? this.canvas;
    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => { if (e.button === 0 || e.button === 2) { down = { x: e.clientX, y: e.clientY }; el.setPointerCapture?.(e.pointerId); } };
    const onMove = (e: PointerEvent) => {
      if (!down) return;
      this.look.yaw -= (e.clientX - down.x) * 0.004;
      this.look.pitch = Math.max(-1.4, Math.min(1.4, this.look.pitch - (e.clientY - down.y) * 0.004));
      down = { x: e.clientX, y: e.clientY };
    };
    const onUp = () => { down = null; };
    const onKey = (e: KeyboardEvent, on: boolean) => { if (!(e.target instanceof HTMLInputElement)) { if (on) this.keys.add(e.key.toLowerCase()); else this.keys.delete(e.key.toLowerCase()); } };
    const kd = (e: KeyboardEvent) => onKey(e, true), ku = (e: KeyboardEvent) => onKey(e, false);
    el.addEventListener('pointerdown', onDown as EventListener);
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
    // fly
    const sp = (this.keys.has('shift') ? 480 : 140) * (1 / 60);
    const f = new THREE.Vector3(-Math.sin(this.look.yaw) * Math.cos(this.look.pitch), Math.sin(this.look.pitch), -Math.cos(this.look.yaw) * Math.cos(this.look.pitch));
    const r = new THREE.Vector3().crossVectors(f, new THREE.Vector3(0, 1, 0)).normalize();
    if (this.keys.has('w') || this.keys.has('arrowup')) this.vel.addScaledVector(f, sp);
    if (this.keys.has('s') || this.keys.has('arrowdown')) this.vel.addScaledVector(f, -sp);
    if (this.keys.has('a') || this.keys.has('arrowleft')) this.vel.addScaledVector(r, -sp);
    if (this.keys.has('d') || this.keys.has('arrowright')) this.vel.addScaledVector(r, sp);
    if (this.keys.has('q') || this.keys.has(' ')) this.vel.y += sp;
    if (this.keys.has('e')) this.vel.y -= sp;
    this.camera.position.add(this.vel);
    this.vel.multiplyScalar(0.82);
    this.camera.position.y = Math.max(this.camera.position.y, -500);
    const lookAt = this.camera.position.clone().add(f);
    this.camera.lookAt(lookAt);
    // stream around the camera
    this.streamer.update(this.reqBase(), this.camera.position.x, this.camera.position.z, this.bounds);
    // evict far tiles
    for (const [key, mesh] of this.meshes) {
      const t = mesh.userData.tile as string;
      if (!this.streamer.wanted.has(t)) { this.scene.remove(mesh); mesh.geometry.dispose(); this.meshes.delete(key); }
    }
    this.resize();
    this.renderer.render(this.scene, this.camera);
    this.frameMs.push(performance.now() - t);
    if (this.frameMs.length > 90) this.frameMs.shift();
  };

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
    this.renderer.dispose();
  }
}
