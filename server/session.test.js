import assert from 'node:assert/strict';
import { once } from 'node:events';
import { get } from 'node:https';
import test from 'node:test';
import WebSocket from 'ws';
import { createSession } from './session.js';
import { developmentTLS } from './tls.js';

test('one HTTPS port serves the Web export and runs a leader-controlled lobby', { timeout: 5000 }, async t => {
  const tls = developmentTLS([]);
  let now = 5000;
  const server = createSession(tls, () => now);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const host = '127.0.0.1:' + server.address().port;
  const options = { ca: tls.cert };
  const peers = [];
  t.after(() => {
    for (const peer of peers) peer.terminate();
    server.close();
  });

  for (const [path, type] of [
    ['/', 'text/html'], ['/index.js', 'text/javascript'],
    ['/index.wasm', 'application/wasm'], ['/index.pck', 'application/octet-stream'],
    ['/project.godot', null], ['/..%2ftls%2fcamp.key', null],
  ]) {
    const [response] = await once(get('https://' + host + path, options), 'response');
    assert.equal(response.statusCode, type ? 200 : 404);
    if (type) assert.equal(response.headers['content-type'].split(';')[0], type);
    response.destroy();
  }

  function join() {
    const peer = new WebSocket('wss://' + host + '/session', { ...options, origin: 'https://' + host });
    peers.push(peer);
    return peer;
  }
  async function session(peer, id, players, phase = 'lobby') {
    const [data] = await once(peer, 'message');
    const actual = JSON.parse(data);
    const expected = { type: 'session', id, phase, players, leader: players[0] };
    if (phase === 'game') {
      expected.elapsedMs = now - 5000;
      expected.fireTier = 1;
      expected.mapTier = 5;
      expected.health = 100;
      expected.living = players.length;
      expected.inventory = { wood: 0, stone: 0 };
      expected.pickupRadius = 1.5;
      expected.workbench = { x: -2, z: 3.5, radius: 3, tier: 1, built: [], recipes: actual.workbench.recipes };
      expected.ponds = actual.ponds;
      expected.mounds = actual.mounds;
      expected.boulders = actual.boulders;
      expected.trees = actual.trees;
      assert.equal(actual.trees.length, 450);
      expected.items = actual.items;
      assert.ok(actual.items.length > 0);
    }
    assert.deepEqual(actual, expected);
  }

  const first = join();
  await session(first, 1, [1]);
  const second = join();
  await Promise.all([session(first, 1, [1, 2]), session(second, 2, [1, 2])]);

  // A pong confirms the server processed the preceding command.
  second.send('start');
  second.ping();
  await once(second, 'pong');
  const third = join();
  await Promise.all([first, second, third].map((peer, i) => session(peer, i + 1, [1, 2, 3])));
  first.close();
  await Promise.all([session(second, 2, [2, 3]), session(third, 3, [2, 3])]);

  second.send('start');
  await Promise.all([session(second, 2, [2, 3], 'game'), session(third, 3, [2, 3], 'game')]);
  now += 210000;
  const late = join();
  await Promise.all([second, third, late].map((peer, i) => session(peer, i + 2, [2, 3, 4], 'game')));
  await Promise.all([second, third, late].map(peer => {
    peer.close();
    return once(peer, 'close');
  }));
  await session(join(), 5, [5]);
});

