// ─────────────────────────────────────────────────────────────
// PROJECTS — saved ideas as durable artifacts.
// A saved project bundles the world state, its version graph,
// frames, and assumptions — resumable, exportable, validated.
// Storage: localStorage (browser-scoped, no cloud sync claimed).
// ─────────────────────────────────────────────────────────────

import type { WorldState } from '../core/types';
import type { VersionNode, History } from '../core/history';
import * as H from '../core/history';
import { migrateWorld } from '../core/migrate';

export interface SavedProject {
  id: string;
  name: string;
  mode: WorldState['mode'];
  createdAt: number;
  updatedAt: number;
  /** the user's original concept (first utterance) */
  concept?: string;
  /** latest committed world */
  world: WorldState;
  /** current branch + head */
  branch: string;
  headId: string;
  /** the full version graph for resume */
  nodes: VersionNode[];
  /** assumptions (future scenarios) */
  assumptions: string[];
  /** best available frame */
  frame?: string;
}

const KEY = 'imagine.projects.v1';

function readAll(): SavedProject[] {
  try {
    const raw = localStorage.getItem(KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter(validateProject).map((p) => ({ ...p, world: migrateWorld(p.world),
      nodes: p.nodes.map((n) => ({ ...n, world: migrateWorld(n.world) })) })) : [];
  } catch { return []; }
}

function writeAll(p: SavedProject[]) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); return true; }
  catch {
    // storage pressure — drop frames and retry
    try { localStorage.setItem(KEY, JSON.stringify(p.map((x) => ({ ...x, frame: undefined, nodes: x.nodes.map((n) => ({ ...n, frame: undefined })) })))); return true; }
    catch { /* give up */ return false; }
  }
}

export function validateProject(p: unknown): p is SavedProject {
  if (!p || typeof p !== 'object') return false;
  const o = p as Record<string, unknown>;
  return typeof o.id === 'string' && typeof o.name === 'string' &&
    !!o.world && typeof o.world === 'object' && Array.isArray(o.nodes) &&
    typeof o.headId === 'string' && typeof o.branch === 'string';
}

export function listProjects(): SavedProject[] {
  return readAll().sort((a, b) => b.updatedAt - a.updatedAt);
}

export function saveProject(name: string | undefined, history: History, world: WorldState, checkpoint = false): SavedProject | null {
  const head = H.head(history);
  if (!head) return null;
  const all = readAll();
  if (checkpoint) {
    // Never replace unreadable records or drop other projects' frames to make room.
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]');
      if (!Array.isArray(raw) || raw.length !== all.length) return null;
      const existing = all.find(p => p.headId === head.id && (!name || p.name === name)
        && p.nodes.length === history.nodes.size && p.nodes.every(n => history.nodes.has(n.id))
        && JSON.stringify(p.world) === JSON.stringify(world));
      if (existing) return existing;
    } catch { return null; }
  }
  const first = [...history.nodes.values()].sort((a, b) => a.createdAt - b.createdAt)[0];
  const id = `p_${Date.now().toString(36)}`;
  const project: SavedProject = {
    id,
    name: name?.trim() || head.label || 'untitled',
    mode: world.mode,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    concept: first?.utterance,
    world: JSON.parse(JSON.stringify(world)),
    branch: head.branch,
    headId: head.id,
    nodes: [...history.nodes.values()].map((n) => ({ ...n })),
    assumptions: world.scenario?.assumptions ?? [],
    frame: head.frame,
  };
  all.push(project);
  if (checkpoint) {
    try {
      const data = JSON.stringify(all);
      localStorage.setItem(KEY, data);
      return localStorage.getItem(KEY) === data ? project : null;
    } catch { return null; }
  }
  return writeAll(all) ? project : null;
}

export function deleteProject(id: string) {
  writeAll(readAll().filter((p) => p.id !== id));
}

/** Rebuild a History from a saved project so work can resume. */
export function projectToHistory(p: SavedProject): History {
  return {
    nodes: new Map(p.nodes.map((n) => [n.id, { ...n, world: migrateWorld(n.world) }])),
    headId: p.headId,
    counter: p.nodes.length,
  };
}

// ── portable project file (.imagine.json) ────────────────────
// v2 carries the whole version graph so branches survive the
// trip; v1 files ({v:1, name, world}) still open — they resume
// as a single commit.

export interface ProjectFile {
  v: 2;
  name: string;
  world: WorldState;
  nodes: VersionNode[];
  headId: string;
  branch: string;
}

export function encodeProjectFile(name: string, world: WorldState, history: History): string {
  const head = H.head(history);
  const file: ProjectFile = {
    v: 2,
    name: name || head?.label || 'untitled',
    world: JSON.parse(JSON.stringify(world)),
    nodes: [...history.nodes.values()].map((n) => ({ ...n, world: JSON.parse(JSON.stringify(n.world)) })),
    headId: history.headId ?? '',
    branch: head?.branch ?? 'main',
  };
  return JSON.stringify(file, null, 2);
}

export interface ImportedProject { name: string; world: WorldState; history: History }

export function decodeProjectFile(text: string): ImportedProject | null {
  try {
    const o = JSON.parse(text);
    if (!o || typeof o !== 'object') return null;
    if (o.v === 2 && o.world && Array.isArray(o.nodes) && typeof o.headId === 'string') {
      const history: History = {
        nodes: new Map((o.nodes as VersionNode[]).map((n) => [n.id, { ...n, world: migrateWorld(n.world), frame: n.frame?.startsWith('blob:') ? undefined : n.frame }])),
        headId: o.headId,
        counter: o.nodes.length,
      };
      return { name: typeof o.name === 'string' ? o.name : 'imported', world: migrateWorld(o.world), history };
    }
    if ((o.v === 1 || o.v === undefined) && o.world && typeof o.world === 'object') {
      const world = migrateWorld(o.world);
      const history: History = { nodes: new Map(), headId: null, counter: 0 };
      H.commit(history, world, `imported — ${typeof o.name === 'string' ? o.name : 'world'}`, 'imported file');
      return { name: typeof o.name === 'string' ? o.name : 'imported', world, history };
    }
    return null;
  } catch { return null; }
}
