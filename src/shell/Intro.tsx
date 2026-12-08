// SOMEDAY INTRO — the cinematic threshold. First person only:
// threshold → headset entry → the dawn city → doorways → scroll.
// Three.js lazy-loads after Enter; without WebGL the 2D fallback
// paints the same scene. Returning visitors land on the doorways
// (localStorage), a seen-this-session flag or saved work routes
// to the classic entry (which carries Continue).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRoute } from './route';
import { WORLD_PRESETS } from '../world/presets';
import { markIntroSeen, introReturning } from './intro-gate';
import { createIntroFallback, type IntroScene } from './intro-fallback';
import { setIntroSound, bootTone, arriveChord } from './intro-sound';
import type { SavedProject } from '../state/projects';
import './intro.css';

const markSeen = markIntroSeen;

const mq = (q: string) => typeof window !== 'undefined' && window.matchMedia(q).matches;

function useReduced() { const [v] = useState(() => mq('(prefers-reduced-motion: reduce)')); return v; }
function useMobile() { const [v] = useState(() => mq('(max-width: 760px)')); return v; }

function webglOK(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch { return false; }
}
function lowPowerSync(): boolean {
  const n = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  return !!(n.connection?.saveData) || (n.hardwareConcurrency ?? 8) <= 4 || (n.deviceMemory ?? 8) <= 2;
}

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));

/** act changes go to the perf overlay when it's listening */
const emitAct = (name: string) =>
  (window as unknown as { __PERF?: { act?: (n: string) => void } }).__PERF?.act?.(name);

// real destinations — every card below runs the actual pipeline
const SECTIONS: { title: string; blurb: string; cards: { label: string; note?: string; to: string; demo?: boolean }[] }[] = [
  {
    title: 'Impossible machines',
    blurb: 'Describe a mechanism; get a working one with real physics.',
    cards: [
      { label: 'Ball-to-basket launcher', note: 'dial the shot in', to: '/play?idea=' + encodeURIComponent('a machine that launches a ball into a basket') },
      { label: 'Tower topple', note: 'find the push that does it', to: '/play?idea=' + encodeURIComponent('build me a block tower I can knock down') },
      { label: 'Marble run', note: 'playable physics', to: '/play?idea=' + encodeURIComponent('a marble run') },
    ],
  },
  {
    title: 'Future architecture',
    blurb: 'Places you can walk into — then change with your hands.',
    cards: [
      { label: 'Cliffside museum', note: 'interior + grounds', to: '/play?idea=' + encodeURIComponent('a cliffside museum at golden hour') },
      { label: 'Rainy port town', note: 'weather + light', to: '/play?idea=' + encodeURIComponent('a rainy port town under neon') },
    ],
  },
  {
    title: 'Other worlds',
    blurb: 'Whole terrains from a sentence. Each card opens a real starting point.',
    cards: WORLD_PRESETS.map((p) => ({ label: p.label, note: p.note, to: `/play?world=${p.id}` })),
  },
  {
    title: 'Product concepts',
    blurb: 'Objects at real dimensions — grounded when the data exists.',
    cards: [
      { label: 'Sparkling water brand', note: 'label, cap, counter, photo', to: '/play?idea=' + encodeURIComponent('a premium sparkling water brand') },
      { label: 'MX-5 to real specs', note: 'grounded — retrieved data', to: '/play?idea=' + encodeURIComponent('a 2024 Mazda MX-5 to real specs') },
    ],
  },
];

