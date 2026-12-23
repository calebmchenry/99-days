import assert from 'node:assert/strict';
import test from 'node:test';
import { generateTrees } from './forest.js';
import { mapTier, spawnAnimals, stepAnimals, nearbyAnimals } from './wildlife.js';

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
