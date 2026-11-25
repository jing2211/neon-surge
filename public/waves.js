export function waveAt(seconds, length = 20) {
  return 1 + Math.floor(Math.max(0, seconds) / length);
}

export const BOSS_WAVE = 4;
export const BOSS_HP = 150;

export function wavePressure(wave) {
  const level = Math.max(1, Math.floor(wave));
  return {
    batch: level <= 3 ? 1 : Math.min(4, 1 + Math.floor((level - 2) / 2)),
    interval: Math.max(0.75, 1.85 - (level - 1) * 0.1),
    cap: level <= 3 ? 8 + level * 2 : Math.min(42, 14 + (level - 3) * 6)
  };
}
