// ─────────────────────────────────────────────────────────────
// WORKSPACE — the world is the interface. Full-bleed viewport,
// glass chrome floating over it. All mutations flow through the
// engine's gesture/type path (ops bus for shell-initiated ops).
// ─────────────────────────────────────────────────────────────

import { useEffect, useMemo, useRef, useState } from 'react';
import { ImagineEngine, type Snapshot } from '../state/engine';
import { constructEnabled } from '../state/flags';
import type { SpatialView } from '../space/render';
import type { WorldView } from '../world/view';
import type { WorldObject } from '../core/types';
import { canMove, resizeIntentFor, resizeReadout } from '../core/manipulate';
import { CommandBus } from './bus';
import { diffCaption, diffWorlds } from '../core/ops';
import { encodeShare } from './share';
import { StudioShelf } from './StudioShelf';
import { useRoute } from './route';
import { toast } from './toast';
import { Btn, Chip, Drawer, Slider, Scrubber } from './kit';
import { Dock } from './Dock';
import { AppDock } from './AppDock';
import { routeUniversal } from './input';
import { GroundingPanel } from './GroundingPanel';
import { BusinessPanel } from './BusinessPanel';
import { WorldBar } from './WorldBar';
import { presetById, WORLD_PRESETS } from '../world/presets';
import { defaultSpec } from '../core/worldmodel';
import { interpretWorldCommand } from '../core/commands';
import { ENTER_WORLD_RE, LEAVE_WORLD_RE, ENTER_ROOM_RE, ENTER_ROOM_BLOCK_RE } from './enterPhrases';
import { spaceDraftFromText } from '../core/spaceSpec';
import { settlementSites } from '../world/settlements';
import { naturalHeight } from '../world/terrain';
import { challengeVerdict } from '../core/challenge';
import { transportKind, setPresence, identity } from '../collab/session';
import { driveSpecFromParams } from '../world/drive';
import { effectiveParams } from '../sim/run';
import type { WorldState } from '../core/types';
import { loadIdea } from '../state/ideas';
import { headOf } from '../idea/apply';
import { RealizePanel } from './RealizePanel';
import { quoteFor, money, fmtDate } from '../realize/quote';
import { exportBundle, noteExport, drawingSvg } from '../realize/exports';
import { gltfFromWorld } from '../realize/gltf';
import { loadComfort, saveComfort, COMFORT_PRESET, type ComfortPrefs } from './prefs';
import { ambience } from './ambience';
import { Unveil } from '../share/unveil/Unveil';
import { lineageFor } from '../share/publish';
import { listProjects } from '../state/projects';
import { productSessionStart } from '../state/events';
import { EARTH_LAWS } from '../core/worldmodel';
import * as I from './icons';

const frac = (e: { clientX: number; clientY: number }, el: HTMLElement) => {
  const r = el.getBoundingClientRect();
  return { fx: (e.clientX - r.left) / r.width, fy: (e.clientY - r.top) / r.height };
};

// ── Phase 12 — drive. A placement counts as drivable when its root
//    reads like a vehicle; "drive it" in a generated world takes the
//    wheel instead of running a lap — the drive lands canonical as
//    ONE drive-record commit when you stop. ──
const CAR_NAME_RE = /car|coupe|sedan|roadster|vehicle|automobile|racer|kart|truck|jeep|buggy|pickup|van|atv/i;
const DRIVE_WORLD_RE = /^(?:drive|drive it|drive (?:the |a |my )?.+|take (?:it|the .+|me) for a (?:drive|spin|ride)|go for a (?:drive|spin|ride)|get in(?: the .+)?|take the wheel)\s*[.!]*$/i;
const STOP_DRIVE_RE = /^(?:stop|park|park it|get out|step out|leave (?:the )?(?:car|vehicle)|exit (?:the )?(?:car|vehicle))\s*[.!]*$/i;
function drivableRoot(w: WorldState | null | undefined): string | null {
  if (!w?.placements) return null;
  for (const id of Object.keys(w.placements)) {
    const name = id === w.subjectId ? w.subject : w.objects.find((o) => o.id === id)?.name;
    if (name && CAR_NAME_RE.test(name)) return id;
  }
  return null;
}
function hasVehicle(w: WorldState | null | undefined): boolean {
  if (!w) return false;
  return CAR_NAME_RE.test(w.subject ?? '') || w.objects.some((o) => CAR_NAME_RE.test(o.name ?? ''));
}

const MATS = [
  { id: 'walnut', label: 'Walnut', css: '#6b4a2e' },
  { id: 'brushed steel', label: 'Brushed steel', css: 'linear-gradient(135deg,#aab2bd,#6f7784)' },
  { id: 'polished steel', label: 'Polished steel', css: 'linear-gradient(135deg,#e8edf4,#9aa4b2)' },
  { id: 'matte ceramic', label: 'Matte ceramic', css: '#d8d3c9' },
  { id: 'rubber', label: 'Rubber', css: '#23252c' },
  { id: 'glass', label: 'Glass', css: 'linear-gradient(135deg,rgba(160,200,255,.6),rgba(90,120,160,.25))' },
  { id: 'brass', label: 'Brass', css: 'linear-gradient(135deg,#d8b25c,#8f6f2c)' },
  { id: 'concrete', label: 'Concrete', css: '#8f8f8b' },
];



// the empty stage's one-tap doors — short, evocative, each runs
// the real type() pipeline in place (the retired home gallery's
// whole catalog lives in YOURS now)
const STARTERS = ['a marble run', 'a chair I can knock over', 'a floating city'];

function begin(engine: ImagineEngine, prompt: string) {
  // This exact starter already has a validated local plan. No remote interpretation needed.
  if (constructEnabled() && /^(?:build )?(?:a )?marble run[.!]?$/i.test(prompt.trim())) {
    engine.gesture([{ type: 'imagine', subject: 'marble run', kind: 'object' }], 'marble run', { utterance: prompt });
  } else engine.type(prompt);
}

