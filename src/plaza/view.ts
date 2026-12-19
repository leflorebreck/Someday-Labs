// ─────────────────────────────────────────────────────────────
// PLAZA VIEW — the Center in first person. One continuous
// camera: walking (the shared avatar capsule on flat ground,
// colonnade + marker colliders), gliding (every "take me to…"
// and every entry is an eased move, never a cut), and the
// approach read (a spot's poster/name fades in near, out far).
//
// prefers-reduced-motion → glides snap; fades stay fades.
// window.__plaza is the test seam — plain data only, the same
// contract __imagine uses in Workspace.
// ─────────────────────────────────────────────────────────────

import * as THREE from 'three';
import { bodyFrom, stepAvatar, type AvatarBody, type AvatarInput } from '../core/avatar';
import { EARTH_LAWS } from '../core/worldmodel';
import { readLocalBlob } from '../share/store';
import type { Room } from '../shell/route';
import { venues, plazaFloor } from './venues';
import type { InteriorSpace } from './interiors';
import { buildPlazaScene, buildPremiere, type PlazaSceneHandle, type PremiereHandle } from './scene';
import {
  SPAWN, STAGE_PED, PLAZA_EDGE_R, REVEAL_DIST, ENTER_DIST, PREMIERE_DIST, anchorFor,
  type GlideAnchor, type PlazaLayout, type PlazaSpot,
} from './placement';

const EYE = 1.6;                     // human eye height, meters
const GLIDE_SPEED = 8.5;             // m/s — unhurried, continuous
const GLIDE_MIN_S = 0.7;
const GLIDE_MAX_S = 4.5;
const STAND_OFF = 2.6;               // entry stands this far off the marker's face
const CLICK_ENTER_DIST = 11;         // a click on a door this near walks you in
const POSE_KEY = 'someday.plaza.pose';

export interface PlazaViewOpts {
  reduced: boolean;
  onNear?: (spot: PlazaSpot | null) => void;
  onVenue?: (room: Room | null) => void;
  onRoom?: (room: Room) => void;
  /** the walker reached a tool object inside a venue */
  onTool?: (space: string) => void;
  /** the walker left an interior through its door */
  onExit?: () => void;
  onEnter?: (spot: PlazaSpot) => void;
  onMove?: (moving: boolean) => void;
  /** the stage ceremony — 'reveal' when the cloth is off,
      'done' when the card has flown to its marker */
  onPremiere?: (ev: { spot: PlazaSpot; phase: 'reveal' | 'done' }) => void;
}

type PremierePhase = 'queued' | 'lifting' | 'revealed' | 'departing';
interface Premiere {
  spot: PlazaSpot;
  handle: PremiereHandle;
  phase: PremierePhase;
  t: number;
  fx: number; fz: number;      // flight from
  tx: number; tz: number;      // flight to — its marker on the ring
}
const LIFT_S = 2.6, HOLD_S = 2.0, DEPART_S = 2.4, QUEUE_GAP_S = 1.5;

interface Glide {
  fx: number; fz: number; fy: number;
  tx: number; tz: number; ty: number;
  t: number; dur: number;
  resolve: () => void;
}

const smooth = (k: number) => k * k * (3 - 2 * k);
const lerpAngle = (a: number, b: number, k: number) => {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
};

/** resolve a posterUrl — `local:`/`someday.blob.` keys read from
    this device's blob store; remote URLs pass through */
function posterSrc(u: string | undefined): string | null {
  if (!u) return null;
  if (u.startsWith('local:') || u.startsWith('someday.blob.')) {
    const body = readLocalBlob(u);
    return body && body.startsWith('data:') ? body : null;
  }
  return u;
}

function restorePose(): { x: number; z: number; yaw: number } | null {
  try {
    const p = JSON.parse(sessionStorage.getItem(POSE_KEY) ?? 'null');
    if (p && Number.isFinite(p.x) && Number.isFinite(p.z) && Number.isFinite(p.yaw)
      && Math.hypot(p.x, p.z) < PLAZA_EDGE_R + 10) return { x: p.x, z: p.z, yaw: p.yaw };
  } catch { /* no pose yet */ }
  return null;
}