test('nearby drops stack privately and can only be claimed once', { timeout: 5000 }, async t => {
  const tls = developmentTLS([]);
  let now = 0;
  const server = createSession(tls, () => now);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  function join() {
    const peer = new WebSocket('wss://127.0.0.1:' + server.address().port + '/session', { ca: tls.cert });
    t.after(() => peer.terminate());
    return peer;
  }
  async function snapshot(peer) {
    const [data] = await once(peer, 'message');
    return JSON.parse(data);
  }
  const first = join();
  await snapshot(first);
  const second = join();
  await Promise.all([snapshot(first), snapshot(second)]);
  first.send('start');
  const [initial, shared] = await Promise.all([snapshot(first), snapshot(second)]);
  assert.equal(initial.trees.length, 450);
  assert.deepEqual(shared.trees, initial.trees);
  const logs = initial.items.filter(item => item.kind === 'wood');
  const stone = initial.items.find(item => item.kind === 'stone');
  const pickup = ({ x, z }) => JSON.stringify({ type: 'pickup', x, z });

  first.send(pickup(stone)); // Ground rocks require a deliberate collection.
  first.send(JSON.stringify({ type: 'collect', x: 0, z: 5 }));
  first.send(pickup({ x: null, z: logs[0].z }));
  first.send(pickup(logs[0]));
  second.send(pickup(logs[0]));
  const results = await Promise.all([snapshot(first), snapshot(second)]);
  const remaining = initial.items.filter(item => item.id !== logs[0].id);
  for (const result of results) assert.deepEqual(result.items, remaining);
  assert.equal(results[0].inventory.wood + results[1].inventory.wood, 1);
  const [winner, other] = results[0].inventory.wood ? [first, second] : [second, first];
  const late = join();
  const [, , joined] = await Promise.all([snapshot(winner), snapshot(other), snapshot(late)]);
  assert.deepEqual(joined.trees, initial.trees);
  assert.deepEqual(joined.items, remaining);
  assert.deepEqual(joined.inventory, { wood: 0, stone: 0 });

  for (const item of [logs[1], stone]) {
    winner.send(item.smallRock ? JSON.stringify({ type: 'collect', x: item.x, z: item.z }) : pickup(item));
    const [updated, observer] = await Promise.all([snapshot(winner), snapshot(other), snapshot(late)]);
    assert.deepEqual(updated.inventory, { wood: 2, stone: item === stone ? 1 : 0 });
    assert.deepEqual(observer.inventory, { wood: 0, stone: 0 });
  }
  winner.close();
  const pair = () => Promise.all([snapshot(other), snapshot(late)]);
  assert.deepEqual((await pair())[0].items, initial.items);
  const harvest = logs.filter(item => item.tree === 0);
  for (const item of harvest) {
    other.send(pickup(item));
    await pair();
  }
  now = 270000;
  const [day, observer] = await pair();
  assert.deepEqual(day.items, observer.items);
  assert.equal(day.inventory.wood, harvest.length);
  assert.deepEqual(day.items.filter(item => item.tree !== 0),
    initial.items.filter(item => item.tree !== 0));
  const fresh = day.items.filter(item => item.tree === 0);
  assert.ok(fresh.length >= 1 && fresh.length <= 3);
  assert.ok(fresh.every(item => item.id >= initial.items.length));

  const spot = { x: 0, z: 0 };
  const drop = JSON.stringify({ type: 'drop', kind: 'wood', ...spot });
  other.send(drop);
  const [dropped, visible] = await pair();
  assert.equal(dropped.inventory.wood, harvest.length - 1);
  assert.deepEqual(visible.items.find(item => item.id === harvest[0].id),
    { id: harvest[0].id, kind: 'wood', ...spot });
  // Wait for the server to handle the blocked attempt before the teammate tries.
  async function blockedPickup(peer) {
    let received = false;
    const onMessage = () => { received = true; };
    peer.on('message', onMessage);
    peer.send(pickup(spot));
    peer.ping();
    await once(peer, 'pong');
    peer.off('message', onMessage);
    assert.equal(received, false);
  }
  await blockedPickup(other);
  late.send(pickup(spot));
  const [, teammate] = await pair();
  assert.equal(teammate.inventory.wood, 1);
  late.send(drop);
  await pair();
  now += 1999;
  await blockedPickup(late);
  now += 1;
  late.send(pickup(spot));
  const [, reclaimed] = await pair();
  assert.equal(reclaimed.inventory.wood, 1);
});

