import { useEffect, useMemo, useRef, useState, type ReactNode, type PointerEvent as ReactPointerEvent } from 'react';
import { ImagineEngine, type Snapshot } from './state/engine';
import { sampleAt, isRecorded } from './motion/playback';
import { runStale } from './sim/run';
import { compareRows, compareSims } from './sim/compare';
import { BusinessPanel } from './shell/BusinessPanel';
import { canMove, resizeIntentFor, resizeReadout } from './core/manipulate';
import { isRocketAssembly, isMarbleAssembly } from './space/strategy';
import type { Intent } from './core/types';
import type { SpatialView, DragBegin, DragDelta, DragEnd } from './space/render';

// ── stage: crossfading world frames ─────────────────────────
function Stage({ frame, kind, subject, object }: { frame: string | null; kind: Snapshot['frameKind']; subject: string; object: boolean }) {
  const [stack, setStack] = useState<{ url: string; kind: Snapshot['frameKind'] }[]>([]);
  if (!frame && stack.length) setStack([]);
  else if (frame && stack[stack.length - 1]?.url !== frame) setStack([...stack.slice(-1), { url: frame, kind }]);
  return (
    <div className={`stage ${object ? 'object-view' : ''}`} aria-label="Imagination view">
      {stack.map((f, i) => <FadingImg key={f.url} url={f.url} kind={f.kind} description={i === stack.length - 1 ? subject : ''} />)}
    </div>
  );
}

function FadingImg({ url, kind, description }: { url: string; kind: Snapshot['frameKind']; description: string }) {
  return <img src={url} alt={description} className={kind === 'sketch' ? 'sketch' : ''} draggable={false} onLoad={(e) => e.currentTarget.classList.add('on')} />;
}

// ── spatial stage: the persistent thing, live ───────────────
// Same dominant surface as the image stage, but the canvas is a
// real scene — drag to orbit, pinch/scroll to move closer. The
// poster img underneath is the latest rendered snapshot (also
// what persists into history); if WebGL is missing, the poster
// is the view and nothing pretends otherwise.
function SpatialStage({ world, poster, selected, selectedId, pose, playback, ghost, onSelect, onGesture, onIdeaDrag, onIdeaLabel, onReturnToDesign, walkApi }: { world: Snapshot['world']; poster: string | null; selected: string | null; selectedId: string | null; pose: Snapshot['pose']; playback: Snapshot['playback']; ghost: Snapshot['ghostPose']; onSelect: (id: string | null) => void; onGesture: (intents: Intent[], label: string) => void; onIdeaDrag?: (end: DragEnd) => void; onIdeaLabel?: (g: DragBegin, d: DragDelta) => string; onReturnToDesign: () => void; walkApi?: { current: { enter(): boolean; leave(): void } | null } }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef<SpatialView | null>(null);
  const worldRef = useRef(world);
  const downAt = useRef<{ x: number; y: number } | null>(null);
  const dragRef = useRef<DragBegin | null>(null);
  const [dragLabel, setDragLabel] = useState<string | null>(null);
  const [poseBlock, setPoseBlock] = useState(false);
  const [walking, setWalking] = useState(false);
  const selectedIdRef = useRef(selectedId);
  const frac = (e: { clientX: number; clientY: number }, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    return { fx: (e.clientX - r.left) / r.width, fy: (e.clientY - r.top) / r.height };
  };
  useEffect(() => {
    let dead = false;
    void import('./space/render').then((m) => {
      if (dead || !canvasRef.current) return;
      viewRef.current = m.createSpatialView(canvasRef.current, worldRef.current);
      viewRef.current.setSelected(selectedIdRef.current);
      // the walkthrough is a view mode — the shell's utterance path
      // reaches it through this handle, no intents involved
      if (walkApi) walkApi.current = {
        enter: () => (viewRef.current?.enterWalkthrough(() => setWalking(false)) ?? false) && (setWalking(true), true),
        leave: () => { viewRef.current?.leaveWalkthrough(); setWalking(false); },
      };
    }).catch(() => { /* no WebGL — the poster remains the honest view */ });
    return () => { dead = true; viewRef.current?.dispose(); viewRef.current = null; };
  }, [walkApi]);
  useEffect(() => { worldRef.current = world; viewRef.current?.setWorld(world); }, [world]);
  // playback pose → live 3D every tick; the photo layer is suppressed
  // for the whole session (it depicts the at-rest design, not flight)
  useEffect(() => { viewRef.current?.setPose(pose); }, [pose]);
  // compare ghost — run B replayed translucent on the same clock
  useEffect(() => { viewRef.current?.setGhost(ghost ?? null); }, [ghost]);
  // selection → the gold ring + scale handle in the scene
  useEffect(() => { selectedIdRef.current = selectedId; viewRef.current?.setSelected(selectedId); }, [selectedId]);
  const rocket = isRocketAssembly(world);
  const marbleWorld = isMarbleAssembly(world);
  const component = rocket ? world.objects.find((o) => o.id === selectedId) : undefined;
  return (
    <div className={`stage spatial ${rocket ? 'rocket-stage' : ''}`} aria-label="Imagination view — drag to look around"
      onPointerDown={(e) => {
        downAt.current = { x: e.clientX, y: e.clientY };
        dragRef.current = null;
        if (walking) return;                         // inside the room the pointer is the look
        if (playback && playback.t > 0.001) {          // a recorded pose owns the transforms
          setPoseBlock(true);                          // — refuse honestly, offer the way back
          return;
        }
        setPoseBlock(false);
        const { fx, fy } = frac(e, e.currentTarget);
        const g = viewRef.current?.beginDrag(fx, fy, { alt: e.altKey, shift: e.shiftKey }) ?? null;
        if (g) {
          dragRef.current = g;
          onSelect(g.id);                              // a grabbed entity is a selected entity
          const n = worldRef.current.objects.find((o) => o.id === g.id)?.name ?? g.id;
          setDragLabel(g.kind === 'scale' ? 'resize' : g.kind === 'rotate' ? `turning ${n}` : g.kind === 'duplicate' ? `another ${n}` : `grabbed ${n}`);
        }
      }}
      onPointerMove={(e) => {
        const d = downAt.current;
        if (!d || !(e.buttons & 1)) return;
        const g = dragRef.current;
        if (!g) return;
        const { fx, fy } = frac(e, e.currentTarget);
        const delta = viewRef.current?.dragTo(fx, fy);
        if (!delta) return;
        const w = worldRef.current;
        const name = w.objects.find((o) => o.id === g.id)?.name ?? g.id;
        const tName = delta.droppedOn ? (w.objects.find((o) => o.id === delta.droppedOn)?.name ?? 'that') : null;
        // an idea part's drag is a param edit — show the mm it commits
        if (w.idea && g.id.startsWith('idea-') && onIdeaLabel) { setDragLabel(onIdeaLabel(g, delta)); return; }
        setDragLabel(
          g.kind === 'scale' ? resizeReadout(w, g.id, delta.factor)
          : g.kind === 'rotate' ? `turning ${name} — ${Math.round(delta.rad * 180 / Math.PI)}°`
          : tName ? (delta.dropFace === 'side'
              ? `${g.kind === 'duplicate' ? 'another' : 'attach'} ${name} to the ${tName}`
              : `${g.kind === 'duplicate' ? 'another' : 'set'} ${name} on the ${tName}`)
          : `${g.kind === 'duplicate' ? 'carrying another' : 'moving'} ${name} — ${delta.dx >= 0 ? '+' : ''}${delta.dx.toFixed(2)} × ${delta.dz >= 0 ? '+' : ''}${delta.dz.toFixed(2)} m`);
      }}
      onPointerUp={(e) => {
        const d = downAt.current; downAt.current = null;
        const g = dragRef.current; dragRef.current = null;
        if (!d || walking) return;
        if (g) {
          const end = viewRef.current?.endDrag() ?? null;
          setDragLabel(null);
          if (!end) return;
          const w = worldRef.current;
          // idea parts never take move/resize/duplicate intents — their
          // transforms are param-derived. The drag resolves to the typed
          // param edit it honestly is (one drag, one commit, honest
          // readback); a refusal says why and commits nothing.
          if (w.idea && end.id.startsWith('idea-') && onIdeaDrag) { onIdeaDrag(end); return; }
          const name = w.objects.find((o) => o.id === end.id)?.name ?? end.id;
          if (end.kind === 'move' || end.kind === 'duplicate') {
            if (Math.hypot(end.delta[0], end.delta[2]) < 0.01 && !end.droppedOn) return; // a click, not a drag
            if (end.kind === 'duplicate') {
              const tName = end.droppedOn ? (w.objects.find((o) => o.id === end.droppedOn)?.name ?? 'the surface') : null;
              onGesture([{ type: 'duplicate-entity', id: end.id, delta: end.delta, targetId: end.droppedOn ?? undefined }],
                tName ? `another ${name}, on the ${tName}` : `another ${name}`);
            } else if (end.droppedOn && end.dropFace === 'side') {
              // side-face release → structural join, measured offset
              const tName = w.objects.find((o) => o.id === end.droppedOn)?.name ?? end.droppedOn;
              onGesture([{ type: 'attach-entity', id: end.id, targetId: end.droppedOn, offset: end.attachOffset }], `attached ${name} to ${tName}`);
            } else if (end.droppedOn) {
              const tName = w.objects.find((o) => o.id === end.droppedOn)?.name ?? end.droppedOn;
              onGesture([{ type: 'place-on', id: end.id, targetId: end.droppedOn }], `${name} on the ${tName}`);
            } else {
              onGesture([{ type: 'move-entity', id: end.id, delta: end.delta }], `moved ${name}`);
            }
          } else if (end.kind === 'rotate') {
            if (Math.abs(end.rad) > 0.02) onGesture([{ type: 'rotate-entity', id: end.id, delta: end.rad }], `turned ${name} ${Math.round(end.rad * 180 / Math.PI)}°`);
          } else if (Math.abs(end.factor - 1) > 0.02) {
            const intent = resizeIntentFor(w, end.id, end.factor);
            if (intent) onGesture([intent], resizeReadout(w, end.id, end.factor));
          }
          return;
        }
        const dx = e.clientX - d.x, dy = e.clientY - d.y;
        if (dx * dx + dy * dy > 36) return;        // that was a drag — orbit, not select
        const { fx, fy } = frac(e, e.currentTarget);
        onSelect(viewRef.current?.pick(fx, fy) ?? null);
      }}
      onPointerLeave={() => { viewRef.current?.cancelDrag(); dragRef.current = null; setDragLabel(null); }}>
      {poster && <img className="spatial-poster" src={poster} alt="" draggable={false} />}
      <canvas ref={canvasRef} className="spatial-canvas" />
      {rocket && <div className="rocket-status">
        <strong>{playback ? 'Recorded trajectory' : 'Assembly inspection'}</strong>
        <span>{playback ? 'Exploratory 1-D model · compressed altitude · tracking camera' : 'Orbit to inspect · select a component · scroll to zoom'}</span>
        {!playback && <button onPointerDown={(e) => e.stopPropagation()} onClick={() => {
          const location = world.environment.location === 'Engineering laboratory' ? 'Launch Pad' : 'Engineering laboratory';
          onGesture([{ type: 'set-location', location }], location);
        }}>{world.environment.location === 'Engineering laboratory' ? 'Show launch pad' : 'Inspection studio'}</button>}
        {!playback && component?.form && <div className="component-envelope" aria-label="Component dimensions">
          <strong>{component.name}</strong>
          <span>Local form envelope · meters</span>
          <dl>{component.form.size.map((v, i) => <div key={i}><dt>{['Width', 'Height', 'Depth'][i]}</dt><dd>{v.toFixed(3)}</dd></div>)}</dl>
          <span>Parameterized geometry · illustrative construction</span>
        </div>}
      </div>}
      {marbleWorld && <div className="rocket-status marble-status">
        <strong>{playback ? 'Recorded run' : 'Marble table'}</strong>
        <span>{playback ? 'Planar rigid body · solver record on the shared clock' : 'Drag a rail or a peg · ring to turn · say “release the marble”'}</span>
      </div>}
      {world.space?.shell && !walking && <div className="select-chip gesture" style={{ pointerEvents: 'auto' }}>
        <button style={{ border: '1px solid rgba(185,151,91,.8)', background: 'none', color: 'inherit', borderRadius: 99, padding: '2px 10px', fontSize: 10, letterSpacing: '.08em', textTransform: 'uppercase', cursor: 'pointer', fontFamily: 'inherit' }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => { if (viewRef.current?.enterWalkthrough(() => setWalking(false))) setWalking(true); }}>step inside</button>
      </div>}
      {walking && <div className="select-chip gesture pose-block">
        inside — WASD walks · drag to look · Esc steps out
        <button onPointerDown={(e) => e.stopPropagation()} onClick={() => viewRef.current?.leaveWalkthrough()}>step out</button>
      </div>}
      {dragLabel && <div className="select-chip gesture">{dragLabel}</div>}
      {poseBlock && <div className="select-chip gesture pose-block">
        that's a recorded moment — not the design
        <button onClick={() => { setPoseBlock(false); onReturnToDesign(); }}>return to the design</button>
      </div>}
      {!dragLabel && !poseBlock && selected && <div className="select-chip">selected — {selected}{(() => {
        const o = world.objects.find((x) => x.id === selectedId);
        if (!o?.parent) return '';
        const chain: string[] = [];
        for (let pid: string | undefined = o.parent; pid && chain.length < 5;) {
          if (pid === world.subjectId) { chain.push(world.subject ?? 'the product'); break; }
          const p = world.objects.find((x) => x.id === pid);
          if (!p) break;
          chain.push(p.name);
          pid = p.parent;
        }
        return chain.length ? ` · ${chain.join(' → ')}` : '';
      })()}{rocket && !canMove(world, selectedId ?? undefined)
        ? ' · parameter-bound component · use properties or the resize handle'
        : ' · drag to move · ring to turn · dot to resize · ⌥drag to copy'}</div>}
    </div>
  );
}