export class PlazaView {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private camera: THREE.PerspectiveCamera;
  private scene = new THREE.Scene();
  private opts: PlazaViewOpts;
  private body: AvatarBody;
  private pitch = 0;
  private keys = new Set<string>();
  private glide: Glide | null = null;
  private built: PlazaSceneHandle | null = null;
  private layout: PlazaLayout = { spots: [], districts: [] };
  private revealed: string | null = null;
  private venue: Room | null = null;
  private space: InteriorSpace | null = null;
  private plazaPose: { x: number; z: number; yaw: number } | null = null;
  private paused = false;
  private bill: PlazaSpot[] = [];
  private premiere: Premiere | null = null;
  private hourRunning = false;
  private moving = false;
  private raf = 0;
  private last = performance.now();
  private frames = 0;
  private fps = 0;
  private fpsT = performance.now();
  private poseT = 0;
  private disposed = false;
  private disposers: (() => void)[] = [];
  private ray = new THREE.Raycaster();
  private loader = new THREE.TextureLoader();

  constructor(canvas: HTMLCanvasElement, opts: PlazaViewOpts) {
    this.canvas = canvas;
    this.opts = opts;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // The architecture never moves. Re-bake only on layout changes, not on every step.
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.camera = new THREE.PerspectiveCamera(68, 1, 0.1, 420);
    this.camera.rotation.order = 'YXZ';
    this.scene.fog = new THREE.Fog(0xe8e0cf, 60, 300);

    const at = restorePose() ?? { x: SPAWN.x, z: SPAWN.z, yaw: SPAWN.yaw };
    this.body = bodyFrom({ position: [at.x, 0, at.z], heading: at.yaw, mode: 'walk' });

    this.resize();
    const onResize = () => this.resize();
    window.addEventListener('resize', onResize);
    this.disposers.push(() => window.removeEventListener('resize', onResize));

    // walk keys — arrows too; Space is a hop
    const kd = (e: KeyboardEvent) => {
      if (this.paused) return;   // a layer owns the screen
      if ((e.target as HTMLElement)?.closest?.('input,button,a,select,textarea')) return;
      const k = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift', ' '].includes(k)) {
        this.keys.add(k);
        if (k === ' ') e.preventDefault();
      }
      if (k === 'e' || k === 'enter') this.enterNearest();
    };
    const ku = (e: KeyboardEvent) => this.keys.delete(e.key.toLowerCase());
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    this.disposers.push(() => { window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); });

    // drag to look — a click on a nearby door enters it
    let drag: { x: number; y: number; moved: boolean } | null = null;
    const pd = (e: PointerEvent) => { drag = { x: e.clientX, y: e.clientY, moved: false }; canvas.setPointerCapture?.(e.pointerId); };
    const pm = (e: PointerEvent) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 2) drag.moved = true;
      drag.x = e.clientX; drag.y = e.clientY;
      this.body.heading -= dx * 0.0032;
      this.pitch = Math.max(-1.25, Math.min(1.25, this.pitch - dy * 0.0028));
    };
    const pu = (e: PointerEvent) => {
      const wasClick = drag && !drag.moved;
      drag = null;
      if (wasClick) this.clickEnter(e);
    };
    canvas.addEventListener('pointerdown', pd);
    window.addEventListener('pointermove', pm);
    window.addEventListener('pointerup', pu);
    this.disposers.push(() => {
      canvas.removeEventListener('pointerdown', pd);
      window.removeEventListener('pointermove', pm);
      window.removeEventListener('pointerup', pu);
    });

    (window as unknown as { __plaza?: unknown }).__plaza = this.testSeam();
    this.loop();
  }

  // ── data ───────────────────────────────────────────────────
  setLayout(layout: PlazaLayout) {
    this.layout = layout;
    if (this.built) { this.scene.remove(this.built.group); this.built.dispose(); }
    this.built = buildPlazaScene(layout);
    this.scene.add(this.built.group);
    this.renderer.shadowMap.needsUpdate = true;
    // a live premiere's colliders ride the rebuilt array
    if (this.premiere) this.built.colliders.push(...this.premiere.handle.colliders);
    // posters ride in asynchronously — a marker is itself before
    // it carries an image
    for (const s of layout.spots) {
      const src = posterSrc(s.meta.posterUrl);
      const face = src && this.built.posterFace(s.slug);
      if (!src || !face) continue;
      this.loader.load(src, (tex) => {
        if (this.disposed) { tex.dispose(); return; }
        tex.colorSpace = THREE.SRGBColorSpace;
        const m = face.material as THREE.MeshStandardMaterial;
        m.map = tex; m.color.set('#ffffff'); m.needsUpdate = true;
        face.visible = true;
      });
    }
  }

  // ── the stage premiere — an unveiling waits under its cloth ──
  /** the bill: spots whose unveilings haven't been seen here,
      newest first. One approach lifts them all, back to back. */
  setPremiereQueue(spots: PlazaSpot[]) {
    this.bill = spots;
    if (!this.premiere) this.spawnPremiere();
  }

  private spawnPremiere() {
    const spot = this.bill[0];
    if (!spot || this.premiere) return;
    const handle = buildPremiere(spot);
    this.scene.add(handle.group);
    this.built?.colliders.push(...handle.colliders);
    const src = posterSrc(spot.meta.posterUrl);
    if (src) this.loader.load(src, (tex) => {
      if (this.disposed) { tex.dispose(); return; }
      tex.colorSpace = THREE.SRGBColorSpace;
      const m = handle.face.material as THREE.MeshStandardMaterial;
      m.map = tex; m.color.set('#ffffff'); m.needsUpdate = true;
    });
    this.premiere = {
      spot, handle, phase: 'queued', t: 0,
      fx: STAGE_PED.x, fz: STAGE_PED.z, tx: spot.x, tz: spot.z,
    };
  }

  private beginLift() {
    if (this.premiere?.phase !== 'queued') return;
    this.premiere.phase = 'lifting';
    this.premiere.t = 0;
    this.hourRunning = true;
  }

  private stepPremiere(dt: number) {
    const p = this.premiere;
    if (!p) return;
    const h = p.handle;
    p.t += dt;
    const snap = this.opts.reduced;
    switch (p.phase) {
      case 'queued': {
        // the first of a visit waits for you to come see it; the
        // rest of a running hour follows on its own beat
        const [x, , z] = this.body.position;
        const near = Math.hypot(x - STAGE_PED.x, z - STAGE_PED.z) < PREMIERE_DIST;
        if (near || (this.hourRunning && p.t > QUEUE_GAP_S)) this.beginLift();
        break;
      }
      case 'lifting': {
        const k = snap ? 1 : Math.min(1, p.t / LIFT_S);
        const e = smooth(k);
        h.veil.position.y = h.veilBase + e * 2.4;
        h.veil.rotation.y = e * 0.9;
        h.veil.scale.x = h.veil.scale.z = 1 + e * 0.14;
        h.veilMat.opacity = 1 - e;
        h.key.intensity = e * 55;
        if (k >= 1) {
          h.veil.visible = false;
          p.phase = 'revealed'; p.t = 0;
          this.opts.onPremiere?.({ spot: p.spot, phase: 'reveal' });
        }
        break;
      }
      case 'revealed': {
        h.key.intensity = 55;
        if (p.t >= (snap ? 0.6 : HOLD_S)) { p.phase = 'departing'; p.t = 0; }
        break;
      }
      case 'departing': {
        const k = snap ? 1 : Math.min(1, p.t / DEPART_S);
        const e = smooth(k);
        // the pedestal dissolves where it stands; the card itself
        // arcs to the marker where the creation already lives
        const lx = p.tx - p.fx, lz = p.tz - p.fz;
        const ly = 1.05 + Math.sin(e * Math.PI) * 2.0;
        h.face.position.set(lx * e, 1.32 + (ly - 1.32) * e, 0.1 + (lz - 0.1) * e);
        h.face.rotation.y = e * 0.4;
        h.backing!.position.set(lx * e, 1.3 + (ly - 1.3) * e, 0.055 + (lz - 0.055) * e);
        h.backing!.rotation.y = e * 0.4;
        const s = 1 - e * 0.4;
        h.face.scale.setScalar(s); h.backing!.scale.setScalar(s);
        for (const m of h.fadeMats) (m as THREE.MeshStandardMaterial).opacity = m === h.face.material || m === h.backing!.material
          ? Math.max(0, 1 - Math.max(0, e - 0.72) / 0.28)
          : 1 - Math.min(1, e * 2.4);
        h.key.intensity = 55 * (1 - e);
        if (k >= 1) {
          if (this.built) {
            for (const c of h.colliders) {
              const i = this.built.colliders.indexOf(c);
              if (i >= 0) this.built.colliders.splice(i, 1);
            }
          }
          this.scene.remove(h.group);
          h.dispose();
          this.bill = this.bill.filter((s) => s.slug !== p.spot.slug);
          this.opts.onPremiere?.({ spot: p.spot, phase: 'done' });
          this.premiere = null;
          this.spawnPremiere();
        }
        break;
      }
    }
  }

  // ── movement — walking is the capsule; everything else glides ──
  /** an eased move to a stand-point. Reduced motion → arrive now. */
  glideTo(a: GlideAnchor): Promise<void> {
    if (this.disposed) return Promise.resolve();
    this.glide?.resolve();                    // a new intent supersedes
    const [x, , z] = this.body.position;
    if (this.opts.reduced) {
      this.body.position[0] = a.x; this.body.position[2] = a.z;
      this.body.heading = a.yaw; this.pitch = 0;
      this.savePose();
      return Promise.resolve();
    }
    const dist = Math.hypot(a.x - x, a.z - z);
    if (dist < 0.05) { this.body.heading = a.yaw; return Promise.resolve(); }
    return new Promise((resolve) => {
      this.glide = {
        fx: x, fz: z, fy: this.body.heading,
        tx: a.x, tz: a.z, ty: a.yaw,
        t: 0, dur: Math.min(GLIDE_MAX_S, Math.max(GLIDE_MIN_S, dist / GLIDE_SPEED)),
        resolve,
      };
    });
  }

  /** the quiet gesture back — glide to the dais edge */
  returnToCenter() { return this.glideTo({ x: 0, z: 8.5, yaw: 0 }); }

  /** stepping out of a cold /c/ link lands at its pedestal */
  glideToSpot(slug: string): Promise<boolean> {
    const spot = this.layout.spots.find(s => s.slug === slug);
    if (!spot) return Promise.resolve(false);
    const r = Math.hypot(spot.x, spot.z) || 1;
    const sx = spot.x * (1 - STAND_OFF / r), sz = spot.z * (1 - STAND_OFF / r);
    const yaw = Math.atan2(-(spot.x - sx), -(spot.z - sz));
    return this.glideTo({ x: sx, z: sz, yaw }).then(() => true);
  }

  /** walk into a creation: glide to its threshold, then hand off —
    the caller navigates to /c/{slug}. The pose is saved so coming
    back lands on the same spot. */
  enterSpot(spot: PlazaSpot): Promise<void> {
    const r = Math.hypot(spot.x, spot.z) || 1;
    const sx = spot.x * (1 - STAND_OFF / r), sz = spot.z * (1 - STAND_OFF / r);
    const yaw = Math.atan2(-(spot.x - sx), -(spot.z - sz));
    return this.glideTo({ x: sx, z: sz, yaw }).then(() => {
      this.savePose();
      this.opts.onEnter?.(spot);
    });
  }

  enterNearest(): string | null {
    if (this.space) {
      const [x, , z] = this.body.position;
      if (Math.hypot(x - this.space.exitAt.x, z - this.space.exitAt.z) < 1.6) { this.opts.onExit?.(); return this.space.name; }
      const tool = this.space.hitTargets.find(t => t.userData.tool && Math.hypot(t.position.x - x, t.position.z - z) < 2.8);
      if (tool) { this.opts.onTool?.(this.space.name); return this.space.name; }
      return null;
    }
    if (this.venue) { this.savePose(); this.opts.onRoom?.(this.venue); return this.venue; }
    const s = this.nearest(ENTER_DIST * 1.8);
    if (!s) return null;
    void this.enterSpot(s);
    return s.slug;
  }

  // ── spaces — interiors share this renderer+camera; the swap
  //    happens at the doorway, mid-glide, never a page change ──
  /** glide through the door, then the interior owns the capsule */
  async enterVenue(space: InteriorSpace, door: { x: number; z: number; yaw: number }) {
    this.savePose();
    this.plazaPose = { x: door.x, z: door.z, yaw: door.yaw };
    // through the doorway — one more step of glide, then the swap
    await this.glideTo({ x: door.x - Math.sin(door.yaw) * 0.7, z: door.z - Math.cos(door.yaw) * 0.7, yaw: door.yaw });
    this.glide?.resolve(); this.glide = null;   // a second intent landed mid-doorstep
    this.space = space;
    this.body.position = [space.spawn.x, 0, space.spawn.z];
    this.body.velocity = [0, 0, 0];
    this.body.heading = space.spawn.yaw;
    this.pitch = 0;
    this.revealed = null; this.venue = null;
  }

  /** a cold deep link or a nav hop — appear inside, no glide */
  enterVenueInstant(space: InteriorSpace) {
    this.glide?.resolve(); this.glide = null;
    this.plazaPose = { x: SPAWN.x, z: SPAWN.z, yaw: SPAWN.yaw };
    this.space = space;
    this.body.position = [space.spawn.x, 0, space.spawn.z];
    this.body.velocity = [0, 0, 0];
    this.body.heading = space.spawn.yaw;
    this.pitch = 0;
    this.revealed = null; this.venue = null;
  }

  /** back through the door — the plaza resumes exactly where it was */
  exitSpace() {
    if (!this.space) return;
    this.space = null;
    const p = this.plazaPose;
    if (p) {
      this.body.position = [p.x, 0, p.z];
      this.body.velocity = [0, 0, 0];
      this.body.heading = p.yaw;
      this.pitch = 0;
    }
    this.savePose();
  }

  inSpace() { return this.space; }

  /** the visit layer covers the canvas — the world keeps its pose
      and the GPU idles until the walker comes back out */
  setPaused(p: boolean) { this.paused = p; }

  teleport(x: number, z: number, yaw = this.body.heading) {
    this.glide?.resolve(); this.glide = null;
    this.body.position[0] = x; this.body.position[2] = z; this.body.position[1] = 0;
    this.body.velocity = [0, 0, 0];
    this.body.heading = yaw;
  }

  savePose(slug?: string) {
    try {
      sessionStorage.setItem(POSE_KEY, JSON.stringify({
        x: +this.body.position[0].toFixed(3), z: +this.body.position[2].toFixed(3),
        yaw: +this.body.heading.toFixed(4), slug: slug ?? null, t: Date.now(),
      }));
    } catch { /* private mode */ }
  }

  pose() { return { x: this.body.position[0], z: this.body.position[2], yaw: this.body.heading }; }
  stats() {
    let glRenderer = 'unknown';
    try {
      const gl = this.renderer.getContext();
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      glRenderer = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    } catch { /* context lost */ }
    return { fps: this.fps, calls: this.renderer.info.render.calls, tris: this.renderer.info.render.triangles, gl: glRenderer };
  }

  // ── internals ──────────────────────────────────────────────
  private nearest(dist: number): PlazaSpot | null {
    const [x, , z] = this.body.position;
    let best: PlazaSpot | null = null, bd = dist;
    for (const s of this.layout.spots) {
      const d = Math.hypot(s.x - x, s.z - z);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }

  private clickEnter(e: PointerEvent) {
    if (this.glide || !this.built) return;
    const r = this.canvas.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(
      ((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
    if (this.space) {
      const hit = this.ray.intersectObjects(this.space.hitTargets, false)[0];
      if (hit?.object.userData.exit) this.opts.onExit?.();
      else if (hit?.object.userData.tool) this.opts.onTool?.(this.space.name);
      return;
    }
    // a click on the waiting cloth is an invitation to lift it
    if (this.premiere?.phase === 'queued'
      && this.ray.intersectObject(this.premiere.handle.group, true).length) {
      this.beginLift();
      return;
    }
    const hit = this.ray.intersectObjects(this.built.hitTargets(), false)[0];
    if (hit?.object.userData.room) {
      this.savePose();
      this.opts.onRoom?.(hit.object.userData.room);
      return;
    }
    const slug = hit ? this.built.spotOf(hit) : null;
    const spot = slug && this.layout.spots.find((s) => s.slug === slug);
    if (!spot) return;
    const [x, , z] = this.body.position;
    if (Math.hypot(spot.x - x, spot.z - z) < CLICK_ENTER_DIST) void this.enterSpot(spot);
  }

  private input(): AvatarInput {
    const k = this.keys;
    return {
      forward: (k.has('w') || k.has('arrowup') ? 1 : 0) - (k.has('s') || k.has('arrowdown') ? 1 : 0),
      strafe: (k.has('d') || k.has('arrowright') ? 1 : 0) - (k.has('a') || k.has('arrowleft') ? 1 : 0),
      up: k.has(' ') ? 1 : 0,
      sprint: k.has('shift'),
      yaw: this.body.heading,
    };
  }

  private resize() {
    const w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private loop = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    if (this.paused) { this.last = performance.now(); return; }
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;

    const space = this.space;
    const floor: (x: number, z: number, py?: number) => number = space ? space.floor : plazaFloor;
    const walls = space ? space.colliders : (this.built?.colliders ?? []);

    const wasMoving = this.moving;
    if (this.glide) {
      const g = this.glide;
      g.t += dt;
      const k = smooth(Math.min(1, g.t / g.dur));
      this.body.position[0] = g.fx + (g.tx - g.fx) * k;
      this.body.position[2] = g.fz + (g.tz - g.fz) * k;
      this.body.position[1] = floor(this.body.position[0], this.body.position[2], this.body.position[1]);
      this.body.heading = lerpAngle(g.fy, g.ty, k);
      this.pitch *= 1 - k * 0.12;
      if (g.t >= g.dur) {
        this.body.heading = g.ty;
        this.glide = null;
        this.savePose();
        g.resolve();
      }
      this.moving = true;
    } else {
      const inp = this.input();
      this.body = stepAvatar(this.body, inp, dt,
        (gx, gz) => floor(gx, gz, this.body.position[1]), EARTH_LAWS, -Infinity, walls);
      const [x, , z] = this.body.position;
      if (space) {
        // interior bounds — the door gap is the only way out
        this.body.position[0] = Math.max(-space.bounds.hx, Math.min(space.bounds.hx, x));
        this.body.position[2] = Math.max(-space.bounds.hz, Math.min(space.bounds.hz + 0.9, z));
        // walking out through the doorway exits on its own
        if (z > space.exitAt.z + 0.75 && Math.abs(x - space.exitAt.x) < 1.1) this.opts.onExit?.();
      } else {
        // the plaza's edge is a soft bound — the light thins out
        const rr = Math.hypot(x, z);
        if (rr > PLAZA_EDGE_R) { this.body.position[0] = x * PLAZA_EDGE_R / rr; this.body.position[2] = z * PLAZA_EDGE_R / rr; }
      }
      this.moving = Math.abs(inp.forward) + Math.abs(inp.strafe) > 0.01;
      if (this.moving) { this.poseT += dt; if (this.poseT > 1.5) { this.poseT = 0; this.savePose(); } }
    }
    if (this.moving !== wasMoving) this.opts.onMove?.(this.moving);

    if (!space) {
      this.stepPremiere(dt);
      const [px, , pz] = this.body.position;
      const venue = venues.find(v => Math.hypot(v.x - px, v.z - pz) < 3.5)?.room ?? null;
      if (venue !== this.venue) { this.venue = venue; this.opts.onVenue?.(venue); }

      // the approach read — nearest marker inside the reveal ring
      const near = this.nearest(REVEAL_DIST);
      const slug = near?.slug ?? null;
      if (slug !== this.revealed) { this.revealed = slug; this.opts.onNear?.(near); }
    }

    this.camera.position.set(this.body.position[0], this.body.position[1] + EYE, this.body.position[2]);
    this.camera.rotation.y = this.body.heading;
    this.camera.rotation.x = this.pitch;
    this.renderer.render(space?.scene ?? this.scene, this.camera);

    this.frames++;
    if (now - this.fpsT >= 1000) { this.fps = this.frames * 1000 / (now - this.fpsT); this.frames = 0; this.fpsT = now; }
  };

  private testSeam() {
    return {
      pos: () => [+this.body.position[0].toFixed(4), +this.body.position[1].toFixed(4), +this.body.position[2].toFixed(4)],
      yaw: () => this.body.heading,
      spots: () => this.layout.spots.map((s) => ({ slug: s.slug, x: s.x, z: s.z, yaw: s.yaw, district: s.district, fresh: s.fresh })),
      districts: () => [...this.layout.districts],
      revealed: () => this.revealed,
      gliding: () => !!this.glide,
      teleport: (x: number, z: number, yaw?: number) => this.teleport(x, z, yaw),
      glideTo: (x: number, z: number, yaw = 0) => this.glideTo({ x, z, yaw }),
      returnToCenter: () => this.returnToCenter(),
      enter: (slug: string) => {
        const s = this.layout.spots.find((p) => p.slug === slug);
        if (s) void this.enterSpot(s);
        return !!s;
      },
      enterNearest: () => this.enterNearest(),
      anchor: (t: string) => anchorFor(t, this.layout),
      premiere: () => this.premiere
        ? { slug: this.premiere.spot.slug, phase: this.premiere.phase, bill: this.bill.length }
        : { slug: null, phase: 'none', bill: this.bill.length },
      lift: () => this.beginLift(),
      stats: () => this.stats(),
      reduced: () => this.opts.reduced,
      savePose: () => this.savePose(),
      space: () => this.space?.name ?? 'plaza',
      exitSpace: () => this.opts.onExit?.(),
      // GPU/heap accounting — the ×20 enter/exit check reads these
      mem: () => ({
        geometries: this.renderer.info.memory.geometries,
        textures: this.renderer.info.memory.textures,
        calls: this.renderer.info.render.calls,
        programs: this.renderer.info.programs?.length ?? 0,
      }),
      canvas: () => this.canvas,
    };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.savePose();
    for (const d of this.disposers) d();
    if (this.premiere) { this.scene.remove(this.premiere.handle.group); this.premiere.handle.dispose(); this.premiere = null; }
    this.built?.dispose();
    this.renderer.dispose();
    // no forceContextLoss: the canvas context is shared across
    // StrictMode remounts — killing it breaks the next PlazaView
    if ((window as unknown as { __plaza?: unknown }).__plaza) {
      try { delete (window as unknown as { __plaza?: unknown }).__plaza; } catch { /* read-only */ }
    }
  }
}
