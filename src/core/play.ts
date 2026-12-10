// ─────────────────────────────────────────────────────────────
// PLAY — typed behavior on ImaginationState (Phase 9, someday.md §8).
//
// Sentences like "when you touch the door it opens" land as
// canonical Behavior records — trigger + conditions + actions on a
// PlaySpec that lives on the world, hashed and branch-preserved:
// the rules ARE part of the design.
//
// Playing only ever mutates VARIABLES. The runtime step is a pure
// function over a separate vars object — it never sees the world,
// so the design cannot change. Presentation layers read the fired
// actions and animate; nothing here writes canonical state.
// ─────────────────────────────────────────────────────────────

export type PlayTriggerKind = 'touch' | 'zone' | 'timer' | 'variable' | 'start';
export type PlayActionKind =
  | 'open' | 'close' | 'toggle'
  | 'move' | 'rotate' | 'animate'
  | 'show' | 'hide'
  | 'speak' | 'sound' | 'material' | 'spawn'
  | 'add-var' | 'set-var';

export interface PlayCondition {
  variable: string;
  op: '>=' | '<=' | '>' | '<' | '==' | '!=';
  value: number | string | boolean;
}

export interface PlayTrigger {
  kind: PlayTriggerKind;
  /** touch/zone — the entity name the player interacts with */
  target?: string;
  /** timer — the stated countdown/cadence in seconds; absent when the
      sentence names a timer that hits zero without a stated length */
  seconds?: number;
  /** variable — the named variable the trigger watches */
  variable?: string;
  /** variable — the test that fires it */
  condition?: PlayCondition;
}

export interface PlayAction {
  kind: PlayActionKind;
  /** entity name the action hits; absent = the trigger's own target */
  target?: string;
  variable?: string;            // add-var / set-var
  value?: number | string | boolean; // set-var value / add-var amount (default 1)
  text?: string;                // speak line
  material?: string;            // change material — keeps the spoken word
  delta?: [number, number, number]; // move offset, meters
  degrees?: number;             // rotate yaw
}

export interface Behavior {
  id: string;                   // 'b1','b2'… — stable, from PlaySpec.seq
  text: string;                 // the authoring sentence — provenance
  trigger: PlayTrigger;
  conditions?: PlayCondition[];
  actions: PlayAction[];
}

export interface PlayVariable {
  name: string;
  kind: 'score' | 'inventory' | 'flag' | 'number' | 'choice';
  initial: number | string | boolean;
  source: 'stated' | 'assumed';
}

export interface PlaySpec {
  seq: number;                  // id counter — survives removals
  variables: PlayVariable[];
  behaviors: Behavior[];
  scenes: { id: string; name: string }[];   // named scenes — declared only
}

export const emptyPlay = (): PlaySpec => ({ seq: 0, variables: [], behaviors: [], scenes: [] });

/** the spec caps — one source of truth; the reducer enforces them */
export const PLAY_LIMITS = { behaviors: 32, variables: 16, scenes: 12 } as const;

// ── sentence → behavior ─────────────────────────────────────
// rule-based, deterministic — the same contract as the interpreter:
// only what the words actually say lands; the rest stays absent.

const num = (w: string | undefined): number | undefined => {
  if (w === undefined) return undefined;
  if (/^\d+(?:\.\d+)?$/.test(w)) return parseFloat(w);
  const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, zero: 0 };
  return words[w];
};

