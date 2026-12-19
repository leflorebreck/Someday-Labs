// ─────────────────────────────────────────────────────────────
// THE CENTER — /center. The walkable heart of the one world:
// a daylight plaza, a glowing Main Stage, the New Today ring,
// and the rim districts where every published creation stands
// on a door of light. Entering one walks you inside it (the
// /c/ visit machinery, untouched) and back to the same spot.
//
// Everything here is additive — the shell routes, the visit
// view, the store all behave exactly as before; this page only
// stands in front of them.
// ─────────────────────────────────────────────────────────────

import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from '../shell/router';
import { rooms, useRoute, type Room } from '../shell/route';
import { program, programKey, piecePath } from './program';
import { toast } from '../shell/toast';
import { storeFor, type SnapshotMeta } from '../share/store';
import { posterUrlFor } from '../share/resolve';
import { listProjects } from '../state/projects';
import { placeSnapshots, anchorFor, premiereQueue, type PlazaSpot } from './placement';
import { demoSeeded, seedDemoPlaza, clearDemoPlaza } from './demoSeed';
import { routeInput, type PlazaDoor, type PlazaContext } from './intent';
import { PlazaView } from './view';
import { PlazaDock } from './dock';

const reducedMotion = () =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// GatherHost owns the canvas across the whole /center + /c/*
// family; without it, Center behaves exactly as it always did —
// doors navigate away and the page unmounts.
export interface GatherCtl {
  /** the live view — the host drives space swaps on it */
  onView?: (v: PlazaView | null) => void;
  onRoom?: (room: Room) => void;
  onEnter?: (spot: PlazaSpot) => void;
  onTool?: () => void;
  onExit?: () => void;
  inside?: () => boolean;
}

// the unveilings this device has already watched lift — a
// premiere is a first time, once
const PREMIERED_KEY = 'someday.plaza.premiered';
const readPremiered = (): Set<string> => {
  try { return new Set(JSON.parse(localStorage.getItem(PREMIERED_KEY) ?? '[]')); }
  catch { return new Set(); }
};
const writePremiered = (s: Set<string>) => {
  try { localStorage.setItem(PREMIERED_KEY, JSON.stringify([...s].slice(-200))); }
  catch { /* private mode */ }
};

