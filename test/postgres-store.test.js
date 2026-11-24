import test from 'node:test';
import assert from 'node:assert/strict';
import { createPostgresStore } from '../server/postgres-store.js';

test('PostgreSQL store keeps records across store instances and separates durations', async () => {
  const records = new Map();
  const db = {
    async query(sql, params = []) {
      if (sql.startsWith('CREATE TABLE')) return { rows: [], rowCount: 0 };
      if (sql.startsWith('INSERT INTO')) {
        const [id, duration, name, score] = params;
        const key = `${id}:${duration}`;
        if (score <= (records.get(key)?.score || 0)) return { rows: [], rowCount: 0 };
        records.set(key, { name, score, duration });
        return { rows: [{ score }], rowCount: 1 };
      }
      if (sql.startsWith('SELECT score')) return { rows: records.get(`${params[0]}:${params[1]}`) ? [{ score: records.get(`${params[0]}:${params[1]}`).score }] : [] };
      if (sql.startsWith('SELECT name')) return { rows: [...records.values()].filter(row => row.duration === params[0]).map(({ name, score }) => ({ name, score })).sort((a, b) => b.score - a.score) };
      throw new Error('Unexpected SQL');
    }
  };
  const first = createPostgresStore('postgresql://example', '/nonexistent-scores.json', db);
  await first.load();
  assert.equal(await first.record({ id: '7', name: 'Пилот' }, 60, 500), true);
  assert.equal(await first.record({ id: '7', name: 'Пилот' }, 90, 900), true);
  assert.equal(await first.record({ id: '7', name: 'Пилот' }, 60, 400), false);
  const second = createPostgresStore('postgresql://example', '/nonexistent-scores.json', db);
  await second.load();
  assert.equal(await second.personal('7', 60), 500);
  assert.equal(await second.personal('7', 90), 900);
  assert.deepEqual(await second.leaderboard(180), []);
});
