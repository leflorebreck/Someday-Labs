// PREVIEW CONTROLLER — one camera, one city, no cuts. State
// machine over a single PerspectiveCamera:
//
//   arrive   the intro's final frame, held ~2.6 s, then a glide in
//   walk     first-person WASD + drag-look; click glides to what
//            you clicked (a place, a door, the ground underfoot)
//   glide    an eased pos+aim transition; never a load
//   door     a glide chain through a doorway, the slab swinging
//   drift    lean-back: the camera rides a slow loop and Moments
//            come to it; scroll/arrows advance
//   tree     the family-tree walk — pedestal to pedestal
//   unveil   the veil's lift + camera arc, then the naming card
//   program  ?program — the unveiling hour: five cloths, five lifts,
//            five flights to New Today, the camera in a seat
//   live     the scripted premiere — the environment counts down
//   making   your studio — the universal input, a live materialize,
//            one refinement, then the unveiling carries what you made
//
// DOM plates are positioned here each frame from world anchors —
// the React layer renders them once and never re-renders for
// camera motion.

import type * as THREE_NS from 'three';
import { createStage, loop, anchor as project, smooth, reducedMotion, type T } from './gl';
import { buildWorld, type City, type AnchorCtx } from './world';
import { PLACES, CLUSTERS, TREE, TREE_POS, MOMENTS, DRIFT_PATH, PROGRAM, type PlaceId, type Anchor } from './map';
import { createSoundscape } from './audio';

export type MakingPhase = 'empty' | 'building' | 'refine' | 'ready' | 'done';

export interface Ui {
  place(p: PlaceId): void;
  toast(msg: string): void;
  moment(m: { name: string; by: string; line: string } | null, idx: number, total: number): void;
  unveilCard(show: boolean): void;
  cabinPhase(p: 'build' | 'refine' | 'unveil' | 'done'): void;
  makingPhase(p: MakingPhase): void;
  liveChip(on: boolean): void;
  hint(): void;
  stepIn(show: boolean): void;
  ready(): void;
}

export interface Stats {
  place: string; mode: string;
  fps: number; calls: number; tris: number;
  ttff: number; gpu: string;
}

export interface Controller {
  go(p: PlaceId): void;
  /** the studio's materialize — the utterance lands, pieces assemble */
  make(): void;
  /** "make the window bigger" — the refinement lands live */
  refine(): void;
  /** carry what you made to the unveiling */
  makeUnveil(): void;
  enterDrift(): void;
  exitDrift(): void;
  driftStep(dir: number): void;
  driftInside(): void;
  act(a: 'laugh' | 'remix' | 'send' | 'use-sound' | 'primary' | 'notyet' | 'confirm-unveil' | 'tree-next'): void;
  toggleMute(): void;
  stepIn(): void;
  stats(): Stats;
  dispose(): void;
}

type Mode = 'arrive' | 'walk' | 'glide' | 'door' | 'drift' | 'tree' | 'unveil' | 'live' | 'program';

const ease = (s: number) => s < 0.5 ? 4 * s * s * s : 1 - Math.pow(-2 * s + 2, 3) / 2;
const EYE = 1.62;

// closed Catmull-Rom over vec3 keys
function loopPoint(keys: [number, number, number][], u: number, out: THREE_NS.Vector3) {
  const n = keys.length;
  const f = ((u % 1) + 1) % 1 * n;
  const i = Math.floor(f) % n, s = f - Math.floor(f);
  const s2 = s * s, s3 = s2 * s;
  const w = (k: number) => keys[((i + k) % n + n) % n]!;
  const p0 = w(-1), p1 = w(0), p2 = w(1), p3 = w(2);
  for (let c = 0; c < 3; c++) {
    const m1 = (p2[c]! - p0[c]!) * 0.5, m2 = (p3[c]! - p1[c]!) * 0.5;
    out.setComponent(c, (2 * s3 - 3 * s2 + 1) * p1[c]! + (s3 - 2 * s2 + s) * m1 + (-2 * s3 + 3 * s2) * p2[c]! + (s3 - s2) * m2);
  }
}

