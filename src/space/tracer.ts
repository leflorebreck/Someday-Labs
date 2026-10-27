// ─────────────────────────────────────────────────────────────
// TRACER — the bounded path tracer behind R1 rendering (ADR-0002).
//   R0  raster — the live renderer. Always available.
//   R1  "Studio" — bounded progressive path tracing: near-field
//       meshes trace for real (soft shadows, GI bounce); the far
//       field and sky contribute through an environment captured
//       from the R0 raster. Approximation, documented as such.
//   R2/R3 — declared in RealitySettings but not wired here; the
//       UI shows them unavailable rather than faking them.
// Lives in space/ so BOTH renderers can reach it — generated worlds
// (world/view.ts) and object scenes (space/render.ts). Capability
// is probed; failure falls back to R0 and says so.
// ─────────────────────────────────────────────────────────────

import * as THREE from 'three';

export type RealityCap = 'ok' | 'no-webgl2' | 'no-float' | 'load-failed';

/** can this renderer trace? WebGL2 + float render targets (ADR-0002). */
export function r1Capable(renderer: THREE.WebGLRenderer): RealityCap {
  try {
    const gl = renderer.getContext();
    if (!(gl instanceof WebGL2RenderingContext)) return 'no-webgl2';
    if (!gl.getExtension('EXT_color_buffer_float')) return 'no-float';
    return 'ok';
  } catch { return 'no-webgl2'; }
}

export type TracerState = 'off' | 'building' | 'on' | 'unavailable';

/** The bounded path tracer. Engage builds a trace scene from the
    near field around the camera; the far field (terrain beyond the
    radius, the sky dome) enters as an equirect environment rendered
    from the live R0 scene — real light, documented approximation. */
export class WorldTracer {
  private pt: import('three-gpu-pathtracer').WebGLPathTracer | null = null;
  private renderer: THREE.WebGLRenderer;
  private traceScene: THREE.Scene | null = null;
  private engagedAt = new THREE.Vector3();
  private seq = 0;
  state: TracerState = 'off';
  cap: RealityCap;
  lastError = '';   // surfaced in the fidelity chip + test seam
  /** meshes inside this radius of the camera trace for real */
  readonly nearRadius: number;
  private readonly bounces: number;
  private readonly envRes: number;
  /** re-engage when the camera leaves this radius of the last build */
  private rehomeRadius = 160;

  constructor(renderer: THREE.WebGLRenderer, opts: { nearRadius?: number; bounces?: number; envRes?: number } = {}) {
    this.renderer = renderer;
    this.cap = r1Capable(renderer);
    this.nearRadius = opts.nearRadius ?? 400;
    this.bounces = opts.bounces ?? 3;
    this.envRes = opts.envRes ?? 512;
  }

  get samples() { return this.pt?.samples ?? 0; }
  get active() { return this.state === 'on' && !!this.pt; }

  /** pick traceable children near the camera — meshes get real
      tracing; lights carry over; points/shader-domes don't trace. */
  private collectNear(source: THREE.Scene, at: THREE.Vector3, into: THREE.Scene) {
    const r2 = this.nearRadius * this.nearRadius;
    const v = new THREE.Vector3();
    source.updateMatrixWorld(true);
    const keep: THREE.Object3D[] = [];
    source.traverse((o) => {
      const m = o as THREE.Mesh;
      const isMesh = m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh;
      const isLight = (o as THREE.Light).isLight;
      if (!isMesh && !isLight) return;
      if (isMesh && m.userData?.noTrace) return;          // water plane, sky dome, precip
      if (isLight) { keep.push(o); return; }
      // distance to the geometry's bounding sphere — near-field test
      m.geometry.computeBoundingSphere?.();
      const bs = m.geometry.boundingSphere;
      if (!bs) return;
      v.copy(bs.center).applyMatrix4(m.matrixWorld);
      const rr = bs.radius * m.getWorldScale(v2.set(1, 1, 1)).x;
      if (v.distanceToSquared(at) - rr * rr < r2) keep.push(o);
    });
    // reparent the live objects (not clones — geometry/materials shared);
    // remember their parents so disengage puts them back. attach() —
    // not add() — preserves each object's world transform: object-scene
    // meshes live inside per-entity Groups, and add() would drop them
    // back to local coordinates (the whole scene collapses to origin).
    this.keepParents = keep.map((o) => ({ parent: o.parent!, child: o }));
    for (const o of keep) into.attach(o);
  }