// ── orb ─────────────────────────────────────────────────────
function Orb({ state, supported, onClick }: { state: Snapshot['orbState']; supported: boolean; onClick: () => void }) {
  return <button className={`orb ${state}`} type="button" onClick={onClick}
    aria-label={state === 'listening' ? 'Stop listening' : supported ? 'Speak your thought' : 'Type your thought'} aria-pressed={state === 'listening'}>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" aria-hidden="true">
      {state === 'listening' ? <rect x="8" y="8" width="8" height="8" rx="1" /> : <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></>}
    </svg>
  </button>;
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    return () => { if (previous?.isConnected) previous.focus(); };
  }, []);
  return <div className="sheet-scrim" onClick={onClose}>
    <div ref={ref} className="sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
        if (e.key !== 'Tab') return;
        const nodes = [...(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input, summary, [href]') ?? [])];
        const first = nodes[0], last = nodes[nodes.length - 1];
        if (e.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
      }}>
      <header><h2>{title}</h2><button className="text-close" onClick={onClose} aria-label={`Close ${title}`}>Close</button></header>
      {children}
    </div>
  </div>;
}

// ── version rail ────────────────────────────────────────────
function Rail({ snap, onPick }: { snap: Snapshot; onPick: (id: string) => void }) {
  return <div className="memory-path">
    {snap.branches.length > 1 && <div className="possibility-path" aria-label="Possibilities">
      {snap.branches.map((b) => <button key={b.id} aria-pressed={b.active} onClick={() => onPick(b.headId)}>{b.label}</button>)}
    </div>}
    <ol>{[...snap.versions].reverse().map((v) => <li key={v.id}>
      <button onClick={() => onPick(v.id)} aria-current={v.active ? 'step' : undefined}><span>{v.label}</span><small>{v.active ? 'Here, now' : v.saved ? 'Remembered' : 'Return here'}</small></button>
    </li>)}</ol>
  </div>;
}

// ── alternates ──────────────────────────────────────────────
function Alternates({ snap, onPick, onClose }: { snap: Snapshot; onPick: (id: string) => void; onClose: () => void }) {
  if (!snap.alternates?.length) return null;
  return <section className="possibilities" aria-label="Other possibilities">
    <header><p>It could also be…</p><button onClick={onClose}>Stay with this</button></header>
    <div className="possibility-spread">
      {snap.alternates.map((n, i) => <button key={n.id} className="possibility" onClick={() => onPick(n.id)} aria-label={`Explore ${n.label}`}>
        {n.frame && n.frameKind === 'final' ? <img src={n.frame} alt={n.label} /> : <div className="possibility-words"><span>0{i + 1}</span><p>{n.world.style.slice(-2).join('. ') || n.world.descriptors.slice(-2).join(', ')}</p></div>}
        <span className="possibility-name">{n.label}<span aria-hidden="true">↗</span></span>
      </button>)}
    </div>
  </section>;
}

// ── development view ────────────────────────────────────────
// "Make it real." — what the thing is, what it needs, what's next.
function DevPanel({ snap, onClose, onRun, onDecide }: { snap: Snapshot; onClose: () => void; onRun: (match: string) => void; onDecide: (value: string, decisionId: string) => void }) {
  const [choice, setChoice] = useState<string | null>(null);
  const dev = snap.development;
  if (!dev) return null;
  const open = dev.decisions.filter((d) => d.status === 'open');
  const question = open.find((d) => d.id === choice) ?? open[0];
  const ready = dev.actions.find((a) => a.providerId && a.executionMode === 'internal' && (a.status === 'ready' || a.status === 'in_progress'));
  return <section className="development" aria-label="Develop this idea">
    <header><span>A little closer to real</span><button onClick={onClose}>Back to imagining</button></header>
    <div className="development-moment" key={question?.id ?? ready?.id ?? 'next'}>
      <p className="eyebrow">{question ? 'First, a choice.' : ready ? 'Something we can do now.' : 'The next part happens outside Imagine.'}</p>
      <h2>{question?.question ?? (ready ? `Let’s draft ${ready.description.replace(/^(define|design|finalize|prepare|develop)\s+/i, '')}.` : 'Your idea is ready for another pair of hands.')}</h2>
      {question && <>
        <div className="decision-words">{question.options?.map((o) => <button key={o.id} onClick={() => onDecide(o.label, question.id)}>{o.label}<span aria-hidden="true"> ↗</span></button>)}</div>
        <form key={question.id} className="decision-answer" onSubmit={(e) => { e.preventDefault(); const answer = String(new FormData(e.currentTarget).get('answer') ?? '').trim(); if (answer) onDecide(answer, question.id); }}>
          <input name="answer" aria-label="Your decision" placeholder="Or say it your way…" required /><button type="submit">Continue</button>
        </form>
      </>}
      {!question && ready && <button className="inline-action" onClick={() => onRun(ready.description)}>Prepare a first draft <span aria-hidden="true">↗</span></button>}
      {!question && !ready && <p className="quiet">No outside work has been ordered or carried out.</p>}
    </div>
    <details className="development-notes"><summary>{dev.outputs.length ? `${dev.outputs.length} drafts · the way forward` : 'The rest can unfold from here'}</summary>
      {open.length > 1 && <div className="open-questions"><h3>Still to decide</h3>{open.map((d) => <button key={d.id} onClick={() => setChoice(d.id)}>{d.question}</button>)}</div>}
      {ready && question && <button className="inline-action" onClick={() => onRun(ready.description)}>Draft now: {ready.description}</button>}
      <h3>What this will take</h3>
      <ul>{dev.actions.map((a) => <li key={a.id}><span>{a.description}</span><small>{a.status === 'complete' ? 'Draft prepared' : a.executionMode === 'external' ? 'Needs outside help · not connected' : a.executionMode === 'user' ? 'For you to work through' : 'To develop'}</small></li>)}</ul>
      {dev.outputs.map((o) => <details key={o.id} className="draft"><summary>{o.description.split('\n')[0]}</summary><pre>{o.description}</pre></details>)}
    </details>
  </section>;
}

