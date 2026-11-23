import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { validateInitData } from '../server/auth.js';

const token = 'test-token';
const now = Date.now();
function signed(fields) {
  const check = Object.entries(fields).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join('\n');
  const key = createHmac('sha256', 'WebAppData').update(token).digest();
  const hash = createHmac('sha256', key).update(check).digest('hex');
  return new URLSearchParams({ ...fields, hash }).toString();
}
const fields = { auth_date: String(Math.floor(now / 1000)), user: JSON.stringify({ id: 123, first_name: 'Пилот' }) };
test('accepts a valid Telegram signature', () => {
  assert.deepEqual(validateInitData(signed(fields), token, now), { id: '123', name: 'Пилот' });
  assert.deepEqual(validateInitData(signed({ ...fields, signature: 'third-party-signature' }), token, now), { id: '123', name: 'Пилот' });
});
test('rejects modified, duplicate and expired data', () => {
  assert.throws(() => validateInitData(signed(fields).replace('123', '999'), token, now));
  assert.throws(() => validateInitData(`${signed(fields)}&user=evil`, token, now));
  assert.throws(() => validateInitData(signed(fields), token, now + 86401000));
});
