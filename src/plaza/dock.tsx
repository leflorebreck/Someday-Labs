// ─────────────────────────────────────────────────────────────
// PLAZA DOCK — the Center's chrome, now the universal dock with
// the plaza's own context inside it: the Center dot (the gesture
// home), Your Spaces (a street of doors), the space chips, and
// the universal input. Same pill, same recede, same selectors —
// it's the AppDock, specialized, not a second component.
// ─────────────────────────────────────────────────────────────

import { AppDock } from '../shell/AppDock';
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
  const hidden = receded && !peek;
  return (
    <AppDock
      space="gather"
      onSubmit={onSubmit}
      receded={hidden}
      wrapClass="plaza-dockwrap"
      dockClass="plaza-dock"
      formClass="plaza-input"
      testid="plaza-dock"
      label="Center navigation"
      before={<>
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
      </>}
    />
  );
}
