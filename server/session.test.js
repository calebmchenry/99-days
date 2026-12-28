import { party } from './playtest.js';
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
    ['/', 'text/html'], ['/game.html', 'text/html'], ['/index.js', 'text/javascript'],
    ['/index.wasm', 'application/wasm'], ['/index.pck', 'application/octet-stream'],
    ['/project.godot', null], ['/..%2ftls%2fcamp.key', null],
  ]) {
    const [response] = await once(get('https://' + host + path, options), 'response');
    assert.equal(response.statusCode, type ? 200 : 404);
    if (type) assert.equal(response.headers['content-type'].split(';')[0], type);
    if (type === 'text/html') {
      let html = '';
      for await (const chunk of response) html += chunk;
      assert.match(html, path === '/' ? /<iframe [^>]*src="game\.html"/ : /<canvas id="canvas"/);
    }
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
      expected.mapTier = 1;
      expected.hunger = 100;
      expected.team = actual.team;
      expected.camp = actual.camp;
      expected.sites = [];
      expected.health = 100;
      expected.living = players.length;
      expected.inventory = { wood: 0, stone: 0 };
      expected.pickupRadius = 1.5;
      expected.workbench = { x: -2, z: 3.5, radius: 3, tier: 1, built: ['axe'], recipes: actual.workbench.recipes };
      expected.ponds = actual.ponds;
      expected.mounds = actual.mounds;
      expected.boulders = actual.boulders;
      expected.trees = actual.trees;
      assert.ok(actual.trees.length > 0);
      assert.ok(actual.trees.every(t => Math.hypot(t.x, t.z) <= 30));
      assert.equal(actual.camp.fuel, 0);
      assert.deepEqual(actual.team.map(p => p.id), players);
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

  const late = join();
  await Promise.all([second, third, late].map((peer, i) => session(peer, i + 2, [2, 3, 4], 'game')));
  await Promise.all([second, third, late].map(peer => {
    peer.close();
    return once(peer, 'close');
  }));
  await session(join(), 5, [5]);
});

const fire = { x: 0, z: 1 };
const outside = { x: 12, z: 0 };
const options = { timeout: 7000 };

test('chop together, claim one harvest, replant, share fuel and unlock a larger forest', options, async t => {
  const { join, advance } = await party(t);
  const a = await join();
  const b = await join();
  await b.send('start');
  assert.equal(a.state.phase, 'lobby');
  await a.send('start');
  assert.equal(a.state.items.some(i => i.kind === 'wood'), false);
  assert.deepEqual(a.state.trees, b.state.trees);
  const tree = a.state.trees[0];
  await a.send({ type: 'attack', weapon: 'axe', yaw: 0, x: tree.x, z: tree.z });
  assert.equal(a.state.trees[0].hits, undefined);
  await a.chop(tree);
  await a.chop(tree); // Still swinging.
  assert.equal(b.state.trees[0].hits, 1);
  await b.chop(tree);
  assert.equal(a.state.trees[0].hits, 2);
  await advance(400);
  await a.chop(tree);
  await b.chop(tree);
  assert.equal(b.state.items.filter(i => i.kind === 'wood').length, 4);
  await a.act('pickup', tree); // Logs still airborne.
  assert.equal(a.state.inventory.wood, 0);
  await advance(750);
  await Promise.all([a.act('pickup', tree), b.act('pickup', tree)]);
  assert.equal(a.state.inventory.wood + b.state.inventory.wood, 4);
  assert.deepEqual(a.state.items, b.state.items);
  const [winner, helper] = a.state.inventory.wood ? [a, b] : [b, a];
  await helper.act('plant', tree);
  assert.ok(winner.state.trees[0].planted);
  await winner.act('feed', outside);
  await helper.act('feed', fire);
  assert.equal(a.state.camp.fuel, 0);
  await winner.act('feed', fire);
  assert.equal(helper.state.camp.fuel, 90);
  await winner.act('drop', fire, { kind: 'wood' });
  await winner.act('pickup', fire);
  assert.equal(winner.state.inventory.wood, 2);
  await helper.act('pickup', fire);
  assert.equal(helper.state.inventory.wood, 1);
  await helper.act('feed', fire);
  const beyond = { x: 42, z: 0 };
  await winner.move(beyond);
  assert.notEqual(helper.latest('pose').x, 42);
  await winner.act('feed', fire);
  assert.equal(helper.state.camp.fuel, 270);
  assert.equal(helper.state.fireTier, 1);
  assert.equal(helper.state.camp.nextTier, 8);
  await helper.feed(4);
  assert.equal(winner.state.camp.logs, 7);
  assert.equal(winner.state.mapTier, 1);
  assert.equal(winner.state.sites.length, 0);
  await helper.upgradeFire();
  assert.equal(helper.state.fireTier, 2);
  assert.equal(helper.state.mapTier, 2);
  assert.equal(helper.state.sites.length, 3);
  assert.equal(helper.state.camp.fuel, 315);
  assert.equal(winner.state.camp.nextTier, 20);
  assert.deepEqual(helper.state.trees, winner.state.trees);
  await winner.move({ ...beyond, y: 0.8, yaw: 1.2 });
  assert.deepEqual(helper.latest('pose'), { type: 'pose', id: winner.state.id, ...beyond, y: 0.8, yaw: 1.2 });
  await advance(45000);
  assert.equal(helper.state.camp.fuel, 270);
  assert.equal(helper.state.trees.find(t => t.x === tree.x).regrow, undefined);
  const late = await join();
  assert.deepEqual(late.state.camp, winner.state.camp);
  assert.deepEqual(late.state.sites, winner.state.sites);
  assert.deepEqual(late.state.trees, winner.state.trees);
  assert.equal(late.state.team.length, 3);
  await winner.act('drop', fire, { kind: 'wood' });
  await advance(1999);
  await winner.act('pickup', fire);
  assert.equal(winner.state.inventory.wood, 0);
  await advance(1);
  await winner.act('pickup', fire);
  assert.equal(winner.state.inventory.wood, 1);
});

