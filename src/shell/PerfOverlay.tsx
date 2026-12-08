// PERF OVERLAY — a standalone, self-contained instrument. Reach it
// at /perf (founder devices) or hang it over any route with
// ?perf=1. Records rAF frame times, draw calls per act via the
// window.__PERF hook (the intro emits act names; renderers call
// draws()), the loaded JS chunk sizes, and exports one JSON blob.

import { useEffect, useState } from 'react';

interface PerfState {
  fps: number;
  p50: number; p95: number;
  act: string;
  acts: string[];
  draws: Record<string, number>;
  chunks: { name: string; kib: number }[];
}

const pct = (xs: number[], p: number) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]!;
};

function chunkSizes(): { name: string; kib: number }[] {
  const byName = new Map<string, number>();
  for (const e of performance.getEntriesByType('resource') as PerformanceResourceTiming[]) {
    if (!e.name.endsWith('.js')) continue;
    const name = e.name.split('/').pop() ?? e.name;
    const bytes = e.transferSize || e.encodedBodySize || e.decodedBodySize || 0;
    byName.set(name, (byName.get(name) ?? 0) + bytes);
  }
  return [...byName.entries()].map(([name, b]) => ({ name, kib: Math.round(b / 1024) })).sort((a, b) => b.kib - a.kib);
}

// The instrument's mutable bag lives outside React — __PERF is a
// window-global hook, so the store is a module singleton too.
const store = {
  dts: [] as number[],
  act: '—' as string,
  acts: [] as string[],
  draws: {} as Record<string, number>,
  lastDraw: 0,
};

export function PerfOverlay() {
  const [state, setState] = useState<PerfState>({ fps: 0, p50: 0, p95: 0, act: '—', acts: [], draws: {}, chunks: [] });

  useEffect(() => {
    // the hook — renderers report draw calls, the intro reports acts
    const w = window as unknown as {
      __PERF?: { act: (n: string) => void; draws: (n: number) => void };
      __INTRO_SCENE?: () => { drawCalls?: number } | undefined;
    };
    store.draws['(boot)'] = store.draws['(boot)'] ?? 0;
    w.__PERF = {
      act(n) {
        store.act = n;
        if (!store.acts.includes(n)) store.acts.push(n);
      },
      draws(n) { store.lastDraw = n; store.draws[store.act] = n; },
    };

    let dead = false, last = performance.now(), raf = 0;
    const tick = (now: number) => {
      if (dead) return;
      const dt = now - last; last = now;
      store.dts.push(dt);
      if (store.dts.length > 900) store.dts.shift();
      // if no renderer reports, the intro's stats() is the source
      const s = w.__INTRO_SCENE?.();
      if (typeof s?.drawCalls === 'number') store.draws[store.act] = s.drawCalls;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    const poll = setInterval(() => {
      const dts = store.dts;
      const avg = dts.length ? dts.reduce((a, b) => a + b, 0) / dts.length : 0;
      setState({
        fps: avg ? 1000 / avg : 0,
        p50: pct(dts, 50), p95: pct(dts, 95),
        act: store.act, acts: [...store.acts], draws: { ...store.draws },
        chunks: chunkSizes(),
      });
    }, 500);

    return () => {
      dead = true; cancelAnimationFrame(raf); clearInterval(poll);
      if (w.__PERF) delete w.__PERF;
    };
  }, []);

  const exportJson = () => {
    const nav = navigator as Navigator & {
      deviceMemory?: number; connection?: { effectiveType?: string };
    };
    const payload = {
      fps: +state.fps.toFixed(1),
      frameTimes: { p50: +state.p50.toFixed(2), p95: +state.p95.toFixed(2), unit: 'ms' },
      drawCallsPerAct: state.draws,
      chunks: state.chunks,
      device: {
        userAgent: nav.userAgent,
        deviceMemory: nav.deviceMemory ?? null,
        hardwareConcurrency: nav.hardwareConcurrency ?? null,
        screen: { w: window.screen.width, h: window.screen.height, dpr: window.devicePixelRatio },
        prefersReducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        effectiveType: nav.connection?.effectiveType ?? null,
      },
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `perf-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const total = state.chunks.reduce((a, c) => a + c.kib, 0);
  return (
    <div className="perf" role="region" aria-label="Performance">
      <div className="perf-head"><strong>perf</strong><button className="btn secondary" onClick={exportJson}>Export JSON</button></div>
      <div className="perf-grid">
        <div><span>fps</span><b>{state.fps.toFixed(0)}</b></div>
        <div><span>frame p50</span><b>{state.p50.toFixed(1)} ms</b></div>
        <div><span>frame p95</span><b>{state.p95.toFixed(1)} ms</b></div>
        <div><span>act</span><b>{state.act}</b></div>
      </div>
      <div className="perf-sec">draw calls per act</div>
      <div className="perf-rows">
        {state.acts.length === 0 && <div className="perf-row"><span>—</span><b>—</b></div>}
        {state.acts.map((a) => (
          <div className="perf-row" key={a}><span>{a}</span><b>{state.draws[a] ?? '—'}</b></div>
        ))}
      </div>
      <div className="perf-sec">js chunks · {total} KB transferred</div>
      <div className="perf-rows">
        {state.chunks.map((c) => (
          <div className="perf-row" key={c.name}><span>{c.name}</span><b>{c.kib} KB</b></div>
        ))}
      </div>
    </div>
  );
}
