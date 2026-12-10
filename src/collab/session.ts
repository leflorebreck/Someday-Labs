// ─────────────────────────────────────────────────────────────
// COLLABORATION — shared imagination across people.
//
// Model: every participant's input is an event. Utterances are
// applied deterministically by every peer (same interpreter, same
// world ops), so a mutation one person makes becomes everyone's
// version history — not a description of it.
//
// Transport is a seam: BroadcastChannel between windows on this
// device, or a WebSocket through the LAN relay (scripts/relay.mts)
// when the link carries ?relay=ws://host:port — real network sync,
// plain ws, no auth. Nothing here fakes remote presence: a peer is
// only shown while it actually beats.
// ─────────────────────────────────────────────────────────────

import type { SharedOp } from './replication';

export interface PeerIdentity { id: string; name: string; color?: string; emblem?: string }

/** what a sync carries beyond the version graph: the shared op log
    (so a rejoiner catches up from the tail instead of desyncing),
    the hash it folded to (verification, not trust), and the locks
    currently held. */
export interface SyncPayload {
  history: unknown;
  headId: string | null;
  counter: number;
  ops?: SharedOp[];
  worldHash?: string;
  locks?: string[];
}

export type CollabMessage =
  | { type: 'hello'; peer: PeerIdentity }
  | { type: 'presence'; peer: PeerIdentity; viewing?: string; pos?: [number, number, number]; heading?: number; mode?: string }
  | { type: 'utterance'; peer: PeerIdentity; seq: number; text: string; parentId: string | null }
  | { type: 'ops'; peer: PeerIdentity; ops: unknown[]; label: string }
  | { type: 'op'; peer: PeerIdentity; op: SharedOp }
  | { type: 'lock'; peer: PeerIdentity; targets: string[]; on: boolean }
  | { type: 'sync'; peer: PeerIdentity; payload: SyncPayload }
  | { type: 'sync-request'; peer: PeerIdentity }
  | { type: 'leave'; peer: PeerIdentity };

export interface PresenceInfo { peer: PeerIdentity; viewing?: string; pos?: [number, number, number]; heading?: number; mode?: string; lastSeen: number }

interface Transport {
  post(msg: CollabMessage): void;
  onMessage(cb: (msg: CollabMessage) => void): void;
  close(): void;
}

// BroadcastChannel — real shared state between windows/tabs on
// this device. Honest scope: same browser, same origin.
class BroadcastTransport implements Transport {
  private ch: BroadcastChannel;
  constructor(spaceId: string) { this.ch = new BroadcastChannel(`imagine.space.${spaceId}`); }
  post(msg: CollabMessage) { this.ch.postMessage(msg); }
  onMessage(cb: (msg: CollabMessage) => void) { this.ch.onmessage = (e) => cb(e.data as CollabMessage); }
  close() { this.ch.close(); }
}

// WebSocket — real network sync through a LAN relay
// (scripts/relay.mts). Honest scope: the relay is plain ws on the
// local network — no TLS, no auth, no cloud. It reaches exactly the
// devices that can reach the relay.
class WSTransport implements Transport {
  private ws: WebSocket;
  private queue: CollabMessage[] = [];
  constructor(relay: string, spaceId: string) {
    const sep = relay.includes('?') ? '&' : '?';
    this.ws = new WebSocket(`${relay}${sep}space=${encodeURIComponent(spaceId)}`);
    this.ws.onopen = () => { for (const m of this.queue) this.ws.send(JSON.stringify(m)); this.queue = []; };
  }
  post(msg: CollabMessage) {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
    else this.queue.push(msg);
  }
  onMessage(cb: (msg: CollabMessage) => void) {
    this.ws.onmessage = (e) => { try { cb(JSON.parse(e.data as string) as CollabMessage); } catch { /* junk stays junk */ } };
  }
  close() { this.ws.close(); }
}

/** the relay this page should sync through, if the link carried one */
export function relayUrl(): string | null {
  if (typeof location === 'undefined') return null;
  return new URLSearchParams(location.search).get('relay');
}

/** which transport a session in this page would actually use */
export function transportKind(): 'lan' | 'device' {
  return relayUrl() ? 'lan' : 'device';
}

export function collabSupported(): boolean {
  return typeof BroadcastChannel !== 'undefined';
}

const ID_KEY = 'imagine.identity';
const SPACE_KEY = 'imagine.space';

