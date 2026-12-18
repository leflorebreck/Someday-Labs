// ─────────────────────────────────────────────────────────────
// THE UNVEILING — what happens after "save". A slow camera arc
// around the creation (the view drives it — canonical state is
// never touched), letterbox bars, then the card:
//
//   Name it · One line · Credited · Lands in  →  Unveil / Not yet
//
// "Unveil" freezes the world into an immutable PublishedSnapshot,
// hands it to the SnapshotStore, and shows the permanent address
// — /c/{slug}. "Not yet" closes; the local save already happened.
// Reduced motion skips the arc straight to the card.
// ─────────────────────────────────────────────────────────────

import { useEffect, useRef, useState } from 'react';
import type { WorldState } from '../../core/types';
import type { IdeaDoc } from '../../idea/apply';
import { Btn } from '../../shell/kit';
import { toast } from '../../shell/toast';
import { useRoute } from '../../shell/route';
import { storeFor } from '../store';
import { productEvent } from '../../state/events';
import { buildSnapshot, districtFor, publishTo, visitUrl, type PublishedSnapshot } from '../publish';

const DISTRICTS = ['objects', 'spaces', 'worlds', 'machines', 'ideas'];

export interface UnveilProps {
  world: WorldState;
  initialTitle: string;
  creator: string;
  parentSlug?: string;
  lineage?: string[];
  doc?: IdeaDoc;
  /** capture the poster frame — the live view's real render */
  posterFor: () => Promise<string | null>;
  /** drive the cinematic arc; false → the view can't arc (we go
      straight to the card). `done` fires when the sweep ends. */
  runArc: (done: () => void) => boolean;
  onClose: () => void;
}

type Phase = 'arc' | 'card' | 'busy' | 'done';

export function Unveil({ world, initialTitle, creator, parentSlug, lineage, doc, posterFor, runArc, onClose }: UnveilProps) {
  const { navigate } = useRoute();
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [phase, setPhase] = useState<Phase>(reduced ? 'card' : 'arc');
  const [title, setTitle] = useState(initialTitle || 'untitled');
  const [line, setLine] = useState('');
  const [district, setDistrict] = useState(districtFor(world));
  const [published, setPublished] = useState<{ snap: PublishedSnapshot; url: string } | null>(null);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const busyRef = useRef(false);

  // the arc — 4.8 s sweep around the build, then the card. Any
  // failure to run (no WebGL, mid-mutation) lands on the card.
  useEffect(() => {
    if (reduced) return;
    const safety = setTimeout(() => { if (phaseRef.current === 'arc') setPhase('card'); }, 7500);
    let ran = false;
    try {
      ran = runArc(() => { if (phaseRef.current === 'arc') setPhase('card'); });
    } catch { ran = false; }
    if (!ran) setPhase('card');
    return () => clearTimeout(safety);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the arc runs once on mount
  }, []);

  // Esc — arc → card; card/done → close
  useEffect(() => {
    const kd = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (phaseRef.current === 'arc') setPhase('card');
      else onClose();
    };
    window.addEventListener('keydown', kd);
    return () => window.removeEventListener('keydown', kd);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onClose is stable for the overlay's life
  }, []);

  const unveil = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setPhase('busy');
    try {
      const poster = await posterFor().catch(() => null) ?? undefined;
      const snap = buildSnapshot(world, {
        title, line, creator, district,
        parentSlug, lineage, doc, poster,
      });
      const store = storeFor();
      const result = await publishTo(store, snap);
      const url = visitUrl(snap, result, store.kind);
      setPublished({ snap, url });
      setPhase('done');
      productEvent('publish', { store: store.kind, slug: snap.slug });
    } catch (e) {
      setPhase('card');
      toast(`Couldn't unveil — ${(e as Error).message}`, { tone: 'warn' });
    } finally { busyRef.current = false; }
  };

  const copyLink = () => {
    if (!published) return;
    const full = `${location.origin}${published.url}`;
    void navigator.clipboard?.writeText(full)
      .then(() => { productEvent('share_copied', { slug: published.snap.slug }); toast('Link copied'); },
        () => toast('Select and copy the address', { tone: 'warn' }));
  };

  return (
    <div className={`unveil phase-${phase}`} role="dialog" aria-modal="false" aria-label="The unveiling">
      <div className="unveil-bar t" aria-hidden="true" />
      <div className="unveil-bar b" aria-hidden="true" />

      {phase === 'arc' && (
        <button className="unveil-skip" onClick={() => setPhase('card')} aria-label="Skip the arc">the unveiling<kbd>Esc</kbd></button>
      )}

      {(phase === 'card' || phase === 'busy') && (
        <div className="unveil-card" role="form" aria-label="Name and unveil this creation">
          <div className="unveil-field">
            <label htmlFor="unveil-title">Name it</label>
            <input id="unveil-title" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void unveil()} />
          </div>
          <div className="unveil-field">
            <label htmlFor="unveil-line">One line</label>
            <input id="unveil-line" value={line} maxLength={140} placeholder="what it is, in a breath"
              onChange={(e) => setLine(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void unveil()} />
          </div>
          <div className="unveil-row">
            <div className="unveil-field">
              <span className="unveil-label">Credited</span>
              <span className="unveil-credit">{creator === 'You' ? 'anonymous' : creator}</span>
            </div>
            <div className="unveil-field">
              <label htmlFor="unveil-district">Lands in</label>
              <select id="unveil-district" value={district} onChange={(e) => setDistrict(e.target.value)}>
                {[district, ...DISTRICTS.filter((d) => d !== district)].map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </div>
          </div>
          {parentSlug && <p className="unveil-line-note">built on <em>/c/{parentSlug}</em> — the credit travels with it</p>}
          <div className="unveil-actions">
            <button className="btn commitment" disabled={phase === 'busy'} onClick={() => void unveil()}>
              {phase === 'busy' ? 'Unveiling…' : storeFor().kind === 'local' ? 'Show on this device' : 'Publish to Gather'}
            </button>
            <Btn variant="ghost" onClick={onClose} aria="Not yet — keep it private">Not yet</Btn>
          </div>
        </div>
      )}

      {phase === 'done' && published && (
        <div className="unveil-card done" role="status" aria-label="Published">
          <p className="unveil-done-line">It has an address.</p>
          <div className="unveil-addr">
            <code>{`/c/${published.snap.slug}`}</code>
          </div>
          <div className="unveil-actions">
            <button className="btn commitment" onClick={copyLink}>Copy link</button>
            <Btn variant="secondary" onClick={() => navigate(`/c/${published.snap.slug}`)} aria="Visit it">Visit</Btn>
            <Btn variant="secondary" onClick={() => navigate('/center')} aria="See it standing at the Center">See it on stage</Btn>
            <Btn variant="ghost" onClick={onClose} aria="Done">Done</Btn>
          </div>
          {storeFor().kind === 'local' && (
            <p className="unveil-line-note">kept on this device — the copied link carries the creation itself</p>
          )}
        </div>
      )}
    </div>
  );
}
