// LOOKDEV WORLD — the I1 frame, live. Platform over a dawn cloud
// sea, USGS NED peaks across it, the glass house on its cliff, the
// sun breaking the horizon. One dominant motion: cloud drift + the
// slow light shift of a climbing sun. HDR → GTAO → bloom → AgX.
//
// window.__LOOKDEV() returns measured stats for probes; `?tier=`,
// `?shot=`, `?sun=`, `?cam=`, `?t=` drive the dev harness.

import type { THREE } from '../../space/render';
import { detectTier, BUDGET, type Tier, type TierReport } from './tier';
import { createSky } from './sky';
import { createAerial } from './aerial';
import { createCloudSea, type CloudSeaHandle } from './clouds';
import { createTerrain, type TerrainHandle } from './terrain';
import { createPlatform } from './platform';
import { createHouse } from './house';
import { createPost, type PostHandle } from './post';

export interface LookdevStats {
  tier: Tier; reason: string; gpu: string;
  drawCalls: number; triangles: number;
  fps: number; p50ms: number; p95ms: number;
  renderMs?: { p50: number; p95: number };  // ?bench=1 GPU wall-time
  frames: number; downgrades: number;
  sun: { el: number; az: number };
  sunScreen?: [number, number]; // NDC x/y — for framing checks
}

export interface LookdevHandle {
  stats(): LookdevStats;
  setSun(el: number, az: number): void;
  setTime(t: number): void;
  dispose(): void;
}

const q = (name: string) => new URLSearchParams(location.search).get(name);
const qf = (name: string, d: number) => { const v = parseFloat(q(name) ?? ''); return Number.isFinite(v) ? v : d; };

