import { useState } from 'react';
import type { Grounding, GroundProperty, GroundValue } from '../core/grounding';
import { overrideGrounding, readiness } from '../core/grounding';
import type { ImagineEngine } from '../state/engine';

// Spec & Sources — every value shows where it came from before building.
// sourced = retrieved evidence · derived = computed from a sourced value ·
// assumed = flagged estimate. Conflicts stay visible; overrides are honored
// forever (re-grounding only refreshes sourced rows).
const ORIGIN = { sourced: 'S', derived: 'D', assumed: 'A' } as const;

function Row({ p, onOverride }: { p: GroundProperty; onOverride: (v: GroundValue) => void }) {
  const [edit, setEdit] = useState<string | null>(null);
  const shown = edit ?? (p.value === null ? '' : Array.isArray(p.value) ? `${p.value.length} nodes` : String(p.value));
  return (
    <div className={`ground-row${p.conflict ? ' conflict' : ''}`} data-testid={`ground-${p.key}`}>
      <span className={`ground-origin ${p.origin}`} title={p.origin}>{ORIGIN[p.origin]}</span>
      <span className="ground-label">{p.label}</span>
      <input className="ground-value" aria-label={`${p.label} value`} value={shown}
        placeholder={p.value === null ? 'missing' : undefined}
        onChange={(e) => setEdit(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { const n = parseFloat(edit ?? ''); onOverride(Number.isFinite(n) ? n : (edit ?? '')); setEdit(null); } }} />
      <span className="ground-unit">{p.unit}</span>
      <span className="ground-conf" title="confidence">{Math.round(p.confidence * 100)}%</span>
      {p.overridden && <span className="ground-flag">override</span>}
      {p.conflict && (
        <div className="ground-conflict">
          {p.evidence.map((e, i) => <div key={i}>{String(e.value)} — {e.evidence} ({e.sourceId})</div>)}
        </div>
      )}
      {p.note && !p.conflict && <div className="ground-note">{p.note}</div>}
    </div>
  );
}

export function GroundingPanel({ engine, g }: { engine: ImagineEngine; g: Grounding }) {
  const [open, setOpen] = useState(true);
  if (!open) return <button className="ground-reopen" onClick={() => setOpen(true)}>spec · {g.entity.label}</button>;
  const ready = readiness(g) === 'ready';
  const set = (next: Grounding, label: string) => engine.executeOps([{ kind: 'set-grounding', grounding: next }], label);
  const build = () => engine.executeOps([{ kind: 'build-grounded' }], `grounded · ${g.entity.label}`);
  const reground = () => engine.type(`re-ground ${g.query}`);
  const free = () => set({ ...structuredClone(g), mode: 'free' }, 'imagine freely');
  return (
    <aside className="ground-panel" data-testid="grounding-panel">
      <header>
        <strong>{g.entity.label}</strong>
        <span className="ground-kind">{g.entity.kind} · {
          g.buildResult?.status === 'failed' ? 'build failed'
          : g.buildResult?.status === 'approximation' ? 'approximation'
          : g.status === 'built' ? 'built' : ready ? 'ready' : 'needs input'}</span>
        <button aria-label="collapse spec panel" onClick={() => setOpen(false)}>—</button>
      </header>
      {g.dimsSource && (
        <div className={`ground-dims ${g.dimsSource}`} data-testid="ground-dims-source">
          dimensions · {g.dimsSource === 'exact' ? 'this entity’s published values'
            : g.dimsSource === 'parent' ? `from parent model — ${g.dimsFrom?.entity.label ?? 'parent entity'}`
            : g.dimsSource === 'variant' ? `from model variant — ${g.dimsFrom?.entity.label ?? 'variant'}`
            : g.dimsSource === 'class' ? 'class-typical values (assumed)'
            : 'stated by you'}
        </div>
      )}
      {g.notices.map((n, i) => <div className="ground-notice" key={i}>{n}</div>)}
      {g.candidates.filter((c) => c.id !== g.entity.id).length > 0 && (
        <section className="ground-alternates" data-testid="ground-alternates">
          <h4>{g.properties.length ? 'alternates' : 'did you mean'}</h4>
          {g.candidates.filter((c) => c.id !== g.entity.id).slice(0, 4).map((c) => (
            <button key={c.id} className="ground-alt" onClick={() => engine.type(c.label)}>
              {c.label}<span>{c.description}</span>
            </button>
          ))}
        </section>
      )}
      <section className="ground-props">
        {g.properties.map((p) => <Row key={p.key} p={p} onOverride={(v) => {
          try { set(overrideGrounding(g, p.key, v), `override ${p.label}`) } catch (e) { /* keep editing */ void e }
        }} />)}
      </section>
      <section className="ground-sources">
        <h4>sources</h4>
        {g.catalog && !g.sources.length && <div className="ground-source">built-in knowledge — typical values, nothing retrieved</div>}
        {g.sources.map((s) => (
          <div className="ground-source" key={s.id}>
            <a href={s.url} target="_blank" rel="noreferrer">{s.title}</a>
            <span>{s.license} · {s.attribution} · {s.retrievedAt.slice(0, 10)}</span>
          </div>
        ))}
      </section>
      {g.verification && (
        <section className="ground-verify">
          {g.verification.map((c) => <div key={c.key} className={c.passed ? 'ok' : 'bad'}>{c.passed ? '✓' : '✗'} {c.detail}</div>)}
        </section>
      )}
      <footer>
        <button className="ground-build" disabled={!ready} onClick={build}>{g.status === 'built' ? 'rebuild' : 'build from spec'}</button>
        {!g.catalog && <button onClick={reground}>re-ground</button>}
        <button onClick={free}>imagine freely</button>
      </footer>
    </aside>
  );
}