// ── icon set ────────────────────────────────────────────────
const I = {
  undo: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" /></svg>,
  redo: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><path d="m15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3" /></svg>,
};

function download(content: string, type: string, name: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ── app ─────────────────────────────────────────────────────
export default function App() {
  const engine = useMemo(() => new ImagineEngine(), []);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [surface, setSurface] = useState<'thought' | 'memory' | 'library' | 'together' | null>(null);
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState('');
  const [quiet, setQuiet] = useState(false);
  const quietTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  // the room walkthrough — a view mode the stage registers; utterances
  // like "walk through it" reach it here without touching the engine
  const walkApi = useRef<{ enter(): boolean; leave(): void } | null>(null);
  const photoRef = useRef<HTMLInputElement>(null);
  const priorParticipants = useRef(1);

  useEffect(() => {
    // an invite link drops you straight into the shared space
    const invited = new URLSearchParams(location.search).get('space');
    if (invited) engine.joinSpace(invited);
    const unsubscribe = engine.subscribe((s) => {
      setSnap(s);
      if (s.participants.length > priorParticipants.current) setSurface('together');
      priorParticipants.current = s.participants.length;
    });
    const saveOnLeave = () => engine.checkpoint();
    window.addEventListener('pagehide', saveOnLeave);
    return () => { unsubscribe(); window.removeEventListener('pagehide', saveOnLeave); engine.dispose(); };
  }, [engine]);

  useEffect(() => {
    const wake = () => { setQuiet(false); if (quietTimer.current) clearTimeout(quietTimer.current); quietTimer.current = setTimeout(() => setQuiet(true), 4500); };
    const onKey = (e: KeyboardEvent) => {
      wake();
      if (e.key === 'Escape') { walkApi.current?.leave(); setSurface(null); engine.dismissDevelopment(); engine.dismissAlternates(); engine.dismissSimulation(); inputRef.current?.blur(); return; }
      if (e.target instanceof HTMLElement && (e.target.matches('input, textarea, select, button, summary') || e.target.isContentEditable)) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) engine.redo(); else engine.undo(); }
      if (e.key === '/') { e.preventDefault(); inputRef.current?.focus(); }
      if (e.key === 'o') setSurface('library');
      if (e.key === ' ' && snap?.micSupported) { e.preventDefault(); engine.toggleMic(); }
    };
    window.addEventListener('pointermove', wake);
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('pointermove', wake); window.removeEventListener('pointerdown', wake); window.removeEventListener('keydown', onKey); if (quietTimer.current) clearTimeout(quietTimer.current); };
  }, [engine, snap?.micSupported]);

  // "walk through it" / "step inside" on a built room is a view mode,
  // not a thought — intercept before the engine ever sees it
  const WALK_RE = /\b(?:walk\s+through|walk\s+(?:around\s+)?inside|walkthrough|step\s+inside|step\s+into|go\s+inside|be\s+inside|enter\s+(?:the\s+)?room)\b/i;
  const WALK_BLOCK = /\b(?:door|window|opening|wall|edit|moved?|add|resize|widen|narrow|rehearse)\b/i;
  const maybeWalk = (text: string): boolean => {
    if (!snap?.world.space?.shell) return false;
    const t = text.trim();
    if (walkApi.current && /^(?:leave|exit|step out|back outside|back to orbit|come out)\b/i.test(t)) { walkApi.current.leave(); return true; }
    if (WALK_RE.test(t) && !WALK_BLOCK.test(t)) return !!walkApi.current?.enter();
    return false;
  };
  const submit = () => {
    if (!draft.trim()) return;
    const d = draft;
    if (maybeWalk(d)) { setDraft(''); return; }
    engine.type(d); setDraft(''); setSurface(null); inputRef.current?.blur();
  };
  const express = (text: string) => { setSurface(null); if (maybeWalk(text)) return; engine.type(text); };
  // photo → twin — a real photo file seeds an idea doc via the vision
  // lane; unknown objects answer honestly through the MeshProvider
  // ladder instead of drawing a made-up shape
  const photoTwin = (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith('image/')) return;
    const rd = new FileReader();
    rd.onload = () => void engine.twinFromPhoto(String(rd.result));
    rd.readAsDataURL(f);
  };
  const changeEntity = (name: string) => { setSurface(null); setDraft(`Make the ${name} `); inputRef.current?.focus(); };

  if (!snap) return null;
  const w = snap.world;
  const empty = !snap.hasWorld;
  const hasImage = !!snap.frame && snap.frameKind === 'final';
  // photographic realism is the default language — never announced
  const details = [...new Set([...w.descriptors.filter((d) => !w.subject?.includes(d)), ...w.lighting.map((l) => `${l} light`), ...w.style.filter((s) => s !== 'photographic')])];
  const context = [w.environment.location, w.environment.timeOfDay?.replace('-', ' '), w.facet].filter(Boolean).join(' · ');
  const status = snap.listening ? 'Listening…' : snap.transcript || snap.orbState === 'interpreting' ? 'Holding that thought…' : snap.materializing ? 'Giving it form…' : '';
  const share = () => {
    const lines = [w.subject ?? 'An imagination', context, details.join(', '), ...w.objects.map((o) => `${o.name}: ${[...o.descriptors, o.material, o.location].filter(Boolean).join(', ')}`), ...w.characters.map((c) => `${c.name}: ${c.descriptors.join(', ')}`), w.narrative.currentScene ?? '', ...(w.scenario ? ['Possible future — based on your assumptions', ...w.scenario.assumptions] : []), '', 'A copy of a thought from Persistent Imagination. Not a live shared session.'];
    download(lines.join('\n'), 'text/plain', 'a-thought.txt');
  };

  return <main className={`app ${isRocketAssembly(w) ? 'rocket-workspace' : ''} ${empty ? 'is-empty' : 'has-thought'} ${hasImage ? 'has-image' : ''} ${snap.devOpen ? 'is-developing' : ''} ${snap.simOpen && snap.simulation?.trajectory ? 'is-flying' : ''} ${snap.alternates ? 'is-exploring' : ''} ${quiet && !typing && !surface && !snap.devOpen && !snap.alternates ? 'is-quiet' : ''}`}
    onDragOver={(e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); }}
    onDrop={(e) => { const f = e.dataTransfer?.files?.[0]; if (f) { e.preventDefault(); photoTwin(f); } }}>
    <input ref={photoRef} type="file" accept="image/*" hidden aria-hidden="true" tabIndex={-1}
      onChange={(e) => { photoTwin(e.target.files?.[0]); e.target.value = ''; }} />
    {snap.channel === 'spatial'
      ? <SpatialStage world={w} poster={hasImage || snap.frameKind === 'sketch' ? snap.frame : null} selected={snap.selected} selectedId={snap.selectedId} pose={snap.pose} playback={snap.playback} ghost={snap.ghostPose} onReturnToDesign={() => engine.stopSim()} walkApi={walkApi}
          onSelect={(id) => engine.selectEntity(id)}
          onGesture={(intents, label) => engine.gesture(intents, label)}
          onIdeaDrag={(end) => engine.gestureIdeaDrag(end)}
          onIdeaLabel={(g, d) => engine.ideaDragLabel(g.id, g.kind, d.dx, d.dz, d.factor)} />
      : <Stage frame={hasImage ? snap.frame : null} kind={snap.frameKind} subject={w.subject ?? 'Your imagination'} object={w.representation === 'object' || w.representation === 'brand'} />}
    <header className="identity"><span>imagine</span>{snap.projects.length > 0 && <button onClick={() => setSurface('library')}>Return to a thought</button>}</header>
    {(snap.collab || snap.presence.length > 0) && <button className="presence" onClick={() => setSurface('together')} aria-label="Who's here">
      {snap.presence.length ? <>{snap.me.name} + {snap.presence.length}</> : snap.me.name}
    </button>}

    {!empty && !hasImage && <article className="thought-manuscript" aria-label="Your idea in words">
      <p className="thought-place">{context}</p>
      <h1>{w.subject ?? w.characters.map((c) => c.name).join(' & ') ?? 'A thought taking form'}</h1>
      {details.length > 0 && <p className="thought-details">{details.join('. ')}.</p>}
      {snap.frameKind === 'sketch' && snap.frame && <img className="forming" src={snap.frame} alt={`Rough forming preview of ${w.subject ?? 'your idea'}`} />}
      {w.objects.length > 0 && <div className="thought-objects">{w.objects.map((o) => <button key={o.id} onClick={() => changeEntity(o.name)} aria-label={`Change ${o.name}`}>{[...o.descriptors, o.name].join(' ')}{o.location ? `, ${o.location}` : ''}</button>)}</div>}
      {w.mode === 'story' && w.narrative.currentScene && <p className="story-line">{w.narrative.currentScene}</p>}
      <div className="view-notice" role="status">{snap.materializing ? 'The view is taking form.' : snap.frameKind === 'sketch' ? <>A rough sketch — the finished image isn't available yet.<button onClick={() => engine.retryImage()}>Try the view again</button></> : <>High-fidelity imagery isn't available right now. Your idea is still here.<button onClick={() => engine.retryImage()}>Try the view again</button></>}</div>
    </article>}

    {w.scenario && <p className="future-note">Possible future — based on your assumptions</p>}
    <div className="thought-status sr-only" role="status">{hasImage ? 'Your current view' : snap.frameKind === 'sketch' ? 'A rough sketch — the finished image isn’t available yet' : status || (!empty ? 'Your idea is here' : '')}</div>
    {snap.collab && snap.talk.length > 0 && (() => { const l = snap.talk[snap.talk.length - 1]; return <div className="talk-line" role="status"><span><em>{l.local ? l.who : l.who === 'You' ? 'Someone' : l.who}</em> {l.text}</span></div>; })()}
    <div className="utterance" role="status">{snap.transcript || snap.hint || status}</div>
    {snap.simDraft.length > 0 && !snap.simulation && <div className="sim-note">assuming — {snap.simDraft.map((d) => d.label).join(' · ')} — say “run it”</div>}

    <form className={`invitation ${typing || draft ? 'is-writing' : ''}`} onSubmit={(e) => { e.preventDefault(); submit(); }}>
      {empty && <label htmlFor="thought-input" className="invitation-label">A place to begin.</label>}
      <div className="thought-line">
        <textarea ref={inputRef} id="thought-input" rows={empty ? 2 : 1} aria-label="Your thought" value={draft} placeholder={empty ? 'Imagine…' : 'Change something…'} spellCheck autoComplete="off"
          onChange={(e) => setDraft(e.target.value)} onFocus={() => setTyping(true)} onBlur={() => setTyping(false)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }} />
        <div className="thought-tools"><Orb state={snap.orbState} supported={snap.micSupported} onClick={() => snap.micSupported ? engine.toggleMic() : inputRef.current?.focus()} />
          <button className="express photo" type="button" aria-label="Twin a photo — drop or pick an image" title="Twin a photo — drop an image anywhere, or pick one"
            onClick={() => photoRef.current?.click()}>◈</button>
          {draft.trim() && <button className="express" type="submit" aria-label="Express thought">↗</button>}</div>
      </div>
      {empty && <p className="invitation-foot">Give a thought a little room. Type, or speak.</p>}
      {empty && <div className="invitation-chips" aria-label="Ways to begin">
        {[
          ['a marble run', 'build me a marble run'],
          ['a rocket', 'a reusable two-stage rocket designed to reach 30 km'],
          ['a chair', 'a chair I can knock over'],
          ['a tiny café', 'a tiny café on a corner'],
        ].map(([label, utterance]) => (
          <button key={label} type="button" className="begin-chip" onClick={() => express(utterance)}>{label}</button>
        ))}
        <button type="button" className="begin-chip surprise" onClick={() => {
          const pick = ['build me a marble run', 'a reusable two-stage rocket designed to reach 30 km', 'a chair I can knock over', 'a tiny café on a corner'];
          express(pick[Math.floor(Math.random() * pick.length)]);
        }}>surprise me</button>
      </div>}
    </form>

    {!empty && <footer className="thought-edge">
      <button onClick={() => setSurface('memory')} disabled={!snap.versions.length}>Earlier</button>
      <button className="thought-name" onClick={() => setSurface('thought')} aria-label="About this thought">{w.subject ?? 'This thought'}<span aria-hidden="true"> ···</span></button>
      <button onClick={() => engine.capture()}>Capture</button>
      <button onClick={() => { if (!snap.collab) engine.shareSpace(); setSurface('together'); }}>{snap.presence.length ? 'Together' : 'Share'}</button>
    </footer>}

    {snap.captures.length > 0 && <details className="captures-tray">
      <summary>Captures · {snap.captures.length}</summary>
      <div className="captures-strip" role="list">
        {snap.captures.map((c) => (
          <button key={c.id} role="listitem" className={`capture ${c.current ? 'current' : 'earlier'} ${c.url ? '' : 'empty'}`}
            disabled={!c.url} onClick={() => c.url && window.open(c.url, '_blank', 'noopener')}
            title={c.status === 'ready' || c.status === 'ready_with_warning' ? 'Open capture' : (c.status === 'pending' ? 'Rendering…' : 'Capture unavailable')}>
            {c.url ? <img src={c.url} alt={`Capture of revision ${c.revision}`} /> : <span className="capture-dot" aria-hidden="true" />}
            <span className="capture-label">{c.current ? `revision ${c.revision}` : 'earlier version'}{c.status === 'pending' ? ' · rendering' : c.url ? '' : ' · unavailable'}</span>
          </button>
        ))}
      </div>
    </details>}

    <Alternates snap={snap} onPick={(id) => engine.chooseAlternate(id)} onClose={() => engine.dismissAlternates()} />
    {snap.devOpen && <DevPanel snap={snap} onClose={() => engine.dismissDevelopment()} onRun={(m) => engine.runAction(m)} onDecide={(v, id) => engine.decide(v, id)} />}
    {snap.simOpen && snap.simulation && <SimCard sim={snap.simulation} runs={snap.simRuns} sims={w.simulations ?? []} subject={w.subject} engine={engine} pb={snap.playback} opt={snap.opt} w={w} compare={snap.compare} onClose={() => engine.dismissSimulation()} />}
    {w.business && <BusinessPanel world={w} />}

    {surface === 'memory' && <Sheet title="Earlier" onClose={() => setSurface(null)}>
      <p className="quiet">Nothing you explored has to be lost.</p>
      <div className="undo-line"><button onClick={() => engine.undo()} disabled={!snap.canUndo}>{I.undo} Undo</button><button onClick={() => engine.redo()} disabled={!snap.canRedo}>{I.redo} Redo</button></div>
      <Rail snap={snap} onPick={(id) => { engine.restoreVersion(id); setSurface(null); }} />
    </Sheet>}
    {surface === 'thought' && <Sheet title={w.subject ?? 'This thought'} onClose={() => setSurface(null)}>
      <p className="quiet">{context}</p>
      <nav className="thought-gestures" aria-label="Explore this thought">
        <button onClick={() => express('zoom in')}>A closer look</button>
        <button onClick={() => express('show me the interior')}>Inside</button>
        <button onClick={() => express('show me the same concept from the street')}>Outside</button>
        <button onClick={() => express('give me three directions')}>Other possibilities</button>
        <button onClick={() => express('make it real')}>Make it real</button>
      </nav>
      {w.objects.length > 0 && <div className="entity-words"><p className="eyebrow">Something to change</p>{w.objects.map((o) => <button key={o.id} onClick={() => changeEntity(o.name)}>{o.name}</button>)}</div>}
      <div className="thought-utilities"><button onClick={() => { engine.saveCurrent(w.subject ?? undefined); setSurface(null); }}>Remember this</button>
        <button onClick={() => setSurface('library')}>Remembered thoughts</button>
        {hasImage && <button onClick={() => { const a = document.createElement('a'); a.href = engine.exportFrame()!; a.download = 'imagine.jpg'; a.click(); }}>Keep the view</button>}
      </div>
    </Sheet>}
    {surface === 'library' && <Sheet title="Thoughts to return to" onClose={() => setSurface(null)}>
      {snap.projects.length ? <div className="remembered">{snap.projects.map((p) => <button key={p.id} onClick={() => { engine.resumeProject(p.id); setSurface(null); }}><span>{p.name}</span><small>{new Date(p.updatedAt).toLocaleDateString()}</small></button>)}</div> : <p className="quiet">Say “save this” when a thought feels worth keeping.</p>}
    </Sheet>}
    {surface === 'together' && <TogetherSheet snap={snap} subject={w.subject} onClose={() => setSurface(null)} onShare={share}
      onInvite={() => engine.shareSpace()} onLeave={() => { engine.leaveSpace(); setSurface(null); }} onRename={(n) => engine.renameMe(n)} />}
  </main>;
}

