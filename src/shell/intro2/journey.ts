// THE JOURNEY — I2's orchestrator. One continuous camera through
// five acts: the blue-hour room, the visor seal and boot, the
// eyelid arrival over the cloud sea, the flight past the five
// heroes, and the empty lit platform with the prompt. Two scenes —
// the room and the world — swap inside the Act-2 black. Scroll
// drives the timeline; the same u drives sun, fade, lids, copy
// windows and every motion layer.

import type { THREE } from '../../space/render';
import { detectTier, BUDGET, type Tier, type TierReport } from '../lookdev/tier';
import { createSky } from '../lookdev/sky';
import { createAerial } from '../lookdev/aerial';
import { createCloudSea, type CloudSeaHandle } from '../lookdev/clouds';
import { createTerrain, type TerrainHandle } from '../lookdev/terrain';
import { createPlatform } from '../lookdev/platform';
import { createHouse } from '../lookdev/house';
import { createJourneyPost, type JourneyPost } from './post2';
import { createRoom, type RoomHandle } from './room';
import { createHotel, createCafe, createMoto, createMechanism, type Hero } from './heroes';
import { PathCam } from './camera';
import { CAPABILITIES, COPY_SCHEDULE, HERO_CAPTIONS, PROOF_SENTENCES, type CopyWindow } from './copy';
import { createProof } from './proof';

const q = (name: string) => new URLSearchParams(location.search).get(name);
const qf = (name: string, d: number) => { const v = parseFloat(q(name) ?? ''); return Number.isFinite(v) ? v : d; };

// hero caption focus windows — each caption holds while its hero is
// the look-target (§2: caption appears on focus)
const FOCUS: { id: keyof typeof HERO_CAPTIONS; a: number; b: number }[] = [
  { id: 'house', a: 0.520, b: 0.615 },
  { id: 'hotel', a: 0.645, b: 0.700 },
  { id: 'cafe', a: 0.715, b: 0.762 },
  { id: 'moto', a: 0.775, b: 0.812 },
  { id: 'machine', a: 0.818, b: 0.870 },
];

export interface OverlayState {
  /** eyelid aperture — 0 closed … 1 fully open */
  lids: number;
  /** lids exist only across the reveal window — before it the frame
      is live, after it they've left the frame entirely */
  lidVis: boolean;
  /** boot overlay opacity */
  boot: number;
  /** boot hairline width 0..1 */
  hair: number;
  /** wordmark tracking progress 0..1 (tracking tightens) */
  track: number;
  /** promise line opacity */
  promise: number;
  /** the current copy window id (null = no copy) */
  copyId: string | null;
  /** the copy text — for a11y announcements + probes */
  copy: string | null;
  /** where the copy sits — lower third or dead center */
  place: 'lower' | 'center';
  /** act id */
  act: 'room' | 'visor' | 'arrive' | 'world' | 'proof' | 'yours';
  /** Act 5b block visible */
  yours: boolean;
  /** Act 5a — live-measured proof state (flagged off) */
  proof: { typing: string; building: boolean; ms: number | null };
  /** timeline progress, smoothed */
  u: number;
}

export interface JourneyStats {
  tier: Tier; reason: string; gpu: string;
  drawCalls: number; triangles: number;
  fps: number; p50ms: number; p95ms: number;
  renderMs?: { p50: number; p95: number };
  frames: number; downgrades: number;
  act: string; u: number; scene: 'room' | 'world';
  sun: { el: number; az: number };
  cam: [number, number, number]; tgt: [number, number, number];
}

export interface JourneyHandle {
  stats(): JourneyStats;
  dispose(): void;
}

