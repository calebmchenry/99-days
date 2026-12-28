import test from 'node:test';
import assert from 'node:assert/strict';
import { Camp } from './camp.js';
import { party } from './playtest.js';

const center = { x: 0, z: 0 };
const options = { timeout: 7000 };

test('each fire upgrade takes a larger shared harvest, including boosts at capacity', () => {
  const camp = new Camp();
  for (const [index, cost] of [8, 12, 16, 20].entries()) {
    const threshold = camp.logs + cost;
    assert.equal(camp.snapshot(false).nextTier, threshold);
    for (let log = 1; log < cost; log++) camp.feed();
    assert.equal(camp.tier, index + 1);
    assert.equal(camp.fuel, camp.capacity);
    camp.feed();
    assert.equal(camp.tier, index + 2);
    assert.equal(camp.edge, (index + 2) * 30);
    assert.equal(camp.fuel, camp.capacity);
  }
  assert.equal(camp.snapshot(false).nextTier, 0);
});

test('storms, shelter, starvation, baking and repeated shared meals', () => {
  const camp = new Camp();
  const p = { ...center, hunger: 1, health: 100 };
  camp.feed();
  camp.sunrise(false);
  camp.tick(451, [p]);
  assert.equal(camp.fuel, 88);
  camp.place('shelter', { x: 7, z: 0 });
  for (let i = 452; i <= 459; i++) camp.tick(i, [p]);
  assert.equal(camp.fuel, 80);
  assert.equal(p.hunger, 0);
  assert.equal(p.health, 98);
  camp.cook(3, true);
  assert.equal(camp.meals, 4);
  assert.ok(camp.eat(p));
  assert.equal(p.health, 100);
  assert.equal(p.hunger, 60);
  assert.ok(camp.eat(p));
  assert.ok(!camp.eat(p));
  assert.equal(camp.meals, 2);
});

test('walls buy time, traps intercept wolves, undefended raids drain fuel and packs bite', () => {
  const camp = new Camp();
  camp.nights = 2;
  camp.fuel = 220;
  camp.place('wall', { x: 0, z: -9 });
  camp.place('trap', { x: 0, z: -6 });
  for (let time = 1; time <= 22; time++) camp.advanceWolves(time, []);
  assert.equal(camp.raiders.length, 1);
  assert.ok(camp.structures[0].hits < 4);
  for (let time = 23; time <= 44; time++) camp.advanceWolves(time, []);
  assert.equal(camp.structures.length, 0);
  assert.equal(camp.raiders.length, 0);
  assert.equal(camp.fuel, 220);
  for (let time = 45; time <= 90; time++) camp.advanceWolves(time, []);
  assert.equal(camp.fuel, 160);
  camp.sunrise(false);
  assert.equal(camp.event, 'pack');
  const p = { ...center, id: 1, health: 100 };
  for (let time = 1; time <= 30; time++) camp.advanceWolves(time, [p]);
  assert.ok(p.health < 100);
  assert.equal(camp.raiders[0].target, 1);
  camp.sunrise(false);
  assert.equal(camp.raiders.length, 0);
});

test('only reachable sites pay out, a disconnected rabbit can be saved, camp bonuses stack', options, async t => {
  const { join, advance, time } = await party(t);
  const a = await join();
  const b = await join('new');
  await a.send('start');
  await a.act('visit', center, { id: 0 });
  assert.equal(a.state.camp.chests, 0);
  await a.upgradeFire();
  const [cabin, rabbit, cache] = a.state.sites;
  await a.act('visit', center, { id: cabin.id });
  assert.equal(a.state.camp.chests, 0);
  await Promise.all([a.act('visit', cabin, { id: cabin.id }), b.act('visit', cabin, { id: cabin.id })]);
  assert.equal(b.state.camp.chests, 1);
  assert.equal(b.state.camp.chops, 2);
  assert.deepEqual(b.state.camp.gear, ['Iron axe']);
  await a.act('visit', cache, { id: cache.id });
  assert.equal(b.state.camp.meals, 4);
  assert.equal(b.state.camp.bandages, 4);
  await b.act('visit', rabbit, { id: rabbit.id });
  assert.equal(a.state.sites[1].carrier, b.state.id);
  const stop = { x: 14, z: 0 };
  await b.move(stop);
  await b.close();
  assert.equal(a.state.sites[1].carrier, undefined);
  assert.equal(a.state.sites[1].x, 14);
  await a.act('visit', stop, { id: rabbit.id });
  await a.move(center);
  assert.equal(a.state.camp.rescued, 1);
  await a.act('visit', stop, { id: rabbit.id });
  await a.move(center);
  assert.equal(a.state.camp.rescued, 1);
  await a.wood(7);
  await a.stones(1);
  await a.craft('upgrade');
  await a.craft('bed');
  await advance(270000 - time());
  assert.equal(a.state.camp.days, 3);
  assert.equal(a.state.camp.nights, 1);
  assert.equal(a.state.camp.milestone, 3);
  const late = await join();
  assert.equal(late.state.sites[1].saved, true);
  assert.equal(late.state.camp.gain, 3);
});

