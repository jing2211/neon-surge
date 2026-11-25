export function waveAt(seconds, length = 20) {
  return 1 + Math.floor(Math.max(0, seconds) / length);
}

export const BOSS_WAVE = 4;
export const BOSS_HP = 150;

export function wavePressure(wave) {
  const level = Math.max(1, Math.floor(wave));
  return {
    batch: Math.min(5, 1 + Math.floor(level * 0.7)),
    interval: Math.max(0.65, 1.65 - (level - 1) * 0.11),
    cap: Math.min(58, 10 + level * 6)
  };
}