// ── together: presence, invite, the conversation ────────────
// The room is real — the link joins this space on this device.
// Remote transport is honest: it says what it is.
function TogetherSheet({ snap, subject, onClose, onShare, onInvite, onLeave, onRename }: {
  snap: Snapshot; subject: string | null; onClose: () => void; onShare: () => void;
  onInvite: () => string | null; onLeave: () => void; onRename: (n: string) => void;
}) {
  const [link, setLink] = useState<string | null>(snap.collab && snap.spaceId ? `${location.origin}${location.pathname}?space=${snap.spaceId}` : null);
  const [copied, setCopied] = useState(false);
  const [naming, setNaming] = useState(false);
  const invite = () => { const url = onInvite(); if (url) setLink(url); return url; };
  const copy = async () => {
    const url = link ?? invite();
    if (!url) return;
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1800); }
    catch { /* clipboard blocked — show the link to copy by hand */ }
  };
  return <Sheet title="Together" onClose={onClose}>
    {subject && <p className="share-thought">{subject}</p>}
    <div className="peers" aria-label="Who's here">
      <div className="peer"><span className="peer-dot you" /><span>{snap.me.name}</span><small>you</small>
        <button className="peer-rename" onClick={() => setNaming(!naming)}>{naming ? 'done' : 'rename'}</button></div>
      {naming && <form className="peer-name-form" onSubmit={(e) => { e.preventDefault(); const v = String(new FormData(e.currentTarget).get('n') ?? '').trim(); if (v) { onRename(v); setNaming(false); } }}>
        <input name="n" defaultValue={snap.me.name === 'You' ? '' : snap.me.name} placeholder="Your name" autoFocus /></form>}
      {snap.presence.map((p) => <div key={p.peer.id} className="peer"><span className="peer-dot" /><span>{p.peer.name === 'You' ? 'Someone' : p.peer.name}</span>
        <small>{p.viewing ? `looking at ${p.viewing}` : 'here'}</small></div>)}
      {!snap.presence.length && snap.collab && <p className="quiet">Just you, for now. The link brings someone in.</p>}
    </div>
    {snap.collabSupported ? (snap.sharedGate && !snap.sharedGate.open && !snap.collab)
      ? <p className="quiet">{snap.sharedGate.reason} — one shared world opens once they're approved. A written copy still works.</p>
      : <div className="invite">
      {link
        ? <><input className="invite-link" readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
            <button className="inline-action" onClick={copy}>{copied ? 'Copied' : 'Copy the link ↗'}</button></>
        : <button className="inline-action" onClick={invite}>Come look at this with me ↗</button>}
      <p className="quiet">{link
        ? 'They open the link and they’re inside the idea — every change lands for both of you. Same device today; a remote room is the honest next step.'
        : 'This becomes a shared space — anyone with the link joins you here.'}</p>
    </div> : <p className="quiet">This browser can’t host a shared space. The idea is still yours to share as a copy.</p>}
    {snap.talk.length > 0 && <div className="talk-log" aria-label="The conversation">
      {snap.talk.slice(-8).map((l, i) => <p key={l.at + i} className={l.local ? 'local' : ''}><em>{l.local ? l.who : l.who === 'You' ? 'Someone' : l.who}</em>{l.text}</p>)}
    </div>}
    <div className="thought-utilities">
      <button onClick={onShare}>A written copy instead</button>
      {snap.collab && <button onClick={onLeave}>Leave the space</button>}
    </div>
  </Sheet>;
}