// Who you are persists (a name). Which presence you are persists
// PER TAB — the id survives a reload (op-log continuity: a rejoined
// peer keeps stamping under its own (client, seq) so its edits keep
// their sorted positions) but two windows of the same person get
// different ids so they don't echo-filter each other's words.
const PEER_KEY = 'imagine.peer.id';
export function identity(): PeerIdentity {
  let name = 'You', color: string | undefined, emblem: string | undefined;
  try {
    const raw = localStorage.getItem(ID_KEY);
    if (raw) { const o = JSON.parse(raw); name = o.name ?? 'You'; color = o.color; emblem = o.emblem; }
  } catch { /* fresh identity */ }
  let id: string | null = null;
  try { id = sessionStorage.getItem(PEER_KEY); } catch { /* no session storage — node */ }
  if (!id) {
    id = `p_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e5).toString(36)}`;
    try { sessionStorage.setItem(PEER_KEY, id); } catch { /* fine */ }
  }
  return { id, name, color, emblem };
}

export function rename(name: string): PeerIdentity {
  const me = identity();
  me.name = name.trim() || 'You';
  try { localStorage.setItem(ID_KEY, JSON.stringify(me)); } catch { /* fine */ }
  return me;
}

/** M6 — who you appear as: name, color, emblem. Persisted with the
    identity blob; peers read it off presence like the name. */
export function setPresence(profile: { name?: string; color?: string; emblem?: string }): PeerIdentity {
  const me = identity();
  if (profile.name !== undefined) me.name = profile.name.trim() || 'You';
  if (profile.color !== undefined) me.color = profile.color;
  if (profile.emblem !== undefined) me.emblem = profile.emblem;
  try { localStorage.setItem(ID_KEY, JSON.stringify(me)); } catch { /* fine */ }
  return me;
}

export function spaceId(): string | null {
  if (typeof location === 'undefined' || typeof localStorage === 'undefined') return null;
  const fromUrl = new URLSearchParams(location.search).get('space');
  if (fromUrl) { try { localStorage.setItem(SPACE_KEY, fromUrl); } catch { /* fine */ } return fromUrl; }
  try { return localStorage.getItem(SPACE_KEY); } catch { return null; }
}

export function ensureSpace(): string {
  const existing = spaceId();
  if (existing) return existing;
  const id = Math.random().toString(36).slice(2, 8);
  try { localStorage.setItem(SPACE_KEY, id); } catch { /* fine */ }
  return id;
}

// ── commons — spaces this device has joined ──────────────────
// Local memory only: a space lives while a peer keeps it open.
const SPACES_KEY = 'imagine.spaces';

