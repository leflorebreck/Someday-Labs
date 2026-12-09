// LOOKDEV — the I1 dev harness. One authored frame: the Act 3/4
// boundary (platform · cloud sea · two NED peaks · glass house ·
// sun break). Not part of the shipping intro path; unlinked route
// for founder review + probes. ?hud=1 shows a tiny dev readout.

import { useEffect, useRef, useState } from 'react';

export function LookdevPage() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [tag, setTag] = useState('');
  const hud = /[?&]hud=1/.test(location.search);

  useEffect(() => {
    let dead = false;
    let handle: { dispose(): void } | null = null;
    (async () => {
      try {
        const [{ createLookdev }, { three }] = await Promise.all([
          import('./lookdev/world'), import('../space/render'),
        ]);
        if (dead || !canvasRef.current) return;
        const T = await three();
        if (dead) return;
        handle = await createLookdev(T, canvasRef.current);
        if (hud) {
          const iv = setInterval(() => {
            const s = (window as unknown as { __LOOKDEV?: () => { tier: string; fps: number; drawCalls: number } }).__LOOKDEV?.();
            if (s) setTag(`i1 lookdev · ${s.tier} · ${s.fps} fps · ${s.drawCalls} draws`);
          }, 500);
          (handle as unknown as { _iv?: unknown })._iv = iv;
        }
      } catch { /* lookdev is a dev harness — failure shows Night, not a crash */ }
    })();
    return () => {
      dead = true;
      if (handle) {
        clearInterval((handle as unknown as { _iv?: number })._iv);
        handle.dispose();
      }
    };
  }, [hud]);

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'var(--night)' }}>
      <canvas ref={canvasRef} style={{ display: 'block', width: '100%', height: '100%' }} aria-label="Lookdev frame — Act 3 boundary" />
      {hud && <div style={{
        position: 'absolute', left: 12, bottom: 10, color: 'var(--titanium)',
        font: '11px/1.4 var(--font-mono)', letterSpacing: '.04em', opacity: .9,
      }}>{tag}</div>}
    </div>
  );
}
