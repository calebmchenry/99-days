import assert from 'node:assert/strict';
import test from 'node:test';
import { generateTrees, dropWood } from './forest.js';

test('density presets preserve spacing and room for logs', () => {
  for (const [preset, count] of [['sparse', 6], ['normal', 12], ['dense', 18]]) {
    let seed = 99;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    for (let run = 0; run < 20; run++) {
      const trees = generateTrees(1, preset, random);
      assert.equal(trees.length, count);
      for (const [i, { x, z }] of trees.entries()) {
        assert.ok(Math.hypot(x, z) >= 10 && Math.hypot(x, z) <= 28);
        for (const tree of trees.slice(0, i)) {
          assert.ok(Math.hypot(x - tree.x, z - tree.z) >= 10);
        }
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
