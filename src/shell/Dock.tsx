// ─────────────────────────────────────────────────────────────
// DOCK — the physics runtime chrome. Honest labeling: the badge
// says what the record actually is (deterministic solver record vs
// analytical model). Every control drives the engine's shared
// clock — scrubbing never reruns a solver and never mutates state.
// ─────────────────────────────────────────────────────────────

import { useMemo, useState } from 'react';
import type { ImagineEngine, Snapshot } from '../state/engine';
import type { Simulation, WorldState } from '../core/types';
import { activeModelId, isMotionModel, runStale } from '../sim/run';
import { compareRows } from '../sim/compare';
import { Btn, Chip } from './kit';
import * as I from './icons';

const BADGE: Record<string, string> = {
  marble: 'Physics · planar rigid body',
  chair: 'Physics · rigid body',
  tower: 'Physics · rigid column',
  launcher: 'Physics · point projectile',
  rocket: 'Analytical · staged flight',
  vehicle: 'Illustrative · fixed-oval lap',
  banana: 'Analytical · ballistic drop',
};

const TRIGGER: Record<string, string> = {
  marble: 'Release', chair: 'Tip it', tower: 'Topple', launcher: 'Fire', rocket: 'Launch',
  vehicle: 'Lap', banana: 'Drop',
};

const SPEED = [0.5, 1, 2, 4];

