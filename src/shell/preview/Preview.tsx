// THE PREVIEW — /preview. One continuous city, eleven places, a
// single camera that never cuts: arrival on the terrace over the
// cloud sea, a glide into the Center, and from there everywhere
// is a walk or a glide. This file is the chrome — dock, dots,
// plates, cards — over controller.ts's world.

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import './preview.css';
import { loadThree, reducedMotion } from './gl';
import { createController, type Controller, type MakingPhase } from './controller';
import { PLACES, FEATURED, CLUSTERS, TREE, SOUND_HOME, DOORS, ARCHIVE, ON_THIS_DAY, MOMENTS, DOCK, WALK_HINT, MAKE_UTTERANCE, REFINE_UTTERANCE, MAKE_PROMPT, PROGRAM, type PlaceId } from './map';

const DOTS = (Object.keys(PLACES) as PlaceId[]).filter((p) => PLACES[p].dot);
const CABIN_LABEL: Record<string, string> = { build: 'Build', refine: 'Refine', unveil: 'Unveil', done: 'Refine' };
const MAKE_LABEL: Record<MakingPhase, string> = { empty: 'Make it', building: 'making…', refine: 'Refine it', ready: 'Unveil', done: '' };

export function PreviewPage() {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ctlRef = useRef<Controller | null>(null);
  const [nogl, setNogl] = useState(false);
  const [place, setPlace] = useState<PlaceId>('arrival');
  const [toast, setToast] = useState<string | null>(null);
  const [moment, setMoment] = useState<{ name: string; by: string; line: string } | null>(null);
  const [momentIx, setMomentIx] = useState(0);
  const [card, setCard] = useState(false);
  const [cabinPhase, setCabinPhase] = useState<'build' | 'refine' | 'unveil' | 'done'>('build');
  const [mkPhase, setMkPhase] = useState<MakingPhase>('empty');
  const [mkText, setMkText] = useState('');
  const mkInput = useRef<HTMLInputElement>(null);
  const mkTyped = useRef(false);           // a real person took over — stop the auto-typing
  const mkTypeT = useRef<ReturnType<typeof setInterval> | null>(null);
  const [live, setLive] = useState(false);
  const [muted, setMuted] = useState(false);
  const [hint, setHint] = useState(false);
  const [stepIn, setStepIn] = useState(false);
  const toastT = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let alive = true;
    let ctl: Controller | null = null;
    (async () => {
      const T = await loadThree();
      if (!alive) return;
      const canvas = canvasRef.current, root = rootRef.current;
      if (!canvas || !root) return;
      ctl = await createController(T, canvas, root, {
        place: (p) => setPlace(p),
        toast: (m) => {
          setToast(m);
          if (toastT.current) clearTimeout(toastT.current);
          toastT.current = setTimeout(() => setToast(null), 3400);
        },
        moment: (m, i) => { setMoment(m); setMomentIx(i); },
        unveilCard: (s) => setCard(s),
        cabinPhase: (p) => setCabinPhase(p),
        makingPhase: (p) => setMkPhase(p),
        liveChip: (b) => setLive(b),
        hint: () => setHint(true),
        stepIn: (s) => setStepIn(s),
        ready: () => {},
      });
      if (!alive || !ctl) { ctl?.dispose(); if (alive) setNogl(true); return; }
      ctlRef.current = ctl;
    })();
    return () => { alive = false; ctl?.dispose(); if (toastT.current) clearTimeout(toastT.current); if (mkTypeT.current) clearInterval(mkTypeT.current); };
  }, []);

  // the demo affordance — the input writes itself, but any real
  // keystroke takes over; reduced motion just fills it
  useEffect(() => { mkTyped.current = false; }, [mkPhase]);
  useEffect(() => {
    if (place !== 'making' || mkPhase === 'building' || mkPhase === 'done' || mkTyped.current) return;
    const demo = mkPhase === 'empty' ? MAKE_UTTERANCE : mkPhase === 'refine' ? REFINE_UTTERANCE : '';
    if (!demo) return;
    mkInput.current?.focus();
    const start = setTimeout(() => {
      if (reducedMotion()) { setMkText(demo); return; }
      let i = 0;
      mkTypeT.current = setInterval(() => {
        i++; setMkText(demo.slice(0, i));
        if (i >= demo.length && mkTypeT.current) { clearInterval(mkTypeT.current); mkTypeT.current = null; }
      }, 34);
    }, mkPhase === 'empty' ? 1200 : 700);
    return () => clearTimeout(start);
  }, [place, mkPhase]);

  const go = useCallback((p: PlaceId) => ctlRef.current?.go(p), []);
  const act = useCallback((a: Parameters<Controller['act']>[0]) => ctlRef.current?.act(a), []);
  const mkSubmit = useCallback((e: FormEvent) => {
    e.preventDefault();
    if (mkPhase === 'empty' && mkText.trim()) ctlRef.current?.make();
    else if (mkPhase === 'refine') ctlRef.current?.refine();
    else if (mkPhase === 'ready') ctlRef.current?.makeUnveil();
  }, [mkPhase, mkText]);
  const cur = PLACES[place];

  return (
    <div className="pv-root" ref={rootRef}>
      {nogl
        ? <div className="pv-still pv-still-day" />
        : <canvas ref={canvasRef} className="pv-canvas" aria-label="The city — a continuous world" />}

      <span className="pv-mark">Someday</span>

      {/* place title — follows the camera, not the DOM */}
      <header className="pv-title" aria-live="polite">
        <h1>{cur.name}</h1>
        <p>{cur.sub}</p>
      </header>

      {live && <div className="pv-live" aria-label="Live premiere in progress"><i />live</div>}

      {/* ── the arrival invitation ── */}
      {stepIn && place === 'arrival' && (
        <button className="btn commitment pv-stepin" onClick={() => ctlRef.current?.stepIn()}>
          Step in
        </button>
      )}

      {/* ── in-world plates — positioned each frame by the controller ── */}
      <div className="pv-plate" data-a="featured">
        <p className="pv-plate-name">{FEATURED.name}</p>
        <p className="pv-plate-by">by {FEATURED.creator}</p>
        <p className="pv-plate-line">{FEATURED.line}</p>
        <p className="pv-plate-lineage">{FEATURED.lineage}</p>
      </div>
      <div className="pv-chip" data-a="stage"><p>tonight · the premiere</p></div>
      {CLUSTERS.map((c, i) => (
        <div className="pv-chip" key={c.id} data-a={`cluster-${i}`}>
          <p className="pv-chip-name">{c.name}</p>
          <p className="pv-chip-sub">{c.stage} · {c.moments.length} Moments</p>
        </div>
      ))}
      {CLUSTERS.flatMap((c, ci) => c.moments.map((m, mi) => (
        <div className="pv-mini" key={`${ci}-${mi}`} data-a={`moment-${ci}-${mi}`}>
          <p>{m.name}</p><span>{m.by}</span>
        </div>
      )))}
      {TREE.map((t, i) => (
        <div className="pv-chip" key={t.name} data-a={`tree-${i}`}>
          <p className="pv-chip-name">{t.name}</p>
          <p className="pv-chip-sub">{t.by} — {t.note}</p>
        </div>
      ))}
      <div className="pv-chip" data-a="sound">
        <p className="pv-chip-name">{SOUND_HOME.name}</p>
        <p className="pv-chip-sub">by {SOUND_HOME.creator} · used in {SOUND_HOME.uses} Moments</p>
      </div>
      {DOORS.map((d) => (
        <div className="pv-chip" key={d.id} data-a={`door-${d.id}`}>
          <p className="pv-chip-name">{d.name}</p>
          <p className="pv-chip-sub">{d.presence ?? d.sub}</p>
        </div>
      ))}
      {ARCHIVE.map((a, i) => (
        <div className="pv-mini pv-mini-arch" key={a.when} data-a={`arch-${i}`}>
          <span>{a.when}</span><p>{a.what}</p>
        </div>
      ))}
      <div className="pv-mini pv-otd" data-a="otd"><p>{ON_THIS_DAY}</p></div>
      <div className="pv-sel pv-sel-mine" data-a="sel">
        <span className="pv-sel-who">Roof</span>
        <button>Move</button><button>Resize</button><button>Material</button>
      </div>
      <div className="pv-tag" data-a="mom"><span className="pv-tag-dot" />Mom is editing</div>
      <div className="pv-note" data-a="note"><p>“a deeper porch —<br />one more metre?”</p><span>Mom</span></div>
      <div className="pv-chip" data-a="veil"><p>the creation waits under cloth</p></div>
      {/* ?program — the bill on the dais, then each landed name */}
      <div className="pv-chip" data-a="progveil"><p>five creations wait under cloth</p></div>
      <div className="pv-chip" data-a="progdone"><p>the hour is over — five are new today</p></div>
      {PROGRAM.map((p, i) => (
        <div className="pv-chip" key={p.name} data-a={`prog-${i}`}>
          <p className="pv-chip-name">{p.name}</p>
          <p className="pv-chip-sub">{p.by} — {p.line}</p>
        </div>
      ))}
      <div className="pv-chip" data-a="newtoday"><p className="pv-chip-name">New Today</p><p className="pv-chip-sub">landed this morning</p></div>
      <div className="pv-chip" data-a="made"><p className="pv-chip-name">the reading nook</p><p className="pv-chip-sub">yours — just unveiled</p></div>

      {/* ── Drift — the Moment that comes to you ── */}
      {moment && (
        <div className="pv-moment" role="dialog" aria-label={`Moment — ${moment.name}`}>
          <div className="pv-moment-art" aria-hidden="true"><span>{moment.name.slice(0, 1)}</span></div>
          <p className="pv-moment-name">{moment.name}</p>
          <p className="pv-moment-by">by {moment.by} — {moment.line}</p>
          <div className="pv-moment-acts">
            <button onClick={() => act('laugh')}>Laugh</button>
            <button onClick={() => act('remix')}>Remix</button>
            <button onClick={() => act('send')}>Send</button>
            <button className="btn primary" onClick={() => ctlRef.current?.driftInside()}>Step inside</button>
          </div>
          <p className="pv-moment-ix">{momentIx + 1} of {MOMENTS.length} · scroll or → · Esc to return</p>
        </div>
      )}

      {/* ── The unveiling — the naming card ── */}
      {card && (
        <div className="pv-unveil-card" role="dialog" aria-label="Name your creation">
          <label className="pv-field"><span>Name it</span><input placeholder="A name" /></label>
          <label className="pv-field"><span>One line</span><input placeholder="What it is, in one line" /></label>
          <div className="pv-field pv-field-row"><span>Credited</span><p>you · June</p></div>
          <div className="pv-field pv-field-row"><span>Lands in</span><p>New Today</p></div>
          <button className="btn commitment pv-unveil-btn" onClick={() => act('confirm-unveil')}>Unveil</button>
          <button className="pv-quiet pv-notyet" onClick={() => act('notyet')}>Not yet.</button>
        </div>
      )}

      {/* ── the cabin's working edge — context primary + a closed inspector ── */}
      {place === 'cabin' && !card && (
        <>
          <div className="pv-actions" data-ui>
            <button className={cabinPhase === 'unveil' ? 'btn commitment pv-lead' : 'btn primary pv-lead'} onClick={() => act('primary')}>
              {CABIN_LABEL[cabinPhase]}
            </button>
            {cabinPhase !== 'unveil' && <button className="pv-quiet" onClick={() => act('primary')}>keep going</button>}
          </div>
          <button className="pv-inspector" aria-label="Inspector — closed" aria-expanded="false" data-ui>
            <span>Inspector</span><i>›</i>
          </button>
        </>
      )}

      {/* ── sound's home single action ── */}
      {place === 'sound' && (
        <div className="pv-actions" data-ui>
          <button className="btn primary pv-lead" onClick={() => act('use-sound')}>Use this sound</button>
        </div>
      )}

      {/* ── the archive's one action ── */}
      {place === 'tree' && (
        <div className="pv-actions" data-ui>
          <button className="pv-quiet" onClick={() => act('tree-next')}>walk it →</button>
        </div>
      )}

      {/* ── Making — the universal input, the room's only prompt ── */}
      {place === 'making' && mkPhase !== 'done' && (
        <form className="pv-making" data-ui onSubmit={mkSubmit} aria-label="Make something">
          {mkPhase === 'empty' && <p className="pv-making-q">{MAKE_PROMPT}</p>}
          <div className="pv-making-row">
            <input
              ref={mkInput}
              value={mkText}
              aria-label={mkPhase === 'empty' ? MAKE_PROMPT : 'refine it'}
              placeholder={mkPhase === 'empty' ? MAKE_PROMPT : 'say it differently'}
              disabled={mkPhase === 'building'}
              onChange={(e) => {
                mkTyped.current = true;
                if (mkTypeT.current) { clearInterval(mkTypeT.current); mkTypeT.current = null; }
                setMkText(e.target.value);
              }}
            />
            <button
              type="submit"
              className={mkPhase === 'ready' ? 'btn commitment pv-lead' : 'btn primary pv-lead'}
              disabled={mkPhase === 'building' || (mkPhase !== 'ready' && !mkText.trim())}
            >{MAKE_LABEL[mkPhase]}</button>
          </div>
        </form>
      )}

      {/* ── the receding dock ── */}
      <nav className="pv-dock" aria-label="Where to" data-ui>
        {DOCK.map((d) => d.id === 'ask'
          ? <button key="ask" className="pv-dock-ask" onClick={() => go('making')}>{d.label}</button>
          : place === d.id
            ? <span key={d.id} className="pv-dock-here">{d.label}</span>
            : <button key={d.id} className="pv-dock-item" onClick={() => go(d.id as PlaceId)}>{d.label}</button>)}
      </nav>

      {/* ── edge dots — all ten places ── */}
      <nav className="pv-dots" aria-label="Places" data-ui>
        {DOTS.map((p) => (
          <button key={p} className={p === place ? 'on' : ''} aria-label={PLACES[p].name} aria-current={p === place} onClick={() => go(p)} />
        ))}
      </nav>

      {/* ── sound — quiet control ── */}
      <button
        className="pv-mute" data-ui
        aria-label={muted ? 'Unmute sound' : 'Mute sound'} aria-pressed={muted}
        onClick={() => { ctlRef.current?.toggleMute(); setMuted((m) => !m); }}
      >{muted ? '○' : '◉'}</button>

      {hint && <p className="pv-hint">{WALK_HINT}</p>}
      {toast && <p className="pv-toast" role="status">{toast}</p>}
    </div>
  );
}
