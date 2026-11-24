import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { WebSocket } from 'ws';
import { attachCoop } from '../server/coop.js';

function next(socket, type) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { cleanup(); reject(new Error(`Missing ${type}`)); }, 2000);
    function cleanup() { clearTimeout(timeout); socket.off('message', handler); }
    function handler(raw) { const data = JSON.parse(raw); if (data.type === type) { cleanup(); resolve(data); } }
    socket.on('message', handler);
  });
}

test('two clients join the same room and receive a shared game state', async () => {
  const server = http.createServer();
  const coop = attachCoop(server);
  await new Promise(resolve => server.listen(0, resolve));
  const url = `ws://127.0.0.1:${server.address().port}/coop/ws`;
  const options = { headers: { origin: `http://127.0.0.1:${server.address().port}` } };
  let first, second;
  try {
    first = new WebSocket(url, options);
    await new Promise(resolve => first.once('open', resolve));
    const joinedFirst = next(first, 'joined'); first.send(JSON.stringify({ type: 'create' }));
    const { code } = await joinedFirst;
    assert.match(code, /^[A-F0-9]{10}$/);
    second = new WebSocket(url, options);
    await new Promise(resolve => second.once('open', resolve));
    const joinedSecond = next(second, 'joined');
    const startedFirst = next(first, 'start');
    const startedSecond = next(second, 'start');
    second.send(JSON.stringify({ type: 'join', code }));
    assert.equal((await joinedSecond).slot, 1);
    await Promise.all([startedFirst, startedSecond]);
    const stateFirst = await next(first, 'state');
    const stateSecond = await next(second, 'state');
    assert.equal(stateFirst.players.length, 2);
    assert.equal(stateSecond.players.length, 2);
    assert.equal(stateFirst.score, stateSecond.score);
  } finally {
    first?.terminate(); second?.terminate(); coop.close(); await new Promise(resolve => server.close(resolve));
  }
});