test('three idle players survive the gentle first night but cannot wait out 99 nights', options, async t => {
  const { join, advance } = await party(t);
  const leader = await join();
  const team = [leader, await join(), await join()];
  await leader.send('start');
  const trees = leader.state.trees;
  await advance(200000);
  for (const p of team) {
    assert.equal(p.state.health, 80);
    const deer = (await p.wait('wildlife')).animals.find(a => a.kind === 'deer');
    assert.equal(deer.chasing, false);
    assert.equal(deer.watching, true);
    assert.ok(Math.hypot(deer.x, deer.z) > 11);
  }
  await advance(70000);
  assert.equal(leader.state.health, 10);
  assert.equal(leader.state.camp.nights, 1);
  await advance(99 * 270000);
  for (const p of team) {
    assert.equal(p.state.phase, 'lost');
    assert.equal(p.state.daysSurvived, 1);
  }
  const late = await join();
  assert.equal(late.state.daysSurvived, 1);
  await late.close();
  await leader.send('restart');
  for (const p of team) {
    assert.equal(p.state.health, 100);
    assert.equal(p.state.hunger, 100);
    assert.equal(p.state.elapsedMs, 0);
    assert.equal(p.state.living, 3);
    assert.notDeepEqual(p.state.trees, trees);
    assert.equal(p.state.camp.logs, 0);
  }
});

