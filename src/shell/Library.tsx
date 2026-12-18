// YOURS — your saved worlds, honestly local. Private work first,
// shared-with-you second, then the settings that are yours (the
// same stores the workspace reads — two doors, one truth), then
// the starting points the old home page used to carry.

import { useEffect, useRef, useState } from 'react';
import { adapter, type StoredProject } from '../state/storage';
import { decodeProjectFile, saveProject, projectToHistory } from '../state/projects';
import { knownSpaces } from '../collab/session';
import { program, piecePath } from '../plaza/program';
import { Link } from './router';
import { useRoute } from './route';
import { toast } from './toast';
import { Btn, Empty, Slider, Toggle } from './kit';
import { AppDock } from './AppDock';
import { CatalogLanes } from './Catalog';
import { routeUniversal } from './input';
import { loadComfort, saveComfort, COMFORT_PRESET } from './prefs';
import { ambience } from './ambience';
import * as I from './icons';

export function Library() {
  const { navigate } = useRoute();
  useEffect(() => { document.getElementById(location.hash.slice(1))?.scrollIntoView(); }, []);
  const [q, setQ] = useState('');
  const [tick, setTick] = useState(0);
  void tick; // re-reads storage after deletes
  const fileRef = useRef<HTMLInputElement>(null);
  const spaces = knownSpaces().sort((a, b) => b.lastSeen - a.lastSeen);
  const projects = adapter().list().sort((a, b) => b.updatedAt - a.updatedAt);
  const filtered = projects.filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase()));
  const pieces = program().filter(p => !p.published && p.title.toLowerCase().includes(q.toLowerCase()));
  const [comfort, setComfort] = useState(loadComfort);
  const setC = (c: typeof comfort) => { setComfort(c); saveComfort(c); };

  const del = (p: StoredProject) => {
    adapter().remove(p.id);
    setTick((t) => t + 1);
    toast(`Deleted “${p.name}”`, { tone: 'warn' });
  };

  const importFile = async (f: File) => {
    const imported = decodeProjectFile(await f.text());
    if (!imported) { toast('That file is not an Imagine export', { tone: 'warn' }); return; }
    const p = adapter().save(imported.name, imported.history, imported.world);
    if (!p) { toast('Could not store the import — storage may be full', { tone: 'warn' }); return; }
    toast(`Imported “${p.name}”`);
    navigate(`/play/${p.id}`);
  };

  return (
    <div className="home" style={{ padding: '80px 5vw 120px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 24 }}>
        <div>
          <Link to="/" className="wordmark">someday<span className="wordmark-dot">.</span></Link>
          <h1 style={{ margin: '8px 0 0', fontSize: 28, fontWeight: 600 }}>Yours</h1>
          <p>Pick up where you left off.</p>
          <p style={{ color: 'var(--fg-2)', margin: '4px 0 0', fontSize: 13 }}>Stored on this device · no cloud sync</p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search projects…" aria-label="Search projects"
            style={{ background: 'var(--surface-1)', border: '1px solid var(--hairline)', borderRadius: 'var(--r-pill)', padding: '8px 16px', color: 'var(--fg-0)', outline: 'none', width: 220 }} />
          <button className="studio-pill primary" onClick={() => navigate('/play?new=1')}>+ New project</button>
          <Btn variant="secondary" onClick={() => fileRef.current?.click()}><I.IDownload /> Import</Btn>
          <input ref={fileRef} type="file" accept=".json,application/json" style={{ display: 'none' }} aria-label="Import an Imagine export"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importFile(f); }} />
        </div>
      </div>

      {pieces.length > 0 && <section aria-label="Culture projects">
        <h2 className="lane-title">Culture projects</h2>
        <div className="card-grid">{pieces.map(p => <Link className="card" key={p.id} to={piecePath(p)}>
          <strong>{p.title || 'Untitled'}</strong><small>{p.room} · {p.credit}</small>
        </Link>)}</div>
      </section>}
      <section aria-label="Your work">
        <h2 className="lane-title">Your work</h2>
        {filtered.length
          ? <div className="card-grid">
              {filtered.map((p) => (
                <div key={p.id} className="card" role="button" tabIndex={0} style={{ cursor: 'pointer' }}
                  onClick={() => navigate(`/play/${p.id}`)}
                  onKeyDown={(e) => e.key === 'Enter' && navigate(`/play/${p.id}`)}>
                  <div className="thumb">{p.frame ? <img src={p.frame} alt="" /> : <span>◌</span>}</div>
                  <strong>{p.name}</strong>
                  <small>{p.mode} · {p.project.nodes.length} {p.project.nodes.length === 1 ? 'version' : 'versions'} · {new Date(p.updatedAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</small>
                  {p.project.world?.remix && (
                    <span className="chip" title={`Remixed from ${p.project.world.remix.label ?? 'a shared idea'}${p.project.world.remix.by ? ` — credit: ${p.project.world.remix.by}` : ''}`}>
                      remix{p.project.world.remix.by ? ` of ${p.project.world.remix.by}` : ''}
                    </span>
                  )}
                  {p.project.world?.twin && (
                    <span className="chip" title={p.project.world.twin.photo ? 'Built from a photo — silhouette-verified when the gate passed' : 'Built from an extraction'}>
                      photo twin
                    </span>
                  )}
                  {p.project.world?.business && (
                    <span className="chip" title="A business model world — tiers, costs and the ledger travel with it">
                      business
                    </span>
                  )}
                  <div style={{ display: 'flex', gap: 4 }} onClick={(e) => e.stopPropagation()}>
                    <Btn variant="icon" tip="Open" onClick={() => navigate(`/play/${p.id}`)} aria={`Open ${p.name}`}><I.IPlay /></Btn>
                    <Btn variant="icon" tip="Branch into a copy" aria={`Branch ${p.name} into a copy`}
                      onClick={() => {
                        const copy = saveProject(`${p.name} — branch`, projectToHistory(p.project), p.project.world);
                        if (copy) { toast(`Branched “${p.name}”`); navigate(`/play/${copy.id}`); }
                        else toast('Could not branch — storage may be full', { tone: 'warn' });
                      }}><I.IBranch /></Btn>
                    <Btn variant="icon" tip="Delete" onClick={() => del(p)} aria={`Delete ${p.name}`}><I.IDelete /></Btn>
                  </div>
                </div>
              ))}
            </div>
          : <Empty title={q ? 'Nothing matches' : 'No saved worlds yet'}
              hint={q ? 'try another name' : 'Start a project. You can keep it private.'}
              action={<Btn variant="primary" onClick={() => navigate('/')}>Imagine something</Btn>} />}
      </section>

        <section id="shared" aria-label="Shared with you">
          <h2 className="lane-title">Shared with you</h2>
          <p style={{ color: 'var(--fg-2)', margin: '0 0 16px', fontSize: 13 }}>{spaces.length ? 'A shared space stays live while someone keeps it open.' : 'Open an invitation to join a shared project.'}</p>
          <div className="card-grid">
            {spaces.map((s) => (
              <div key={s.id} className="card" role="button" tabIndex={0} style={{ cursor: 'pointer' }}
                onClick={() => navigate(`/play?space=${s.id}`)}
                onKeyDown={(e) => e.key === 'Enter' && navigate(`/play?space=${s.id}`)}>
                <div className="thumb"><span>⧉</span></div>
                <strong>space {s.id}</strong>
                <small>joined {new Date(s.lastSeen).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</small>
              </div>
            ))}
          </div>
        </section>

      <section id="settings" aria-label="Settings">
        <h2 className="lane-title">Settings</h2>
        <div className="glass" style={{ maxWidth: 420, padding: 'var(--s-4)', display: 'flex', flexDirection: 'column', gap: 'var(--s-3)' }}>
          <Slider label="field of view" min={45} max={90} digits={0} value={comfort.fov}
            onChange={(v) => setC({ ...comfort, fov: Math.round(v) })} />
          <Toggle checked={comfort.bob} onChange={(v) => setC({ ...comfort, bob: v })} label="head bob — off unless you ask for it" />
          <Toggle checked={comfort.vignette} onChange={(v) => setC({ ...comfort, vignette: v })} label="motion vignette — dims the edges while you move" />
          <Toggle checked={!ambience.state.muted} onChange={(v) => { if (v) ambience.ensure(); ambience.setMuted(!v); setTick((t) => t + 1); }} label="sound — the world's quiet score" />
          {!ambience.state.muted && (
            <Slider label="volume" min={0} max={1} step={0.05} value={ambience.state.volume}
              onChange={(v) => ambience.setVolume(v)} />
          )}
          <Btn variant="secondary" onClick={() => setC({ ...COMFORT_PRESET })}>motion-comfort preset</Btn>
        </div>
      </section>

      <section id="catalog" aria-label="Starting points">
        <CatalogLanes />
      </section>

      {/* the one dock — yours is lit here. A name opens its
          project; an idea goes to make; a space goes there. */}
      <AppDock space="yours" label="Someday spaces"
        placeholder="Open a project, or say what to make…"
        onSubmit={(t) => {
          const a = routeUniversal(t);
          if (a.kind === 'space') { navigate(a.to); return; }
          const qq = a.kind === 'build' ? a.idea : t.replace(/^open (?:my )?/i, '');
          const hits = projects.filter((p) => p.name.toLowerCase().includes(qq.toLowerCase()));
          if (hits.length === 1 && a.kind === 'local') navigate(`/play/${hits[0].id}`);
          else if (hits.length > 1 || /^open /i.test(t)) { setQ(qq); document.querySelector('.home')?.scrollTo(0, 0); }
          else navigate(`/play?idea=${encodeURIComponent(qq)}`);
        }} />
    </div>
  );
}
