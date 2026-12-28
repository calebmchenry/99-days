import { Camp, bench, oven, recipes, daySeconds, cycleSeconds, radius, distance } from './camp.js';
import { launch, advance, spearTarget } from './combat.js';
import { generatePonds, cast, rollFish } from './fishing.js';
import { mapTier, spawnAnimals, stepAnimals, nearbyAnimals, NightHunt } from './wildlife.js';
import { generateTrees, generateMounds, generateBoulders, generateSites, chop, plant, grow } from './forest.js';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:https';
import { createReadStream } from 'node:fs';
import { extname } from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';

const pickupRadius = 1.5;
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
    releaseRabbit(peer);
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
  let result = null;
  let camp = new Camp();
  let sites = [];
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

  function spawnPlayer(peer, point) {
    hunt.escape(peer.id);
    peer.line = null;
    // Spread initial players out so everyone can see the group at Start.
    const positions = [[0, 5], [-1.45, 2], [1.45, 2], [-3.6, 4], [3.5, 5]];
    const [x, z] = positions[[...participants].indexOf(peer) % positions.length];
    peer.x = point?.x ?? x;
    peer.z = point?.z ?? z;
    peer.y = 0;
    peer.yaw = 0;
    peer.lastWildlife = null;
    peer.exposed = !camp.safe(peer);
  }

  function resetPlayer(peer) {
    peer.bodyId = null;
    peer.nextAttack = 0;
    peer.protectedUntil = 0;
    peer.hunger = 100;
    peer.health = 100;
    spawnPlayer(peer);
  }

  function start(short) {
    startedAt = now();
    result = null;
    camp = new Camp(short);
    lastTick = 0;
    built.clear();
    built.add('axe');
    arrows = 0;
    shots.clear();
    owners.clear();
    pickupLocks.clear();
    trees = generateTrees(mapTier);
    animals = populate(trees);
    hunt = new NightHunt();
    sites = generateSites(trees, animals);
    const obstacles = [...trees, ...sites];
    ponds = generatePonds(mapTier, [...obstacles, ...animals]);
    mounds = generateMounds(mapTier, obstacles, ponds);
    boulders = generateBoulders(mapTier, obstacles, ponds, mounds);
    lastMove = startedAt;
    drops = [...stones];
    for (const peer of participants) {
      if (peer.socket) resetPlayer(peer);
      else participants.delete(peer);
    }
    publish();
  }

  function harvest(deposits, kind, tool, x, z) {
    if (!built.has(tool)) return;
    const deposit = deposits.find(m => radius(m) <= camp.edge && Math.hypot(m.x - x, m.z - z) <= 2.5);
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

  function pay(peer, cost) {
    const payment = [];
    for (const kind of ['wood', 'stone', 'clay']) {
      let remaining = cost[kind] ?? 0;
      if (!remaining) continue;
      for (const [id, owner] of owners) {
        if (owner !== peer || drops[id].kind !== kind) continue;
        payment.push(id);
        if (--remaining === 0) break;
      }
      if (remaining) return false;
    }
    for (const id of payment) owners.set(id, null);
    return true;
  }

  function craft(peer, request) {
    const { id, targetX, targetZ } = request;
    const recipe = recipes.find(entry => entry.id === id);
    if (!recipe || recipe.tier > tier() || built.has(id)) return;
    if (recipe.place) {
      const point = { x: targetX, z: targetZ };
      if (!Number.isFinite(targetX) || !Number.isFinite(targetZ)
          || distance(peer, point) > 3 || !camp.canPlace(point, [...trees, ...ponds, ...mounds])) {
        return note(peer, 'Find open ground 6–11 m from the fire');
      }
      if (!pay(peer, recipe)) return note(peer, 'Gather more materials');
      camp.place(id, point);
      note(peer, id[0].toUpperCase() + id.slice(1) + ' built', { placed: true });
    } else {
      if (distance(peer, bench) > bench.radius || !pay(peer, recipe)) return;
      if (id === 'arrows') arrows += recipe.count;
      else if (id === 'bandage') camp.bandages++;
      else built.add(id);
    }
    publish();
  }

  function note(peer, text, extra) {
    peer.socket.send(JSON.stringify({ type: 'note', text, ...extra }));
  }

  function announce(text) {
    broadcast({ type: 'note', text });
  }

  function visible(point) {
    return radius(point) <= camp.edge;
  }

  function handleTree(peer, planting) {
    const tree = trees.find(t => visible(t) && distance(peer, t) <= 2.5);
    if (!tree) return;
    if (planting) {
      if (!plant(tree, lastTick)) return;
    } else {
      const time = now();
      const before = drops.length;
      if (!chop(tree, camp.chops, lastTick, drops, time - startedAt, camp.edge)) return;
      peer.nextAttack = time + 350;
      for (let id = before; id < drops.length; id++) {
        pickupLocks.set(id, { until: time + 750 });
      }
    }
    publish();
  }

  function feed(peer) {
    if (radius(peer) > 3 || (camp.tier === mapTier && camp.capacity - camp.fuel < 30)) return;
    if (!pay(peer, { wood: 1 })) return note(peer, 'Chop a pine for firewood');
    const tier = camp.tier;
    camp.feed();
    hunt.keepOutside(camp.safeRadius);
    if (camp.tier > tier) announce('Fire tier ' + camp.tier + ' · Forest open to ' + camp.edge + ' m');
    for (const player of participants) {
      if (player.health && player.socket) checkCamp(player);
    }
    publish();
  }

  function cook(peer) {
    const baking = built.has('brick_oven') && distance(peer, oven) <= 2.5;
    if (!baking && (!camp.fuel || radius(peer) > 3)) return;
    for (const [id, owner] of owners) {
      if (owner !== peer || drops[id].kind !== 'fish') continue;
      owners.set(id, null);
      const before = camp.meals;
      camp.cook(drops[id].quality, baking);
      announce('Dinner ready! +' + (camp.meals - before) + ' shared meals');
      return publish();
    }
  }

  function visit(peer, id) {
    if (!Number.isSafeInteger(id)) return;
    const site = sites[id];
    if (!site || site.id !== id || site.tier > camp.tier || site.open || site.saved
        || site.carrier || distance(peer, site) > 2.5) return;
    if (site.kind === 'rabbit') {
      if (sites.some(s => s.carrier === peer.id)) return;
      site.carrier = peer.id;
      announce('Player ' + peer.id + ' found ' + site.name + '!');
      checkCamp(peer);
    } else {
      site.open = true;
      camp.chests++;
      camp.bandages++;
      camp.meals += 2;
      if (site.gear) camp.gear.push(site.gear);
      announce((site.gear ?? 'Cache') + ' · +2 meals · +1 bandage');
    }
    publish();
  }

  function releaseRabbit(peer) {
    const rabbit = sites.find(site => site.carrier === peer.id);
    if (rabbit) {
      delete rabbit.carrier;
      rabbit.x = peer.x;
      rabbit.z = peer.z;
    }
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
      else if (camp.raiders.includes(target)) camp.raiders.splice(camp.raiders.indexOf(target), 1);
      else animals.splice(animals.indexOf(target), 1);
    }
    broadcast({ type: 'hit', id: target.id, killed: !target.health });
  }

  function targets() {
    const active = [...animals.filter(a => visible(a.home)), ...camp.raiders];
    if (hunt.deer && !hunt.deer.gentle) active.push(hunt.deer);
    return active;
  }

  function attack(peer, { weapon, yaw, range }) {
    const time = now();
    if (time < peer.nextAttack || !built.has(weapon) || !Number.isFinite(yaw)) return;
    if (weapon === 'axe') {
      const wolf = camp.raiders.find(w => distance(w, peer) <= 3);
      if (!wolf) return handleTree(peer, false);
      strike(wolf);
    } else if (weapon === 'spear') {
      strike(spearTarget(peer, yaw, targets()));
    } else if (weapon === 'bow') {
      if (!arrows || !Number.isFinite(range) || range < 1 || range > 18) return;
      const shot = { id: ++nextShot, ...launch(peer, yaw, range) };
      shots.add({ ...shot, start: time, age: 0 });
      broadcast({ type: 'arrow', ...shot, arrows: --arrows });
    } else return;
    peer.nextAttack = time + 550;
  }

  const flightTimer = setInterval(() => {
    if (!shots.size || startedAt === null || result) return;
    const time = now();
    for (const shot of shots) {
      const impact = advance(shot, (time - shot.start) / 1000,
        targets(), trees, boulders);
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
      releaseRabbit(peer);
      peer.line = null;
      hunt.escape(peer.id);
      peer.bodyId = drops.length;
      drops.push({ id: peer.bodyId, kind: 'body', playerId: peer.id, x: peer.x, z: peer.z });
    }
  }

  function revive(body, field) {
    const player = [...participants].find(p => p.id === body.playerId);
    if (!player || player.bodyId !== body.id) return;
    owners.set(body.id, null);
    player.bodyId = null;
    player.health = field ? 60 : 100;
    player.hunger = Math.max(40, player.hunger);
    player.protectedUntil = lastTick + 8;
    spawnPlayer(player, field ? body : null);
    announce('Player ' + player.id + ' is back!');
  }

  function help(peer, bandage) {
    const body = drops.find(d => d.kind === 'body' && !owners.has(d.id) && distance(peer, d) <= pickupRadius);
    if (!body) return;
    if (camp.safe(body)) revive(body, false);
    else if (bandage && camp.bandages) {
      camp.bandages--;
      revive(body, true);
    } else if (!bandage) owners.set(body.id, peer);
    else return;
    publish();
  }

  function checkCamp(peer) {
    peer.exposed = !camp.safe(peer);
    if (peer.exposed) return false;
    hunt.escape(peer.id);
    let changed = false;
    for (const [id, owner] of owners) {
      if (owner === peer && drops[id].kind === 'body') {
        revive(drops[id], false);
        changed = true;
      }
    }
    const rabbit = sites.find(s => s.carrier === peer.id);
    if (rabbit) {
      delete rabbit.carrier;
      rabbit.saved = true;
      camp.rescued++;
      announce(rabbit.name + ' is safe! +1 day each dawn');
      changed = true;
    }
    return changed;
  }

  function worldTick() {
    if (startedAt === null || result) return;
    const seconds = Math.floor((now() - startedAt) / 1000);
    if (seconds <= lastTick) return;
    let changed = false;
    // Run in order so a late timer can't grant dawn healing after a wipe.
    while (lastTick < seconds) {
      lastTick++;
      const players = [...participants].filter(p => p.socket && p.health);
      const lit = camp.fuel > 0;
      if (camp.tick(lastTick, players)) changed = true;
      if (grow(trees, lastTick)) changed = true;
      if (lit && !camp.fuel) {
        for (const peer of players) peer.exposed = true;
        changed = true;
      }
      if (players.some(p => !p.health)) {
        recordDeaths();
        changed = true;
        if (![...participants].some(p => p.health)) break;
      }
      if (lastTick % cycleSeconds === 0) {
        camp.sunrise(built.has('bed'));
        // A player who spends every starter rock on traps must still be
        // able to craft a pickaxe. Never duplicate a held or dropped stone.
        for (const stone of stones) {
          if (owners.get(stone.id) === null) {
            owners.delete(stone.id);
            drops[stone.id] = stone;
          }
        }
        if (built.has('bed')) {
          for (const peer of players) {
            if (peer.health && camp.safe(peer)) peer.health = Math.min(100, peer.health + 25);
          }
        }
        changed = true;
        if (camp.won) {
          result = 'won';
          break;
        }
      }
    }
    if (changed) return publish();
    // No terrain or inventories on the one-second clock.
    for (const peer of participants) {
      if (peer.socket?.readyState === WebSocket.OPEN) {
        peer.socket.send(JSON.stringify({
          type: 'vitals', elapsedMs: now() - startedAt,
          fuel: camp.fuel, health: peer.health, hunger: peer.hunger,
        }));
      }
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

  function publish() {
    const online = [...participants].filter(peer => peer.socket);
    const players = online.map(peer => peer.id);
    const offline = [...participants].filter(peer => !peer.socket && peer.health > 0)
      .map(peer => peer.id);
    const living = online.filter(peer => peer.health > 0).length;
    if (!participants.size) {
      startedAt = null;
      result = null;
    } else if (!living && !offline.length && !result) {
      result = 'lost';
    }
    const phase = startedAt === null ? 'lobby' : result ?? 'game';
    const elapsedMs = phase === 'game' ? now() - startedAt : undefined;
    const items = phase === 'game' ? drops.filter(item => !owners.has(item.id)) : undefined;
    const world = items && {
      trees: trees.filter(visible), ponds: ponds.filter(p => p.tier <= camp.tier),
      mounds: mounds.filter(visible), boulders: boulders.filter(visible),
      sites: sites.filter(site => site.tier <= camp.tier),
      fireTier: camp.tier, mapTier: camp.tier, camp: camp.snapshot(built.has('bed')),
      team: online.filter(p => p.health).map(carrierPose), living,
      workbench: { ...bench, recipes, ...(tier() === 3 && { arrows }), tier: tier(), built: [...built] },
    };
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
            ...world, health: peer.health, hunger: peer.hunger,
            ...(peer.bodyId != null && {
              rescue: carrier ? 'carried' : 'waiting',
              ...(watching && { carrier: carrierPose(carrier) }),
            }),
          }),
          ...(result && { daysSurvived: camp.days, camp: camp.snapshot(built.has('bed')) }),
          items, inventory, nextFish, pickupRadius: items ? pickupRadius : undefined,
        }));
        if (items && watching && carrier.lastWildlife) peer.socket.send(carrier.lastWildlife);
      }
    }
  }

  room.on('connection', (socket, req) => {
    expireOffline();
    worldTick();
    const resume = new URLSearchParams(req.url.split('?')[1]).get('resume');
    let peer = resume && [...participants].find(player => player.token === resume);
    if (peer) {
      // A phone may reconnect before the old connection misses its next ping.
      peer.socket?.terminate();
      releaseRabbit(peer);
      releaseBodies(peer);
      spawnPlayer(peer);
    } else {
      peer = { id: nextId++, token: resume ? randomUUID() : undefined };
      participants.add(peer);
      resetPlayer(peer);
    }
    peer.socket = socket;
    socket.alive = true;
    socket.on('pong', () => { socket.alive = true; });
    socket.on('error', () => socket.terminate());
    socket.on('message', (data, binary) => {
      if (binary || peer.socket !== socket) return;
      const message = data.toString();
      if (startedAt === null) {
        if (peer === participants.values().next().value && ['start', 'start_short'].includes(message)) {
          start(message === 'start_short');
        }
        return;
      }

      if (result) {
        if (message === 'restart') start(camp.short);
        return;
      }
      worldTick();
      if (!peer.health || result) return;

      // Positions come from local movement. Ownership and stack counts stay on the server.
      let request;
      try { request = JSON.parse(message); } catch { return; }
      if (!request) return;
      const { x, z } = request;
      if (!Number.isFinite(x) || !Number.isFinite(z) || radius(request) > camp.edge) return;
      if (request.type === 'position') {
        const before = carrierPose(peer);
        peer.x = x;
        peer.z = z;
        if (Number.isFinite(request.y)) peer.y = Math.min(2, Math.max(0, request.y));
        if (Number.isFinite(request.yaw)) peer.yaw = request.yaw % (2 * Math.PI);
        if (checkCamp(peer)) publish();
        checkLine(peer, now());
        if (x === before.x && z === before.z && peer.y === before.y && peer.yaw === before.yaw) return;
        const packet = JSON.stringify({ type: 'pose', ...carrierPose(peer) });
        for (const other of participants) {
          if (other !== peer && other.socket?.readyState === WebSocket.OPEN) other.socket.send(packet);
        }
        return;
      }
      // Allow a step between position reports and dropping a meter ahead.
      if (distance(request, peer) > 2) return;
      switch (request.type) {
        case 'attack': return attack(peer, request);
        case 'plant': return handleTree(peer, true);
        case 'feed': return feed(peer);
        case 'cook': return cook(peer);
        case 'eat':
          if (radius(peer) <= 4 && camp.eat(peer)) publish();
          return;
        case 'visit': return visit(peer, request.id);
        case 'bandage': return help(peer, true);
        case 'carry': return help(peer, false);
        case 'dig': return harvest(mounds, 'clay', 'shovel', peer.x, peer.z);
        case 'mine': return harvest(boulders, 'stone', 'pickaxe', peer.x, peer.z);
        case 'craft': return craft(peer, request);
        case 'cancel':
          if (peer.line) fishingUpdate(peer, 'idle');
          return;
        case 'hook':
          checkLine(peer, now());
          return hook(peer);
        case 'cast':
          if (peer.line || !built.has('fishing_pole')) return;
          peer.line = cast(ponds.filter(p => p.tier <= camp.tier), peer, request.targetX, request.targetZ, now());
          if (!peer.line) return fishingUpdate(peer, 'idle', { note: 'Aim at pond water' });
          return fishingUpdate(peer, 'cast', { x: peer.line.x, z: peer.line.z });
        case 'pickup': case 'collect': case 'drop': break;
        default: return;
      }
      if (request.type === 'drop') {
        for (const [id, owner] of owners) {
          if (owner !== peer || drops[id].kind !== request.kind) continue;
          owners.delete(id);
          const { origin, smallRock, ...item } = drops[id];
          drops[id] = { ...item, x, z };
          if (item.kind === 'body') {
            if (camp.safe(drops[id])) revive(drops[id], false);
          } else pickupLocks.set(id, { player: peer.id, until: now() + 2000 });
          publish();
          break;
        }
        return;
      }
      const before = owners.size;
      for (const item of drops) {
        const action = item.smallRock ? 'collect' : 'pickup';
        if (action !== request.type || item.kind === 'body') continue;
        if (!owners.has(item.id) && distance(peer, item) <= pickupRadius) {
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
      if (peer.token && startedAt !== null && !result) {
        releaseRabbit(peer);
        releaseBodies(peer);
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
    if (startedAt === null || result) return;
    const time = now();
    const players = [...participants].filter(p => p.health && p.socket?.readyState === WebSocket.OPEN);
    const delta = Math.min(0.25, (time - lastMove) / 1000);
    const elapsed = time - startedAt;
    const cycle = Math.floor(elapsed / (cycleSeconds * 1000));
    const nightStart = startedAt + (cycle * cycleSeconds + daySeconds) * 1000;
    const vulnerable = players.filter(p => lastTick >= p.protectedUntil);
    const wildlife = animals.filter(a => visible(a.home));
    const damaged = stepAnimals(wildlife, vulnerable, time, delta);
    // The first visitor keeps its distance even while the fire is out.
    const deerHit = hunt.step(vulnerable, time, delta, time >= nightStart ? nightStart : null,
      cycle === 0 ? camp.ringRadius : camp.safeRadius, trees, ponds, cycle === 0, camp.edge);
    wildlife.push(...camp.raiders);
    if (hunt.deer) wildlife.push(hunt.deer);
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