// ── flight experiment — a trajectory run with charts, playback
// and run-over-run deltas. Every number comes from the solver.
type Sim = import('./core/types').Simulation;
type TPoint = NonNullable<Sim['trajectory']>[number];

// chart series derive from the fields the solver actually emitted —
// the panel serves any trajectory model, not just the rocket
const SERIES: Record<string, { label: string; unit: string; scale?: number }> = {
  h: { label: 'altitude', unit: 'km', scale: 1000 },
  v: { label: 'velocity', unit: 'm/s' },
  a: { label: 'acceleration', unit: 'g', scale: 9.80665 },
  m: { label: 'vehicle mass', unit: 'kg' },
  q: { label: 'dynamic pressure', unit: 'kPa', scale: 1000 },
  th: { label: 'thrust', unit: 'kN', scale: 1000 },
  deg: { label: 'angle', unit: '°' },
  om: { label: 'angular rate', unit: '°/s' },
  x: { label: 'table x', unit: 'm' },
  z: { label: 'table z', unit: 'm' },
  sp: { label: 'speed', unit: 'm/s' },
  sx: { label: 'slider position', unit: 'mm', scale: 0.001 },
  sv: { label: 'slider velocity', unit: 'm/s' },
  sa: { label: 'slider acceleration', unit: 'm/s²' },
};
const HIDE_SERIES = new Set(['stage', 'engine', 'prop', 'drag', 'rho', 'roll']);
const SERIES_ORDER = ['h', 'v', 'a', 'm', 'q', 'th', 'deg', 'om', 'sp', 'x', 'z', 'sx', 'sv', 'sa'];

// editable model parameters — commits go through the same
// conversational path as typed commands, so intent, canonical
// state, and rerun all stay single-sourced
const PARAM_EDIT: Array<{ key: string; unit?: string; scale?: number }> = [
  // staged keys first — a two-stage vehicle edits per stage; keys
  // absent from the run's variables render nothing, so the same
  // list serves single-stage and staged models
  { key: 's1.thrust', unit: 'kN', scale: 1000 }, { key: 's2.thrust', unit: 'kN', scale: 1000 }, { key: 's3.thrust', unit: 'kN', scale: 1000 },
  { key: 's1.dryMass', unit: 'kg' }, { key: 's2.dryMass', unit: 'kg' }, { key: 's3.dryMass', unit: 'kg' },
  { key: 's1.propMass', unit: 'kg' }, { key: 's2.propMass', unit: 'kg' }, { key: 's3.propMass', unit: 'kg' },
  { key: 's1.isp', unit: 's' }, { key: 's2.isp', unit: 's' }, { key: 's3.isp', unit: 's' },
  { key: 'thrust', unit: 'N' }, { key: 'isp', unit: 's' }, { key: 'dryMass', unit: 'kg' },
  { key: 'propMass', unit: 'kg' }, { key: 'cd' }, { key: 'diameter', unit: 'm' },
  { key: 'targetAlt', unit: 'km', scale: 1000 }, { key: 'length', unit: 'm' },
  { key: 'chuteArea', unit: 'm²' }, { key: 'deployAlt', unit: 'm' },
];
function ParamEdit({ sim, onEdit }: { sim: Sim; onEdit: (label: string, text: string) => void }) {
  const vars = sim.variables ?? [];
  // rocket gets the curated row; other trajectory models list their
  // own declared variables — same conversational commit path either way
  const defs = PARAM_EDIT.some(({ key }) => vars.some((x) => x.key === key))
    ? PARAM_EDIT
    : vars.filter((x) => x.value != null).map((x) => ({ key: x.key, unit: x.unit, scale: undefined as number | undefined }));
  return <div className="param-edit" aria-label="Model parameters">
    {defs.map(({ key, unit, scale }) => {
      const v = vars.find((x) => x.key === key);
      if (!v || v.value == null) return null;
      const shown = scale ? v.value / scale : v.value;
      const commit = (raw: string) => {
        const n = +raw;
        if (!Number.isFinite(n) || n === shown) return;
        onEdit(v.label, `set ${v.label} to ${n}${unit ? ` ${unit}` : ''}`);
      };
      return <label key={key} title={v.source === 'known' ? 'stated by you' : 'inferred default'}>
        <small>{v.label}{v.source === 'known' ? ' •' : ''}</small>
        <span><input defaultValue={+shown.toFixed(4)} key={`${sim.id}:${key}`}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
          onBlur={(e) => commit(e.target.value)} />{unit && <em>{unit}</em>}</span>
      </label>;
    })}
  </div>;
}

