// ─────────────────────────────────────────────────────────────
// VISIT — /c/{slug}. First person only: a world is entered (Be
// mode), a built room is walked (walk.ts), an object with no
// inside is seen as its poster — never third person, no account.
//
// The published world is loaded READ-ONLY: no engine, no intents,
// nothing to mutate. An entry + dwell beacon rides the store.
// "Build on this" clones the snapshot into a private draft with
// the parent's slug in its lineage — credit travels.
// ─────────────────────────────────────────────────────────────

import { useEffect, useRef, useState } from 'react';
import { Link } from '../../shell/router';
import { useRoute } from '../../shell/route';
import { Btn } from '../../shell/kit';
import { toast } from '../../shell/toast';
import { emptyHistory, commit } from '../../core/history';
import { cloneWorld } from '../../core/world';
import { adapter } from '../../state/storage';
import { remixDoc, headOf } from '../../idea/apply';
import * as Ideas from '../../state/ideas';
import { storeFor, visitorHash } from '../store';
import { resolveVisit, posterUrlFor, type VisitResult } from '../resolve';
import { recordLineage } from '../publish';

type Phase = 'loading' | 'ready' | 'closed' | 'missing';
type VisitKind = 'world' | 'room' | 'still';

export function VisitView({ slug, embedded, onExit }: {
  slug: string;
  /** mounted over the plaza inside GatherHost — same world, no
      page chrome; onExit steps back out to the pedestal */
  embedded?: boolean;
  onExit?: () => void;
}) {
  const { navigate } = useRoute();
  const leave = onExit ?? (() => navigate('/center'));
  const [phase, setPhase] = useState<Phase>('loading');
  const [result, setResult] = useState<VisitResult | null>(null);
  const [kind, setKind] = useState<VisitKind | null>(null);
  const [still, setStill] = useState<string | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [rekey, setRekey] = useState(0);   // "step back inside" remounts the same slug — the router skips identical paths
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef<{ dispose(): void } | null>(null);
  const mountT = useRef(0);
  const flushed = useRef(false);
  const resultRef = useRef<VisitResult | null>(null);

  // resolve the creation — remote → local registry → #p= fragment
  useEffect(() => {
    let dead = false;
    mountT.current = Date.now();
    void resolveVisit(slug).then((r) => {
      if (dead) return;
      if (!r) { setPhase('missing'); return; }
      resultRef.current = r;
      setResult(r);
      setPhase('ready');
      // the entry beacon — one per slug per 30 min window
      void storeFor().recordEntry({ visitorHash: visitorHash(), slug, dwellMs: 0 });
    });
    return () => { dead = true; };
  }, [slug]);

  // mount the first-person view once the canvas + world exist
  useEffect(() => {
    if (phase !== 'ready' || !result || !canvasRef.current) return;
    const w = result.world;
    const canvas = canvasRef.current;
    let dead = false;
    const isWorld = !!w.generation && !w.space?.shell;
    const isRoom = !!w.space?.shell;
    void (async () => {
      if (isWorld) {
        const { WorldView } = await import('../../world/view');
        if (dead || !canvas.isConnected) return;
        try {
          const v = new WorldView(canvas, w);
          viewRef.current = v;
          const spawn = w.spawn?.points.find((p) => p.id === w.spawn?.default) ?? w.spawn?.points[0];
          v.enter(w.avatar ?? { position: spawn?.position ?? [0, 0, 0], heading: spawn?.heading ?? 0, mode: 'walk' });
          setKind('world');
          return;
        } catch { /* falls through to the still */ }
      } else if (isRoom) {
        const { createSpatialView } = await import('../../space/render');
        if (dead || !canvas.isConnected) return;
        try {
          const v = createSpatialView(canvas, w);
          viewRef.current = v;
          // the walkthrough owns the camera; Esc ends it inside the
          // view — the visit closes rather than falling back to orbit
          const ok = v.enterWalkthrough(() => { viewRef.current?.dispose(); viewRef.current = null; setPhase('closed'); });
          if (ok) { setKind('room'); return; }
        } catch { /* falls through */ }
      }
      // no first-person mode exists for this creation — the poster
      // is the honest window in
      setKind('still');
      const poster = posterUrlFor(result.meta);
      if (poster) setStill(poster);
      else {
        const { renderSceneSnapshot } = await import('../../space/render');
        if (dead) return;
        const frame = await renderSceneSnapshot(w, 1600, 900).catch(() => null);
        if (!dead && frame) setStill(frame);
      }
    })();
    return () => { dead = true; };
  }, [phase, result, rekey]);

  // dispose + the dwell beacon — once, on unmount and on pagehide;
  // only when a creation actually resolved (nothing to dwell on at a
  // dead address)
  useEffect(() => {
    const flush = () => {
      if (flushed.current || !resultRef.current) return;
      flushed.current = true;
      void storeFor().recordEntry({ visitorHash: visitorHash(), slug, dwellMs: Date.now() - mountT.current });
    };
    const onHide = () => flush();
    window.addEventListener('pagehide', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      viewRef.current?.dispose();
      viewRef.current = null;
      flush();
    };
  }, [slug]);

  // Esc/leave affordances depend on the kind — the room view owns
  // Esc itself; everywhere else (and once the visit has closed) Esc
  // goes home
  useEffect(() => {
    const kd = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || (kind === 'room' && phase !== 'closed')) return;
      if (onExit) onExit(); else navigate('/');
    };
    window.addEventListener('keydown', kd);
    return () => window.removeEventListener('keydown', kd);
  }, [kind, phase, navigate, onExit]);

  const copyLink = () => {
    const payload = result?.payload;
    const url = `${location.origin}/c/${slug}${payload ? `#p=${payload}` : ''}`;
    void navigator.clipboard?.writeText(url)
      .then(() => toast('Link copied'), () => toast('Select and copy the address', { tone: 'warn' }));
  };

  // Build on this — clone into a private draft, lineage carried
  const buildOn = () => {
    if (!result) return;
    const w = cloneWorld(result.world);
    const label = result.meta.title || 'a creation';
    if (result.doc) {
      const newId = `idea-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
      const doc = remixDoc(result.doc, newId, result.meta.creator);
      if (!Ideas.saveIdea(doc)) { toast('Could not store the draft — local storage may be full', { tone: 'warn' }); return; }
      const head = headOf(doc);
      w.idea = { ideaId: doc.ideaId, branchId: doc.current, revision: head.revision, stateHash: head.stateHash };
      w.subjectId = `idea-${doc.ideaId}`;
      w.remix = { by: result.meta.creator, label, ideaId: result.doc.ideaId };
    } else {
      w.remix = { by: result.meta.creator, label, ideaId: w.idea?.ideaId };
    }
    const h = emptyHistory();
    commit(h, w, `built on — ${label}`, label);
    const p = adapter().save(`${label} (remix)`, h, w);
    if (!p) { toast('Could not store the draft — local storage may be full', { tone: 'warn' }); return; }
    recordLineage(p.id, slug, result.meta.lineage);
    navigate(`/play/${p.id}`);
  };

  const report = (reason: string) => {
    setReportOpen(false);
    void storeFor().report({ slug, reason, visitorHash: visitorHash() });
    toast(storeFor().kind === 'local' ? 'Flagged — noted on this device' : 'Reported');
  };

  const meta = result?.meta;
  return (
    <div className="visit" data-testid="visit">
      <canvas ref={canvasRef} className="visit-canvas" aria-label={meta ? `${meta.title} — first-person visit` : 'visit'} />
      {kind === 'still' && still && <img className="visit-still" src={still} alt={meta?.title ?? 'a published creation'} />}
      {kind === 'still' && !still && <div className="visit-still empty" />}

      {phase !== 'missing' && !embedded && (
        <div className="visit-chrome tl">
          <Link to="/" className="wordmark" aria-label="Someday — home">someday<span className="wordmark-dot">.</span></Link>
        </div>
      )}
      {phase === 'loading' && <p className="visit-loading">finding it…</p>}
      {phase === 'missing' && (
        <div className="visit-missing">
          {!embedded && <Link to="/" className="wordmark" aria-label="Someday — home">someday<span className="wordmark-dot">.</span></Link>}
          <h1>Nothing lives at this address</h1>
          <p>The link may be truncated, or the creation was taken down.</p>
          <Btn variant="primary" onClick={onExit ?? (() => navigate('/'))}>Back to {embedded ? 'the plaza' : 'Someday'}</Btn>
        </div>
      )}

      {meta && phase !== 'missing' && (
        <div className={`visit-hud ${phase === 'closed' ? 'ended' : ''}`}>
          <div className="visit-title">
            <h1>{meta.title}</h1>
            <p>{meta.line ? `${meta.line} · ` : ''}by {meta.creator}{meta.parentSlug ? ` · built on /c/${meta.parentSlug}` : ''}</p>
          </div>
          <div className="visit-actions">
            {phase === 'closed' && <Btn variant="secondary" onClick={() => { setPhase('ready'); setRekey((k) => k + 1); }} aria="Step back inside">Step back inside</Btn>}
            <Btn variant="primary" onClick={buildOn} aria="Build on this — a private draft, credit kept">Build on this</Btn>
            <Btn variant="secondary" onClick={copyLink} aria="Copy link">Copy link</Btn>
            <Btn variant="ghost" onClick={() => setReportOpen((o) => !o)} aria="Report">Report</Btn>
            <Btn variant="ghost" onClick={leave} aria="Leave — back out to the Center">Leave</Btn>
          </div>
          {reportOpen && (
            <div className="visit-report" role="group" aria-label="Report this creation">
              {(['spam', 'unsafe', 'copied'] as const).map((r) => (
                <button key={r} onClick={() => report(r)}>{r}</button>
              ))}
            </div>
          )}
          {kind === 'world' && <p className="visit-keys">WASD move · Space jump · Shift run · drag to look · Esc leaves</p>}
          {kind === 'room' && <p className="visit-keys">WASD walk · drag to look · Esc steps out</p>}
          {kind === 'still' && <p className="visit-keys">no inside to this one — seen through the glass</p>}
        </div>
      )}
    </div>
  );
}
