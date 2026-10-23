// LAN collab relay — H-M9. A tiny WebSocket room-forwarder so peers
// on the same network share an idea-space across devices.
//
// Honest scope, printed on start: plain ws, no TLS, no auth, no
// persistence. Anyone who can reach this port can join any space.
// That is a LAN party, not a cloud.
//
//   npx tsx scripts/relay.mts            # listens on :8790
//   PORT=8899 npx tsx scripts/relay.mts
//
// Peers join with  ?space=<id>&relay=ws://<host>:8790

import { WebSocketServer } from 'ws';
import { networkInterfaces } from 'node:os';

const port = Number(process.env.PORT ?? 8790);
const rooms = new Map<string, Set<import('ws').WebSocket>>();

const wss = new WebSocketServer({ port });
wss.on('connection', (ws, req) => {
  const space = new URL(req.url ?? '/', 'http://x').searchParams.get('space');
  if (!space) { ws.close(4000, 'no space'); return; }
  let room = rooms.get(space);
  if (!room) rooms.set(space, (room = new Set()));
  room.add(ws);
  ws.on('message', (data) => {
    for (const peer of room!) if (peer !== ws && peer.readyState === peer.OPEN) peer.send(data.toString());
  });
  ws.on('close', () => { room!.delete(ws); if (!room!.size) rooms.delete(space); });
  ws.on('error', () => {});
});

const addrs = Object.values(networkInterfaces()).flat()
  .filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a!.address);
console.log(`imagine relay — ws on :${port}`);
console.log(`reachable at: ${addrs.map((a) => `ws://${a}:${port}`).join('  ') || 'ws://localhost:' + port}`);
console.log('scope: LAN only — no TLS, no auth, no persistence');
