// THE JOURNEY — the entry. A sticky WebGL canvas under native
// document scroll drives one timeline; DOM carries the chrome, the
// eyelid/boot overlays, the copy, and the Act-5b prompt. Copy is
// verbatim from §2/§2A — see intro2/copy.ts. Scroll + trackpad +
// touch + arrows + space all drive the same timeline; 4 s idle →
// half-speed drift; any input returns control.
//
// I3: reduced motion and no-WebGL run the still-frames path (§8);
// returning visitors open directly on Act 5b with a Replay link
// (§5); events go through the bounded intro2/events.ts hook; sound
// is the three original file cues, lazy-loaded on the toggle.

import { useEffect, useRef, useState } from 'react';
import { useRoute } from './route';
import { COPY, PLACEHOLDERS, liveClaims, copyWindows, copyWindowFor, actIdFor, STILL_STOPS, proofBeatOn } from './intro2/copy';
import { setIntroSound, startPad, bootTone, startWind, stopIntroAudio } from './intro-sound';
import { introEvent } from './intro2/events';
import { applyIntroMeta, restoreMeta } from './intro2/meta';
import { markIntroSeen, introReturning } from './intro-gate';
import './intro2.css';

const q = (name: string) => new URLSearchParams(location.search).get(name);
const mq = (s: string) => typeof window !== 'undefined' && window.matchMedia(s).matches;

// the handoff seam (§6): prompt + environment preset ride
// sessionStorage — never the URL
export const PROMPT_KEY = 'someday.intro.prompt';
export const ENV_KEY = 'someday.intro.env';

const quantize = (raw: number) =>
  Math.min(STILL_STOPS.length - 1, Math.max(0, Math.round(raw * (STILL_STOPS.length - 1))));

interface PumpState {
  lids: number; lidVis: boolean; boot: number; hair: number; track: number; promise: number;
  copyId: string | null; copy: string | null; place: 'lower' | 'center';
  act: string; yours: boolean; u: number;
  proof: { typing: string; building: boolean; ms: number | null };
}

