import { launch, advance, spearTarget } from './combat.js';
import { generatePonds, cast, rollFish } from './fishing.js';
import { mapTier, spawnAnimals, stepAnimals, nearbyAnimals, NightHunt } from './wildlife.js';
import { generateTrees, generateMounds, generateBoulders, dropWood } from './forest.js';
import { randomUUID } from 'node:crypto';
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
const bench = { x: -2, z: 3.5, radius: 3 };
const recipes = [
  { id: 'map', tier: 1, wood: 1, stone: 0 },
  { id: 'axe', tier: 1, wood: 2, stone: 1 },
  { id: 'fishing_pole', tier: 1, wood: 2, stone: 0 },
  { id: 'upgrade', tier: 1, wood: 3, stone: 1 },
  { id: 'bed', tier: 2, wood: 4, stone: 0 },
  { id: 'pickaxe', tier: 2, wood: 2, stone: 1 },
  { id: 'shovel', tier: 2, wood: 1, stone: 1 },
  { id: 'brick_oven', tier: 2, wood: 0, stone: 1, clay: 4 },
  { id: 'upgrade_3', tier: 2, wood: 4, stone: 2 },
  { id: 'spear', tier: 3, wood: 2, stone: 1 },
  { id: 'bow', tier: 3, wood: 3, stone: 0 },
  { id: 'arrows', tier: 3, wood: 1, stone: 1, count: 6 },
];
// Keep Collect outside the workbench prompt and away from spawn.
const stones = [
  [2.7, 4], [-5, 0], [3, -3], [5.5, -5], [-6.7, 3],
].map(([x, z], id) => ({ id, kind: 'stone', smallRock: true, x, z }));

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

