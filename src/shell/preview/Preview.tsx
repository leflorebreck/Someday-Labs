// THE PREVIEW — /preview. One continuous city, ten places, a
// single camera that never cuts: arrival on the terrace over the
// cloud sea, a glide into the Center, and from there everywhere
// is a walk or a glide. This file is the chrome — dock, dots,
// plates, cards — over controller.ts's world.

import { useCallback, useEffect, useRef, useState } from 'react';
import './preview.css';
import { loadThree } from './gl';
import { createController, type Controller } from './controller';
import { PLACES, FEATURED, CLUSTERS, TREE, SOUND_HOME, DOORS, ARCHIVE, ON_THIS_DAY, MOMENTS, DOCK, WALK_HINT, type PlaceId } from './map';

const DOTS = (Object.keys(PLACES) as PlaceId[]).filter((p) => PLACES[p].dot);
const CABIN_LABEL: Record<string, string> = { build: 'Build', refine: 'Refine', unveil: 'Unveil', done: 'Refine' };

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
        liveChip: (b) => setLive(b),
        hint: () => setHint(true),
        stepIn: (s) => setStepIn(s),
        ready: () => {},
      });
      if (!alive || !ctl) { ctl?.dispose(); if (alive) setNogl(true); return; }
      ctlRef.current = ctl;
    })();
    return () => { alive = false; ctl?.dispose(); if (toastT.current) clearTimeout(toastT.current); };
  }, []);

  const go = useCallback((p: PlaceId) => ctlRef.current?.go(p), []);
  const act = useCallback((a: Parameters<Controller['act']>[0]) => ctlRef.current?.act(a), []);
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
      <div className="pv-chip" data-a="newtoday"><p className="pv-chip-name">New Today</p><p className="pv-chip-sub">landed this morning</p></div>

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

      {/* ── the receding dock ── */}
      <nav className="pv-dock" aria-label="Where to" data-ui>
        {DOCK.map((d) => d.id === 'ask'
          ? <button key="ask" className="pv-dock-ask" onClick={() => ctlRef.current?.act('remix')}>{d.label}</button>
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
