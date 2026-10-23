# LAN collab — imagine worlds across devices on one network

The collab transport seam (`src/collab/session.ts`) has two real
transports: BroadcastChannel (same device) and a WebSocket relay
(this directory's recipe).

## Run it

```sh
npx tsx scripts/relay.mts          # listens on :8790, prints your LAN address
# imagine relay — ws on :8790
# reachable at: ws://192.168.22.7:8790
```

Then open a world with the space + relay in the URL on each device:

```
http://<host>:5199/play?world=desert-mesa&space=myspace&relay=ws://192.168.22.7:8790
```

Invite links created with **Together → "Come look at this with me"**
carry the relay automatically — send the link, the other device joins
the same space. Canonical ops replicate; every change lands on every
peer through the same op path as local edits.

## Honest scope

- Plain `ws`, no TLS — use it on a network you trust.
- No authentication — anyone who can reach the port can join any space.
- No persistence — a space lives while a peer keeps it open.
- Nothing crosses the internet unless you expose the port yourself.

Verified end-to-end by `npx tsx scripts/lanshot.mts` (two pages in
separate browser contexts exchanging ops through the relay).
