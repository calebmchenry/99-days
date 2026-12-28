import { party } from './playtest.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { cast, generatePonds, rollFish } from './fishing.js';
import { generateTrees } from './forest.js';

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
  const { join, advance } = await party(t);
  const a = await join();
  await a.send('start');
  const pond = a.state.ponds[0];
  const bank = { x: pond.x - Math.sign(pond.x) * (pond.radius + 0.5), z: pond.z };
  const aim = { targetX: pond.x, targetZ: pond.z };
  await a.act('cast', bank, aim);
  assert.equal(a.latest('fishing'), undefined);
  await a.wood(2);
  await a.craft('fishing_pole');
  const b = await join();
  assert.deepEqual(b.state.workbench.built, ['axe', 'fishing_pole']);
  assert.deepEqual(b.state.ponds, a.state.ponds);
  await b.act('cast', bank, { targetX: bank.x, targetZ: bank.z });
  assert.equal(b.latest('fishing').state, 'idle');
  async function startCast() {
    await b.act('cast', bank, aim);
    assert.equal(b.latest('fishing').state, 'cast');
  }
  await startCast();
  await b.act('hook', bank);
  assert.equal(b.latest('fishing').note, 'Too early');
  await startCast();
  await b.move({ x: 0, z: 0 });
  assert.equal(b.latest('fishing').state, 'idle');
  await startCast();
  await advance(9000);
  await b.move(bank);
  assert.equal(b.latest('fishing').state, 'idle');
  await startCast();
  for (let i = 0; i < 12 && b.latest('fishing').state !== 'bite'; i++) {
    await advance(500);
    await b.move(bank);
  }
  assert.equal(b.latest('fishing').state, 'bite');
  await b.act('hook', bank);
  const fish = a.state.items.at(-1);
  assert.match(b.latest('fishing').note, new RegExp(fish.species));
  assert.deepEqual(fish, b.state.items.at(-1));
  assert.equal(fish.kind, 'fish');
  assert.ok(fish.species && fish.quality >= 1);
  assert.equal(fish.origin.x, pond.x);
  assert.ok(Math.hypot(fish.x - bank.x, fish.z - bank.z) < 1.5);
  await a.act('pickup', bank);
  assert.ok(b.state.items.some(i => i.id === fish.id));
  await advance(1200);
  await b.act('pickup', bank);
  assert.equal(a.state.inventory.fish, undefined);
  assert.equal(b.state.inventory.fish, 1);
  assert.equal(b.state.nextFish, fish.species);
  await b.act('drop', bank, { kind: 'fish' });
  assert.equal(a.state.items.at(-1).species, fish.species);
  await a.act('pickup', bank);
  const fire = { x: 0, z: 0 };
  await a.act('cook', fire);
  assert.equal(a.state.inventory.fish, 1);
  await a.act('feed', fire);
  await a.act('cook', bank);
  assert.equal(b.state.camp.meals, 0);
  await a.act('cook', fire);
  await a.act('cook', fire);
  assert.equal(a.state.inventory.fish, undefined);
  const servings = 2 + Math.floor(fish.quality / 3);
  assert.equal(b.state.camp.meals, servings);
  await b.act('eat', bank);
  assert.equal(a.state.camp.meals, servings);
  assert.ok(b.state.hunger < 100);
  await b.act('eat', fire);
  assert.equal(b.state.hunger, 100);
  assert.equal(a.state.camp.meals, servings - 1);
});