  /** swap the viewport to traced frames. Returns false → stay R0. */
  async engage(source: THREE.Scene, camera: THREE.PerspectiveCamera): Promise<boolean> {
    const seq = ++this.seq;
    if (this.cap !== 'ok') { this.state = 'unavailable'; return false; }
    this.state = 'building';
    // a previous trace scene holds borrowed objects — return them so
    // collectNear sees the full live scene again
    if (this.traceScene) { this.putBack(this.traceScene, source); this.traceScene = null; }
    let building: THREE.Scene | null = null;
    try {
      const mod = await import('three-gpu-pathtracer');
      if (seq !== this.seq) return false;
      const trace = new THREE.Scene();
      building = trace;
      this.collectNear(source, camera.position, trace);
      // far field + sky: a cubemap of the R0 scene from the camera
      // position becomes background + environment light — the traced
      // near field is lit by the world it sits inside (ADR-0002)
      const cubeRT = new THREE.WebGLCubeRenderTarget(this.envRes, { type: THREE.HalfFloatType });
      const cubeCam = new THREE.CubeCamera(1, source.fog instanceof THREE.Fog ? source.fog.far * 4 : 20000, cubeRT);
      cubeCam.position.copy(camera.position);
      source.add(cubeCam);
      cubeCam.update(this.renderer, source);
      source.remove(cubeCam);
      trace.background = cubeRT.texture;
      trace.environment = cubeRT.texture;   // the tracer converts cubemaps to equirect internally
      trace.environmentIntensity = 1;
      if (!this.pt) {
        this.pt = new mod.WebGLPathTracer(this.renderer);
        // BVH builds run in workers — the near field is large enough
        // that a synchronous build would hitch the frame loop
        const { ParallelMeshBVHWorker } = await import('three-mesh-bvh/worker');
        this.pt.setBVHWorker(new ParallelMeshBVHWorker());
        this.pt.tiles.set(2, 3);            // tile the convergence — stays responsive
        this.pt.dynamicLowRes = true;
        this.pt.minSamples = 3;
        this.pt.renderDelay = 80;
        this.pt.filterGlossyFactor = 0.5;
        this.pt.bounces = this.bounces;
      }
      await this.pt.setSceneAsync(trace, camera);
      if (seq !== this.seq) { this.putBack(trace, source); return false; }
      this.traceScene = trace;
      this.engagedAt.copy(camera.position);
      this.state = 'on';
      return true;
    } catch (e) {
      this.state = 'unavailable';
      this.lastError = e instanceof Error ? e.message : String(e);
      if (this.traceScene ?? building) this.putBack((this.traceScene ?? building)!, source);
      this.traceScene = null;
      this.pt = null;
      return false;
    }
  }

  /** return borrowed objects to the live scene. Parents that are no
      longer reachable from the scene root were evicted while tracing —
      their children drop with them rather than resurrecting as ghosts. */
  private putBack(trace: THREE.Scene, source: THREE.Scene) {
    for (const { parent, child } of this.keepParents ?? []) {
      let p: THREE.Object3D | null = parent, ok = false;
      while (p) { if (p === source) { ok = true; break; } p = p.parent; }
      if (ok) parent.attach(child); // else: stale — the child leaves the graph
    }
    this.keepParents = null;
    trace.clear();
  }
  private keepParents: { parent: THREE.Object3D; child: THREE.Object3D }[] | null = null;

  /** camera moved → reset accumulation; far travel → rebuild near field */
  onCameraMove(camera: THREE.PerspectiveCamera, source: THREE.Scene) {
    if (!this.pt || this.state !== 'on') return;
    this.pt.updateCamera();
    if (this.engagedAt.distanceToSquared(camera.position) > this.rehomeRadius * this.rehomeRadius)
      void this.engage(source, camera);
  }

  /** geometry changed → rebuild the trace scene */
  refresh(source: THREE.Scene, camera: THREE.PerspectiveCamera) {
    if (this.state === 'on' || this.state === 'building') void this.engage(source, camera);
  }

  render() { this.pt?.renderSample(); }

  /** wait for convergence, bounded by time — used by photo mode */
  async converge(target = 160, budgetMs = 7000): Promise<number> {
    const t0 = performance.now();
    while (this.pt && this.samples < target && performance.now() - t0 < budgetMs)
      await new Promise((r) => requestAnimationFrame(r));
    return this.samples;
  }

  /** photo finish — render the latest accumulation and read the
      canvas back inside ONE rAF task. preserveDrawingBuffer is off,
      so a toDataURL issued after the compositor ran can return a
      cleared buffer; drawing + reading in a single task is the only
      reliable capture. */
  async capture(): Promise<{ url: string; samples: number } | null> {
    if (!this.pt || this.state !== 'on') return null;
    const r = this.renderer;
    return new Promise((resolve) => requestAnimationFrame(() => {
      try {
        this.pt!.renderSample();
        resolve({ url: (r.domElement as HTMLCanvasElement).toDataURL('image/png'), samples: this.samples });
      } catch { resolve(null); }
    }));
  }

  disengage(source: THREE.Scene) {
    this.seq++;
    if (this.traceScene) this.putBack(this.traceScene, source);
    this.traceScene = null;
    this.pt = null;
    this.state = 'off';
  }
}

const v2 = new THREE.Vector3();
