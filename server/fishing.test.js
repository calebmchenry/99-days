import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import WebSocket from 'ws';
import { cast, generatePonds, rollFish } from './fishing.js';
import { generateTrees } from './forest.js';
import { createSession } from './session.js';
import { developmentTLS } from './tls.js';

test('ponds stay in their tier, clear of camp, trees, logs and each other', () => {
  let seed = 123;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const trees = generateTrees(5, random);
  const ponds = generatePonds(5, trees, random);
  assert.equal(ponds.length, 30);
  for (const [i, p] of ponds.entries()) {
    const r = Math.hypot(p.x, p.z);
    assert.ok(r - p.radius >= Math.max(11, (p.tier - 1) * 30));
    assert.ok(r + p.radius <= p.tier * 30);
    const distance = other => Math.hypot(p.x - other.x, p.z - other.z);
    assert.ok(trees.every(t => distance(t) >= p.radius + 2));
    assert.ok(ponds.slice(0, i).every(q => distance(q) >= p.radius + q.radius + 2));
  }
  const p = ponds[0];
  assert.equal(cast(ponds, { x: 0, z: 0 }, p.x, p.z, 0), undefined);
  assert.equal(cast(ponds, p, NaN, p.z, 0), undefined);
});

test('each deeper tier improves average quality and trophy odds', () => {
  let previous = 0;
  for (let tier = 1; tier <= 5; tier++) {
    const fish = Array.from({ length: 100 }, (_, i) => rollFish(tier, () => (i + 0.5) / 100));
    const score = fish.reduce((sum, f) => sum + f.quality, 0);
    assert.ok(score > previous);
    assert.equal(fish.filter(f => f.species === 'Sturgeon').length, [0, 0, 1, 5, 20][tier - 1]);
    previous = score;
  }
});

test('shared pole, private casts, cancellation, misses and a collectible catch', { timeout: 6000 }, async t => {
  const tls = developmentTLS([]);
  let now = 0;
  const server = createSession(tls, () => now, () => []);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  function join() {
    const socket = new WebSocket('wss://127.0.0.1:' + server.address().port + '/session', { ca: tls.cert });
    t.after(() => socket.terminate());
    return socket;
  }
  async function next(socket) {
    const [data] = await once(socket, 'message');
    return JSON.parse(data);
  }
  const a = join();
  await next(a);
  a.send('start');
  let game = await next(a);
  const pond = game.ponds[0];
  // Isolate the midair pickup check from unrelated wood pickups.
  const bank = Array.from({ length: 32 }, (_, i) => ({
    x: pond.x + Math.cos(i * Math.PI / 16) * (pond.radius + 0.5),
    z: pond.z + Math.sin(i * Math.PI / 16) * (pond.radius + 0.5),
  })).find(pos => game.items.every(item => Math.hypot(item.x - pos.x, item.z - pos.z) > 1.5));
  const send = (peer, type, args = {}) => peer.send(JSON.stringify({ type, ...bank, ...args }));
  const aim = { targetX: pond.x, targetZ: pond.z };
  send(a, 'cast', aim);
  while (game.inventory.wood < 2) {
    const { x, z } = game.items.find(item => item.kind === 'wood');
    send(a, 'pickup', { x, z });
    game = await next(a);
  }
  send(a, 'craft', { x: -2, z: 3, id: 'fishing_pole' });
  assert.deepEqual((await next(a)).workbench.built, ['fishing_pole']);
  const b = join();
  const pair = () => Promise.all([next(a), next(b)]);
  assert.deepEqual((await pair())[1].ponds, game.ponds);
  send(b, 'cast', { targetX: bank.x, targetZ: bank.z });
  assert.equal((await next(b)).state, 'idle');
  async function startCast() {
    send(b, 'cast', aim);
    assert.equal((await next(b)).state, 'cast');
  }
  await startCast();
  send(b, 'hook');
  assert.equal((await next(b)).note, 'Too early');
  await startCast();
  send(b, 'position', { x: pond.x + 13 });
  assert.equal((await next(b)).state, 'idle');
  await startCast();
  now += 9000;
  assert.equal((await next(b)).state, 'idle');
  await startCast();
  const timer = setInterval(() => {
    now += 500;
    send(b, 'position');
  }, 50);
  t.after(() => clearInterval(timer));
  assert.equal((await next(b)).state, 'bite');
  clearInterval(timer);
  const caught = new Promise(resolve => {
    b.on('message', function receive(packet) {
      const data = JSON.parse(packet);
      if (data.type === 'session') {
        b.off('message', receive);
        resolve(data);
      }
    });
  });
  const result = next(b);
  send(b, 'hook');
  const snapshots = [await next(a), await caught];
  const fish = snapshots[0].items.at(-1);
  assert.match((await result).note, new RegExp(fish.species));
  assert.deepEqual(fish, snapshots[1].items.at(-1));
  assert.equal(fish.kind, 'fish');
  assert.ok(fish.species && fish.quality >= 1);
  assert.equal(fish.origin.x, pond.x);
  assert.ok(Math.hypot(fish.x - bank.x, fish.z - bank.z) < 1.5);
  send(a, 'pickup');
  a.ping();
  await once(a, 'pong');
  now += 1200;
  send(b, 'pickup');
  const [other, angler] = await pair();
  assert.equal(other.inventory.fish, undefined);
  assert.equal(angler.inventory.fish, 1);
  assert.equal(angler.nextFish, fish.species);
  send(b, 'drop', { kind: 'fish' });
  assert.equal((await pair())[0].items.at(-1).species, fish.species);
});
