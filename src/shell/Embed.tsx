// EMBED — a share payload rendered live, no chrome, no mutation.
// /e/<payload> in an iframe is the whole integration story.

import { useEffect, useMemo, useRef, useState } from 'react';
import { decodeShare } from './share';
import { Link } from './router';
import { Btn, Empty } from './kit';
import type { WorldState } from '../core/types';

export function EmbedView({ payload }: { payload: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [live, setLive] = useState(false);
  const data = useMemo(() => decodeShare(payload), [payload]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !data) return;
    let dead = false;
    const w = data.w;
    let view: { setWorld(w: WorldState): void; dispose(): void } | null = null;
    const want = w.generation ? 'world' : 'spatial';
    const p = want === 'world' ? import('../world/view') : import('../space/render');
    void p.then((m) => {
      if (dead || !canvasRef.current) return;
      view = want === 'world'
        ? new (m as typeof import('../world/view')).WorldView(canvasRef.current, w)
        : (m as typeof import('../space/render')).createSpatialView(canvasRef.current, w) as unknown as typeof view;
      setLive(true);
    }).catch(() => { /* WebGL unavailable — the badge still shows */ });
    return () => { dead = true; setLive(false); view?.dispose(); };
  }, [data]);

  if (!data) {
    return (
      <div className="home" style={{ alignItems: 'center', justifyContent: 'center', display: 'flex' }}>
        <Empty title="That link didn't survive the trip"
          hint="Ask for a fresh link or the exported file."
          action={<Btn variant="primary" onClick={() => location.assign('/')}>Back to Imagine</Btn>} />
      </div>
    );
  }

  return (
    <div className="workspace embed" data-testid="embed">
      <div className="viewport">
        <canvas ref={canvasRef} className="spatial-canvas" aria-label={`${data.t} — embedded world`} />
        {!live && <div className="embed-note"><span>imagining…</span></div>}
      </div>
      <div className="embed-badge">
        <span>{data.t}</span>
        <Link to={`/s/${payload}`}>open in imagine</Link>
      </div>
    </div>
  );
}
