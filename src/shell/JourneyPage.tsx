// THE JOURNEY — I2's route. A sticky WebGL canvas under native
// document scroll drives one timeline; DOM carries the chrome, the
// eyelid/boot overlays, the copy, and the Act-5b prompt. Copy is
// verbatim from §2/§2A — see intro2/copy.ts. Scroll + trackpad +
// touch + arrows + space all drive the same timeline; 4 s idle →
// half-speed drift; any input returns control.

import { useEffect, useRef, useState } from 'react';
import { useRoute } from './route';
import { COPY, PLACEHOLDERS, liveClaims } from './intro2/copy';
import { setIntroSound, bootTone, arriveChord } from './intro-sound';
import { markIntroSeen } from './intro-gate';
import './intro2.css';

const q = (name: string) => new URLSearchParams(location.search).get(name);
const mq = (s: string) => typeof window !== 'undefined' && window.matchMedia(s).matches;

// the handoff seam (§6): prompt + environment preset ride
// sessionStorage — never the URL
export const PROMPT_KEY = 'someday.intro.prompt';
export const ENV_KEY = 'someday.intro.env';

export function JourneyPage() {
  const { navigate } = useRoute();
  const reduced = mq('(prefers-reduced-motion: reduce)');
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
  const [audioOn, setAudioOn] = useState(false);
  const [ph, setPh] = useState(0);
  const [text, setText] = useState('');
  const [committing, setCommitting] = useState(false);
  const copyIdRef = useRef<string | null>(null);
  const yoursRef2 = useRef(false);
  const actRef = useRef('room');
  const proofRef = useRef('');
  const bootPlayed = useRef(false);
  const arrivePlayed = useRef(false);
  const lastInput = useRef(performance.now());
  const progress = useRef(0);

  // cycling placeholders — every 4 s per §2 5b
  useEffect(() => {
    const iv = setInterval(() => setPh((p) => (p + 1) % PLACEHOLDERS.length), 4000);
    return () => clearInterval(iv);
  }, []);

  // the scroll plumbing: .shell is fixed + clipped, so .journey-root
  // is the journey's own scroller; a 1200vh track inside gives the
  // sticky stage native scroll physics. ?seek= pins the timeline for
  // probes.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const seek = q('seek');
    if (seek !== null) {
      const u = parseFloat(seek) || 0;
      const max = root.scrollHeight - root.clientHeight;
      root.scrollTop = Math.max(0, max * u);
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
  }, []);

  // the journey engine + the DOM overlay pump + idle drift
  useEffect(() => {
    let dead = false;
    let handle: { dispose(): void } | null = null;
    const getProgress = () => {
      const seek = q('seek');
      if (seek !== null) return parseFloat(seek) || 0;
      const root = rootRef.current;
      if (!root) return 0;
      const max = root.scrollHeight - root.clientHeight;
      return max > 0 ? Math.min(1, Math.max(0, root.scrollTop / max)) : 0;
    };
    const overlay = (o: {
      lids: number; lidVis: boolean; boot: number; hair: number; track: number; promise: number;
      copyId: string | null; copy: string | null; place: 'lower' | 'center';
      act: string; yours: boolean; u: number;
      proof: { typing: string; building: boolean; ms: number | null };
    }) => {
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
      // quiet tones — off by default; wired to the real synthesized cues
      if (audioOn && !bootPlayed.current && o.u >= 0.262) { bootPlayed.current = true; bootTone(); }
      if (audioOn && !arrivePlayed.current && o.u >= 0.30) { arrivePlayed.current = true; arriveChord(); }
    };
    (async () => {
      try {
        const [{ createJourney }, { three }] = await Promise.all([
          import('./intro2/journey'), import('../space/render'),
        ]);
        if (dead || !canvasRef.current) return;
        const T = await three();
        if (dead) return;
        handle = await createJourney(T, canvasRef.current, { getProgress, overlay, reduced });
      } catch { setFailed(true); }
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
    // §6: the field collapses into a thin line of First Light, then
    // hands off — prompt rides session state, never the URL
    setTimeout(() => {
      try {
        sessionStorage.setItem(PROMPT_KEY, prompt);
        sessionStorage.setItem(ENV_KEY, 'dawn');
      } catch { /* private mode — the prompt just doesn't carry */ }
      markIntroSeen();
      navigate('/play');
    }, 620);
  };

  return (
    <div className="journey-root" ref={rootRef}>
      <div className="journey-track">
        <div className="journey-stage">
        {failed ? <div className="journey-still" aria-hidden="true" /> : null}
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
            <button type="button" className="journey-mic" aria-label={COPY.speakInstead}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <rect x="9" y="3" width="6" height="11" rx="3" stroke="currentColor" strokeWidth="1.6" />
                <path d="M5 11a7 7 0 0 0 14 0M12 18v3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
              {COPY.speakInstead}
            </button>
            <div className="journey-claims">
              {liveClaims().map((c) => <p key={c.flag} className="journey-claim">{c.line}</p>)}
            </div>
            <p className="journey-signature">{COPY.signature}</p>
            <button type="button" className="journey-explore" onClick={() => { markIntroSeen(); navigate('/'); }}>
              {COPY.explore}
            </button>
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
              else { markIntroSeen(); navigate('/'); }
            }}
          >{act5 ? COPY.enter : COPY.skip}</button>
        </header>
        <button
          className={`journey-sound ${audioOn ? 'on' : ''}`}
          aria-pressed={audioOn}
          onClick={() => { const v = !audioOn; setAudioOn(v); setIntroSound(v); }}
        >{COPY.sound}{audioOn ? ' on' : ''}</button>
        <div className="journey-progress" aria-hidden="true"><i ref={progRef} /></div>
        </div>
      </div>
    </div>
  );
}