const CMP: [RegExp, PlayCondition['op']][] = [
  [/at least|reaches?|hits?|passes|exceeds|is (?:equal to|greater than or equal to)|>=?/, '>='],
  [/at most|no more than|is less than or equal to|<=?/, '<='],
  [/above|over|more than|greater than|is greater than/, '>'],
  [/below|under|less than|fewer than|drops? (?:below|under)|falls? (?:below|under)/, '<'],
  [/isn'?t|is not|not equal/, '!='],
  [/equals?|is exactly|==|is\b/, '=='],
];

function conditionFromText(t: string): PlayCondition | null {
  const m = t.match(/^(.+?)\s+(at least|at most|reaches?|hits?|passes|exceeds|above|over|more than|greater than|below|under|less than|fewer than|drops? (?:below|under)|falls? (?:below|under)|equals?|isn'?t|is not|is)\s+(-?\d+(?:\.\d+)?|\w+)$/);
  if (!m) return null;
  const variable = m[1].trim().replace(/^(?:the|your|a|an|our)\s+/, '');
  const op = CMP.find(([re]) => re.test(m[2]))?.[1];
  if (!op || !variable) return null;
  const n = num(m[3]);
  const value: number | string | boolean = n !== undefined ? n : /^(true|on|yes)$/.test(m[3]) ? true : /^(false|off|no)$/.test(m[3]) ? false : m[3];
  return { variable, op, value };
}

/** split "the door it opens" → head "the door" + rest "it opens" —
    the action clause begins at the first subject word after a space. */
const cutAction = (seg: string): { head: string; rest: string } => {
  const cut = seg.search(/\s+(?:it|the|a|an|you|your|everything|all|score|he|she|they|that|this|there)\b/);
  return cut >= 0 ? { head: seg.slice(0, cut), rest: seg.slice(cut + 1) } : { head: seg, rest: '' };
};

/** "you touch the door" / "walk over it" / "the timer hits zero" /
    "the score reaches 10" / "it starts" → a trigger + leftover text
    (the action clause), or null. */
function triggerFromText(s: string): { trigger: PlayTrigger; rest: string } | null {
  const t = s.trim().replace(/^you\s+/, '');
  let m = t.match(/^(?:touch(?:es|ing)?|press(?:es|ing)?|push(?:es|ing)?|tap(?:s|ping)?|click(?:s|ing)?|flick(?:s|ing)?|step(?:s|ping)?\s+(?:on|onto)|stand(?:s|ing)?\s+on|pick(?:s|ing)?\s+up|grab(?:s|bing)?|pull(?:s|ing)?|hit(?:s|ting)?)\s+(.+)$/);
  if (m) { const c = cutAction(m[1]); return { trigger: { kind: 'touch', target: cleanTarget(c.head) }, rest: c.rest }; }
  m = t.match(/^(?:walk(?:s|ing)?|step(?:s|ping)?|go(?:es|ing)?|run(?:s|ning)?|come(?:s)?|get(?:s)?|move(?:s|ing)?)\s+(?:over|onto|into|through|in|to|toward|near|across|upon|up to)\s+(.+)$/)
    ?? t.match(/^(?:enter(?:s|ing)?|reach(?:es|ing)?|approach(?:es|ing)?|cross(?:es|ing)?|arrive(?:s)?\s+(?:at|in))\s+(.+)$/);
  if (m) { const c = cutAction(m[1]); return { trigger: { kind: 'zone', target: cleanTarget(c.head) }, rest: c.rest }; }
  m = t.match(/^(?:the\s+|a\s+|your\s+)?timer\s+(?:hits?|reaches?|runs? out|expires?|goes off|ends?|finishes|stops?|counts down)(?:\s+(?:zero|0|out))?\s*(?:,?\s*)(.*)$/);
  if (m) return { trigger: { kind: 'timer' }, rest: m[1] };
  m = t.match(/^(?:the\s+|your\s+)?(?:game|play|world|scene|it)\s+starts?\s*(?:,?\s*)(.*)$/);
  if (m) return { trigger: { kind: 'start' }, rest: m[1] };
  // "the score reaches 10" — a variable test is the trigger
  const c = t.match(/^(.+?)\s+(at least|at most|reaches?|hits?|passes|exceeds|above|over|more than|below|under|less than|fewer than|drops? (?:below|under)|falls? (?:below|under)|equals?|isn'?t|is)\s+(-?\d+(?:\.\d+)?|\w+)\s*(?:,?\s*)(.*)$/);
  if (c) {
    const cond = conditionFromText(`${c[1]} ${c[2]} ${c[3]}`);
    if (cond) return { trigger: { kind: 'variable', variable: cond.variable, condition: cond }, rest: c[4] };
  }
  return null;
}

const cleanTarget = (s: string | undefined): string | undefined => {
  const v = (s ?? '').trim().replace(/^(?:the|a|an|that|this|your|our)\s+/, '').replace(/\s+/g, ' ');
  return v && !/^(it|that|this|there|here|you|your)$/.test(v) ? v : undefined;
};

const ACTION_VERBS = /^(?:opens?|unlocks?|closes?|locks?|shuts?|turns?|go(?:es)?|becomes?|gets?|changes?|glows?|moves?|rotates?|spins?|disappears?|vanishes?|hides?|appears?|shows?|lights? up|illuminates?|speaks?|says?|plays?|spawns?|summons?|creates?|drops?|dies|explodes?|burns?|rings?|chimes?|animates?|dances?|floats?|rises?|sinks?|falls?|grows?|shrinks?|stays?|keeps?|resets?|starts?|stops?|ends?|wins?|loses?|finishes|fires?|launches?|reveals?|bounces?|flashes?|blinks?|counts?)\b/;

/** "the lights go red", "it opens", "you get a key", "a coin spawns" —
    one action segment → a typed action, or null. */
export function actionFromText(seg: string, selfTarget?: string): { action: PlayAction; variables: PlayVariable[] } | null {
  const s = seg.trim().replace(/^(?:then\s+|and\s+|it\s+|that\s+|this\s+|they\s+|he\s+|she\s+)/, '').trim();
  if (!s) return null;
  const vars: PlayVariable[] = [];
  const varOf = (name: string, kind: PlayVariable['kind'], initial: number | string | boolean = 0): PlayVariable => {
    const v: PlayVariable = { name, kind, initial, source: 'stated' };
    vars.push(v);
    return v;
  };
  // scoring — "gives you a point", "you get two points", "score goes up by 3"
  let m = s.match(/^(?:gives?|grants?|awards?)\s+(?:you|the player)\s+(\d+|a|an|one|two|three|four|five|ten|another)\s*(points?|coins?|lives|keys?)?/) ??
    s.match(/^(?:you|the player)\s+(?:gets?|collects?|receives?|earns?|gains?|wins?|finds?)\s+(\d+|a|an|one|two|three|four|five|ten|another|some)?\s*(points?|coins?|lives|keys?)\b/) ??
    s.match(/^(?:the\s+)?(score|points?|coins?|lives)\s+(?:go(?:es)? up|increases?|grows?|adds?|gains?)(?:\s+by)?\s*(\d+|a|one|two|three|four|five|ten)?/);
  if (m) {
    const thing = (m[2] ?? m[1] ?? 'point').replace(/s$/, '');
    const n = num(m[1]) ?? num(m[2]) ?? 1;
    if (/point|coin|score|live|life/.test(thing)) {
      const v = varOf(thing === 'score' ? 'score' : thing === 'point' ? 'score' : thing === 'life' ? 'lives' : thing, 'score');
      return { action: { kind: 'add-var', variable: v.name, value: n }, variables: vars };
    }
    const v = varOf(thing, 'inventory');
    return { action: { kind: 'add-var', variable: v.name, value: n }, variables: vars };
  }
  // inventory — "you get a key", "gives you the map"
  m = s.match(/^(?:gives?|grants?)\s+(?:you|the player)\s+(?:a|an|the)\s+([\w -]+)/) ??
    s.match(/^(?:you|the player)\s+(?:gets?|collects?|receives?|picks? up|finds?)\s+(?:a|an|the)\s+([\w -]+)/);
  if (m && !/^(?:point|coin|score)/.test(m[1])) {
    const v = varOf(m[1].trim(), 'inventory');
    return { action: { kind: 'add-var', variable: v.name, value: 1 }, variables: vars };
  }
  m = s.match(/^(?:you|the player)\s+(?:loses?|drops?)\s+(?:a|an|the|one)\s+([\w -]+)/);
  if (m) { const v = varOf(m[1].trim(), 'inventory'); return { action: { kind: 'add-var', variable: v.name, value: -1 }, variables: vars }; }
  // state variables — "the door is locked now", "score resets to 0"
  m = s.match(/^(?:the\s+)?(\w[\w -]{0,24}?)\s+(?:resets?|is set to|go(?:es)? to|becomes?|is now|equals?)\s+(-?\d+(?:\.\d+)?|true|false|on|off|zero|one|two|three|four|five|ten)\b/);
  if (m && !/^(?:light|lamp|door|gate|lever|button|switch|coin|key|gem|torch|fan|wheel|ball|sign)$/.test(m[1])) {
    const n = num(m[2]);
    const value = n !== undefined ? n : /^(true|on)$/.test(m[2]) ? true : /^(false|off)$/.test(m[2]) ? false : m[2];
    varOf(m[1], typeof value === 'boolean' ? 'flag' : 'number', value === true ? false : typeof value === 'number' ? 0 : value);
    return { action: { kind: 'set-var', variable: m[1], value }, variables: vars };
  }
  // named subject + verb — "the lights go red", "the door opens",
  // "the gate slides open", "a coin spawns"
  m = s.match(/^(?:the\s+|a\s+|an\s+|your\s+)?([\w -]{0,30}?)\s+(opens?|unlocks?|closes?|locks?|shuts?|turns?|go(?:es)?|becomes?|changes? to|glows?|moves?|slides?|rotates?|spins?|turns? on|turns? off|disappears?|vanishes?|hides?|appears?|shows? up|reveals?|lights? up|illuminates?|speaks?|says?|plays?|rings?|chimes?|spawns?|summons?|rises?|raises?|sinks?|lowers?|falls?|drops?|grows?|shrinks?|animates?|dances?|floats?|flies|burns?|explodes?|dies|stops?|starts?|resets?|ends?|finishes|wins?|loses?|breaks?|blinks?|flashes?)\s*(.*)$/);
  if (m) {
    const target = cleanTarget(m[1]) ?? selfTarget;
    const verb = m[2];
    const tail = m[3].trim();
    if (/^opens?|unlocks?$/.test(verb)) return { action: { kind: 'open', target }, variables: vars };
    if (/^closes?|locks?|shuts?$/.test(verb)) return { action: { kind: 'close', target }, variables: vars };
    if (/^disappears?|vanishes?|hides?|dies|explodes?$/.test(verb)) return { action: { kind: 'hide', target }, variables: vars };
    if (/^appears?|shows? up|reveals?$/.test(verb)) return { action: { kind: 'show', target }, variables: vars };
    if (/^turns? on|lights? up|illuminates?$/.test(verb)) return { action: { kind: 'show', target }, variables: vars };
    if (/^turns? off$/.test(verb)) return { action: { kind: 'hide', target }, variables: vars };
    if (/^says?|speaks?$/.test(verb)) return { action: { kind: 'speak', target, text: tail.replace(/^["'“]|["'”]$/g, '') || '…' }, variables: vars };
    if (/^plays?|rings?|chimes?$/.test(verb)) return { action: { kind: 'sound', target, text: tail || undefined }, variables: vars };
    if (/^spawns?|summons?$/.test(verb)) return { action: { kind: 'spawn', target: cleanTarget(tail) ?? target }, variables: vars };
    if (/^(?:turns?|go(?:es)?|becomes?|changes? to|glows?|burns?)$/.test(verb)) {
      if (/^(?:on|off)$/.test(tail)) return { action: { kind: tail === 'on' ? 'show' : 'hide', target }, variables: vars };
      return { action: { kind: 'material', target, material: tail || 'changed' }, variables: vars };
    }
    if (/^(?:moves?|slides?|rises?|raises?|sinks?|lowers?|floats?|flies|grows?|shrinks?|bounces?)$/.test(verb)) {
      const dir = tail.match(/^(?:up|down|left|right|forward|back(?:ward)?|away|higher|upward)/)?.[0]
        ?? s.match(/\b(up|down|left|right|forward|back|away|higher)\b/)?.[1];
      const dist = num(s.match(/(\d+(?:\.\d+)?)\s*(?:m|meters?|metres?|units?)/)?.[1]) ?? 1;
      const d: [number, number, number] =
        /up|higher|rise|raise|float|fl/.test(`${verb} ${dir}`) ? [0, dist, 0]
        : /down|sink|lower|fall/.test(`${verb} ${dir}`) ? [0, -dist, 0]
        : dir === 'left' ? [-dist, 0, 0] : dir === 'right' ? [dist, 0, 0]
        : dir === 'back' ? [0, 0, -dist] : [0, 0, dist];
      return { action: { kind: 'move', target, delta: d }, variables: vars };
    }
    if (/^(?:rotates?|spins?)$/.test(verb)) {
      const deg = num(tail.match(/(\d+(?:\.\d+)?)\s*(?:degrees|°)/)?.[1]) ?? 90;
      return { action: { kind: 'rotate', target, degrees: deg }, variables: vars };
    }
    if (/^stops?|ends?|finishes|wins?|loses?|breaks?$/.test(verb)) {
      varOf('playing', 'flag', true);
      return { action: { kind: 'set-var', variable: 'playing', value: false }, variables: vars };
    }
    if (/^resets?$/.test(verb)) return { action: { kind: 'set-var', variable: 'score', value: 0 }, variables: [varOf('score', 'score')] };
    return { action: { kind: 'animate', target }, variables: vars };
  }
  // pronoun-led verbs — "opens", "glows red", "spins"
  if (ACTION_VERBS.test(s)) {
    const v = s.match(/^(\w+)/)![1];
    if (/^opens?|unlocks?$/.test(v)) return { action: { kind: 'open', target: selfTarget }, variables: vars };
    if (/^closes?|locks?|shuts?$/.test(v)) return { action: { kind: 'close', target: selfTarget }, variables: vars };
    if (/^disappears?|vanishes?|hides?|dies|explodes?$/.test(v)) return { action: { kind: 'hide', target: selfTarget }, variables: vars };
    if (/^appears?|shows?|reveals?$/.test(v)) return { action: { kind: 'show', target: selfTarget }, variables: vars };
    if (/^rotates?|spins?$/.test(v)) return { action: { kind: 'rotate', target: selfTarget, degrees: num(s.match(/(\d+(?:\.\d+)?)\s*(?:degrees|°)/)?.[1]) ?? 90 }, variables: vars };
    if (/^moves?|rises?|floats?$/.test(v)) return { action: { kind: 'move', target: selfTarget, delta: [0, 1, 0] }, variables: vars };
    if (/^says?|speaks?$/.test(v)) return { action: { kind: 'speak', target: selfTarget, text: s.replace(/^\w+\s+/, '') }, variables: vars };
    if (/^(?:turns?|go(?:es)?|becomes?|changes?|glows?)$/.test(v)) {
      const tail = s.replace(/^\w+\s+/, '').replace(/^to\s+/, '');
      if (/^(?:on|off)$/.test(tail)) return { action: { kind: tail === 'on' ? 'show' : 'hide', target: selfTarget }, variables: vars };
      return { action: { kind: 'material', target: selfTarget, material: tail || 'changed' }, variables: vars };
    }
    return { action: { kind: 'animate', target: selfTarget }, variables: vars };
  }
  return null;
}

export interface ParsedPlay {
  behavior: Omit<Behavior, 'id'>;
  variables: PlayVariable[];
  /** a noun the sentence itself declares — "a coin that…" */
  declares?: { name: string; descriptors: string[] };
  /** a named scene the sentence declares — "a scene called dusk" */
  scene?: string;
}

/** one clause → a behavior sentence, or null. Handles:
    "when you touch the door it opens"          (trigger → action)
    "it opens when you touch it"                (action ← trigger)
    "a coin that gives you a point when you walk over it"  (declared noun)
    "when the timer hits zero the lights go red"
    "every 10 seconds the lights blink"         (cadence)
    "after 30 seconds the door locks"           (countdown)
    "a scene called the deep forest"            (named scene)         */
export function playFromText(t: string): ParsedPlay | null {
  const s = t.trim();
  if (!s || s.length > 220) return null;

  // named scene — declared, not switched (scenes are future scope)
  const sceneM = s.match(/\b(?:a|an|the|new|another)\s+(?:scene|stage|level)\s+called\s+["']?([\w -]{2,30})["']?\s*$/)
    ?? s.match(/\b(?:call|name)\s+(?:this|the)\s+(?:scene|stage|level)\s+["']?([\w -]{2,30})["']?\s*$/);
  if (sceneM) {
    return {
      scene: sceneM[1].trim(),
      variables: [],
      behavior: { text: s, trigger: { kind: 'start' }, actions: [] },
    };
  }

  // cadence / countdown timers — "every 10 seconds…" / "after 30 s…"
  let m = s.match(/^(?:every|each)\s+(\d+)\s*seconds?\s*(?:,?\s*)(.*)$/i)
       ?? s.match(/^(?:after|in)\s+(\d+)\s*seconds?\s*(?:,?\s*)(.*)$/i);
  if (m) {
    const seg = actionFromText(m[2]);
    if (!seg) return null;
    return {
      variables: seg.variables,
      behavior: { text: s, trigger: { kind: 'timer', seconds: +m[1] }, actions: [seg.action] },
    };
  }
  const timerNoun = s.match(/^a\s+(\d+)[ -]?seconds?\s+timer\s+that\s+(.+?)\s+when\s+(.+)$/i);

  // "when <trigger> <action>" — the clauses() splitter already ate
  // any comma, so the boundary is found by the trigger parser's rest.
  const when = s.match(/^when(?:ever)?\s+(.+)$/i) ?? s.match(/^as soon as\s+(.+)$/i);
  if (when) {
    const tr = triggerFromText(when[1]);
    if (tr) {
      if (tr.rest.trim()) {
        const segs = tr.rest.split(/\s+and\s+(?=(?:the|a|an|it|you|everything|all|score|your)\b)/);
        const actions: PlayAction[] = [];
        const variables: PlayVariable[] = [];
        for (const x of segs) {
          const a = actionFromText(x, tr.trigger.target);
          if (a) { actions.push(a.action); variables.push(...a.variables); }
        }
        if (actions.length) return { variables, behavior: { text: s, trigger: tr.trigger, actions } };
      }
      // a bare trigger clause — lands as a pending rule; a following
      // action-only clause ("it opens") merges into it
      return { variables: [], behavior: { text: s, trigger: tr.trigger, actions: [] } };
    }
  }

  // declared-noun form — "a coin that gives you a point when you walk
  // over it" / "a door that opens when you touch it" / "a 10 second
  // timer that turns the lights red when it hits zero". Needs BOTH
  // halves around 'when': a bare "a machine that launches a ball" is
  // a creation ask, not a rule.
  if (timerNoun) {
    const a = actionFromText(timerNoun[2], 'timer');
    return {
      declares: { name: 'timer', descriptors: [`${timerNoun[1]} second`] },
      variables: a?.variables ?? [],
      behavior: { text: s, trigger: { kind: 'timer', seconds: +timerNoun[1] }, actions: a ? [a.action] : [] },
    };
  }
  const noun = s.match(/^a[n]?\s+([\w -]{2,30}?)\s+that\s+(.+?)\s+when\s+(.+)$/i);
  if (noun) {
    const name = noun[1].trim();
    const tr = triggerFromText(noun[3]);
    const a = actionFromText(noun[2], name);
    if (a || tr) {
      const trigger: PlayTrigger = tr?.trigger.kind === 'zone' || tr?.trigger.kind === 'touch'
        ? { ...tr!.trigger, target: tr!.trigger.target ?? name }   // "walk over it" — 'it' is the noun
        : tr?.trigger ?? { kind: 'touch', target: name };
      return {
        declares: { name, descriptors: [] },
        variables: a?.variables ?? [],
        behavior: { text: s, trigger, actions: a ? [a.action] : [] },
      };
    }
  }

  // "<action> when <trigger>" — "the door opens when you touch it"
  const rev = s.match(/^(.+?)\s+when(?:ever)?\s+(.+)$/i);
  if (rev) {
    const tr = triggerFromText(rev[2]);
    const a = tr && actionFromText(rev[1], tr?.trigger.target);
    if (tr && a) {
      tr.trigger.target ??= a.action.target;   // "touch it" — it is the actor
      return { variables: a.variables, behavior: { text: s, trigger: tr.trigger, actions: [a.action] } };
    }
  }
  return null;
}

/** an action-only fragment ("it opens", "the lights go red") — merges
    into a pending behavior whose trigger clause already landed. */
export function actionOnlyFromText(t: string, selfTarget?: string): { action: PlayAction; variables: PlayVariable[] } | null {
  const s = t.trim();
  if (!s || /^when\b/i.test(s) || s.length > 120) return null;
  if (!/^(?:it|the|that|this|you|a|an|everything|all|score|lights?|doors?)\b/i.test(s)) return null;
  return actionFromText(s, selfTarget);
}

// ── the runtime — pure; the world is never an argument ──────

export type PlayVars = Record<string, number | string | boolean>;

export interface PlayEvent {
  kind: 'touch' | 'zone' | 'tick' | 'start' | 'variable';
  /** entity name for touch/zone events */
  target?: string;
  /** tick — elapsed seconds since play began */
  time?: number;
}

export function initialPlayVars(spec: PlaySpec): PlayVars {
  const vars: PlayVars = {};
  for (const v of spec.variables) vars[v.name] = v.initial;
  return vars;
}

const condMet = (c: PlayCondition, vars: PlayVars): boolean => {
  const a = vars[c.variable] ?? 0;
  const b = c.value;
  switch (c.op) {
    case '>=': return a >= b; case '<=': return a <= b;
    case '>': return a > b; case '<': return a < b;
    case '==': return a === b; case '!=': return a !== b;
  }
};

const sameTarget = (a: string | undefined, b: string | undefined): boolean => {
  if (!a || !b) return !a || !b;
  const n = (x: string) => x.toLowerCase().replace(/^(?:the|a|an|that|this)\s+/, '');
  return n(a) === n(b) || n(a).includes(n(b)) || n(b).includes(n(a));
};

/** one play event → fired behaviors + the NEXT variable state.
    Pure and deterministic: same spec + vars + event = same result.
    Actions like 'open the door' are REPORTED for the presentation
    layer to animate — they are never applied to canonical state. */
export function stepPlay(
  spec: PlaySpec,
  vars: PlayVars,
  ev: PlayEvent,
  firedTimers: ReadonlySet<string> = new Set(),
): { vars: PlayVars; fired: { behavior: Behavior; actions: PlayAction[] }[] } {
  const next: PlayVars = { ...vars };
  const fired: { behavior: Behavior; actions: PlayAction[] }[] = [];
  for (const b of spec.behaviors) {
    const t = b.trigger;
    const hits =
      ev.kind === 'touch' && t.kind === 'touch' && sameTarget(t.target, ev.target) ? true
      : ev.kind === 'zone' && t.kind === 'zone' && sameTarget(t.target, ev.target) ? true
      : ev.kind === 'start' && t.kind === 'start' ? true
      : ev.kind === 'variable' && t.kind === 'variable' && t.condition ? condMet(t.condition, next)
      : ev.kind === 'tick' && t.kind === 'timer' && t.seconds !== undefined
        && (ev.time ?? 0) >= t.seconds && !firedTimers.has(b.id);
    if (!hits) continue;
    if (b.conditions?.length && !b.conditions.every((c) => condMet(c, next))) continue;
    if (!b.actions.length) continue;
    fired.push({ behavior: b, actions: b.actions });
    for (const a of b.actions) {
      if (a.kind === 'add-var' && a.variable) {
        const cur = next[a.variable];
        next[a.variable] = (typeof cur === 'number' ? cur : 0) + (typeof a.value === 'number' ? a.value : 1);
      } else if (a.kind === 'set-var' && a.variable) {
        next[a.variable] = a.value ?? true;
      }
    }
  }
  return { vars: next, fired };
}

/** a one-line readback — "touch door → open" */
export function describeBehavior(b: Behavior): string {
  const t = b.trigger;
  const trig = t.kind === 'touch' ? `touch ${t.target ?? 'it'}`
    : t.kind === 'zone' ? `walk into ${t.target ?? 'the zone'}`
    : t.kind === 'timer' ? (t.seconds ? `after ${t.seconds}s` : 'timer hits zero')
    : t.kind === 'variable' ? `${t.variable} ${t.condition?.op ?? '='} ${t.condition?.value ?? ''}`
    : 'start';
  const acts = b.actions.map((a) =>
    a.kind === 'add-var' ? `+${a.value ?? 1} ${a.variable}`
    : a.kind === 'set-var' ? `${a.variable} = ${a.value}`
    : a.kind === 'speak' ? `say "${a.text}"`
    : a.kind === 'material' ? `${a.target ?? 'it'} → ${a.material}`
    : `${a.kind}${a.target ? ` ${a.target}` : ''}`);
  return `${trig} → ${acts.join(' + ') || '(no action yet)'}`;
}
