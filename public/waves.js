export function waveAt(seconds, length = 20) {
  return 1 + Math.floor(Math.max(0, seconds) / length);
}

export const BOSS_WAVE = 4;
export const BOSS_HP = 150;

export function wavePressure(wave) {
  const level = Math.max(1, Math.floor(wave));
  return {
    batch: Math.min(6, level),
    interval: Math.max(0.55, 1.5 - (level - 1) * 0.12),
    cap: Math.min(70, 12 + level * 8)
  };
}
