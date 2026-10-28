// SOMEDAY INTRO — the cinematic threshold. First person only:
// threshold → headset entry → the sky city → doorways → scroll.
// Three.js lazy-loads after Enter; without WebGL the 2D fallback
// paints the same scene. Plays once per session; saved work or a
// seen flag routes to the classic entry (which carries Continue).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRoute } from './route';
import { WORLD_PRESETS } from '../world/presets';
import { listProjects } from '../state/projects';
import { ambience } from './ambience';
import { markIntroSeen } from './intro-gate';
import { createIntroFallback, type IntroScene } from './intro-fallback';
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
function lowPower(): boolean {
  const n = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  return !!(n.connection?.saveData) || (n.hardwareConcurrency ?? 8) <= 2 || (n.deviceMemory ?? 8) <= 2;
}

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (t: number) => 1 - Math.pow(1 - t, 3);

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

export function Intro({ onDone }: { onDone: () => void }) {
  const { navigate } = useRoute();
  const reduced = useReduced();
  const mobile = useMobile();
  const [phase, setPhase] = useState<'threshold' | 'entering' | 'world'>('threshold');
  const [audioOn, setAudioOn] = useState(false); // actual playback, not the pref
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);   // painted fallback — always live
  const glCanvasRef = useRef<HTMLCanvasElement>(null); // WebGL city — fades in over it
  const sceneRef = useRef<IntroScene | null>(null);
  const doorsRef = useRef<HTMLDivElement>(null);
  const saved = useMemo(() => listProjects(), []);

  const useGL = useMemo(() => webglOK() && !lowPower(), []);
  const revealRef = useRef(0);
  const progressRef = useRef(0);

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
    return () => { sceneRef.current?.dispose(); sceneRef.current = null; };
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

  const setReveal = (r: number) => { revealRef.current = r; sceneRef.current?.setReveal(r); };
  const setProgress = (p: number) => { progressRef.current = p; sceneRef.current?.setProgress(p); };

  const toWorld = useCallback(() => {
    markSeen();
    setReveal(1);
    if (useGL) void loadWorld();
    setPhase('world');
  }, [useGL, loadWorld]);

  // reveal tween + FOV animation when the world is ready
  const revealWorld = (fovSetter?: (f: number) => void) => {
    if (reduced) { setReveal(1); fovSetter?.(75); return; }
    const t0 = performance.now(), DUR = 1500;
    const tick = (now: number) => {
      const p = ease(clamp((now - t0) / DUR));
      setReveal(p);
      fovSetter?.(35 + p * 40); // narrow visor view → wide world
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };

  const enter = async () => {
    // audio is opt-in: start only for users who explicitly unmuted before
    try {
      const explicit = localStorage.getItem('someday.audio') !== null;
      if (explicit && !ambience.state.muted) { ambience.ensure(); setAudioOn(true); }
    } catch { /* private mode */ }
    setPhase('entering');
    void loadWorld().then(() => sceneRef.current?.setFov?.(35));
    // the transition runs on whichever scene is live — painted or WebGL
    setTimeout(() => revealWorld((f) => sceneRef.current?.setFov?.(f)), reduced ? 0 : 850);
    setTimeout(() => setPhase('world'), reduced ? 350 : 1950);
  };

  // keyboard: Enter on threshold handled by button; Escape always bails forward
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (phase === 'world') { markSeen(); onDone(); }
      else toWorld();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, onDone, toWorld]);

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
      role="main" aria-label="Someday intro">
      <canvas ref={canvasRef} className="intro-canvas" aria-hidden="true" />
      <canvas ref={glCanvasRef} className="intro-canvas gl" aria-hidden="true" />

      {/* Stage 1 — the threshold */}
      {phase !== 'world' && (
        <div className="intro-threshold">
          <div className="intro-gate">
            <h1 className="intro-wordmark">someday<i>.</i></h1>
            <p className="intro-tag">Make it real.</p>
            <div className="intro-call">
              <span>Enter another possibility</span>
              <button className="intro-enter" autoFocus onClick={enter}>Enter</button>
            </div>
          </div>
        </div>
      )}

      {/* Stage 1→2 — visor + scanline */}
      {phase === 'entering' && (
        <div className="intro-visor" aria-hidden="true">
          <svg viewBox="0 0 1200 800" preserveAspectRatio="xMidYMid slice">
            <defs>
              <linearGradient id="visorGlow" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#9db4ff" /><stop offset="0.5" stopColor="#e8efff" /><stop offset="1" stopColor="#7f96e8" />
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
      <div className="intro-scan" aria-hidden="true" />

      {/* Stage 3 — the promise + doorways (mounted only in world
          phase so tab order never reaches hidden controls) */}
      {phase === 'world' && <>
      <div className="intro-doors" ref={doorsRef}>
        <div className="intro-promise">
          <h1 className="intro-wordmark">someday<i>.</i></h1>
          <p className="intro-line">Make it real.</p>
          <p className="intro-line sub">Step into the things you imagine.</p>
        </div>
        <div className="intro-actions">
          <button className="intro-cta primary" onClick={() => navigate('/play')}>
            <strong>Build something</strong><small>describe it — watch it form</small>
          </button>
          <button className="intro-cta" onClick={() => navigate('/play?world=floating-isles')}>
            <strong>Explore a world</strong><small>an archipelago in the sky</small>
          </button>
          <button className="intro-cta" onClick={() => {
            const root = rootRef.current;
            root?.scrollTo({ top: root.scrollHeight, behavior: reduced ? 'auto' : 'smooth' });
          }}>
            <strong>See what’s possible</strong><small>scroll — the city is the tour</small>
          </button>
        </div>
      </div>

      {/* Stage 4 — scroll is the camera */}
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
            <p>{saved.length
              ? 'Your saved worlds live in the library — open, inspect, branch them.'
              : 'Worlds you make live here — saved, branchable, shareable. The library keeps them all.'}</p>
            <div className="intro-cards">
              {saved.slice(0, 3).map((p) => (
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

      {/* chrome — always reachable */}
      <div className="intro-meta">
        {phase === 'world' && (
          <button className="intro-quiet" aria-pressed={audioOn}
            onClick={() => {
              const on = !audioOn;
              if (on) { ambience.ensure(); ambience.setMuted(false); } else ambience.setMuted(true);
              setAudioOn(on);
            }}>
            {audioOn ? 'sound on' : 'sound off'}
          </button>
        )}
        <button className="intro-quiet" onClick={() => { markSeen(); onDone(); }}>classic entry</button>
      </div>
      <button className="intro-skip" onClick={() => (phase === 'world' ? (markSeen(), onDone()) : toWorld())}>
        {skipLabel} →
      </button>
      {phase === 'world' && <div className="intro-hint" aria-hidden="true">scroll</div>}
    </div>
  );
}
