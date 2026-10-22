// LIBRARY — your saved worlds, honestly local.

import { useRef, useState } from 'react';
import { adapter, type StoredProject } from '../state/storage';
import { decodeProjectFile } from '../state/projects';
import { Link } from './router';
import { useRoute } from './route';
import { toast } from './toast';
import { Btn, Empty } from './kit';
import * as I from './icons';

export function Library() {
  const { navigate } = useRoute();
  const [q, setQ] = useState('');
  const [tick, setTick] = useState(0);
  void tick; // re-reads storage after deletes
  const fileRef = useRef<HTMLInputElement>(null);
  const projects = adapter().list().sort((a, b) => b.updatedAt - a.updatedAt);
  const filtered = projects.filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase()));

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
    <div className="home" style={{ padding: '80px 5vw' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 24 }}>
        <div>
          <Link to="/" className="brand">imagine</Link>
          <h1 style={{ margin: '8px 0 0', fontSize: 28, fontWeight: 600 }}>Library</h1>
          <p style={{ color: 'var(--fg-2)', margin: '4px 0 0', fontSize: 13 }}>Stored on this device · no cloud sync</p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search projects…" aria-label="Search projects"
            style={{ background: 'var(--surface-1)', border: '1px solid var(--hairline)', borderRadius: 'var(--r-pill)', padding: '8px 16px', color: 'var(--fg-0)', outline: 'none', width: 220 }} />
          <Btn variant="secondary" onClick={() => fileRef.current?.click()}><I.IDownload /> Import</Btn>
          <input ref={fileRef} type="file" accept=".json,application/json" style={{ display: 'none' }} aria-label="Import an Imagine export"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importFile(f); }} />
        </div>
      </div>
      {filtered.length
        ? <div className="card-grid">
            {filtered.map((p) => (
              <div key={p.id} className="card" role="button" tabIndex={0} style={{ cursor: 'pointer' }}
                onClick={() => navigate(`/play/${p.id}`)}
                onKeyDown={(e) => e.key === 'Enter' && navigate(`/play/${p.id}`)}>
                <div className="thumb">{p.frame ? <img src={p.frame} alt="" /> : <span>◌</span>}</div>
                <strong>{p.name}</strong>
                <small>{p.mode} · {new Date(p.updatedAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</small>
                <div style={{ display: 'flex', gap: 4 }} onClick={(e) => e.stopPropagation()}>
                  <Btn variant="icon" tip="Open" onClick={() => navigate(`/play/${p.id}`)} aria={`Open ${p.name}`}><I.IPlay /></Btn>
                  <Btn variant="icon" tip="Delete" onClick={() => del(p)} aria={`Delete ${p.name}`}><I.IDelete /></Btn>
                </div>
              </div>
            ))}
          </div>
        : <Empty title={q ? 'Nothing matches' : 'No saved worlds yet'}
            hint={q ? 'try another name' : 'Create something, then save it — it lands here.'}
            action={<Btn variant="primary" onClick={() => navigate('/')}>Imagine something</Btn>} />}
    </div>
  );
}
