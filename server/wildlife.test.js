import assert from 'node:assert/strict';
import test from 'node:test';
import { generateTrees } from './forest.js';
import { NightHunt, mapTier, spawnAnimals, stepAnimals, nearbyAnimals } from './wildlife.js';

test('animal density grows with area-adjusted depth and bears dominate the outer ring', () => {
  let seed = 99;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const trees = generateTrees(mapTier, random);
  for (let run = 0; run < 20; run++) {
    const rings = Array.from({ length: mapTier }, () => []);
    for (const a of spawnAnimals(trees, random)) {
      assert.ok(trees.every(t => Math.hypot(a.x - t.x, a.z - t.z) >= 2));
      rings[Math.floor(Math.hypot(a.x, a.z) / 30)].push(a.kind);
    }
    assert.equal(rings[0].length, 0);
    let density = 0;
    for (let i = 1; i < rings.length; i++) {
      const next = rings[i].length / ((i + 1) ** 2 - i ** 2);
      assert.ok(next > density);
      density = next;
      assert.ok(rings[i].includes('wolf'));
      assert.equal(rings[i].includes('bear'), i >= 3);
    }
    const bearShare = ring => ring.filter(kind => kind === 'bear').length / ring.length;
    assert.ok(bearShare(rings[3]) < 0.5);
    assert.ok(bearShare(rings[4]) > 0.5);
  }
});

test('pursuit is shared, targets the closest survivor and stops at the species boundary', () => {
  for (const [kind, edge, damage] of [['wolf', 30, 10], ['bear', 90, 25]]) {
    const home = { x: edge + 5, z: 0 };
    const animal = { id: 0, ...home, kind, home, nextHit: 0 };
    const near = { id: 1, x: edge, z: 0, health: 100 };
    const far = { id: 2, x: edge + 12, z: 0, health: 100 };
    const tick = ms => stepAnimals([animal], [far, near], ms, 0.25);
    tick(0);
    assert.ok(animal.x < home.x);
    assert.equal(nearbyAnimals([animal], near)[0].chasing, true);
    assert.equal(nearbyAnimals([animal], far)[0].chasing, false);
    for (let ms = 250; ms <= 1500; ms += 250) tick(ms);
    assert.equal(near.health, 100 - damage);
    assert.equal(far.health, 100);
    near.x -= 0.1;
    far.health = 0;
    for (let ms = 3000; ms <= 5000; ms += 250) tick(ms);
    assert.equal(near.health, 100 - damage);
    assert.equal(animal.x, home.x);
    assert.equal(animal.target, undefined);
  }
});

test('the first visitor walks a clear path, watches from outside each ring and leaves at dawn', () => {
  const hunt = new NightHunt();
  const trees = [{ x: 15.6, z: -9 }];
  const ponds = [{ x: -15.6, z: -9, radius: 4 }];
  const players = [{ id: 1, x: 0, z: 0, health: 100 }, { id: 2, x: 12, z: 0, health: 100, exposed: true }];
  let ring = 10;
  const tick = ms => {
    assert.equal(hunt.step(players, ms, 0.25, 0, ring, trees, ponds, true, 30), false);
    const deer = hunt.deer;
    assert.ok(Math.hypot(deer.x - trees[0].x, deer.z - trees[0].z) >= 2);
    assert.ok(Math.hypot(deer.x - ponds[0].x, deer.z - ponds[0].z) >= 5);
    for (const player of players) {
      const [seen] = nearbyAnimals([deer], player);
      assert.ok(seen.watching && !seen.chasing);
      assert.equal(player.health, 100);
    }
    return Math.hypot(deer.x, deer.z);
  };
  let distance = tick(0);
  assert.ok(distance > 22 && distance < 30);
  for (let ms = 250; ms <= 12000; ms += 250) {
    const next = tick(ms);
    assert.ok(next <= distance && next >= distance - 0.31 && next > ring + 1);
    distance = next;
  }
  assert.ok(distance < ring + 2);
  assert.equal(tick(20000), distance);
  for (ring = 11; ring <= 14; ring++) {
    hunt.keepOutside(ring);
    assert.ok(Math.hypot(hunt.deer.x, hunt.deer.z) > ring + 1);
    assert.ok(tick(30000 + ring * 1000) > ring + 1);
  }
  hunt.step(players, 90000, 0.25, null, 14, trees, ponds);
  assert.equal(hunt.deer, null);
});

test('relighting and expanding the ring keep a hunting deer out of firelight', () => {
  const hunt = new NightHunt();
  const target = { id: 1, health: 100, exposed: true, x: 0, z: 0 };
  for (let ms = 15000; ms < 17000; ms += 250) hunt.step([target], ms, 0.25, 0, 0, [], []);
  assert.ok(Math.hypot(hunt.deer.x, hunt.deer.z) < 10);
  hunt.keepOutside(10);
  assert.ok(Math.hypot(hunt.deer.x, hunt.deer.z) > 11);
  target.x = -20;
  for (let ms = 17000; ms < 21000; ms += 250) {
    hunt.step([target], ms, 0.25, 0, 14, [], []);
    assert.ok(Math.hypot(hunt.deer.x, hunt.deer.z) > 15);
  }
});

test('one deer checks every 15 seconds, locks on, retreats and hunts again', () => {
  const hunt = new NightHunt();
  const first = { id: 1, health: 100, exposed: false, x: 12, z: 0 };
  const second = { ...first, id: 2, x: 10 };
  const tick = ms => hunt.step([first, second], ms, 0.25, 0, 10, [], []);
  tick(15000);
  assert.equal(hunt.deer, null);
  first.exposed = true;
  tick(29999);
  assert.equal(hunt.deer, null);
  tick(30000);
  assert.equal(hunt.deer.x, 22);
  second.x = 21;
  second.exposed = true;
  tick(30250);
  assert.equal(hunt.deer.x, 20.5);
  assert.equal(nearbyAnimals([hunt.deer], first)[0].chasing, true);
  assert.equal(nearbyAnimals([hunt.deer], second)[0].chasing, false);
  for (let ms = 30500; ms <= 32000; ms += 250) tick(ms);
  assert.equal(first.health, 80);
  assert.equal(second.health, 100);
  first.exposed = false;
  first.x = 10;
  const before = hunt.deer.x;
  tick(33250);
  assert.ok(hunt.deer.x > before);
  assert.equal(hunt.deer.target, undefined);
  assert.equal(first.health, 80);
  for (let ms = 33500; ms <= 35000; ms += 250) tick(ms);
  assert.equal(hunt.deer, null);
  tick(45000);
  assert.equal(hunt.deer.target, second.id);
  hunt.step([first, second], 90000, 0.25, null, 10, [], []);
  assert.equal(hunt.deer, null);
});

test('a lost target ends pursuit even when another survivor is exposed', () => {
  for (const disconnected of [false, true]) {
    const hunt = new NightHunt();
    const target = { id: 1, health: 100, exposed: true, x: 149, z: 0 };
    const other = { ...target, id: 2 };
    hunt.step([target], 15000, 0.25, 0, 10, [], []);
    assert.ok(Math.hypot(hunt.deer.x, hunt.deer.z) <= 150);
    if (!disconnected) target.health = 0;
    hunt.step(disconnected ? [other] : [other, target], 15250, 0.25, 0, 10, [], []);
    assert.equal(hunt.deer.target, undefined);
  }
});
