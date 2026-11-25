const $ = id => document.getElementById(id);
const canvas = $('arena');
const ctx = canvas.getContext('2d');
let ws, slot = 0, snapshot, active = false, roomCode = '', pointer = null;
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
    if (data.type === 'start') { active = true; $('lobby').hidden = true; $('arena-section').hidden = false; requestAnimationFrame(draw); }
    if (data.type === 'state') {
      snapshot = data;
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
function draw() {
  if (!active) return;
  ctx.fillStyle = '#0c1528'; ctx.fillRect(0, 0, 800, 600);
  ctx.strokeStyle = '#23314c';
  for (let x = 0; x < 800; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 600); ctx.stroke(); }
  for (let y = 0; y < 600; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(800, y); ctx.stroke(); }
  if (snapshot) {
    snapshot.players.forEach((p, i) => {
      ctx.fillStyle = p.inv > 0 ? '#fff' : i === slot ? '#b5ff3f' : '#42d9ff';
      ctx.beginPath(); ctx.moveTo(p.x, p.y - 17); ctx.lineTo(p.x - 13, p.y + 13); ctx.lineTo(p.x + 13, p.y + 13); ctx.closePath(); ctx.fill();
    });
    ctx.fillStyle = '#ff6f91';
    for (const e of snapshot.enemies) { ctx.fillStyle = e.boss ? '#ff3e8a' : '#ff6f91'; ctx.beginPath(); ctx.arc(e.x, e.y, e.boss ? 36 : 12, 0, Math.PI * 2); ctx.fill(); if (e.boss) { ctx.fillStyle = '#401427'; ctx.fillRect(e.x - 40, e.y - 51, 80, 7); ctx.fillStyle = '#ff3e8a'; ctx.fillRect(e.x - 40, e.y - 51, 80 * Math.max(0, e.hp) / 150, 7); } }
    ctx.fillStyle = '#ff3e8a'; for (const b of snapshot.enemyShots) { ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = '#eaff9b';
    for (const b of snapshot.bullets) { ctx.beginPath(); ctx.arc(b.x, b.y, 4, 0, Math.PI * 2); ctx.fill(); }
  }
  requestAnimationFrame(draw);
}
function input() {
  let x = Number(keys.has('d') || keys.has('arrowright')) - Number(keys.has('a') || keys.has('arrowleft'));
  let y = Number(keys.has('s') || keys.has('arrowdown')) - Number(keys.has('w') || keys.has('arrowup'));
  if (pointer) { x = pointer.x; y = pointer.y; }
  send({ type: 'input', x, y });
}
setInterval(input, 50);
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
for (const type of ['pointerup', 'pointercancel']) pad.addEventListener(type, () => { pointer = null; $('thumb').style.transform = 'translate(-50%,-50%)'; });
$('create').onclick = () => connect('create');
$('join').onclick = () => connect('join', $('code').value.trim());
$('share').onclick = async () => {
  const url = `${location.origin}/coop?room=${roomCode}`;
  if (navigator.share) { try { await navigator.share({ title: 'NEON SURGE вдвоём', url }); } catch {} }
  else { await navigator.clipboard.writeText(url); status('Ссылка скопирована'); }
};
const invite = new URLSearchParams(location.search).get('room');
if (invite && /^[a-f0-9]{10}$/i.test(invite)) { $('code').value = invite.toUpperCase(); connect('join', invite); }
