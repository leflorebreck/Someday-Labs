// THE JOURNEY — the orchestrator. One continuous camera through
// five acts: the blue-hour room, the visor seal and boot, the
// eyelid arrival over the cloud sea, the flight past the five
// heroes, and the empty lit platform with the prompt. Two scenes —
// the room and the world — swap inside the Act-2 black. Scroll
// drives the timeline; the same u drives sun, fade, lids, copy
// windows and every motion layer.
//
// I3: the world builds in a streamed chunk (./world.ts) fetched
// while Act 1 renders — the swap holds the black until it lands.
// prefers-reduced-motion runs the still-frames path (§8): five
// frames from the same scenes, crossfaded, no camera flight.
// Dynamic resolution scaling + the recorded one-shot tier
// downgrade hold the §7 frame budget (§7).

import type { THREE } from '../../space/render';
import { detectTier, BUDGET, type Tier, type TierReport } from '../lookdev/tier';
import { createJourneyPost, type JourneyPost } from './post2';
import { createRoom, type RoomHandle } from './room';
import { PathCam } from './camera';
import {
  CAPABILITIES, PROOF_SENTENCES,
  copyWindows, copyWindowFor, actIdFor, STILL_STOPS,
  type CopyWindow,
} from './copy';
import { createProof } from './proof';
import { introEvent } from './events';
import type { JourneyWorld } from './world';

const q = (name: string) => new URLSearchParams(location.search).get(name);
const qf = (name: string, d: number) => { const v = parseFloat(q(name) ?? ''); return Number.isFinite(v) ? v : d; };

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
  /** the tier currently rendered at — differs from `tier` after a
      live downgrade (§7) */
  effectiveTier: Tier;
  drawCalls: number; triangles: number;
  fps: number; p50ms: number; p95ms: number;
  renderMs?: { p50: number; p95: number };
  frames: number; downgrades: number;
  /** dynamic resolution scale engaged (1 = full) */
  resScale: number;
  stills: boolean;
  act: string; u: number; scene: 'room' | 'world';
  sun: { el: number; az: number };
  cam: [number, number, number]; tgt: [number, number, number];
}

