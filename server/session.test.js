import assert from 'node:assert/strict';
import { once } from 'node:events';
import { get } from 'node:https';
import test from 'node:test';
import WebSocket from 'ws';
import { createSession } from './session.js';
import { developmentTLS } from './tls.js';

test('one HTTPS port serves the Web export and tracks joins and departures', { timeout: 5000 }, async t => {
  const tls = developmentTLS([]);
  const server = createSession(tls);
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
  async function presence(peer, id, players) {
    const [data] = await once(peer, 'message');
    assert.deepEqual(JSON.parse(data), { type: 'presence', id, players });
  }
  const first = join();
  await presence(first, 1, 1);
  const second = join();
  await Promise.all([presence(first, 1, 2), presence(second, 2, 2)]);
  second.close();
  await presence(first, 1, 1);
});