export async function createController(
  T: T,
  canvas: HTMLCanvasElement,
  rootEl: HTMLElement,
  ui: Ui,
): Promise<Controller | null> {
  const stage = createStage(T, canvas, 50);
  if (!stage) return null;
  const { camera, renderer } = stage;
  const rm = reducedMotion();
  // ?program — the unveiling hour: five creations back to back
  const program = /program/.test(location.search);
  const sfx = createSoundscape();
  const city: City = buildWorld(T, renderer);
  const scene = city.scene;              // the city's own scene — its sky/env/fog apply
  camera.fov = PLACES.arrival.anchor.fov ?? 50;
  camera.updateProjectionMatrix();

  // ── state ──
  let mode: Mode = 'arrive';
  let place: PlaceId = 'arrival';
  let cluster = -1;
  let unveilPhase: 'idle' | 'arc' | 'card' | 'send' | 'done' = 'idle';
  let cabinPhase: 'build' | 'refine' | 'unveil' | 'done' = 'build';
  let makingPhase: MakingPhase = 'empty';
  let unveilObj: 'vessel' | 'nook' = 'vessel';
  let mkTimer: ReturnType<typeof setTimeout> | null = null;
  let liveOn = false, dusk = 0, duskTarget = 0;
  const pos = new T.Vector3(...PLACES.arrival.anchor.pos);
  const aim = new T.Vector3(...PLACES.arrival.anchor.tgt);
  camera.position.copy(pos); camera.lookAt(aim);
  const keys = new Set<string>();
  let yaw = 0, pitch = 0;
  const syncYawPitch = () => {
    const d = new T.Vector3(); camera.getWorldDirection(d);
    yaw = Math.atan2(-d.x, -d.z);
    pitch = Math.asin(Math.max(-1, Math.min(1, d.y)));
  };
  syncYawPitch();

  // glide
  interface Leg { pos: THREE_NS.Vector3; tgt: THREE_NS.Vector3; fov: number; cb?: () => void }
  let legs: Leg[] = [], legFrom: Leg | null = null, legT = 0, legDur = 1, after: (() => void) | null = null;
  const leg = (a: Anchor, cb?: () => void): Leg => ({ pos: new T.Vector3(...a.pos), tgt: new T.Vector3(...a.tgt), fov: a.fov ?? 50, cb });
  const curLeg = (): Leg => ({ pos: camera.position.clone(), tgt: aim.clone(), fov: camera.fov });

  const startLegs = (ls: Leg[], then: (() => void) | null, as: Mode = 'glide') => {
    if (rm) {
      // reduced motion — cut to the last leg, fire callbacks in order
      for (const l of ls) { camera.position.copy(l.pos); aim.copy(l.tgt); camera.fov = l.fov; camera.updateProjectionMatrix(); l.cb?.(); }
      camera.lookAt(aim); syncYawPitch(); then?.(); return;
    }
    legs = ls; legFrom = curLeg(); legT = 0;
    legDur = Math.min(4.2, Math.max(1.4, legs[0]!.pos.distanceTo(camera.position) / 9));
    after = then; mode = as;
  };
  const go = (a: Anchor, then?: () => void) => startLegs([leg(a)], then ?? null);

  // drift
  let driftI = -1, driftU = 0, driftUTarget = 0;
  const driftPos = DRIFT_PATH.map((w) => w.pos) as [number, number, number][];
  const driftTgt = DRIFT_PATH.map((w) => w.tgt) as [number, number, number][];

  // tree walk
  let treeI = -1;

  // live premiere clock
  let liveT = 0, liveBeat = 0;

  // unveil clock
  let unveilT = 0;
  // the crowd gathers for the unveiling — ramps 0→1 during the arc
  let unveilGather = 0, unveilGatherTarget = 0;
  // applause fired as the veil clears — once per unveiling
  let unveiled = false;

  // the program — five lifts back to back. progI is the pedestal on
  // deck; the phase machine runs whether or not you're in the seat
  let progPhase: 'idle' | 'run' | 'done' = 'idle';
  let progI = -1, progT = 0, progLanded = 0;
  let progStep: 'hold' | 'lift' | 'reveal' | 'fly' = 'hold';
  let progTimer: ReturnType<typeof setTimeout> | null = null;
  const seatPos = new T.Vector3(), seatAim = new T.Vector3();

  // arrive clock
  let arriveT = 0;
  let stepped = false;

  // walk hint once
  let hinted = false;

  const toasts = (m: string) => ui.toast(m);

  const setPlace = (p: PlaceId) => { place = p; ui.place(p); };

  // ── anchors → DOM plates ──
  const plates = new Map<string, HTMLElement>();
  rootEl.querySelectorAll<HTMLElement>('[data-a]').forEach((el) => plates.set(el.dataset.a!, el));
  const ctxOf = (): AnchorCtx => ({
    place, cluster, unveil: unveilPhase, live: liveOn,
    made: unveilObj === 'nook',
    prog: !program ? 'off' : progPhase === 'run' ? 'run' : progPhase === 'done' ? 'done' : 'idle',
    progLanded,
  });
  const platesVisible = () => mode === 'walk' || mode === 'glide' || mode === 'door' || mode === 'tree' || mode === 'arrive';

  const placeAnchors = () => {
    const ctx = ctxOf();
    for (const a of city.anchors) {
      const el = plates.get(a.id);
      if (!el) continue;
      if (!platesVisible() || (a.when && !a.when(ctx))) { el.style.opacity = '0'; continue; }
      const d = camera.position.distanceTo(a.p);
      const op = 1 - smooth(a.dist * 0.55, a.dist, d);
      if (op <= 0.01) { el.style.opacity = '0'; continue; }
      const s = project(a.p, camera, canvas);
      el.style.opacity = s.behind ? '0' : String(op);
      el.style.transform = `translate(${s.x}px, ${s.y}px) translate(-50%, calc(-100% - 14px))`;
    }
  };

  // ── actions on world hits ──
  const featuredAnchor: Anchor = { pos: [0.7, 1.62, 9.4], tgt: [2.0, 1.2, 6.0], fov: 46 };
  const clusterAnchor = (i: number): Anchor => {
    const [cx, cz] = CLUSTERS[i]!.pos;
    const dir = Math.atan2(camera.position.z - cz, camera.position.x - cx);
    return { pos: [cx + Math.cos(dir) * 6.4, 1.7, cz + Math.sin(dir) * 6.4], tgt: [cx, 1.1, cz], fov: 50 };
  };
  const treeAnchor = (i: number): Anchor => {
    const [x, z] = TREE_POS[i]!;
    const [nx, nz] = TREE_POS[Math.min(i + 1, TREE_POS.length - 1)]!;
    const dx = i < TREE_POS.length - 1 ? x - nx : x - TREE_POS[i - 1]![0];
    const dz = i < TREE_POS.length - 1 ? z - nz : z - TREE_POS[i - 1]![1];
    const l = Math.hypot(dx, dz) || 1;
    return { pos: [x + (dx / l) * 2.6, 1.6, z + (dz / l) * 2.6], tgt: [x, 1.15, z], fov: 46 };
  };

  const startTree = () => {
    cluster = -1; treeI = 0;
    setPlace('tree');
    go(treeAnchor(0));
    toasts('The family tree — walk it forward with →');
  };
  const treeNext = (d: number) => {
    if (place !== 'tree') return;
    const n = treeI + d;
    if (n < 0) { treeI = -1; go(PLACES.now.anchor, () => setPlace('now')); return; }
    if (n >= TREE.length) { toasts('The newest — it is still growing.'); return; }
    treeI = n; go(treeAnchor(n));
  };

  const doorSeq = (id: string) => {
    sfx.ensure();
    if (id === 'mine') {
      // it's yours — it opens. past the shared garden, the room that waits.
      doorsState.set('mine', 1);
      startLegs([
        leg({ pos: [40.9, 1.7, 16], tgt: [43.5, 1.6, 16], fov: 50 }),
        leg({ pos: [44.9, 1.7, 16], tgt: [56, 1.5, 17], fov: 50 }, () => { city.openDoor('mine', 1); sfx.chime(); }),
        leg({ pos: [66, 1.7, 17.5], tgt: [66, 1.5, 31], fov: 50 }),
        leg({ pos: [66, 1.7, 31.8], tgt: [57.8, 1.4, 34.8], fov: 50 }),
        leg({ pos: [57.8, 1.66, 35.8], tgt: [54, 1.15, 43.5], fov: 52 }),
        leg(PLACES.making.anchor),
      ], () => {
        mode = 'walk'; setPlace('making'); ui.makingPhase(makingPhase);
        if (makingPhase === 'empty') toasts('Your studio — quiet, warm. It has been waiting.');
      }, 'door');
      return;
    }
    if (id === 'cabin') {
      doorsState.set('cabin', 1);
      startLegs([
        leg({ pos: [40.9, 1.7, 8], tgt: [44, 1.7, 8], fov: 50 }),
        leg({ pos: [44.6, 1.7, 8], tgt: [52, 1.6, 8], fov: 50 }, () => { city.openDoor('cabin', 1); sfx.chime(); }),
        leg(PLACES.cabin.anchor),
      ], () => { mode = 'walk'; setPlace('cabin'); ui.cabinPhase(cabinPhase); }, 'door');
      return;
    }
    if (id === 'org') {
      doorsState.set('org', 1);
      startLegs([
        leg({ pos: [40.9, 1.7, -8], tgt: [44, 1.7, -8], fov: 50 }),
        leg({ pos: [44.8, 1.7, -8], tgt: [52, 1.4, -9], fov: 50 }, () => { city.openDoor('org', 1); sfx.chime(); }),
        leg(PLACES.org.anchor),
      ], () => { mode = 'walk'; setPlace('org'); toasts('Atelier North — an organization, mid-morning.'); }, 'door');
      return;
    }
    if (id === 'new') {
      doorsState.set('new', 1);
      startLegs([
        leg({ pos: [40.9, 1.7, 24], tgt: [44, 1.7, 24], fov: 50 }),
        leg({ pos: [44.6, 1.7, 24], tgt: [50, 1.5, 25], fov: 50 }, () => sfx.chime()),
        leg(PLACES.lot.anchor),
      ], () => { mode = 'walk'; setPlace('lot'); toasts('A new space begins here — the string is already up.'); }, 'door');
      return;
    }
  };

  const startUnveil = () => {
    if (unveilPhase !== 'idle') return;
    sfx.ensure();
    unveilPhase = 'arc'; unveilT = 0; unveiled = false;
    unveilGatherTarget = 1;          // the crowd gathers first
    setPlace('unveil');
    startLegs([
      leg({ pos: [1.2, 2.5, 13.2], tgt: [0, 1.3, 1.2], fov: 54 }),
      leg({ pos: [8.0, 2.7, 6.4], tgt: [0, 1.35, 2.2], fov: 48 }),
      leg({ pos: [0.9, 2.05, 8.4], tgt: [0, 1.45, 2.4], fov: 46 }),
    ], () => {
      if (rm) {
        // reduced motion — the moment lands at once: gathered, lifted,
        // applauded, and the naming card
        unveilGather = 1; city.setVeil(1);
        city.crowdPulse('applause'); sfx.applause(0.9);
        unveilPhase = 'card'; ui.unveilCard(true);
      }
    }, 'unveil');
  };
  const confirmUnveil = () => {
    if (unveilPhase !== 'card') return;
    ui.unveilCard(false);
    unveilPhase = 'send'; unveilT = 0;
    startLegs([
      leg({ pos: [7, 3.8, 13.5], tgt: [0, 2, 0], fov: 52 }),
      leg({ pos: [-9, 5.2, -12], tgt: [-22, 1.8, -33], fov: 52 }),
      leg(PLACES.newtoday.anchor),
    ], () => {
      if (rm) city.setFlight(1);
      setPlace('newtoday'); unveilPhase = 'done'; cabinPhase = 'done';
      unveilGatherTarget = 0;
      sfx.applause(0.9); city.crowdPulse('applause');
      toasts(unveilObj === 'nook' ? 'Your nook — unveiled, landed in New Today.' : 'Unveiled — it landed in New Today.');
      mode = 'walk';
    });
  };
  const notYet = () => {
    if (unveilPhase !== 'card') return;
    ui.unveilCard(false);
    unveilPhase = 'idle';
    unveilGatherTarget = 0;
    city.setVeil(0); // eased down in update
    mode = 'glide';
    go(PLACES.center.anchor, () => { mode = 'walk'; setPlace('center'); });
    toasts('Not yet — it waits under the cloth.');
  };

  // the seat — a vantage that frames the dais, the five cloths, and
  // the gathered ring. You can walk out of it any time; the program
  // plays on without you.
  const SEAT: Anchor = { pos: [-1.0, 2.4, 12.2], tgt: [0, 1.45, 0.6], fov: 50 };
  const takeSeat = (then: (() => void) | null) => {
    const seat = leg(SEAT);
    seatPos.copy(seat.pos); seatAim.copy(seat.tgt);
    startLegs([leg({ pos: [0.2, 2.6, 13.8], tgt: [0, 1.3, 1.4], fov: 54 }), seat], then, 'program');
  };
  const startProgram = () => {
    if (!program || progPhase !== 'idle') return;
    sfx.ensure(); sfx.ambience();
    progPhase = 'run';
    unveilGatherTarget = 1.04;       // the ring leans in and holds
    setPlace('unveil');
    takeSeat(() => { progI = 0; progStep = 'hold'; progT = 0; });
    toasts('The unveiling hour — five creations, one stage.');
  };

  const startLive = () => {
    if (liveOn) return;
    sfx.ensure();
    liveOn = true; liveT = 0; liveBeat = 0; duskTarget = 1;
    setPlace('live'); ui.liveChip(true);
    go(PLACES.live.anchor, () => { mode = 'live'; });
    toasts('The light is changing — something is about to begin.');
  };
  const endLive = () => {
    liveOn = false; duskTarget = 0; ui.liveChip(false);
    if (mode === 'live') mode = 'walk';
    if (place === 'live') setPlace('center');
    toasts('The premiere ends — the city keeps it.');
  };

  const enterDrift = () => {
    sfx.ensure(); sfx.ambience();
    driftI = 0; driftU = 0; driftUTarget = 0;
    setPlace('drift');
    ui.moment(MOMENTS[0]!, 0, MOMENTS.length);
    // climb to the loop first, then ride it — continuous, not a cut
    startLegs([leg({ pos: DRIFT_PATH[0]!.pos, tgt: DRIFT_PATH[0]!.tgt, fov: 55 })],
      () => { mode = 'drift'; });
    toasts('Lean back — Moments come to you. Scroll or → to drift on.');
  };
  const exitDrift = () => {
    ui.moment(null, 0, 0); driftI = -1;
    go(PLACES.center.anchor, () => { mode = 'walk'; setPlace('center'); });
  };
  const driftStep = (d: number) => {
    if (mode !== 'drift') return;
    const n = driftI + d;
    if (n >= MOMENTS.length) { exitDrift(); return; }
    if (n < 0) return;
    driftI = n;
    ui.moment(MOMENTS[n]!, n, MOMENTS.length);
    if (d > 0) sfx.chime();
  };

  const onHit = (id: string, point?: THREE_NS.Vector3) => {
    if (mode !== 'walk' && mode !== 'glide' && mode !== 'door' && mode !== 'program') return;
    if (id === 'walk' && point) {
      // click-to-glide across the ground
      const dir = new T.Vector3(); camera.getWorldDirection(dir); dir.y = 0; dir.normalize();
      const p = point.clone(); p.y = EYE; p.addScaledVector(dir, -1.2);
      if (p.length() > 96) p.setLength(96);
      go({ pos: [p.x, p.y, p.z], tgt: [p.x + dir.x * 4, EYE - 0.1, p.z + dir.z * 4], fov: camera.fov });
      return;
    }
    const [kind, arg] = id.split(':') as [string, string];
    if (kind === 'progview') {
      // a program creation — landed ones let you step up close
      const i = +arg;
      if (progPhase === 'idle') { startProgram(); return; }
      if (i < progLanded) {
        const p = PROGRAM[i]!;
        const nook = i === 0 && unveilObj === 'nook';
        const sx = -25 + [-3.4, -1.7, 0, 1.7, 3.4][i]!;
        go({ pos: [sx + 0.9, 1.65, -35.05 + 2.3], tgt: [sx, 1.3, -35.05], fov: 46 });
        toasts(nook ? 'the reading nook — yours, first on the bill' : `${p.name} — by ${p.by} · ${p.line}`);
      } else {
        toasts(progPhase === 'run' ? 'Still under cloth — its turn is coming.' : 'The hour is over.');
      }
      return;
    }
    if (kind === 'go' || kind === 'view' || kind === 'cluster' || kind === 'door' || kind === 'act') sfx.ensure();
    switch (`${kind}:${arg}`) {
      case 'go:now': setPlace('now'); go(PLACES.now.anchor); break;
      case 'go:newtoday': setPlace('newtoday'); go(PLACES.newtoday.anchor); break;
      case 'view:featured': go(featuredAnchor); break;
      case 'cluster:0': case 'cluster:1': case 'cluster:2': {
        const i = +arg; cluster = i;
        setPlace('nowInside'); go(clusterAnchor(i));
        toasts(`${CLUSTERS[i]!.name} — ${CLUSTERS[i]!.stage}. Its Moments are around you.`);
        break;
      }
      case 'act:tree': startTree(); break;
      case 'act:live': startLive(); break;
      case 'act:use-sound':
        sfx.chime(); toasts('The kettle whistle is yours — it will be waiting when you make.');
        break;
      case 'act:unveil':
        if (program) {
          if (progPhase === 'idle') startProgram();
          else toasts(progPhase === 'run'
            ? 'The program is underway — stay, or walk on.'
            : 'The hour is over — five are new today.');
        } else startUnveil();
        break;
      case 'act:otd': toasts('On this day, one year ago — someone remixed it for the first time.'); break;
      case 'door:cabin': doorSeq('cabin'); break;
      case 'door:org': doorSeq('org'); break;
      case 'door:mine': doorSeq('mine'); break;
      case 'door:new': doorSeq('new'); break;
    }
  };

  // ── input ──
  const raycaster = new T.Raycaster();
  const ndc = new T.Vector2();
  let downAt = 0, downX = 0, downY = 0, dragging = false;
  const onDown = (e: PointerEvent) => {
    if ((e.target as HTMLElement).closest('button, input, a, [data-ui]')) return;
    sfx.ensure(); sfx.ambience();
    downAt = performance.now(); downX = e.clientX; downY = e.clientY; dragging = false;
  };
  const onMove = (e: PointerEvent) => {
    if (downAt === 0) return;
    const dx = e.clientX - downX, dy = e.clientY - downY;
    if (!dragging && Math.hypot(dx, dy) > 6) dragging = true;
    if (dragging && (mode === 'walk' || mode === 'arrive' || mode === 'tree')) {
      yaw -= e.movementX * 0.0032;
      pitch -= e.movementY * 0.0032;
      pitch = Math.max(-1.35, Math.min(1.35, pitch));
      const cp = Math.cos(pitch);
      aim.set(
        camera.position.x - Math.sin(yaw) * cp,
        camera.position.y + Math.sin(pitch),
        camera.position.z - Math.cos(yaw) * cp,
      );
      camera.lookAt(aim);
    }
  };
  const onUp = (e: PointerEvent) => {
    const wasDown = downAt; downAt = 0;
    if (dragging || !wasDown) { dragging = false; return; }
    if (performance.now() - wasDown > 400) { dragging = false; return; }
    // click — raycast for a glide
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hitsAll = raycaster.intersectObjects(city.hits, true);
    for (const h of hitsAll) {
      let o: THREE_NS.Object3D | null = h.object;
      while (o && !o.userData.hit) o = o.parent;
      if (!o) continue;
      const id = o.userData.hit as string;
      onHit(id, h.point);
      return;
    }
  };
  const onWheel = (e: WheelEvent) => {
    if (mode === 'drift') { e.preventDefault(); driftStep(e.deltaY > 0 ? 1 : -1); }
  };
  const onKey = (e: KeyboardEvent) => {
    const el = e.target as HTMLElement | null;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
    sfx.ensure();
    const k = e.key.toLowerCase();
    if (k === 'escape') {
      if (mode === 'drift') { exitDrift(); return; }
      if (mode === 'live' || liveOn) { endLive(); go(PLACES.center.anchor, () => { mode = 'walk'; setPlace('center'); }); return; }
      if (place === 'tree') { treeNext(-99); return; }
      if (unveilPhase === 'card') { notYet(); return; }
      if (place === 'unveil') {
        if (unveilPhase === 'send') return;            // let the flight land
        if (unveilPhase === 'arc') { unveilPhase = 'idle'; unveilGatherTarget = 0; city.setVeil(0); }
        go(PLACES.center.anchor, () => { mode = 'walk'; setPlace('center'); });
        return;
      }
      if (place === 'nowInside' || place === 'newtoday' || place === 'org' || place === 'lot' || place === 'mineDoor' || place === 'cabin' || place === 'making') {
        go(place === 'cabin' || place === 'org' || place === 'lot' || place === 'mineDoor' || place === 'making' ? PLACES.hood.anchor : PLACES.now.anchor,
          () => { mode = 'walk'; setPlace(place === 'nowInside' ? 'now' : place === 'newtoday' ? 'newtoday' : 'hood'); });
        return;
      }
      return;
    }
    // seated for the program — stand up and keep walking; the bill
    // plays on without you
    if (mode === 'program' && !legs.length
      && (k === 'w' || k === 'a' || k === 's' || k === 'd'
        || k === 'arrowup' || k === 'arrowdown' || k === 'arrowleft' || k === 'arrowright')) {
      mode = 'walk'; syncYawPitch();
      if (place === 'unveil') setPlace('center');
      keys.add(k);
      return;
    }
    if (mode === 'drift' && (k === 'arrowright' || k === 'arrowdown' || k === ' ')) { e.preventDefault(); driftStep(1); return; }
    if (mode === 'drift' && (k === 'arrowleft' || k === 'arrowup')) { e.preventDefault(); driftStep(-1); return; }
    if (place === 'tree' && (k === 'arrowright' || k === 'arrowdown')) { e.preventDefault(); treeNext(1); return; }
    if (place === 'tree' && (k === 'arrowleft' || k === 'arrowup')) { e.preventDefault(); treeNext(-1); return; }
    if (/^[1-9]$/.test(k) || k === '0') {
      const order = (Object.keys(PLACES) as PlaceId[]).filter((p) => PLACES[p].dot);
      const i = k === '0' ? 9 : +k - 1;
      if (order[i]) ctl.go(order[i]!);
      return;
    }
    keys.add(k === ' ' ? 'space' : k);
  };
  const onKeyUp = (e: KeyboardEvent) => keys.delete(e.key.toLowerCase() === ' ' ? 'space' : e.key.toLowerCase());

  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKeyUp);
  rootEl.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  rootEl.addEventListener('wheel', onWheel, { passive: false });

  // ── frame loop ──
  const t0 = performance.now();
  let ttff = -1;
  const dts: number[] = [];
  // [center-x, halfW, center-z, halfD] — push out along the least-
  // penetration axis; the facade's doorways stay open when swung
  const walkBounds: { x: number; hw: number; z: number; hd: number; gaps?: [string, number, number][] }[] = [
    { x: 43, hw: 0.45, z: 5, hd: 27, gaps: [['org', -8, 1.4], ['cabin', 8, 0.8], ['mine', 16, 0.6], ['new', 24, 0.6]] },
    // your studio — four walls, the doorway stays open
    { x: 46, hw: 0.45, z: 40.2, hd: 6 },
    { x: 62, hw: 0.45, z: 40.2, hd: 6 },
    { x: 54, hw: 8.2, z: 45.9, hd: 0.45 },
    { x: 51.5, hw: 5.5, z: 34.5, hd: 0.45 },
    { x: 60.3, hw: 1.7, z: 34.5, hd: 0.45 },
  ];
  const doorsState = new Map<string, number>();

  const walkStep = (dt: number) => {
    const sp = keys.has('shift') ? 7.5 : 3.4;
    const f = (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0);
    const r = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
    if (!f && !r) return;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const p = camera.position;
    p.x += (fx * f + rx * r) * sp * dt;
    p.z += (fz * f + rz * r) * sp * dt;
    // keep on the island
    const rad = Math.hypot(p.x, p.z);
    if (rad > 98) { p.x *= 98 / rad; p.z *= 98 / rad; }
    // walls — block unless inside an open doorway
    for (const b of walkBounds) {
      const inX = Math.abs(p.x - b.x) < b.hw, inZ = Math.abs(p.z - b.z) < b.hd;
      if (!inX || !inZ) continue;
      const through = b.gaps?.some(([id, gz, gw]) => Math.abs(p.z - gz) < gw && (id === 'new' || city.doorState(id) > 0.4));
      if (through) continue;
      const px = b.hw - Math.abs(p.x - b.x), pz = b.hd - Math.abs(p.z - b.z);
      if (px < pz) p.x = b.x + (p.x > b.x ? b.hw : -b.hw);
      else p.z = b.z + (p.z > b.z ? b.hd : -b.hd);
    }
    p.y = EYE;
    aim.set(p.x - Math.sin(yaw) * Math.cos(pitch), p.y + Math.sin(pitch), p.z - Math.cos(yaw) * Math.cos(pitch));
    camera.lookAt(aim);
  };

  // ── the controller API (built before the loop so callbacks can go()) ──
  const ctl: Controller = {
    go(p) {
      if (p === 'drift') { enterDrift(); return; }
      if (p === 'unveil') {
        // the unveiling lives at the Center now — arrive there, see
        // the veiled thing on the stage, then the arc begins
        if (program) {
          if (progPhase === 'idle') {
            if (place !== 'center' && place !== 'unveil') {
              setPlace('center'); startLegs([leg(PLACES.center.anchor)], () => { mode = 'walk'; startProgram(); });
            } else startProgram();
            return;
          }
          if (progPhase === 'run') {
            // take the seat back — the program plays on regardless
            setPlace('unveil'); takeSeat(null); return;
          }
          // the hour is over — the five rest in New Today
          setPlace('newtoday'); go(PLACES.newtoday.anchor); return;
        }
        if (place !== 'center') { setPlace('center'); startLegs([leg(PLACES.center.anchor)], () => { mode = 'walk'; startUnveil(); }); return; }
        startUnveil(); return;
      }
      if (p === 'live') {
        if (place !== 'center') { setPlace('center'); startLegs([leg(PLACES.center.anchor)], () => { mode = 'walk'; startLive(); }); return; }
        startLive(); return;
      }
      if (p === 'tree') { startTree(); return; }
      if (p === 'cabin') { doorSeq('cabin'); return; }
      if (p === 'making') {
        if (place === 'making' || mode === 'door') return;
        exitDriftIfNeeded();
        if (!stepped) { stepped = true; ui.stepIn(false); sfx.arrival(); }
        doorSeq('mine'); return;
      }
      if (p === 'mineDoor') { doorSeq('mine'); return; }
      if (p === 'org') { doorSeq('org'); return; }
      if (p === 'lot') { doorSeq('new'); return; }
      if (p === 'nowInside') { cluster = 0; setPlace('nowInside'); go(clusterAnchor(0)); return; }
      exitDriftIfNeeded();
      if (!stepped) { stepped = true; ui.stepIn(false); sfx.arrival(); }
      cluster = -1;
      setPlace(p);
      go(PLACES[p].anchor, () => { if (mode === 'glide') mode = 'walk'; });
    },
    make() {
      if (place !== 'making' || makingPhase !== 'empty') return;
      makingPhase = 'building'; ui.makingPhase('building');
      sfx.ensure(); sfx.bloom();
      const dur = city.materialize((i) => sfx.settle(i), rm);
      if (mkTimer) clearTimeout(mkTimer);
      mkTimer = setTimeout(() => {
        makingPhase = 'refine'; ui.makingPhase('refine');
        toasts('It is real — it answered you. One thing to refine?');
      }, rm ? 90 : dur * 1000 + 250);
    },
    refine() {
      if (place !== 'making' || (makingPhase !== 'refine' && makingPhase !== 'ready')) return;
      city.growWindow(); sfx.chime();
      if (makingPhase === 'refine') { makingPhase = 'ready'; ui.makingPhase('ready'); }
      toasts('Bigger — the morning reaches further in.');
    },
    makeUnveil() {
      if (place !== 'making' || makingPhase !== 'ready' || unveilPhase !== 'idle') return;
      if (program && progPhase !== 'idle') { toasts('The hour already played — your nook stays with you.'); return; }
      makingPhase = 'done'; ui.makingPhase('done');
      unveilObj = 'nook'; city.setUnveilObject('nook');
      unveilGatherTarget = program ? 1.04 : 1;   // the crowd is already gathering
      // out of the studio, around the lot, down the street to the
      // plaza — then the ordinary unveiling arc carries what you made
      // (in the program, your creation goes first on the bill)
      startLegs([
        leg({ pos: [57.8, 1.7, 32.9], tgt: [50, 1.5, 30], fov: 50 }),
        leg({ pos: [43.5, 1.9, 32.6], tgt: [38, 1.5, 12], fov: 52 }),
        leg({ pos: [37.5, 2.0, 9.5], tgt: [12, 1.4, 2.5], fov: 52 }),
        leg({ pos: [9.5, 2.2, 6.2], tgt: [0, 1.4, 2.4], fov: 50 }),
      ], () => (program ? startProgram() : startUnveil()), 'door');
      toasts('Time to share it — the city is waiting.');
    },
    enterDrift, exitDrift, driftStep,
    driftInside() {
      if (mode !== 'drift' || driftI < 0) return;
      const inside = MOMENTS[driftI]!.inside;
      ui.moment(null, 0, 0); driftI = -1;
      // continuous motion into the moment's own place
      ctl.go(inside);
    },
    act(a) {
      switch (a) {
        case 'laugh': sfx.laugh(); city.crowdPulse('laugh'); break;
        case 'remix': sfx.chime(); toasts('Remix started — it is yours now.'); break;
        case 'send': sfx.chime(); toasts('Sent to Mom.'); break;
        case 'use-sound': onHit('act:use-sound'); break;
        case 'primary':
          if (cabinPhase === 'build') { cabinPhase = 'refine'; ui.cabinPhase('refine'); sfx.chime(); toasts('The walls stand — now the roof.'); }
          else if (cabinPhase === 'refine') { cabinPhase = 'unveil'; ui.cabinPhase('unveil'); toasts('The roof sits right. It is ready.'); }
          else if (cabinPhase === 'unveil') { if (program) startProgram(); else startUnveil(); }
          break;
        case 'confirm-unveil': confirmUnveil(); break;
        case 'notyet': notYet(); break;
        case 'tree-next': treeNext(1); break;
      }
    },
    toggleMute() { sfx.ensure(); sfx.setMuted(!sfx.muted()); },
    stepIn() {
      if (stepped) return;
      stepped = true;
      sfx.arrival();
      ui.stepIn(false);
      go(PLACES.center.anchor, () => {
        mode = 'walk'; setPlace('center'); if (!hinted) { hinted = true; ui.hint(); }
        // ?program — the hour begins once you've arrived, unless you
        // wander off first (the cloths stay clickable either way)
        if (program) progTimer = setTimeout(() => {
          if (progPhase === 'idle' && mode === 'walk' && place === 'center') startProgram();
        }, rm ? 500 : 2000);
      });
    },
    stats: () => ({ place, mode, fps, calls: draws, tris, ttff, gpu }),
    dispose() {
      if (mkTimer) clearTimeout(mkTimer);
      if (progTimer) clearTimeout(progTimer);
      stop(); stage.dispose(); city.dispose(); sfx.dispose();
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      rootEl.removeEventListener('pointerdown', onDown);
      rootEl.removeEventListener('wheel', onWheel);
    },
  };
  const exitDriftIfNeeded = () => { if (mode === 'drift') { ui.moment(null, 0, 0); driftI = -1; } };

  const gpu = (() => {
    try {
      const gl = renderer.getContext();
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    } catch { return 'unknown'; }
  })();
  let fps = 0, draws = 0, tris = 0;

  const stop = loop((t, dt) => {
    if (ttff < 0) ttff = performance.now() - t0;
    dts.push(t); if (dts.length > 0 && t - dts[0]! > 4) dts.shift();
    fps = dts.length > 1 ? (dts.length - 1) / Math.max(0.001, t - dts[0]!) : 0;

    // dusk ramp — the Live countdown the environment tells
    dusk += (duskTarget - dusk) * Math.min(1, dt * (duskTarget > dusk ? 0.28 : 0.5));
    city.setDusk(dusk);
    // the crowd gathers for Live at dusk — and for the unveiling
    unveilGather += (unveilGatherTarget - unveilGather) * Math.min(1, dt * 1.7);
    city.gather(Math.max(dusk, unveilGather));
    renderer.toneMappingExposure = city.exposure();

    // arrival hold → the seamless glide into the Center
    if (mode === 'arrive') {
      arriveT += dt;
      const hold = rm ? 1.2 : 2.6;
      if (arriveT > hold && !stepped) ctl.stepIn();
      // a held breath — the tiniest sway so the frame is alive
      if (!rm) {
        camera.position.x = pos.x + Math.sin(t * 0.3) * 0.05;
        camera.position.y = pos.y + Math.sin(t * 0.22) * 0.03;
      }
      camera.lookAt(aim);
    }

    // glides + door chains
    if (mode === 'glide' || mode === 'door' || (mode === 'unveil' && legs.length) || (mode === 'program' && legs.length)) {
      legT += dt;
      const s = Math.min(1, legT / legDur);
      const k = ease(s);
      const l0 = legs[0]!;
      camera.position.lerpVectors(legFrom!.pos, l0.pos, k);
      aim.lerpVectors(legFrom!.tgt, l0.tgt, k);
      camera.fov += (l0.fov - camera.fov) * 0.2;
      camera.updateProjectionMatrix();
      camera.lookAt(aim);
      if (s >= 1) {
        l0.cb?.();
        legs.shift(); legFrom = curLeg();
        legT = 0;
        if (legs.length) {
          legDur = Math.min(4.2, Math.max(1.2, legs[0]!.pos.distanceTo(camera.position) / 9));
        } else {
          const done = after; after = null;
          if (mode === 'glide') mode = 'walk';
          syncYawPitch();
          done?.();
        }
      }
    }

    // the veil ride: the crowd gathers first, then the lift follows
    // the camera's own clock; applause as it clears, then the card
    if (mode === 'unveil') {
      unveilT += dt;
      city.setVeil(smooth(3.0, 8.2, unveilT));
      if (!unveiled && unveilT > 7.5) {
        unveiled = true;
        city.crowdPulse('applause'); sfx.applause(0.9);
      }
      if (unveilPhase === 'arc' && !legs.length && unveilT > 9.6) {
        unveilPhase = 'card'; ui.unveilCard(true);
      }
    }
    if (unveilPhase === 'send') {
      unveilT += dt;
      const k = smooth(0.2, 4.4, unveilT);
      city.setFlight(k);
    }

    // THE PROGRAM — hold → lift → reveal → fly, five times through.
    // The world paces it: the key light sleeps between lifts and the
    // gathered ring creeps a step closer; nothing counts down on screen.
    if (progPhase === 'run' && progI >= 0 && progI < PROGRAM.length) {
      progT += dt;
      const i = progI;
      const dHold = rm ? 0.7 : 2.6, dLift = rm ? 0.12 : 4.0, dReveal = rm ? 0.4 : 1.7, dFly = rm ? 0.12 : 4.4;
      if (progStep === 'hold' && progT >= dHold) {
        progStep = 'lift'; progT = 0;
        unveilGatherTarget = 1.0; sfx.bloom();
      } else if (progStep === 'lift') {
        city.setProgVeil(i, smooth(0, dLift, progT));
        if (progT >= dLift) {
          progStep = 'reveal'; progT = 0;
          city.crowdPulse('applause'); sfx.applause(0.85);
          toasts(i === 0 && unveilObj === 'nook' ? '“the reading nook” — yours' : `“${PROGRAM[i]!.name}” — ${PROGRAM[i]!.by}`);
        }
      } else if (progStep === 'reveal' && progT >= dReveal) {
        progStep = 'fly'; progT = 0;
      } else if (progStep === 'fly') {
        city.setProgFlight(i, smooth(0, dFly, progT));
        if (progT >= dFly) {
          progLanded = i + 1; sfx.settle(i);
          progI++; progStep = 'hold'; progT = 0;
          unveilGatherTarget = 1.04;                    // lean back in for the next
          if (progI >= PROGRAM.length) {
            progPhase = 'done'; unveilGatherTarget = 0.55;   // the ring relaxes
            toasts('Five unveiled — all landed in New Today.');
          }
        }
      }
    }

    // the seat — a held vantage over the dais + crowd, breathing slightly
    if (mode === 'program' && !legs.length) {
      if (!rm) {
        camera.position.x = seatPos.x + Math.sin(t * 0.24) * 0.05;
        camera.position.y = seatPos.y + Math.sin(t * 0.19) * 0.03;
        camera.position.z = seatPos.z + Math.sin(t * 0.15) * 0.04;
      }
      aim.lerp(seatAim, Math.min(1, dt * 3));
      camera.lookAt(aim);
    }

    // drift — the camera rides the loop while Moments come to it
    if (mode === 'drift') {
      const span = 1 / DRIFT_PATH.length;
      driftUTarget = Math.max(0, driftI) * span;
      driftU += (driftUTarget - driftU) * Math.min(1, dt * (rm ? 20 : 0.9));
      loopPoint(driftPos, driftU, camera.position);
      loopPoint(driftTgt, driftU, aim);
      camera.lookAt(aim);
      camera.fov += (55 - camera.fov) * 0.05; camera.updateProjectionMatrix();
    }

    // the premiere — applause + laugh beats while dusk holds
    if (liveOn) {
      liveT += dt;
      const beats = [7, 11.5, 16, 20.5];
      if (liveBeat < beats.length && liveT > beats[liveBeat]!) {
        if (liveBeat % 2 === 0) { sfx.applause(1); city.crowdPulse('applause'); }
        else { sfx.laugh(); city.crowdPulse('laugh'); }
        liveBeat++;
      }
      if (liveT > 26) endLive();
    }

    if (mode === 'walk' || mode === 'tree') walkStep(dt);

    city.update(t, dt, camera.position);
    placeAnchors();
    renderer.render(scene, camera);
    draws = renderer.info.render.calls;
    tris = renderer.info.render.triangles;
  });

  // expose for probes
  (window as unknown as { __PREVIEW?: Controller }).__PREVIEW = ctl;
  ui.ready();
  ui.stepIn(true);                     // the invitation is there either way
  return ctl;
}