test('night damage, team loss and a fresh shared restart', { timeout: 5000 }, async t => {
  const tls = developmentTLS([]);
  let now = 0;
  const server = createSession(tls, () => now);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  function join() {
    const peer = new WebSocket('wss://127.0.0.1:' + server.address().port + '/session', { ca: tls.cert });
    t.after(() => peer.terminate());
    return peer;
  }
  async function snapshot(peer) {
    const [data] = await once(peer, 'message');
    return JSON.parse(data);
  }
  async function position(peer, z) {
    peer.send(JSON.stringify({ type: 'position', x: 0, z }));
    peer.ping();
    await once(peer, 'pong');
  }
  const first = join();
  await snapshot(first);
  const second = join();
  const both = () => Promise.all([snapshot(first), snapshot(second)]);
  await both();
  first.send('start');
  const [initial] = await both();
  const log = initial.items.find(item => item.kind === 'wood');
  first.send(JSON.stringify({ type: 'pickup', x: log.x, z: log.z }));
  await both();
  await position(first, 11);
  await position(second, 10);
  now = 181000;
  const [hurt, safe] = await both();
  assert.equal(hurt.health, 95);
  assert.equal(safe.health, 100);
  await position(first, 4);
  now = 191000;
  await position(first, 11);
  now = 210000;
  const [dead, survivor] = await both();
  assert.equal(dead.health, 0);
  assert.equal(survivor.phase, 'game');
  assert.equal(survivor.living, 1);
  first.send('restart');
  first.send(JSON.stringify({ type: 'collect', x: 2.4, z: 4 }));
  now = 270000;
  await position(second, 11);
  now = 470000;
  for (const result of await both()) {
    assert.equal(result.phase, 'lost');
    assert.equal(result.daysSurvived, 1);
  }
  now = 810000;
  const late = join();
  for (const result of await Promise.all([snapshot(first), snapshot(second), snapshot(late)])) {
    assert.equal(result.daysSurvived, 1);
  }
  late.close();
  for (const result of await both()) assert.equal(result.daysSurvived, 1);
  second.send('restart');
  for (const fresh of await both()) {
    assert.equal(fresh.elapsedMs, 0);
    assert.equal(fresh.health, 100);
    assert.equal(fresh.living, 2);
    assert.equal(fresh.trees.length, 450);
    assert.notDeepEqual(fresh.trees, initial.trees);
    assert.ok(fresh.items.some(item => item.kind === 'wood'));
    assert.deepEqual(fresh.inventory, initial.inventory);
  }
  first.close();
  assert.equal((await snapshot(second)).living, 1);
  await position(second, 11);
  now += 280000;
  assert.equal((await snapshot(second)).daysSurvived, 0);
});