export function Dock({ engine, snap, world }: { engine: ImagineEngine; snap: Snapshot; world: WorldState }) {
  const [showData, setShowData] = useState(false);
  const [showRuns, setShowRuns] = useState(false);
  const modelId = activeModelId(world);
  const motion = isMotionModel(world);
  const runs = useMemo(() => (world.simulations ?? []).filter((s) => (s.trajectory?.length ?? 0) > 0), [world.simulations]);
  const sim: Simulation | null = snap.simulation ?? runs.at(-1) ?? null;
  const pb = snap.playback;
  if (!motion) return null;

  const staleIds = new Set(runs.filter((r) => runStale(r, world)).map((r) => r.id));
  const dur = sim?.trajectory?.at(-1)?.t ?? 1;
  const events = [...new Map((sim?.events ?? []).map((e) => [e.kind, e])).keys()];

  const release = () => {
    engine.gesture([{ type: 'sim-run' }], 'released it');
    // auto-play the newest record once the gesture lands — read the live
    // snapshot (subscribe fires immediately), not the stale world prop.
    // the guard stops notify() re-entering the still-registered listener
    setTimeout(() => {
      let done = false;
      const off = engine.subscribe((s) => {
        if (done) return;
        done = true;
        const latest = (s.world.simulations ?? []).filter((r) => (r.trajectory?.length ?? 0) > 0).at(-1);
        if (latest) { engine.viewSim(latest.id); engine.playSim(latest.id); }
      });
      off();
    }, 400);
  };
  const viewRun = (id: string) => { engine.viewSim(id); engine.playSim(id); };
  const seek = (t: number) => { if (pb?.runId !== sim?.id && sim) engine.playSim(sim.id); engine.pauseSim(); engine.seekSim(t); };

  return (
    <div className="dockwrap" data-testid="dock">
      {showData && sim && <div className="glass dock-panel" role="region" aria-label="Run measurements">
        <div className="dock-panel-head"><span>MEASUREMENTS</span><span>{sim.name ?? `run`}</span></div>
        {sim.outcomes?.map((o, i) => (
          <div key={i} className="mrow"><span className="mk">{o.label}</span><span className="mv">{o.value}{o.note ? <em> — {o.note}</em> : null}</span></div>
        ))}
        {sim.vs && <div className="mrow"><span className="mk">vs previous</span><span className="mv">{sim.vs.text}</span></div>}
        {sim.warnings?.map((w, i) => <div key={i} className="mrow warn"><span className="mk">limit</span><span className="mv">{w}</span></div>)}
        {sim.solver && <div className="mrow"><span className="mk">solver</span><span className="mv mono">{sim.solver}</span></div>}
      </div>}

      {showRuns && <div className="glass dock-panel" role="region" aria-label="Run history">
        <div className="dock-panel-head"><span>RUNS</span><span>{runs.length}</span></div>
        {runs.map((r, i) => (
          <div key={r.id} className={`run-row ${r.id === sim?.id ? 'sel' : ''}`}>
            <button className="run-row-main" onClick={() => viewRun(r.id)}>
              <span>run {i + 1}</span>
              <small>{r.model} · {r.status === 'failed' ? 'failed' : typeof r.metrics?.flightT === 'number' ? `${(r.metrics.flightT as number).toFixed(1)}s` : '—'}</small>
            </button>
            {staleIds.has(r.id) && <Chip tone="warn">stale</Chip>}
            <Btn variant="icon" tip="Keep this design (restores its setup)" onClick={() => engine.restoreRun(world.simulations!.indexOf(r))} aria={`Keep run ${i + 1}`}><I.ICheck /></Btn>
          </div>
        ))}
        {!runs.length && <div className="mrow"><span className="mv">no runs yet</span></div>}
        {runs.length >= 2 && (
          <div className="mrow">
            <span className="mk">compare</span>
            <span className="mv">
              {snap.compare
                ? <Btn variant="secondary" onClick={() => engine.stopCompare()}>Stop comparing</Btn>
                : <Btn variant="secondary" onClick={() => engine.compareRuns()}>Overlay last two</Btn>}
            </span>
          </div>
        )}
      </div>}

      <div className={`glass dock${sim ? '' : ' dock-start'}`} role="group" aria-label="Playback controls">
        <div className="dock-head">
          <span className="mode-badge">{BADGE[modelId!] ?? 'Model'}</span>
          {sim && <span className="dock-runid">run {runs.indexOf(sim) + 1} of {runs.length}{staleIds.has(sim.id) ? ' · stale' : ''}</span>}
        </div>
        {!sim ? (
          <Btn variant="primary" onClick={release}>{modelId === 'marble' ? 'Release the marble' : `${TRIGGER[modelId!] ?? 'Run'} it`}</Btn>
        ) : (
          <>
            <div className="dock-transport">
              <Btn variant="icon" tip={pb?.playing ? 'Pause' : 'Play'} kbd="Space"
                onClick={() => pb?.playing ? engine.pauseSim() : engine.playSim(sim.id)}
                aria={pb?.playing ? 'Pause' : 'Play'}>{pb?.playing ? <I.IPause /> : <I.IPlay />}</Btn>
              <Btn variant="icon" tip="Replay from t=0"
                onClick={() => { if (pb?.runId !== sim.id) engine.playSim(sim.id); engine.seekSim(0); engine.playSim(sim.id); }}
                aria="Replay"><I.IReplay /></Btn>
              <Btn variant="icon" tip="Return to design" onClick={() => engine.stopSim()} aria="Reset"><I.IReset /></Btn>
              <div className="seg dock-speed" role="tablist" aria-label="Playback speed">
                {SPEED.map((x) => (
                  <button key={x} role="tab" aria-selected={(pb?.speed ?? 1) === x}
                    className={(pb?.speed ?? 1) === x ? 'on' : ''}
                    onClick={() => { if (pb?.runId !== sim.id) engine.playSim(sim.id); engine.setSimSpeed(x); }}>{x}×</button>
                ))}
              </div>
              <span className="metric">t+<b>{(pb?.runId === sim.id ? pb.t : 0).toFixed(2)}</b>s</span>
            </div>
            <div className="dock-scrub" role="group" aria-label="Timeline">
              <input type="range" min={0} max={dur} step={0.01}
                value={pb?.runId === sim.id ? pb.t : 0}
                onChange={(e) => seek(+e.target.value)}
                aria-label="Scrub the recorded run" />
              <div className="dock-events" aria-hidden="true">
                {(sim.events ?? []).map((e, i) => (
                  <span key={i} className="dock-ev" style={{ left: `${(e.t / dur) * 100}%` }} title={`${e.kind} @${e.t.toFixed(2)}s`} />
                ))}
              </div>
            </div>
            {events.length > 0 && <div className="dock-evchips">
              {events.slice(0, 5).map((k) => (
                <button key={k} className="chip actionable" title={`seek to ${k}`}
                  onClick={() => { if (pb?.runId !== sim.id) engine.playSim(sim.id); engine.pauseSim(); engine.seekSimEvent(k); }}>{k}</button>
              ))}
            </div>}
            <div className="dock-actions">
              <Btn variant="icon" tip="Measurements" active={showData} onClick={() => { setShowData((d) => !d); setShowRuns(false); }} aria="Measurements"><I.IDetails /></Btn>
              <Btn variant="icon" tip={`Runs (${runs.length})`} active={showRuns} onClick={() => { setShowRuns((r) => !r); setShowData(false); }} aria="Run history"><I.ILibrary /></Btn>
              <span style={{ flex: 1 }} />
              <Btn variant="secondary" onClick={release} aria="Run again">Run again</Btn>
            </div>
          </>
        )}
      </div>
      {snap.compare && (() => {
        const a = world.simulations?.find((s) => s.id === snap.compare!.aId);
        const b = world.simulations?.find((s) => s.id === snap.compare!.bId);
        if (!a || !b) return null;
        const rows = compareRows(a, b).filter((r) => r.delta !== undefined && Math.abs(r.delta) > 1e-9).slice(0, 6);
        const f = (n?: number, d = 1) => n === undefined ? '—' : n.toLocaleString(undefined, { maximumFractionDigits: d });
        return <div className="glass dock-panel dock-compare" role="region" aria-label="Run comparison">
          <div className="dock-panel-head"><span>COMPARE</span><span>A solid · B ghost</span></div>
          {rows.map((r) => (
            <div key={r.key} className="mrow"><span className="mk">{r.label}</span>
              <span className="mv">{f(r.a, r.digits)} → {f(r.b, r.digits)}{r.unit ? ` ${r.unit}` : ''} <em className="delta">({r.delta! > 0 ? '+' : ''}{f(r.delta, r.digits)})</em></span></div>
          ))}
          {!rows.length && <div className="mrow"><span className="mv">identical metrics — same inputs, same record</span></div>}
          <div className="mrow"><span className="mk">decide</span>
            <span className="mv" style={{ display: 'flex', gap: 6 }}>
              <Btn variant="secondary" onClick={() => engine.restoreRun(world.simulations!.indexOf(b))} aria="Keep run B's design">Keep B</Btn>
              <Btn variant="secondary" onClick={() => engine.stopCompare()} aria="Back to one run">Back to A</Btn>
            </span></div>
        </div>;
      })()}
    </div>
  );
}
