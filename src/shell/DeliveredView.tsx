// ─────────────────────────────────────────────────────────────
// DELIVERED VIEW — what the provenance card's QR opens: the
// frozen design, recompiled from the state inside the link and
// verified against the order's recorded hash. Read-only by
// construction — a delivered piece is a record, not a draft.
// ─────────────────────────────────────────────────────────────

import { useEffect, useMemo, useRef, useState } from 'react';
import { decodeDelivered } from '../realize/delivered';
import { ideaToWorld } from '../idea/compile';
import { emptyWorld } from '../core/world';
import { money, fmtDate } from '../realize/quote';
import { Link } from './router';
import { useRoute } from './route';
import { Btn, Chip, Empty } from './kit';
import type { WorldState } from '../core/types';

export function DeliveredView({ payload }: { payload: string }) {
  const { navigate } = useRoute();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [live, setLive] = useState(false);
  const data = useMemo(() => decodeDelivered(payload), [payload]);
  const world: WorldState | null = useMemo(
    () => (data.ok && data.payload ? ideaToWorld(data.payload.s, emptyWorld(0)) : null),
    [data],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !world) return;
    let dead = false;
    let view: { setWorld(w: WorldState): void; dispose(): void } | null = null;
    void import('../space/render').then((m) => {
      if (dead || !canvasRef.current) return;
      try {
        view = m.createSpatialView(canvasRef.current, world) as unknown as typeof view;
        setLive(true);
      } catch { /* WebGL unavailable — the card below still tells the truth */ }
    }).catch(() => { /* honest: no live view */ });
    return () => { dead = true; setLive(false); view?.dispose(); };
  }, [world]);

  if (!data.ok || !data.payload || !world) {
    return (
      <div className="home" style={{ alignItems: 'center', justifyContent: 'center', display: 'flex' }}>
        <Empty title="That provenance link didn't survive the trip"
          hint={data.reason ?? 'Ask for a fresh card or link.'}
          action={<Btn variant="primary" onClick={() => navigate('/')}>Back to Someday</Btn>} />
      </div>
    );
  }

  const m = data.payload.m;
  return (
    <div className="workspace embed" data-testid="delivered">
      <div className="viewport">
        <canvas ref={canvasRef} className="spatial-canvas" aria-label={`${data.payload.t} — delivered design`} />
        {!live && <div className="embed-note"><span>{data.hashOk === false ? 'hash mismatch — card shows the record only' : 'imagining…'}</span></div>}
      </div>
      <div className="embed-badge delivered-badge">
        <div className="delivered-meta">
          <strong>Design, Delivered</strong>
          <span>{data.payload.t} — revision {data.payload.s.revision}</span>
          <span>made by {m.maker} · delivered {m.deliveredAt.slice(0, 10)} · {money(m.priceCents)} {m.currency.toUpperCase()}</span>
          <span className="mono">order {m.orderId} · hash {data.payload.h}</span>
          {data.hashOk === false
            ? <Chip tone="err">state hash mismatch — this payload was altered</Chip>
            : <Chip tone="ok">frozen design verified · ships-by was {fmtDate(m.shipBy)}</Chip>}
        </div>
        <Link to="/">someday</Link>
      </div>
    </div>
  );
}
