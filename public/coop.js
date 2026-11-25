const $ = id => document.getElementById(id);
const canvas = $('arena');
const ctx = canvas.getContext('2d');
let ws, slot = 0, snapshot, active = false, roomCode = '', pointer = null;
let renderPlayers = null, lastFrame = 0, canvasPointer = null;
const keys = new Set();
function status(message) { $('status').textContent = message; }
function send(data) { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data)); }
function connect(action, code) {
  if (ws && ws.readyState < WebSocket.CLOSING) ws.close();
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/coop/ws`);
  status('Подключение…');
  ws.onopen = () => send({ type: action, code });
  ws.onmessage = event => {
    const data = JSON.parse(event.data);
    if (data.type === 'error') status(data.message);
    if (data.type === 'joined') {
      slot = data.slot; roomCode = data.code;
      status(`Комната ${roomCode}. ${slot === 0 ? 'Ждём второго игрока…' : 'Подключено!'}`);
      $('share').hidden = slot !== 0;
    }
    if (data.type === 'start') { active = true; renderPlayers = null; lastFrame = 0; $('lobby').hidden = true; $('arena-section').hidden = false; requestAnimationFrame(draw); }
    if (data.type === 'state') {
      snapshot = data;
      if (!renderPlayers) renderPlayers = data.players.map(p => ({ x: p.x, y: p.y, vx: 0, vy: -1 }));
      $('wave').textContent = data.wave;
      $('time').textContent = `00:${String(Math.max(0, Math.ceil(90 - data.time))).padStart(2, '0')}`;
      $('hp').textContent = data.hp;
      $('score').textContent = data.score;
    }
    if (data.type === 'ended') { active = false; $('result').textContent = `${data.reason} · общий счёт ${data.score}`; }
  };
  ws.onclose = () => { if (active) { active = false; $('result').textContent = 'Соединение потеряно'; } else if (!$('lobby').hidden) status('Соединение закрыто'); };
  ws.onerror = () => status('Не удалось подключиться');
}
function movement() {
  let x = Number(keys.has('d') || keys.has('arrowright')) - Number(keys.has('a') || keys.has('arrowleft'));
  let y = Number(keys.has('s') || keys.has('arrowdown')) - Number(keys.has('w') || keys.has('arrowup'));
  if (pointer) { x = pointer.x; y = pointer.y; }
  const length = Math.max(1, Math.hypot(x, y));
  return { x: x / length, y: y / length };
}
function drawShip(p, color, own) {
  ctx.save(); ctx.translate(p.x, p.y);
  ctx.rotate(Math.atan2(p.vy, p.vx) + Math.PI / 2);
  ctx.shadowColor = color; ctx.shadowBlur = 20;
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.moveTo(0, -17); ctx.lineTo(12, 12); ctx.lineTo(0, 7); ctx.lineTo(-12, 12); ctx.closePath(); ctx.fill();
  ctx.shadowBlur = 0; ctx.fillStyle = '#091124'; ctx.fillRect(-3, -3, 6, 7);
  ctx.restore();
  if (own) { ctx.strokeStyle = '#d7ff4a88'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(p.x, p.y, 23, 0, Math.PI * 2); ctx.stroke(); }
}
function draw(now) {
  if (!active) return;
  const dt = Math.min((now - (lastFrame || now)) / 1000, .05); lastFrame = now;
  ctx.fillStyle = '#091124'; ctx.fillRect(0, 0, 800, 600);
  ctx.strokeStyle = '#23314c'; ctx.lineWidth = 1;
  for (let x = 0; x < 800; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 600); ctx.stroke(); }
  for (let y = 0; y < 600; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(800, y); ctx.stroke(); }
  ctx.strokeStyle = '#344c60'; ctx.strokeRect(11, 11, 778, 578);
  if (snapshot) {
    for (const [i, p] of snapshot.players.entries()) {
      const render = renderPlayers[i];
      if (i === slot) {
        const move = movement();
        render.x = Math.max(18, Math.min(782, render.x + move.x * 220 * dt));
        render.y = Math.max(18, Math.min(582, render.y + move.y * 220 * dt));
        const error = Math.hypot(p.x - render.x, p.y - render.y);
        const correction = error > 80 ? 1 : 1 - Math.exp(-3 * dt);
        render.x += (p.x - render.x) * correction; render.y += (p.y - render.y) * correction;
        if (Math.hypot(move.x, move.y) > .1) { render.vx = move.x; render.vy = move.y; }
      } else {
        const smoothing = 1 - Math.exp(-15 * dt);
        const dx = p.x - render.x, dy = p.y - render.y;
        render.x += dx * smoothing; render.y += dy * smoothing;
        if (Math.hypot(dx, dy) > 1) { render.vx = dx; render.vy = dy; }
      }
      drawShip(render, p.inv > 0 ? '#fff' : i === slot ? '#d7ff4a' : '#65e7ed', i === slot);
    }
    for (const e of snapshot.enemies) {
      ctx.fillStyle = e.boss ? '#ff3e8a' : '#ff795a'; ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 12;
      ctx.beginPath();
      const radius = e.boss ? 36 : 13;
      for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3, r = radius * (i % 2 ? .82 : 1); if (i) ctx.lineTo(e.x + Math.cos(a) * r, e.y + Math.sin(a) * r); else ctx.moveTo(e.x + Math.cos(a) * r, e.y + Math.sin(a) * r); }
      ctx.closePath(); ctx.fill(); ctx.shadowBlur = 0;
      if (e.boss) { ctx.fillStyle = '#401427'; ctx.fillRect(e.x - 40, e.y - 53, 80, 7); ctx.fillStyle = '#ff3e8a'; ctx.fillRect(e.x - 40, e.y - 53, 80 * Math.max(0, e.hp) / 150, 7); }
    }
    ctx.fillStyle = '#ff3e8a'; for (const b of snapshot.enemyShots) { ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = '#d7ff4a'; for (const b of snapshot.bullets) { ctx.beginPath(); ctx.arc(b.x, b.y, 4, 0, Math.PI * 2); ctx.fill(); }
  }
  if (canvasPointer) { ctx.strokeStyle = '#d7ff4a88'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(canvasPointer.startX, canvasPointer.startY, 34, 0, Math.PI * 2); ctx.stroke(); }
  requestAnimationFrame(draw);
}
function input() { if (active) send({ type: 'input', ...movement() }); }
setInterval(input, 33);
window.addEventListener('keydown', e => { keys.add(e.key.toLowerCase()); if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key)) e.preventDefault(); });
window.addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
const pad = $('pad');
function movePointer(e) {
  const r = pad.getBoundingClientRect(), x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2, length = Math.max(1, Math.hypot(x, y));
  pointer = { x: x / Math.max(42, length), y: y / Math.max(42, length) };
  $('thumb').style.transform = `translate(calc(-50% + ${pointer.x * 35}px), calc(-50% + ${pointer.y * 35}px))`;
}
pad.addEventListener('pointerdown', e => { pad.setPointerCapture(e.pointerId); movePointer(e); });
pad.addEventListener('pointermove', e => { if (pad.hasPointerCapture(e.pointerId)) movePointer(e); });
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) pad.addEventListener(type, () => { pointer = null; $('thumb').style.transform = 'translate(-50%,-50%)'; });
function canvasMove(e) {
  const r = canvas.getBoundingClientRect();
  const x = (e.clientX - r.left) * 800 / r.width, y = (e.clientY - r.top) * 600 / r.height;
  const dx = x - canvasPointer.startX, dy = y - canvasPointer.startY, length = Math.max(36, Math.hypot(dx, dy));
  pointer = { x: dx / length, y: dy / length };
}
canvas.addEventListener('pointerdown', e => { if (!active || pointer) return; e.preventDefault(); const r = canvas.getBoundingClientRect(); canvasPointer = { id: e.pointerId, startX: (e.clientX - r.left) * 800 / r.width, startY: (e.clientY - r.top) * 600 / r.height }; canvas.setPointerCapture(e.pointerId); canvasMove(e); });
canvas.addEventListener('pointermove', e => { if (canvasPointer?.id === e.pointerId) { e.preventDefault(); canvasMove(e); } });
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, e => { if (canvasPointer?.id === e.pointerId) { canvasPointer = null; pointer = null; } });
$('create').onclick = () => connect('create');
$('join').onclick = () => connect('join', $('code').value.trim());
$('share').onclick = async () => {
  const url = `${location.origin}/coop?room=${roomCode}`;
  if (navigator.share) { try { await navigator.share({ title: 'NEON SURGE вдвоём', url }); } catch {} }
  else { await navigator.clipboard.writeText(url); status('Ссылка скопирована'); }
};
const invite = new URLSearchParams(location.search).get('room');
if (invite && /^[a-f0-9]{10}$/i.test(invite)) { $('code').value = invite.toUpperCase(); connect('join', invite); }
