import test from 'node:test';
import assert from 'node:assert/strict';
import { waveAt, wavePressure } from '../public/waves.js';

test('later waves spawn more enemies without exceeding the arena cap', () => {
  assert.equal(waveAt(0), 1);
  assert.equal(waveAt(20), 2);
  assert.equal(waveAt(30, 15), 3);
  for (let wave = 2; wave <= 20; wave++) {
    const previous = wavePressure(wave - 1);
    const current = wavePressure(wave);
    assert.ok(current.batch >= previous.batch);
    assert.ok(current.interval <= previous.interval);
    assert.ok(current.cap >= previous.cap);
  }
  assert.ok(wavePressure(2).batch > wavePressure(1).batch);
  assert.equal(wavePressure(4).batch, 3);
  assert.equal(wavePressure(4).cap, 34);
  assert.ok(wavePressure(20).cap <= 58);
});
