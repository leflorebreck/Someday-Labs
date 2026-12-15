// ─────────────────────────────────────────────────────────────
// THE DOCK — the one piece of persistent navigation. Three
// spaces and the universal input, nothing else at top level.
// It recedes while you move and returns on intent — the plaza
// dock's grammar, generalized to the whole product.
//
//   create · say it… · gather · yours
//
// Hosts pass a context slot (the Center's doors, the workspace's
// voice key) and the fallback for 'local' utterances — the same
// bar, the same submit, different world underneath.
// ─────────────────────────────────────────────────────────────

import { useState, type FormEvent, type ReactNode, type Ref } from 'react';
import { useRoute } from './route';

export type SpaceId = 'create' | 'gather' | 'yours';
const SPACES: { id: SpaceId; label: string; to: string }[] = [
  { id: 'create', label: 'create', to: '/' },
  { id: 'gather', label: 'gather', to: '/center' },
  { id: 'yours', label: 'yours', to: '/library' },
];

export interface AppDockProps {
  /** the space this surface lives in — its chip stays lit */
  space?: SpaceId;
  onSubmit: (text: string) => void;
  placeholder?: string;
  /** context controls ahead of the spaces (the Center's doors) */
  before?: ReactNode;
  /** trailing controls inside the input row (the voice key) */
  trailing?: ReactNode;
  /** recede while the surface is in motion */
  receded?: boolean;
  /** extra classes on the wrap, the pill, and the form — surfaces
      keep their own selectors (the gates read them) */
  wrapClass?: string;
  dockClass?: string;
  formClass?: string;
  inputRef?: Ref<HTMLInputElement>;
  testid?: string;
  label?: string;
}

export function AppDock({ space, onSubmit, placeholder = 'What do you want to make?',
  before, trailing, receded, wrapClass = '', dockClass = '', formClass = '', inputRef, testid, label }: AppDockProps) {
  const { navigate } = useRoute();
  const [text, setText] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    setText('');
    onSubmit(t);
  };
  return (
    <div className={`appdock-wrap${receded ? ' receded' : ''} ${wrapClass}`} data-testid={testid}>
      <div className={`appdock ${dockClass}`} role="group" aria-label={label ?? 'Someday spaces'}>
        {before}
        {space !== 'create' && <nav className="appdock-spaces" aria-label="Spaces">
          {SPACES.map((s) => (
            <button key={s.id} type="button"
              className={`appdock-space${space === s.id ? ' on' : ''}`}
              aria-current={space === s.id ? 'page' : undefined}
              onClick={() => navigate(s.to)}>{s.label}</button>
          ))}
        </nav>}
        <form className={`appdock-input ${formClass}`} onSubmit={submit}>
          <input ref={inputRef} value={text} onChange={(e) => setText(e.target.value)}
            placeholder={placeholder} aria-label={placeholder} />
          {trailing}
        </form>
      </div>
    </div>
  );
}
