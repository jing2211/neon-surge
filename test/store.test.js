import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createStore } from '../server/store.js';

test('keeps independent records for each duration', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'neon-store-'));
  const file = path.join(dir, 'scores.json');
  const store = createStore(file);
  await store.load();
  const user = { id: '1', name: 'Пилот' };
  assert.equal(await store.record(user, 60, 500), true);
  assert.equal(await store.record(user, 90, 900), true);
  assert.equal(await store.record(user, 60, 400), false);
  assert.equal(store.personal('1', 60), 500);
  assert.equal(store.personal('1', 90), 900);
  assert.deepEqual(store.leaderboard(180), []);
  assert.equal(JSON.parse(await readFile(file, 'utf8'))['1'].scores['90'], 900);
});

test('migrates the previous single 90 second score', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'neon-store-'));
  const file = path.join(dir, 'scores.json');
  await import('node:fs/promises').then(fs => fs.writeFile(file, JSON.stringify({ 7: { id: '7', name: 'Старый', score: 321 } })));
  const store = createStore(file);
  await store.load();
  assert.equal(store.personal('7', 90), 321);
  assert.equal(store.personal('7', 60), 0);
});
