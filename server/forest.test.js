import assert from 'node:assert/strict';
import test from 'node:test';
import { generateTrees, dropWood } from './forest.js';

test('starting forests always fit 18 trees with spacing and room for logs', () => {
  let seed = 99;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const forests = Array.from({ length: 20 }, () => generateTrees(1, random));
  forests.push(generateTrees(1, () => 0)); // Force the fallback layout.
  for (const trees of forests) {
    assert.equal(trees.length, 18);
    for (const [i, { x, z }] of trees.entries()) {
      assert.ok(Math.hypot(x, z) >= 10 && Math.hypot(x, z) <= 28);
      for (const tree of trees.slice(0, i)) {
        assert.ok(Math.hypot(x - tree.x, z - tree.z) >= 10);
      }
    }
  }
});

test('even one leftover log blocks that tree until a later sunrise', () => {
  const trees = [{ x: 12, z: 0 }, { x: -12, z: 0 }];
  const drops = [];
  const owners = new Map();
  dropWood(trees, drops, owners, () => 0.99);
  assert.equal(drops.length, 6);
  for (const id of [0, 1, 3, 4, 5]) owners.set(id, 'player');
  dropWood(trees, drops, owners, () => 0);
  assert.equal(drops.length, 7);
  assert.equal(drops[6].tree, 1);
  owners.set(2, 'player');
  dropWood(trees, drops, owners, () => 0.5);
  assert.deepEqual(drops.slice(7).map(item => item.tree), [0, 0]);
});
