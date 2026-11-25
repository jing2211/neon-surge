import { BOSS_HP, BOSS_WAVE } from './waves.js';

export function createBoss(x, y) {
  return { x, y, r: 36, hp: BOSS_HP, maxHp: BOSS_HP, speed: 32,
    color: '#ff3e8a', value: 1500, xp: 12, pulse: 0, boss: true,
    attackTimer: 1.5, attackIndex: 0 };
}

export function bossAttack(boss, target) {
  const kind = boss.attackIndex++ % 5;
  const aim = Math.atan2(target.y - boss.y, target.x - boss.x);
  const shots = [];
  const add = (angle, speed, r = 6) => shots.push({ x: boss.x, y: boss.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, r, life: 5, kind });
  if (kind === 0) add(aim, 250, 9);
  if (kind === 1) for (const offset of [-.5, 0, .5]) add(aim + offset, 210);
  if (kind === 2) for (let i = 0; i < 10; i++) add(i * Math.PI / 5, 145);
  if (kind === 3) for (let i = 0; i < 7; i++) add(aim + i * .42, 165 + i * 12);
  if (kind === 4) for (let i = 0; i < 4; i++) { add(i * Math.PI / 2, 220, 8); add(i * Math.PI / 2 + .22, 180); }
  return shots;
}

export { BOSS_HP, BOSS_WAVE };