export function Center({ ctl }: { ctl?: GatherCtl }) {
  const { navigate } = useRoute();
  // navigate/ctl change identity on every route render — the view
  // must NOT depend on them or the canvas remounts per navigation
  const navRef = useRef(navigate); navRef.current = navigate;
  const ctlRef = useRef(ctl); ctlRef.current = ctl;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef<PlazaView | null>(null);
  const [metas, setMetas] = useState<SnapshotMeta[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [browse, setBrowse] = useState(false);
  const [venue, setVenue] = useState<Room | null>(null);
  const [shows, setShows] = useState(() => program().filter(p => p.published));
  useEffect(() => {
    const refresh = (e: Event) => {
      if (e.type === 'someday:pieces' || (e as StorageEvent).key?.startsWith(programKey))
        setShows(program().filter(p => p.published));
    };
    window.addEventListener('storage', refresh);
    window.addEventListener('someday:pieces', refresh);
    return () => { window.removeEventListener('storage', refresh); window.removeEventListener('someday:pieces', refresh); };
  }, []);
  const [feedError, setFeedError] = useState(false);
  const [demo, setDemo] = useState(demoSeeded);
  const [seeding, setSeeding] = useState(false);
  const [near, setNear] = useState<PlazaSpot | null>(null);
  const [receded, setReceded] = useState(false);
  const [peek, setPeek] = useState(false);
  const [seen, setSeen] = useState<Set<string>>(readPremiered);
  const [lifted, setLifted] = useState<PlazaSpot | null>(null);
  const layout = useMemo(() => placeSnapshots(metas), [metas]);

  // the bill — freshest unseen unveilings first; your own just-
  // unveiled work is automatically tonight's premiere
  const bill = useMemo(() => {
    const queue = premiereQueue(metas, seen);
    return queue.map((m) => layout.spots.find((s) => s.slug === m.slug)).filter((s): s is PlazaSpot => !!s);
  }, [metas, seen, layout]);

  // the feed — every published creation this store knows. Local
  // or remote, storeFor() answers honestly either way.
  useEffect(() => {
    let dead = false;
    void storeFor().feed({ limit: 200 }).then((ms) => { if (!dead) { setMetas(ms); setLoaded(true); } })
      .catch(() => { if (!dead) setFeedError(true); });
    return () => { dead = true; };
  }, []);

  // an empty Center is a dead end — "see it alive" fills it with
  // demo creations through the real publish path so the place reads
  // the way it will on a real day. One gesture clears them.
  const seeAlive = async () => {
    setSeeding(true);
    await seedDemoPlaza();
    const ms = await storeFor().feed({ limit: 200 });
    setMetas(ms); setDemo(true); setSeeding(false);
  };
  const clearDemo = async () => {
    clearDemoPlaza();
    const ms = await storeFor().feed({ limit: 200 });
    setMetas(ms); setDemo(false);
  };

  // Your Spaces — a street of doors: private drafts veiled,
  // published/shared ones glowing
  const doors = useMemo<PlazaDoor[]>(() => {
    const mine = listProjects().map((p) => ({ id: p.id, name: p.name, shared: false }));
    const shared = metas.map((m) => ({ id: `snap:${m.slug}`, name: m.title, shared: true }));
    return [...mine, ...shared];
  }, [metas]);

  // the view — one continuous camera for the page's life
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const v = new PlazaView(canvas, {
      reduced: reducedMotion(),
      onNear: setNear,
      onVenue: setVenue,
      onRoom: room => { const c = ctlRef.current; if (c?.onRoom) c.onRoom(room); else navRef.current(`/center/${room.toLowerCase()}`); },
      onEnter: (spot) => { const c = ctlRef.current; if (c?.onEnter) c.onEnter(spot); else navRef.current(`/c/${spot.slug}`); },
      onTool: () => ctlRef.current?.onTool?.(),
      onExit: () => ctlRef.current?.onExit?.(),
      onMove: setReceded,
      onPremiere: ({ spot, phase }) => {
        if (phase === 'reveal') setLifted(spot);
        else {
          setLifted((cur) => (cur?.slug === spot.slug ? null : cur));
          setSeen((prev) => {
            const next = new Set(prev); next.add(spot.slug);
            writePremiered(next);
            return next;
          });
        }
      },
    });
    viewRef.current = v;
    ctlRef.current?.onView?.(v);
    return () => { viewRef.current = null; ctlRef.current?.onView?.(null); v.dispose(); };
    // one view for the canvas's life — navigation must not rebuild it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { viewRef.current?.setLayout(layout); }, [layout]);
  useEffect(() => { viewRef.current?.setPremiereQueue(bill); }, [bill]);

  // the quiet gesture back — Esc or tapping the wordmark-less
  // stage itself is a return to the Center, always
  useEffect(() => {
    const kd = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (browse) setBrowse(false);
        else if (ctlRef.current?.inside?.()) { /* the host owns the interior's exit */ }
        else void viewRef.current?.returnToCenter();
      }
    };
    window.addEventListener('keydown', kd);
    return () => window.removeEventListener('keydown', kd);
  }, [browse]);

  // the dock returns on pointer intent near the bottom edge
  useEffect(() => {
    const pm = (e: PointerEvent) => setPeek(e.clientY > window.innerHeight - 76);
    window.addEventListener('pointermove', pm);
    return () => window.removeEventListener('pointermove', pm);
  }, []);

  const ctx = (): PlazaContext => ({
    // "my X" looks up your spaces first — the private doors — then
    // placed creations by title; the dock's shared doors are the
    // same things the plaza's markers are
    spaces: doors.filter((d) => !d.id.startsWith('snap:')),
    spots: layout.spots.map((s) => ({ slug: s.slug, title: s.meta.title, district: s.district })),
  });

  const submit = (raw: string) => {
    const room = rooms.find(r => new RegExp(`^(?:(?:take me to|go to|open) (?:the )?)?${r}(?: room)?$`, 'i').test(raw.trim()));
    if (room) return navigate(`/center/${room.toLowerCase()}`);
    const a = routeInput(raw, ctx());
    const v = viewRef.current;
    switch (a.kind) {
      case 'build':
        navigate(`/play?idea=${encodeURIComponent(a.idea)}`);
        return;
      case 'glide': {
        const an = anchorFor(a.target, layout);
        if (an) void v?.glideTo(an);
        else toast('That district is still empty');
        return;
      }
      case 'open': {
        const door = a.door;
        if (door.type === 'snapshot' && ctl) {
          const spot = layout.spots.find(s => s.slug === door.slug);
          if (spot && v) { void v.enterSpot(spot); return; }
        }
        navigate(door.type === 'space' ? `/play/${door.id}` : `/c/${door.slug}`);
        return;
      }
      case 'none':
        toast(a.message);
    }
  };

  const onDoor = (d: PlazaDoor) =>
    navigate(d.id.startsWith('snap:') ? `/c/${d.id.slice(5)}` : `/play/${d.id}`);

  const poster = near?.meta ? posterUrlFor({ ...near.meta, via: 'local' }) : null;

  return (
    <div className="plaza" data-testid="plaza">
      <canvas ref={canvasRef} className="plaza-canvas" aria-label="The Center — a walkable plaza of creations" />
      <div className="plaza-chrome">
        <Link to="/" className="wordmark" aria-label="Someday — home">someday<span className="wordmark-dot">.</span></Link>
        <button className="studio-pill" onClick={() => navigate('/')}>Back to Create</button>
      </div>
      <button className="studio-pill browse" aria-expanded={browse} onClick={() => setBrowse(!browse)}>Browse creations</button>
      <nav className={`room-doors${receded ? ' quiet' : ''}`} aria-label="Culture rooms">
        {rooms.map(room => <Link key={room} to={`/center/${room.toLowerCase()}`}>{room}</Link>)}
      </nav>
      {browse && <section className="studio-panel" aria-label="Browse creations">
        <div className="studio-actions">
          <h2>{storeFor().kind === 'local' ? 'Gather on this device' : 'Gather'}</h2>
          <button onClick={() => setBrowse(false)}>Close</button>
        </div>
        {shows.map(show => <button key={show.id} className="studio-row" onClick={() => navigate(piecePath(show))}>
          <span>{show.title || 'Untitled'}<small>{show.room} · {show.credit} · On this device</small></span>
        </button>)}
        {metas.map(m => <button className="studio-row" key={m.slug} onClick={() => navigate(`/c/${m.slug}`)}>
          <span>{m.title || 'Untitled'}<small>{[m.line, m.creator && `by ${m.creator}`].filter(Boolean).join(' · ')}</small></span>
        </button>)}
        {loaded && !metas.length && !shows.length && <p>There are no creations here yet.</p>}
      </section>}
      {!loaded && <div className="plaza-empty" role="status">{feedError
        ? 'Could not load creations. You can still explore the plaza.' : 'Finding creations...'}</div>}

      {/* the approach read — poster, name, creator, line; in on
          approach, out on leave. Never a popup. */}
      <div className={`plaza-label${near ? ' on' : ''}`} aria-live="polite">
        {near && (
          <div className="plaza-label-card">
            {poster && <img className="plaza-label-poster" src={poster} alt="" />}
            <div className="plaza-label-text">
              <strong>{near.meta.title || 'untitled'}</strong>
              <span>{[near.meta.line, `by ${near.meta.creator}`].filter(Boolean).join(' · ')}</span>
              <button onClick={() => navigate(`/c/${near.slug}`)}>Step inside</button>
            </div>
          </div>
        )}
      </div>

      {/* the premiere card — what just lifted on the stage, where
          it landed. The marker itself is where it always was. */}
      <div className={`plaza-label plaza-premiere${lifted ? ' on' : ''}`} aria-live="polite">
        {lifted && (
          <div className="plaza-label-card">
            <div className="plaza-label-text">
              <strong>{lifted.meta.title || 'untitled'}</strong>
              <span>{[lifted.meta.line, `by ${lifted.meta.creator}`].filter(Boolean).join(' · ')}</span>
              <button onClick={() => navigate(`/c/${lifted.slug}`)}>Visit this creation</button>
            </div>
          </div>
        )}
      </div>

      {/* tonight — the count of unveilings still waiting on the
          stage; it quiets while you move and goes once you've
          watched them all */}
      {bill.length > 0 && !lifted && (
        <div className={`plaza-tonight${receded ? ' receded' : ''}`} role="status">
          tonight · {bill.length === 1 ? 'an unveiling waits' : `${bill.length} unveilings wait`} on the stage
        </div>
      )}

      {/* the empty plaza gets one honest next step, not a dead end */}
      {venue && (!shows.length || receded) && <div className="plaza-empty">
        <button className="plaza-empty-btn" onClick={() => viewRef.current?.enterNearest()}>Enter {venue}</button>
      </div>}
      {shows.length > 0 && !near && !lifted && !receded && !browse && (
        <div className="plaza-empty">
          <small>On this device · {shows[0].room}</small>
          <strong>{shows[0].title || 'Untitled'}</strong>
          <span>by {shows[0].credit}</span>
          <button className="plaza-empty-btn" onClick={() => navigate(piecePath(shows[0]))}>Take a seat</button>
          {venue && <button className="studio-pill" onClick={() => viewRef.current?.enterNearest()}>Enter {venue}</button>}
        </div>
      )}
      {loaded && !venue && !shows.length && metas.length === 0 && (
        <div className="plaza-empty" role="status">
          <p>{storeFor().kind === 'local' ? 'No creations on this device yet.' : 'There’s nothing on this stage yet.'}</p>
          <button className="plaza-empty-btn" onClick={() => void seeAlive()} disabled={seeding}>
            {seeding ? 'Filling the plaza…' : 'Explore examples'}
          </button>
        </div>
      )}
      {demo && metas.length > 0 && (
        <button className="plaza-demo-clear" onClick={() => void clearDemo()}
          aria-label="Remove the demo creations">demo — clear</button>
      )}

      <p className="plaza-keys">WASD walk · drag to look · a door up close opens it · Esc returns</p>

      <PlazaDock receded={receded} peek={peek} doors={doors.slice(0, 14)}
        onCenter={() => void viewRef.current?.returnToCenter()}
        onDoor={onDoor} onSubmit={submit} />
    </div>
  );
}
