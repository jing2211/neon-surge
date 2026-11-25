import { BOSS_WAVE, waveAt, wavePressure } from './waves.js';
import { bossAttack, createBoss } from './boss.js';

const tg = window.Telegram?.WebApp;
tg?.ready?.();
tg?.expand?.();
tg?.disableVerticalSwipes?.();
try { tg?.setHeaderColor?.('#080c18'); tg?.setBackgroundColor?.('#080c18'); } catch {}

const $ = id => document.getElementById(id);
const canvas = $('arena');
const ctx = canvas.getContext('2d');
const screens = ['menu', 'game', 'result', 'leaders'];
const allowedDurations = [60, 90, 180];
const upgradeDefs = {
  rapid: { icon: '»', name: 'ТУРБОЗАТВОР', text: 'Автоогонь быстрее на 13%' },
  aim: { icon: '◉', name: 'ТОЧНЫЙ ПРИЦЕЛ', text: 'Автоогонь точнее' },
  damage: { icon: '✦', name: 'ПРОБИВНОЙ ЗАРЯД', text: '+1 к урону пули' },
  spread: { icon: '⋔', name: 'РАЗВЕТВИТЕЛЬ', text: '+1 пуля за выстрел' },
  speed: { icon: '➤', name: 'ФОРСАЖ', text: '+12% к скорости корабля' },
  magnet: { icon: '◎', name: 'МАГНИТНОЕ ПОЛЕ', text: 'Радиус сбора энергии больше' },
  heal: { icon: '♥', name: 'РЕМОНТ', text: '+1 здоровье прямо сейчас' }
};

let currentScreen = 'menu';
let returnScreen = 'menu';
let selectedDuration = Number(localStorage.getItem('neon-duration') || 90);
if (!allowedDurations.includes(selectedDuration)) selectedDuration = 90;
let leaderDuration = selectedDuration;
let localBests = JSON.parse(localStorage.getItem('neon-bests') || '{}');
if (!localBests[90] && localStorage.getItem('neon-best')) localBests[90] = Number(localStorage.getItem('neon-best'));
let serverBests = {};
let leaders = [];
let state = null;
let frame = 0;
let lastFrame = 0;
let audio = null;
let soundOn = localStorage.getItem('neon-sound') !== 'off';
let joystick = null;
let keys = new Set();
let waveTimer = 0;

