import { densities, generateTrees, dropWood } from './forest.js';
import { createServer } from 'node:https';
import { createReadStream } from 'node:fs';
import { extname } from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';

const damagePerTick = 5;
const daySeconds = 180;
const nightSeconds = 90;
const cycleSeconds = daySeconds + nightSeconds;
const fireTier = 1;
const safeRadius = 10 + fireTier - 1;

// Count completed nighttime seconds even when a timer runs late.
function nightTicks(seconds) {
  return Math.floor(seconds / cycleSeconds) * nightSeconds
    + Math.max(0, seconds % cycleSeconds - daySeconds);
}

const pickupRadius = 1.5;
const stones = [
  [2.4, 4], [-4, 0], [3, -3], [5, -5], [-5, 5],
].map(([x, z], id) => ({ id, kind: 'stone', x, z }));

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
  let daysSurvived = null;
  let lastTick = 0;
  let trees = [];
  let drops = [];
  let density = 'normal';
  const owners = new Map();
  const pickupLocks = new Map();

  function resetPlayer(peer) {
    peer.health = 100;
    peer.exposed = false;
  }

  function start() {
    startedAt = now();
    daysSurvived = null;
    lastTick = 0;
    owners.clear();
    pickupLocks.clear();
    trees = generateTrees(fireTier, density);
    drops = [...stones];
    dropWood(trees, drops, owners);
    for (const peer of room.clients) resetPlayer(peer);
    publish();
  }

  function worldTick() {
    if (startedAt === null || daysSurvived !== null) return;
    const seconds = Math.floor((now() - startedAt) / 1000);
    const previous = nightTicks(lastTick);
    const ticks = nightTicks(seconds) - previous;
    const sunrise = Math.floor(seconds / cycleSeconds) > Math.floor(lastTick / cycleSeconds);
    lastTick = seconds;
    if (!ticks && !sunrise) return;
    let damage = 0;
    for (const peer of room.clients) {
      if (peer.exposed && peer.health > 0) {
        const taken = Math.min(peer.health, ticks * damagePerTick);
        peer.health -= taken;
        damage = Math.max(damage, taken);
      }
    }
    const before = drops.length;
    if (sunrise) dropWood(trees, drops, owners);
    // If a delayed tick wipes the team, score the last lethal hit, even after sunrise.
    if (damage || drops.length !== before) publish(Math.floor((previous + damage / damagePerTick - 1) / nightSeconds));
  }

  function publish(lossDays) {
    // The WebSocket server keeps clients in join order and removes closed peers.
    const players = [...room.clients].map(peer => peer.id);
    const living = [...room.clients].filter(peer => peer.health > 0).length;
    if (!players.length) {
      startedAt = null;
      daysSurvived = null;
    } else if (!living && daysSurvived === null) {
      daysSurvived = lossDays ?? Math.floor((now() - startedAt) / (cycleSeconds * 1000));
    }
    const phase = startedAt === null ? 'lobby' : daysSurvived === null ? 'game' : 'lost';
    const elapsedMs = phase === 'game' ? now() - startedAt : undefined;
    const items = phase === 'game' ? drops.filter(item => !owners.has(item.id)) : undefined;
    for (const peer of room.clients) {
      if (peer.readyState === WebSocket.OPEN) {
        const inventory = items ? { wood: 0, stone: 0 } : undefined;
        for (const [id, owner] of owners) {
          if (inventory && owner === peer) inventory[drops[id].kind]++;
        }
        peer.send(JSON.stringify({
          type: 'session', id: peer.id, phase, elapsedMs, players, leader: players[0],
          ...(items && { trees, fireTier, health: peer.health, living }),
          ...(phase === 'lost' && { daysSurvived }),
          items, inventory, pickupRadius: items ? pickupRadius : undefined,
        }));
      }
    }
  }

  room.on('connection', peer => {
    peer.id = nextId++;
    resetPlayer(peer);
    peer.alive = true;
    peer.on('pong', () => { peer.alive = true; });
    peer.on('error', () => peer.terminate());
    peer.on('message', (data, binary) => {
      if (binary) return;
      const message = data.toString();
      if (startedAt === null) {
        if (peer !== room.clients.values().next().value) return;
        if (message === 'start' || message.startsWith('start:')) {
          const preset = message === 'start' ? 'normal' : message.slice(6);
          if (!Object.hasOwn(densities, preset)) return;
          density = preset;
          start();
        }
        return;
      }

      if (daysSurvived !== null) {
        if (message === 'restart') start();
        return;
      }
      worldTick();
      if (!peer.health) return;

      // Positions come from local movement. Ownership and stack counts stay on the server.
      let request;
      try { request = JSON.parse(message); } catch { return; }
      if (!['pickup', 'position', 'drop'].includes(request?.type)) return;
      const { x, z } = request;
      if (!Number.isFinite(x) || !Number.isFinite(z)) return;
      if (request.type === 'position') {
        peer.exposed = Math.hypot(x, z) > safeRadius;
        return;
      }
      if (request.type === 'drop') {
        if (Math.hypot(x, z) > fireTier * 30) return;
        for (const [id, owner] of owners) {
          if (owner !== peer || drops[id].kind !== request.kind) continue;
          owners.delete(id);
          // A collected log no longer counts against its tree's sunrise harvest.
          drops[id] = { id, kind: drops[id].kind, x, z };
          pickupLocks.set(id, { player: peer.id, until: now() + 2000 });
          publish();
          break;
        }
        return;
      }
      const before = owners.size;
      for (const item of drops) {
        if (!owners.has(item.id) && Math.hypot(x - item.x, z - item.z) <= pickupRadius) {
          const lock = pickupLocks.get(item.id);
          if (lock?.player === peer.id && now() < lock.until) continue;
          pickupLocks.delete(item.id);
          owners.set(item.id, peer);
        }
      }
      if (owners.size !== before) publish();
    });
    peer.on('close', () => {
      // Rejoining assigns a new player, so return abandoned supplies to the clearing.
      for (const [id, owner] of owners) {
        if (owner === peer) owners.delete(id);
      }
      publish();
    });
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
        if (startedAt !== null && daysSurvived === null && peer.readyState === WebSocket.OPEN) {
          peer.send(JSON.stringify({ type: 'clock', elapsedMs: now() - startedAt }));
        }
      }
    }
  }, 15000);
  const worldTimer = setInterval(worldTick, 250);
  server.on('close', () => {
    clearInterval(worldTimer);
    clearInterval(heartbeat);
  });
  return server;
}