test('workbench spends private materials once and shares tools, bed, deposits and oven', options, async t => {
  const { join, advance, time } = await party(t);
  const buyer = await join();
  const friend = await join();
  await buyer.send('start');
  await buyer.upgradeFire();
  await buyer.wood(12);
  await buyer.stones(4);
  const mound = buyer.state.mounds[0];
  const rock = buyer.state.boulders[0];
  await buyer.act('mine', rock);
  await buyer.act('dig', mound);
  await buyer.craft('bed');
  await buyer.act('craft', outside, { id: 'map' });
  await buyer.craft('invalid');
  await friend.craft('upgrade');
  const built = ['axe'];
  for (const id of ['map', 'upgrade', 'bed', 'pickaxe', 'shovel']) {
    const recipe = buyer.state.workbench.recipes.find(entry => entry.id === id);
    const before = buyer.state.inventory;
    await buyer.craft(id);
    await buyer.craft(id);
    built.push(id);
    assert.deepEqual(buyer.state.workbench.built, built);
    assert.deepEqual(friend.state.workbench, buyer.state.workbench);
    assert.equal(buyer.state.workbench.tier, built.includes('upgrade') ? 2 : 1);
    assert.deepEqual(buyer.state.inventory,
      { wood: before.wood - recipe.wood, stone: before.stone - (recipe.stone ?? 0) });
    assert.deepEqual(friend.state.inventory, { wood: 0, stone: 0 });
  }
  await buyer.craft('brick_oven');
  assert.ok(!buyer.state.workbench.built.includes('brick_oven'));
  for (const [deposit, list, kind, action] of [
    [mound, 'mounds', 'clay', 'dig'], [rock, 'boulders', 'stone', 'mine'],
  ]) {
    const spot = { x: deposit.x - Math.sign(deposit.x) * 1.5, z: deposit.z };
    for (let hit = 1; hit <= 6; hit++) {
      await friend.act(action, spot);
      const state = buyer.state;
      assert.deepEqual(state[list], friend.state[list]);
      assert.equal(state[list].find(d => d.id === deposit.id)?.[kind], hit === 6 ? undefined : 6 - hit);
      assert.equal(state.items.filter(i => i.origin && i.kind === kind).length, hit);
    }
    await friend.act(action, spot);
    const piece = buyer.state.items.find(i => i.origin && i.kind === kind);
    assert.equal(piece.origin.x, deposit.x);
    await buyer.act('pickup', piece);
    await advance(800);
    await buyer.act('pickup', piece);
    assert.equal(buyer.state.inventory[kind], kind === 'stone' ? 7 : 6);
  }
  await buyer.craft('brick_oven');
  assert.equal(buyer.state.inventory.clay, 2);
  assert.ok(friend.state.workbench.built.includes('brick_oven'));
  assert.deepEqual((await join()).state.workbench, buyer.state.workbench);
  await buyer.move(outside);
  await advance(210000 - time());
  assert.equal(buyer.state.health, 70);
  await buyer.move(fire);
  await advance(60000);
  assert.equal(buyer.state.health, 95);
  assert.equal(buyer.state.camp.days, 2);
  assert.equal(buyer.state.camp.nights, 1);
  assert.equal(buyer.state.items.filter(item => item.smallRock).length, 5);
});

test('a phone resumes with its own supplies and vitals until the grace period expires', options, async t => {
  const { join, advance, time } = await party(t);
  const first = await join('new');
  const { token, id } = first.state;
  assert.ok(token);
  await first.send('start');
  const friend = await join('new');
  assert.notEqual(token, friend.state.token);
  await first.feed(3);
  const stone = first.state.items.find(i => i.smallRock);
  await first.act('pickup', stone);
  assert.equal(first.state.inventory.stone, 0);
  await first.act('collect', stone);
  await first.move(outside);
  await advance(181000 - time());
  assert.equal(first.state.health, 99);
  await first.close();
  assert.deepEqual(friend.state.offline, [id]);
  assert.equal(friend.state.living, 1);
  assert.ok(!friend.state.items.some(item => item.id === stone.id));
  await advance(30000);
  const back = await join(token);
  assert.equal(back.state.id, id);
  assert.equal(back.state.health, 99);
  assert.equal(back.state.hunger, first.state.hunger);
  assert.deepEqual(back.state.inventory, first.state.inventory);
  assert.equal(back.state.elapsedMs, time());
  assert.equal(friend.state.living, 2);
  assert.equal(friend.state.offline, undefined);
  const replacement = await join(token);
  assert.deepEqual(replacement.state.players, [id, friend.state.id]);
  await replacement.close();
  await advance(61000);
  const newcomer = await join(token);
  assert.ok(friend.state.items.some(item => item.id === stone.id));
  assert.notEqual(newcomer.state.id, id);
  assert.equal(newcomer.state.inventory.stone, 0);
});

test('wildlife respects the fog, bites by day and stacks with night exposure', options, async t => {
  const home = { x: 42, z: 0 };
  const { join, time, advance } = await party(t, () => [
    { id: 0, kind: 'wolf', home, ...home, nextHit: 0 },
  ]);
  const p = await join();
  await p.send('start');
  await p.move(home);
  await p.upgradeFire();
  await p.move(home);
  const wolves = await p.wait('wildlife');
  assert.deepEqual(wolves.animals, [{ id: 0, kind: 'wolf', ...home, chasing: true }]);
  assert.equal(p.state.health, 90);
  p.packets.length = 0;
  await advance(181000 - time());
  await p.wait('session');
  assert.equal(p.state.health, 79);
  p.packets.length = 0;
  await p.move(fire);
  // The forest view (wolf and possibly the approaching deer) can arrive
  // just after the bite. Wait for the update from back at camp.
  const back = await p.wait('wildlife', view => !view.animals.some(a => a.kind === 'wolf'));
  assert.deepEqual(back.animals.map(a => a.kind), ['deer']);
});