function FlightPanel({ sim, runs, engine, pb, w, onCompare }: { sim: Sim; runs: Sim[]; engine?: ImagineEngine; pb?: Snapshot['playback']; w?: Snapshot['world']; onCompare?: () => boolean | void }) {
  // the shared simulation clock — viewport pose, these charts, the
  // readouts, and the event rail all read the same t. Playback uses
  // the recorded run; an early-terminated run ends where it ended.
  const pts = useMemo(() => sim.trajectory ?? [], [sim.trajectory]);
  const dur = pts.at(-1)?.t ?? 1;
  const mine = pb && pb.runId === sim.id;
  const t = mine ? pb.t : 0;
  const playing = !!mine && pb.playing;
  const speed = mine ? pb.speed : 1;
  // same interpolated sample the pose uses — readouts and viewport
  // can never show different state
  const cur = pts.length ? sampleAt(pts, t) : null;
  const eventKinds = useMemo(() => [...new Set((sim.events ?? []).map((e) => e.kind))], [sim.events]);
  const m = sim.metrics ?? {};
  const num = (v: unknown) => typeof v === 'number' ? v : 0;
  const isRocket = sim.model === 'rocket';
  const isMarble = sim.model === 'marble';
  const isMech = sim.model === 'mechanism';
  const apogeeKm = num(m.apogee) / 1000;
  const targetKm = num(m.targetAlt) / 1000;
  // the chips name their run's headline metric — apogee for rockets,
  // goal state for the marble table, the outcome for the chair,
  // stroke for the mechanism
  const chipMetric = (r: Sim) => isRocket
    ? (typeof r.metrics?.apogee === 'number' ? `${((r.metrics.apogee as number) / 1000).toFixed(1)} km` : '—')
    : isMarble
      ? `${r.metrics?.goal ? '✓ ' : ''}${typeof r.metrics?.flightT === 'number' ? `${(r.metrics.flightT as number).toFixed(1)}s` : '—'}`
      : isMech
        ? (typeof r.metrics?.stroke === 'number' ? `${Math.round((r.metrics.stroke as number) * 1000)} mm` : '—')
        : r.metrics?.outcome === 'fell' ? 'fell' : r.metrics?.outcome === 'recovered' ? 'stood' : '—';
  const chips = runs.map((r, i) => ({ i, r }));
  // staleness is computed against the CURRENT design each render —
  // stored records are never rewritten to mark themselves
  const staleIds = useMemo(() => new Set(w ? runs.filter((r) => runStale(r, w)).map((r) => r.id) : []), [runs, w]);
  const staleNow = !!w && staleIds.has(sim.id);
  const seriesKeys = useMemo(() => {
    const first = pts[0] ?? {};
    return SERIES_ORDER.filter((k) => typeof (first as Record<string, unknown>)[k] === 'number' && !HIDE_SERIES.has(k));
  }, [pts]);
  return <div className="flight">
    {chips.length > 1 && <div className="run-strip" aria-label="Experiment history">
      {chips.map(({ i, r }) => <button key={r.id} className={`run-chip ${r.id === sim.id ? 'now' : ''} ${pb?.runId === r.id ? 'playing' : ''} ${staleIds.has(r.id) ? 'stale' : ''}`}
        onClick={() => engine?.viewSim(r.id)} title={r.opt ? `${r.opt.accepted ? 'accepted' : 'rejected'} — ${r.opt.reason}` : 'Replay this run'}>
        Run {String(i + 1).padStart(2, '0')}<small>{r.name}</small>
        {r.opt && <em className={r.opt.accepted ? 'opt-acc' : 'opt-rej'}>{r.opt.accepted ? '✓' : '✗'}</em>}
        <strong>{chipMetric(r)}</strong>
        {staleIds.has(r.id) && <em className="chip-stale">stale</em>}
      </button>)}
      {onCompare && chips.filter((c) => (c.r.trajectory?.length ?? 0) > 0).length > 1 &&
        <button className="cmp-open" onClick={() => onCompare()} title="Compare the last two recorded runs — A plays, B ghosts">⇄ compare</button>}
    </div>}
    {staleNow && <div className="sim-stale" role="note">
      stale — the design changed since this run <button onClick={() => engine?.type('run the simulation')}>re-run</button>
    </div>}
    {isRocket && <div className="flight-metrics" aria-label="Results">
      <div><small>max altitude</small><strong>{apogeeKm.toFixed(1)} km</strong></div>
      <div><small>max velocity</small><strong>{Math.round(num(m.vmax))} m/s</strong></div>
      <div><small>max accel</small><strong>{(num(m.amax) / 9.80665).toFixed(1)} g</strong></div>
      <div><small>burn time</small><strong>{m.tBurnout != null ? `${num(m.tBurnout).toFixed(0)} s` : '—'}</strong></div>
      <div><small>propellant used</small><strong>{Math.round(num(m.propUsed))} kg</strong></div>
      {m.vImpact !== undefined && <div><small>touchdown</small><strong>{m.vImpact == null ? 'not recorded' : `${num(m.vImpact).toFixed(1)} m/s${m.tDeploy != null ? ' · chute' : ''}`}</strong></div>}
      <div className={`target ${m.targetMet ? 'met' : 'miss'}`}><small>{targetKm} km target</small><strong>{m.targetMet ? 'reached' : 'missed'}</strong></div>
    </div>}
    {isMarble && <div className="flight-metrics" aria-label="Results">
      <div className={`target ${m.goal ? 'met' : 'miss'}`}><small>goal</small><strong>{m.outcome === 'goal' ? 'through the gate' : m.outcome === 'missed' ? 'off the edge' : m.outcome === 'settled' ? 'came to rest' : 'still rolling'}</strong></div>
      <div><small>run time</small><strong>{m.flightT != null ? `${num(m.flightT).toFixed(2)} s` : '—'}</strong></div>
      <div><small>path length</small><strong>{m.pathL != null ? `${num(m.pathL).toFixed(2)} m` : '—'}</strong></div>
      <div><small>peak speed</small><strong>{m.maxSpeed != null ? `${num(m.maxSpeed).toFixed(2)} m/s` : '—'}</strong></div>
      <div><small>contacts</small><strong>{m.hits ?? 0}</strong></div>
      {m.missBy ? <div><small>missed by</small><strong>{num(m.missBy).toFixed(2)} m</strong></div> : null}
    </div>}
    {isMech && <div className="flight-metrics" aria-label="Results">
      <div><small>stroke</small><strong>{m.stroke != null ? `${Math.round(num(m.stroke) * 1000)} mm` : '—'}</strong></div>
      <div><small>crank radius</small><strong>{m.crankRadius != null ? `${Math.round(num(m.crankRadius) * 1000)} mm` : '—'}</strong></div>
      <div><small>input</small><strong>{m.rpm != null ? `${num(m.rpm)} rpm` : '—'}</strong></div>
      <div><small>peak slider speed</small><strong>{m.vMax != null ? `${num(m.vMax).toFixed(3)} m/s` : '—'}</strong></div>
      <div><small>peak acceleration</small><strong>{m.aMax != null ? `${num(m.aMax).toFixed(1)} m/s²` : '—'}</strong></div>
      <div><small>revolution</small><strong>{m.period != null ? `${num(m.period).toFixed(2)} s` : '—'}</strong></div>
    </div>}
    {!isRocket && !isMarble && !isMech && <div className="flight-metrics" aria-label="Results">
      <div><small>outcome</small><strong>{m.outcome === 'fell' ? 'fell over' : m.outcome === 'recovered' ? 'stood back up' : '—'}</strong></div>
      <div><small>tip time</small><strong>{m.tipT != null ? `${num(m.tipT).toFixed(2)} s` : '—'}</strong></div>
      <div><small>balance angle</small><strong>{m.thetaStar != null ? `${num(m.thetaStar).toFixed(1)}°` : '—'}</strong></div>
      <div><small>impact rate</small><strong>{m.omImpact != null ? `${Math.round(num(m.omImpact) * 180 / Math.PI)} °/s` : '—'}</strong></div>
      <div className="target"><small>push needed</small><strong>{m.pushMin != null ? `${num(m.pushMin).toFixed(2)} rad/s` : '—'}</strong></div>
    </div>}
    <div className="flight-body">
      <div className="flight-charts">
        {seriesKeys.map((k) => {
          const s = SERIES[k];
          return <MiniChart key={k} pts={pts} dur={dur} t={t}
            pick={(p) => (Number((p as unknown as Record<string, unknown>)[k]) || 0) / (s.scale ?? 1)}
            label={s.label} unit={s.unit} target={k === 'h' && targetKm ? targetKm : undefined}
            onSeek={engine ? (tt) => { if (!mine) engine.playSim(sim.id); engine.pauseSim(); engine.seekSim(tt); } : undefined} />;
        })}
      </div>
      {isRocket && <div className="flight-track" aria-label="Altitude track">
        <div className="track-line" />
        {targetKm > 0 && <div className="track-target" style={{ bottom: `${Math.min(100, targetKm / Math.max(apogeeKm, targetKm) * 100)}%` }}><small>target</small></div>}
        <div className="track-dot" style={{ bottom: `${Math.min(100, (cur?.h ?? 0) / 1000 / Math.max(apogeeKm, targetKm) * 100)}%` }} />
        <div className="track-read">
          <strong>{((cur?.h ?? 0) / 1000).toFixed(2)} km</strong>
          <span>{Math.round(cur?.v ?? 0)} m/s</span>
          <span>{Math.round(cur?.m ?? 0)} kg</span>
          <em>t+{(cur?.t ?? 0).toFixed(1)}s · {isRecorded(pts, cur?.t ?? 0) ? 'solver' : 'interp'}</em>
        </div>
      </div>}
      {isMarble && (() => {
        // a top-down plan view of the run — the same recorded samples
        // the charts use, drawn in the table's own frame
        const xs = pts.map((p) => p.x ?? 0);
        const zs = pts.map((p) => p.z ?? 0);
        const x0 = xs.length ? Math.min(...xs, 0) : 0, x1 = xs.length ? Math.max(...xs, 0.35) : 0.35;
        const z0 = zs.length ? Math.min(...zs, 0) : 0, z1 = zs.length ? Math.max(...zs, 0.65) : 0.65;
        const sx = (v: number) => `${(12 + (v - x0) / Math.max(0.01, x1 - x0) * 76).toFixed(1)}%`;
        const sy = (v: number) => `${(12 + (v - z0) / Math.max(0.01, z1 - z0) * 76).toFixed(1)}%`;
        return <div className="flight-track marble-track" aria-label="Table plan">
          <div className="track-line" />
          <div className="track-goal" style={{ left: sx(0), bottom: '4%' }}><small>goal</small></div>
          <div className="track-dot" style={{ left: sx(cur?.x ?? 0), bottom: sy(cur?.z ?? 0) }} />
          <div className="track-read">
            <strong>{(cur?.sp ?? 0).toFixed(2)} m/s</strong>
            <span>x {(cur?.x ?? 0).toFixed(2)} · z {(cur?.z ?? 0).toFixed(2)}</span>
            <em>t+{(cur?.t ?? 0).toFixed(2)}s · {isRecorded(pts, cur?.t ?? 0) ? 'solver' : 'interp'}</em>
          </div>
        </div>;
      })()}
      {isMech && (() => {
        // the slider's stroke — a straight track from −r to +r; the
        // dot rides the same recorded sample the viewport plays
        const r = num(m.crankRadius) || 1;
        const frac = Math.max(-1, Math.min(1, (cur?.sx ?? 0) / r));
        return <div className="flight-track mech-track" aria-label="Slider stroke">
          <div className="track-line" />
          <div className="track-dot" style={{ bottom: `${50 + frac * 44}%` }} />
          <div className="track-read">
            <strong>{((cur?.sx ?? 0) * 1000).toFixed(0)} mm</strong>
            <span>crank {(cur?.deg ?? 0).toFixed(0)}° · {(cur?.sv ?? 0).toFixed(2)} m/s</span>
            <em>t+{(cur?.t ?? 0).toFixed(2)}s · {isRecorded(pts, cur?.t ?? 0) ? 'solver' : 'interp'}</em>
          </div>
        </div>;
      })()}
      {!isRocket && !isMarble && !isMech && <div className="flight-track" aria-label="Tip angle track">
        <div className="track-line" />
        <div className="track-dot" style={{ bottom: `${Math.min(100, (cur?.deg ?? 0) / 90 * 100)}%` }} />
        <div className="track-read">
          <strong>{(cur?.deg ?? 0).toFixed(1)}°</strong>
          <span>{Math.round(cur?.om ?? 0)} °/s</span>
          <em>t+{(cur?.t ?? 0).toFixed(2)}s · {isRecorded(pts, cur?.t ?? 0) ? 'solver' : 'interp'}</em>
        </div>
      </div>}
    </div>
    {engine && <ParamEdit sim={sim} onEdit={(_l, text) => engine.type(text)} />}
    {engine && <div className="flight-play">
      <button onClick={() => playing ? engine.pauseSim() : engine.playSim(sim.id)}>{playing ? 'Pause' : t > 0 && t < dur ? 'Resume' : 'Play trajectory'}</button>
      <input type="range" min={0} max={dur} step={dur / 400} value={t}
        onChange={(e) => { if (!mine) engine.playSim(sim.id); engine.pauseSim(); engine.seekSim(+e.target.value); }}
        aria-label="Simulation time" />
      <select value={speed} onChange={(e) => { if (!mine) engine.playSim(sim.id); engine.pauseSim(); engine.setSimSpeed(+e.target.value); }} aria-label="Playback speed">
        {[0.25, 0.5, 1, 2, 4, 8].map((x) => <option key={x} value={x}>{x}×</option>)}
      </select>
      {eventKinds.map((k) => <button key={k} className="ev-seek" onClick={() => { if (!mine) engine.playSim(sim.id); engine.pauseSim(); engine.seekSimEvent(k); }}>{k}</button>)}
      <button onClick={() => engine.type('run the simulation')}>Run again</button>
      {mine && <button className="ev-stop" onClick={() => engine.stopSim()}>Settle</button>}
    </div>}
    {sim.vs && <div className="sim-vs">
      <p className="eyebrow">vs {sim.vs.runA}</p>
      <div className="vs-deltas">{sim.vs.deltas.filter((d) => d.delta !== 0).map((d) =>
        <span key={d.key} className={`vs-delta ${(d.delta ?? 0) > 0 ? 'up' : 'down'}`}>
          {d.label}<strong>{d.key === 'targetMet' ? (d.to ? 'now reached' : 'now missed') : `${(d.delta ?? 0) > 0 ? '+' : ''}${d.unit === 'km' ? `${((d.delta ?? 0) / 1000).toFixed(2)} km` : d.unit === 'g' ? `${((d.delta ?? 0) / 9.80665).toFixed(1)} g` : d.unit === 'kPa' ? `${((d.delta ?? 0) / 1000).toFixed(1)} kPa` : d.unit === 'N' && Math.abs(d.delta ?? 0) >= 1000 ? `${((d.delta ?? 0) / 1000).toFixed(0)} kN` : Math.round(d.delta ?? 0).toLocaleString() + (d.unit ? ` ${d.unit}` : '')}`}</strong>
        </span>)}
      </div>
      {!!sim.vs.changed.length && <div className="vs-changed">{sim.vs.changed.map((c) =>
        <span key={c.key}>{c.label}{c.from !== undefined && c.to !== undefined && <em>{c.from.toLocaleString()} → {c.to.toLocaleString()}{c.unit ? ` ${c.unit}` : ''}</em>}</span>)}
      </div>}
      <p className="vs-text">{sim.vs.text}</p>
    </div>}
  </div>;
}

