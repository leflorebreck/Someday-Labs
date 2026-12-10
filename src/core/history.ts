// ─────────────────────────────────────────────────────────────
// HISTORY — version graph with branching.
// Every meaningful change creates a VersionNode. Worlds are
// immutable snapshots; branches fork from any node.
// Persisted to localStorage so a world survives reload.
// ─────────────────────────────────────────────────────────────

import type { WorldState } from './types';
import { worldLabel, cloneWorld } from './world';

export interface VersionNode {
  id: string;
  parentId: string | null;
  branch: string;              // branch id; nodes sharing it form a timeline
  index: number;               // position within its branch
  label: string;               // "added bar", "changed lighting"
  utterance: string;           // what the user said
  world: WorldState;
  frame?: string;              // dataURL or remote URL of last rendered frame
  frameKind?: 'sketch' | 'final';
  saved?: boolean;
  createdAt: number;
  /** the operation this commit performed (Master Directive §4.F);
      absent on nodes written before the operations contract —
      old nodes still load. `author` names the participant whose
      edit it was when it isn't the local user — attribution rides
      the node, so it survives undo, rewind and branching. */
  operation?: { kind: string; revision: number; source: 'sentence' | 'gesture' | 'system'; author?: string };
}

export interface History {
  nodes: Map<string, VersionNode>;
  headId: string | null;
  counter: number;
}

let nid = 0;
const vid = () => `v${++nid}_${Date.now().toString(36)}`;

export function emptyHistory(): History {
  return { nodes: new Map(), headId: null, counter: 0 };
}

export function head(h: History): VersionNode | null {
  return h.headId ? h.nodes.get(h.headId) ?? null : null;
}

// Create a new version on the current branch (or a fresh branch).
export function commit(
  h: History,
  world: WorldState,
  utterance: string,
  label?: string,
  opts: { branch?: string; forkFromId?: string; operation?: VersionNode['operation'] } = {},
): VersionNode {
  const parent = opts.forkFromId ? h.nodes.get(opts.forkFromId) ?? null : head(h);
  const hasFuture = parent && [...h.nodes.values()].some((n) => n.parentId === parent.id && n.branch === parent.branch);
  const branch = opts.branch ?? (hasFuture ? `${parent.branch}·${h.counter}` : parent?.branch) ?? 'main';
  const siblings = [...h.nodes.values()].filter((n) => n.branch === branch);
  const node: VersionNode = {
    id: vid(),
    parentId: parent?.id ?? null,
    branch,
    index: siblings.length,
    label: label ?? worldLabel(world),
    utterance,
    world: cloneWorld(world),
    createdAt: Date.now(),
    ...(opts.operation ? { operation: opts.operation } : {}),
  };
  h.nodes.set(node.id, node);
  h.headId = node.id;
  h.counter++;
  return node;
}

// Linear timeline of the head's branch.
export function timeline(h: History): VersionNode[] {
  const hd = head(h);
  if (!hd) return [];
  return [...h.nodes.values()].filter((n) => n.branch === hd.branch).sort((a, b) => a.index - b.index);
}

// All branches, each with its nodes.
export function branches(h: History): Map<string, VersionNode[]> {
  const m = new Map<string, VersionNode[]>();
  for (const n of h.nodes.values()) {
    const arr = m.get(n.branch) ?? [];
    arr.push(n);
    m.set(n.branch, arr);
  }
  for (const arr of m.values()) arr.sort((a, b) => a.index - b.index);
  return m;
}

export function rewind(h: History, steps: number): VersionNode | null {
  let n = head(h);
  for (let i = 0; i < steps && n?.parentId; i++) n = h.nodes.get(n.parentId) ?? null;
  if (n) h.headId = n.id;
  return n;
}

export function fork(h: History, fromId?: string): string {
  const from = fromId ? h.nodes.get(fromId) ?? head(h) : head(h);
  return `${from?.branch ?? 'main'}·${h.counter}`;
}

export function attachFrame(h: History, nodeId: string, frame: string, kind: 'sketch' | 'final' = 'final') {
  const n = h.nodes.get(nodeId);
  if (n && !frame.startsWith('blob:')) { n.frame = frame; n.frameKind = kind; }
}

export function markSaved(h: History, nodeId?: string) {
  const n = nodeId ? h.nodes.get(nodeId) : head(h);
  if (n) n.saved = true;
}

// ── persistence ────────────────────────────────────────────
const KEY = 'imagine.history.v1';

export function persist(h: History) {
  try {
    const nodes = [...h.nodes.values()].map((n) => ({ ...n }));
    localStorage.setItem(KEY, JSON.stringify({ nodes, headId: h.headId, counter: h.counter }));
    return true;
  } catch { /* storage full — skip frame data and retry */
    try {
      const nodes = [...h.nodes.values()].map((n) => ({ ...n, frame: undefined }));
      localStorage.setItem(KEY, JSON.stringify({ nodes, headId: h.headId, counter: h.counter }));
      return true;
    } catch { /* give up quietly */ return false; }
  }
}

// The sync payload — same shape persist() writes, minus the key.
export function serialize(h: History) {
  return { nodes: [...h.nodes.values()].map((n) => ({ ...n })), headId: h.headId, counter: h.counter };
}

export function deserialize(data: { nodes: VersionNode[]; headId: string | null; counter: number }): History {
  return {
    nodes: new Map(data.nodes.map((n) => [n.id, { ...n, world: cloneWorld(n.world), frame: n.frame?.startsWith('blob:') ? undefined : n.frame }])),
    headId: data.headId,
    counter: data.counter,
  };
}

export function restore(): History | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    const h: History = { nodes: new Map(data.nodes.map((n: VersionNode) => [n.id, { ...n, world: cloneWorld(n.world), frame: n.frame?.startsWith('blob:') ? undefined : n.frame, frameKind: n.frameKind ?? (n.frame?.startsWith('data:') ? 'sketch' : 'final') }])), headId: data.headId, counter: data.counter };
    return h.nodes.size ? h : null;
  } catch { return null; }
}
