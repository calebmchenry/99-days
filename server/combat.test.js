import assert from 'node:assert/strict';
import test from 'node:test';
import { once, on } from 'node:events';
import WebSocket from 'ws';
import { launch, advance, spearTarget } from './combat.js';
import { createSession } from './session.js';
import { developmentTLS } from './tls.js';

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
  const tls = developmentTLS([]);
  let now = 0;
  const home = { x: 0, z: 3 };
  const server = createSession(tls, () => now, () => [{ id: 0, kind: 'wolf', home, ...home }]);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  async function join() {
    const socket = new WebSocket('wss://127.0.0.1:' + server.address().port + '/session', { ca: tls.cert });
    t.after(() => socket.terminate());
    const events = on(socket, 'message');
    async function next() {
      let data;
      do {
        data = JSON.parse((await events.next()).value[0]);
      } while (data.type === 'wildlife');
      return data;
    }
    await next();
    return { socket, next };
  }
  const a = await join();
  const b = await join();
  await a.next();
  a.socket.send('start');
  async function pair(type) {
    const [first, second] = await Promise.all([a.next(), b.next()]);
    assert.equal(first.type, type);
    assert.equal(second.type, type);
    assert.deepEqual(first.workbench ?? first, second.workbench ?? second);
    return first;
  }
  let state = await pair('session');
  const craft = id => a.socket.send(JSON.stringify({ type: 'craft', id, x: -2, z: 3.5 }));
  const shoot = () => a.socket.send(JSON.stringify({ type: 'attack', weapon: 'bow', ...origin, yaw: 0, range: 2 }));
  while (state.inventory.wood < 18 || state.inventory.stone < 5) {
    const wood = state.inventory.wood < 18;
    const item = state.items.find(i => i.kind === (wood ? 'wood' : 'stone'));
    a.socket.send(JSON.stringify({ type: wood ? 'pickup' : 'collect', x: item.x, z: item.z }));
    state = await pair('session');
  }
  craft('upgrade_3');
  craft('upgrade');
  assert.equal((await pair('session')).workbench.tier, 2);
  craft('bow');
  craft('arrows');
  craft('upgrade_3');
  assert.equal((await pair('session')).workbench.tier, 3);
  craft('bow');
  assert.equal((await pair('session')).workbench.arrows, 0);
  shoot();
  craft('arrows');
  assert.equal((await pair('session')).workbench.arrows, 6);
  shoot();
  shoot();
  assert.equal((await pair('arrow')).arrows, 5);
  now = 600;
  await pair('impact');
  assert.equal((await pair('hit')).killed, false);
  craft('pickaxe');
  state = await pair('session');
  const rock = state.boulders[0];
  for (let i = 0; i < 2; i++) {
    a.socket.send(JSON.stringify({ type: 'mine', x: rock.x + 2, z: rock.z }));
    state = await pair('session');
  }
  now += 800;
  const chip = state.items.find(i => i.kind === 'stone');
  a.socket.send(JSON.stringify({ type: 'pickup', x: chip.x, z: chip.z }));
  await pair('session');
  craft('arrows');
  assert.equal((await pair('session')).workbench.arrows, 11);
  craft('spear');
  await pair('session');
  b.socket.send(JSON.stringify({ type: 'attack', weapon: 'spear', ...origin, yaw: 0 }));
  assert.equal((await pair('hit')).killed, true);
});
