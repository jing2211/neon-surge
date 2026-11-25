import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { validateInitData } from './auth.js';
import { createStore } from './store.js';
import { createPostgresStore } from './postgres-store.js';
import { startBot } from './bot.js';
import { attachCoop } from './coop.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(root, 'public');
const token = process.env.BOT_TOKEN || '';
const appUrl = process.env.APP_URL || '';
const port = Number(process.env.PORT || 3000);
const dataDir = path.resolve(root, process.env.DATA_DIR || 'data');
const scoreFile = path.join(dataDir, 'scores.json');
const store = process.env.DATABASE_URL ? createPostgresStore(process.env.DATABASE_URL, scoreFile) : createStore(scoreFile);
await store.load();
const runs = new Map();
const attempts = new Map();
const durations = new Set([60, 90, 180]);
const files = { '/': ['index.html', 'text/html; charset=utf-8'], '/check': ['check.html', 'text/html; charset=utf-8'], '/check.css': ['check.css', 'text/css; charset=utf-8'], '/check.js': ['check.js', 'text/javascript; charset=utf-8'], '/style.css': ['style.css', 'text/css; charset=utf-8'], '/progress.css': ['progress.css', 'text/css; charset=utf-8'], '/game.js': ['game.js', 'text/javascript; charset=utf-8'], '/game-v2.js': ['game-v2.js', 'text/javascript; charset=utf-8'], '/waves.js': ['waves.js', 'text/javascript; charset=utf-8'], '/boss.js': ['boss.js', 'text/javascript; charset=utf-8'], '/neon-ship.png': ['neon-ship.png', 'image/png'], '/coop': ['coop.html', 'text/html; charset=utf-8'], '/coop.js': ['coop.js', 'text/javascript; charset=utf-8'], '/coop.css': ['coop.css', 'text/css; charset=utf-8'] };

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}
async function body(req) {
  let content = '';
  for await (const chunk of req) { content += chunk; if (content.length > 12000) throw new Error('Request too large'); }
  return JSON.parse(content || '{}');
}
function userFrom(req) {
  const auth = req.headers.authorization || '';
  if (!auth.startsWith('tma ')) throw new Error('Open in Telegram to save scores');
  return validateInitData(auth.slice(4), token);
}
function clientError(error) {
  return /init data|Telegram|Missing user|Open in Telegram|Expired/.test(error.message) ? 401
    : /Request too large/.test(error.message) ? 413
    : error instanceof SyntaxError ? 400 : 500;
}
function rateLimit(id) {
  const now = Date.now();
  const list = (attempts.get(id) || []).filter(time => now - time < 60000);
  if (list.length >= 20) return false;
  list.push(now); attempts.set(id, list); return true;
}
const server = http.createServer(async (req, res) => {
  try {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'no-referrer');
    res.setHeader('content-security-policy', "default-src 'self'; script-src 'self' https://telegram.org; style-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'self' https://web.telegram.org");
    if (req.method === 'GET' && pathname === '/health') return json(res, 200, { ok: true, storage: process.env.DATABASE_URL ? 'postgres' : 'file' });
    if (req.method === 'GET' && pathname === '/api/leaderboard') {
      const duration = Number(new URL(req.url, 'http://localhost').searchParams.get('duration') || 90);
      if (!durations.has(duration)) return json(res, 400, { error: 'Некорректное время' });
      return json(res, 200, { duration, leaders: await store.leaderboard(duration) });
    }
    if (req.method === 'POST' && pathname === '/api/run') {
      const user = userFrom(req);
      if (!rateLimit(user.id)) return json(res, 429, { error: 'Слишком много запросов' });
      const { duration } = await body(req);
      if (!durations.has(duration)) return json(res, 400, { error: 'Некорректное время' });
      for (const [id, run] of runs) if (Date.now() - run.start > 600000) runs.delete(id);
      const id = randomUUID(); runs.set(id, { userId: user.id, duration, start: Date.now() });
      return json(res, 200, { runId: id, duration, best: await store.personal(user.id, duration) });
    }
    if (req.method === 'POST' && pathname === '/api/score') {
      const user = userFrom(req);
      if (!rateLimit(user.id)) return json(res, 429, { error: 'Слишком много запросов' });
      const { runId, score, seconds } = await body(req);
      const run = runs.get(runId); runs.delete(runId);
      const elapsed = run ? (Date.now() - run.start) / 1000 : 0;
      if (!run || run.userId !== user.id || !Number.isInteger(score) || score < 0 ||
          !Number.isFinite(seconds) || seconds < 0 || elapsed < 1 || elapsed > 600 ||
          Math.abs(elapsed - seconds) > 8 || score > Math.ceil(elapsed * 500))
        return json(res, 400, { error: 'Результат отклонён' });
      const isRecord = await store.record(user, run.duration, score);
      return json(res, 200, { duration: run.duration, best: await store.personal(user.id, run.duration), isRecord, leaders: await store.leaderboard(run.duration) });
    }
    if (req.method === 'GET' && files[pathname]) {
      const [filename, mime] = files[pathname];
      res.writeHead(200, { 'content-type': mime, 'cache-control': 'no-cache' });
      return res.end(await readFile(path.join(publicDir, filename)));
    }
    json(res, 404, { error: 'Not found' });
  } catch (error) {
    console.error(error.message);
    const status = clientError(error);
    json(res, status, { error: status === 500 ? 'Внутренняя ошибка сервера' : error.message });
  }
});
attachCoop(server);
server.listen(port, () => console.log(`Game server: http://localhost:${port}`));
if (token && /^https:\/\//.test(appUrl)) startBot(token, appUrl).catch(error => console.error('Bot stopped:', error.message));
else console.log('Bot inactive: set BOT_TOKEN and public HTTPS APP_URL to enable it.');