test('later hunts warn only the target and retreat when the player reaches firelight', options, async t => {
  const { join, advance, time } = await party(t);
  const a = await join();
  const b = await join();
  await a.send('start');
  await a.upgradeFire();
  await advance(270000 - time());
  await a.upgradeFire();
  await advance(464000 - time());
  await a.move({ x: 13, z: 0 });
  await b.move({ x: 12, z: 0 });
  a.packets.length = b.packets.length = 0;
  await advance(1000);
  const [deer] = (await a.wait('wildlife')).animals;
  const [seen] = (await b.wait('wildlife')).animals;
  assert.equal(deer.kind, 'deer');
  assert.equal(deer.chasing, true);
  assert.deepEqual(seen, { ...deer, chasing: false });
  await a.move({ x: 12, z: 0 });
  a.packets.length = 0;
  await advance(250);
  const [retreat] = (await a.wait('wildlife')).animals;
  assert.equal(retreat.chasing, false);
  assert.ok(Math.hypot(retreat.x, retreat.z) > Math.hypot(deer.x, deer.z));
  a.packets.length = 0;
  await advance(540000 - time());
  assert.deepEqual((await a.wait('wildlife')).animals, []);
});

test('carry, drop, spectator movement, immediate camp revival and field bandages', options, async t => {
  const { join, advance, time } = await party(t);
  const fallen = await join();
  const helper = await join();
  const third = await join();
  await fallen.send('start');
  await helper.upgradeFire();
  const spot = { x: 0, z: 16 };
  await fallen.move(spot);
  await third.move(spot);
  await advance(270000 - time());
  await helper.upgradeFire();
  await advance(455000 - time());
  const bodies = () => helper.state.items.filter(i => i.kind === 'body');
  assert.deepEqual(bodies().map(i => i.playerId), [1, 3]);
  await helper.send({ type: 'carry', ...spot });
  await helper.act('pickup', spot);
  await helper.act('collect', spot);
  assert.equal(bodies().length, 2);
  await helper.act('carry', spot);
  assert.equal(helper.state.inventory.body, 1);
  assert.equal(fallen.state.rescue, 'carried');
  assert.deepEqual(fallen.state.carrier, { id: helper.state.id, ...spot, y: 0, yaw: 0 });
  const pose = { x: 1, y: 0.8, z: 15, yaw: 1.2 };
  await helper.move(pose);
  assert.deepEqual(fallen.latest('pose'), { type: 'pose', id: helper.state.id, ...pose });
  await helper.act('drop', spot, { kind: 'body' });
  assert.equal(bodies().length, 2);
  await helper.act('bandage', spot);
  assert.equal(fallen.state.health, 60);
  assert.equal(helper.state.camp.bandages, 1);
  assert.deepEqual(fallen.state.team.find(p => p.id === 1), { id: 1, ...spot, y: 0, yaw: 0 });
  await helper.act('carry', spot);
  assert.equal(third.state.rescue, 'carried');
  await helper.move({ x: 0, z: 12 });
  assert.equal(third.state.health, 100);
  assert.equal(third.state.living, 3);
  assert.equal(bodies().length, 0);
  assert.equal(helper.state.inventory.body, undefined);
  await advance(5000);
  assert.equal(fallen.state.health, 60);
});

test('a fallen rescuer releases both bodies and one teammate can bring both home', options, async t => {
  const { join, advance, time } = await party(t);
  const a = await join();
  const b = await join();
  const c = await join();
  await a.send('start');
  await c.feed(3);
  const spot = { x: 0, z: 15 };
  await a.move(spot);
  await advance(230000 - time());
  await b.move(spot);
  await advance(270000 - time());
  await c.feed(4);
  await advance(455000 - time());
  await b.act('carry', spot);
  const next = { x: 0, z: 18 };
  await b.move(next);
  await advance(25000);
  assert.deepEqual(c.state.items.filter(i => i.kind === 'body').map(i => i.z), [18, 18]);
  await c.act('carry', next);
  await c.act('carry', next);
  assert.equal(c.state.inventory.body, 2);
  assert.equal(a.state.carrier.id, c.state.id);
  assert.equal(b.state.carrier.id, c.state.id);
  await c.move(fire);
  assert.equal(c.state.living, 3);
});
