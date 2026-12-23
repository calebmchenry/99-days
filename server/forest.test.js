import assert from 'node:assert/strict';
import test from 'node:test';
import { generateTrees, generateMounds, generateBoulders, dropWood } from './forest.js';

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

test('clay spawns in the first two rings with room for logs and water', () => {
  let seed = 42;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const trees = generateTrees(2, random);
  const ponds = [{ x: 15, z: 0, radius: 5 }];
  const mounds = generateMounds(5, trees, ponds, random);
  assert.equal(mounds.length, 12);
  assert.equal(mounds.filter(m => Math.hypot(m.x, m.z) < 30).length, 4);
  for (const mound of mounds) {
    assert.ok(Math.hypot(mound.x, mound.z) < 60);
    assert.ok(Math.hypot(mound.x - 15, mound.z) >= 7);
    assert.ok(trees.every(t => Math.hypot(mound.x - t.x, mound.z - t.z) >= 3));
  }
});

test('boulders start in tier two and leave space around other resources', () => {
  let seed = 82;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const trees = generateTrees(5, random);
  const ponds = [{ x: 38, z: 0, radius: 5 }];
  const mounds = generateMounds(5, trees, ponds, random);
  const rocks = generateBoulders(5, trees, ponds, mounds, random);
  const counts = [0, 0, 0, 0, 0];
  for (const [i, rock] of rocks.entries()) {
    const distance = other => Math.hypot(rock.x - other.x, rock.z - other.z);
    counts[Math.floor(Math.hypot(rock.x, rock.z) / 30)]++;
    assert.equal(rock.stone, 6);
    assert.ok(distance(ponds[0]) >= 7);
    assert.ok([...trees, ...mounds].every(other => distance(other) >= 3));
    assert.ok(rocks.slice(0, i).every(other => distance(other) >= 6));
  }
  assert.deepEqual(counts, [0, 8, 12, 16, 20]);
});
