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
    ['/', 'text/html'], ['/index.js', 'text/javascript'],
    ['/index.wasm', 'application/wasm'], ['/index.pck', 'application/octet-stream'],
    ['/project.godot', null], ['/..%2ftls%2fcamp.key', null],
  ]) {
    const [response] = await once(get('https://' + host + path, options), 'response');
    assert.equal(response.statusCode, type ? 200 : 404);
    if (type) assert.equal(response.headers['content-type'].split(';')[0], type);
    response.destroy();
  }

  function join() {
    const peer = new WebSocket('wss://' + host + '/session', { ...options, origin: 'https://' + host });
    peers.push(peer);
    return peer;
  }
  async function session(peer, id, players, phase = 'lobby') {
    const [data] = await once(peer, 'message');
    const expected = { type: 'session', id, phase, players, leader: players[0] };
    if (phase === 'game') {
      expected.elapsedMs = now - 5000;
      expected.fireTier = 1;
    }
    assert.deepEqual(JSON.parse(data), expected);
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
  now += 210000;
  const late = join();
  await Promise.all([second, third, late].map((peer, i) => session(peer, i + 2, [2, 3, 4], 'game')));
  await Promise.all([second, third, late].map(peer => {
    peer.close();
    return once(peer, 'close');
  }));
  await session(join(), 5, [5]);
});