export function Intro({ onDone, onEnter }: { onDone: () => void; onEnter?: () => void }) {
  const { navigate } = useRoute();
  const reduced = useReduced();
  const mobile = useMobile();
  const returning = useMemo(() => introReturning(), []);
  const [phase, setPhase] = useState<'threshold' | 'entering' | 'world'>(returning ? 'world' : 'threshold');
  const [overlay, setOverlay] = useState<'made' | 'makers' | null>(null);
  const [audioOn, setAudioOn] = useState(false);
  const [saved, setSaved] = useState<SavedProject[] | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);   // painted fallback — always live
  const glCanvasRef = useRef<HTMLCanvasElement>(null); // WebGL city — fades in over it
  const sceneRef = useRef<IntroScene | null>(null);
  const doorsRef = useRef<HTMLDivElement>(null);

  // the battery API can report low power after mount — fold it in
  const [battLow, setBattLow] = useState(false);
  useEffect(() => {
    const nav = navigator as Navigator & { getBattery?: () => Promise<{ level: number; charging: boolean }> };
    nav.getBattery?.().then((b) => { if (!b.charging && b.level <= 0.2) setBattLow(true); }).catch(() => {});
  }, []);
  const useGL = useMemo(() => webglOK() && !lowPowerSync() && !battLow, [battLow]);
  const revealRef = useRef(returning ? 1 : 0);
  const progressRef = useRef(0);

  // saved designs — lazy: the persistence stack never enters the
  // entry chunk; the doorway + the last scroll section need it
  useEffect(() => {
    let live = true;
    void import('../state/projects').then((m) => { if (live) setSaved(m.listProjects()); }).catch(() => {});
    return () => { live = false; };
  }, []);

  // scene plumbing — the painted fallback mounts instantly so a world
  // is always behind the chrome; the WebGL city swaps in when ready
  const setScene = (s: IntroScene) => {
    sceneRef.current?.dispose();
    sceneRef.current = s;
    s.setReveal(revealRef.current);
    s.setProgress(progressRef.current);
  };

  useEffect(() => {
    if (canvasRef.current) setScene(createIntroFallback(canvasRef.current, { reduced }));
    (window as unknown as { __INTRO_FALLBACK?: boolean }).__INTRO_FALLBACK = !useGL;
    (window as unknown as { __INTRO_SCENE?: unknown }).__INTRO_SCENE = () => sceneRef.current?.stats();
    emitAct(phase === 'world' ? 'doorways' : 'threshold');
    return () => { sceneRef.current?.dispose(); sceneRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced, useGL]);

  // lazy-load the WebGL city; returns the live scene (fallback if it fails)
  const loadingRef = useRef<Promise<IntroScene | null> | null>(null);
  const loadWorld = useCallback((): Promise<IntroScene | null> => {
    if (!useGL || loadingRef.current) return loadingRef.current ?? Promise.resolve(sceneRef.current);
    loadingRef.current = (async () => {
      try {
        const [{ createIntroWorld }, { three }] = await Promise.all([
          import('./intro-world'), import('../space/render'),
        ]);
        const T = await three();
        if (glCanvasRef.current) {
          setScene(await createIntroWorld(T, glCanvasRef.current, { mobile, reduced }));
          glCanvasRef.current.classList.add('on'); // crossfade painted → real
        }
      } catch { /* fallback painting stays — the world is still there */ }
      return sceneRef.current;
    })();
    return loadingRef.current;
  }, [useGL, mobile, reduced]);

  // returning visitors already landed on the doorways — warm the
  // city behind them in the background
  useEffect(() => {
    if (phase === 'world' && useGL) void loadWorld();
  }, [phase, useGL, loadWorld]);

  const setReveal = (r: number) => { revealRef.current = r; sceneRef.current?.setReveal(r); };
  const setProgress = (p: number) => { progressRef.current = p; sceneRef.current?.setProgress(p); };

  const toWorld = useCallback(() => {
    markSeen();
    setReveal(1);
    sceneRef.current?.setLens?.({ distort: 0, ca: 0, blur: 0, vig: 0, glare: 0, leak: 0, gain: 1 });
    if (useGL) void loadWorld();
    emitAct('doorways');
    setPhase('world');
  }, [useGL, loadWorld]);

  // The entry timeline — one rAF drives every parameter so optics,
  // FOV, reveal and head motion stay in sync. ~5.4 s, four acts:
  //   seat  (0–1.8 s)   the headset eases up — slow lift, titanium rim
  //   seal  (1.8–2.6 s) the gasket seals — chromatic fringe, gone by 2.2 s
  //   boot  (2.6–5.0 s) the display powers on — First-Light horizon, bloom
  //   arrive(5.0–5.4 s) optics relax — direct render takes over, no cut
  const SEAT = 1800, SEAL = 2600, BOOT = 5000, END = 5400;
  const enter = async () => {
    onEnter?.(); // prefetch the app chunk behind the flythrough
    setPhase('entering');
    emitAct('seat');
    void loadWorld(); // same camera all the way through — no cut at handoff
    if (reduced) {
      setReveal(1);
      setTimeout(() => { emitAct('doorways'); setPhase('world'); }, 450);
      return;
    }
    // sound cues fire only if the toggle is on when they land —
    // scheduled here so toggling mid-entry still catches them
    setTimeout(bootTone, SEAL);    // one low warm tone while the display boots
    setTimeout(arriveChord, BOOT); // one soft chord on arrival
    const sc = () => sceneRef.current;
    const io = (x: number) => x * x * (3 - 2 * x);                                   // smoothstep
    const eio = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2); // committed middle, soft settle
    const eo = (x: number) => 1 - Math.pow(1 - x, 3);                                // slow start feel inverted
    const t0 = performance.now();
    let lastAct = 'seat';
    // low-power tripwire — if the entry can't hold 30 fps for its
    // first 2 s, crossfade straight to the doorways
    let frames = 0, fpsChecked = false;
    const seg = (now: number, a: number, b: number, v0: number, v1: number, e = io) =>
      v0 + (v1 - v0) * e(clamp((now - a) / (b - a)));
    const step = (now: number) => {
      // the loop lives only while the 'entering' class does — Escape
      // (toWorld) or unmount removes it and the timeline dies here
      if (!rootRef.current?.classList.contains('entering')) return;
      const el = now - t0;
      frames++;
      if (!fpsChecked && el > 2000) {
        fpsChecked = true;
        if (frames / (el / 1000) < 30) { toWorld(); return; }
      }
      const act = el < SEAT ? 'seat' : el < SEAL ? 'seal' : el < BOOT ? 'boot' : 'arrive';
      if (act !== lastAct) { lastAct = act; emitAct(act); }
      // FOV — tightens as the lenses close over the eyes, then opens
      // with the world. Slow to commit, then a long soft release.
      const fov = el < SEAT ? seg(el, 0, SEAT, 58, 34, eio)
        : el < SEAL ? 34
        : seg(el, SEAL, BOOT, 34, 72, eio);
      sc()?.setFov?.(fov);
      // the display stays dark through the seal — then resolves
      setReveal(el < SEAL ? 0 : seg(el, SEAL, BOOT - 300, 0, 1, eio));
      // optics — distortion peaks while the lenses seat, then relaxes
      const distort = el < SEAT ? seg(el, 0, SEAT, 0, 1, eo)
        : el < SEAL ? 1
        : seg(el, SEAL, END, 1, 0, eio);
      // chromatic fringe — only while the gasket seals; gone by 2.2 s
      const ca = el < SEAT ? seg(el, 0, SEAT, 0, 0.9, eo) : seg(el, SEAT, 2200, 0.9, 0, io);
      // focus rack — blurry when the display lights, sharp by arrival
      const blur = el < SEAL ? 1 : seg(el, SEAL + 350, BOOT - 500, 1, 0, eio);
      // vignette — soft, holds through the seal then relaxes
      const vig = el < SEAT ? seg(el, 0, SEAT, 0.3, 0.85, eo) : seg(el, SEAT, END, 0.85, 0, eio);
      const glare = el < SEAL ? seg(el, SEAL - 500, SEAL + 300, 0, 0.9, eio)
        : seg(el, SEAL + 300, BOOT, 0.9, 0, io);
      const leak = el < SEAT ? seg(el, 500, SEAT, 1, 0.55, io) : seg(el, SEAT, SEAL, 0.55, 0, io);
      // boot — powers on dark, gentle brightness ramp with a short
      // exposure bloom that settles, mirroring a real display warmup
      const gain = el < SEAL ? 0.1
        : el < SEAL + 700 ? seg(el, SEAL, SEAL + 700, 0.1, 1.09, eo)
        : seg(el, SEAL + 700, BOOT, 1.09, 1, io);
      sc()?.setLens?.({ distort, ca, blur, vig, glare, leak, gain });
      // breath only arrives with the world — no camera shake in the seat
      sc()?.setBreath?.(seg(el, BOOT, END + 600, 0, 1, io));
      sc()?.setDip?.(el < SEAT ? seg(el, 900, SEAT, 0, 0.55, eio) : seg(el, SEAT, SEAT + 700, 0.55, 0, io));
      if (el < END) requestAnimationFrame(step);
      else {
        sc()?.setLens?.({ distort: 0, ca: 0, blur: 0, vig: 0, glare: 0, leak: 0, gain: 1 });
        sc()?.setDip?.(0);
        emitAct('city');
      }
    };
    requestAnimationFrame(step);
    setTimeout(() => { if (rootRef.current?.classList.contains('entering')) { emitAct('doorways'); setPhase('world'); } }, END);
  };

  // keyboard: Enter on threshold handled by button; during the entry any of
  // Escape/Enter/Space jumps to arrival; Escape always bails forward
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (phase === 'entering') {
        if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toWorld(); }
        return;
      }
      if (e.key !== 'Escape') return;
      if (overlay) { setOverlay(null); return; }
      if (phase === 'world') { markSeen(); onDone(); }
      else toWorld();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, overlay, onDone, toWorld]);

  // focus the first action once the doors appear
  useEffect(() => {
    if (phase === 'world') doorsRef.current?.querySelector<HTMLElement>('.intro-cta')?.focus({ preventScroll: true });
  }, [phase]);

  // scroll → camera (desktop, full motion) + section reveal (everyone)
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const secs = Array.from(root.querySelectorAll('.intro-section'));
    const io = new IntersectionObserver((es) => {
      es.forEach((e) => e.target.classList.toggle('on', e.isIntersecting));
    }, { root, threshold: 0.35 });
    secs.forEach((s) => io.observe(s));
    const onScroll = () => {
      root.classList.toggle('scrolled', root.scrollTop > 140);
      if (reduced || mobile) return;
      const vh = root.clientHeight;
      const p = clamp((root.scrollTop - vh * 0.8) / (root.scrollHeight - vh * 1.6));
      setProgress(p);
    };
    root.addEventListener('scroll', onScroll, { passive: true });
    return () => { io.disconnect(); root.removeEventListener('scroll', onScroll); };
  }, [reduced, mobile, phase]);

  const skipLabel = phase === 'world' ? 'Enter the studio' : 'Skip';

  return (
    <div ref={rootRef}
      className={`intro ${phase === 'entering' ? 'entering' : ''} ${phase === 'world' ? 'world' : ''} ${reduced ? 'reduced' : ''} ${phase !== 'threshold' ? 'gone' : ''}`}
      role="main" aria-label="Someday intro"
      onPointerDown={phase === 'entering' ? () => toWorld() : undefined}>
      <canvas ref={canvasRef} className="intro-canvas" aria-hidden="true" />
      {/* gasket leak lives between the canvases — the opaque WebGL
          layer covers it once live, so it only bleeds on the painted
          fallback path (the lens shader draws its own on WebGL) */}
      <div className="intro-leak" aria-hidden="true" />
      <canvas ref={glCanvasRef} className="intro-canvas gl" aria-hidden="true" />

      {/* threshold — the poster: one word, one door, Ivory on Night */}
      {phase !== 'world' && (
        <div className="intro-threshold">
          <div className="intro-gate">
            <h1 className="intro-wordmark">someday<i>.</i></h1>
            <button className="intro-enter" autoFocus onClick={enter}>Enter</button>
          </div>
        </div>
      )}

      {/* seat + seal — the visor seats; titanium rim, no HUD clutter */}
      {phase === 'entering' && (
        <div className="intro-visor" aria-hidden="true">
          <svg viewBox="0 0 1200 800" preserveAspectRatio="xMidYMid slice">
            <defs>
              <linearGradient id="visorGlow" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#8A8D93" /><stop offset="0.5" stopColor="#D9DBDF" /><stop offset="1" stopColor="#8A8D93" />
              </linearGradient>
              <mask id="visorCut">
                <rect width="1200" height="800" fill="white" />
                <ellipse cx="600" cy="420" rx="470" ry="290" fill="black" />
              </mask>
            </defs>
            <rect className="visor-shade" width="1200" height="800" mask="url(#visorCut)" />
            <ellipse className="visor-rim" cx="600" cy="420" rx="470" ry="290" />
            <ellipse className="visor-rim" cx="600" cy="420" rx="452" ry="272" opacity="0.35" />
          </svg>
        </div>
      )}
      <div className="intro-veil" aria-hidden="true" />
      <div className="intro-fringe" aria-hidden="true" />
      <div className="intro-horizon" aria-hidden="true" />

      {/* arrival — the wordmark, the promise, the three doorways
          (mounted only in world phase so tab order never reaches
          hidden controls) */}
      {phase === 'world' && <>
      <div className="intro-doors" ref={doorsRef}>
        <div className="intro-promise">
          <h1 className="intro-wordmark">someday<i>.</i></h1>
          <p className="intro-line">Make it real.</p>
          <p className="intro-line sub">Step into the things you imagine.</p>
        </div>
        <div className="intro-actions">
          <button className="intro-cta primary" onClick={() => navigate('/play')}>
            <strong>Create</strong><small>describe it — watch it form</small>
          </button>
          <button className="intro-cta" onClick={() => setOverlay('made')}>
            <strong>Made</strong><small>designs — nothing delivered yet</small>
          </button>
          <button className="intro-cta" onClick={() => setOverlay('makers')}>
            <strong>Makers</strong><small>for makers — soon</small>
          </button>
        </div>
      </div>

      {overlay === 'made' && (
        <div className="intro-made" role="dialog" aria-label="Made">
          <div className="intro-made-card">
            <h2>Made</h2>
            <p className="made-sub">designs — nothing has been delivered yet</p>
            {saved === null ? null : saved.length === 0 ? (
              <p className="intro-made-empty"><em>Nothing made yet.</em><br />
                Your designs will live here — and when a piece is made and delivered, it lands here too.</p>
            ) : (
              <div className="intro-made-grid">
                {saved.slice(0, 9).map((p) => (
                  <button key={p.id} className="intro-made-item" onClick={() => navigate(`/play/${p.id}`)}>
                    <span className="made-thumb">{p.frame ? <img src={p.frame} alt="" /> : '◈'}</span>
                    <b>{p.name}</b><small>design</small>
                  </button>
                ))}
              </div>
            )}
            <button className="intro-quiet intro-made-close" onClick={() => setOverlay(null)}>close</button>
          </div>
        </div>
      )}
      {overlay === 'makers' && (
        <div className="intro-made" role="dialog" aria-label="Makers">
          <div className="intro-made-card">
            <h2>Makers</h2>
            <p className="made-sub">for makers — soon</p>
            <p className="intro-made-empty"><em>The maker network isn't open yet.</em><br />
              When it is, workshops will claim builds here — priced from the design itself, made to its frozen revision.</p>
            <button className="intro-quiet intro-made-close" onClick={() => setOverlay(null)}>close</button>
          </div>
        </div>
      )}

      {/* scroll — the city is the tour */}
      <div className="intro-sections">
        {SECTIONS.map((s) => (
          <section className="intro-section" key={s.title} aria-label={s.title}>
            <div className="intro-panel">
              <h2>{s.title}</h2>
              <p>{s.blurb}</p>
              <div className="intro-cards">
                {s.cards.map((c) => (
                  <button key={c.label} className="intro-card" onClick={() => navigate(c.to)}>
                    <b>{c.label}</b>
                    {c.demo ? <span className="demo-tag">Demonstration</span> : <span>{c.note}</span>}
                  </button>
                ))}
              </div>
            </div>
          </section>
        ))}
        <section className="intro-section intro-end" aria-label="Creations you can modify">
          <div className="intro-panel">
            <h2>Creations you can modify</h2>
            <p>{saved?.length
              ? 'Your saved worlds live in the library — open, inspect, branch them.'
              : 'Worlds you make live here — saved, branchable, shareable. The library keeps them all.'}</p>
            <div className="intro-cards">
              {(saved ?? []).slice(0, 3).map((p) => (
                <button key={p.id} className="intro-card" onClick={() => navigate(`/play/${p.id}`)}>
                  <b>{p.name}</b><span>open</span>
                </button>
              ))}
              <button className="intro-card" onClick={() => navigate('/library')}>
                <b>Library</b><span>everything you have saved</span>
              </button>
            </div>
          </div>
        </section>
      </div>
      </>}

      {/* chrome — top-right, from the first frame */}
      <div className="intro-meta">
        <button className="intro-quiet" aria-pressed={audioOn} aria-label="Toggle sound"
          onClick={() => { const on = !audioOn; setAudioOn(on); setIntroSound(on); }}>
          {audioOn ? 'sound on' : 'sound off'}
        </button>
        <button className="intro-skip" onClick={() => (phase === 'world' ? (markSeen(), onDone()) : toWorld())}>
          {skipLabel} →
        </button>
        <button className="intro-quiet" onClick={() => { markSeen(); onDone(); }}>classic entry</button>
      </div>
      {phase === 'world' && !overlay && <div className="intro-hint" aria-hidden="true">scroll</div>}
    </div>
  );
}
