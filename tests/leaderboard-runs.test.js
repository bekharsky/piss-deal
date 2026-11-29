import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { listLeaderboardRuns, saveLeaderboardRun } from '../worker/leaderboard-runs.js';
import { createLeaderboard } from '../src/ui/leaderboard.js';

function bind(sqlite, sql, args = []) {
  return {
    bind: (...values) => bind(sqlite, sql, values),
    first: async () => sqlite.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
  };
}

test('each completed run ranks separately even when the nickname is the same', async () => {
  const sqlite = new DatabaseSync(':memory:');
  try {
    sqlite.exec(await readFile(new URL('../worker/schema.sql', import.meta.url), 'utf8'));
    const db = {
      prepare: sql => bind(sqlite, sql),
      batch: async statements => Promise.all(statements.map(statement => statement.all())),
    };
    assert.deepEqual(await listLeaderboardRuns(db), { entries: [], run: null });

    const run = (index, score) => ({
      runId: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
      nickname: 'Same Player', score, wave: 1,
    });
    const low = run(6, 12);
    for (let index = 0; index < 5; index++) await saveLeaderboardRun(db, run(index, 100 - index));
    const before = await saveLeaderboardRun(db, low);
    assert.deepEqual(await saveLeaderboardRun(db, low), before);
    assert.equal(await saveLeaderboardRun(db, { ...low, score: 999 }), null);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM leaderboard_runs').get().n, 6);

    const result = await listLeaderboardRuns(db, low.runId);
    assert.deepEqual(result.entries.map(entry => entry.score), [100, 99, 98, 97, 96]);
    assert.equal(result.run.rank, 6);
    assert.equal(result.run.score, 12);
  } finally { sqlite.close(); }
});

test('ties use timestamp and then run ID for both the list and rank', async () => {
  const sqlite = new DatabaseSync(':memory:');
  try {
    sqlite.exec(await readFile(new URL('../worker/schema.sql', import.meta.url), 'utf8'));
    const db = {
      prepare: sql => bind(sqlite, sql),
      batch: async statements => Promise.all(statements.map(statement => statement.all())),
    };
    const insert = sqlite.prepare('INSERT INTO leaderboard_runs VALUES (?,?,?,?,?)');
    const id = index => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
    insert.run(id(3), 'Second', 100, 1, '2026-11-29T00:00:00.000Z');
    insert.run(id(2), 'First', 100, 1, '2026-11-29T00:00:00.000Z');
    insert.run(id(1), 'Third', 100, 1, '2026-11-29T00:00:01.000Z');
    const result = await listLeaderboardRuns(db, id(3));
    assert.deepEqual(result.entries.map(entry => entry.nickname), ['First', 'Second', 'Third']);
    assert.equal(result.run.rank, 2);
  } finally { sqlite.close(); }
});

test('two finishes get distinct run IDs while Retry reuses the last ID', async t => {
  const posts = [], lookups = [];
  let pending = false;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (options.method === 'POST') {
      posts.push(JSON.parse(options.body));
      return { ok: !pending };
    }
    lookups.push(new URL(url).searchParams.get('runId'));
    return { ok: true, json: async () => ({ entries: [], run: null }) };
  });
  const node = () => ({
    events: {},
    addEventListener(event, listener) { this.events[event] = listener; },
    replaceChildren() {},
  });
  const nameInput = node(), retryButton = node(), submitStatus = node();
  const leaderboard = createLeaderboard({ nameInput, retryButton, submitStatus,
    list: node(), listStatus: node(), apiUrl: 'https://scores.example' });
  nameInput.value = 'Same Player';
  await leaderboard.submit(199, 2);
  pending = true;
  await leaderboard.submit(12, 1);
  assert.equal(retryButton.hidden, false);
  pending = false;
  retryButton.events.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(posts.length, 3);
  assert.notEqual(posts[1].runId, posts[0].runId);
  assert.deepEqual(posts[2], posts[1]);
  assert.equal(lookups.at(-1), posts[1].runId);
  leaderboard.clearResult();
  await leaderboard.refresh();
  assert.equal(lookups.at(-1), null);
});