test('three players build, tend the same fire through rain and win after three real nights', options, async t => {
  const { join, advance, time } = await party(t);
  const team = [await join(), await join(), await join()];
  const [a, b, c] = team;
  await a.send('start_short');
  await a.upgradeFire();
  await b.wood(8);
  const place = (id, targetX, targetZ) => b.act('craft', { x: targetX, z: targetZ }, { id, targetX, targetZ });
  await place('garden', 0, 3);
  await b.act('craft', center, { id: 'garden', targetX: 0, targetZ: -7 });
  assert.equal(b.state.inventory.wood, 8);
  await place('garden', 7, 0);
  await place('garden', 7, 0);
  await place('shelter', -7, 0);
  assert.equal(b.state.inventory.wood, 1);
  assert.equal(c.state.camp.structures.length, 2);
  assert.ok(c.state.camp.sheltered);
  const rabbit = c.state.sites[1];
  await c.act('visit', rabbit, { id: rabbit.id });
  await c.move(center);
  await a.move(center);
  await b.move(center);
  await advance(270000 - time());
  assert.equal(c.state.camp.event, 'rain');
  assert.equal(a.state.camp.meals, 2);
  await c.feed(4);
  await advance(540000 - time());
  assert.equal(b.state.camp.days, 4);
  assert.equal(b.state.phase, 'game');
  assert.equal(c.state.camp.event, 'raid');
  for (const player of team) await player.act('eat', center);
  await a.feed(5);
  await b.stones(2);
  await b.wood(2);
  await place('trap', 0, -7);
  await place('trap', 0, -10);
  await b.move(center);
  await advance(809999 - time());
  assert.equal(b.state.phase, 'game');
  assert.equal(a.state.camp.structures.length, 2);
  assert.equal(a.state.camp.meals, 1);
  await advance(1);
  for (const player of team) {
    assert.equal(player.state.phase, 'won');
    assert.equal(player.state.daysSurvived, 6);
    assert.equal(player.state.camp.nights, 3);
  }
  await a.send('restart');
  assert.ok(a.state.camp.short);
  assert.equal(a.state.camp.structures.length, 0);
  assert.equal(c.state.camp.rescued, 0);
  assert.equal(b.state.camp.meals, 0);
});

test('all four rescues and a bed accelerate a full expedition to a shared 99-day finish', { timeout: 15000 }, async t => {
  const { join, advance, time } = await party(t);
  const a = await join();
  const b = await join();
  await a.send('start');
  for (let tier = 2; tier <= 5; tier++) {
    await a.upgradeFire();
    assert.equal(b.state.fireTier, tier);
  }
  assert.equal(b.state.mapTier, 5);
  assert.equal(b.state.trees.length, 450);
  for (const s of a.state.sites) {
    await b.act('visit', s, { id: s.id });
    await b.move(center);
  }
  assert.equal(b.state.camp.rescued, 4);
  assert.equal(b.state.camp.gear.length, 4);
  await a.wood(10);
  await a.stones(1);
  await a.craft('upgrade');
  await a.craft('bed');
  await a.act('craft', { x: 7, z: 0 }, { id: 'garden', targetX: 7, targetZ: 0 });
  for (let night = 1; night <= 17; night++) {
    await a.feed(5);
    await b.move({ x: 0, z: 5 });
    await a.move({ x: 0, z: 5 });
    if (a.state.camp.event === 'pack') {
      await a.move(center);
      await b.move(center);
      for (const wave of [23, 58]) {
        await advance((night - 1) * 270000 + (180 + wave) * 1000 - time());
        await a.chop(center);
        await b.chop(center);
        assert.ok(b.latest('hit').killed);
      }
    }
    await advance(night * 270000 - time());
    assert.equal(a.state.camp.days, Math.min(99, night * 6));
    if (night < 17) {
      for (const player of [a, b]) await player.act('eat', center);
    }
  }
  assert.equal(a.state.phase, 'won');
  assert.equal(b.state.phase, 'won');
  assert.equal(b.state.camp.milestone, 99);
});

test('a cold upgraded fire keeps exploration open and relighting restores protection', options, async t => {
  const { join, advance, time } = await party(t);
  const a = await join();
  const b = await join();
  await a.send('start');
  await a.upgradeFire();
  await b.move({ x: 11, z: 0 });
  await advance(320000 - time());
  assert.equal(a.state.camp.fuel, 0);
  assert.equal(b.state.fireTier, 2);
  assert.equal(b.state.mapTier, 2);
  assert.equal(b.state.sites.length, 3);
  assert.equal(b.state.health, 100);
  await a.wood(1);
  await advance(451000 - time());
  assert.equal(b.state.health, 98);
  await a.feed(1);
  assert.equal(b.state.camp.fuel, 90);
  await advance(10000);
  assert.equal(b.state.camp.fuel, 70);
  assert.equal(b.state.health, 98);
  await b.move({ x: 11.1, z: 0 });
  await advance(2000);
  assert.equal(b.state.health, 94);
});

test('a disconnected carrier leaves the passenger reachable, even after reconnecting', options, async t => {
  const { join, advance, time } = await party(t);
  const a = await join();
  const b = await join('new');
  const c = await join();
  await a.send('start');
  await c.feed(3);
  const spot = { x: 13, z: 0 };
  await a.move(spot);
  await advance(270000 - time());
  await c.feed(4);
  await advance(455000 - time());
  await b.act('carry', spot);
  const stop = { x: 19, z: 0 };
  await b.move(stop);
  await b.close();
  assert.equal(a.state.rescue, 'waiting');
  assert.equal(a.state.carrier, undefined);
  assert.equal(c.state.items.find(i => i.kind === 'body').x, 19);
  const back = await join(b.state.token);
  assert.equal(back.state.inventory.body, undefined);
  await c.act('bandage', stop);
  assert.equal(a.state.health, 60);
  assert.equal(back.state.camp.bandages, 1);
  await back.wood(1);
  await back.craft('bandage');
  assert.equal(a.state.camp.bandages, 2);
});

test('one log at nightfall provides all 90 seconds of first-night protection', () => {
  const camp = new Camp();
  const p = { ...center, hunger: 70, health: 100 };
  camp.feed();
  for (let second = 181; second <= 270; second++) camp.tick(second, [p]);
  assert.equal(p.health, 100);
  assert.equal(camp.fuel, 0);
  assert.equal(camp.safe(p), false);
});