export function Workspace({ projectId, readOnly }: { projectId?: string; readOnly?: boolean }) {
  const { navigate } = useRoute();
  const engine = useMemo(() => new ImagineEngine(), []);
  const bus = useMemo(() => new CommandBus(engine), [engine]);

  const [snap, setSnap] = useState<Snapshot | null>(null);
  const snapRef = useRef<Snapshot | null>(null);
  snapRef.current = snap;
  const [customTitle, setTitle] = useState('');
  const title = customTitle || snap?.world.subject || snap?.world.generation?.spec?.setting || 'Untitled';
  const nameRef = useRef('');
  nameRef.current = customTitle;
  const [panel, setPanel] = useState<'projects' | 'tools' | null>(null);
  const [search, setSearch] = useState('');
  const [toolbox, setToolbox] = useState(false);
  const initialized = useRef(false);
  const showPanel = (next: 'projects' | 'tools' | null, query = '') => {
    setSearch(query); setPanel(next); setTogether(false); setShareLink(null);
  };
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'err'>('idle');
  const [tool, setTool] = useState<'select' | 'rotate' | 'duplicate' | 'raise' | 'lower' | 'lake' | 'region'>('select');
  const [details, setDetails] = useState(false);
  const [keys, setKeys] = useState(false);
  const [outline, setOutline] = useState(false);
  const [chrome, setChrome] = useState(true);
  const [cmdResult, setCmdResult] = useState<{ text: string; undoable: boolean } | null>(null);
  const sayResult = (text: string, undoable = false, ms = 4200) => { setCmdResult({ text, undoable }); setTimeout(() => setCmdResult(null), ms); };
  const [viewErr, setViewErr] = useState(false);
  const [shareLink, setShareLink] = useState<string | null>(null);
  const [together, setTogether] = useState(false);
  const [realize, setRealize] = useState(false);
  const [be, setBe] = useState(false);               // M6 — inside the world at human scale
  const [driving, setDriving] = useState(false);     // P12 — at the wheel of a placed vehicle
  const [driveHud, setDriveHud] = useState<{ kmh: number; dist: number; t: number; beached: boolean; contact: number; inputs: number; rootId: string } | null>(null);
  const [walkMode, setWalkMode] = useState(false);   // Phase 5b — inside a built room
  const [places, setPlaces] = useState(false);
  const [comfort, setComfort] = useState<ComfortPrefs>(loadComfort);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [me, setMe] = useState(() => identity());
  const [speedNorm, setSpeedNorm] = useState(0);
  const [, setTickAudio] = useState(0);     // ambience.state is external — re-render trigger
  const [isHome] = useState(() => new URLSearchParams(window.location.search).get('home') === '1');
  const [avatarHud, setAvatarHud] = useState<{ x: number; y: number; z: number; mode: string } | null>(null);
  const viewRef = useRef<SpatialView | WorldView | null>(null);
  const viewKind = useRef<'spatial' | 'world' | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ kind: string; id: string } | null>(null);
  const downAt = useRef<{ x: number; y: number } | null>(null);
  const cmdRef = useRef<HTMLInputElement>(null);
  const worldRef = useRef(snap?.world ?? null);
  const seenHint = useRef<string | null>(null);
  const seenFail = useRef<unknown>(null);
  const lastHit = useRef<[number, number] | null>(null);   // last terrain point under the pointer
  const lastStroke = useRef<[number, number] | null>(null); // last committed stroke center
  const brushing = useRef(false);                          // a stroke is being painted
  const strokeSeq = useRef(0);

  const keep = () => {
    if (snapRef.current?.collab) {
      toast('Leave the shared space before switching projects.', { tone: 'warn' });
      return false;
    }
    // switching never blocks: the draft auto-checkpoints into
    // projects when it can, and honestly says so when it can't
    if (!engine.keepDraft(nameRef.current) && snapRef.current?.hasWorld) {
      setSaveState('err');
      toast("Couldn't keep a copy — switching anyway.", { tone: 'warn' });
    }
    return true;
  };
  const go = (path: string) => {
    if (keep()) { showPanel(null); navigate(path); }
  };
  const fresh = () => {
    if (!engine.startFresh()) return false;
    showPanel(null); setTitle(''); setSaveState('idle'); setOutline(false); setToolbox(false);
    setDetails(false); setCmdResult(null); setTool('select');
    if (location.pathname !== '/' || location.search) navigate('/');
    cmdRef.current?.focus();
    return true;
  };
  // engine → view. hints and typed failures are honest engine
  // feedback — surface them instead of swallowing
  useEffect(() => {
    productSessionStart();
    const off = engine.subscribe((s) => {
      bus.track(s); worldRef.current = s.world; setSnap(s);
      if (s.hint && s.hint !== seenHint.current) { seenHint.current = s.hint; toast(s.hint); }
      if (s.failure && s.failure !== seenFail.current) { seenFail.current = s.failure; toast(s.failure.detail, { tone: 'warn' }); }
    });
    (window as unknown as { __imagine?: unknown }).__imagine = { engine, bus, view: () => viewRef.current }; // test seam
    engine.beforeSwitch = keep;
    if (initialized.current) return off;
    initialized.current = true;
    if (projectId) {
      setTitle(engine.resumeProject(projectId) ?? '');
    }
    else {
      const params = new URLSearchParams(window.location.search);
      const worldId = params.get('world');
      const idea = params.get('idea');
      const space = params.get('space');
      const preset = worldId ? presetById(worldId) : null;
      if (preset) {
        if (!engine.startFresh()) return off;
        engine.gesture([{ type: 'world-generate', spec: preset.spec, seed: Math.floor(Math.random() * 1e9) }], `imagined ${preset.label.toLowerCase()}`);
      } else if (worldId === 'blank' || params.get('home') === '1') {
        // the home space — a fixed seed so the terrain is the same
        // quiet place every visit; portals to your saved worlds
        // materialize on top (derived, never invented content)
        if (!engine.startFresh()) return off;
        engine.gesture([{ type: 'world-generate', spec: defaultSpec('your someday home'), seed: 777021 }], 'your someday home');
      } else if (idea) { if (engine.startFresh()) begin(engine, idea); }
      else if (params.get('new') === '1') { if (engine.startFresh()) navigate('/'); }
      else {
        // §6 handoff — the I2 intro journey carries its prompt in
        // session state, never the URL (docs/product/entry.md).
        // Consumed once; the dawn environment preset rides with it so
        // the product opens under the intro's sky where feasible.
        let p: string | null = null, env: string | null = null;
        try {
          p = sessionStorage.getItem('someday.intro.prompt');
          env = sessionStorage.getItem('someday.intro.env');
          sessionStorage.removeItem('someday.intro.prompt');
          sessionStorage.removeItem('someday.intro.env');
        } catch { /* private mode — nothing carried */ }
        if (p) {
          if (!engine.startFresh()) return off;
          begin(engine, p);
          if (env === 'dawn') engine.gesture([{ type: 'set-time', timeOfDay: 'dawn' }], 'at first light');
        }
      }
      if (space) engine.joinSpace(space); // invite link → land inside the shared idea
    }
    return off;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- route-keyed mount, keep reads live refs
  }, [engine, bus, projectId]);

  // the view binds once the first snapshot arrives — snap is null
  // on the first render, so this effect must wait for it.
  // a generated world mounts the streaming WorldView; an object
  // scene mounts the SpatialView. Switching disposes the other.
  useEffect(() => {
    if (!snap) return;
    // a built room claims the canvas even when a generated world
    // survives underneath (restored states) — the room is the content
    const want: 'spatial' | 'world' = snap.world.generation && !snap.world.space?.shell ? 'world' : 'spatial';
    if (viewRef.current && viewKind.current === want) return;
    let dead = false;
    const p = want === 'world' ? import('../world/view') : import('../space/render');
    void p.then((m) => {
      if (dead || !canvasRef.current) return;
      try {
        viewRef.current?.dispose();
        viewRef.current = want === 'world'
          ? new (m as typeof import('../world/view')).WorldView(canvasRef.current, snap.world)
          : (m as typeof import('../space/render')).createSpatialView(canvasRef.current, snap.world);
        viewKind.current = want;
      } catch {
        // WebGL/context failure — the engine's image channel still
        // carries the idea; say so instead of showing a dead stage
        setViewErr(true);
      }
    }).catch(() => setViewErr(true));
    return () => { dead = true; };
  }, [snap]);
  useEffect(() => () => { viewRef.current?.dispose(); viewRef.current = null; }, []);

  useEffect(() => {
    if (!snap) return;
    viewRef.current?.setWorld(snap.world);
    viewRef.current?.setSelected(snap.selectedId ?? null);
    viewRef.current?.setPose(snap.pose);
    viewRef.current?.setGhost(snap.ghostPose);
    const wv = viewRef.current as WorldView | null;
    wv?.setComfort?.(comfort);
    wv?.setPeers?.(
      snap.presence.map((p) => ({ id: p.peer.id, name: p.peer.name === 'You' ? 'Someone' : p.peer.name, pos: p.pos, heading: p.heading, mode: p.mode, color: p.peer.color, emblem: p.peer.emblem })));
    // home space — portals materialize for your saved worlds, a ring
    // around spawn; derived from real projects, nothing invented
    if (isHome && snap.world.generation && !snap.world.space?.shell) {
      const spawnAt = snap.world.spawn?.points.find((p) => p.id === snap.world.spawn?.default)?.position ?? snap.world.spawn?.points[0]?.position ?? [0, 0, 0];
      const portals = listProjects().filter((p) => p.id !== projectId).slice(0, 10)
        .map((p, i, arr) => {
          const a = (i / Math.max(1, arr.length)) * Math.PI * 2 - Math.PI / 2;
          return { id: p.id, label: p.name, x: spawnAt[0] + Math.cos(a) * 16, z: spawnAt[2] + Math.sin(a) * 16 };
        });
      wv?.setPortals?.(portals);
    }
    // ambience follows the world's real weather + light
    const w = snap.world;
    ambience.mood({ rain: (w.weather?.state === 'rain' || w.weather?.state === 'storm') ? (w.weather?.intensity ?? 0.5) : 0, night: w.environment?.timeOfDay === 'night' });
  }, [snap, comfort, isHome, projectId]);

  const worldView = () => (viewKind.current === 'world' ? viewRef.current as WorldView : null);
  const spatialView = () => (viewKind.current === 'spatial' ? viewRef.current as SpatialView : null);
  const beRef = useRef(false);
  const driveRef = useRef(false);
  const walkRef = useRef(false);

  // ── M6 Be ↔ Build. Entering reads the canonical avatar (or the
  //    default spawn); leaving writes where you stood back through
  //    the bus so a saved world remembers it. ──
  const enterWorld = () => {
    const wv = worldView(); const w = worldRef.current;
    if (!w?.generation) return;
    if (!wv) { toast('the world is still forming — try again in a moment'); return; }
    const spawn = w.spawn?.points.find((p) => p.id === w.spawn?.default) ?? w.spawn?.points[0];
    const at = w.avatar ?? { position: spawn?.position ?? [0, 0, 0], heading: spawn?.heading ?? 0, mode: 'walk' as const };
    wv.enter(at);
    beRef.current = true; setBe(true); setTool('select'); setPlaces(false);
  };
  const leaveWorld = () => {
    const wv = worldView();
    // P12 — leaving the world while driving ends the drive; the
    // recorded inputs still land as their own commit
    const log = wv?.isDriving?.() ? wv.leaveDrive() : null;
    const a = wv?.leave() ?? null;
    beRef.current = false; setBe(false); setAvatarHud(null);
    driveRef.current = false; setDriving(false); setDriveHud(null);
    if (log) bus.apply({ kind: 'drive-record', drive: log }, 'drove it');
    if (a) bus.apply({ kind: 'set-avatar', avatar: a }, 'left the world');
  };

  // ── Phase 12 — take the wheel. A view transition like entering
  //    the world; the recorded inputs land as ONE drive-record commit
  //    when you stop (the reducer replays and re-parks the car). ──
  const startDrive = async () => {
    const wv = worldView(); const w = worldRef.current;
    if (!w?.generation) return;
    if (!wv) { toast('the world is still forming — try again in a moment'); return; }
    const root = drivableRoot(w);
    if (!root) { sayResult("nothing to drive is planted here — say 'put the car here' first", false, 5200); return; }
    await wv.placedReady();
    // the car's tune is the canonical resolved params — the same set
    // a "more downforce" utterance writes through simParams → rerun
    if (!wv.enterDrive(root, driveSpecFromParams(effectiveParams(w)))) {
      sayResult("couldn't take the wheel — the vehicle isn't planted", false, 4200);
      return;
    }
    driveRef.current = true; setDriving(true); setTool('select'); setPlaces(false);
    sayResult('driving — W/↑ go · S/↓ brake · A/D steer · Esc stops and records', false, 5200);
  };
  const stopDrive = () => {
    const log = worldView()?.leaveDrive?.() ?? null;
    driveRef.current = false; setDriving(false); setDriveHud(null);
    if (log) bus.apply({ kind: 'drive-record', drive: log }, 'drove it');
  };

  // ── Phase 5b — the room walkthrough. A built shell opens to a
  //    first-person camera through its door; the orbit view is the
  //    other tab. Purely a view mode: stepping inside writes no
  //    intents and commits nothing; the room's own colliders bound
  //    the walk. ──
  const enterRoom = () => {
    const v = spatialView(); const w = worldRef.current;
    if (!w?.space?.shell) return;
    if (!v?.enterWalkthrough(() => { walkRef.current = false; setWalkMode(false); })) {
      toast('no built room to step into yet', { tone: 'warn' });
      return;
    }
    walkRef.current = true; setWalkMode(true);
  };
  const leaveRoom = () => {
    spatialView()?.leaveWalkthrough();
    walkRef.current = false; setWalkMode(false);
  };

  // keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const typing = target.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(target.tagName);
      if (e.key === 'Escape' && (panel || together || shareLink)) {
        showPanel(null); cmdRef.current?.focus(); return;
      }
      if (!typing) ambience.ensure();
      if (e.key === '/' && !typing) { e.preventDefault(); cmdRef.current?.focus(); }
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') { e.preventDefault(); setChrome(true); showPanel('tools'); return; }
      if (typing) return;
      if (e.key === ' ' && target.closest('button,a,[role=button]')) return;
      if (e.key === 'Escape' && !chrome) { setChrome(true); return; }
      if (e.key === 'p' && e.altKey) { e.preventDefault(); setChrome((c) => !c); return; }
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key === 'z') { e.preventDefault(); engine.undo(); }
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'z') { e.preventDefault(); engine.redo(); }
      // Drive mode owns WASD/arrows — only Esc (stop+record) and Tab reach the shell
      if (driveRef.current) { if (e.key === 'Escape') { stopDrive(); sayResult('drive recorded — the run replays your hands', true, 4200); } return; }
      // Be mode owns WASD/space/F — only Esc (leave) and Tab reach the shell
      if (beRef.current) { if (e.key === 'Escape') leaveWorld(); return; }
      // the room walkthrough owns the keyboard too — the view's own
      // listener ends it on Esc
      if (walkRef.current) return;
      if (e.key === 'Escape') engine.selectEntity(null);
      if (e.key === '?') setKeys((k) => !k);
      if (e.key === 'v') setTool('select');
      if (e.key === 'r') setTool('rotate');
      if (e.key === 'f' && snap?.selectedId) viewRef.current?.frameEntity(snap.selectedId);
      if (e.key === 'f' && !snap?.selectedId) viewRef.current?.resetView();
      if (e.key === '0') viewRef.current?.resetView();
      if (e.key === 'd' && snap?.selectedId) engine.gesture([{ type: 'duplicate-entity', id: snap.selectedId }], `another ${snap.selected}`);
      if (e.key === 'Delete' || e.key === 'Backspace') {
        const id = snap?.selectedId; const name = snap?.selected;
        if (id && name) {
          bus.apply({ kind: 'delete-entity', id }, `removed ${name}`);
          toast(`Removed ${name}`, { action: { label: 'Undo', run: () => engine.undo() } });
        }
      }
      if (e.key === ' ') { e.preventDefault(); if (snap?.playback?.playing) engine.pauseSim(); else engine.playSim(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- leaveWorld is a stable render-scope closure; the effect rebinds on snap anyway
  }, [engine, bus, snap, panel, together, shareLink, chrome]);

  const world = snap?.world ?? null;
  // "a world" = the generation is the visible content — a built room
  // claims the canvas (and its keysheet/hints) even when a world
  // survives underneath in restored states
  const isWorld = !!world?.generation && !world?.space?.shell;
  // brush tools own the primary drag — tell the world view so it
  // doesn't orbit while you paint
  useEffect(() => {
    (viewRef.current as WorldView | null)?.setEditing?.(
      isWorld && ['raise', 'lower', 'lake', 'region'].includes(tool));
  }, [tool, isWorld, snap]);
  const [worldStats, setWorldStats] = useState<{ tiles: number; fps: number; cached: number; quality?: number; drawMs?: number } | null>(null);
  const [realityStatus, setRealityStatus] = useState<{ tier: string; tracing: boolean; samples: number; note?: string } | null>(null);
  const [onboard, setOnboard] = useState(() => { try { return !localStorage.getItem('imagine.onboarded'); } catch { return false; } });
  const dismissOnboard = () => { setOnboard(false); try { localStorage.setItem('imagine.onboarded', '1'); } catch { /* private mode */ } };
  // real streaming + fidelity stats — the M4 adaptive-quality seam
  // reads these; the reality chip reports requested-vs-actual honestly
  useEffect(() => {
    if (!isWorld) { queueMicrotask(() => { setWorldStats(null); setRealityStatus(null); }); return; }
    const t = setInterval(() => {
      const v = viewRef.current as WorldView | null;
      const s = v?.stats?.();
      if (s) setWorldStats({ tiles: s.tiles, fps: s.fps, cached: s.cached, quality: s.quality, drawMs: s.drawMs });
      const rs = v?.realityStatus?.();
      if (rs) setRealityStatus(rs);
      // collaborative play — my avatar pose rides the presence beat;
      // peers land in the world as markers. Both ephemeral, both
      // honest about staleness.
      if (snapRef.current?.collab && v) {
        const a = v.avatar();
        engine.updatePresence(a ? a.position : null, a?.heading ?? 0, a?.mode ?? 'walk');
      }
    }, 1000);
    return () => clearInterval(t);
  }, [isWorld, engine]);
  const objects = world?.objects ?? [];
  // settlement centers — teleport targets in Be mode, same deterministic
  // layout the renderer uses (shell reads the layout, never rebuilds it)
  const sites = useMemo(() => {
    const g = world?.generation;
    if (!g?.spec?.settlements.length) return [];
    return settlementSites(g.spec, g.seed,
      (x, z) => naturalHeight(g.spec!, g.seed, world!.deltas?.terrain ?? [], x, z, world!.deltas?.regions),
      world?.laws?.seaLevel ?? EARTH_LAWS.seaLevel);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sites depend on the whole world snapshot
  }, [world]);
  const selected = objects.find((o) => o.id === snap?.selectedId)
    ?? (world && snap?.selectedId && snap.selectedId === world.subjectId
      ? { id: world.subjectId!, name: world.subject, kind: 'subject', descriptors: [] } as WorldObject
      : null);
  const pb = snap?.playback ?? null;

  // Realize — the purchase bar: every reachable Makeable design shows
  // a price and a date on the affordance itself. quoteFor is a pure
  // function of state through the maker's price book.
  const ideaDoc = useMemo(() => (world?.idea ? loadIdea(world.idea.ideaId) : null), [world?.idea]);
  const quote = useMemo(
    () => (world?.idea && ideaDoc && snap?.accuracyLabel === 'makeable'
      ? quoteFor(headOf(ideaDoc).state, world) : null),
    [world, ideaDoc, snap?.accuracyLabel]);

  // the HUD reads the live (derived) avatar — never canonical state;
  // portal proximity navigates (with a cooldown so you arrive, not loop)
  const portalCooldown = useRef(0);
  useEffect(() => {
    if (!be) return;
    const t = setInterval(() => {
      const wv = worldView();
      const a = wv?.avatar();
      if (a) setAvatarHud({ x: a.position[0], y: a.position[1], z: a.position[2], mode: a.mode });
      setSpeedNorm(wv?.avatarSpeedNorm?.() ?? 0);
      if (isHome && a && Date.now() > portalCooldown.current) {
        for (const p of wv?.getPortals?.() ?? []) {
          if (Math.hypot(a.position[0] - p.x, a.position[2] - p.z) < 1.9) {
            portalCooldown.current = Date.now() + 4000;
            toast(`through the portal — ${p.label}`);
            navigate(`/play/${p.id}`);
            break;
          }
        }
      }
    }, 200);
    return () => clearInterval(t);
  }, [be, isHome, navigate]);
  // a renderer swap (world → object scene) ends Be mode
  useEffect(() => { if (!isWorld && beRef.current) { beRef.current = false; setBe(false); } }, [isWorld]);

  // P12 — drive HUD polls the view's derived read-out (speed,
  // distance, recorded-input count). A null read-out means the
  // drive ended outside our knowledge — settle honestly.
  useEffect(() => {
    if (!driving) return;
    const t = setInterval(() => {
      const h = worldView()?.driveHud?.() ?? null;
      if (!h) { driveRef.current = false; setDriving(false); setDriveHud(null); return; }
      setDriveHud(h);
    }, 200);
    return () => clearInterval(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- worldView is a stable accessor
  }, [driving]);

  const BRUSH_TOOLS = ['raise', 'lower', 'lake', 'region'] as const;
  const BRUSH_RADIUS = 30;

  /** one stroke per call — applied live so the terrain reshapes
      under the cursor; the engine's commit coalescing folds the
      drag into one undoable gesture. */
  const applyBrush = (p: [number, number]) => {
    // strokes thin by distance — a fast drag doesn't flood the log
    const last = lastStroke.current;
    if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < BRUSH_RADIUS * 0.45) return;
    lastStroke.current = p;
    const id = `st${++strokeSeq.current}`;
    const t = tool as (typeof BRUSH_TOOLS)[number];
    if (t === 'raise' || t === 'lower') {
      bus.apply({ kind: 'sculpt-terrain', stroke: { id, tool: t, center: p, radius: BRUSH_RADIUS, strength: 9, falloff: 'smooth' } }, t === 'raise' ? 'raised the land' : 'lowered the land');
    } else if (t === 'lake') {
      bus.apply({ kind: 'water-edit', edit: { id, kind: 'lake', center: p, radius: BRUSH_RADIUS } }, 'a lake');
    } else if (t === 'region') {
      const n = (worldRef.current?.deltas?.regions.length ?? 0) + 1;
      bus.apply({ kind: 'name-region', region: { id, name: `region ${n}`, bounds: { x: p[0], z: p[1], w: 128, h: 128 } } }, `region ${n}`);
      setTool('select'); // region marking is a click, not a paint
      brushing.current = false;
    }
  };

  const onPointerDown = (e: React.PointerEvent) => {
    ambience.ensure();                       // audio wakes on first gesture
    if (walkRef.current) return;             // inside the room a pointer is the look, not the hand
    downAt.current = { x: e.clientX, y: e.clientY };
    dragRef.current = null;
    if (pb && pb.t > 0.001) { toast('That\'s a recorded moment — not the design', { tone: 'warn' }); return; }
    const { fx, fy } = frac(e, e.currentTarget as HTMLElement);
    // world brush tools paint terrain, not entities
    const wv = worldView();
    if (wv && (BRUSH_TOOLS as readonly string[]).includes(tool)) {
      const p = wv.terrainHit(fx, fy);
      if (p) { brushing.current = true; lastStroke.current = null; applyBrush(p); }
      return;
    }
    const mods = { alt: e.altKey || tool === 'duplicate', shift: e.shiftKey || tool === 'rotate' };
    const g = viewRef.current?.beginDrag(fx, fy, mods) ?? null;
    if (g) { dragRef.current = g; engine.selectEntity(g.id); }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const { fx, fy } = frac(e, e.currentTarget as HTMLElement);
    const wv = worldView();
    // hover tracks the ground point — the brush cursor and the
    // command bar's "here" both read it
    if (wv) {
      const p = wv.terrainHit(fx, fy);
      lastHit.current = p;
      if ((BRUSH_TOOLS as readonly string[]).includes(tool)) wv.setBrushCursor(p, BRUSH_RADIUS);
      if (brushing.current && (e.buttons & 1) && p && tool !== 'region') applyBrush(p);
      return;
    }
    if (!downAt.current || !(e.buttons & 1) || !dragRef.current) return;
    const delta = viewRef.current?.dragTo(fx, fy);
    // an idea part's drag is a param edit — read out the mm it commits
    const g0 = dragRef.current;
    if (delta && g0 && worldRef.current?.idea && g0.id.startsWith('idea-')) {
      const label = engine.ideaDragLabel(g0.id, g0.kind, delta.dx, delta.dz, delta.factor);
      if (label) setCmdResult({ text: label, undoable: false });
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    brushing.current = false;
    if (walkRef.current) { downAt.current = null; dragRef.current = null; return; }
    const d = downAt.current; downAt.current = null;
    const g = dragRef.current; dragRef.current = null;
    if (!d) return;
    if (g) {
      const end = viewRef.current?.endDrag() ?? null;
      if (!end) return;
      const w = worldRef.current!;
      // idea parts never take move/resize/duplicate intents — their
      // transforms are param-derived. The drag resolves to the typed
      // param edit it honestly is (one drag, one commit, honest
      // readback); a refusal says why and commits nothing.
      if (w.idea && end.id.startsWith('idea-')) { setCmdResult(null); engine.gestureIdeaDrag(end); return; }
      const name = w.objects.find((o) => o.id === end.id)?.name ?? end.id;
      if (end.kind === 'move' || end.kind === 'duplicate') {
        if (Math.hypot(end.delta[0], end.delta[2]) < 0.01 && !end.droppedOn) return;
        if (end.kind === 'duplicate') engine.gesture([{ type: 'duplicate-entity', id: end.id, delta: end.delta, targetId: end.droppedOn ?? undefined }], `another ${name}`);
        else if (end.droppedOn && end.dropFace === 'side') engine.gesture([{ type: 'attach-entity', id: end.id, targetId: end.droppedOn, offset: end.attachOffset }], `attached ${name}`);
        else if (end.droppedOn) engine.gesture([{ type: 'place-on', id: end.id, targetId: end.droppedOn }], `${name} on it`);
        else engine.gesture([{ type: 'move-entity', id: end.id, delta: end.delta }], `moved ${name}`);
      } else if (end.kind === 'rotate') {
        if (Math.abs(end.rad) > 0.02) engine.gesture([{ type: 'rotate-entity', id: end.id, delta: end.rad }], `turned ${name}`);
      } else if (Math.abs(end.factor - 1) > 0.02) {
        const intent = resizeIntentFor(w, end.id, end.factor);
        if (intent) engine.gesture([intent], resizeReadout(w, end.id, end.factor));
      }
      return;
    }
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (dx * dx + dy * dy > 36) return;
    const { fx, fy } = frac(e, e.currentTarget as HTMLElement);
    engine.selectEntity(viewRef.current?.pick(fx, fy) ?? null);
  };

  const runCommand = (text: string) => {
    if (!text.trim()) return;
    const execution = engine.executeCommand(text);
    if (execution) {
      sayResult(execution.caption, execution.changed, 6000);
      return;
    }
    const before = worldRef.current;
    // the purchase flow — "order it" opens the Make sheet only for a
    // Makeable build; every other label answers honestly why not
    if (/^(?:order|buy|purchase)\b|\bhave (?:it|this) made\b/i.test(text.trim()) && before?.idea) {
      if (quote) { setRealize(true); sayResult('the Make sheet — price and ship-by from the price book', false, 3500); }
      else toast(`Only Makeable builds can be ordered — this is ${snap?.accuracyLabel ?? 'not orderable'}`, { tone: 'warn' });
      return;
    }
    // photo mode — converged (R1 traced) or straight (R0 raster)
    // capture of the live view. Works on generated worlds AND object
    // scenes — the SpatialView owns the same capture contract now.
    if (/\b(?:take|shoot|snap|capture)\b[^]*\b(?:photo|picture|shot|frame)\b|^\s*(?:photo|screenshot)\s*$/i.test(text.trim())) {
      void takePhoto(); return;
    }
    // a generated world answers world-shaped commands first — but only
    // while it's the visible content; a built room owns the canvas
    if (before?.generation && !before?.space?.shell) {
      // Be/Build are view transitions, not state — handled here, honestly
      if (ENTER_WORLD_RE.test(text.trim())) { enterWorld(); sayResult('inside the world', false, 3000); return; }
      if (LEAVE_WORLD_RE.test(text.trim())) { leaveWorld(); sayResult('back to build', false, 3000); return; }
      // P12 — "drive" takes the wheel of a placed vehicle on real
      // terrain; the recorded inputs land as ONE drive-record commit
      // when you stop. While driving, utterances still route below —
      // create-from-the-seat works (at = look target ahead).
      if (driveRef.current && STOP_DRIVE_RE.test(text.trim())) {
        stopDrive(); sayResult('drive recorded — the run replays your hands', true, 4200); return;
      }
      if (!driveRef.current && DRIVE_WORLD_RE.test(text.trim())) {
        if (drivableRoot(before)) { void startDrive(); return; }
        if (hasVehicle(before)) {
          sayResult("the vehicle isn't planted — say 'put the car here' first, then drive", false, 5200); return;
        }
        // no vehicle in the world — fall through; a lap or a design
        // ask may still be what they meant
      }
      // M10 — "launch it" runs the recorded solver on the placed
      // assembly and plays the run back in-world (the pose lifts the
      // group by real meters); same path Dock's Launch uses
      if (/^(?:launch|lift ?off|blast ?off|launch the|fire it|fire the)\b/i.test(text.trim())) {
        engine.gesture([{ type: 'sim-run' }], 'launched it');
        setTimeout(() => {
          let done = false;
          const off = engine.subscribe((s) => {
            if (done) return; done = true;
            const latest = (s.world.simulations ?? []).filter((r) => (r.trajectory?.length ?? 0) > 0).at(-1);
            if (latest) { engine.viewSim(latest.id); engine.playSim(latest.id); }
          });
          off();
        }, 400);
        sayResult('launch', false, 3000);
        return;
      }
      // M10 — "drop it" releases the placed assembly above its seat;
      // Rapier settles it on the real terrain heightfield (labeled
      // rigid-body physics, not a recorded solver run)
      if (/^(?:drop (?:it|the .+)|let it fall)$/i.test(text.trim()) && !/\b(?:here|there|on|at|inside|next to)\b/i.test(text)) {
        const wv = worldView();
        void wv?.dropPlaced().then((ok) => {
          sayResult(ok ? 'dropped — Rapier rigid body' : 'nothing to drop', false, 3200);
        });
        return;
      }
      // "here" = the terrain under the crosshair; in Be/Drive mode the
      // camera is the pointer — look target first, then underfoot
      const at = beRef.current || driveRef.current
        ? (worldView()?.lookTarget() ?? (() => { const a = worldView()?.avatar(); return a ? [a.position[0], a.position[2]] as [number, number] : null; })())
        : lastHit.current;
      // Phase 9 — two asks route around the world-command lane:
      //  · a version ask ("a version where it's winter") is a BRANCH
      //    — the interpreter's world-variant intent forks history
      //  · a design ask ("design a mountain hotel …") re-imagines the
      //    subject — the space lane, not a terrain/water op
      const t0 = text.trim();
      const versionAsk = /\b(?:another|other|different|new|second|alternate|alternative|parallel)\s+(?:version|variant|take|reading|iteration|world)s?\b|\bversion\s+(?:where|with|of|in)\b|\b(?:a|an)\s+version\b/i.test(t0);
      const draft = versionAsk ? null : spaceDraftFromText(t0, { hasSubject: true });
      const designAsk = !!draft && (draft.scope === 'building' || !!draft.building)
        && !/\b(?:here|there|near|next to|beside|on the|at the)\b/i.test(t0);
      const wc = (versionAsk || designAsk) ? null : interpretWorldCommand(text, before, at ?? undefined);
      if (wc) {
        if (wc.needsPoint || !wc.ops.length) { toast(wc.caption, { tone: 'warn' }); return; }
        const r = bus.apply(wc.ops, wc.caption);
        sayResult(r.caption, r.changed, 5200);
        return;
      }
    }
    // a built room answers walkthrough commands — a view mode, not
    // an intent: stepping inside writes nothing to the world
    if (before?.space?.shell) {
      if (walkMode) {
        if (/^(?:leave|exit|step out|back outside|back to orbit|come out)\b/i.test(text.trim())) {
          leaveRoom(); sayResult('back to the orbit view', false, 3000); return;
        }
      } else if (ENTER_ROOM_RE.test(text.trim())
        && !ENTER_ROOM_BLOCK_RE.test(text)) {
        enterRoom();
        sayResult('inside — WASD walks · drag to look · Esc steps out', false, 4200);
        return;
      }
    }
    // "surprise me" is one action away everywhere — the world lane
    // only opened on generated canvases, so it used to die on an
    // empty or object stage. It stands on its own now.
    if (!before?.generation && /\bsurprise\b|random world|something else|new world/i.test(text.trim())) {
      const wc = before ? interpretWorldCommand(text, before, lastHit.current ?? undefined) : null;
      if (wc?.ops.length) { const r = bus.apply(wc.ops, wc.caption); sayResult(r.caption, r.changed, 5200); return; }
    }
    engine.type(text);
    // interpretation is queued async — watch for the first snapshot
    // whose world differs, instead of guessing at a fixed delay
    let done = false;
    const timer = setTimeout(() => { done = true; off(); }, 3500);
    const off = engine.subscribe((s) => {
      if (done || !before || s.world === before) return;
      done = true;
      clearTimeout(timer);
      off();
      sayResult(diffCaption(diffWorlds(before, s.world)), true, 5200);
    });
  };

  const [unveil, setUnveil] = useState(false);

  // The Unveiling rides on save: the local write lands first (the
  // library entry, unchanged), then the creation is offered an
  // address — arc, card, /c/{slug}. Dismissed, it stays private.
  // canvas-first: an empty stage offers Surprise me one tap away —
  // a real preset world through the same gesture the ?world= param uses
  const surprise = () => {
    const p = WORLD_PRESETS[Math.floor(Math.random() * WORLD_PRESETS.length)];
    if (!engine.startFresh()) return;
    engine.gesture([{ type: 'world-generate', spec: p.spec, seed: Math.floor(Math.random() * 1e9) }], `imagined ${p.label.toLowerCase()}`);
  };

  const save = () => {
    if (!snap?.hasWorld) { toast('Make something before sharing it.'); return; }
    if (!engine.keepDraft(title)) {
      if (snap.collab) toast('Leave the shared space before publishing a private copy.');
      else { setSaveState('err'); toast('Could not save this version. Download a copy first.', { tone: 'warn' }); }
      return;
    }
    setSaveState('saved');
    setShareLink(null);
    setUnveil(true);
  };

  // the arc around the creation — the live view's own camera does
  // the sweep (read-only on the world); false → the card shows anyway
  const runArc = (done: () => void): boolean =>
    (viewRef.current as { unveilArc?: (d: number, f?: () => void) => boolean } | null)
      ?.unveilArc?.(4800, done) ?? false;

  // the poster is a real frame of the creation — the live view's
  // capture for worlds, the scene snapshot for object builds
  const posterFor = async (): Promise<string | null> => {
    const w = worldRef.current;
    if (!w) return null;
    if (isWorld) {
      const shot = await (viewRef.current as WorldView | null)?.capturePhoto?.().catch(() => null);
      if (shot?.url) return shot.url;
    }
    const { renderSceneSnapshot } = await import('../space/render');
    return renderSceneSnapshot(w, 1600, 900).catch(() => null);
  };

  const download = (url: string, name: string) => {
    const a = document.createElement('a');
    a.href = url; a.download = name; a.click();
  };

  const share = () => {
    if (!world) { toast('Imagine something first'); return; }
    try {
      // an idea world carries its doc — the receiver can remix with
      // real lineage (revision graph), not just a world snapshot
      const doc = world.idea ? loadIdea(world.idea.ideaId) ?? undefined : undefined;
      const me = identity();
      const by = me.name && me.name !== 'You' ? me.name : undefined;
      setShareLink(`${location.origin}/s/${encodeShare(title || 'untitled', world, { doc, by })}`);
    } catch { toast("Couldn't build the link", { tone: 'warn' }); }
  };

  // photo → twin: a real photo file seeds an idea doc via the vision
  // lane (/api/imagine/twin) — or drops back to the MeshProvider
  // ladder for unknown objects. Every failure answers honestly.
  const photoFileRef = useRef<HTMLInputElement>(null);
  const photoToTwin = (file: File) => {
    if (!file.type.startsWith('image/')) { toast('That file is not an image', { tone: 'warn' }); return; }
    const rd = new FileReader();
    rd.onload = () => {
      toast('Reading the photo — building a twin…');
      void engine.twinFromPhoto(String(rd.result));
    };
    rd.onerror = () => toast("Couldn't read that image", { tone: 'warn' });
    rd.readAsDataURL(file);
  };
  const onPhotoDrop = (e: React.DragEvent) => {
    const f = e.dataTransfer?.files?.[0];
    if (!f) return;
    e.preventDefault();
    photoToTwin(f);
  };

  const [spaceLink, setSpaceLink] = useState<string | null>(null);
  useEffect(() => { if (snap?.collab) setSpaceLink((l) => l ?? engine.spaceUrl()); }, [snap?.collab, engine]);
  const invite = () => {
    // P12 — the shared-world gate: a live space needs the founder's
    // safeguard approval; the read-only copy link stays open
    if (snap?.sharedGate && !snap.sharedGate.open) { toast(snap.sharedGate.reason ?? 'shared spaces are gated', { tone: 'warn' }); return; }
    const url = engine.shareSpace();
    if (!url) { toast(snap?.sharedGate?.reason ?? "This browser can't host a shared space", { tone: 'warn' }); return; }
    setSpaceLink(url);
  };

  const capturePng = () => {
    const url = canvasRef.current?.toDataURL('image/png');
    if (!url) { toast('Nothing to capture yet', { tone: 'warn' }); return; }
    download(url, `${title || 'imagine'}.png`);
    toast('Saved a PNG of this view');
  };

  // M9 photo mode — a provenance-logged capture: R1 converges real
  // traced samples, R0 shoots the raster. The frame id pins into
  // reality.pinnedFrames so the shot is part of the world, not a stray.
  const takePhoto = async () => {
    const v = viewRef.current as WorldView | null;
    const shot = v?.capturePhoto
      ? await v.capturePhoto()
      : (canvasRef.current ? { url: canvasRef.current.toDataURL('image/png'), tier: 'R0', samples: 1 } : null);
    if (!shot) { toast('Nothing to photograph yet', { tone: 'warn' }); return; }
    const repId = engine.recordWorldPhoto(shot.tier === 'R1' ? 'world-pathtracer' : 'world-raster', shot.samples);
    bus.apply({ kind: 'set-reality', settings: { pinnedFrames: [...(world?.reality?.pinnedFrames ?? []).slice(-7), repId] } }, 'photo pinned');
    download(shot.url, `${title || 'imagine'}-${shot.tier.toLowerCase()}.png`);
    sayResult(shot.tier === 'R1' ? `studio photo · ${Math.round(shot.samples)} traced samples` : 'photo saved · draft light');
  };

  const exportJson = () => {
    if (!world) { toast('Nothing to export yet', { tone: 'warn' }); return; }
    download(`data:application/json,${encodeURIComponent(engine.exportProjectFile(title || 'untitled'))}`, `${title || 'imagine'}.imagine.json`);
    toast('Exported the world and its history');
  };

  // Realize exports — every artifact generated from state, stamped
  // with the source revision + hash (contract 2)
  const exportMake = async () => {
    if (!world?.idea || !ideaDoc) { toast('Exports need a build with geometry', { tone: 'warn' }); return; }
    try {
      const files = await exportBundle(headOf(ideaDoc).state, world);
      for (const f of files) download(`data:${f.mime},${encodeURIComponent(f.text)}`, f.name);
      noteExport(world.idea.ideaId, world.idea.revision, world.idea.stateHash, files.map((f) => f.kind));
      toast(`Exported ${files.length} artifacts — r${world.idea.revision} · ${world.idea.stateHash}`);
    } catch (e) { toast(`Export failed — ${(e as Error).message}`, { tone: 'warn' }); }
  };
  const exportModel = async (kind: 'gltf' | 'drawing') => {
    if (!world || !objects.length) { toast('Nothing with geometry to export', { tone: 'warn' }); return; }
    try {
      if (kind === 'gltf') {
        const text = await gltfFromWorld(world, { revision: world.idea?.revision, stateHash: world.idea?.stateHash });
        download(`data:model/gltf+json,${encodeURIComponent(text)}`, `${title || 'imagine'}.gltf`);
      } else {
        const text = await drawingSvg(null, world);
        download(`data:image/svg+xml,${encodeURIComponent(text)}`, `${title || 'imagine'}-drawing.svg`);
      }
      toast(kind === 'gltf' ? 'glTF exported — real geometry from state' : 'Dimensioned drawing exported');
    } catch (e) { toast(`Export failed — ${(e as Error).message}`, { tone: 'warn' }); }
  };

  const selObj = selected && 'form' in selected ? selected : null;
  const movable = selObj ? canMove(world!, selObj.id) : false;

  return (
    <div className={`workspace studio${snap && !snap.hasWorld && !snap.world.space?.shell && !snap.world.idea && !snap.world.business && !snap.world.grounding ? ' is-blank' : ''}`} data-testid="workspace">
      <div className="viewport" ref={stageRef}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
        onPointerLeave={() => { viewRef.current?.cancelDrag(); dragRef.current = null; }}
        onDragOver={(e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); }}
        onDrop={onPhotoDrop}
        role="application" aria-label="Imagination viewport — drag to orbit, click an object to select, drop a photo to twin it">
        <input ref={photoFileRef} type="file" accept="image/*" hidden aria-hidden="true" tabIndex={-1}
          onChange={(e) => { const f = e.target.files?.[0]; if (f) photoToTwin(f); e.target.value = ''; }} />
        <canvas ref={canvasRef} className="spatial-canvas" aria-label="3D scene" />
        {viewErr && <div className="view-fallback">
          {snap?.frame ? <img src={snap.frame} alt="latest render" /> : null}
          <Chip tone="warn">Live 3D unavailable on this device{snap?.frame ? ' — showing the latest render' : ''}</Chip>
        </div>}
        {snap?.materializing && <div className="materializing glass"><span className="pulse" />imagining…</div>}
        {worldStats && <div className="world-stats" aria-label="Streaming stats">
          {worldStats.tiles} tiles · {worldStats.fps} fps · {worldStats.cached} cached{worldStats.quality !== undefined && worldStats.quality < 2 ? ` · reduced quality` : ''}
        </div>}
        {realityStatus && realityStatus.tier !== 'R0' && (
          <div className="world-stats fidelity" aria-label="Fidelity">
            {realityStatus.tracing
              ? `${realityStatus.tier === 'R2' ? 'studio+' : 'studio'} · ${Math.round(realityStatus.samples)} spp`
              : realityStatus.note ?? 'draft light'}
          </div>
        )}
        {world?.challenge && <ChallengeChip world={world} />}
        {/* motion vignette — follows real avatar speed, a comfort
            aid not a decoration; only in Be mode when enabled */}
        {be && comfort.vignette && <div className="be-vignette" style={{ opacity: speedNorm * 0.55 }} aria-hidden="true" />}
        {onboard && world?.generation && !world?.space?.shell && (
          <div className="onboard glass" role="note">
            <span><strong>WASD + drag</strong> to fly · <em>enter the world</em> walks you in ·<br />
              plant something and <em>launch it</em> · <em>take a photo</em> keeps a frame</span>
            <button onClick={dismissOnboard}>got it</button>
          </div>
        )}
        {snap && !snap.hasWorld && !world?.idea && !world?.business && !world?.grounding && !world?.space?.shell && !snap.materializing && chrome && (
          <div className="empty-stage">
            <button className="empty-invite" onClick={() => cmdRef.current?.focus()}>
              <em>What would you like to try?</em>
            </button>
            <div className="empty-starters" role="group" aria-label="Starting points">
              {constructEnabled()
                ? <button className="studio-pill primary" onClick={() => begin(engine, STARTERS[0])}>Build a marble run</button>
                : <button className="studio-pill primary" onClick={() => begin(engine, 'a desk lamp')}>Build a desk lamp</button>}
              <button className="studio-pill" onClick={surprise}>Surprise me</button>
            </div>
          </div>
        )}
      </div>

      {chrome && <>
        {/* top-left: brand + title + save state */}
        <div className="chrome chrome-tl">
          <button className="wordmark" onClick={() => showPanel('projects')}>someday<span className="wordmark-dot">.</span></button>
          <button className="studio-pill" aria-expanded={panel === 'projects'} aria-haspopup="true"
            onClick={() => showPanel(panel === 'projects' ? null : 'projects')}>
            <span className="project-name">{title}</span><span aria-hidden="true">⌄</span>
            <span className={`save-status ${saveState === 'err' ? 'err' : ''}`}>
              {saveState === 'saved' ? 'Saved locally' : saveState === 'err' ? "Couldn't save" : snap?.collab ? 'Shared space' : 'On this device'}
            </span>
          </button>
          <button className="studio-pill" onClick={fresh}>+ New</button>
        </div>
        {panel && <StudioShelf key={panel} mode={panel} title={title} rename={setTitle} query={search}
          close={() => showPanel(null)} fresh={fresh} go={go} actions={[
            ['Objects', () => setOutline(o => !o)],
            ['Edit scene and show tools', () => setToolbox(o => !o)],
            ['Details and versions', () => setDetails(true)],
            ['Photo to twin', () => photoFileRef.current?.click()],
            ['Surprise me', () => runCommand('surprise me')],
            ...STARTERS.map(s => [`Build ${s}`, () => runCommand(s)] as const),
            ['Present', () => setChrome(false)],
            ['Keyboard shortcuts', () => setKeys(true)],
            ['New project', fresh],
            ['Invite a collaborator', () => setTogether(true)],
            ['Share and export', share],
            ['Download project', exportJson],
            ['Go to Gather', () => go('/center')],
            ['Open Yours', () => go('/library')],
            ['Classic tools and captures', () => go('/legacy')],
          ]} />}
        <button className="studio-pill to-gather" onClick={() => go('/center')}>Go to Gather</button>

        {/* top-right: the loop's tools, grouped by what they do —
            history · work with it · send it out · the view */}
        <div className="chrome chrome-tr">
            <span className="chrome-grp" role="group" aria-label="History">
              <Btn variant="icon" tip="Undo" kbd="⌘Z" disabled={!snap?.canUndo} onClick={() => engine.undo()} aria="Undo"><I.IUndo /></Btn>
              <Btn variant="icon" tip="Redo" kbd="⇧⌘Z" disabled={!snap?.canRedo} onClick={() => engine.redo()} aria="Redo"><I.IRedo /></Btn>
            </span>
          <button className="studio-pill" aria-expanded={together} onClick={() => { showPanel(null); setTogether(!together); }}>
            <I.IPeers />Invite{snap?.presence.length ? ` (${snap.presence.length})` : ''}
          </button>
          <button className="studio-pill" aria-label="Share and export" aria-expanded={!!shareLink}
            onClick={() => { showPanel(null); if (!shareLink) share(); }}><I.IShare />Share</button>
          {shareLink && <div className="glass sharepop" role="dialog" aria-label="Share and export">
            <div className="sharepop-head"><strong>Share a copy</strong>
              <button className="btn icon" aria-label="Close" onClick={() => setShareLink(null)}><I.IClose /></button></div>
            <p className="sharepop-note">Anyone with the link can view or remix a copy. Your original stays private.</p>
            <Btn variant="primary" onClick={save} aria="Unveil">Unveil in Gather</Btn>
            <div className="sharepop-link">
              <input readOnly value={shareLink} onFocus={(e) => e.target.select()} aria-label="Share link" />
              <Btn variant="primary" onClick={() => void navigator.clipboard?.writeText(shareLink).then(() => toast('Link copied'), () => toast('Select and copy the link above', { tone: 'warn' }))}>Copy</Btn>
            </div>
            <div className="sharepop-exports">
              <Btn variant="secondary" onClick={capturePng}><I.ICamera /> Save PNG</Btn>
              <Btn variant="secondary" onClick={exportJson}><I.IDownload /> Export JSON</Btn>
              {/* Realize exports — all five artifacts for a build;
                  glTF + drawing for any world with geometry */}
              {world?.idea && ideaDoc
                ? <Btn variant="secondary" onClick={() => void exportMake()} tip="Spec sheet · parts list · drawing · glTF · state — stamped to this revision"><I.IDownload /> Make exports ×5</Btn>
                : objects.length > 0 && <>
                    <Btn variant="secondary" onClick={() => void exportModel('gltf')}>glTF</Btn>
                    <Btn variant="secondary" onClick={() => void exportModel('drawing')}>Drawing</Btn>
                  </>}
            </div>
          </div>}
          {together && snap && <div className="glass sharepop togetherpop" role="dialog" aria-label="Together">
            <div className="sharepop-head"><strong>Together</strong>
              <button className="btn icon" aria-label="Close" onClick={() => setTogether(false)}><I.IClose /></button></div>
            <p className="sharepop-note">{transportKind() === 'lan' ? 'Anyone who can reach this local network link can edit.' : 'Edit together in another tab on this device. Keep this tab open.'}</p>
            <div className="peers" aria-label="Who's here">
              <div className="peer"><span className="peer-dot you" /><span>{snap.me.name}</span><small>you</small></div>
              {snap.presence.map((p) => <div key={p.peer.id} className="peer"><span className="peer-dot" />
                <span>{p.peer.name === 'You' ? 'Someone' : p.peer.name}</span><small>{p.viewing ? `looking at ${p.viewing}` : 'here'}</small></div>)}
              {!snap.presence.length && snap.collab && <p className="quiet">Just you, for now — the link brings someone in.</p>}
            </div>
            {snap.collab && snap.selectedId && (
              <div className="lockbar">
                <Btn variant="secondary" onClick={() => {
                  const mine = snap.locks.some((l) => l.mine && l.target === snap.selectedId);
                  if (mine) engine.unlockSelection(); else if (!engine.lockSelection()) toast('Nothing selected to claim', { tone: 'warn' });
                }}>
                  {snap.locks.some((l) => l.mine && l.target === snap.selectedId) ? 'Release my claim' : 'Claim this for editing'}
                </Btn>
              </div>
            )}
            {snap.collab && snap.locks.length > 0 && (
              <div className="lock-list" aria-label="Edit claims">
                {snap.locks.map((l) => {
                  const name = snap.world.objects.find((o) => o.id === l.target)?.name ?? l.target;
                  return <p key={`${l.target}-${l.owner}`} className="quiet"><em>{l.mine ? 'you' : l.owner}</em> editing {name}</p>;
                })}
              </div>
            )}
            {snap.collabSupported
              ? snap.sharedGate && !snap.sharedGate.open && !snap.collab
                ? <p className="sharepop-note">{snap.sharedGate.reason} — one shared world opens once they're approved.</p>
                : <div className="sharepop-link">
                  {spaceLink
                    ? <><input readOnly value={spaceLink} onFocus={(e) => e.target.select()} aria-label="Invite link" />
                        <Btn variant="primary" onClick={() => void navigator.clipboard?.writeText(spaceLink).then(() => toast('Invite copied'), () => toast('Select and copy the link above', { tone: 'warn' }))}>Copy</Btn></>
                    : <Btn variant="primary" onClick={invite}>Come look at this with me</Btn>}
                </div>
              : <p className="sharepop-note">This browser can’t host a shared space — the copy link still works.</p>}
            {snap.collab && <p className="sharepop-note">Everyone in this space sees every change land — {transportKind() === 'lan' ? 'over the LAN relay (no auth — anyone who can reach it can join)' : 'same device only; add ?relay=ws://host:8790 for LAN sync'}.</p>}
            {snap.talk.length > 0 && <div className="talk-log" aria-label="The conversation">
              {snap.talk.slice(-6).map((l, i) => <p key={l.at + i} className={l.local ? 'local' : ''}><em>{l.local ? l.who : l.who === 'You' ? 'Someone' : l.who}</em> {l.text}</p>)}
            </div>}
            {snap.collab && <div className="sharepop-exports">
              <Btn variant="secondary" onClick={() => { engine.leaveSpace(); setSpaceLink(null); setTogether(false); }}>Leave the space</Btn>
            </div>}
          </div>}
        </div>

        {/* world bar — real ops on a generated world */}
        {world?.generation && !world?.space?.shell && <WorldBar world={world} bus={bus} onPhoto={() => void takePhoto()} />}

        {/* M6 — Build ↔ Be. One world, two ways to stand in it.
            P12 — a placed vehicle adds Drive. */}
        {isWorld && (
          <div className="glass modeswitch" role="tablist" aria-label="Build, Be or Drive">
            <button role="tab" aria-selected={!be && !driving} className={!be && !driving ? 'on' : ''} onClick={() => (be || driving) && leaveWorld()}>Build</button>
            <button role="tab" aria-selected={be && !driving} className={be && !driving ? 'on' : ''} onClick={() => { if (driving) stopDrive(); if (!be) enterWorld(); }}>Be</button>
            {drivableRoot(world) && (
              <button role="tab" aria-selected={driving} className={driving ? 'on' : ''} onClick={() => !driving && void startDrive()}>Drive</button>
            )}
          </div>
        )}

        {/* Phase 5b — Orbit ↔ inside. A built room opens to a
            first-person walkthrough through its door; view-only. */}
        {!isWorld && world?.space?.shell && (
          <div className="glass modeswitch" role="tablist" aria-label="Orbit the room or step inside">
            <button role="tab" aria-selected={!walkMode} className={!walkMode ? 'on' : ''} onClick={() => walkMode && leaveRoom()}>Orbit</button>
            <button role="tab" aria-selected={walkMode} className={walkMode ? 'on' : ''} onClick={() => !walkMode && enterRoom()}>Step inside</button>
          </div>
        )}
        {walkMode && (
          <div className="glass behud" role="status" aria-label="Inside the room">
            <span className="behud-mode">inside</span>
            <span className="behud-keys">WASD / arrows walk · Shift run · Space hop · drag to look (click locks the pointer) · scroll glides · Esc steps out</span>
            <div className="behud-actions">
              <Btn variant="primary" onClick={leaveRoom} aria="Step out of the room">Step out</Btn>
            </div>
          </div>
        )}
        {driving && (
          <div className="glass behud" role="status" aria-label="Driving">
            <span className="behud-mode">drive</span>
            <span className="behud-pos mono">{driveHud ? `${driveHud.kmh.toFixed(0)} km/h · ${driveHud.dist.toFixed(0)} m · ${driveHud.t.toFixed(0)} s` : '…'}</span>
            {driveHud?.beached && <span className="behud-pos">beached — no traction</span>}
            <span className="behud-keys">W/↑ go · S/↓ brake · A/D steer · Esc stops & records</span>
            <div className="behud-actions">
              <Btn variant="primary" onClick={() => { stopDrive(); sayResult('drive recorded — the run replays your hands', true, 4200); }} aria="Stop and record the drive">Stop</Btn>
            </div>
          </div>
        )}
        {be && !driving && (
          <div className="glass behud" role="status" aria-label="Inside the world">
            <span className="behud-mode">{avatarHud?.mode ?? 'walk'}</span>
            <span className="behud-pos mono">{avatarHud ? `${avatarHud.x.toFixed(0)}, ${avatarHud.z.toFixed(0)} · ${avatarHud.y.toFixed(1)} m` : '…'}</span>
            <span className="behud-keys">WASD move · Space jump · Shift run · F fly · drag to look · Esc leave</span>
            <div className="behud-actions">
              <Btn variant="secondary" active={places} onClick={() => setPlaces((p) => !p)} aria="Places">Places</Btn>
              <Btn variant="secondary" active={prefsOpen} onClick={() => { setPrefsOpen((o) => !o); setProfileOpen(false); }} aria="Comfort">Comfort</Btn>
              <Btn variant="secondary" active={profileOpen} onClick={() => { setProfileOpen((o) => !o); setPrefsOpen(false); }} aria="You — identity">You</Btn>
              <Btn variant="secondary" aria="Set spawn here" onClick={() => {
                const a = worldView()?.avatar(); if (!a) return;
                bus.apply({ kind: 'set-spawn', point: { id: 'spawn-default', name: 'home', position: a.position, heading: a.heading } }, 'spawn set here');
                toast('You\'ll start here next time');
              }}>Set spawn here</Btn>
              <Btn variant="primary" onClick={leaveWorld} aria="Leave the world">Leave</Btn>
            </div>
            {places && (
              <div className="behud-places" role="list" aria-label="Places">
                {(world?.spawn?.points ?? []).map((p) => (
                  <button key={p.id} role="listitem" onClick={() => worldView()?.teleport(p.position[0], p.position[2])}>◉ {p.name ?? p.id}</button>
                ))}
                {(world?.deltas?.regions ?? []).map((r) => (
                  <button key={r.id} role="listitem" onClick={() => worldView()?.teleport(r.bounds.x, r.bounds.z)}>◎ {r.name}</button>
                ))}
                {sites.map((s) => (
                  <button key={s.id} role="listitem" onClick={() => worldView()?.teleport(s.x, s.z)}>⌂ {s.size}</button>
                ))}
                {!(world?.spawn?.points?.length || world?.deltas?.regions?.length || sites.length) && <span className="behud-empty">mark a region in Build to teleport to it</span>}
              </div>
            )}
            {prefsOpen && (
              <div className="behud-prefs" role="group" aria-label="Comfort">
                <Slider label="field of view" min={45} max={90} digits={0} value={comfort.fov}
                  onChange={(v) => { const c = { ...comfort, fov: Math.round(v) }; setComfort(c); saveComfort(c); worldView()?.setComfort?.(c); }} />
                <label className="pref-row">
                  <span>head bob</span>
                  <button className={`toggle ${comfort.bob ? 'on' : ''}`} role="switch" aria-checked={comfort.bob}
                    onClick={() => { const c = { ...comfort, bob: !comfort.bob }; setComfort(c); saveComfort(c); worldView()?.setComfort?.(c); }}><span className="knob" /></button>
                </label>
                <label className="pref-row">
                  <span>motion vignette</span>
                  <button className={`toggle ${comfort.vignette ? 'on' : ''}`} role="switch" aria-checked={comfort.vignette}
                    onClick={() => { const c = { ...comfort, vignette: !comfort.vignette }; setComfort(c); saveComfort(c); worldView()?.setComfort?.(c); }}><span className="knob" /></button>
                </label>
                <Btn variant="secondary" onClick={() => { setComfort(COMFORT_PRESET); saveComfort(COMFORT_PRESET); worldView()?.setComfort?.(COMFORT_PRESET); }}>motion-comfort preset</Btn>
                <label className="pref-row">
                  <span>sound</span>
                  <button className={`toggle ${ambience.state.muted ? '' : 'on'}`} role="switch" aria-checked={!ambience.state.muted}
                    onClick={() => { ambience.ensure(); ambience.setMuted(!ambience.state.muted); setTickAudio((x) => x + 1); }}><span className="knob" /></button>
                </label>
                {!ambience.state.muted && (
                  <Slider label="volume" min={0} max={1} step={0.05} value={ambience.state.volume}
                    onChange={(v) => ambience.setVolume(v)} />
                )}
                <p className="pref-note">original procedural audio — no samples, silent on mute</p>
              </div>
            )}
            {profileOpen && (
              <div className="behud-prefs" role="group" aria-label="You — how others see you">
                <label className="pref-row">
                  <span>name</span>
                  <input className="pref-name" defaultValue={me.name === 'You' ? '' : me.name} placeholder="You" maxLength={24}
                    aria-label="Display name"
                    onChange={(e) => setMe(setPresence({ name: e.target.value }))} />
                </label>
                <div className="pref-row">
                  <span>color</span>
                  <div className="pref-swatches">
                    {['#38D6F5', '#7C5CFF', '#FFB454', '#4FDFA8', '#FF7A6E', '#c9ccd1'].map((c) => (
                      <button key={c} className={`mat-swatch ${me.color === c ? 'sel' : ''}`} style={{ background: c }}
                        aria-label={`Color ${c}`} onClick={() => setMe(setPresence({ color: c }))} />
                    ))}
                  </div>
                </div>
                <div className="pref-row">
                  <span>form</span>
                  <div className="seg">
                    {(['figure', 'orb', 'monolith'] as const).map((e) => (
                      <button key={e} className={(me.emblem ?? 'figure') === e ? 'on' : ''}
                        onClick={() => setMe(setPresence({ emblem: e }))}>{e}</button>
                    ))}
                  </div>
                </div>
                <p className="pref-note">others in a shared space see your name, color and gaze — you stay first-person</p>
              </div>
            )}
          </div>
        )}

        {/* tool rail — object tools for scenes, world brushes for generated worlds */}
        {!be && (toolbox || isWorld || selObj) && <div className="glass tool-rail" role="toolbar" aria-label="Tools">
          <Btn variant="icon" tip="Select / fly" kbd="V" active={tool === 'select'} onClick={() => setTool('select')} aria="Select tool"><I.ISelect /></Btn>
          {!isWorld && <>
            <Btn variant="icon" tip="Rotate (drag the ring)" kbd="R" active={tool === 'rotate'} onClick={() => setTool('rotate')} aria="Rotate tool"><I.IRotate /></Btn>
            <Btn variant="icon" tip="Duplicate (⌥-drag)" kbd="D" active={tool === 'duplicate'} onClick={() => setTool('duplicate')} aria="Duplicate tool"><I.IDuplicate /></Btn>
          </>}
          {isWorld && <>
            <Btn variant="icon" tip="Raise terrain (drag)" active={tool === 'raise'} onClick={() => setTool(tool === 'raise' ? 'select' : 'raise')} aria="Raise terrain brush"><I.IRaise /></Btn>
            <Btn variant="icon" tip="Lower terrain (drag)" active={tool === 'lower'} onClick={() => setTool(tool === 'lower' ? 'select' : 'lower')} aria="Lower terrain brush"><I.ILower /></Btn>
            <Btn variant="icon" tip="Lake (paint water)" active={tool === 'lake'} onClick={() => setTool(tool === 'lake' ? 'select' : 'lake')} aria="Lake brush"><I.ILake /></Btn>
            <Btn variant="icon" tip="Mark a region (click)" active={tool === 'region'} onClick={() => setTool(tool === 'region' ? 'select' : 'region')} aria="Region tool"><I.IRegion /></Btn>
          </>}
          <div className="sep" />
          <Btn variant="icon" tip="Reset view" kbd="0" onClick={() => viewRef.current?.resetView()} aria="Reset camera"><I.ITarget /></Btn>
          <Btn variant="icon" tip="Objects" active={outline} onClick={() => setOutline((o) => !o)} aria="Object list"><I.ILibrary /></Btn>
        </div>}

        {/* regions strip — named places + honest regen controls */}
        {isWorld && !be && (world?.deltas?.regions.length ?? 0) > 0 && (
          <div className="glass regionbar" role="list" aria-label="Named regions">
            {world!.deltas!.regions.map((r) => (
              <span key={r.id} className="region-chip" role="listitem">
                <input value={r.name} aria-label={`Rename ${r.name}`}
                  onChange={(e) => bus.apply({ kind: 'name-region', region: { ...r, name: e.target.value } }, 'renamed region')} />
                <button title={`Regenerate ${r.name}`} aria-label={`Regenerate ${r.name}`}
                  onClick={() => bus.apply({ kind: 'regen-region', regionId: r.id }, `regenerated ${r.name}`)}>⟳</button>
                <button title={`Fly to ${r.name}`} aria-label={`Fly to ${r.name}`}
                  onClick={() => worldView()?.flyTo(r.bounds.x, r.bounds.z, Math.max(r.bounds.w, r.bounds.h) * 0.8)}>◎</button>
                <button title={`Remove ${r.name}`} aria-label={`Remove ${r.name}`}
                  onClick={() => bus.apply({ kind: 'remove-delta', section: 'regions', id: r.id }, `removed ${r.name}`)}>✕</button>
              </span>
            ))}
          </div>
        )}

        {/* contextual bar — actions on the selection */}
        {selObj && <div className="glass selbar" role="toolbar" aria-label={`Actions for ${selObj.name}`}>
          <span className="selbar-who">{selObj.name}</span>
          <Btn variant="icon" tip="Focus" kbd="F" onClick={() => viewRef.current?.frameEntity(selObj.id)} aria={`Focus ${selObj.name}`}><I.ITarget /></Btn>
          <Btn variant="icon" tip="Rotate mode" kbd="R" active={tool === 'rotate'} onClick={() => setTool(tool === 'rotate' ? 'select' : 'rotate')} aria="Rotate mode"><I.IRotate /></Btn>
          <Btn variant="icon" tip="Duplicate" kbd="D" onClick={() => engine.gesture([{ type: 'duplicate-entity', id: selObj.id }], `another ${selObj.name}`)} aria="Duplicate"><I.IDuplicate /></Btn>
          <Btn variant="icon" tip="Reset position" onClick={() => bus.apply({ kind: 'reset-position', id: selObj.id }, `reset ${selObj.name}`)} aria="Reset position"><I.IReset /></Btn>
          {selObj.parent && <Btn variant="icon" tip="Detach" onClick={() => bus.apply({ kind: 'detach', id: selObj.id }, `detached ${selObj.name}`)} aria="Detach"><I.IBranch /></Btn>}
          <Btn variant="icon" tip="Delete" kbd="⌫" onClick={() => { bus.apply({ kind: 'delete-entity', id: selObj.id }, `removed ${selObj.name}`); toast(`Removed ${selObj.name}`, { action: { label: 'Undo', run: () => engine.undo() } }); }} aria="Delete"><I.IDelete /></Btn>
        </div>}

        {/* object list */}
        {outline && !be && <div className="glass outline" role={objects.length ? 'tree' : 'group'} aria-label="Scene objects">
          <div className="outline-head"><span>OBJECTS</span><span>{objects.length}</span></div>
          <div className="outline-list">
            {objects.map((o) => (
              <button key={o.id} role="treeitem" className={`outline-row ${snap?.selectedId === o.id ? 'sel' : ''}`}
                onClick={() => engine.selectEntity(o.id)}
                onDoubleClick={() => { engine.selectEntity(o.id); viewRef.current?.frameEntity(o.id); }}>
                <span className="ico"><I.ISelect /></span>{o.name}
              </button>
            ))}
            {!objects.length && <div className="outline-row" style={{ color: 'var(--fg-2)' }}>empty scene</div>}
          </div>
        </div>}

        {/* inspector */}
        {!be && (selObj || toolbox) && <div className="glass inspector" role="complementary" aria-label="Inspector">
          <div className="inspector-head">
            <strong>{selected ? selected.name : 'Scene'}</strong>
            <small>{selected ? (selObj?.material ?? selected.kind) : world?.subject ?? 'nothing selected'}</small>
          </div>
          {selObj && <>
            <div className="insp-sec">
              <h4>Transform</h4>
              <div className="insp-grid">
                <Scrubber label="x" value={selObj.offset?.[0] ?? 0} step={0.02} unit="m"
                  onChange={(v) => bus.apply({ kind: 'transform-entity', id: selObj.id, delta: [v - (selObj.offset?.[0] ?? 0), 0, 0] }, 'moved x')} />
                <Scrubber label="z" value={selObj.offset?.[2] ?? 0} step={0.02} unit="m"
                  onChange={(v) => bus.apply({ kind: 'transform-entity', id: selObj.id, delta: [0, 0, v - (selObj.offset?.[2] ?? 0)] }, 'moved z')} />
                <Scrubber label="°" value={(selObj.rotateY ?? 0) * 180 / Math.PI} step={1}
                  onChange={(v) => bus.apply({ kind: 'transform-entity', id: selObj.id, rotateY: (v - (selObj.rotateY ?? 0) * 180 / Math.PI) * Math.PI / 180 }, 'turned')} />
              </div>
              <div style={{ marginTop: 8 }}>
                <Slider label="scale" min={0.4} max={2.5} value={selObj.sizeScale ?? 1}
                  onChange={(v) => bus.apply({ kind: 'transform-entity', id: selObj.id, scale: v / (selObj.sizeScale ?? 1) }, 'resized')} />
              </div>
            </div>
            {selObj.descriptors?.length > 0 && <div className="insp-sec">
              <h4>Descriptors</h4>
              <div className="desc-chips">{selObj.descriptors.map((d) => <Chip key={d}>{d}</Chip>)}</div>
            </div>}
            <div className="insp-sec">
              <h4>Material</h4>
              <div className="mat-swatches">
                {MATS.map((m) => (
                  <button key={m.id} className={`mat-swatch ${selObj.material === m.id ? 'sel' : ''}`}
                    style={{ background: m.css }} title={m.label} aria-label={m.label}
                    onClick={() => bus.apply({ kind: 'set-material', id: selObj.id, material: m.id }, `${selObj.name} → ${m.label}`)} />
                ))}
              </div>
            </div>
            <div className="insp-sec">
              <h4>Actions</h4>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <Btn variant="secondary" tip="Duplicate" onClick={() => engine.gesture([{ type: 'duplicate-entity', id: selObj.id }], `another ${selObj.name}`)}><I.IDuplicate /> Copy</Btn>
                <Btn variant="secondary" tip="Reset position" onClick={() => bus.apply({ kind: 'reset-position', id: selObj.id }, `reset ${selObj.name}`)}><I.IReset /> Reset</Btn>
                <Btn variant="secondary" tip="Delete" onClick={() => { bus.apply({ kind: 'delete-entity', id: selObj.id }, `removed ${selObj.name}`); toast(`Removed ${selObj.name}`, { action: { label: 'Undo', run: () => engine.undo() } }); }}><I.IDelete /> Delete</Btn>
                {!movable && <Chip tone="warn" title="this part is param-owned">plan-owned</Chip>}
              </div>
            </div>
          </>}
          {!selObj && world?.simParams && Object.keys(world.simParams).length > 0 && (
            <div className="insp-sec">
              <h4>Initial conditions</h4>
              {Object.entries(world.simParams).map(([k, v]) => (
                <Slider key={k} label={k} min={0} max={k === 'tilt' ? 45 : 3 * Math.abs(v) || 10} value={v}
                  onChange={(nv) => bus.apply({ kind: 'set-param', key: k, value: nv }, `${k} → ${nv}`)} />
              ))}
            </div>
          )}
          {/* atmosphere — object scenes get the same real ops the
              voice path uses; worlds carry these in WorldBar */}
          {!selObj && !isWorld && world && (
            <div className="insp-sec">
              <h4>Atmosphere</h4>
              <div className="seg" role="group" aria-label="Time of day">
                {([['midday', 'day'], ['golden-hour', 'golden'], ['night', 'night']] as const).map(([v, l]) => (
                  <button key={v} className={world.environment?.timeOfDay === v ? 'on' : ''}
                    onClick={() => bus.apply({ kind: 'set-environment', field: 'time', value: v }, `${l} light`)}>{l}</button>
                ))}
              </div>
              <div className="seg" role="group" aria-label="Weather" style={{ marginTop: 6 }}>
                {(['clear', 'overcast', 'rain'] as const).map((v) => (
                  <button key={v} className={(world.environment?.weather ?? 'clear') === v ? 'on' : ''}
                    onClick={() => bus.apply({ kind: 'set-environment', field: 'weather', value: v }, `${v} skies`)}>{v}</button>
                ))}
              </div>
            </div>
          )}
        </div>}

        {/* command bar */}
        <div className="command">
          {cmdResult && <div className="command-result" style={snap?.ideaReadback ? { bottom: 'calc(100% + 44px)' } : undefined}><Chip tone="spark">{cmdResult.text} {cmdResult.undoable && <button onClick={() => engine.undo()} style={{ color: 'var(--spark-b)', fontWeight: 600 }}>Undo</button>}</Chip></div>}
          {snap?.ideaReadback && <div className="command-result"><Chip tone="spark">{snap.ideaReadback.text}{snap.ideaReadback.alternate ? ` · or ${snap.ideaReadback.alternate}` : ''} {snap.ideaReadback.canUndo && <button onClick={() => engine.ideaUndo()} style={{ color: 'var(--spark-b)', fontWeight: 600 }}>Undo</button>}</Chip></div>}
          {/* what the build assumed — visible defaults the person can change */}
          {!!snap?.assumed?.length && (
            <div className="assumed-line" title="defaults the build assumed — say the word to change any of them">
              assumed: {snap.assumed.join(' · ')}
            </div>
          )}
          {/* the system proposes next ops — each chip is a real utterance.
              The Purchase bar rides the same row: a Makeable design
              always shows its price and its date on the affordance. */}
          {((snap?.nextOps?.length ?? 0) > 0 || quote) && (
            <div className="nextops" role="group" aria-label="Next steps">
              {snap?.accuracyLabel && (
                <span className={`chip acc-${snap.accuracyLabel}`} title="how the dimensions were produced">{snap.accuracyLabel}</span>
              )}
              {quote && (
                <button className="chip actionable make-cta" title="the quote comes from the maker's price book — approval freezes this revision"
                  onClick={() => setRealize(true)}>
                  Make it — {money(quote.totalCents)} · ships {fmtDate(quote.shipBy)}
                </button>
              )}
              {snap?.nextOps?.map((op) => (
                <button key={op} className="chip actionable" onClick={() => { runCommand(op); }}>{op}</button>
              ))}
            </div>
          )}
          <AppDock space="create" label="Someday spaces — command"
            wrapClass="command-dock" dockClass="command-inner" formClass="command-form"
            inputRef={cmdRef} placeholder={snap?.hasWorld ? 'What would you like to change?' : 'What would you like to make?'}
            before={<button type="button" className="find-tools" aria-expanded={panel === 'tools'}
              onClick={() => showPanel(panel === 'tools' ? null : 'tools')}><I.IDetails />Tools</button>}
            onSubmit={(t) => {
              const a = routeUniversal(t);
              if (/^(?:new(?: project| idea| thing)?|start over|clear(?: it| this| the idea)?|reset)$/i.test(t)) { fresh(); return; }
              if (a.kind === 'space') { if (a.to !== '/') go(a.to); }
              else if (/^open (?:my )?/i.test(t) && !/^open (?:the )?(?:door|window|room)\b/i.test(t)) {
                const q = t.replace(/^open (?:my )?/i, '');
                const hits = listProjects().filter(p => p.name.toLowerCase().includes(q.toLowerCase()));
                if (hits.length === 1) go(`/play/${hits[0].id}`);
                else showPanel('projects', q);
              }
              else if (/^invite(?: a friend)?$/i.test(t)) { showPanel(null); setTogether(true); }
              else if (!snap?.hasWorld && /^(?:build )?(?:a )?marble run[.!]?$/i.test(t)) begin(engine, t);
              else runCommand(t);
            }}
            trailing={<>
              {snap?.micSupported && (
                <Btn variant="icon" tip={snap.listening ? 'Stop listening' : 'Speak — voice command'} active={snap.listening}
                  onClick={() => engine.toggleMic()} aria={snap.listening ? 'Stop listening' : 'Voice input'}><I.IMic /></Btn>
              )}
              <span className="command-hint">/ or ⌘K</span>
            </>} />
        </div>

        {/* playback dock — the physics runtime chrome */}
        {world && snap && <Dock engine={engine} snap={snap} world={world} />}

        {/* the Realize sheet — quote → approval/freeze → deposit →
            proof check → balance → payout → provenance card */}
        {world?.idea && ideaDoc && (
          <RealizePanel world={world} doc={ideaDoc} open={realize}
            orderable={snap?.accuracyLabel === 'makeable'}
            onClose={() => setRealize(false)} />
        )}

        {/* spec & sources — grounded creation shows its provenance
            before it builds */}
        {world?.grounding?.mode === 'grounded' && <GroundingPanel engine={engine} g={world.grounding} />}

        {/* the ledger — an authored business model is a view:
            tiers, costs and the totals the solver computes */}
        {world?.business && <BusinessPanel world={world} />}

        {/* alternates tray — pick a direction; the unchosen stay
            in the version graph as their own branches */}
        {snap?.alternates && snap.alternates.length > 0 && (
          <div className="alttray" role="dialog" aria-label="Choose a direction">
            <div className="alttray-cards">
              {snap.alternates.map((n) => (
                <button key={n.id} className="altcard glass" onClick={() => engine.chooseAlternate(n.id)}>
                  {n.frame ? <img src={n.frame} alt="" /> : <span className="altcard-ph" />}
                  <strong>{n.world.direction ?? n.label}</strong>
                </button>
              ))}
            </div>
            <Btn variant="secondary" onClick={() => engine.dismissAlternates()}>keep the current one</Btn>
          </div>
        )}

        {/* details drawer */}
        <Drawer open={details} title="Details" onClose={() => setDetails(false)}>
          <div className="insp-sec" style={{ border: 'none', padding: 0 }}>
            <h4>State</h4>
            <div style={{ color: 'var(--fg-2)', fontSize: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span>channel — {snap?.channel}</span>
              <span>objects — {objects.length}</span>
              <span>runs — {world?.simulations?.length ?? 0}</span>
              <span>versions — {snap?.versions.length ?? 0}</span>
            </div>
          </div>
          <div className="insp-sec" style={{ border: 'none', padding: 0 }}>
            <h4>Run history</h4>
            {(world?.simulations ?? []).map((s, i) => (
              <button key={s.id} className="outline-row" onClick={() => engine.viewSim(s.id)}>
                run {i + 1} · {s.model} {typeof s.metrics?.flightT === 'number' ? `· ${(s.metrics.flightT as number).toFixed(1)}s` : ''}
              </button>
            ))}
            {!(world?.simulations?.length) && <div style={{ color: 'var(--fg-2)', fontSize: 12 }}>no runs yet — say “release the marble”</div>}
          </div>
          <div className="insp-sec" style={{ border: 'none', padding: 0 }}>
            <h4>Versions</h4>
            <div className="ver-list">
              {[...(snap?.versions ?? [])].reverse().map((v) => (
                <button key={v.id} className={`outline-row ver-row ${v.active ? 'sel' : ''}`}
                  onClick={() => engine.restoreVersion(v.id)}>
                  <span className="ver-idx">v{v.index}</span>
                  <span className="ver-label">{v.label}</span>
                  {v.saved && <Chip tone="spark">saved</Chip>}
                  {v.branch !== 'main' && <small className="ver-branch">{v.branch}</small>}
                </button>
              ))}
              {!(snap?.versions.length) && <div style={{ color: 'var(--fg-2)', fontSize: 12 }}>versions appear as you shape the idea</div>}
            </div>
          </div>
          <div className="insp-sec" style={{ border: 'none', padding: 0 }}>
            <h4>Directions</h4>
            {(snap?.branches ?? []).map((b) => (
              <button key={b.id} className={`outline-row ver-row ${b.active ? 'sel' : ''}`}
                onClick={() => engine.restoreVersion(b.headId)}>
                <span className="ver-label">{b.label}</span>
                <small className="ver-branch">{b.count} versions{b.active ? ' · current' : ''}</small>
              </button>
            ))}
            <Btn variant="secondary" onClick={() => engine.type('another version')}><I.IBranch /> New direction</Btn>
          </div>
          {readOnly && <Chip tone="warn">read-only shared view</Chip>}
        </Drawer>

        {/* shortcuts — every row is a real binding above */}
        {keys && (
          <div className="glass keysheet" role="dialog" aria-label="Keyboard shortcuts">
            <div className="keysheet-head"><strong>Shortcuts</strong>
              <button className="btn icon" aria-label="Close" onClick={() => setKeys(false)}><I.IClose /></button></div>
            <div className="keysheet-grid">
              <kbd>/ or ⌘K</kbd><span>command bar</span>
              <kbd>Alt P</kbd><span>hide the interface</span>
              <kbd>⌘Z ⇧⌘Z</kbd><span>undo · redo</span>
              <kbd>Esc</kbd><span>deselect{isWorld ? ' · leave the world' : ''}</span>
              <kbd>V R D</kbd><span>select · rotate · duplicate tools</span>
              <kbd>F / 0</kbd><span>focus selection · reset view</span>
              <kbd>⌫</kbd><span>delete selection</span>
              <kbd>Space</kbd><span>play / pause a recorded run</span>
              <kbd>drag</kbd><span>move · ⌥ copy · ⇧ turn</span>
              <kbd>?</kbd><span>this panel</span>
            </div>
            {isWorld && <p className="keysheet-note">Inside the world: WASD move · Space jump · Shift run · F fly · drag to look · Esc leaves</p>}
          </div>
        )}
      </>}

      {/* present mode — only this affordance survives; Tab or click returns */}
      {!chrome && (
        <button className="present-exit" onClick={() => setChrome(true)} aria-label="Show interface (Alt P)">
          <I.IFrame /> <span>interface</span> <kbd>Alt P</kbd>
        </button>
      )}

      {/* the Unveiling — save's other half: the creation is frozen,
          offered an address, or kept private. Lives outside the
          chrome toggle — the film plays whether the interface is
          dressed or not */}
      {unveil && world && (
        <Unveil world={world} initialTitle={title} creator={me.name}
          parentSlug={lineageFor(projectId).parentSlug}
          lineage={lineageFor(projectId).lineage}
          doc={ideaDoc ?? undefined}
          posterFor={posterFor} runArc={runArc}
          onClose={() => setUnveil(false)} />
      )}
    </div>
  );
}

/** M11 — the declared goal against the latest recorded run.
    Units come from the metric itself; "no run yet" is honest. */
function ChallengeChip({ world }: { world: import('../core/types').WorldState }) {
  const c = world.challenge!;
  const v = challengeVerdict(world);
  const fmt = (x: number) =>
    c.metric === 'apogee' ? (x >= 1000 ? `${(x / 1000).toFixed(x % 1000 ? 1 : 0)} km` : `${Math.round(x)} m`)
    : c.metric === 'maxVelocity' ? `${x.toFixed(0)} m/s`
    : c.metric === 'maxAcceleration' ? `${x.toFixed(1)} g`
    : c.metric === 'duration' ? `${x.toFixed(1)} s`
    : `${x}`;
  const dir = c.direction === 'at-least' ? '≥' : '≤';
  return (
    <div className="world-stats challenge" aria-label="Challenge" title={c.label ?? ''}>
      goal {c.metric} {dir} {fmt(c.target)}
      {v ? ` · ${v.met ? 'met ✓' : `top ${fmt(v.value)}`}` : ' · no run yet'}
    </div>
  );
}
