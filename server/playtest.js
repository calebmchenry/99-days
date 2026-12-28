// Drive the same HTTPS/WebSocket protocol as the browser with a manual clock.
// Pongs serve as barriers, including for actions that should be rejected.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import WebSocket from 'ws';
import { createSession } from './session.js';
import { developmentTLS } from './tls.js';

export async function party(t, populate = () => []) {
  let time = 0;
  const tls = developmentTLS([]);
  const server = createSession(tls, () => time, populate);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = 'wss://127.0.0.1:' + server.address().port + '/session';
  const peers = new Set();
  t.after(() => {
    for (const p of peers) p.socket.terminate();
    server.close();
  });

  // Concurrent actions can have several barriers in flight on the same socket.
  // An earlier pong must not release a later action before its update arrives.
  let sequence = 0;
  function ping(socket) {
    const tag = String(++sequence);
    return new Promise(resolve => {
      function onPong(data) {
        if (data.toString() !== tag) return;
        socket.off('pong', onPong);
        resolve();
      }
      socket.on('pong', onPong);
      socket.ping(tag);
    });
  }

  async function sync() {
    await Promise.all([...peers].filter(p => p.socket.readyState === WebSocket.OPEN).map(p => ping(p.socket)));
  }

  async function advance(ms) {
    time += ms;
    const active = [...peers].find(p => p.socket.readyState === WebSocket.OPEN);
    if (active) await active.send('{}');
  }

  async function join(token) {
    const socket = new WebSocket(url + (token ? '?resume=' + token : ''), { ca: tls.cert });
    const p = {
      socket, packets: [], state: null,
      async send(message) {
        socket.send(typeof message === 'string' ? message : JSON.stringify(message));
        await ping(socket);
        await sync();
      },
      async act(type, point, args = {}) {
        const { x, z } = point;
        socket.send(JSON.stringify({ type: 'position', x, z }));
        await this.send({ type, x, z, ...args });
      },
      async move({ x, z, y, yaw }) {
        await this.send({ type: 'position', x, z, y, yaw });
      },
      async craft(id) {
        await this.act('craft', { x: -2, z: 3.5 }, { id });
      },
      async chop(tree) {
        await this.act('attack', tree, { weapon: 'axe', yaw: 0 });
      },
      async wood(count) {
        while (this.state.inventory.wood < count) {
          const tree = this.state.trees.find(t => !t.regrow && !t.hits);
          assert.ok(tree, 'Need a mature tree');
          for (let i = 0; i < this.state.camp.chops; i++) {
            await this.chop(tree);
            await advance(400);
          }
          await advance(400);
          const before = this.state.inventory.wood;
          await this.act('pickup', tree);
          assert.equal(this.state.inventory.wood, before + 4);
        }
      },
      async feed(count) {
        await this.wood(count);
        for (let i = 0; i < count; i++) await this.act('feed', { x: 0, z: 1 });
      },
      async upgradeFire() {
        const { nextTier, logs } = this.state.camp;
        assert.ok(nextTier > logs, 'Fire is already at the last tier');
        await this.feed(nextTier - logs);
        assert.equal(this.state.camp.logs, nextTier);
      },
      async stones(count) {
        for (let i = 0; i < count; i++) await this.act('collect', this.state.items.find(d => d.smallRock));
      },
      async close() {
        socket.close();
        await once(socket, 'close');
        // A client's close callback may run before the server broadcasts the departure.
        for (const other of peers) {
          while (other.state.players.includes(this.state.id)) await once(other.socket, 'message');
        }
      },
      latest(type) { return this.packets.findLast(p => p.type === type); },
      async wait(type, matches = () => true) {
        let packet;
        while (!(packet = this.latest(type)) || !matches(packet)) await once(socket, 'message');
        return packet;
      },
    };
    socket.on('message', msg => {
      const packet = JSON.parse(msg);
      p.packets.push(packet);
      if (packet.type === 'session') p.state = packet;
      if (packet.type === 'vitals') {
        p.state.camp.fuel = packet.fuel;
        for (const key of ['hunger', 'health', 'elapsedMs']) p.state[key] = packet[key];
      }
    });
    socket.on('close', () => peers.delete(p));
    peers.add(p);
    await p.wait('session');
    for (const other of peers) {
      if (other !== p && other.state?.id === p.state.id) peers.delete(other);
    }
    await sync();
    return p;
  }
  return { join, advance, sync, time: () => time };
}
