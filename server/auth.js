import { createHmac, timingSafeEqual } from 'node:crypto';

export function validateInitData(raw, botToken, now = Date.now()) {
  if (typeof raw !== 'string' || !raw || raw.length > 8192 || !botToken) throw new Error('Invalid init data');
  const params = new URLSearchParams(raw);
  const fields = [...params.entries()];
  if (fields.length < 3 || new Set(fields.map(([key]) => key)).size !== fields.length) throw new Error('Invalid init data');
  const hash = params.get('hash');
  const authDate = Number(params.get('auth_date'));
  if (!hash || !/^[a-f0-9]{64}$/i.test(hash) || !Number.isSafeInteger(authDate)) throw new Error('Invalid init data');
  const age = Math.floor(now / 1000) - authDate;
  if (age < -60 || age > 86400) throw new Error('Expired init data');
  const checkString = fields.filter(([key]) => key !== 'hash')
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([key, value]) => `${key}=${value}`).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const expected = createHmac('sha256', secret).update(checkString).digest();
  if (!timingSafeEqual(Buffer.from(hash, 'hex'), expected)) throw new Error('Invalid init data');
  let user;
  try { user = JSON.parse(params.get('user') || ''); } catch { throw new Error('Missing user'); }
  if (!Number.isSafeInteger(user?.id) || user.id <= 0) throw new Error('Missing user');
  return { id: String(user.id), name: String(user.first_name || user.username || 'Игрок').slice(0, 32) };
}