// sun elevation schedule — the literal sunrise (§2 Act 3): below the
// horizon until ~0.40, breaks through Act 3, climbs through Act 4
function sunEl(u: number): number {
  if (u < 0.25) return 0.55;                    // room: still below horizon
  if (u < 0.40) return 0.55 + (u - 0.25) * 2.0; // 0.55 → 0.85, cresting
  if (u < 0.55) return 0.85 + (u - 0.40) * 9.0; // 0.85 → 2.2, the break
  if (u < 0.85) return 2.2 + (u - 0.55) * 30.0; // 2.2 → 11.2, climbing
  return 11.2 + (u - 0.85) * 30.0;              // → ~15.7, risen morning
}
// exposure rides the sun — darker at blue hour, opening at the break
function exposure(u: number): number {
  if (u < 0.30) return 1.0;
  if (u < 0.55) return 1.0 + (u - 0.30) * 0.72;
  return Math.min(1.18, 1.18 + (u - 0.55) * 0.0);
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export async function createJourney(
  T: THREE,
  canvas: HTMLCanvasElement,
  opts: {
    getProgress: () => number;
    overlay: (o: OverlayState) => void;
    reduced?: boolean;
  },
): Promise<JourneyHandle> {

  const reduced = !!opts.reduced;
  const proofOn = CAPABILITIES.proofBeat || !!q('proof');

  // ── renderer — same HDR pipeline as I1 ──
  const renderer = new T.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.AgXToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.info.autoReset = false;

  const report: TierReport = await detectTier(T, renderer, q('tier') ?? undefined);
  const tier: Tier = report.tier === 'still' ? 'low' : report.tier;
  const budget = { ...BUDGET[tier] };
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, budget.dprCap));

  const camera = new T.PerspectiveCamera(52, 1, 0.1, 90000);
  const worldScene = new T.Scene();

  // ── world scene — the I1 lookdev stack plus the hero objects ──
  const sky = createSky(T, renderer, { width: budget.atmoSize[0], height: budget.atmoSize[1], sunI: 1.15, mie: 3.2e-3, mieG: 0.79 });
  sky.setSun(sunEl(0.25), -33.0);
  sky.update(true);
  worldScene.background = sky.texture;
  worldScene.backgroundIntensity = 1.0;
  worldScene.environment = sky.env;
  worldScene.environmentIntensity = q('noenv') ? 0 : 1.0;

  const aerial = createAerial(T);
  aerial.u.sunDir.value.copy(sky.sunDir);
  aerial.u.sun.value.setRGB(1.30, 0.72, 0.36);
  aerial.u.amb.value.setRGB(0.20, 0.26, 0.38);
  aerial.u.d.value = 4.0e-6;
  aerial.u.hd.value = 5.0e-5;
  aerial.u.hf.value = 380;

  const sun = new T.DirectionalLight(0xf3c98b, 2.9);
  sun.position.copy(sky.sunDir).multiplyScalar(300);
  sun.castShadow = false;                       // I1 deviation stands — cascade rig is I3 work
  worldScene.add(sun, sun.target);
  worldScene.add(new T.HemisphereLight(0x7a86a0, 0x5a463a, 1.25));
  const bounce = new T.DirectionalLight(0xe0b088, 0.38);
  bounce.position.set(-140, 60, 30);
  worldScene.add(bounce, bounce.target);

  const platform = createPlatform(T, aerial, { w: 30, d: 20, pylonH: 150 });
  worldScene.add(platform.group);
  const house = createHouse(T, aerial, { pos: [620, -58, -140] });
  worldScene.add(house.group);

  let terrain: TerrainHandle | null = null;
  try {
    terrain = await createTerrain(T, aerial, {
      stride: tier === 'high' ? 4 : 8,
      cx: 12500, cz: -500, elevOffset: -2540, vScale: 1.0, yaw: 0.45,
    });
    worldScene.add(terrain.mesh);
  } catch { /* sea + sky carry the frame without it */ }

  const clouds: CloudSeaHandle = createCloudSea(T, aerial, {
    verts: budget.cloudVerts, size: 48000, topY: -140, center: [7000, 0],
    wispCount: budget.wispCount,
  });
  worldScene.add(clouds.mesh, clouds.wisps);

  // the remaining heroes — hotel, café+lift, motorcycle+road, machine
  const heroes: Hero[] = [
    createHotel(T, aerial, [1350, 170, -800]),
    createCafe(T, aerial, [2450, 270, 250]),
    createMoto(T, aerial, [3200, 170, 60]),
    createMechanism(T, aerial, [4200, 260, -700]),
  ];
  for (const h of heroes) worldScene.add(h.group);

  const hide = (q('hide') ?? '').split(',');
  if (hide.includes('deck')) platform.group.visible = false;
  if (hide.includes('clouds')) { clouds.mesh.visible = false; clouds.wisps.visible = false; }
  if (hide.includes('terrain') && terrain) terrain.mesh.visible = false;
  if (hide.includes('house')) house.group.visible = false;
  if (hide.includes('heroes')) for (const h of heroes) h.group.visible = false;
  for (const h of heroes) if (hide.includes(`hero-${h.id}`)) h.group.visible = false;
  const only = (q('only') ?? '').split(',');
  if (only[0]) {
    platform.group.visible = only.includes('deck');
    clouds.mesh.visible = only.includes('clouds'); clouds.wisps.visible = only.includes('clouds');
    if (terrain) terrain.mesh.visible = only.includes('terrain');
    house.group.visible = only.includes('house');
    for (const h of heroes) h.group.visible = only.includes(`hero-${h.id}`);
  }

  // ── room scene — Act 1/2a ──
  const room: RoomHandle = createRoom(T);

  // ── post — bokeh (Act 1) + bloom + final pass with fade/vignette ──
  const post: JourneyPost = await createJourneyPost(T, renderer, room.scene, camera, budget);
  if (q('nobloom')) post.setBloom(false);
  const noPost = !!q('nopost');

  // ── camera path — aspect picks the authored path ──
  let pathCam = new PathCam('land');
  let aspect: 'land' | 'port' = 'land';
  const pickPath = () => {
    const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
    aspect = w / h < 0.9 ? 'port' : 'land';
    pathCam = new PathCam(aspect);
  };
  pickPath();

  const resize = () => {
    const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
    renderer.setSize(w, h, false);
    post.resize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    pickPath();
  };
  resize();
  window.addEventListener('resize', resize);

  // ── copy windows (schedule + hero captions + proof line) ──
  const windows: CopyWindow[] = [
    ...COPY_SCHEDULE.filter((w) => w.id !== 'proof' || proofOn),
    ...FOCUS.map((f) => ({ id: `hero-${f.id}`, a: f.a, b: f.b, text: HERO_CAPTIONS[f.id], place: 'lower' as const })),
  ].sort((x, y) => x.a - y.a);
  const copyFor = (u: number): CopyWindow | null => {
    for (const w of windows) if (u >= w.a && u < w.b) return w;
    return null;
  };
  const actFor = (u: number): OverlayState['act'] =>
    u < 0.15 ? 'room' : u < 0.30 ? 'visor' : u < 0.45 ? 'arrive' : u < 0.87 ? 'world'
      : proofOn && u < 0.93 ? 'proof' : 'yours';

  // visor rim rides the camera during the put-on — the camera must
  // live in the room scene for the rim to render
  room.visor.rim.visible = true;
  camera.add(room.visor.rim);
  room.scene.add(camera);

  // ── state ──
  const pos = new T.Vector3(), tgt = new T.Vector3();
  const posSm = new T.Vector3(), aimSm = new T.Vector3();
  let init = false;
  const auto = !!q('auto');                    // ?auto=1 — self-playing timeline for probes
  const freeze = q('freeze') === '1';
  const bench = q('bench') === '1';
  let u = qf('seek', 0), t = 0, last = performance.now(), dead = false, raf = 0;
  let inWorld = u >= pathCam.swapU;
  post.setScene(inWorld ? worldScene : room.scene);
  let draws = 0, tris = 0, downgrades = 0, belowMs = 0, degraded = false;
  const dts: number[] = [], renderMs: number[] = [];

  // ── Act 5a proof beat — the real engine builds live on the
  //    platform. Behind CAPABILITIES.proofBeat/?proof=1 (OFF: the
  //    engine doesn't hit the Medium realism bar yet). ──
  const proof = proofOn ? createProof() : null;
  let proofStage = 0, proofMs: number | null = null, proofBuilding = false;
  let proofGroup: InstanceType<THREE['Group']> | null = null;
  const runProof = (sentence: string) => {
    if (!proof || proofBuilding) return;
    proofBuilding = true;
    void proof.build(sentence).then((r) => {
      proofBuilding = false;
      if (!r) return;                       // no build — honest, shows nothing
      proofMs = r.ms;
      if (proofGroup) worldScene.remove(proofGroup);
      proofGroup = r.group;
      proofGroup.position.set(-4, 0.02, -2.5);
      worldScene.add(proofGroup);
    });
  };

  const loop = () => {
    if (dead) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    dts.push(now);
    if (dts.length > 0 && now - dts[0]! > 6000) dts.shift();
    if (!freeze) t += dt;

    // timeline — scroll progress (page-side) or the auto player
    const target = auto ? Math.min(1, (t / 80)) : opts.getProgress();
    // critically-damped approach — scrub feels direct, motion has no jerk
    u += (target - u) * (reduced ? 1 : 1 - Math.exp(-dt / 0.14));
    u = Math.min(1, Math.max(0, u));

    // scene swap inside the black
    const wantWorld = u >= pathCam.swapU;
    if (wantWorld !== inWorld) {
      inWorld = wantWorld;
      post.setScene(inWorld ? worldScene : room.scene);
      init = false;                            // re-snap smoothing across the cut
    }

    // camera — path sample, then position + angular velocity caps
    const fov = pathCam.sample(u, pos, tgt);
    if (!init) { posSm.copy(pos); aimSm.copy(tgt); init = true; }
    const kp = reduced ? 1 : 1 - Math.exp(-dt / 0.16);
    const ka = reduced ? 1 : 1 - Math.exp(-dt / 0.32);
    posSm.lerp(pos, kp);
    aimSm.lerp(tgt, ka);
    camera.position.copy(posSm);
    camera.lookAt(aimSm);
    camera.fov += (fov - camera.fov) * (reduced ? 1 : 0.3);
    camera.updateProjectionMatrix();
    // the camera is parented to room.scene (for the visor rim), so
    // the renderer skips its matrix update once we render worldScene
    // — force it or the world renders through the frozen room pose
    camera.updateMatrixWorld();

    // the seal — rim descends, edges vignette, then black
    room.visor.rim.position.set(0, 0.16 - smooth(0.15, 0.225, u) * 0.16, -0.115);
    (room.visor.rim.material as { opacity: number }).opacity = smooth(0.155, 0.21, u);
    const fade =
      u < 0.235 ? 0 :
      u < 0.25 ? smooth(0.235, 0.25, u) :
      u <= 0.30 ? 1 :
      u < 0.345 ? 1 - smooth(0.30, 0.345, u) : 0;
    post.setFade(fade);
    post.setVignette(
      u < 0.18 ? 0.10 :
      u < 0.235 ? 0.10 + smooth(0.18, 0.235, u) * 0.5 :
      u < 0.30 ? 0.6 :
      u < 0.36 ? 0.6 - smooth(0.30, 0.36, u) * 0.42 : 0.18);
    post.setDof(u < 0.22, camera.position.distanceTo(room.visorPos) + 0.1);

    // overlays — eyelids, the boot, copy windows
    const lids = u < 0.30 ? 0 : smooth(0.30, 0.345, u);
    const boot = u < 0.262 ? 0 : u < 0.325 ? smooth(0.262, 0.278, u) * (1 - smooth(0.31, 0.325, u)) : 0;

    // proof triggers — type-in at 0.855, the edit at 0.905
    if (proof && !proofGroup && !proofBuilding && proofStage === 0 && u >= 0.855) { proofStage = 1; runProof(PROOF_SENTENCES[0]); }
    else if (proof && proofStage === 1 && u >= 0.905) { proofStage = 2; runProof(PROOF_SENTENCES[1]); }
    const typed = !proof ? '' :
      u < 0.905 ? PROOF_SENTENCES[0].slice(0, Math.floor(smooth(0.855, 0.882, u) * PROOF_SENTENCES[0].length))
                : PROOF_SENTENCES[1].slice(0, Math.floor(smooth(0.905, 0.930, u) * PROOF_SENTENCES[1].length));

    const cw = copyFor(u);
    opts.overlay({
      lids,
      lidVis: u >= 0.295 && lids < 1,
      boot,
      hair: smooth(0.265, 0.315, u),
      track: smooth(0.275, 0.32, u),
      promise: smooth(0.29, 0.315, u),
      copyId: cw?.id ?? null,
      copy: cw?.text ?? null,
      place: cw?.place ?? 'lower',
      act: actFor(u),
      yours: u >= (proofOn ? 0.93 : 0.87),
      proof: { typing: typed, building: proofBuilding, ms: proofMs },
      u,
    });

    // ── the world's motion layers (§2 Act 4: ≥4 always) ──
    // 1) cloud drift — inside clouds.update; 2) the light shift — the
    //    climbing sun; 3) vehicle/traveler lights — the motorcycle +
    //    lift chairs; 4) the mechanism turning.
    if (!freeze) {
      const el = sunEl(u);
      // NOTE: setSun is what marks the bake dirty — writing sky.sun.el
      // directly leaves the equirect+env frozen at the init bake
      sky.setSun(el, sky.sun.az);
      sky.update();
      // the env RT is recreated on bake — re-point the scene or it
      // keeps sampling a disposed texture
      if (worldScene.environment !== sky.env) worldScene.environment = sky.env;
      aerial.u.sunDir.value.copy(sky.sunDir);
      sun.position.copy(sky.sunDir).multiplyScalar(300);
      // the break: sunlight arrives as the sun clears the horizon
      sun.intensity = 0.6 + smooth(0.38, 0.52, u) * 2.5;
      renderer.toneMappingExposure = exposure(u);
      clouds.update(t, camera.position);
      for (const h of heroes) h.update(t, dt);
    }
    aerial.u.cam.value.copy(camera.position);

    renderer.info.reset();
    const r0 = bench ? performance.now() : 0;
    if (noPost) renderer.render(inWorld ? worldScene : room.scene, camera); else post.render();
    if (bench) { renderer.getContext().finish(); renderMs.push(performance.now() - r0); if (renderMs.length > 240) renderMs.shift(); }
    draws = renderer.info.render.calls;
    tris = renderer.info.render.triangles;
    (window as unknown as { __PERF?: { draws?: (n: number) => void; act?: (n: string) => void } }).__PERF?.draws?.(draws);

    // live downgrade — same rule as I1
    if (!degraded && tier !== 'low' && !q('tier') && dts.length > 40) {
      const span = dts[dts.length - 1]! - dts[0]!;
      const fps = (dts.length - 1) / Math.max(0.001, span / 1000);
      if (fps < budget.targetFps * 0.55) belowMs += dt * 1000; else belowMs = Math.max(0, belowMs - dt * 500);
      if (belowMs > 2000) {
        degraded = true; downgrades++;
        post.setBloom(false);
        renderer.setPixelRatio(1);
        resize();
      }
    }
    raf = requestAnimationFrame(loop);
  };
  loop();

  const stats = (): JourneyStats => {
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
      downgrades, act: actFor(u), u: Math.round(u * 1000) / 1000,
      scene: inWorld ? 'world' : 'room',
      sun: { ...sky.sun },
      cam: [camera.position.x, camera.position.y, camera.position.z].map((v) => Math.round(v * 10) / 10) as [number, number, number],
      tgt: [aimSm.x, aimSm.y, aimSm.z].map((v) => Math.round(v * 10) / 10) as [number, number, number],
    };
  };
  (window as unknown as { __INTRO2?: () => JourneyStats }).__INTRO2 = stats;

  return {
    stats,
    dispose() {
      dead = true; cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      post.dispose(); sky.dispose(); platform.dispose(); house.dispose();
      clouds.dispose(); terrain?.dispose(); room.dispose();
      for (const h of heroes) h.dispose();
      renderer.dispose();
    },
  };
}
