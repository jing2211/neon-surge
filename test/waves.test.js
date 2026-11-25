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
  assert.equal(wavePressure(2).batch, 1);
  assert.equal(wavePressure(3).batch, 1);
  assert.equal(wavePressure(2).cap, 12);
  assert.equal(wavePressure(3).cap, 14);
  assert.equal(wavePressure(4).batch, 2);
  assert.equal(wavePressure(4).cap, 20);
  assert.ok(wavePressure(20).cap <= 42);
});
