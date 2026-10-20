// HOME — the entry door. Full-bleed ambient field behind a
// centered command moment: type an idea, or take a door.
// Every chip and card routes to a real workspace intent.

import { useEffect, useRef, useState } from 'react';
import { Link } from './router';
import { useRoute } from './route';
import { Segmented } from './kit';

// every entry phrase is verified to produce an `imagine` intent on an
// empty world — a bare modifier ("tiny", "enormous") alone is a no-op
const PROMPTS = [
  'Build a machine that launches a ball into a basket.',
  'Create a tower that I can knock down.',
  'Build a futuristic city floating above the ocean.',
  'Build me a vehicle with enormous wheels.',
  'a marble run',
];

// surprise picks a real seed — typed "surprise me" on an empty world
// would land as an alternates no-op
const SURPRISE = [
  'build me a marble run',
  'a reusable two-stage rocket designed to reach 30 km',
  'build me a chair I can knock over',
  'a café on a corner',
  'a miniature city floating above the ocean',
  'an absurd chain-reaction machine',
  'build me a block tower I can knock down',
  'a machine that launches a ball into a basket',
];
const surprise = () => SURPRISE[Math.floor(Math.random() * SURPRISE.length)];

const EXPLORE = [
  { label: 'Surprise me', idea: '', surprise: true, note: 'seeds a world for you' },
  { label: 'Tower Topple', idea: 'build me a block tower I can knock down', note: 'find the push that does it' },
  { label: 'Ball-to-Basket', idea: 'a machine that launches a ball into a basket', note: 'dial the shot in' },
  { label: 'Create a marble run', idea: 'a marble run', note: 'playable physics' },
  { label: 'Rocket Lab', idea: 'a reusable two-stage rocket designed to reach 30 km', note: 'staged flight' },
  { label: 'Invention Lab', idea: 'an absurd chain-reaction machine', note: 'a rube-goldberg' },
  { label: 'World Creator', idea: 'a floating city above the ocean', note: 'a world to wander' },
  { label: 'Physics challenge', idea: 'build me a chair I can knock over', note: 'find its tipping point' },
];

export function Home() {
  const { navigate } = useRoute();
  const [lane, setLane] = useState<'explore' | 'build'>('explore');
  const [text, setText] = useState('');
  const [ph, setPh] = useState(0);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    timer.current = setInterval(() => setPh((p) => (p + 1) % PROMPTS.length), 3400);
    return () => { if (timer.current) clearInterval(timer.current); };
  }, []);

  const go = (idea: string) => navigate(`/play?idea=${encodeURIComponent(idea)}`);

  return (
    <div className="home">
      <Link to="/legacy" className="home-brand" style={{ fontStyle: 'italic', fontFamily: 'var(--font-serif)' }}>imagine</Link>
      <Link to="/legacy" className="home-legacy">classic view →</Link>
      <div className="home-center">
        <div className="home-kicker">a persistent imagination engine</div>
        <h1 className="home-h">What do you want to <em>imagine</em>?</h1>
        <p className="home-sub">Describe it. Walk into it. Change it. See what happens.</p>
        <form className="home-cmd" onSubmit={(e) => { e.preventDefault(); if (text.trim()) go(text.trim()); }}>
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder={PROMPTS[ph]} aria-label="What do you want to imagine" autoFocus />
          <button type="submit" className="btn primary">Imagine</button>
        </form>
        <div className="home-chips">
          {PROMPTS.slice(0, 4).map((p) => <button key={p} className="chip actionable" onClick={() => go(p)}>{p}</button>)}
          <button className="chip actionable spark" onClick={() => go(surprise())}>Surprise me</button>
        </div>
      </div>
      <div className="home-lanes">
        <div className="home-lane-head">
          <Segmented aria="Explore or build" value={lane} onChange={setLane}
            options={[{ value: 'explore', label: 'Explore' }, { value: 'build', label: 'Build' }]} />
        </div>
        {lane === 'explore'
          ? <div className="card-grid">
              {EXPLORE.map((c) => (
                <button key={c.label} className="card" onClick={() => go(c.surprise ? surprise() : c.idea)}>
                  <div className="thumb"><span>✦</span></div>
                  <strong>{c.label}</strong>
                  <small>{c.note}</small>
                </button>
              ))}
            </div>
          : <div className="card-grid">
              <button className="card" onClick={() => document.querySelector<HTMLInputElement>('.home-cmd input')?.focus()}>
                <div className="thumb"><span>✎</span></div>
                <strong>Start with a description</strong>
                <small>type it above, Enter to build</small>
              </button>
              <button className="card" onClick={() => navigate('/library')}>
                <div className="thumb"><span>▤</span></div>
                <strong>Continue a project</strong>
                <small>your saved worlds</small>
              </button>
              <button className="card" onClick={() => go('build me a reusable two-stage rocket')}>
                <div className="thumb"><span>△</span></div>
                <strong>Explore a structured object</strong>
                <small>the rocket assembly</small>
              </button>
            </div>}
      </div>
    </div>
  );
}
