// ─────────────────────────────────────────────────────────────
// GEN WORKER — tile generation off the main thread. Message-
// passing only (no SharedArrayBuffer — COOP/COEP not configured,
// per the capability probe). Fields transfer, they don't copy.
// ─────────────────────────────────────────────────────────────

import { generateTile, type TileRequest, type TileResult } from './generate';

self.onmessage = (e: MessageEvent<{ id: number; req: TileRequest }>) => {
  const { id, req } = e.data;
  const r = generateTile(req);
  (self as unknown as Worker).postMessage({ id, result: r }, [
    r.height.buffer, r.flow.buffer, r.temp.buffer, r.moisture.buffer, r.water.buffer, r.biome.buffer,
  ] as never);
};

export type { TileRequest, TileResult };