function MiniChart({ pts, dur, t, pick, label, unit, target, onSeek }: { pts: TPoint[]; dur: number; t: number; pick: (p: TPoint) => number; label: string; unit: string; target?: number; onSeek?: (t: number) => void }) {
  const W = 300, H = 84, PAD = 4;
  const [hover, setHover] = useState<number | null>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const vals = pts.map(pick);
  const max = Math.max(target ?? 0, ...vals) * 1.06 || 1;
  const min = Math.min(0, ...vals);
  const X = (tt: number) => PAD + (tt / Math.max(dur, 1e-9)) * (W - PAD * 2);
  const Y = (v: number) => H - PAD - ((v - min) / (max - min || 1)) * (H - PAD * 2);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.t).toFixed(1)},${Y(pick(p)).toFixed(1)}`).join(' ');
  // hover reads the same interpolated sample the pose and readouts
  // use — the chart never shows a different state than the viewport
  const probe = pts.length ? sampleAt(pts, hover ?? t) : null;
  const cur = pts.length ? pts.reduce((a, b) => Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a, pts[0]) : null;
  const tOf = (e: ReactPointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(dur, ((e.clientX - r.left) / r.width) * dur));
  };
  return <div className="mini-chart">
    <div className="mini-chart-head"><span>{label}</span><strong>{probe ? `${pick(probe as TPoint).toLocaleString(undefined, { maximumFractionDigits: 1 })} ${unit}` : ''}</strong></div>
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`${label} over time`}
      onPointerMove={(e) => { const tt = tOf(e); setHover(tt); if (scrubbing && onSeek) onSeek(tt); }}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setScrubbing(true); const tt = tOf(e); setHover(tt); if (onSeek) onSeek(tt); }}
      onPointerUp={() => setScrubbing(false)}
      onPointerLeave={() => { setHover(null); setScrubbing(false); }}>
      {target !== undefined && <line x1={X(0)} x2={X(dur)} y1={Y(target)} y2={Y(target)} className="chart-target" />}
      <path d={d} className="chart-line" />
      {hover !== null && <line x1={X(hover)} x2={X(hover)} y1={PAD} y2={H - PAD} className="chart-hover" />}
      {cur && <line x1={X(t)} x2={X(t)} y1={PAD} y2={H - PAD} className="chart-play" />}
    </svg>
    <div className="mini-chart-axes"><span>{max.toLocaleString(undefined, { maximumFractionDigits: 1 })} {unit}</span>
      <span>{hover !== null ? `t+${hover.toFixed(1)}s` : ''}</span>
      <span>0 → {dur.toFixed(0)}s</span></div>
  </div>;
}

// ── run comparison — two immutable records side by side ─────────
// everything shown is read off the recorded runs: metrics deltas,
// the changed parameters, the same shared clock scrubbing both.
// Run B ghosts into the viewport; "keep" restores a run's recorded
// design snapshot as a new commit — never a rewrite.
function ComparePanel({ compare, sims, engine, pb }: { compare: NonNullable<Snapshot['compare']>; sims: Sim[]; engine?: ImagineEngine; pb?: Snapshot['playback'] }) {
  const a = sims.find((s) => s.id === compare.aId);
  const b = sims.find((s) => s.id === compare.bId);
  if (!a || !b) return null;
  const rows = compareRows(a, b);
  // the comparison text is recorded on the later run (B) — recompute
  // only if this pair was never compared on record
  const explain = b.vs?.runA === (a.name || a.id) ? b.vs : compareSims(a, b);
  const fmt = (v: number | undefined, unit?: string, digits = 1) =>
    v === undefined ? '—' : unit === 'km' ? `${(v / 1000).toFixed(digits)} km`
      : unit === 'g' ? `${(v / 9.80665).toFixed(digits)} g`
      : unit === 'kPa' ? `${(v / 1000).toFixed(digits)} kPa`
      : unit === 'N' && Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(digits)} kN`
      : `${v.toLocaleString(undefined, { maximumFractionDigits: digits })}${unit ? ` ${unit}` : ''}`;
  const bIdx = sims.findIndex((s) => s.id === b.id);
  const aIdx = sims.findIndex((s) => s.id === a.id);
  return <div className="cmp" aria-label="Run comparison">
    <div className="cmp-head">
      <p className="eyebrow">compare — two recorded runs, one clock</p>
      <button className="cmp-close" onClick={() => engine?.stopCompare()}>close</button>
    </div>
    <div className="cmp-runs">
      <button className={`cmp-run ${pb?.runId === a.id ? 'playing' : ''}`} onClick={() => engine?.viewSim(a.id)}
        title="View run A — plays on the shared clock">
        <strong>A</strong> {a.name}<small>{a.model} {a.modelVersion} · solver output</small>
      </button>
      <button className={`cmp-run ghost ${pb?.runId === b.id ? 'playing' : ''}`} onClick={() => engine?.viewSim(b.id)}
        title="View run B — renders as the translucent ghost at the same time">
        <strong>B</strong> {b.name}<small>{b.model} {b.modelVersion} · the ghost</small>
      </button>
    </div>
    {a.trajectory?.length && b.trajectory?.length
      ? <OverlayChart a={a} b={b} pb={pb} onSeek={engine ? (tt) => { if (pb?.runId !== a.id) engine.playSim(a.id); engine.pauseSim(); engine.seekSim(tt); } : undefined} />
      : null}
    <table className="cmp-table"><tbody>
      <tr><th></th><th>A</th><th>B</th><th>Δ</th></tr>
      {rows.filter((r) => r.a !== undefined || r.b !== undefined).map((r) =>
        <tr key={r.key} className={r.delta !== undefined && Math.abs(r.delta) > 1e-9 ? 'diff' : ''}>
          <td>{r.label}</td><td>{fmt(r.a, r.unit, r.digits)}</td><td>{fmt(r.b, r.unit, r.digits)}</td>
          <td>{r.delta !== undefined && Math.abs(r.delta) > 1e-9
            ? `${r.delta > 0 ? '+' : '−'}${fmt(Math.abs(r.delta), r.unit, r.digits)}${r.pct !== undefined ? ` (${r.pct > 0 ? '+' : ''}${r.pct.toFixed(0)}%)` : ''}` : '—'}</td>
        </tr>)}
    </tbody></table>
    <p className="cmp-text">{explain.text}</p>
    <div className="cmp-keep">
      <span>keep a version — restores its recorded design as a new commit on top</span>
      <div>
        <button onClick={() => engine?.restoreRun(aIdx)}>keep A</button>
        <button className="primary" onClick={() => engine?.restoreRun(bIdx)}>keep B — the second version</button>
      </div>
    </div>
  </div>;
}