export async function createLookdev(T: THREE, canvas: HTMLCanvasElement): Promise<LookdevHandle> {

  // ── renderer — HDR pipeline, AgX, real shadows ──
  const renderer = new T.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.AgXToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.info.autoReset = false; // accumulate across all composer passes

  const report: TierReport = await detectTier(T, renderer, q('tier') ?? undefined);
  const tier: Tier = report.tier === 'still' ? 'low' : report.tier;
  const budget = { ...BUDGET[tier] };
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, budget.dprCap));

  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(52, 1, 0.5, 90000);

  // ── sky: single-scattering atmosphere → background + IBL ──
  const sky = createSky(T, renderer, { width: budget.atmoSize[0], height: budget.atmoSize[1], sunI: 1.15, mie: 3.2e-3, mieG: 0.79 });
  sky.setSun(qf('sun', 1.9), qf('sunaz', -33.0));
  sky.update(true);
  scene.background = sky.texture;
  scene.backgroundIntensity = 1.0;
  scene.environment = sky.env;
  scene.environmentIntensity = q('noenv') ? 0 : 0.8;

  // ── aerial perspective — sun-tinted distance + height fog ──
  const aerial = createAerial(T);
  aerial.u.sunDir.value.copy(sky.sunDir);
  aerial.u.cam.value.copy(camera.position);
  // First Light as literal in-scatter: #F3C98B→#F7E6CF in linear HDR
  aerial.u.sun.value.setRGB(1.30, 0.72, 0.36);
  aerial.u.amb.value.setRGB(0.20, 0.26, 0.38);
  aerial.u.d.value = 4.0e-6;
  aerial.u.hd.value = 5.0e-5;
  aerial.u.hf.value = 380;

  // ── sun + ambient light ──
  const sun = new T.DirectionalLight(0xf3c98b, 2.9);
  sun.position.copy(sky.sunDir).multiplyScalar(300);
  sun.target.position.set(0, 0, 0);
  // I1: the shadow map is OFF. The platform is empty — nothing inside
  // the ±21 m ortho box casts, yet at ~1° sun elevation the empty-map
  // compare still darkens the deck into a ragged wedge. Real near-
  // field shadows return in I2 with the hero objects and a proper
  // cascade rig (§4.8) — not this fixed box.
  sun.castShadow = false;
  sun.shadow.mapSize.set(budget.shadowMap, budget.shadowMap);
  const sc = sun.shadow.camera;
  sc.near = 258; sc.far = 342;
  sc.left = -21; sc.right = 21; sc.top = 21; sc.bottom = -21;
  sun.shadow.bias = -0.002;
  sun.shadow.normalBias = 0.5;
  sun.shadow.radius = 7;
  sun.shadow.intensity = 0.82;
  scene.add(sun, sun.target);
  // the sky env already lights; the cloud sea bounces warm light up
  scene.add(new T.HemisphereLight(0x7a86a0, 0x5a463a, 1.0));
  // a whisper of warm bounce off the lit sea onto the deck's west
  // faces — dawn fill, not a second sun
  const bounce = new T.DirectionalLight(0xe0b088, 0.38);
  bounce.position.set(-140, 60, 30);
  scene.add(bounce, bounce.target);

  // ── the world ──
  const platform = createPlatform(T, aerial, { w: 30, d: 20, pylonH: 150 });
  scene.add(platform.group);

  const house = createHouse(T, aerial, { pos: [150, -25, -60] });
  scene.add(house.group);

  let terrain: TerrainHandle | null = null;
  try {
    terrain = await createTerrain(T, aerial, {
      stride: tier === 'high' ? 4 : 8,
      cx: 12500, cz: -500, elevOffset: -2540, vScale: 1.0, yaw: 0.45,
    });
    scene.add(terrain.mesh);
  } catch { /* terrain absent — sea + sky still carry the frame */ }

  let clouds: CloudSeaHandle = createCloudSea(T, aerial, {
    verts: budget.cloudVerts, size: 48000, topY: -140,
    center: [7000, 0], wispCount: budget.wispCount,
  });
  scene.add(clouds.mesh, clouds.wisps);

  // probe bisection — ?hide=deck,clouds,terrain,house,rail
  const hide = (q('hide') ?? '').split(',');
  if (hide.includes('deck')) platform.group.visible = false;
  if (hide.includes('clouds')) { clouds.mesh.visible = false; clouds.wisps.visible = false; }
  if (hide.includes('terrain') && terrain) terrain.mesh.visible = false;
  if (hide.includes('house')) house.group.visible = false;

  // ── post chain — GTAO clipped to the platform's near field ──
  const aoClip = new T.Box3(
    new T.Vector3(-80, -50, -60), new T.Vector3(80, 40, 60));
  const post: PostHandle = await createPost(T, renderer, scene, camera, budget, aoClip);
  // artifact-bisection toggles for probes (?noao, ?nobloom, ?noshadow, ?nopost, ?grain=0)
  if (q('noao')) post.setGtao(false);
  if (q('ao')) post.setGtao(true);
  if (q('nobloom')) post.setBloom(false);
  if (q('noshadow')) sun.castShadow = false;
  const noPost = !!q('nopost');

  // ── camera — two authored frames; aspect picks one ──
  const shots = {
    land: { pos: new T.Vector3(5.0, 1.9, 2.2), tgt: new T.Vector3(300, -30, -10), fov: 52 },
    port: { pos: new T.Vector3(12.0, 2.1, 4.5), tgt: new T.Vector3(281, -48, -127), fov: 74 },
  };
  const shotP = q('shot');
  const aim = new T.Vector3();
  const applyCam = () => {
    const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
    const s = (shotP === 'land' || shotP === 'port')
      ? shots[shotP] : (w / h < 0.9 ? shots.port : shots.land);
    camera.fov = qf('fov', s.fov);
    camera.aspect = w / h;
    camera.position.copy(s.pos);
    if (q('cam')) {
      const p = q('cam')!.split(',').map(Number);
      if (p.length >= 3) camera.position.set(p[0]!, p[1]!, p[2]!);
      if (p.length >= 6) s.tgt.set(p[3]!, p[4]!, p[5]!);
    }
    aim.copy(s.tgt);
    camera.lookAt(aim);
    camera.updateProjectionMatrix();
  };

  const resize = () => {
    const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
    renderer.setSize(w, h, false);
    post.resize(w, h);
    applyCam();
  };
  resize();
  window.addEventListener('resize', resize);

  // ── loop + measurement ──
  const dts: number[] = [];
  const renderMs: number[] = [];
  let t = qf('t', 0), last = performance.now(), dead = false, raf = 0;
  let draws = 0, tris = 0, downgrades = 0;
  const freeze = q('freeze') === '1';
  const bench = q('bench') === '1';         // gl.finish — honest GPU ms under vsync
  const sunDrift = qf('sundrift', 0.008);   // deg/s — the light shift
  let belowMs = 0, degraded = false;

  const loop = () => {
    if (dead) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    dts.push(now);
    if (dts.length > 0 && now - dts[0]! > 6000) dts.shift();
    if (!freeze) {
      t += dt;
      sky.sun.el += sunDrift * dt;
      sky.update();
      aerial.u.sunDir.value.copy(sky.sunDir);
      sun.position.copy(sky.sunDir).multiplyScalar(300);
    }
    // slow breath of the camera — one dominant motion besides clouds
    const breath = Math.sin(t * 0.22) * 0.05;
    camera.position.y = (q('cam') ? camera.position.y : (canvas.clientWidth / Math.max(1, canvas.clientHeight) < 0.9 ? shots.port.pos.y : shots.land.pos.y)) + breath;
    camera.lookAt(aim);

    clouds.update(t, camera.position);
    aerial.u.cam.value.copy(camera.position);
    renderer.info.reset();
    const r0 = bench ? performance.now() : 0;
    if (noPost) renderer.render(scene, camera); else post.render();
    if (bench) { renderer.getContext().finish(); renderMs.push(performance.now() - r0); if (renderMs.length > 240) renderMs.shift(); }
    draws = renderer.info.render.calls;
    tris = renderer.info.render.triangles;
    (window as unknown as { __PERF?: { draws?: (n: number) => void; act?: (n: string) => void } }).__PERF?.draws?.(draws);

    // live downgrade — 2 consecutive s under 55% of target → shed
    // the heavy paths once (full re-tier = reload with ?tier=;
    // suppressed under a forced tier so probes measure the real path)
    if (!degraded && tier !== 'low' && !q('tier') && dts.length > 40) {
      const span = dts[dts.length - 1]! - dts[0]!;
      const fps = (dts.length - 1) / Math.max(0.001, span / 1000);
      if (fps < budget.targetFps * 0.55) belowMs += dt * 1000; else belowMs = Math.max(0, belowMs - dt * 500);
      if (belowMs > 2000) {
        degraded = true; downgrades++;
        post.setGtao(false); post.setBloom(false);
        renderer.setPixelRatio(1);
        resize();
      }
    }
    raf = requestAnimationFrame(loop);
  };
  loop();

  (window as unknown as { __PERF?: { act?: (n: string) => void } }).__PERF?.act?.(`lookdev-${tier}`);

  const sunScr = new T.Vector3();
  const stats = (): LookdevStats => {
    const n = dts.length;
    const fps = n > 1 ? (n - 1) / ((dts[n - 1]! - dts[0]!) / 1000) : 0;
    const deltas = dts.slice(1).map((v, i) => v - dts[i]!).sort((a, b) => a - b);
    const p = (x: number) => deltas.length ? deltas[Math.min(deltas.length - 1, Math.floor(deltas.length * x))]! : 0;
    const rm = [...renderMs].sort((a, b) => a - b);
    const pr = (x: number) => rm.length ? Math.round(rm[Math.min(rm.length - 1, Math.floor(rm.length * x))]! * 100) / 100 : 0;
    return {
      tier, reason: report.reason, gpu: report.gpu,
      drawCalls: draws, triangles: tris, frames: n,
      fps: Math.round(fps * 10) / 10, p50ms: Math.round(p(0.5) * 100) / 100,
      p95ms: Math.round(p(0.95) * 100) / 100,
      ...(bench ? { renderMs: { p50: pr(0.5), p95: pr(0.95) } } : {}),
      downgrades, sun: { ...sky.sun },
      sunScreen: (() => {
        sunScr.copy(sky.sunDir).multiplyScalar(1e5).add(camera.position).project(camera);
        return [Math.round(sunScr.x * 100) / 100, Math.round(sunScr.y * 100) / 100];
      })(),
    };
  };
  (window as unknown as { __LOOKDEV?: () => LookdevStats }).__LOOKDEV = stats;
  (window as unknown as { __WORLD?: { setSun: (el: number, az: number) => void; stats: () => LookdevStats } }).__WORLD = {
    setSun: (el, az) => sky.setSun(el, az), stats,
  };

  return {
    stats,
    setSun(el, az) { sky.setSun(el, az); },
    setTime(v) { t = v; },
    dispose() {
      dead = true; cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      post.dispose(); sky.dispose(); platform.dispose(); house.dispose();
      clouds.dispose(); terrain?.dispose(); renderer.dispose();
    },
  };
}