function show(name) {
  currentScreen = name;
  screens.forEach(id => $(id).classList.toggle('hidden', id !== name));
  if (name === 'game') resize();
}
function fmt(n) { return Math.floor(n || 0).toLocaleString('ru-RU'); }
function formatClock(seconds) {
  const value = Math.max(0, Math.ceil(seconds));
  return `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
}
function setBest() { $('menu-best').textContent = fmt(Math.max(localBests[selectedDuration] || 0, serverBests[selectedDuration] || 0)); }
function syncDurationUI() {
  document.querySelectorAll('[data-duration]').forEach(button => button.classList.toggle('active', Number(button.dataset.duration) === selectedDuration));
  $('menu-duration').innerHTML = `${selectedDuration} <span>СЕК</span>`;
  setBest();
}
function authHeaders() { return tg?.initData ? { Authorization: `tma ${tg.initData}` } : {}; }
async function api(endpoint, options = {}) {
  const response = await fetch(endpoint, { ...options, headers: { ...authHeaders(), ...(options.body ? { 'content-type': 'application/json' } : {}) } });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Ошибка сети');
  return data;
}
async function loadLeaders(duration = leaderDuration) {
  leaderDuration = duration;
  document.querySelectorAll('[data-leader-duration]').forEach(button => button.classList.toggle('active', Number(button.dataset.leaderDuration) === duration));
  $('leader-note').textContent = 'Загрузка…';
  try { leaders = (await api(`/api/leaderboard?duration=${duration}`)).leaders; renderLeaders(); }
  catch { $('leader-note').textContent = 'Не удалось загрузить таблицу. Попробуйте позже.'; }
}
function renderLeaders() {
  const list = $('leader-list'); list.replaceChildren();
  if (!leaders.length) { $('leader-note').textContent = `В режиме ${leaderDuration} сек пока пусто. Стань первым!`; return; }
  $('leader-note').textContent = `Лучшие результаты за ${leaderDuration} секунд.`;
  leaders.forEach((leader, i) => {
    const li = document.createElement('li');
    const rank = document.createElement('span'); rank.className = 'rank'; rank.textContent = String(i + 1).padStart(2, '0');
    const name = document.createElement('span'); name.textContent = leader.name;
    const score = document.createElement('span'); score.className = 'leader-score'; score.textContent = fmt(leader.score);
    li.append(rank, name, score); list.append(li);
  });
}
function sound(type = 'shot') {
  if (!soundOn) return;
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    const osc = audio.createOscillator(); const gain = audio.createGain(); const now = audio.currentTime;
    osc.type = type === 'hit' ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(type === 'hit' ? 170 : type === 'pickup' ? 640 : 420, now);
    osc.frequency.exponentialRampToValueAtTime(type === 'hit' ? 65 : type === 'pickup' ? 960 : 160, now + .09);
    gain.gain.setValueAtTime(type === 'shot' ? .014 : .045, now); gain.gain.exponentialRampToValueAtTime(.001, now + .1);
    osc.connect(gain).connect(audio.destination); osc.start(now); osc.stop(now + .11);
  } catch {}
}
function haptic(kind = 'light') { try { tg?.HapticFeedback?.impactOccurred?.(kind); } catch {} }
function resize() {
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(rect.width * dpr); canvas.height = Math.round(rect.height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (state) { state.w = rect.width; state.h = rect.height; state.player.x = Math.min(state.player.x, state.w - 18); state.player.y = Math.min(state.player.y, state.h - 18); }
}
window.addEventListener('resize', resize);
tg?.onEvent?.('viewportChanged', resize);
new ResizeObserver(resize).observe(document.querySelector('.arena-stage'));

function makeState() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  return { w, h, duration: selectedDuration, time: 0, wallStart: Date.now(), score: 0, kills: 0, hp: 3, maxHp: 5, wave: 1,
    level: 1, xp: 0, nextXp: 5, upgrades: { rapid: 0, aim: 0, damage: 0, spread: 0, speed: 0, magnet: 0, heal: 0 },
    spawn: 0, fire: 0, invulnerable: 0, dashCooldown: 0, dashTime: 0, paused: false, upgrading: false, ended: false, bossSpawned: false,
    player: { x: w / 2, y: h / 2, r: 13, vx: 0, vy: -1 }, enemies: [], bullets: [], enemyShots: [], particles: [], pickups: [], runId: null };
}
async function start() {
  show('game'); state = makeState(); updateHud(); announceWave(1);
  if (tg?.initData) {
    try {
      const result = await api('/api/run', { method: 'POST', body: JSON.stringify({ duration: state.duration }) });
      if (state && !state.ended) { state.runId = result.runId; serverBests[state.duration] = result.best; }
    } catch {}
  }
  cancelAnimationFrame(frame); lastFrame = performance.now(); frame = requestAnimationFrame(loop);
}
function announceWave(n) {
  const el = $('wave-message'); el.textContent = `ВОЛНА ${n}`; el.classList.add('show');
  clearTimeout(waveTimer); waveTimer = setTimeout(() => el.classList.remove('show'), 1400); haptic('medium');
}
function spawnEnemy() {
  const s = state; const edge = Math.floor(Math.random() * 4);
  const x = edge === 0 ? -22 : edge === 1 ? s.w + 22 : Math.random() * s.w;
  const y = edge === 2 ? -22 : edge === 3 ? s.h + 22 : Math.random() * s.h;
  const heavy = Math.random() < Math.min(.05 + s.wave * .012, .16); const fast = !heavy && Math.random() < .2;
  const waveHp = 1 + Math.floor((s.wave - 1) / 5);
  s.enemies.push({ x, y, r: heavy ? 20 : fast ? 10 : 13, hp: (heavy ? 4 : 1) + waveHp - 1,
    speed: heavy ? 34 + s.wave * 2 : fast ? 78 + s.wave * 2 : 48 + s.wave * 2,
    color: heavy ? '#ff795a' : fast ? '#65e7ed' : '#f5a06d', value: heavy ? 60 : fast ? 28 : 22, xp: heavy ? 3 : 1, pulse: Math.random() * 7 });
}
function spawnBoss() {
  const s = state;
  s.bossSpawned = true;
  s.enemies.push(createBoss(s.w / 2, -42));
}
function burst(x, y, color, count = 8) {
  for (let i = 0; i < count; i++) { const angle = Math.random() * Math.PI * 2, speed = 35 + Math.random() * 130; state.particles.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: .25 + Math.random() * .35, color }); }
}
function getMove() {
  let x = Number(keys.has('d') || keys.has('arrowright')) - Number(keys.has('a') || keys.has('arrowleft'));
  let y = Number(keys.has('s') || keys.has('arrowdown')) - Number(keys.has('w') || keys.has('arrowup'));
  if (joystick) { x += joystick.x; y += joystick.y; }
  const length = Math.hypot(x, y); return length > 1 ? { x: x / length, y: y / length } : { x, y };
}
function tryDash() {
  if (!state || state.ended || state.paused || state.dashCooldown > 0) return;
  const p = state.player, v = getMove(), length = Math.hypot(v.x, v.y);
  p.vx = length ? v.x / length : p.vx; p.vy = length ? v.y / length : p.vy;
  state.dashTime = .18; state.dashCooldown = 5; state.invulnerable = .32; burst(p.x, p.y, '#d7ff4a', 12); haptic('heavy');
}
function addXp(amount) {
  const s = state; s.xp += amount;
  if (s.xp >= s.nextXp && !s.upgrading) { s.xp -= s.nextXp; s.level++; s.nextXp = Math.min(22, 5 + s.level * 2); openUpgrade(); }
}
function upgradeOptions() {
  const available = Object.keys(upgradeDefs).filter(key => key !== 'heal' || state.hp < state.maxHp);
  for (let i = available.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [available[i], available[j]] = [available[j], available[i]]; }
  return available.slice(0, 3);
}
function openUpgrade() {
  const s = state; s.upgrading = true; s.paused = true; clearJoystick();
  const list = $('upgrade-list'); list.replaceChildren();
  for (const key of upgradeOptions()) {
    const def = upgradeDefs[key], button = document.createElement('button'); button.type = 'button'; button.className = 'upgrade-card';
    button.innerHTML = `<span class="upgrade-icon">${def.icon}</span><span class="upgrade-copy"><strong>${def.name}</strong><small>${def.text}</small></span><span class="upgrade-level">УР. ${state.upgrades[key] + 1}</span>`;
    button.onclick = () => chooseUpgrade(key); list.append(button);
  }
  $('upgrade-overlay').classList.remove('hidden'); haptic('heavy');
}
function chooseUpgrade(key) {
  const s = state; s.upgrades[key]++;
  if (key === 'heal') s.hp = Math.min(s.maxHp, s.hp + 1);
  s.upgrading = false; s.paused = false; $('upgrade-overlay').classList.add('hidden'); lastFrame = performance.now(); updateHud(); sound('pickup');
  if (s.xp >= s.nextXp) { s.xp -= s.nextXp; s.level++; s.nextXp = Math.min(22, 5 + s.level * 2); openUpgrade(); }
}
function fireWeapon() {
  const s = state, p = s.player;
  if (!s.enemies.length) return;
  let target = null, nearest = Infinity;
  for (const enemy of s.enemies) { const d = (enemy.x - p.x) ** 2 + (enemy.y - p.y) ** 2; if (d < nearest) { nearest = d; target = enemy; } }
  const base = Math.atan2(target.y - p.y, target.x - p.x) + (Math.random() - .5) * .5 / (1 + s.upgrades.aim * .5), shots = 1 + s.upgrades.spread;
  for (let i = 0; i < shots; i++) {
    const angle = base + (i - (shots - 1) / 2) * .18;
    s.bullets.push({ x: p.x, y: p.y, vx: Math.cos(angle) * 390, vy: Math.sin(angle) * 390, life: .85, r: 4, damage: 1 + s.upgrades.damage });
  }
  s.fire = .9 / (1 + s.upgrades.rapid * .13); sound();
}
function update(dt) {
  const s = state, p = s.player; s.time += dt; s.invulnerable = Math.max(0, s.invulnerable - dt); s.dashCooldown = Math.max(0, s.dashCooldown - dt); s.dashTime = Math.max(0, s.dashTime - dt);
  const wave = waveAt(s.time, s.duration === 60 ? 15 : 20);
  if (wave !== s.wave) { s.wave = wave; announceWave(wave); }
  if (wave >= BOSS_WAVE && !s.bossSpawned) spawnBoss();
  const move = getMove(); if (Math.hypot(move.x, move.y) > .1 && !s.dashTime) { p.vx = move.x; p.vy = move.y; }
  const speed = s.dashTime ? 700 : 200 * (1 + s.upgrades.speed * .12);
  p.x = Math.max(p.r, Math.min(s.w - p.r, p.x + (s.dashTime ? p.vx : move.x) * speed * dt)); p.y = Math.max(p.r, Math.min(s.h - p.r, p.y + (s.dashTime ? p.vy : move.y) * speed * dt));
  s.spawn -= dt;
  const pressure = wavePressure(s.wave);
  if (s.spawn <= 0) {
    const count = Math.min(pressure.batch, pressure.cap - s.enemies.length);
    for (let i = 0; i < count; i++) spawnEnemy();
    s.spawn = pressure.interval * (.85 + Math.random() * .3);
  }
  s.fire -= dt; if (s.fire <= 0) fireWeapon();
  for (const bullet of s.bullets) { bullet.x += bullet.vx * dt; bullet.y += bullet.vy * dt; bullet.life -= dt; }
  for (const enemy of s.enemies) {
    const dx = p.x - enemy.x, dy = p.y - enemy.y, distance = Math.hypot(dx, dy) || 1; enemy.x += dx / distance * enemy.speed * dt; enemy.y += dy / distance * enemy.speed * dt; enemy.pulse += dt * 4;
    if (distance < p.r + enemy.r - 2 && s.invulnerable <= 0) { s.hp--; s.invulnerable = 1.1; burst(p.x, p.y, '#ff795a', 16); sound('hit'); haptic('heavy'); if (s.hp <= 0) { end(false); return; } }
  }
  const boss = s.enemies.find(enemy => enemy.boss && enemy.hp > 0);
  if (boss) {
    boss.attackTimer -= dt;
    if (boss.attackTimer <= 0) { s.enemyShots.push(...bossAttack(boss, p)); boss.attackTimer = 1.8; }
  }
  for (const shot of s.enemyShots) {
    shot.x += shot.vx * dt; shot.y += shot.vy * dt; shot.life -= dt;
    if (shot.life > 0 && s.invulnerable <= 0 && Math.hypot(shot.x - p.x, shot.y - p.y) < shot.r + p.r) {
      shot.life = 0; s.hp--; s.invulnerable = 1.1; burst(p.x, p.y, '#ff3e8a', 16); sound('hit'); haptic('heavy');
      if (s.hp <= 0) { end(false); return; }
    }
  }
  s.enemyShots = s.enemyShots.filter(shot => shot.life > 0 && shot.x > -30 && shot.x < s.w + 30 && shot.y > -30 && shot.y < s.h + 30);
  for (const bullet of s.bullets) {
    if (bullet.life <= 0) continue;
    for (const enemy of s.enemies) if (enemy.hp > 0 && (bullet.x - enemy.x) ** 2 + (bullet.y - enemy.y) ** 2 < (bullet.r + enemy.r) ** 2) {
      bullet.life = 0; enemy.hp -= bullet.damage * (enemy.boss ? 10 : 1); burst(bullet.x, bullet.y, enemy.color, 3);
      if (enemy.hp <= 0) { s.kills++; s.score += enemy.value; addXp(enemy.xp); burst(enemy.x, enemy.y, enemy.color, enemy.boss ? 36 : 9); s.pickups.push({ x: enemy.x, y: enemy.y, r: 6, life: 10, xp: enemy.boss ? 8 : 1 }); }
      break;
    }
  }
  s.enemies = s.enemies.filter(e => e.hp > 0); s.bullets = s.bullets.filter(b => b.life > 0);
  const magnetRadius = 75 + s.upgrades.magnet * 45;
  for (const pickup of s.pickups) {
    pickup.life -= dt; const dx = p.x - pickup.x, dy = p.y - pickup.y, dist = Math.hypot(dx, dy) || 1;
    if (dist < magnetRadius) { pickup.x += dx / dist * (220 + s.upgrades.magnet * 35) * dt; pickup.y += dy / dist * (220 + s.upgrades.magnet * 35) * dt; }
    if (dist < p.r + pickup.r) { pickup.life = 0; s.score += 10; addXp(pickup.xp); sound('pickup'); }
  }
  s.pickups = s.pickups.filter(v => v.life > 0);
  for (const particle of s.particles) { particle.x += particle.vx * dt; particle.y += particle.vy * dt; particle.life -= dt; }
  s.particles = s.particles.filter(particle => particle.life > 0);
  if (s.time >= s.duration) { s.score += s.hp * 150; end(true); return; }
  updateHud();
}
function updateHud() {
  const s = state; $('score').textContent = String(s.score).padStart(4, '0'); $('timer').textContent = formatClock(s.duration - s.time);
  $('hearts').textContent = Array.from({ length: s.maxHp }, (_, i) => i < s.hp ? '♥' : '♡').join(' ');
  $('dash').disabled = s.dashCooldown > 0; $('dash-cooldown').textContent = s.dashCooldown > 0 ? `${Math.ceil(s.dashCooldown)} СЕК` : 'ГОТОВ';
  $('energy-fill').style.width = `${Math.min(100, s.xp / s.nextXp * 100)}%`; $('level-label').textContent = `УР. ${s.level} · ${s.xp} / ${s.nextXp}`;
}
function draw() {
  if (!state) return; const s = state, p = s.player, w = s.w, h = s.h;
  ctx.clearRect(0, 0, w, h); ctx.fillStyle = '#091124'; ctx.fillRect(0, 0, w, h); ctx.strokeStyle = '#23314c'; ctx.lineWidth = 1;
  const grid = 40, ox = (s.time * 7) % grid, oy = (s.time * 4) % grid;
  for (let x = ox; x < w; x += grid) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
  for (let y = oy; y < h; y += grid) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
  ctx.strokeStyle = '#344c60'; ctx.strokeRect(11, 11, w - 22, h - 22);
  for (const pickup of s.pickups) { ctx.fillStyle = '#d7ff4a'; ctx.shadowColor = '#d7ff4a'; ctx.shadowBlur = 15; ctx.beginPath(); ctx.arc(pickup.x, pickup.y, pickup.r, 0, Math.PI * 2); ctx.fill(); }
  ctx.shadowBlur = 0;
  for (const enemy of s.enemies) { ctx.save(); ctx.translate(enemy.x, enemy.y); ctx.rotate(enemy.pulse * .15); ctx.fillStyle = enemy.color; ctx.shadowColor = enemy.color; ctx.shadowBlur = 12; ctx.beginPath(); for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3, r = enemy.r * (i % 2 ? .82 : 1); if (i) ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); else ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r); } ctx.closePath(); ctx.fill(); ctx.fillStyle = '#091124'; ctx.beginPath(); ctx.arc(0, 0, enemy.r * .35, 0, Math.PI * 2); ctx.fill(); ctx.restore(); }
  for (const enemy of s.enemies) if (enemy.boss) {
    ctx.fillStyle = '#401427'; ctx.fillRect(enemy.x - 40, enemy.y - 53, 80, 7);
    ctx.fillStyle = '#ff3e8a'; ctx.fillRect(enemy.x - 40, enemy.y - 53, 80 * Math.max(0, enemy.hp) / enemy.maxHp, 7);
  }
  for (const bullet of s.bullets) { ctx.fillStyle = '#d7ff4a'; ctx.shadowColor = '#d7ff4a'; ctx.shadowBlur = 10; ctx.beginPath(); ctx.arc(bullet.x, bullet.y, bullet.r, 0, Math.PI * 2); ctx.fill(); }
  ctx.shadowBlur = 0; for (const shot of s.enemyShots) { ctx.fillStyle = '#ff3e8a'; ctx.beginPath(); ctx.arc(shot.x, shot.y, shot.r, 0, Math.PI * 2); ctx.fill(); }
  for (const particle of s.particles) { ctx.globalAlpha = Math.max(0, Math.min(1, particle.life * 2)); ctx.fillStyle = particle.color; ctx.fillRect(particle.x - 2, particle.y - 2, 4, 4); } ctx.globalAlpha = 1;
  if (s.invulnerable <= 0 || Math.floor(s.time * 14) % 2 === 0) { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(Math.atan2(p.vy, p.vx) + Math.PI / 2); ctx.shadowColor = '#d7ff4a'; ctx.shadowBlur = 20; ctx.fillStyle = '#d7ff4a'; ctx.beginPath(); ctx.moveTo(0, -17); ctx.lineTo(12, 12); ctx.lineTo(0, 7); ctx.lineTo(-12, 12); ctx.closePath(); ctx.fill(); ctx.fillStyle = '#091124'; ctx.fillRect(-3, -3, 6, 7); ctx.restore(); }
  if (joystick?.source === 'canvas') { ctx.strokeStyle = '#d7ff4a88'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(joystick.startX, joystick.startY, 34, 0, Math.PI * 2); ctx.stroke(); ctx.fillStyle = '#d7ff4a88'; ctx.beginPath(); ctx.arc(joystick.startX + joystick.x * 25, joystick.startY + joystick.y * 25, 9, 0, Math.PI * 2); ctx.fill(); }
}
function loop(now) { if (!state || state.ended) return; const dt = Math.min((now - lastFrame) / 1000, .05); lastFrame = now; if (!state.paused) update(dt); draw(); if (!state.ended) frame = requestAnimationFrame(loop); }
async function end(victory) {
  const s = state; if (!s || s.ended) return; s.ended = true; cancelAnimationFrame(frame);
  localBests[s.duration] = Math.max(localBests[s.duration] || 0, s.score); localStorage.setItem('neon-bests', JSON.stringify(localBests)); setBest();
  $('result-label').textContent = victory ? 'АРЕНА ЗАЧИЩЕНА' : 'ЗАБЕГ ЗАВЕРШЁН'; $('result-title').textContent = victory ? 'ТЫ ВЫЖИЛ!' : 'ЕЩЁ ОДИН РАУНД?';
  $('final-score').textContent = fmt(s.score); $('final-kills').textContent = fmt(s.kills); $('final-time').textContent = `${Math.floor(s.time)}с`; $('final-best').textContent = fmt(Math.max(localBests[s.duration] || 0, serverBests[s.duration] || 0));
  $('save-status').textContent = tg?.initData ? `Сохраняем результат режима ${s.duration} сек…` : 'Локальный режим: открой игру в Telegram для рейтинга.'; show('result');
  if (!s.runId) { if (tg?.initData) $('save-status').textContent = 'Рейтинг недоступен. Рекорд сохранён на устройстве.'; return; }
  try {
    const result = await api('/api/score', { method: 'POST', body: JSON.stringify({ runId: s.runId, score: s.score, seconds: (Date.now() - s.wallStart) / 1000 }) });
    serverBests[s.duration] = result.best; leaders = result.leaders; setBest(); $('final-best').textContent = fmt(Math.max(localBests[s.duration] || 0, serverBests[s.duration] || 0)); $('save-status').textContent = result.isRecord ? '✦ Новый рекорд сохранён!' : 'Результат сохранён.';
  } catch { $('save-status').textContent = 'Не удалось сохранить результат. Локальный рекорд остался.'; }
}
function togglePause() { if (!state || state.ended || state.upgrading) return; state.paused = !state.paused; $('pause-overlay').classList.toggle('hidden', !state.paused); $('pause').textContent = state.paused ? 'ПРОДОЛЖИТЬ ▶' : 'ПАУЗА ‖'; lastFrame = performance.now(); }
function pointerPosition(event) { const r = canvas.getBoundingClientRect(); return { x: event.clientX - r.left, y: event.clientY - r.top }; }
function clearJoystick() { joystick = null; $('pad-thumb').style.transform = 'translate(-50%, -50%)'; }
canvas.addEventListener('pointerdown', event => { if (!state || state.paused || joystick) return; event.preventDefault(); const p = pointerPosition(event); joystick = { source: 'canvas', id: event.pointerId, startX: p.x, startY: p.y, x: 0, y: 0 }; canvas.setPointerCapture(event.pointerId); });
canvas.addEventListener('pointermove', event => { if (joystick?.source !== 'canvas' || joystick.id !== event.pointerId) return; event.preventDefault(); const p = pointerPosition(event), dx = p.x - joystick.startX, dy = p.y - joystick.startY, length = Math.hypot(dx, dy); joystick.x = length > 36 ? dx / length : dx / 36; joystick.y = length > 36 ? dy / length : dy / 36; });
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, event => { if (joystick?.source === 'canvas' && joystick.id === event.pointerId) clearJoystick(); });
const movePad = $('move-pad');
movePad.addEventListener('pointerdown', event => { if (!state || state.paused || joystick) return; event.preventDefault(); joystick = { source: 'pad', id: event.pointerId, x: 0, y: 0 }; movePad.setPointerCapture(event.pointerId); });
movePad.addEventListener('pointermove', event => {
  if (joystick?.source !== 'pad' || joystick.id !== event.pointerId) return;
  event.preventDefault();
  const r = movePad.getBoundingClientRect(), dx = event.clientX - (r.left + r.width / 2), dy = event.clientY - (r.top + r.height / 2), length = Math.hypot(dx, dy), scale = length > 42 ? 42 / length : 1;
  joystick.x = dx * scale / 42; joystick.y = dy * scale / 42;
  $('pad-thumb').style.transform = `translate(calc(-50% + ${dx * scale}px), calc(-50% + ${dy * scale}px))`;
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) movePad.addEventListener(type, event => { if (joystick?.source === 'pad' && joystick.id === event.pointerId) clearJoystick(); });
window.addEventListener('keydown', event => { const key = event.key.toLowerCase(); if (['w', 'a', 's', 'd', 'arrowup', 'arrowleft', 'arrowdown', 'arrowright', ' '].includes(key)) { event.preventDefault(); keys.add(key); } if (key === ' ' && currentScreen === 'game' && !event.repeat) tryDash(); if (key === 'escape' && currentScreen === 'game') togglePause(); });
window.addEventListener('keyup', event => keys.delete(event.key.toLowerCase()));
document.addEventListener('visibilitychange', () => { if (document.hidden && state && !state.ended && !state.paused) togglePause(); });
document.querySelectorAll('[data-duration]').forEach(button => button.onclick = () => { selectedDuration = Number(button.dataset.duration); leaderDuration = selectedDuration; localStorage.setItem('neon-duration', String(selectedDuration)); syncDurationUI(); });
document.querySelectorAll('[data-leader-duration]').forEach(button => button.onclick = () => loadLeaders(Number(button.dataset.leaderDuration)));
$('play').onclick = start; $('retry').onclick = start; $('dash').onclick = tryDash; $('pause').onclick = togglePause;
$('dash').addEventListener('pointerdown', event => { if (event.pointerType !== 'mouse') tryDash(); });
for (const id of ['show-leaders', 'result-leaders']) $(id).onclick = () => { returnScreen = currentScreen; leaderDuration = state?.duration || selectedDuration; show('leaders'); loadLeaders(leaderDuration); };
$('leaders-back').onclick = () => show(returnScreen);
$('sound').onclick = () => { soundOn = !soundOn; localStorage.setItem('neon-sound', soundOn ? 'on' : 'off'); $('sound').classList.toggle('muted', !soundOn); $('sound').setAttribute('aria-label', soundOn ? 'Звук включён' : 'Звук выключен'); if (soundOn) sound('pickup'); };
$('sound').classList.toggle('muted', !soundOn); syncDurationUI(); loadLeaders(selectedDuration);