export function knownSpaces(): { id: string; lastSeen: number }[] {
  try {
    const raw = localStorage.getItem(SPACES_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter((s) => s && typeof s.id === 'string') : [];
  } catch { return []; }
}

export function recordSpace(id: string) {
  try {
    const all = knownSpaces().filter((s) => s.id !== id);
    all.unshift({ id, lastSeen: Date.now() });
    localStorage.setItem(SPACES_KEY, JSON.stringify(all.slice(0, 12)));
  } catch { /* fine */ }
}

export function spaceUrl(id: string): string {
  if (typeof location === 'undefined') return `?space=${id}`;
  const u = new URL(location.href); u.search = `?space=${id}`;
  const relay = relayUrl();
  if (relay) u.search += `&relay=${encodeURIComponent(relay)}`;  // invite carries the transport
  return u.toString();
}

export interface SessionHandlers {
  onUtterance(text: string, who: PeerIdentity): void;
  onOps(ops: unknown[], label: string, who: PeerIdentity): void;
  onOp(op: SharedOp, who: PeerIdentity): void;
  onLock(targets: string[], on: boolean, who: PeerIdentity): void;
  onPresence(peers: PresenceInfo[]): void;
  onSyncRequest(target: PeerIdentity): void;
  onSync(payload: SyncPayload, from: PeerIdentity): void;
  onJoin(peer: PeerIdentity): void;
  onLeave(peer: PeerIdentity): void;
}

// A session is the live connection to one shared idea-space.
export class CollabSession {
  readonly me: PeerIdentity;
  readonly space: string;
  private transport: Transport;
  private peers = new Map<string, PresenceInfo>();
  private seq = 0;
  private hb: ReturnType<typeof setInterval>;
  private handlers: SessionHandlers;

  constructor(space: string, handlers: SessionHandlers, relay?: string) {
    this.me = identity();
    this.space = space;
    this.handlers = handlers;
    const url = relay ?? relayUrl();
    this.transport = url ? new WSTransport(url, space) : new BroadcastTransport(space);
    this.transport.onMessage((m) => this.receive(m));
    this.hb = setInterval(() => this.beat(), 4000);
    this.transport.post({ type: 'hello', peer: this.me });
    this.beat();
    recordSpace(space);
  }

  private viewingLabel?: string;
  private posState?: { pos: [number, number, number]; heading: number; mode: string };
  private lastPosBeat = 0;

  private beat(viewing?: string) {
    if (viewing !== undefined) this.viewingLabel = viewing;
    this.transport.post({ type: 'presence', peer: this.me, viewing: this.viewingLabel, ...this.posState });
  }

  setViewing(label?: string) { this.beat(label); }

  /** ephemeral avatar pose — presence, not canonical state. Peers
      render the marker where you last actually were; it drops with
      the same staleness window as presence itself (~12s). */
  setPresence(pos: [number, number, number], heading: number, mode: string) {
    this.posState = { pos, heading, mode };
    const now = Date.now();
    if (now - this.lastPosBeat > 900) { this.lastPosBeat = now; this.beat(); }
  }

  clearPresence() { this.posState = undefined; this.beat(); }

  say(text: string, parentId: string | null) {
    this.transport.post({ type: 'utterance', peer: this.me, seq: ++this.seq, text, parentId });
  }

  /** canonical ops replicate verbatim — peers apply the same op, not a re-parse */
  sendOps(ops: unknown[], label: string) {
    this.transport.post({ type: 'ops', peer: this.me, ops, label });
  }

  /** the stamped, resolved edit — deterministic identity, ordered
      fold on every peer. The op record IS the mutation; nothing
      here is a snapshot. */
  sendOp(op: SharedOp) {
    this.transport.post({ type: 'op', peer: this.me, op });
  }

  /** claim/release a selection or facet — advisory mutual
      exclusion, enforced at the source before an edit lands. */
  sendLock(targets: string[], on: boolean) {
    this.transport.post({ type: 'lock', peer: this.me, targets, on });
  }

  sendSync(payload: SyncPayload, to?: PeerIdentity) {
    void to; // broadcast — the requester picks it up; others ignore via adoption rule
    this.transport.post({ type: 'sync', peer: this.me, payload });
  }

  requestSync() { this.transport.post({ type: 'sync-request', peer: this.me }); }

  get peersHere(): PresenceInfo[] {
    const now = Date.now();
    return [...this.peers.values()].filter((p) => now - p.lastSeen < 12000);
  }

  private receive(m: CollabMessage) {
    if (m.peer.id === this.me.id) return;
    switch (m.type) {
      case 'hello':
        this.peers.set(m.peer.id, { peer: m.peer, lastSeen: Date.now() });
        this.handlers.onJoin(m.peer);
        this.beat();
        this.handlers.onSyncRequest(m.peer); // greet with our state so they land inside the idea
        break;
      case 'presence':
        this.peers.set(m.peer.id, { peer: m.peer, viewing: m.viewing, pos: m.pos, heading: m.heading, mode: m.mode, lastSeen: Date.now() });
        this.handlers.onPresence(this.peersHere);
        break;
      case 'utterance':
        this.peers.set(m.peer.id, { peer: m.peer, lastSeen: Date.now() });
        this.handlers.onUtterance(m.text, m.peer);
        break;
      case 'ops':
        this.peers.set(m.peer.id, { peer: m.peer, lastSeen: Date.now() });
        this.handlers.onOps(m.ops, m.label, m.peer);
        break;
      case 'op':
        this.peers.set(m.peer.id, { peer: m.peer, lastSeen: Date.now() });
        this.handlers.onOp(m.op, m.peer);
        break;
      case 'lock':
        this.peers.set(m.peer.id, { peer: m.peer, lastSeen: Date.now() });
        this.handlers.onLock(m.targets, m.on, m.peer);
        break;
      case 'sync-request':
        if (m.peer.id !== this.me.id) this.handlers.onSyncRequest(m.peer);
        break;
      case 'sync':
        this.peers.set(m.peer.id, { peer: m.peer, lastSeen: Date.now() });
        this.handlers.onSync(m.payload, m.peer);
        break;
      case 'leave':
        this.peers.delete(m.peer.id);
        this.handlers.onLeave(m.peer);
        break;
    }
  }

  close() {
    clearInterval(this.hb);
    this.transport.post({ type: 'leave', peer: this.me });
    this.transport.close();
  }
}
