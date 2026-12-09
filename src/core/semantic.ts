// ─────────────────────────────────────────────────────────────
// SEMANTIC INTERPRETATION ADAPTER
//
// A replaceable layer between raw utterances and intents.
// The rule-based interpret() remains the always-available
// baseline. An LLM adapter can be plugged in by exposing a
// server-side proxy endpoint — no keys ever reach the client.
//
// Configuration (optional):
//   VITE_IMAGINE_LLM_ENDPOINT — URL of a proxy that accepts
//     POST { text, context } and returns { intents: Intent[],
//     caption?, correction? } in the schema below.
//   The proxy owns the model + credentials. If unset or failing,
//   everything silently uses the rule interpreter.
// ─────────────────────────────────────────────────────────────

import type { Interpretation, Intent, Mode, WorldState } from './types';
import { interpret } from './interpreter';
import { parseAssembly, validForm } from './assembly';

export interface InterpContext {
  mode: Mode;
  hasSubject: boolean;
  world?: WorldState;
  recent?: string[];    // last few utterances, for referent resolution
}

export interface SemanticAdapter {
  id: string;
  /** full, possibly-async interpretation; may throw → caller falls back */
  interpret(text: string, ctx: InterpContext): Promise<Interpretation>;
  /** is this adapter usable right now? */
  available(): Promise<boolean>;
}

// ── rule baseline ───────────────────────────────────────────
export const ruleAdapter: SemanticAdapter = {
  id: 'rules',
  async interpret(text, ctx) { return interpret(text, ctx); },
  async available() { return true; },
};

// ── schema validation for model output ──────────────────────
const INTENT_TYPES = new Set([
  'imagine','describe','set-location','set-time','set-weather','set-atmosphere',
  'set-interior','set-era','add-object','remove-object','add-character','add-people',
  'set-lighting','set-scale','set-shot','zoom','restyle','replace','narrate',
  'scenario','move-object','focus','modify-entity','set-representation','undo','redo','rewind','alternate','explain',
  'clarify','choose','combine','compare','add-component','set-color','use-material','invite','rehearse',
  'materialize','develop-query','run-action','decide','save','load','clear',
  'set-perspective','rename-branch','delete-branch',
]);

function validIntent(value: unknown): value is Intent {
  if (!value || typeof value !== 'object') return false;
  const i = value as Record<string, unknown>;
  if (typeof i.type !== 'string' || !INTENT_TYPES.has(i.type)) return false;
  const text = (k: string) => typeof i[k] === 'string' && (i[k] as string).trim().length > 0;
  const strings = (v: unknown) => Array.isArray(v) && v.every((s) => typeof s === 'string');
  const oneOf = (k: string, choices: unknown[]) => choices.includes(i[k]);
  const optional = (k: string) => i[k] === undefined || text(k);
  const entity = (v: unknown) => {
    if (!v || typeof v !== 'object') return false;
    const e = v as Record<string, unknown>;
    return typeof e.name === 'string' && !!e.name.trim() && typeof e.kind === 'string' && strings(e.descriptors)
      && ['material', 'location', 'parent', 'role', 'origin'].every((k) => e[k] === undefined || typeof e[k] === 'string')
      && (e.form === undefined || validForm(e.form));
  };
  switch (i.type) {
    case 'imagine': return text('subject') && oneOf('kind', [null, 'place', 'business', 'object', 'character', 'scene', 'concept']) && (i.mode === undefined || oneOf('mode', ['open', 'idea', 'business', 'story', 'future']));
    case 'describe': return strings(i.descriptors);
    case 'set-location': return text('location');
    case 'set-time': return oneOf('timeOfDay', ['dawn', 'morning', 'midday', 'afternoon', 'golden-hour', 'dusk', 'evening', 'night']);
    case 'set-weather': return oneOf('weather', ['clear', 'rain', 'snow', 'fog', 'storm', 'overcast']);
    case 'set-atmosphere': return text('atmosphere');
    case 'set-interior': return typeof i.interior === 'boolean';
    case 'set-era': return text('era');
    case 'add-object': return entity(i.object);
    case 'add-character': return entity(i.character);
    case 'add-people': return optional('activity') && (i.density === undefined || oneOf('density', ['few', 'some', 'crowded']));
    case 'set-lighting': return text('lighting');
    case 'set-scale': return oneOf('scale', ['smaller', 'larger', 'intimate', 'grand']);
    case 'set-shot': return oneOf('shot', ['wide', 'establishing', 'medium', 'close', 'detail', 'aerial', 'interior', 'exterior', 'back', 'side']) && (i.zoom === undefined || typeof i.zoom === 'number' && i.zoom >= 0 && i.zoom <= 1);
    case 'set-perspective': return oneOf('perspective', ['observer', 'owner', 'customer', 'architect', 'character', 'investor', 'employee', 'future-self']);
    case 'rename-branch': return text('name');
    case 'delete-branch': return true;
    case 'zoom': return oneOf('direction', ['in', 'out']);
    case 'restyle': return text('style');
    case 'replace': return text('what') && text('withWhat');
    case 'narrate': return text('text');
    case 'scenario': return ['horizon', 'assumption', 'facet'].every(optional) && (i.newBranch === undefined || typeof i.newBranch === 'boolean');
    case 'move-object': return text('match') && text('to');
    case 'modify-entity': return text('match') && text('attribute');
    case 'set-color': return text('match') && text('color');
    case 'use-material': return text('material') && oneOf('scope', ['all', 'accents']);
    case 'focus': case 'remove-object': case 'run-action': return text('match');
    case 'set-representation': return oneOf('kind', ['scene', 'object', 'diagram', 'brand', 'character', 'concept']) && optional('facet');
    case 'rewind': return Number.isInteger(i.steps) && Number(i.steps) >= 0 && optional('toLabel');
    case 'alternate': return Number.isInteger(i.count) && Number(i.count) >= 1 && Number(i.count) <= 4 && (i.directions === undefined || strings(i.directions));
    case 'choose': return Number.isInteger(i.index) && Number(i.index) >= 0 && Number(i.index) < 4;
    case 'combine': return Array.isArray(i.indices) && i.indices.length >= 2 && i.indices.every((n) => Number.isInteger(n) && n >= 0 && n < 4);
    case 'add-component': return text('name') && strings(i.descriptors) && optional('material');
    case 'invite': return text('name') && oneOf('role', ['owner', 'collaborator', 'viewer']);
    case 'rehearse': return text('scenario');
    case 'materialize': return optional('focus');
    case 'develop-query': return oneOf('query', ['plan', 'next', 'blocked', 'missing', 'fastest', 'cheapest']) && optional('focus');
    case 'decide': return text('value');
    case 'explain': return optional('about');
    case 'clarify': return text('question');
    case 'save': case 'load': return optional('name');
    default: return true;
  }
}

