// ─────────────────────────────────────────────────────────────
// PRESENCE — Durable Object stub for later phases (live plaza
// co-presence). Hibernation-capable: sockets are accepted via
// state.acceptWebSocket so the DO can sleep between messages and
// billing stays honest at idle. Today it answers one thing —
// "how many people are on this slug" — and echoes client pings.
// No state is persisted; presence is ephemeral by design.
// ─────────────────────────────────────────────────────────────

export class Presence {
  constructor(private state: DurableObjectState) {}

  async fetch(_req: Request): Promise<Response> {
    if ((_req.headers.get('Upgrade') ?? '').toLowerCase() !== 'websocket') {
      return new Response('expected websocket', { status: 426 });
    }
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    // Hibernation API: the runtime keeps the socket while the DO
    // evicts. Tag it so we can count sockets without deserialize.
    this.state.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client } as ResponseInit & { webSocket: WebSocket });
  }

  webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): void {
    // Minimal protocol: 'ping' → pong with the live count. Any
    // other message gets the count too — presence is the feature.
    if (message === 'ping') {
      ws.send(JSON.stringify({ type: 'pong', present: this.state.getWebSockets().length }));
      return;
    }
    this.broadcast();
  }

  webSocketClose(): void {
    this.broadcast();
  }

  webSocketError(): void {
    this.broadcast();
  }

  private broadcast(): void {
    const msg = JSON.stringify({ type: 'presence', present: this.state.getWebSockets().length });
    for (const ws of this.state.getWebSockets()) {
      try { ws.send(msg); } catch { /* socket dying — hibernation will reap it */ }
    }
  }
}
