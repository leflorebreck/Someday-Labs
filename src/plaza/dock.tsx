// ─────────────────────────────────────────────────────────────
// PLAZA DOCK — the Center's one piece of chrome. It recedes while
// you walk and returns on pointer intent near the bottom edge.
// Three quiet things: Center (the gesture home), Your Spaces (a
// street of doors — private veiled, shared glowing), and the
// universal input — "What do you want to make?"
//
// Glass and hairlines — the shell's own grammar, nothing louder.
// ─────────────────────────────────────────────────────────────

import { useState, type FormEvent } from 'react';
import type { PlazaDoor } from './intent';

export interface PlazaDockProps {
  receded: boolean;        // moving — the dock lets the world through
  peek: boolean;           // pointer intent near the bottom edge
  doors: PlazaDoor[];      // Your Spaces, private + shared
  onCenter: () => void;
  onDoor: (door: PlazaDoor) => void;
  onSubmit: (text: string) => void;
}

export function PlazaDock({ receded, peek, doors, onCenter, onDoor, onSubmit }: PlazaDockProps) {
  const [text, setText] = useState('');
  const hidden = receded && !peek;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    setText('');
    onSubmit(t);
  };
  return (
    <div className={`plaza-dockwrap${hidden ? ' receded' : ''}`} data-testid="plaza-dock">
      <div className="plaza-dock" role="group" aria-label="Center navigation">
        <button className="plaza-home" onClick={onCenter} aria-label="Return to the Center" title="Center">
          <span className="plaza-home-dot" aria-hidden="true" />
        </button>
        {doors.length > 0 && (
          <div className="plaza-doors" role="group" aria-label="Your spaces">
            {doors.map((d) => (
              <button key={d.id} className={`plaza-door ${d.shared ? 'shared' : 'veiled'}`}
                onClick={() => onDoor(d)} title={d.name} aria-label={`${d.name}${d.shared ? ' — shared' : ' — private'}`}>
                <span className="plaza-door-leaf" />
                <span className="plaza-door-name">{d.name}</span>
              </button>
            ))}
          </div>
        )}
        <form className="plaza-input" onSubmit={submit}>
          <input value={text} onChange={(e) => setText(e.target.value)}
            placeholder="What do you want to make?" aria-label="What do you want to make?" />
        </form>
      </div>
    </div>
  );
}