export function JourneyPage() {
  const { navigate } = useRoute();
  const reduced = mq('(prefers-reduced-motion: reduce)');
  const returning = introReturning();
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const lidT = useRef<HTMLDivElement>(null);
  const lidB = useRef<HTMLDivElement>(null);
  const bootRef = useRef<HTMLDivElement>(null);
  const hairRef = useRef<HTMLDivElement>(null);
  const markRef = useRef<HTMLDivElement>(null);
  const promiseRef = useRef<HTMLDivElement>(null);
  const yoursRef = useRef<HTMLDivElement>(null);
  const progRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLInputElement>(null);

  const [copy, setCopy] = useState<{ id: string; text: string; place: 'lower' | 'center' } | null>(null);
  const [yours, setYours] = useState(false);
  const [act, setAct] = useState('room');
  const [proof, setProof] = useState<{ typing: string; building: boolean; ms: number | null }>({ typing: '', building: false, ms: null });
  const [failed, setFailed] = useState(false);
  const [stillIdx, setStillIdx] = useState(0);
  const [audioOn, setAudioOn] = useState(false);
  const [ph, setPh] = useState(0);
  const [text, setText] = useState('');
  const [committing, setCommitting] = useState(false);
  const copyIdRef = useRef<string | null>(null);
  const yoursRef2 = useRef(false);
  const actRef = useRef('room');
  const proofRef = useRef('');
  const bootPlayed = useRef(false);
  const windPlayed = useRef(false);
  const lastInput = useRef(performance.now());
  const progress = useRef(0);
  const shellPrefetched = useRef(false);
  const domFallback = useRef(false);

  // §2A metadata — the journey route carries the page title/card
  useEffect(() => { applyIntroMeta(); return () => restoreMeta(); }, []);

  // cycling placeholders — every 4 s per §2 5b
  useEffect(() => {
    const iv = setInterval(() => setPh((p) => (p + 1) % PLACEHOLDERS.length), 4000);
    return () => clearInterval(iv);
  }, []);

  // the scroll plumbing: .shell is fixed + clipped, so .journey-root
  // is the journey's own scroller; a 1200vh track inside gives the
  // sticky stage native scroll physics. ?seek= pins the timeline for
  // probes; a returning visitor opens on Act 5b (§5).
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const seek = q('seek');
    if (seek !== null) {
      const u = parseFloat(seek) || 0;
      const max = root.scrollHeight - root.clientHeight;
      root.scrollTop = Math.max(0, max * u);
    } else if (returning) {
      root.scrollTop = root.scrollHeight - root.clientHeight;
    }
    const bump = () => { lastInput.current = performance.now(); };
    const onKey = (e: KeyboardEvent) => {
      bump();
      const vh = root.clientHeight;
      if (e.key === 'ArrowDown') root.scrollTop += vh * 0.12;
      if (e.key === 'ArrowUp') root.scrollTop -= vh * 0.12;
      if (e.key === ' ') { e.preventDefault(); root.scrollTop += vh * 0.6; }
      if (e.key === 'PageDown') root.scrollTop += vh;
      if (e.key === 'PageUp') root.scrollTop -= vh;
    };
    root.addEventListener('scroll', bump, { passive: true });
    root.addEventListener('wheel', bump, { passive: true });
    root.addEventListener('touchmove', bump, { passive: true });
    window.addEventListener('keydown', onKey);
    return () => {
      root.removeEventListener('scroll', bump);
      root.removeEventListener('wheel', bump);
      root.removeEventListener('touchmove', bump);
      window.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const getProgress = () => {
    const seek = q('seek');
    if (seek !== null) return parseFloat(seek) || 0;
    const root = rootRef.current;
    if (!root) return 0;
    const max = root.scrollHeight - root.clientHeight;
    return max > 0 ? Math.min(1, Math.max(0, root.scrollTop / max)) : 0;
  };

  // the DOM overlay pump — the engine calls it every frame; the
  // DOM-only stills path (no WebGL / world-fail) calls it on scroll
  const applyOverlay = (o: PumpState) => {
    progress.current = o.u;
    const lvis = o.lidVis ? 'block' : 'none';
    if (lidT.current) { lidT.current.style.display = lvis; lidT.current.style.transform = `translateY(${-o.lids * 100}%)`; }
    if (lidB.current) { lidB.current.style.display = lvis; lidB.current.style.transform = `translateY(${o.lids * 100}%)`; }
    if (bootRef.current) bootRef.current.style.opacity = String(o.boot);
    if (hairRef.current) hairRef.current.style.width = `${8 + o.hair * 62}%`;
    if (markRef.current) markRef.current.style.letterSpacing = `${(1 - o.track * 0.62) * 0.6}em`;
    if (promiseRef.current) promiseRef.current.style.opacity = String(o.promise);
    if (progRef.current) progRef.current.style.transform = `scaleX(${o.u})`;
    if (o.copyId !== copyIdRef.current) {
      copyIdRef.current = o.copyId;
      if (!o.copyId || !o.copy) setCopy(null);
      else setCopy({ id: o.copyId, text: o.copy, place: o.place });
    }
    if (o.yours !== yoursRef2.current) { yoursRef2.current = o.yours; setYours(o.yours); }
    if (o.act !== actRef.current) { actRef.current = o.act; setAct(o.act); }
    const pk = `${o.proof.typing}|${o.proof.building}|${o.proof.ms}`;
    if (pk !== proofRef.current) { proofRef.current = pk; setProof(o.proof); }
    // quiet cues — off by default; wired to the lazy-loaded file cues
    if (audioOn && !bootPlayed.current && o.u >= 0.262) { bootPlayed.current = true; bootTone(); }
    if (audioOn && !windPlayed.current && o.u >= 0.30) { windPlayed.current = true; startWind(); }
    // §6.6 — the handoff chunk warms during Act 4
    if (!shellPrefetched.current && o.u > 0.55) { shellPrefetched.current = true; void import('./Shell'); }
  };

  // the journey engine + idle drift. Falls back to the DOM stills
  // path when the GL stack can't start (§8) — same copy, same CTAs.
  useEffect(() => {
    let dead = false;
    let handle: { dispose(): void } | null = null;
    let fallbackIv: ReturnType<typeof setInterval> | null = null;

    const startDomFallback = () => {
      if (dead || domFallback.current) return;
      domFallback.current = true;
      setFailed(true);
      introEvent('still_fallback', { reason: 'no-webgl-or-world-fail' });
      const windows = copyWindows(proofBeatOn() || !!q('proof'));
      const pumpStills = () => {
        const idx = quantize(getProgress());
        setStillIdx(idx);
        const u = STILL_STOPS[idx]!;
        const cw = copyWindowFor(u, windows);
        applyOverlay({
          lids: 0, lidVis: false, boot: 0, hair: 0, track: 1, promise: 0,
          copyId: cw?.id ?? null, copy: cw?.text ?? null, place: cw?.place ?? 'lower',
          act: actIdFor(u, proofBeatOn()), yours: u >= 0.87, u,
          proof: { typing: '', building: false, ms: null },
        });
      };
      pumpStills();
      fallbackIv = setInterval(pumpStills, 120);
    };

    (async () => {
      try {
        const [{ createJourney }, { three }] = await Promise.all([
          import('./intro2/journey'), import('../space/render'),
        ]);
        if (dead || !canvasRef.current) return;
        const T = await three();
        if (dead) return;
        handle = await createJourney(T, canvasRef.current, {
          getProgress, overlay: applyOverlay, reduced,
          onWorldFail: startDomFallback,
        });
      } catch { startDomFallback(); }
    })();

    // idle drift — 4 s quiet → the camera drifts forward at half
    // speed; any input returns control (§5 Input)
    const iv = setInterval(() => {
      const root = rootRef.current;
      if (dead || !root || reduced || q('seek') !== null || q('auto')) return;
      if (performance.now() - lastInput.current < 4000) return;
      const max = root.scrollHeight - root.clientHeight;
      if (root.scrollTop >= max - 4) return;
      root.scrollTop += max / 140 * 0.05;       // half of ~70 s natural pace
    }, 50);
    return () => {
      dead = true; clearInterval(iv);
      if (fallbackIv) clearInterval(fallbackIv);
      handle?.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced, audioOn]);

  const act5 = yours;
  const submit = (e?: { preventDefault(): void }) => {
    e?.preventDefault();
    const prompt = text.trim() || PLACEHOLDERS[ph];
    if (committing) return;
    setCommitting(true);
    introEvent('prompt_submitted', { chars: prompt.length });
    // §6: the field collapses into a thin line of First Light, then
    // hands off — prompt rides session state, never the URL
    setTimeout(() => {
      try {
        sessionStorage.setItem(PROMPT_KEY, prompt);
        sessionStorage.setItem(ENV_KEY, 'dawn');
      } catch { /* private mode — the prompt just doesn't carry */ }
      markIntroSeen();
      introEvent('handoff_success', { dest: '/play' });
      navigate('/play');
    }, 620);
  };

  const skipToEntry = () => {
    introEvent('skip', { act: actRef.current, u: progress.current });
    markIntroSeen();
    // the journey owns '/' for fresh visitors — leaving it is a real
    // navigation: the gate re-evaluates on load and the seen flag
    // lands this visitor on the classic entry
    window.location.assign('/');
  };
  const replay = () => {
    introEvent('replay', { act: actRef.current });
    const root = rootRef.current;
    if (root) { root.scrollTop = 0; lastInput.current = performance.now(); }
  };

  return (
    <div className="journey-root" ref={rootRef}>
      <div className="journey-track">
        <div className="journey-stage">
        {failed ? <div className={`journey-still s${stillIdx}`} aria-hidden="true" /> : null}
        <canvas ref={canvasRef} className="journey-canvas" aria-label="Someday intro — a continuous flight" />

        {/* the eyelids — Act 3's reveal */}
        <div className="journey-lid journey-lid-t" ref={lidT} aria-hidden="true" />
        <div className="journey-lid journey-lid-b" ref={lidB} aria-hidden="true" />

        {/* the boot — hairline of First Light + wordmark + promise */}
        <div className="journey-boot" ref={bootRef} aria-hidden="true">
          <div className="journey-hair" ref={hairRef} />
          <div className="journey-mark" ref={markRef}>{COPY.wordmark}</div>
          <div className="journey-promise" ref={promiseRef}>{COPY.promise}</div>
        </div>

        {/* act copy — one line, lower third or center, never both */}
        <div aria-live="polite" className={`journey-copy ${copy ? 'on' : ''} ${copy?.place ?? 'lower'}`}>
          {copy ? <p key={copy.id} className={copy.id.startsWith('hero-') ? 'cap' : ''}>{copy.text}</p> : null}
        </div>

        {/* Act 5a — the proof beat (flagged off: engine realism) */}
        <div className={`journey-proof ${act === 'proof' ? 'on' : ''}`} aria-hidden={act !== 'proof'}>
          <div className="journey-proof-pill">
            <span className="journey-proof-typed">{proof.typing}<i className="journey-caret" /></span>
          </div>
          {proof.ms !== null && (
            <p className="journey-proof-ms">Built in {(proof.ms / 1000).toFixed(1)} seconds.</p>
          )}
        </div>

        {/* Act 5b — This one's yours. */}
        <div ref={yoursRef} className={`journey-yours ${act5 ? 'on' : ''}`}>
          <h1 className="journey-headline">{COPY.yours}</h1>
          <form className={`journey-form ${committing ? 'committing' : ''}`} onSubmit={submit}>
            <label className="journey-label" htmlFor="journey-field">{COPY.fieldLabel}</label>
            <div className="journey-pill">
              <input
                id="journey-field"
                ref={fieldRef}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={PLACEHOLDERS[ph]}
                autoComplete="off"
              />
              <button type="submit" className="journey-make">{COPY.makeIt}</button>
            </div>
            <button type="button" className="journey-mic" aria-label={COPY.speakInstead}
              onClick={() => introEvent('cta_click', { dest: 'speak-instead' })}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <rect x="9" y="3" width="6" height="11" rx="3" stroke="currentColor" strokeWidth="1.6" />
                <path d="M5 11a7 7 0 0 0 14 0M12 18v3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
              {COPY.speakInstead}
            </button>
            <div className="journey-claims">
              {liveClaims().map((c) => <p key={c.flag} className="journey-claim" data-flag={c.flag}>{c.line}</p>)}
            </div>
            <p className="journey-signature">{COPY.signature}</p>
            <div className="journey-secondary">
              <button type="button" className="journey-explore"
                onClick={() => { introEvent('cta_click', { dest: 'explore-first' }); skipToEntry(); }}>
                {COPY.explore}
              </button>
              {returning && (
                <button type="button" className="journey-explore journey-replay" onClick={replay}>
                  {COPY.replay}
                </button>
              )}
            </div>
          </form>
        </div>

        {/* chrome — §5: wordmark left, Skip→Enter right, sound
            bottom-left, 2 px progress hairline at 40% */}
        <header className="journey-chrome">
          <span className="journey-brand">{COPY.wordmark}</span>
          <button
            className="journey-skip"
            onClick={() => {
              if (act5 && fieldRef.current) fieldRef.current.focus();
              else skipToEntry();
            }}
          >{act5 ? COPY.enter : COPY.skip}</button>
        </header>
        <button
          className={`journey-sound ${audioOn ? 'on' : ''}`}
          aria-pressed={audioOn}
          onClick={() => {
            const v = !audioOn;
            setAudioOn(v); setIntroSound(v);
            introEvent('sound_toggle', { on: v });
            if (v) startPad();      // lazy-loads + decodes the file cues on this gesture
            else stopIntroAudio();
          }}
        >{COPY.sound}{audioOn ? ' on' : ''}</button>
        <div className="journey-progress" aria-hidden="true"><i ref={progRef} /></div>
        </div>
      </div>
    </div>
  );
}
