const rankedBy = 'score DESC, created_at ASC, run_id ASC';

export async function listLeaderboardRuns(db, runId) {
  const top = db.prepare(`
    SELECT nickname, score, wave, created_at AS createdAt
    FROM leaderboard_runs ORDER BY ${rankedBy} LIMIT 5
  `);
  if (!runId) return { entries: (await top.all()).results ?? [], run: null };

  const current = db.prepare(`
    SELECT current.nickname, current.score, current.wave, current.created_at AS createdAt,
      1 + (SELECT COUNT(*) FROM leaderboard_runs AS other
           WHERE other.score > current.score
              OR (other.score = current.score AND (other.created_at, other.run_id) < (current.created_at, current.run_id))) AS rank
    FROM leaderboard_runs AS current WHERE current.run_id = ?
  `).bind(runId);
  // Both reads see the same standings, including when a new run arrives
  // between the top-five read and the calculation of the player's rank.
  const [topResult, currentResult] = await db.batch([top, current]);
  return { entries: topResult.results ?? [], run: currentResult.results?.[0] ?? null };
}

export async function saveLeaderboardRun(db, { runId, nickname, score, wave }) {
  const saved = await db.prepare(`
    INSERT INTO leaderboard_runs (run_id, nickname, score, wave)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(run_id) DO NOTHING
    RETURNING nickname, score, wave, created_at AS createdAt
  `).bind(runId, nickname, score, wave).first();
  if (saved) return saved;
  // A retry reuses the same run ID and preserves the original timestamp.
  const previous = await db.prepare(`
    SELECT nickname, score, wave, created_at AS createdAt
    FROM leaderboard_runs WHERE run_id = ?
  `).bind(runId).first();
  return previous?.nickname === nickname && previous.score === score && previous.wave === wave ? previous : null;
}