test('workbench spends private materials once and shares builds across camp', { timeout: 5000 }, async t => {
  const tls = developmentTLS([]);
  let now = 0;
  const server = createSession(tls, () => now);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  function join() {
    const peer = new WebSocket('wss://127.0.0.1:' + server.address().port + '/session', { ca: tls.cert });
    t.after(() => peer.terminate());
    return peer;
  }
  async function snapshot(peer) {
    const [data] = await once(peer, 'message');
    return JSON.parse(data);
  }
  const buyer = join();
  await snapshot(buyer);
  const friend = join();
  const pair = () => Promise.all([snapshot(buyer), snapshot(friend)]);
  await pair();
  buyer.send('start');
  let [state] = await pair();
  const craft = (id, x = -2) => JSON.stringify({ type: 'craft', id, x, z: 3.5 });
  buyer.send(craft('map'));
  const pickup = item => JSON.stringify({ type: item.smallRock ? 'collect' : 'pickup', x: item.x, z: item.z });
  while (state.inventory.wood < 13 || state.inventory.stone < 4) {
    const kind = state.inventory.wood < 13 ? 'wood' : 'stone';
    buyer.send(pickup(state.items.find(item => item.kind === kind)));
    [state] = await pair();
  }
  const rock = state.boulders[0];
  const mine = JSON.stringify({ type: 'mine', x: rock.x + 2, z: rock.z });
  buyer.send(mine); // Still missing the pickaxe.
  const mound = state.mounds[0];
  const dig = JSON.stringify({ type: 'dig', x: mound.x + 2, z: mound.z });
  buyer.send(dig); // Still missing the shovel.
  buyer.send(craft('bed'));
  buyer.send(craft('map', 12));
  buyer.send(craft('invalid'));
  friend.send(craft('upgrade'));
  friend.ping();
  await once(friend, 'pong');
  const built = [];
  for (const id of ['map', 'axe', 'upgrade', 'bed', 'pickaxe', 'shovel']) {
    const recipe = state.workbench.recipes.find(entry => entry.id === id);
    const before = state.inventory;
    buyer.send(craft(id));
    const [next, observer] = await pair();
    built.push(id);
    assert.deepEqual(next.workbench.built, built);
    assert.deepEqual(observer.workbench, next.workbench);
    assert.equal(next.workbench.tier, built.includes('upgrade') ? 2 : 1);
    assert.deepEqual(next.inventory, { wood: before.wood - recipe.wood, stone: before.stone - recipe.stone });
    assert.deepEqual(observer.inventory, { wood: 0, stone: 0 });
    buyer.send(craft(id));
    if (id === 'upgrade') buyer.send(craft('brick_oven')); // Stone alone cannot pay for the oven.
    state = next;
  }
  buyer.send(JSON.stringify({ type: 'dig', x: 0, z: 0 }));
  for (let hit = 1; hit <= 6; hit++) {
    buyer.send(dig);
    const [next, observer] = await pair();
    assert.deepEqual(next.mounds, observer.mounds);
    const left = next.mounds.find(m => m.id === mound.id);
    assert.equal(left?.clay, hit === 6 ? undefined : 6 - hit);
    assert.equal(next.items.filter(i => i.kind === 'clay').length, hit);
    state = next;
  }
  buyer.send(dig); // Exhausted.
  const piece = state.items.find(i => i.kind === 'clay');
  assert.equal(piece.origin.x, mound.x);
  buyer.send(pickup(piece)); // Still airborne.
  buyer.ping();
  await once(buyer, 'pong');
  now += 800;
  buyer.send(pickup(piece));
  [state] = await pair();
  assert.equal(state.inventory.clay, 6);
  buyer.send(craft('brick_oven')); // Missing stone.
  buyer.send(pickup(state.items.find(i => i.kind === 'stone')));
  await pair();
  buyer.send(craft('brick_oven'));
  const [paid, shared] = await pair();
  assert.equal(paid.inventory.clay, 2);
  assert.equal(paid.inventory.stone, 0);
  assert.ok(shared.workbench.built.includes('brick_oven'));
  state = paid;
  buyer.send(JSON.stringify({ type: 'mine', x: 0, z: 0 }));
  for (let hit = 1; hit <= 6; hit++) {
    friend.send(mine);
    const [next, observer] = await pair();
    assert.deepEqual(next.boulders, observer.boulders);
    assert.equal(next.boulders.find(b => b.id === rock.id)?.stone, hit === 6 ? undefined : 6 - hit);
    assert.equal(next.items.filter(i => i.kind === 'stone').length, hit);
    state = next;
  }
  const chip = state.items.find(i => i.kind === 'stone');
  assert.equal(chip.origin.x, rock.x);
  buyer.send(mine); // Exhausted.
  buyer.send(pickup(chip));
  buyer.ping();
  await once(buyer, 'pong');
  now += 800;
  buyer.send(pickup(chip));
  [state] = await pair();
  assert.equal(state.inventory.stone, 6);
  assert.equal(state.pickupRadius, 1.5);
  const late = join();
  const [, joined] = await Promise.all([pair(), snapshot(late)]);
  assert.deepEqual(joined.workbench, state.workbench);
  buyer.send(JSON.stringify({ type: 'position', x: 11, z: 0 }));
  buyer.ping();
  await once(buyer, 'pong');
  now = 186000;
  buyer.send(JSON.stringify({ type: 'position', x: 0, z: 0 }));
  assert.equal((await snapshot(buyer)).health, 70);
  buyer.ping();
  await once(buyer, 'pong');
  now = 270000;
  buyer.send('{}');
  const morning = await snapshot(buyer);
  assert.equal(morning.health, 95);
  assert.equal(morning.items.filter(item => item.kind === 'stone').length, 0);
});