export function createSession(tls, now = () => performance.now(), populate = spawnAnimals) {
  const server = createServer(tls, serveGame);
  const room = new WebSocketServer({
    server, path: '/session', maxPayload: 4096,
    verifyClient: ({ origin, req }) => !origin || origin === 'https://' + req.headers.host,
  });
  let nextId = 1;
  // Player records outlive their sockets during a brief network interruption.
  const participants = new Set();
  const graceMs = 60000;

  function removePlayer(peer) {
    participants.delete(peer);
    if (peer.bodyId != null) owners.set(peer.bodyId, null);
    releaseBodies(peer);
    for (const [id, owner] of owners) {
      if (owner === peer) owners.delete(id);
    }
  }

  function expireOffline() {
    let changed = false;
    for (const peer of participants) {
      if (!peer.socket && now() >= peer.expiresAt) {
        removePlayer(peer);
        changed = true;
      }
    }
    if (changed) publish();
  }

  let startedAt = null;
  let daysSurvived = null;
  let lastTick = 0;
  let trees = [];
  let mounds = [];
  let boulders = [];
  let animals = [];
  let hunt = new NightHunt();
  let ponds = [];
  let lastMove = 0;
  let drops = [];
  const built = new Set();
  let arrows = 0;
  let nextShot = 0;
  const shots = new Set();
  const tier = () => built.has('upgrade_3') ? 3 : built.has('upgrade') ? 2 : 1;

  // A null owner marks a spent drop, keeping IDs stable across harvests.
  const owners = new Map();
  const pickupLocks = new Map();

  function spawnPlayer(peer) {
    hunt.escape(peer.id);
    peer.line = null;
    peer.x = 0;
    peer.z = 5;
    peer.y = 0;
    peer.yaw = 0;
    peer.lastWildlife = null;
    peer.exposed = false;
  }

  function resetPlayer(peer) {
    peer.bodyId = null;
    peer.nextAttack = 0;
    peer.health = 100;
    spawnPlayer(peer);
  }

  function start() {
    startedAt = now();
    daysSurvived = null;
    lastTick = 0;
    built.clear();
    arrows = 0;
    shots.clear();
    owners.clear();
    pickupLocks.clear();
    trees = generateTrees(mapTier);
    animals = populate(trees);
    hunt = new NightHunt();
    ponds = generatePonds(mapTier, [...trees, ...animals]);
    mounds = generateMounds(mapTier, trees, ponds);
    boulders = generateBoulders(mapTier, trees, ponds, mounds);
    lastMove = startedAt;
    drops = [...stones];
    dropWood(trees, drops, owners);
    for (const peer of participants) {
      if (peer.socket) resetPlayer(peer);
      else participants.delete(peer);
    }
    publish();
  }

  function harvest(deposits, kind, tool, x, z) {
    if (!built.has(tool)) return;
    const deposit = deposits.find(m => Math.hypot(m.x - x, m.z - z) <= 2.5);
    if (!deposit) return;
    const angle = Math.atan2(z - deposit.z, x - deposit.x);
    const id = drops.length;
    drops.push({
      id, kind, origin: { x: deposit.x, z: deposit.z, time: now() - startedAt },
      x: deposit.x + 1.3 * Math.cos(angle), z: deposit.z + 1.3 * Math.sin(angle),
    });
    pickupLocks.set(id, { until: now() + 750 });
    if (--deposit[kind] === 0) deposits.splice(deposits.indexOf(deposit), 1);
    publish();
  }

  function craft(peer, id, x, z) {
    const recipe = recipes.find(entry => entry.id === id);
    if (!recipe || recipe.tier > tier() || built.has(id)) return;
    if (Math.hypot(x - bench.x, z - bench.z) > bench.radius) return;
    const payment = [];
    const needed = { wood: recipe.wood, stone: recipe.stone, clay: recipe.clay ?? 0 };
    for (const [item, owner] of owners) {
      const kind = drops[item].kind;
      if (owner === peer && needed[kind] > 0) {
        payment.push(item);
        needed[kind]--;
      }
    }
    if (needed.wood || needed.stone || needed.clay) return;
    for (const item of payment) owners.set(item, null);
    if (id === 'arrows') arrows += recipe.count;
    else built.add(id);
    publish();
  }

  function broadcast(event) {
    const packet = JSON.stringify(event);
    for (const socket of room.clients) {
      if (socket.readyState === WebSocket.OPEN) socket.send(packet);
    }
  }

  function strike(target) {
    if (!target) return;
    target.health = (target.health ?? (target.kind === 'bear' ? 3 : 2)) - 1;
    if (!target.health) {
      if (target === hunt.deer) hunt.deer = null;
      else animals.splice(animals.indexOf(target), 1);
    }
    broadcast({ type: 'hit', id: target.id, killed: !target.health });
  }

  function attack(peer, { weapon, yaw, range }) {
    const time = now();
    if (time < peer.nextAttack || !built.has(weapon) || !Number.isFinite(yaw)) return;
    if (weapon === 'spear') {
      strike(spearTarget(peer, yaw, hunt.deer ? [...animals, hunt.deer] : animals));
    } else if (weapon === 'bow') {
      if (!arrows || !Number.isFinite(range) || range < 1 || range > 18) return;
      const shot = { id: ++nextShot, ...launch(peer, yaw, range) };
      shots.add({ ...shot, start: time, age: 0 });
      broadcast({ type: 'arrow', ...shot, arrows: --arrows });
    } else return;
    peer.nextAttack = time + 550;
  }

  const flightTimer = setInterval(() => {
    if (!shots.size || startedAt === null || daysSurvived !== null) return;
    const time = now();
    for (const shot of shots) {
      const impact = advance(shot, (time - shot.start) / 1000,
        hunt.deer ? [...animals, hunt.deer] : animals, trees, boulders);
      if (impact) {
        shots.delete(shot);
        broadcast({ type: 'impact', id: shot.id });
        strike(impact.hit);
      }
    }
  }, 33);

  function fishingUpdate(peer, state, extra = {}) {
    if (state === 'idle') peer.line = null;
    peer.socket.send(JSON.stringify({ type: 'fishing', state, ...extra }));
  }

  function checkLine(peer, time) {
    const line = peer.line;
    if (!line) return;
    if (Math.hypot(peer.x - line.x, peer.z - line.z) > 12) {
      fishingUpdate(peer, 'idle', { note: 'Line too far away' });
    } else if (time >= line.biteAt + 2500) {
      fishingUpdate(peer, 'idle', { note: 'Fish got away' });
    } else if (!line.biting && time >= line.biteAt) {
      line.biting = true;
      fishingUpdate(peer, 'bite');
    }
  }

  function hook(peer) {
    const line = peer.line;
    if (!line) return;
    if (!line.biting) return fishingUpdate(peer, 'idle', { note: 'Too early' });
    const fish = rollFish(line.pond.tier);
    // Land beside the player, tangent to the bank so the fish stays on land.
    const angle = Math.atan2(peer.z - line.pond.z, peer.x - line.pond.x);
    const x = peer.x - 0.8 * Math.sin(angle);
    const z = peer.z + 0.8 * Math.cos(angle);
    const id = drops.length;
    drops.push({
      id, kind: 'fish', ...fish, x, z,
      origin: { x: line.x, z: line.z, time: now() - startedAt },
    });
    // Nobody can collect the catch in midair.
    pickupLocks.set(id, { until: now() + 1100 });
    fishingUpdate(peer, 'idle', { note: fish.species + ' · Quality ' + fish.quality });
    publish();
  }

  function releaseBodies(peer) {
    for (const [id, owner] of owners) {
      if (owner !== peer || drops[id].kind !== 'body') continue;
      owners.delete(id);
      Object.assign(drops[id], { x: peer.x, z: peer.z });
    }
  }

  function recordDeaths() {
    for (const peer of participants) {
      if (peer.health || peer.bodyId != null) continue;
      releaseBodies(peer);
      peer.line = null;
      hunt.escape(peer.id);
      peer.bodyId = drops.length;
      drops.push({ id: peer.bodyId, kind: 'body', playerId: peer.id, x: peer.x, z: peer.z });
    }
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
    for (const peer of participants) {
      if (peer.exposed && peer.health > 0) {
        const taken = Math.min(peer.health, ticks * damagePerTick);
        peer.health -= taken;
        damage = Math.max(damage, taken);
      }
    }
    if (damage) recordDeaths();
    let revived = false;
    const before = drops.length;
    if (sunrise) {
      dropWood(trees, drops, owners);
      // A rescue still requires someone to survive the final night tick.
      if ([...participants].some(peer => peer.health > 0)) {
        for (const peer of participants) {
          if (peer.bodyId == null || !drops[peer.bodyId].ready) continue;
          owners.set(peer.bodyId, null);
          resetPlayer(peer);
          revived = true;
        }
      }
      if (built.has('bed')) {
        for (const peer of participants) {
          if (peer.socket && peer.health > 0 && !peer.exposed) peer.health = Math.min(100, peer.health + 25);
        }
      }
    }
    // If a delayed tick wipes the team, score the last lethal hit, even after sunrise.
    if (damage || revived || drops.length !== before || (sunrise && built.has('bed'))) {
      publish(Math.floor((previous + damage / damagePerTick - 1) / nightSeconds));
    }
  }

  function carrierPose({ id, x, y, z, yaw }) {
    return { id, x, y, z, yaw };
  }

  function relayToPassengers(carrier, packet) {
    for (const peer of participants) {
      if (peer.bodyId == null || owners.get(peer.bodyId) !== carrier) continue;
      if (peer.socket?.readyState === WebSocket.OPEN) peer.socket.send(packet);
    }
  }

  function publish(lossDays) {
    const online = [...participants].filter(peer => peer.socket);
    const players = online.map(peer => peer.id);
    const offline = [...participants].filter(peer => !peer.socket && peer.health > 0)
      .map(peer => peer.id);
    const living = online.filter(peer => peer.health > 0).length;
    if (!participants.size) {
      startedAt = null;
      daysSurvived = null;
    } else if (!living && !offline.length && daysSurvived === null) {
      daysSurvived = lossDays ?? Math.floor((now() - startedAt) / (cycleSeconds * 1000));
    }
    const phase = startedAt === null ? 'lobby' : daysSurvived === null ? 'game' : 'lost';
    const elapsedMs = phase === 'game' ? now() - startedAt : undefined;
    const items = phase === 'game' ? drops.filter(item => !owners.has(item.id)) : undefined;
    for (const peer of participants) {
      if (peer.socket?.readyState === WebSocket.OPEN) {
        const carrier = owners.get(peer.bodyId);
        const watching = carrier?.socket?.readyState === WebSocket.OPEN;
        const inventory = items ? { wood: 0, stone: 0 } : undefined;
        let nextFish;
        for (const [id, owner] of owners) {
          if (inventory && owner === peer) {
            const kind = drops[id].kind;
            if (kind === 'fish') nextFish ??= drops[id].species;
            inventory[kind] = (inventory[kind] ?? 0) + 1;
          }
        }
        peer.socket.send(JSON.stringify({
          type: 'session', id: peer.id, phase, elapsedMs, players, leader: players[0],
          ...(peer.token && { token: peer.token }),
          ...(offline.length && { offline }),
          ...(items && {
            trees, ponds, mounds, boulders, fireTier, mapTier, health: peer.health, living,
            ...(peer.bodyId != null && {
              rescue: drops[peer.bodyId].ready ? 'safe' : carrier ? 'carried' : 'waiting',
              ...(watching && { carrier: carrierPose(carrier) }),
            }),
            workbench: { ...bench, recipes, ...(tier() === 3 && { arrows }), tier: tier(), built: [...built] },
          }),
          ...(phase === 'lost' && { daysSurvived }),
          items, inventory, nextFish, pickupRadius: items ? pickupRadius : undefined,
        }));
        if (items && watching && carrier.lastWildlife) peer.socket.send(carrier.lastWildlife);
      }
    }
  }

  room.on('connection', (socket, req) => {
    expireOffline();
    const resume = new URLSearchParams(req.url.split('?')[1]).get('resume');
    let peer = resume && [...participants].find(player => player.token === resume);
    if (peer) {
      // A phone may reconnect before the old connection misses its next ping.
      peer.socket?.terminate();
      spawnPlayer(peer);
    } else {
      peer = { id: nextId++, token: resume ? randomUUID() : undefined };
      resetPlayer(peer);
      participants.add(peer);
    }
    peer.socket = socket;
    socket.alive = true;
    socket.on('pong', () => { socket.alive = true; });
    socket.on('error', () => socket.terminate());
    socket.on('message', (data, binary) => {
      if (binary || peer.socket !== socket) return;
      const message = data.toString();
      if (startedAt === null) {
        if (peer === participants.values().next().value && message === 'start') start();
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
      if (!['attack', 'pickup', 'collect', 'carry', 'dig', 'mine', 'position', 'drop', 'craft', 'cast', 'hook', 'cancel'].includes(request?.type)) return;
      const { x, z } = request;
      if (!Number.isFinite(x) || !Number.isFinite(z)) return;
      if (request.type === 'attack') {
        if (Math.hypot(x - peer.x, z - peer.z) > 2) return;
        return attack(peer, request);
      }
      if (request.type === 'dig') return harvest(mounds, 'clay', 'shovel', x, z);
      if (request.type === 'mine') return harvest(boulders, 'stone', 'pickaxe', x, z);
      if (request.type === 'craft') return craft(peer, request.id, x, z);
      if (['position', 'cast', 'hook', 'cancel'].includes(request.type)) {
        if (Math.hypot(x, z) > mapTier * 30) return;
        peer.x = x;
        peer.z = z;
        if (request.type === 'position') {
          if (Number.isFinite(request.y)) peer.y = Math.min(2, Math.max(0, request.y));
          if (Number.isFinite(request.yaw)) peer.yaw = request.yaw % (2 * Math.PI);
          relayToPassengers(peer, JSON.stringify({ type: 'carrier', ...carrierPose(peer) }));
        }
        peer.exposed = Math.hypot(x, z) > safeRadius;
        if (!peer.exposed) hunt.escape(peer.id);
        checkLine(peer, now());
        if (request.type === 'cancel' && peer.line) return fishingUpdate(peer, 'idle');
        if (request.type === 'hook') return hook(peer);
        if (request.type === 'cast' && !peer.line && built.has('fishing_pole')) {
          peer.line = cast(ponds, peer, request.targetX, request.targetZ, now());
          if (!peer.line) return fishingUpdate(peer, 'idle', { note: 'Aim at pond water' });
          fishingUpdate(peer, 'cast', { x: peer.line.x, z: peer.line.z });
        }
        return;
      }
      if (request.type === 'carry' || (request.type === 'drop' && request.kind === 'body')) {
        // Allow for a step between position reports and dropping a meter ahead.
        if (Math.hypot(x - peer.x, z - peer.z) > 2) return;
      }
      if (request.type === 'drop') {
        if (Math.hypot(x, z) > mapTier * 30) return;
        for (const [id, owner] of owners) {
          if (owner !== peer || drops[id].kind !== request.kind) continue;
          owners.delete(id);
          // A collected log no longer counts against its tree's sunrise harvest.
          const { tree, origin, smallRock, ...item } = drops[id];
          drops[id] = { ...item, x, z };
          if (item.kind === 'body') drops[id].ready = Math.hypot(x, z) <= safeRadius;
          else pickupLocks.set(id, { player: peer.id, until: now() + 2000 });
          publish();
          break;
        }
        return;
      }
      const before = owners.size;
      for (const item of drops) {
        const action = item.kind === 'body' ? 'carry' : item.smallRock ? 'collect' : 'pickup';
        if (action !== request.type || item.ready) continue;
        if (!owners.has(item.id) && Math.hypot(x - item.x, z - item.z) <= pickupRadius) {
          const lock = pickupLocks.get(item.id);
          if (lock && (!lock.player || lock.player === peer.id) && now() < lock.until) continue;
          pickupLocks.delete(item.id);
          owners.set(item.id, peer);
          if (action !== 'pickup') break;
        }
      }
      if (owners.size !== before) publish();
    });
    socket.on('close', () => {
      if (peer.socket !== socket) return;
      if (peer.token && startedAt !== null && daysSurvived === null) {
        peer.socket = null;
        peer.exposed = false;
        peer.expiresAt = now() + graceMs;
      } else {
        removePlayer(peer);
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
        if (peer.readyState === WebSocket.OPEN) {
          peer.send(JSON.stringify({ type: 'clock', elapsedMs: startedAt === null ? undefined : now() - startedAt }));
        }
      }
    }
  }, 5000);

  function wildlifeTick() {
    if (startedAt === null || daysSurvived !== null) return;
    const time = now();
    const players = [...participants].filter(p => p.health && p.socket?.readyState === WebSocket.OPEN);
    const delta = Math.min(0.25, (time - lastMove) / 1000);
    const elapsed = time - startedAt;
    const cycle = Math.floor(elapsed / (cycleSeconds * 1000));
    const nightStart = startedAt + (cycle * cycleSeconds + daySeconds) * 1000;
    const damaged = stepAnimals(animals, players, time, delta);
    const deerHit = hunt.step(players, time, delta, time >= nightStart ? nightStart : null, safeRadius, trees, ponds);
    const wildlife = hunt.deer ? [...animals, hunt.deer] : animals;
    lastMove = time;
    if (damaged || deerHit) {
      recordDeaths();
      publish();
    }
    for (const player of players) {
      if (!player.health) continue;
      checkLine(player, time);
      const nearby = nearbyAnimals(wildlife, player);
      if (!nearby.length && !player.lastWildlife) continue;
      const packet = JSON.stringify({ type: 'wildlife', animals: nearby });
      if (packet !== player.lastWildlife) {
        player.socket.send(packet);
        relayToPassengers(player, packet);
      }
      player.lastWildlife = nearby.length ? packet : null;
    }
  }

  const worldTimer = setInterval(() => {
    expireOffline();
    worldTick();
    wildlifeTick();
  }, 250);
  server.on('close', () => {
    clearInterval(flightTimer);
    clearInterval(worldTimer);
    clearInterval(heartbeat);
  });
  return server;
}
