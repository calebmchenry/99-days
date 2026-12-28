import { party } from './playtest.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { launch, advance, spearTarget } from './combat.js';

const origin = { x: 0, y: 0, z: 5 };

test('arrows rise, pass through the aim point and stop on the first obstacle', () => {
  const shot = () => ({ ...launch(origin, 0, 16), age: 0 });
  const arrow = shot();
  const wolf = { kind: 'wolf', x: 0, z: -11 };
  assert.ok(arrow.vy > 0);
  assert.ok(Math.abs(arrow.y + arrow.vy - arrow.gravity / 2 - 0.85) < 1e-6);
  assert.equal(advance(arrow, 0.9, [wolf], [], []), undefined);
  assert.equal(advance(arrow, 2, [wolf], [], []).hit, wolf);
  assert.equal(advance(shot(), 2, [wolf], [{ x: 0, z: -3 }], []).hit, null);
  assert.equal(advance(shot(), 2, [wolf], [], [{ x: 0, z: 4, stone: 6 }]).hit, null);
  assert.equal(advance(shot(), 2, [], [], []).hit, null);
});

test('spear only reaches the closest animal in front', () => {
  const close = { x: 0, z: 3 };
  assert.equal(spearTarget(origin, 0, [{ x: 0, z: 2 }, close]), close);
  assert.equal(spearTarget(origin, 0, [{ x: 0, z: 6 }, { x: 0, z: 1 }]), undefined);
});

test('tier 3 shares repeatable ammo, attacks and kills across sockets', { timeout: 5000 }, async t => {
  const home = { x: 0, z: 3 };
  const { join, advance } = await party(t, () => [{ id: 0, kind: 'wolf', home, ...home }]);
  const a = await join();
  const b = await join();
  await a.send('start');
  await a.upgradeFire();
  await a.wood(18);
  await a.stones(5);
  await a.craft('upgrade_3');
  await a.craft('upgrade');
  assert.equal(b.state.workbench.tier, 2);
  await a.craft('bow');
  await a.craft('arrows');
  await a.craft('upgrade_3');
  assert.equal(b.state.workbench.tier, 3);
  await a.craft('bow');
  const shoot = () => a.act('attack', origin, { weapon: 'bow', yaw: 0, range: 2 });
  await shoot();
  assert.equal(a.latest('arrow'), undefined);
  assert.equal(b.state.workbench.arrows, 0);
  await a.craft('arrows');
  assert.equal(b.state.workbench.arrows, 6);
  await shoot();
  await shoot();
  assert.equal(b.latest('arrow').arrows, 5);
  assert.deepEqual(a.latest('arrow'), b.latest('arrow'));
  await advance(600);
  await b.wait('impact');
  assert.equal((await b.wait('hit')).killed, false);
  await a.craft('pickaxe');
  const rock = a.state.boulders[0];
  for (let i = 0; i < 2; i++) await a.act('mine', rock);
  await advance(800);
  await a.act('pickup', a.state.items.find(i => i.kind === 'stone'));
  await a.craft('arrows');
  assert.equal(b.state.workbench.arrows, 11);
  await a.craft('spear');
  await b.act('attack', origin, { weapon: 'spear', yaw: 0 });
  assert.equal(a.latest('hit').killed, true);
  assert.deepEqual(a.latest('hit'), b.latest('hit'));
});