test('a phone resumes at safety with its own supplies until the grace period expires', { timeout: 5000 }, async t => {
  const tls = developmentTLS([]);
  let now = 0;
  const server = createSession(tls, () => now);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  function join(token = 'new') {
    const socket = new WebSocket(`wss://127.0.0.1:${server.address().port}/session?resume=${token}`, { ca: tls.cert });
    t.after(() => socket.terminate());
    return socket;
  }
  async function snapshot(socket) {
    const [data] = await once(socket, 'message');
    return JSON.parse(data);
  }

  const first = join();
  const { token, id } = await snapshot(first);
  assert.ok(token);
  first.send('start');
  const initial = await snapshot(first);
  first.close();
  await once(first, 'close');
  now = 10000;
  const phone = join(token);
  const solo = await snapshot(phone);
  assert.equal(solo.elapsedMs, now);
  assert.deepEqual(solo.trees, initial.trees);
  const friend = join();
  const [, other] = await Promise.all([snapshot(phone), snapshot(friend)]);
  assert.notEqual(token, other.token);
  const stone = initial.items.find(item => item.kind === 'stone');
  phone.send(JSON.stringify({ type: 'collect', x: stone.x, z: stone.z }));
  const [loaded] = await Promise.all([snapshot(phone), snapshot(friend)]);
  assert.equal(loaded.inventory.stone, 1);
  phone.send(JSON.stringify({ type: 'position', x: 15, z: 0 }));
  phone.ping();
  await once(phone, 'pong');
  now = 181000;
  const [hurt] = await Promise.all([snapshot(phone), snapshot(friend)]);
  assert.equal(hurt.health, 95);
  phone.terminate();
  const away = await snapshot(friend);
  assert.deepEqual(away.offline, [id]);
  assert.equal(away.living, 1);
  assert.ok(!away.items.some(item => item.id === stone.id));

  now += 30000;
  const back = join(token);
  const [resumed, together] = await Promise.all([snapshot(back), snapshot(friend)]);
  assert.equal(resumed.id, id);
  assert.equal(resumed.health, 95);
  assert.deepEqual(resumed.inventory, loaded.inventory);
  assert.equal(resumed.elapsedMs, now);
  assert.equal(together.living, 2);
  assert.equal(together.offline, undefined);

  const replacement = join(token);
  const [fresh] = await Promise.all([snapshot(replacement), snapshot(friend), once(back, 'close')]);
  assert.deepEqual(fresh.players, [id, other.id]);
  replacement.terminate();
  await snapshot(friend);
  now += 61000;
  const expired = await snapshot(friend);
  assert.ok(expired.items.some(item => item.id === stone.id));
  const newcomer = await snapshot(join(token));
  assert.notEqual(newcomer.id, id);
  assert.equal(newcomer.inventory.stone, 0);
});

test('wildlife attacks by day and stacks with night exposure', { timeout: 5000 }, async t => {
  const tls = developmentTLS([]);
  let now = 0;
  const home = { x: 42, z: 0 };
  const server = createSession(tls, () => now, () => [
    { id: 0, kind: 'wolf', home, ...home, nextHit: 0 },
  ]);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const peer = new WebSocket('wss://127.0.0.1:' + server.address().port + '/session', { ca: tls.cert });
  t.after(() => {
    peer.terminate();
    server.close();
  });
  const packets = [];
  peer.on('message', data => packets.push(JSON.parse(data)));
  async function next() {
    if (!packets.length) await once(peer, 'message');
    return packets.shift();
  }
  await next();
  peer.send('start');
  assert.equal((await next()).health, 100);
  peer.send(JSON.stringify({ type: 'position', ...home }));
  assert.equal((await next()).health, 90);
  assert.deepEqual((await next()).animals, [{ id: 0, kind: 'wolf', ...home, chasing: true }]);
  now = 181000;
  assert.equal((await next()).health, 85);
  assert.equal((await next()).health, 75);
  peer.send(JSON.stringify({ type: 'position', x: 0, z: 5 }));
  assert.deepEqual((await next()).animals, []);
});

test('both phones see the same night deer and only its target gets a warning', { timeout: 5000 }, async t => {
  const tls = developmentTLS([]);
  let now = 0;
  const server = createSession(tls, () => now, () => []);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  async function join() {
    const peer = new WebSocket('wss://127.0.0.1:' + server.address().port + '/session', { ca: tls.cert });
    t.after(() => peer.terminate());
    await once(peer, 'message');
    return peer;
  }
  async function wildlife(peer) {
    while (true) {
      const [data] = await once(peer, 'message');
      const packet = JSON.parse(data);
      if (packet.type === 'wildlife') return packet.animals;
    }
  }
  const first = await join();
  const second = await join();
  first.send('start');
  await once(second, 'message');
  now = 194000;
  for (const [peer, x] of [[first, 11], [second, 10]]) {
    peer.send(JSON.stringify({ type: 'position', x, z: 0 }));
    peer.ping();
    await once(peer, 'pong');
  }
  now = 195000;
  const [[deer], [seen]] = await Promise.all([wildlife(first), wildlife(second)]);
  assert.equal(deer.kind, 'deer');
  assert.equal(deer.chasing, true);
  assert.deepEqual(seen, { ...deer, chasing: false });
  first.send(JSON.stringify({ type: 'position', x: 10, z: 0 }));
  first.ping();
  await once(first, 'pong');
  now += 250;
  const [retreat] = await wildlife(first);
  assert.equal(retreat.chasing, false);
  assert.ok(Math.hypot(retreat.x, retreat.z) > Math.hypot(deer.x, deer.z));
  now = 270000;
  assert.deepEqual(await wildlife(first), []);
});

