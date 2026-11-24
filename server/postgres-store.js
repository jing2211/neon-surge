import { readFile } from 'node:fs/promises';
import pg from 'pg';

export function createPostgresStore(connectionString, legacyFile, db = new pg.Pool({ connectionString, max: 3 })) {
  async function record(user, duration, score) {
    const result = await db.query(
      `INSERT INTO neon_scores (user_id, duration, name, score)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, duration) DO UPDATE
       SET name = EXCLUDED.name, score = EXCLUDED.score, updated_at = NOW()
       WHERE neon_scores.score < EXCLUDED.score
       RETURNING score`,
      [user.id, duration, user.name, score]
    );
    return result.rowCount > 0;
  }

  return {
    async load() {
      await db.query(`CREATE TABLE IF NOT EXISTS neon_scores (
        user_id TEXT NOT NULL,
        duration INTEGER NOT NULL CHECK (duration IN (60, 90, 180)),
        name TEXT NOT NULL,
        score INTEGER NOT NULL CHECK (score >= 0),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (user_id, duration)
      )`);
      let players;
      try { players = JSON.parse(await readFile(legacyFile, 'utf8')); }
      catch (error) { if (error.code !== 'ENOENT') throw error; return; }
      for (const [id, player] of Object.entries(players)) {
        const scores = player.scores || (player.score ? { 90: player.score } : {});
        for (const [duration, score] of Object.entries(scores)) {
          if (![60, 90, 180].includes(Number(duration)) || !Number.isSafeInteger(score) || score < 0) continue;
          await record({ id, name: String(player.name || 'Игрок').slice(0, 32) }, Number(duration), score);
        }
      }
    },
    async leaderboard(duration) {
      const result = await db.query(
        'SELECT name, score FROM neon_scores WHERE duration = $1 ORDER BY score DESC, name ASC LIMIT 20',
        [duration]
      );
      return result.rows;
    },
    async personal(id, duration) {
      const result = await db.query('SELECT score FROM neon_scores WHERE user_id = $1 AND duration = $2', [id, duration]);
      return result.rows[0]?.score || 0;
    },
    record
  };
}
