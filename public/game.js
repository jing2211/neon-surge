const tg = window.Telegram?.WebApp;
tg?.ready?.();
tg?.expand?.();
try { tg?.setHeaderColor?.('#080c18'); tg?.setBackgroundColor?.('#080c18'); } catch {}

const $ = id => document.getElementById(id);
const canvas = $('arena');
const ctx = canvas.getContext('2d');
const screens = ['menu', 'game', 'result', 'leaders'];
let currentScreen = 'menu';
let returnScreen = 'menu';
let state = null;
let frame = 0;
let lastFrame = 0;
let audio = null;
let soundOn = localStorage.getItem('neon-sound') !== 'off';
let localBest = Number(localStorage.getItem('neon-best') || 0);
let serverBest = 0;
let leaders = [];
let joystick = null;
let keys = new Set();
let waveTimer = 0;

function show(name) {
  currentScreen = name;
  screens.forEach(id => $(id).classList.toggle('hidden', id !== name));
  if (name === 'game') resize();
}
function fmt(n) { return Math.floor(n).toLocaleString('ru-RU'); }
function setBest() { $('menu-best').textContent = fmt(Math.max(localBest, serverBest)); }
setBest();
function authHeaders() { return tg?.initData ? { Authorization: `tma ${tg.initData}` } : {}; }
async function api(endpoint, options = {}) {
  const response = await fetch(endpoint, { ...options, headers: { ...authHeaders(), ...(options.body ? { 'content-type': 'application/json' } : {}) } });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Ошибка сети');
  return data;
}
async function loadLeaders() {
  try { leaders = (await api('/api/leaderboard')).leaders; renderLeaders(); }
  catch { $('leader-note').textContent = 'Не удалось загрузить таблицу. Попробуйте позже.'; }
}
function renderLeaders() {
  const list = $('leader-list'); list.replaceChildren();
  if (!leaders.length) { $('leader-note').textContent = 'Пока пусто. Стань первым!'; return; }
  $('leader-note').textContent = 'В таблицу попадает лучший результат каждого игрока.';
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
    const osc = audio.createOscillator(); const gain = audio.createGain();
    const now = audio.currentTime;
    osc.type = type === 'hit' ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(type === 'hit' ? 170 : type === 'pickup' ? 640 : 420, now);
    osc.frequency.exponentialRampToValueAtTime(type === 'hit' ? 65 : type === 'pickup' ? 960 : 160, now + .09);
    gain.gain.setValueAtTime(type === 'shot' ? .018 : .045, now);
    gain.gain.exponentialRampToValueAtTime(.001, now + .1);
    osc.connect(gain).connect(audio.destination); osc.start(now); osc.stop(now + .11);
  } catch {}
}
function haptic(kind = 'light') { try { tg?.HapticFeedback?.impactOccurred?.(kind); } catch {} }
function resize() {
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(rect.width * dpr);
  canvas.height = Math.round(rect.height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (state) { state.w = rect.width; state.h = rect.height; state.player.x = Math.min(state.player.x, state.w - 18); state.player.y = Math.min(state.player.y, state.h - 18); }
}
window.addEventListener('resize', resize);
tg?.onEvent?.('viewportChanged', resize);

function makeState() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  return { w, h, time: 0, wallStart: Date.now(), score: 0, kills: 0, hp: 3, wave: 1, spawn: 0,
    fire: 0, invulnerable: 0, dashCooldown: 0, dashTime: 0, paused: false, ended: false,
    player: { x: w / 2, y: h / 2, r: 13, vx: 0, vy: 0 },
    enemies: [], bullets: [], particles: [], pickups: [], runId: null };
}
async function start() {
  show('game');
  state = makeState();
  updateHud();
  announceWave(1);
  if (tg?.initData) {
    try { const result = await api('/api/run', { method: 'POST' }); if (state && !state.ended) { state.runId = result.runId; serverBest = result.best; } }
    catch { /* Gameplay stays available when score service is unavailable. */ }
  }
  cancelAnimationFrame(frame); lastFrame = performance.now(); frame = requestAnimationFrame(loop);
}
function announceWave(n) {
  const el = $('wave-message'); el.textContent = `ВОЛНА ${n}`; el.classList.add('show');
  clearTimeout(waveTimer); waveTimer = setTimeout(() => el.classList.remove('show'), 1400);
  haptic('medium');
}
function spawnEnemy() {
  const s = state; const edge = Math.floor(Math.random() * 4);
  const x = edge === 0 ? -20 : edge === 1 ? s.w + 20 : Math.random() * s.w;
  const y = edge === 2 ? -20 : edge === 3 ? s.h + 20 : Math.random() * s.h;
  const heavy = Math.random() < Math.min(.08 + s.wave * .025, .25);
  const fast = !heavy && Math.random() < .25;
  s.enemies.push({ x, y, r: heavy ? 19 : fast ? 10 : 13, hp: heavy ? 4 : 1,
    maxHp: heavy ? 4 : 1, speed: heavy ? 48 + s.wave * 4 : fast ? 108 + s.wave * 3 : 68 + s.wave * 4,
    color: heavy ? '#ff795a' : fast ? '#65e7ed' : '#f5a06d', value: heavy ? 55 : fast ? 25 : 20,
    pulse: Math.random() * 7 });
}
function burst(x, y, color, count = 8) {
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2, speed = 35 + Math.random() * 130;
    state.particles.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: .25 + Math.random() * .35, color });
  }
}
function tryDash() {
  if (!state || state.ended || state.paused || state.dashCooldown > 0) return;
  const p = state.player;
  const v = getMove(); const length = Math.hypot(v.x, v.y);
  const dx = length ? v.x / length : p.vx || 0, dy = length ? v.y / length : p.vy || -1;
  p.vx = dx; p.vy = dy;
  state.dashTime = .18; state.dashCooldown = 5; state.invulnerable = .32;
  burst(p.x, p.y, '#d7ff4a', 12); haptic('heavy');
}
function getMove() {
  let x = Number(keys.has('d') || keys.has('arrowright')) - Number(keys.has('a') || keys.has('arrowleft'));
  let y = Number(keys.has('s') || keys.has('arrowdown')) - Number(keys.has('w') || keys.has('arrowup'));
  if (joystick) { x += joystick.x; y += joystick.y; }
  const length = Math.hypot(x, y);
  return length > 1 ? { x: x / length, y: y / length } : { x, y };
}
function update(dt) {
  const s = state, p = s.player;
  s.time += dt; s.invulnerable = Math.max(0, s.invulnerable - dt);
  s.dashCooldown = Math.max(0, s.dashCooldown - dt); s.dashTime = Math.max(0, s.dashTime - dt);
  const wave = Math.min(6, 1 + Math.floor(s.time / 15));
  if (wave !== s.wave) { s.wave = wave; announceWave(wave); }
  const move = getMove();
  if (Math.hypot(move.x, move.y) > .1 && !s.dashTime) { p.vx = move.x; p.vy = move.y; }
  const speed = s.dashTime ? 680 : 205;
  p.x = Math.max(p.r, Math.min(s.w - p.r, p.x + (s.dashTime ? p.vx : move.x) * speed * dt));
  p.y = Math.max(p.r, Math.min(s.h - p.r, p.y + (s.dashTime ? p.vy : move.y) * speed * dt));
  s.spawn -= dt;
  if (s.spawn <= 0 && s.enemies.length < 65) { spawnEnemy(); s.spawn = Math.max(.26, 1.1 - s.time * .008) * (.7 + Math.random() * .55); }
  s.fire -= dt;
  if (s.fire <= 0 && s.enemies.length) {
    let target = null, nearest = Infinity;
    for (const enemy of s.enemies) { const d = (enemy.x-p.x)**2 + (enemy.y-p.y)**2; if (d < nearest) { nearest = d; target = enemy; } }
    const angle = Math.atan2(target.y-p.y, target.x-p.x);
    s.bullets.push({ x:p.x, y:p.y, vx:Math.cos(angle)*530, vy:Math.sin(angle)*530, life:.75, r:4 });
    s.fire = .27; sound();
  }
  for (const bullet of s.bullets) { bullet.x += bullet.vx * dt; bullet.y += bullet.vy * dt; bullet.life -= dt; }
  for (const enemy of s.enemies) {
    const dx = p.x-enemy.x, dy = p.y-enemy.y, distance = Math.hypot(dx,dy) || 1;
    enemy.x += dx/distance * enemy.speed * dt; enemy.y += dy/distance * enemy.speed * dt;
    enemy.pulse += dt * 4;
    if (distance < p.r + enemy.r - 2 && s.invulnerable <= 0) {
      s.hp--; s.invulnerable = 1.1; burst(p.x,p.y,'#ff795a',16); sound('hit'); haptic('heavy');
      if (s.hp <= 0) { end(false); return; }
    }
  }
  for (const bullet of s.bullets) {
    if (bullet.life <= 0) continue;
    for (const enemy of s.enemies) {
      if (enemy.hp > 0 && (bullet.x-enemy.x)**2 + (bullet.y-enemy.y)**2 < (bullet.r+enemy.r)**2) {
        bullet.life = 0; enemy.hp--; burst(bullet.x,bullet.y,enemy.color,3);
        if (enemy.hp <= 0) {
          s.kills++; s.score += enemy.value; burst(enemy.x,enemy.y,enemy.color,9);
          if (Math.random() < .18) s.pickups.push({ x:enemy.x,y:enemy.y,r:6,life:8 });
        }
        break;
      }
    }
  }
  s.enemies = s.enemies.filter(e => e.hp > 0);
  s.bullets = s.bullets.filter(b => b.life > 0);
  for (const pickup of s.pickups) {
    pickup.life -= dt;
    const dx = p.x-pickup.x, dy = p.y-pickup.y, dist = Math.hypot(dx,dy) || 1;
    if (dist < 75) { pickup.x += dx/dist * 210 * dt; pickup.y += dy/dist * 210 * dt; }
    if (dist < p.r + pickup.r) { pickup.life = 0; s.score += 15; sound('pickup'); }
  }
  s.pickups = s.pickups.filter(v => v.life > 0);
  for (const particle of s.particles) { particle.x += particle.vx * dt; particle.y += particle.vy * dt; particle.life -= dt; }
  s.particles = s.particles.filter(p => p.life > 0);
  if (s.time >= 90) { s.score += s.hp * 150; end(true); return; }
  updateHud();
}
function updateHud() {
  const s = state; $('score').textContent = String(s.score).padStart(4,'0');
  const remaining = Math.ceil(90 - s.time); $('timer').textContent = `${String(Math.floor(remaining/60)).padStart(2,'0')}:${String(remaining%60).padStart(2,'0')}`;
  $('hearts').textContent = Array.from({length:3},(_,i)=>i<s.hp?'♥':'♡').join(' ');
  $('dash').disabled = s.dashCooldown > 0; $('dash-cooldown').textContent = s.dashCooldown > 0 ? `${Math.ceil(s.dashCooldown)} СЕК` : 'ГОТОВ';
}
function draw() {
  if (!state) return;
  const s = state, p = s.player, w=s.w, h=s.h;
  ctx.clearRect(0,0,w,h); ctx.fillStyle='#091124'; ctx.fillRect(0,0,w,h);
  ctx.strokeStyle='#23314c'; ctx.lineWidth=1;
  const grid=34, ox=(s.time*7)%grid, oy=(s.time*4)%grid;
  for(let x=ox;x<w;x+=grid){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,h);ctx.stroke();}
  for(let y=oy;y<h;y+=grid){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke();}
  ctx.strokeStyle='#344c60';ctx.strokeRect(11,11,w-22,h-22);
  for(const pickup of s.pickups){ctx.fillStyle='#d7ff4a';ctx.shadowColor='#d7ff4a';ctx.shadowBlur=15;ctx.beginPath();ctx.arc(pickup.x,pickup.y,pickup.r,0,Math.PI*2);ctx.fill();}
  ctx.shadowBlur=0;
  for(const enemy of s.enemies){
    ctx.save();ctx.translate(enemy.x,enemy.y);ctx.rotate(enemy.pulse*.15);ctx.fillStyle=enemy.color;ctx.shadowColor=enemy.color;ctx.shadowBlur=12;
    ctx.beginPath();for(let i=0;i<6;i++){const a=i*Math.PI/3;const r=enemy.r*(i%2?.82:1);if(i)ctx.lineTo(Math.cos(a)*r,Math.sin(a)*r);else ctx.moveTo(Math.cos(a)*r,Math.sin(a)*r);}ctx.closePath();ctx.fill();
    ctx.fillStyle='#091124';ctx.beginPath();ctx.arc(0,0,enemy.r*.35,0,Math.PI*2);ctx.fill();ctx.restore();
  }
  for(const bullet of s.bullets){ctx.fillStyle='#d7ff4a';ctx.shadowColor='#d7ff4a';ctx.shadowBlur=10;ctx.beginPath();ctx.arc(bullet.x,bullet.y,bullet.r,0,Math.PI*2);ctx.fill();}
  ctx.shadowBlur=0;
  for(const particle of s.particles){ctx.globalAlpha=Math.max(0,Math.min(1,particle.life*2));ctx.fillStyle=particle.color;ctx.fillRect(particle.x-2,particle.y-2,4,4);}ctx.globalAlpha=1;
  if(s.invulnerable<=0 || Math.floor(s.time*14)%2===0){
    ctx.save();ctx.translate(p.x,p.y);ctx.rotate(Math.atan2(p.vy,p.vx)+Math.PI/2);ctx.shadowColor='#d7ff4a';ctx.shadowBlur=20;ctx.fillStyle='#d7ff4a';
    ctx.beginPath();ctx.moveTo(0,-17);ctx.lineTo(12,12);ctx.lineTo(0,7);ctx.lineTo(-12,12);ctx.closePath();ctx.fill();
    ctx.fillStyle='#091124';ctx.fillRect(-3,-3,6,7);ctx.restore();
  }
  if(joystick){ctx.strokeStyle='#d7ff4a88';ctx.lineWidth=2;ctx.beginPath();ctx.arc(joystick.startX,joystick.startY,34,0,Math.PI*2);ctx.stroke();ctx.fillStyle='#d7ff4a88';ctx.beginPath();ctx.arc(joystick.startX+joystick.x*25,joystick.startY+joystick.y*25,9,0,Math.PI*2);ctx.fill();}
}
function loop(now) {
  if (!state || state.ended) return;
  const dt = Math.min((now-lastFrame)/1000,.05); lastFrame=now;
  if (!state.paused) update(dt);
  draw();
  if (!state.ended) frame=requestAnimationFrame(loop);
}
async function end(victory) {
  const s=state; if(!s||s.ended)return;s.ended=true;cancelAnimationFrame(frame);
  localBest=Math.max(localBest,s.score);localStorage.setItem('neon-best',String(localBest));setBest();
  $('result-label').textContent=victory?'АРЕНА ЗАЧИЩЕНА':'ЗАБЕГ ЗАВЕРШЁН';
  $('result-title').textContent=victory?'ТЫ ВЫЖИЛ!':'ЕЩЁ ОДИН РАУНД?';
  $('final-score').textContent=fmt(s.score);$('final-kills').textContent=fmt(s.kills);
  $('final-time').textContent=`${Math.floor(s.time)}с`;$('final-best').textContent=fmt(Math.max(localBest,serverBest));
  $('save-status').textContent=tg?.initData?'Сохраняем результат…':'Локальный режим: открой игру в Telegram для рейтинга.';
  show('result');
  if(!s.runId){if(tg?.initData)$('save-status').textContent='Рейтинг недоступен. Рекорд сохранён на устройстве.';return;}
  try {
    const result=await api('/api/score',{method:'POST',body:JSON.stringify({runId:s.runId,score:s.score,seconds:(Date.now()-s.wallStart)/1000})});
    serverBest=result.best;leaders=result.leaders;setBest();$('final-best').textContent=fmt(Math.max(localBest,serverBest));
    $('save-status').textContent=result.isRecord?'✦ Новый рекорд сохранён!':'Результат сохранён.';
  } catch {$('save-status').textContent='Не удалось сохранить результат. Локальный рекорд остался.';}
}
function togglePause(){if(!state||state.ended)return;state.paused=!state.paused;$('pause-overlay').classList.toggle('hidden',!state.paused);$('pause').textContent=state.paused?'ПРОДОЛЖИТЬ ▶':'ПАУЗА ‖';lastFrame=performance.now();}
function pointerPosition(event){const r=canvas.getBoundingClientRect();return{x:event.clientX-r.left,y:event.clientY-r.top};}
canvas.addEventListener('pointerdown',e=>{if(!state||state.paused)return;const p=pointerPosition(e);joystick={id:e.pointerId,startX:p.x,startY:p.y,x:0,y:0};canvas.setPointerCapture(e.pointerId);});
canvas.addEventListener('pointermove',e=>{if(!joystick||joystick.id!==e.pointerId)return;const p=pointerPosition(e),dx=p.x-joystick.startX,dy=p.y-joystick.startY,length=Math.hypot(dx,dy);joystick.x=length>36?dx/length:dx/36;joystick.y=length>36?dy/length:dy/36;});
for(const type of ['pointerup','pointercancel'])canvas.addEventListener(type,e=>{if(joystick?.id===e.pointerId)joystick=null;});
window.addEventListener('keydown',e=>{const key=e.key.toLowerCase();if(['w','a','s','d','arrowup','arrowleft','arrowdown','arrowright',' '].includes(key)){e.preventDefault();keys.add(key);}if(key===' '&&currentScreen==='game'&&!e.repeat)tryDash();if(key==='escape'&&currentScreen==='game')togglePause();});
window.addEventListener('keyup',e=>keys.delete(e.key.toLowerCase()));
document.addEventListener('visibilitychange',()=>{if(document.hidden&&state&&!state.ended&&!state.paused)togglePause();});
$('play').onclick=start;$('retry').onclick=start;$('dash').onclick=tryDash;$('pause').onclick=togglePause;
for(const id of ['show-leaders','result-leaders'])$(id).onclick=()=>{returnScreen=currentScreen;show('leaders');loadLeaders();};
$('leaders-back').onclick=()=>show(returnScreen);
$('sound').onclick=()=>{soundOn=!soundOn;localStorage.setItem('neon-sound',soundOn?'on':'off');$('sound').classList.toggle('muted',!soundOn);$('sound').setAttribute('aria-label',soundOn?'Звук включён':'Звук выключен');if(soundOn)sound('pickup');};
$('sound').classList.toggle('muted',!soundOn);
loadLeaders();
