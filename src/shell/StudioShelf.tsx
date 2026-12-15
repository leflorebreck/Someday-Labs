import { useEffect, useRef, useState } from 'react';
import { listProjects } from '../state/projects';
import { IClose } from './icons';

interface ShelfProps {
  mode: 'projects' | 'tools';
  title: string;
  rename: (title: string) => void;
  query: string;
  go: (path: string) => void;
  close: () => void;
  fresh: () => void;
  actions: (readonly [string, () => void])[];
}

export function StudioShelf({ mode, title, rename, query, go, close, fresh, actions }: ShelfProps) {
  const [projects] = useState(listProjects);
  const [search, setSearch] = useState(query);
  const field = useRef<HTMLInputElement>(null);
  const tools = mode === 'tools';
  const matches = (name: string) => name.toLowerCase().includes(search.trim().toLowerCase());
  const commands = tools ? actions.filter(([label]) => matches(label)) : [];
  const recent = tools && !search ? [] : projects.filter(p => matches(p.name));
  useEffect(() => {
    const origin = document.activeElement;
    field.current?.focus();
    return () => { if (origin instanceof HTMLElement && origin.isConnected) origin.focus(); };
  }, []);

  return <section className={`studio-panel${tools ? ' studio-tools' : ''}`} aria-label={tools ? 'Find tools' : 'Your projects'}>
    <div className="studio-actions">
      <h2>{tools ? 'Find a tool' : 'Pick up where you left off.'}</h2>
      <button aria-label="Close" onClick={close}><IClose /></button>
    </div>
    <input ref={field} type="search" placeholder={tools ? 'Search tools or projects' : 'Find a project'}
      aria-label={tools ? 'Search tools or projects' : 'Find a project'} value={search} onChange={e => setSearch(e.target.value)}
      onKeyDown={e => {
        if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
        if (commands.length) { close(); commands[0][1](); }
        else if (recent.length === 1) go(`/play/${recent[0].id}`);
      }} />
    {!tools && <div className="studio-actions">
      <button className="studio-pill primary" onClick={fresh}>+ New project</button>
      <button onClick={() => go('/library#catalog')}>Starting points</button>
    </div>}
    {commands.map(([label, run]) => <button key={label} className="studio-row" onClick={() => { close(); run(); }}>{label}</button>)}
    {recent.map(p => <button key={p.id} className="studio-row" onClick={() => go(`/play/${p.id}`)}>
      {p.frame && <img src={p.frame} alt="" />}
      <span>{p.name}<small>{new Date(p.updatedAt).toLocaleString()} · {p.nodes.length} {p.nodes.length === 1 ? 'version' : 'versions'}</small></span>
    </button>)}
    {!recent.length && !commands.length && <p role="status">{search ? 'No matches. Try another name.' : 'Your projects will appear here.'}</p>}
    {!tools && <>
      <div className="studio-actions">
        <button onClick={() => go('/library')}>All projects</button>
        <button onClick={() => go('/library#shared')}>Shared with you</button>
        <button onClick={() => { close(); actions.find(([label]) => label === 'Details and versions')?.[1](); }}>Versions</button>
        <button onClick={() => go('/library#settings')}>Settings</button>
      </div>
      <label>Project title<input defaultValue={title} onChange={e => rename(e.target.value)} /></label>
    </>}
  </section>;
}