export interface JourneyHandle {
  stats(): JourneyStats;
  dispose(): void;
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
    /** the streamed world chunk failed — the page swaps to the
        still-frames DOM fallback (§8) */
    onWorldFail?: () => void;
  },
): Promise<JourneyHandle> {

  const reduced = !!opts.reduced;
  // §8 — the still-frames path: reduced motion or an explicit probe
  // flag quantizes the timeline to five stops and crossfades
  const stills = reduced || q('stills') === '1';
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

  // ── world — streamed while Act 1 renders (§7 per-act streaming).
  //    The module + the Act-3 arrival set load in parallel with the
  //    room; terrain + heroes join when the deep fetch lands. ──
  const hide = (q('hide') ?? '').split(',');
  const only = (q('only') ?? '').split(',');
  let world: JourneyWorld | null = null;
  let worldFailed = false;
  const worldP = import('./world')
    .then((m) => m.createWorld(T, renderer, budget, tier, { hide, only, noenv: !!q('noenv') }))
    .then((w) => { world = w; })
    .catch(() => { worldFailed = true; });

  // ── room scene — Act 1/2a ──
  const room: RoomHandle = createRoom(T);

  // ── post — bokeh (Act 1) + bloom + final pass with fade/vignette ──
  const post: JourneyPost = await createJourneyPost(T, renderer, room.scene, camera, budget);
  if (q('nobloom')) post.setBloom(false);
  const noPost = !!q('nopost');
  // DoF headroom: the depth pre-pass renders at half res — the
  // gather still runs at full res so the look doesn't soften
  const dofScale = qf('dofscale', 0.5);
  post.setDofScale(dofScale);
  const noDof = !!q('nodof') || tier === 'low';

  // ── camera path — aspect picks the authored path ──
  let pathCam = new PathCam('land');
  let aspect: 'land' | 'port' = 'land';
  const pickPath = () => {
    const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
    aspect = w / h < 0.9 ? 'port' : 'land';
    pathCam = new PathCam(aspect);
  };
  pickPath();

  // dynamic resolution scale — rolls down when the frame rate sags
  // under target, recovers when there's headroom (§7 measurement)
  let resScale = 1;
  const applyRes = () => {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, budget.dprCap) * resScale);
    const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
    renderer.setSize(w, h, false);
    post.resize(w, h);
  };
  const resize = () => {
    applyRes();
    const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    pickPath();
  };
  resize();
  window.addEventListener('resize', resize);

  // ── copy windows (schedule + hero captions + proof line) ──
  const windows: CopyWindow[] = copyWindows(proofOn);

  // visor rim rides the camera during the put-on — the camera must
  // live in the room scene for the rim to render
  room.visor.rim.visible = true;
  camera.add(room.visor.rim);
  room.scene.add(camera);

  // ── still-frame crossfade — a 2D snapshot of the outgoing still
  //    fades out over the incoming one (a real blend, not a cut) ──
  let shotCv: HTMLCanvasElement | null = null;
  if (stills) {
    shotCv = document.createElement('canvas');
    shotCv.className = 'journey-stillshot';
    shotCv.setAttribute('aria-hidden', 'true');
    canvas.parentElement?.appendChild(shotCv);
    shotCv.style.transition = 'opacity 480ms ease';
    shotCv.style.opacity = '0';
  }
  let stopIdx = -1, fadeFrames = 45;   // the first still renders, then idles
  let failNotified = false;

  // ── state ──
  const pos = new T.Vector3(), tgt = new T.Vector3();
  const posSm = new T.Vector3(), aimSm = new T.Vector3();
  let init = false;
  const auto = !!q('auto');                    // ?auto=1 — self-playing timeline for probes
  const freeze = q('freeze') === '1';
  const bench = q('bench') === '1';
  let u = qf('seek', 0), t = 0, last = performance.now(), dead = false, raf = 0;
  if (stills) { stopIdx = Math.min(STILL_STOPS.length - 1, Math.max(0, Math.round(u * (STILL_STOPS.length - 1)))); u = STILL_STOPS[stopIdx]!; }
  // post starts on the room scene; the swap lands when the streamed
  // world is ready (u ≥ swapU holds the black until then)
  let inWorld = false;
  let draws = 0, tris = 0, downgrades = 0, belowMs = 0, degraded = false;
  let effectiveTier: Tier = tier;
  const dts: number[] = [], renderMs: number[] = [];
  let lastAct = '';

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
      if (!r || !world) return;               // no build — honest, shows nothing
      proofMs = r.ms;
      if (proofGroup) world.scene.remove(proofGroup);
      proofGroup = r.group;
      proofGroup.position.set(-4, 0.02, -2.5);
      world.scene.add(proofGroup);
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

    // timeline — scroll progress (page-side) or the auto player;
    // the stills path quantizes it to the five act stops
    const rawTarget = auto ? Math.min(1, (t / 80)) : opts.getProgress();
    let target = rawTarget;
    if (stills) {
      const idx = Math.min(STILL_STOPS.length - 1, Math.max(0, Math.round(rawTarget * (STILL_STOPS.length - 1))));
      if (idx !== stopIdx) {
        // snapshot the presented still into the overlay, then jump
        if (shotCv && canvas.width > 0) {
          shotCv.width = canvas.width; shotCv.height = canvas.height;
          const g = shotCv.getContext('2d');
          if (g) {
            if (noPost) renderer.render(inWorld && world ? world.scene : room.scene, camera); else post.render();
            g.drawImage(canvas, 0, 0);
            shotCv.style.opacity = '1';
            void shotCv.offsetHeight;                 // flush so the transition runs
            shotCv.style.opacity = '0';
            fadeFrames = 32;
          }
        }
        stopIdx = idx;
        u = STILL_STOPS[idx]!;
        init = false;                                // snap pose — no flight
      }
      target = STILL_STOPS[stopIdx]!;
    }
    // critically-damped approach — scrub feels direct, motion has no jerk
    u += (target - u) * (stills ? 1 : 1 - Math.exp(-dt / 0.14));
    u = Math.min(1, Math.max(0, u));

    // scene swap inside the black — held until the world chunk lands
    const wantWorld = u >= pathCam.swapU;
    if (wantWorld && world && !inWorld) {
      inWorld = true;
      post.setScene(world.scene);
      init = false;                            // re-snap smoothing across the cut
    } else if (!wantWorld && inWorld) {
      inWorld = false;
      post.setScene(room.scene);
      init = false;
    }
    const worldBlocked = wantWorld && !world && !worldFailed;   // world still streaming — hold black
    if (worldFailed && !failNotified) { failNotified = true; opts.onWorldFail?.(); }

    // camera — path sample, then position + angular velocity caps
    const fov = pathCam.sample(u, pos, tgt);
    if (!init) { posSm.copy(pos); aimSm.copy(tgt); init = true; }
    const kp = stills ? 1 : 1 - Math.exp(-dt / 0.16);
    const ka = stills ? 1 : 1 - Math.exp(-dt / 0.32);
    posSm.lerp(pos, kp);
    aimSm.lerp(tgt, ka);
    camera.position.copy(posSm);
    camera.lookAt(aimSm);
    camera.fov += (fov - camera.fov) * (stills ? 1 : 0.3);
    camera.updateProjectionMatrix();
    // the camera is parented to room.scene (for the visor rim), so
    // the renderer skips its matrix update once we render the world
    // scene — force it or the world renders through the frozen room pose
    camera.updateMatrixWorld();

    // the seal — rim descends, edges vignette, then black
    room.visor.rim.position.set(0, 0.16 - smooth(0.15, 0.225, u) * 0.16, -0.115);
    (room.visor.rim.material as { opacity: number }).opacity = smooth(0.155, 0.21, u);
    const fade = worldBlocked ? 1 :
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
    post.setDof(!noDof && !stills && u < 0.22, camera.position.distanceTo(room.visorPos) + 0.1);

    // overlays — eyelids, the boot, copy windows
    const lids = u < 0.30 ? 0 : smooth(0.30, 0.345, u);
    const boot = u < 0.262 ? 0 : u < 0.325 ? smooth(0.262, 0.278, u) * (1 - smooth(0.31, 0.325, u)) : 0;

    // proof triggers — type-in at 0.855, the edit at 0.905
    if (proof && !proofGroup && !proofBuilding && proofStage === 0 && u >= 0.855) { proofStage = 1; runProof(PROOF_SENTENCES[0]); }
    else if (proof && proofStage === 1 && u >= 0.905) { proofStage = 2; runProof(PROOF_SENTENCES[1]); }
    const typed = !proof ? '' :
      u < 0.905 ? PROOF_SENTENCES[0].slice(0, Math.floor(smooth(0.855, 0.882, u) * PROOF_SENTENCES[0].length))
                : PROOF_SENTENCES[1].slice(0, Math.floor(smooth(0.905, 0.930, u) * PROOF_SENTENCES[1].length));

    const act = actIdFor(u, proofOn);
    if (act !== lastAct) {
      if (lastAct) introEvent('act_exited', { act: lastAct, u });
      introEvent('act_reached', { act, u, stills });
      if (act === 'proof') introEvent('proof_viewed', { act, u });
      lastAct = act;
    }
    // the world recedes for 5b — motion-layer objects leave the
    // yours-act camera cone (I3 §6 composition fix)
    if (world) world.setMotionFade(smooth(0.865, 0.93, u));

    const cw = copyWindowFor(u, windows);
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
      act,
      yours: u >= (proofOn ? 0.93 : 0.87),
      proof: { typing: typed, building: proofBuilding, ms: proofMs },
      u,
    });

    // ── the world's motion layers (§2 Act 4: ≥4 always) ──
    // 1) cloud drift — inside clouds.update; 2) the light shift — the
    //    climbing sun; 3) vehicle/traveler lights — the motorcycle +
    //    lift chairs; 4) the mechanism turning.
    if (!freeze && world) world.update(t, dt, u, camera, renderer);
    if (world) world.aerial.u.cam.value.copy(camera.position);

    // stills idles between stops — no reason to burn GPU on a frame
    // that doesn't change; render only while transitioning
    const stillIdle = stills && fadeFrames <= 0;
    if (!stillIdle) {
      if (fadeFrames > 0) fadeFrames--;
      renderer.info.reset();
      const r0 = bench ? performance.now() : 0;
      if (noPost) renderer.render(inWorld && world ? world.scene : room.scene, camera); else post.render();
      if (bench) { renderer.getContext().finish(); renderMs.push(performance.now() - r0); if (renderMs.length > 240) renderMs.shift(); }
      draws = renderer.info.render.calls;
      tris = renderer.info.render.triangles;
      (window as unknown as { __PERF?: { draws?: (n: number) => void; act?: (n: string) => void } }).__PERF?.draws?.(draws);
    }

    // ── perf: dynamic resolution + the one-shot tier downgrade ──
    if (dts.length > 40) {
      const span = dts[dts.length - 1]! - dts[0]!;
      const fps = (dts.length - 1) / Math.max(0.001, span / 1000);
      // dynamic resolution — recovers upward, sags down; cheap headroom
      if (!stills) {
        if (fps < budget.targetFps * 0.88 && resScale > 0.55) {
          resScale = Math.max(0.55, resScale * 0.94); applyRes();
        } else if (fps > budget.targetFps * 1.08 && resScale < 1) {
          resScale = Math.min(1, resScale * 1.04); applyRes();
        }
      }
      // the §7 downgrade — 2 s under target → drop a tier, once, recorded
      if (!degraded && tier !== 'low' && !q('tier')) {
        if (fps < budget.targetFps * 0.55) belowMs += dt * 1000; else belowMs = Math.max(0, belowMs - dt * 500);
        if (belowMs > 2000) {
          degraded = true; downgrades++;
          effectiveTier = tier === 'high' ? 'medium' : 'low';
          const nb = BUDGET[effectiveTier];
          post.setBloom(nb.bloom);
          resScale = Math.min(resScale, nb.dprCap / Math.max(0.01, budget.dprCap));
          if (effectiveTier === 'low') post.setDof(false);
          applyRes();
          introEvent('tier_downgrade', { from: tier, to: effectiveTier, fps: Math.round(fps) });
        }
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
      tier, effectiveTier, reason: report.reason, gpu: report.gpu,
      drawCalls: draws, triangles: tris, frames: n,
      fps: Math.round(fps * 10) / 10, p50ms: Math.round(p(0.5) * 100) / 100,
      p95ms: Math.round(p(0.95) * 100) / 100,
      ...(bench ? { renderMs: { p50: pr(0.5), p95: pr(0.95) } } : {}),
      downgrades, resScale: Math.round(resScale * 100) / 100, stills,
      act: actIdFor(u, proofOn), u: Math.round(u * 1000) / 1000,
      scene: inWorld ? 'world' : 'room',
      sun: world ? { ...world.sky.sun } : { el: 0, az: 0 },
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
      shotCv?.remove();
      post.dispose(); room.dispose();
      if (world) world.dispose();
      else void worldP.then(() => world?.dispose()); // late-arriving chunk disposes itself
      if (worldFailed) { /* nothing to dispose */ }
      renderer.dispose();
    },
  };
}
