// GALLERY — the world-first entry door. The prompt and every
// preset card generate a real world (world-generate op → the
// canonical pipeline). Saved worlds re-open below; the object
// experiences stay reachable under "still here".

import { useEffect, useRef, useState } from 'react';
import { Link } from './router';
import { useRoute } from './route';
import { WORLD_PRESETS } from '../world/presets';
import { listProjects } from '../state/projects';

const PROMPTS = [
  'a coastal mountain valley at golden hour',
  'a floating archipelago above the clouds',
  'a desert canyon country at dusk',
  'a glacial alpine lake in early summer',
  'a rainy port town under neon',
];

// a typed "surprise me" on an empty world lands as an alternates
// no-op — pick a real world seed instead
const surpriseWorld = () => WORLD_PRESETS[Math.floor(Math.random() * WORLD_PRESETS.length)].id;

// object experiences — every prior M5 door stays reachable
const OBJECTS = [
  { label: 'Tower Topple', idea: 'build me a block tower I can knock down', note: 'find the push that does it' },
  { label: 'Ball-to-Basket', idea: 'a machine that launches a ball into a basket', note: 'dial the shot in' },
  { label: 'Marble Run', idea: 'a marble run', note: 'playable physics' },
  { label: 'Rocket Lab', idea: 'a reusable two-stage rocket designed to reach 30 km', note: 'staged flight' },
];

export function Home() {
  const { navigate } = useRoute();
  const [text, setText] = useState('');
  const [ph, setPh] = useState(0);
  const [worlds] = useState(() => listProjects());
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    timer.current = setInterval(() => setPh((p) => (p + 1) % PROMPTS.length), 3400);
    return () => { if (timer.current) clearInterval(timer.current); };
  }, []);

  const go = (idea: string) => navigate(`/play?idea=${encodeURIComponent(idea)}`);
  const goWorld = (presetId: string) => navigate(`/play?world=${presetId}`);

  return (
    <div className="home gallery">
      <Link to="/legacy" className="home-brand" style={{ fontStyle: 'italic', fontFamily: 'var(--font-serif)' }}>imagine</Link>
      <Link to="/legacy" className="home-legacy">classic view →</Link>
      <div className="home-center">
        <div className="home-kicker">a persistent world engine</div>
        <h1 className="home-h">What world do you want to <em>imagine</em>?</h1>
        <p className="home-sub">Describe a world. Watch it form. Fly over it. Walk into it.</p>
        <form className="home-cmd" onSubmit={(e) => { e.preventDefault(); if (text.trim()) go(text.trim()); }}>
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder={PROMPTS[ph]} aria-label="What world do you want to imagine" autoFocus />
          <button type="submit" className="btn primary">Imagine</button>
        </form>
        <div className="home-chips">
          {PROMPTS.slice(0, 4).map((p) => <button key={p} className="chip actionable" onClick={() => go(p)}>{p}</button>)}
          <button className="chip actionable spark" onClick={() => goWorld(surpriseWorld())}>Surprise me</button>
        </div>
      </div>

      <div className="home-lanes">
        <h2 className="lane-title">Start a world</h2>
        <div className="card-grid">
          {WORLD_PRESETS.map((p) => (
            <button key={p.id} className="card world-card" onClick={() => goWorld(p.id)}>
              <div className={`thumb world-thumb t-${p.id}`}><span>◈</span></div>
              <strong>{p.label}</strong>
              <small>{p.note}</small>
            </button>
          ))}
        </div>

        {worlds.length > 0 && <>
          <h2 className="lane-title">Your worlds</h2>
          <div className="card-grid">
            {worlds.slice(0, 8).map((p) => (
              <button key={p.id} className="card" onClick={() => navigate(`/play/${p.id}`)}>
                <div className="thumb">
                  {p.frame ? <img src={p.frame} alt="" /> : <span>{p.world.generation ? '◈' : '◇'}</span>}
                </div>
                <strong>{p.name}</strong>
                <small>{p.world.generation ? p.world.generation.spec?.setting ?? 'a world' : 'an object scene'}</small>
              </button>
            ))}
          </div>
        </>}

        <h2 className="lane-title">Still here — object play</h2>
        <div className="card-grid">
          {OBJECTS.map((c) => (
            <button key={c.label} className="card" onClick={() => go(c.idea)}>
              <div className="thumb"><span>✦</span></div>
              <strong>{c.label}</strong>
              <small>{c.note}</small>
            </button>
          ))}
          <button className="card" onClick={() => navigate('/library')}>
            <div className="thumb"><span>▤</span></div>
            <strong>Library</strong>
            <small>everything you have saved</small>
          </button>
        </div>
      </div>
    </div>
  );
}
