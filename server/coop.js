import { randomBytes, randomUUID } from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { waveAt, wavePressure } from '../public/waves.js';

const WIDTH = 800;
const HEIGHT = 600;
const DURATION = 90;
const code = () => randomBytes(5).toString('hex').toUpperCase();
const send = (socket, data) => { if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(data)); };
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function attachCoop(server) {
  const rooms = new Map();
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url, 'http://localhost');
    let originHost;
    try { originHost = new URL(request.headers.origin).host; } catch { socket.destroy(); return; }
    if (url.pathname !== '/coop/ws' || originHost !== request.headers.host) {
      socket.destroy(); return;
    }
    wss.handleUpgrade(request, socket, head, ws => wss.emit('connection', ws));
  });
  wss.on('connection', ws => {
    let room = null;
    let player = null;
    const fail = message => send(ws, { type: 'error', message });
    ws.on('message', raw => {
      let data;
      try { data = JSON.parse(raw); } catch { return fail('Некорректное сообщение'); }
      if (data.type === 'create' && !room) {
        const id = code();
        room = { id, players: [], phase: 'waiting', score: 0, hp: 6, enemies: [], bullets: [], time: 0, spawn: 0, shot: 0, last: Date.now(), expires: Date.now() + 15 * 60_000 };
        player = makePlayer(ws, 0); room.players.push(player); rooms.set(id, room);
        send(ws, { type: 'joined', code: id, slot: 0 });
      } else if (data.type === 'join' && !room) {
        const found = rooms.get(String(data.code || '').toUpperCase());
        if (!found || found.phase !== 'waiting' || found.players.length !== 1) return fail('Комната недоступна');
        room = found; player = makePlayer(ws, 1); room.players.push(player);
        send(ws, { type: 'joined', code: room.id, slot: 1 });
        for (const p of room.players) send(p.ws, { type: 'start' });
        room.phase = 'playing'; room.last = Date.now();
      } else if (data.type === 'input' && room?.phase === 'playing' && player) {
        const x = Number(data.x), y = Number(data.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        const length = Math.max(1, Math.hypot(x, y));
        player.dx = clamp(x / length, -1, 1); player.dy = clamp(y / length, -1, 1);
      }
    });
    ws.on('close', () => {
      if (!room) return;
      rooms.delete(room.id);
      for (const p of room.players) if (p.ws !== ws) { send(p.ws, { type: 'ended', reason: 'Второй игрок вышел', score: room.score }); p.ws.close(); }
    });
  });
  const timer = setInterval(() => {
    const now = Date.now();
    for (const room of rooms.values()) {
      if (room.phase === 'waiting' && now > room.expires) { for (const p of room.players) p.ws.close(); rooms.delete(room.id); continue; }
      if (room.phase !== 'playing') continue;
      const dt = Math.min((now - room.last) / 1000, .1); room.last = now; room.time += dt;
      for (const p of room.players) { p.x = clamp(p.x + p.dx * 220 * dt, 18, WIDTH - 18); p.y = clamp(p.y + p.dy * 220 * dt, 18, HEIGHT - 18); p.inv = Math.max(0, p.inv - dt); }
      const wave = waveAt(room.time, 15);
      const pressure = wavePressure(wave);
      room.spawn -= dt;
      if (room.spawn <= 0) {
        const count = Math.min(pressure.batch, pressure.cap - room.enemies.length);
        for (let i = 0; i < count; i++) {
          const side = Math.floor(Math.random() * 4);
          room.enemies.push({ id: randomUUID(), x: side === 0 ? -12 : side === 1 ? WIDTH + 12 : Math.random() * WIDTH, y: side === 2 ? -12 : side === 3 ? HEIGHT + 12 : Math.random() * HEIGHT, hp: 2, speed: 48 + room.time * .3 });
        }
        room.spawn = pressure.interval;
      }
      room.shot -= dt;
      if (room.shot <= 0 && room.enemies.length) {
        for (const p of room.players) {
          const target = room.enemies.reduce((best, enemy) => Math.hypot(enemy.x - p.x, enemy.y - p.y) < Math.hypot(best.x - p.x, best.y - p.y) ? enemy : best);
          const d = Math.hypot(target.x - p.x, target.y - p.y) || 1;
          room.bullets.push({ x: p.x, y: p.y, vx: (target.x - p.x) / d * 390, vy: (target.y - p.y) / d * 390, life: 1.5 });
        }
        room.shot = .45;
      }
      for (const enemy of room.enemies) {
        const p = room.players.reduce((best, item) => Math.hypot(enemy.x - item.x, enemy.y - item.y) < Math.hypot(enemy.x - best.x, enemy.y - best.y) ? item : best);
        const d = Math.hypot(p.x - enemy.x, p.y - enemy.y) || 1;
        enemy.x += (p.x - enemy.x) / d * enemy.speed * dt; enemy.y += (p.y - enemy.y) / d * enemy.speed * dt;
        if (d < 27 && p.inv <= 0) { room.hp--; p.inv = 1.2; }
      }
      for (const bullet of room.bullets) {
        bullet.x += bullet.vx * dt; bullet.y += bullet.vy * dt; bullet.life -= dt;
        const hit = room.enemies.find(enemy => enemy.hp > 0 && Math.hypot(enemy.x - bullet.x, enemy.y - bullet.y) < 17);
        if (hit) { hit.hp--; bullet.life = 0; if (hit.hp === 0) room.score += 100; }
      }
      room.enemies = room.enemies.filter(e => e.hp > 0);
      room.bullets = room.bullets.filter(b => b.life > 0);
      if (room.hp <= 0 || room.time >= DURATION) {
        room.phase = 'ended'; rooms.delete(room.id);
        for (const p of room.players) send(p.ws, { type: 'ended', reason: room.hp <= 0 ? 'Корабли уничтожены' : 'Победа!', score: room.score });
      } else {
        const snapshot = { type: 'state', time: room.time, wave, score: room.score, hp: room.hp, players: room.players.map(p => ({ x: p.x, y: p.y, inv: p.inv })), enemies: room.enemies.map(e => ({ x: e.x, y: e.y })), bullets: room.bullets.map(b => ({ x: b.x, y: b.y })) };
        for (const p of room.players) send(p.ws, snapshot);
      }
    }
  }, 50);
  timer.unref();
  return { rooms, close: () => { clearInterval(timer); wss.close(); } };
}
function makePlayer(ws, slot) { return { ws, x: slot ? 520 : 280, y: HEIGHT / 2, dx: 0, dy: 0, inv: 0 }; }