export function validateInterpretation(raw: unknown): Interpretation | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (!Array.isArray(o.intents)) return null;
  if (o.intents.some((i) => i && typeof i === 'object' && INTENT_TYPES.has(i.type) && !validIntent(i))) return null;
  const intents = (o.intents as unknown[]).filter(
    validIntent,
  );
  return {
    intents,
    caption: typeof o.caption === 'string' ? o.caption : undefined,
    correction: o.correction === true,
    scope: Array.isArray(o.scope) ? o.scope.filter((s): s is string => typeof s === 'string') : undefined,
  };
}

// ── LLM adapter (optional; off unless configured) ───────────
const TIMEOUT_MS = 6000;

export function makeLLMAdapter(endpoint: string): SemanticAdapter {
  let alive = true;
  return {
    id: 'llm',
    async available() { return alive && !!endpoint; },
    async interpret(text, ctx) {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          signal: ctl.signal,
          body: JSON.stringify({
            text,
            context: {
              mode: ctx.mode,
              world: ctx.world,
              recent: ctx.recent?.slice(-5),
            },
          }),
        });
        if (!res.ok) throw new Error(`llm ${res.status}`);
        const parsed = validateInterpretation(await res.json());
        if (!parsed || !parsed.intents.length) throw new Error('invalid model output');
        return parsed;
      } catch (e) {
        // one failure shouldn't poison the session for transient errors,
        // but a dead endpoint should stop being queried
        if ((e as Error).name !== 'AbortError' && String(e).includes('fetch')) alive = false;
        throw e;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

// ── resolution: choose best available, fall back on error ───
const endpoint = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_IMAGINE_LLM_ENDPOINT;
const chain: SemanticAdapter[] = [
  ...(endpoint ? [makeLLMAdapter(endpoint)] : []),
  ruleAdapter,
];

let primaryIndex = 0;

/** Interpret with fallback: adapter chain, rules always last. */
export async function semanticInterpret(text: string, ctx: InterpContext): Promise<Interpretation> {
  for (let i = primaryIndex; i < chain.length; i++) {
    try {
      const result = await chain[i].interpret(text, ctx);
      const opening = result.intents.find((intent) => intent.type === 'imagine');
      // a space ask (room/building/world draft) is never a product —
      // the component-assembly lane must not rewrite its kind or the
      // world flips to the object channel and the room never shows
      const isSpace = !!(opening as { space?: unknown } | undefined)?.space;
      if (!isSpace && opening?.type === 'imagine' && (opening.kind === 'object' || /\b(?:product|brand|design|create)\b/i.test(text))) {
        try {
          const res = await fetch('/api/imagine/assemble', { method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ idea: text }), signal: AbortSignal.timeout(95000) });
          const components = res.ok ? parseAssembly(await res.json()) : null;
          if (components) {
            opening.kind = 'object';
            result.intents = [opening, ...components.map((object): Intent => ({ type: 'add-object', object }))];
            result.caption = `${opening.subject} — inferred concept, proportions are editable`;
          } else {
            // even degraded, a product idea is a thing — keep it on the
            // spatial channel so the user sees SOMETHING manipulable
            opening.kind = 'object';
            result.caption = `${opening.subject} — basic preview; product interpretation unavailable`;
          }
        } catch { result.caption = `${opening.subject} — basic preview; product interpretation unavailable`; }
      }
      return result;
    }
    catch { primaryIndex = Math.min(i + 1, chain.length - 1); }
  }
  return interpret(text, ctx); // unreachable in practice — rules never throw
}

export function activeInterpreterId() { return chain[primaryIndex].id; }
