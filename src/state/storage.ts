// ─────────────────────────────────────────────────────────────
// STORAGE ADAPTER — one interface for project persistence.
// Today: the existing localStorage project store (projects.ts) +
// an IndexedDB cache for binary thumbnails (too big for the sync
// store). A cloud adapter can implement this interface later —
// nothing else in the app should know where bytes live.
// ─────────────────────────────────────────────────────────────

import * as Projects from './projects';
import type { History } from '../core/history';
import type { WorldState } from '../core/types';

export interface StoredProject {
  id: string;
  name: string;
  mode: string;
  updatedAt: number;
  frame?: string;
  project: Projects.SavedProject;
}

export interface StorageAdapter {
  kind: 'local';
  list(): StoredProject[];
  get(id: string): StoredProject | null;
  save(name: string | undefined, history: History, world: WorldState): StoredProject | null;
  remove(id: string): void;
}

export const localAdapter: StorageAdapter = {
  kind: 'local',
  list: () => Projects.listProjects().map((p) => ({ id: p.id, name: p.name, mode: p.mode, updatedAt: p.updatedAt, frame: p.frame, project: p })),
  get: (id) => {
    const p = Projects.listProjects().find((x) => x.id === id);
    return p ? { id: p.id, name: p.name, mode: p.mode, updatedAt: p.updatedAt, frame: p.frame, project: p } : null;
  },
  save: (name, history, world) => {
    const p = Projects.saveProject(name, history, world);
    return p ? { id: p.id, name: p.name, mode: p.mode, updatedAt: p.updatedAt, frame: p.frame, project: p } : null;
  },
  remove: (id) => Projects.deleteProject(id),
};

export function adapter(): StorageAdapter { return localAdapter; }

// ── thumbnail cache — IndexedDB, binary, best-effort ─────────
// The sync localStorage store stays for canonical world data; PNG
// thumbnails are presentation artifacts and live here instead.

const DB = 'imagine-thumbs', STORE = 'thumbs';

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
}

export async function putThumb(projectId: string, dataUrl: string): Promise<boolean> {
  try {
    const db = await open();
    await new Promise<void>((res, rej) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(dataUrl, projectId);
      tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error);
    });
    db.close(); return true;
  } catch { return false; }
}

export async function getThumb(projectId: string): Promise<string | null> {
  try {
    const db = await open();
    const out = await new Promise<string | null>((res, rej) => {
      const req = db.transaction(STORE).objectStore(STORE).get(projectId);
      req.onsuccess = () => res(req.result ?? null); req.onerror = () => rej(req.error);
    });
    db.close(); return out;
  } catch { return null; }
}
