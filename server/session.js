import { createServer } from 'node:https';
import { createReadStream } from 'node:fs';
import { extname } from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.wasm': 'application/wasm',
  '.pck': 'application/octet-stream',
};

function serveGame(req, res) {
  const path = req.url.split('?')[0];
  const file = path === '/' ? 'index.html' : path.slice(1);
  // Godot emits a flat directory. Never resolve client-supplied directories.
  if (!/^[\w.-]+$/.test(file) || !types[extname(file)]) {
    res.writeHead(404).end();
    return;
  }
  const stream = createReadStream(new URL('../build/web/' + file, import.meta.url));
  stream.on('error', () => {
    if (res.headersSent) res.destroy();
    else res.writeHead(404).end();
  });
  stream.on('open', () => {
    res.writeHead(200, { 'Content-Type': types[extname(file)], 'Cache-Control': 'no-store' });
    stream.pipe(res);
  });
  res.on('close', () => stream.destroy());
}

export function createSession(tls, now = () => performance.now()) {
  const server = createServer(tls, serveGame);
  const room = new WebSocketServer({
    server, path: '/session', maxPayload: 4096,
    verifyClient: ({ origin, req }) => !origin || origin === 'https://' + req.headers.host,
  });
  let nextId = 1;

  let startedAt = null;

  function publish() {
    // The WebSocket server keeps clients in join order and removes closed peers.
    const players = [...room.clients].map(peer => peer.id);
    if (!players.length) startedAt = null;
    const phase = startedAt === null ? 'lobby' : 'game';
    const elapsedMs = startedAt === null ? undefined : now() - startedAt;
    const fireTier = phase === 'game' ? 1 : undefined;
    for (const peer of room.clients) {
      if (peer.readyState === WebSocket.OPEN) {
        peer.send(JSON.stringify({ type: 'session', id: peer.id, phase, elapsedMs, fireTier, players, leader: players[0] }));
      }
    }
  }

  room.on('connection', peer => {
    peer.id = nextId++;
    peer.alive = true;
    peer.on('pong', () => { peer.alive = true; });
    peer.on('error', () => peer.terminate());
    peer.on('message', (data, binary) => {
      if (binary || startedAt !== null || peer !== room.clients.values().next().value) return;
      if (data.toString() === 'start') {
        startedAt = now();
        publish();
      }
    });
    peer.on('close', publish);
    publish();
  });

  // Remove phones that disappeared without a close frame.
  const heartbeat = setInterval(() => {
    for (const peer of room.clients) {
      if (!peer.alive) peer.terminate();
      else {
        peer.alive = false;
        peer.ping();
        // Resync browsers after backgrounding or device sleep.
        if (startedAt !== null && peer.readyState === WebSocket.OPEN) {
          peer.send(JSON.stringify({ type: 'clock', elapsedMs: now() - startedAt }));
        }
      }
    }
  }, 15000);
  server.on('close', () => clearInterval(heartbeat));
  return server;
}