// both recorded trajectories on ONE axis pair — shared altitude
// scale is what makes the comparison honest: a lower flight reads
// lower here and in the viewport ghost
function OverlayChart({ a, b, pb, onSeek }: { a: Sim; b: Sim; pb?: Snapshot['playback']; onSeek?: (t: number) => void }) {
  const W = 300, H = 96, PAD = 4;
  const [hover, setHover] = useState<number | null>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const pa = a.trajectory!, pbb = b.trajectory!;
  const dur = Math.max(pa.at(-1)?.t ?? 1, pbb.at(-1)?.t ?? 1);
  // the honest axis is whatever the solver recorded — altitude for a
  // rocket, speed for a marble run, tip angle for the chair
  const field: 'h' | 'sp' | 'deg' = pa[0]?.h !== undefined ? 'h' : pa[0]?.sp !== undefined ? 'sp' : 'deg';
  const unit = field === 'h' ? 'km' : field === 'sp' ? 'm/s' : '°';
  const scale = field === 'h' ? 1000 : 1;
  const axisLabel = field === 'h' ? 'altitude — shared scale · compressed display' : field === 'sp' ? 'speed — shared scale' : 'tip angle — shared scale';
  const tgt = field === 'h' ? Math.max(Number(a.metrics?.targetAlt) || 0, Number(b.metrics?.targetAlt) || 0) : 0;
  const max = Math.max(tgt, ...pa.map((p) => p[field] ?? 0), ...pbb.map((p) => p[field] ?? 0)) * 1.06 || 1;
  const X = (tt: number) => PAD + (tt / dur) * (W - PAD * 2);
  const Y = (v: number) => H - PAD - (v / max) * (H - PAD * 2);
  const path = (pts: TPoint[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.t).toFixed(1)},${Y(p[field] ?? 0).toFixed(1)}`).join(' ');
  const t = hover ?? ((pb?.runId === a.id || pb?.runId === b.id) ? pb.t : 0);
  const sa = sampleAt(pa, t), sb = sampleAt(pbb, t);
  const fmtVal = (v: number) => `${(v / scale).toFixed(field === 'h' ? 2 : 1)} ${unit}`;
  const apo = (s: Sim) => typeof s.metrics?.apogee === 'number' ? `${((s.metrics.apogee as number) / 1000).toFixed(1)} km`
    : s.model === 'marble' ? `${s.metrics?.goal ? '✓ goal' : (s.metrics?.outcome ?? '—')}`
    : `${(s.metrics?.outcome ?? '—')}`;
  const tOf = (e: ReactPointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(dur, ((e.clientX - r.left) / r.width) * dur));
  };
  return <div className="cmp-overlay">
    <div className="mini-chart-head"><span>{axisLabel}</span>
      <strong>{`t+${t.toFixed(1)}s · A ${fmtVal(sa?.[field] ?? 0)} · B ${fmtVal(sb?.[field] ?? 0)}`}</strong></div>
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Both trajectories on shared axes"
      onPointerMove={(e) => { const tt = tOf(e); setHover(tt); if (scrubbing && onSeek) onSeek(tt); }}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setScrubbing(true); const tt = tOf(e); setHover(tt); if (onSeek) onSeek(tt); }}
      onPointerUp={() => setScrubbing(false)}
      onPointerLeave={() => { setHover(null); setScrubbing(false); }}>
      {tgt > 0 && <line x1={X(0)} x2={X(dur)} y1={Y(tgt)} y2={Y(tgt)} className="chart-target" />}
      <path d={path(pa)} className="chart-line" />
      <path d={path(pbb)} className="chart-line ghost-line" />
      {(a.events ?? []).map((e, i) => {
        const p = sampleAt(pa, e.t); if (!p) return null;
        return <circle key={`a${i}`} cx={X(e.t)} cy={Y(p.h ?? 0)} r={1.7} className="ov-ev"><title>{`${e.detail || e.kind} · t+${e.t.toFixed(1)}s`}</title></circle>;
      })}
      {(b.events ?? []).map((e, i) => {
        const p = sampleAt(pbb, e.t); if (!p) return null;
        return <circle key={`b${i}`} cx={X(e.t)} cy={Y(p[field] ?? 0)} r={1.7} className="ov-ev ov-ev-b"><title>{`B — ${e.detail || e.kind} · t+${e.t.toFixed(1)}s`}</title></circle>;
      })}
      <line x1={X(t)} x2={X(t)} y1={PAD} y2={H - PAD} className="chart-play" />
    </svg>
    <div className="mini-chart-axes"><span>{(max / scale).toFixed(1)} {unit}</span>
      <span className="ov-legend"><i className="lg-a" />A {a.name} · {apo(a)}<i className="lg-b" />B {b.name} · {apo(b)}</span>
      <span>0 → {dur.toFixed(0)}s</span></div>
  </div>;
}

// ── a scenario run — consequences, honestly labeled ─────────
// feasibility, not validation: every number says what it is.
function SimCard({ sim, runs = [], sims = [], subject, engine, pb, opt, w, compare, onClose }: { sim: Sim; runs?: Sim[]; sims?: Sim[]; subject: string | null; engine?: ImagineEngine; pb?: Snapshot['playback']; opt?: Snapshot['opt']; w?: Snapshot['world']; compare?: Snapshot['compare']; onClose: () => void }) {
  const maxDelta = Math.max(...(sim.sensitivities ?? []).map((s) => Math.max(Math.abs(s.delta ?? 0), Math.abs(s.loDelta ?? 0))), 1e-9);
  const fmtActual = (n: number, unit?: string) => unit === '$' ? `$${Math.round(n).toLocaleString()}` : unit === '°F' ? `${n.toFixed(0)}°F` : `${n.toLocaleString(undefined, { maximumFractionDigits: 1 })}${unit ? ` ${unit}` : ''}`;
  return <section className={`sim-card ${sim.trajectory ? 'flight-card' : ''}`} aria-label="Scenario results">
    <header><p className="eyebrow">{subject ? `If ${subject.toLowerCase()} —` : 'Run'} {sim.name !== 'baseline' ? sim.name : ''}</p>
      {w && runStale(sim, w) && <span className="sim-stale-badge">stale — design changed <button onClick={() => engine?.type('run the simulation')}>re-run</button></span>}
      <button onClick={onClose}>Set aside</button></header>
    {compare && <ComparePanel compare={compare} sims={sims} engine={engine} pb={pb} />}
    {sim.trajectory && <FlightPanel key={sim.id} sim={sim} runs={runs} engine={engine} pb={pb} w={w} onCompare={engine ? () => engine.compareRuns() : undefined} />}
    {opt && <OptCard opt={opt} sims={sims} engine={engine} />}
    {sim.fidelity && <p className="sim-fidelity">{sim.fidelity}</p>}
    {!!sim.constraints?.length && <div className="sim-reqs">
      {sim.constraints.map((c, i) => <span key={i} className={`sim-req ${c.met}`}>{c.label}{c.actual !== undefined && <strong>{fmtActual(c.actual, c.unit)}</strong>}<small>{c.met === 'met' ? 'holds' : c.met === 'marginal' ? 'barely' : c.met === 'unmet' ? 'misses' : 'open'}</small></span>)}
    </div>}
    {sim.assumptions.length > 0 && <div className="sim-assumptions">
      {sim.assumptions.map((a, i) => <span key={i} className={`sim-assumption ${a.source}`}>{a.label}{a.value !== a.label ? `: ${a.value}` : ''}<small>{a.source === 'stated' ? 'yours' : 'assumed'}</small></span>)}
    </div>}
    {!sim.trajectory && sim.outcomes.length > 0 && <ul className="sim-outcomes">
      {sim.outcomes.map((o, i) => <li key={i}><span>{o.label}</span><strong>{o.value}</strong><small>{o.note ?? o.kind}</small></li>)}
    </ul>}
    {!!sim.sensitivities?.length && <div className="sim-sens">
      <p className="eyebrow">What moves the answer — each row is two real solver runs at ±10%</p>
      {sim.sensitivities.slice(0, 3).map((s) => {
        const lo = s.loDelta ?? 0, hi = s.delta ?? 0;
        const x = (d: number) => 50 + (d / maxDelta) * 48;
        const l = x(Math.min(lo, hi)), rr = x(Math.max(lo, hi));
        const fmtV = (v?: number) => v === undefined ? '—' : s.unit === 'm' && Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(2)} km` : fmtActual(v, s.unit);
        return <div key={s.key} className="sim-sens-row"><span>{s.label}</span>
          <i className="sens-range"><em /><b style={{ left: `${l}%`, width: `${Math.max(1.5, rr - l)}%` }} /></i>
          <strong>{fmtV(s.lo)} ⇄ {fmtV(s.value)}</strong>
        </div>;
      })}
    </div>}
    {!!sim.variables?.length && <details className="sim-inputs">
      <summary>model inputs & limits{sim.modelVersion !== undefined ? ` · ${sim.model} v${sim.modelVersion}` : ''}</summary>
      <div className="sim-vars">
        {sim.variables.filter((v) => v.value != null).map((v) =>
          <span key={v.key} className={`sim-var ${v.source}`} title={v.source === 'known' ? 'stated by you' : v.source === 'assumed' ? 'inferred default' : 'not supplied'}>
            {v.label}<strong>{v.value!.toLocaleString(undefined, { maximumFractionDigits: 2 })}{v.unit ? ` ${v.unit}` : ''}</strong><small>{v.source === 'known' ? 'yours' : v.source === 'assumed' ? 'inferred' : 'missing'}</small>
          </span>)}
      </div>
      {sim.solver && <p className="sim-solver">{sim.solver}</p>}
      {!!sim.warnings?.length && <ul className="sim-warnings">
        {sim.warnings.map((w, i) => <li key={i}>{w}</li>)}
      </ul>}
    </details>}
    <p className="sim-verdict">{sim.verdict}</p>
    {sim.nextTest && <p className="sim-next"><em>Next useful test —</em> {sim.nextTest}</p>}
    {sim.uncertainty && <p className="sim-unc">{sim.uncertainty}</p>}
  </section>;
}

// ── optimization session — the search record, honestly bounded ──
// "best" means best feasible candidate found inside the declared
// bounds — never a global optimum, never an engineering sign-off.
function OptCard({ opt, sims, engine }: { opt: NonNullable<Snapshot['opt']>; sims: Sim[]; engine?: ImagineEngine }) {
  const cands = sims.filter((r) => r.opt?.run === opt.id);
  const best = sims.find((r) => r.id === opt.bestId);
  const fmtV = (v: number | null | undefined) => v == null ? '—'
    : /apogee/.test(opt.objective.metric) && Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(2)} km`
    : `${+v.toFixed(1)}`;
  return <div className="opt-card" aria-label="Optimization session">
    <p className="eyebrow">search — {opt.objective.label}{opt.constraint ? ` · ${opt.constraint.label}` : ''}</p>
    <div className="opt-head">
      <span>{opt.evaluated} evaluated · {opt.feasible} feasible · bounded ±(0.5–2)× on {opt.adjust.length} params</span>
      <span className="opt-stop">{opt.stopReason}</span>
    </div>
    <div className="opt-cands" role="list">
      {cands.map((r) => <button key={r.id} role="listitem"
        className={`opt-cand ${r.opt!.accepted ? 'acc' : 'rej'} ${r.id === opt.bestId ? 'best' : ''}`}
        onClick={() => engine?.viewSim(r.id)} title={r.opt!.reason}>
        {r.opt!.accepted ? '✓' : '✗'} {r.name}<em>{fmtV(r.opt!.objective)}</em>
      </button>)}
    </div>
    {best
      ? <div className="opt-best"><strong>top feasible — {best.name} · {fmtV(best.opt?.objective)}</strong>
          {engine && <button onClick={() => engine.type('restore the best')}>Use this design</button>}</div>
      : <p className="opt-none">no feasible candidate inside the declared bounds — the baseline stands</p>}
    <p className="opt-note">top within the searched bounds — not a proven global optimum, not engineering verification</p>
  </div>;
}
