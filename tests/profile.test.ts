import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { ensureGamesSchema } from '../src/lib/server/games.ts';
import { profile } from '../src/lib/server/profile.ts';

test('mistakes the coach has not explained yet are counted apart from "Something else", and last', () => {
  const db = new DatabaseSync(':memory:');
  ensureGamesSchema(db);
  db.exec(`CREATE TABLE game_slips (game_id TEXT NOT NULL, ply INTEGER NOT NULL, kind TEXT NOT NULL, summary TEXT NOT NULL, punish TEXT NOT NULL,
    better TEXT NOT NULL, explanation TEXT, theme TEXT, PRIMARY KEY (game_id, ply));
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);`);
  db.prepare(`INSERT INTO games (id, played_at, color, result, moves) VALUES ('g', '2026-11-26', 'white', 'loss', 'e4')`).run();
  for (const [ply, mark, theme] of [[1, 'mistake', 'fork'], [3, 'mistake', null], [5, 'blunder', null], [7, 'mistake', 'other'], [9, 'mistake', 'fork']] as const) {
    db.prepare(`INSERT INTO game_moves (game_id, ply, san, cp, win_drop, mark) VALUES ('g', ?, 'x', 0, 0.3, ?)`).run(ply, mark);
    db.prepare(`INSERT INTO game_slips (game_id, ply, kind, summary, punish, better, theme) VALUES ('g', ?, 'material', '', '', '', ?)`).run(ply, theme);
  }

  assert.deepEqual(profile(db).patterns.map((p) => [p.theme, p.name, p.count]), [
    ['fork', 'Walked into a fork or double attack', 2],
    ['other', 'Something else', 1],
    ['unexplained', 'Not explained yet', 2],
  ]);
});