test('only bodies carried and dropped inside camp revive at sunrise', { timeout: 5000 }, async t => {
  const tls = developmentTLS([]);
  let now = 0;
  const server = createSession(tls, () => now, () => []);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  async function join() {
    const socket = new WebSocket('wss://127.0.0.1:' + server.address().port + '/session', { ca: tls.cert });
    t.after(() => socket.terminate());
    socket.on('message', data => {
      const packet = JSON.parse(data);
      if (packet.type === 'session') socket.state = packet;
    });
    await once(socket, 'message');
    return socket;
  }
  async function send(socket, type, z) {
    socket.send(type === 'start' ? type : JSON.stringify({ type, x: 0, z, kind: 'body' }));
    socket.ping();
    await once(socket, 'pong');
  }
  const fallen = await join();
  const helper = await join();
  const bodies = () => helper.state.items.filter(item => item.kind === 'body');
  await send(fallen, 'start');
  await send(fallen, 'position', 12);
  now = 200000;
  await send(helper, 'position', 5);
  assert.deepEqual(bodies().map(b => [b.playerId, b.x, b.z]), [[1, 0, 12]]);
  await send(helper, 'carry', 12);
  await send(helper, 'position', 12);
  await send(helper, 'pickup', 12);
  await send(helper, 'collect', 12);
  assert.equal(bodies().length, 1);
  await send(helper, 'carry', 12);
  assert.equal(helper.state.inventory.body, 1);
  assert.equal(bodies().length, 0);
  await send(fallen, 'position', 5);
  assert.deepEqual(fallen.state.carrier, { id: helper.state.id, x: 0, y: 0, z: 12, yaw: 0 });
  assert.equal(helper.state.carrier, undefined);
  const movement = once(fallen, 'message');
  helper.send(JSON.stringify({ type: 'position', x: 1, y: 0.8, z: 11, yaw: 1.2 }));
  assert.deepEqual(JSON.parse((await movement)[0]), {
    type: 'carrier', id: helper.state.id, x: 1, y: 0.8, z: 11, yaw: 1.2,
  });
  await send(helper, 'position', 5);
  now = 270000;
  await send(fallen, 'position', 5);
  assert.equal(fallen.state.rescue, 'carried');
  await send(helper, 'position', 10);
  await send(helper, 'drop', 11);
  now = 540000;
  await send(helper, 'position', 10);
  assert.equal(helper.state.living, 1);
  assert.equal(bodies()[0].z, 11);
  await send(helper, 'carry', 10);
  await send(helper, 'drop', 10);
  await send(helper, 'carry', 10);
  assert.equal(bodies()[0].ready, true);
  await send(fallen, 'position', 5);
  assert.equal(fallen.state.rescue, 'safe');
  assert.equal(fallen.state.carrier, undefined);
  assert.equal(fallen.state.health, 0);
  now = 810000;
  await send(fallen, 'position', 5);
  assert.equal(fallen.state.health, 100);
  assert.equal(fallen.state.living, 2);
  assert.equal(fallen.state.items.some(item => item.kind === 'body'), false);

  // A second death and a failed rescue leave both players recoverable.
  const third = await join();
  await send(fallen, 'position', 12);
  now = 1010000;
  await send(helper, 'position', 12);
  await send(helper, 'carry', 12);
  await send(helper, 'position', 18);
  now = 1030000;
  await send(third, 'position', 18);
  assert.deepEqual(third.state.items.filter(i => i.kind === 'body').map(i => i.z), [18, 18]);
  await send(third, 'carry', 18);
  assert.equal(third.state.inventory.body, 1);
  await send(third, 'carry', 18);
  assert.equal(third.state.inventory.body, 2);
  await Promise.all([send(fallen, 'position', 5), send(helper, 'position', 5)]);
  assert.equal(fallen.state.carrier.id, third.state.id);
  assert.equal(helper.state.carrier.id, third.state.id);
  await send(third, 'position', 5);
  await send(third, 'drop', 6);
  await send(third, 'drop', 6);
  now = 1080000;
  await send(third, 'position', 5);
  assert.equal(third.state.living, 3);
});
