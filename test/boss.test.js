import test from 'node:test';
import assert from 'node:assert/strict';
import { BOSS_HP, BOSS_WAVE, waveAt } from '../public/waves.js';
import { bossAttack, createBoss } from '../public/boss.js';

test('wave four boss has 150 HP and five repeating attack patterns', () => {
  assert.equal(BOSS_WAVE, 4);
  assert.equal(waveAt(45, 15), BOSS_WAVE);
  assert.equal(waveAt(60, 20), BOSS_WAVE);
  const boss = createBoss(400, 100);
  assert.equal(boss.hp, BOSS_HP);
  const patterns = Array.from({ length: 5 }, () => bossAttack(boss, { x: 400, y: 300 }));
  assert.deepEqual(patterns.map(shots => shots.length), [1, 3, 10, 7, 8]);
  assert.deepEqual(patterns.map(shots => shots[0].kind), [0, 1, 2, 3, 4]);
  assert.equal(bossAttack(boss, { x: 400, y: 300 })[0].kind, 0);
});
