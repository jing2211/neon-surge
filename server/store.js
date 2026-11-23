import { promises as fs } from 'node:fs';
import path from 'node:path';

export function createStore(file) {
  let players = {};
  let saveQueue = Promise.resolve();
  const mode = duration => String(duration);
  return {
    async load() {
      try {
        players = JSON.parse(await fs.readFile(file, 'utf8'));
        for (const player of Object.values(players)) {
          if (!player.scores) player.scores = player.score ? { 90: player.score } : {};
          delete player.score;
        }
      }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
    },
    leaderboard(duration) {
      return Object.values(players).filter(player => Number.isFinite(player.scores?.[mode(duration)]))
        .map(player => ({ name: player.name, score: player.scores[mode(duration)] }))
        .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, 20);
    },
    personal(id, duration) { return players[id]?.scores?.[mode(duration)] || 0; },
    async record(user, duration, score) {
      if (score <= (players[user.id]?.scores?.[mode(duration)] || 0)) return false;
      const player = players[user.id] || { id: user.id, name: user.name, scores: {} };
      player.name = user.name;
      player.scores[mode(duration)] = score;
      player.updatedAt = new Date().toISOString();
      players[user.id] = player;
      saveQueue = saveQueue.then(async () => {
        await fs.mkdir(path.dirname(file), { recursive: true });
        const tmp = `${file}.${process.pid}.tmp`;
        await fs.writeFile(tmp, JSON.stringify(players, null, 2), { mode: 0o600 });
        await fs.rename(tmp, file);
      });
      await saveQueue;
      return true;
    }
  };
}
