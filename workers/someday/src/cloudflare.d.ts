// ─────────────────────────────────────────────────────────────
// Minimal ambient Cloudflare runtime types — just the surface
// this worker touches. Deliberately small so the scaffold
// typechecks and its tests run without installing
// @cloudflare/workers-types. Swap this file for the real package
// (`npm i -D @cloudflare/workers-types`, add to tsconfig types)
// when the founder's account is wired up — the declarations
// below are a strict subset and will not conflict once removed.
// ─────────────────────────────────────────────────────────────

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(column?: string): Promise<T | null>;
  run(): Promise<{ success: boolean; meta: { changes: number; last_row_id: number } }>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<T[]>;
}

interface R2HTTPMetadata {
  contentType?: string;
  cacheControl?: string;
}

interface R2ObjectBody {
  body: ReadableStream;
  httpMetadata?: R2HTTPMetadata;
  size: number;
}

interface R2Bucket {
  get(key: string): Promise<R2ObjectBody | null>;
  put(key: string, value: ReadableStream | ArrayBuffer | Uint8Array | string,
      options?: { httpMetadata?: R2HTTPMetadata }): Promise<unknown>;
  delete(key: string): Promise<void>;
}

// Durable Objects — hibernation-capable WebSocket API.

interface DurableObjectState {
  acceptWebSocket(server: WebSocket, tags?: string[]): void;
  getWebSockets(tag?: string): WebSocket[];
  storage: {
    get<T>(key: string): Promise<T | undefined>;
    put(key: string, value: unknown): Promise<void>;
    delete(key: string): Promise<void>;
  };
}

interface DurableObjectId { }

interface DurableObjectStub {
  fetch(input: Request | string, init?: RequestInit): Promise<Response>;
}

interface DurableObjectNamespace {
  idFromName(name: string): DurableObjectId;
  get(id: DurableObjectId): DurableObjectStub;
}

// The workers runtime exposes WebSocketPair as a constructor
// returning { 0: client, 1: server }.

declare class WebSocketPair {
  0: WebSocket;
  1: WebSocket;
}

// WebSocket extras present on the workers runtime that the DOM
// lib typings lack.

interface WorkerWebSocket extends WebSocket {
  accept(): void;
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
}
