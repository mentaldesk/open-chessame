import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { openDb } from '../src/lib/server/db.ts';
import { sharedEngine } from '../src/lib/server/engine.ts';
import { ensureGamesSchema } from '../src/lib/server/games.ts';
import { reviewGame } from '../src/lib/server/play.ts';
import { reschedule } from '../src/lib/server/progress.ts';
import { attempt, ensureSlipSchema, gameSlips, logAttempt, slipSchedule } from '../src/lib/server/slips.ts';

after(() => sharedEngine().quit());

const stored = (db: DatabaseSync, ply: number) =>
  ({ ...db.prepare("SELECT card, due, attempts, missed, solved_at FROM game_slips WHERE game_id = 'g' AND ply = ?").get(ply) });

const addSlip = (db: DatabaseSync, ply: number) =>
  db.prepare("INSERT INTO game_slips (game_id, ply, kind, summary, punish, better) VALUES ('g', ?, 'material', '', '', '')").run(ply);

test('a slip practised before slip_log carries on from where it stood', () => {
  const db = new DatabaseSync(':memory:');
  ensureGamesSchema(db);
  db.exec(`CREATE TABLE game_slips (
    game_id TEXT NOT NULL, ply INTEGER NOT NULL, kind TEXT NOT NULL, summary TEXT NOT NULL, punish TEXT NOT NULL, better TEXT NOT NULL,
    explanation TEXT, attempts INTEGER NOT NULL DEFAULT 0, solved_at TEXT, theme TEXT, card TEXT, due TEXT, missed INTEGER NOT NULL DEFAULT 0,
    verdict_version INTEGER NOT NULL DEFAULT 1, PRIMARY KEY (game_id, ply))`);
  const first = reschedule(null, 3, new Date('2026-11-30T10:00:00.000Z'));
  db.prepare(`INSERT INTO game_slips (game_id, ply, kind, summary, punish, better, attempts, solved_at, card, due)
    VALUES ('g', 6, 'material', '', '', '', 1, '2026-11-30 10:00:00', ?, ?)`).run(first.card, first.due);
  addSlip(db, 8);

  ensureSlipSchema(db);
  const solved_at = '2026-11-30T10:00:00.000Z';
  assert.deepEqual(stored(db, 6), { ...first, attempts: 1, missed: 0, solved_at });
  for (const ply of [6, 8]) assert.deepEqual(slipSchedule(db, 'g', ply), stored(db, ply));

  const missedAt = new Date('2026-12-05T10:00:00.000Z');
  logAttempt(db, 'g', 6, 1, missedAt);
  assert.deepEqual(stored(db, 6), { ...reschedule(first.card, 1, missedAt), attempts: 2, missed: 1, solved_at });
  assert.deepEqual(slipSchedule(db, 'g', 6), stored(db, 6));
});

test('attempts replay in the order they were made, whatever order their rows arrived in', () => {
  const db = new DatabaseSync(':memory:');
  ensureSlipSchema(db);
  addSlip(db, 6);
  const tries = [
    { at: '2026-12-01T10:00:00.000Z', rating: 1 },
    { at: '2026-12-02T10:00:00.000Z', rating: 2 },
    { at: '2026-12-04T10:00:00.000Z', rating: 3 },
  ] as const;
  for (const i of [2, 0, 1]) {
    db.prepare("INSERT INTO slip_log (id, game_id, ply, at, rating) VALUES (?, 'g', 6, ?, ?)").run(randomUUID(), tries[i].at, tries[i].rating);
  }
  let card: { card: string | null; due: string | null } = { card: null, due: null };
  for (const t of tries) card = reschedule(card.card, t.rating, new Date(t.at));
  assert.deepEqual(slipSchedule(db, 'g', 6), { ...card, attempts: 3, missed: 0, solved_at: tries[1].at });
});

test('practising a slip logs each try, and the stored schedule is the replay of the log', async () => {
  const db = openDb(':memory:');
  ensureGamesSchema(db);
  db.prepare("INSERT INTO games (id, played_at, color, opp_name, result, moves) VALUES ('g', '2026-11-24', 'black', 'Maia', 'loss', 'e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7#')").run();
  await reviewGame(db, 'g');
  const tries = [await attempt(db, 'g', 6, 'a7a6'), await attempt(db, 'g', 6, 'd8e7')];
  assert.deepEqual(tries.map((t) => t.ok), [false, true]);
  assert.deepEqual(db.prepare('SELECT rating FROM slip_log ORDER BY at').all().map((r) => r.rating), [1, 2]);
  assert.deepEqual(stored(db, 6), slipSchedule(db, 'g', 6));
  assert.equal(stored(db, 6).attempts, 2);

  const schedule = stored(db, 6);
  db.exec('DELETE FROM game_slips');
  await gameSlips(db, 'g');
  assert.deepEqual(stored(db, 6), schedule, 'slips worked out from scratch take their schedule back from the log');
});

test('a slip for a move no longer marked goes, and slips still marked keep what was written about them', async () => {
  const db = openDb(':memory:');
  ensureGamesSchema(db);
  db.prepare("INSERT INTO games (id, played_at, color, opp_name, result, moves) VALUES ('g', '2026-11-24', 'black', 'Maia', 'loss', 'e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7#')").run();
  const plies = (await gameSlips(db, 'g')).map((s) => s.ply);
  assert.ok(plies.includes(6) && !plies.includes(2));
  const explanation = JSON.stringify({ beats: [], problems: [] });
  db.prepare("UPDATE game_slips SET explanation = ? WHERE game_id = 'g' AND ply = 6").run(explanation);
  db.prepare("INSERT INTO game_slips (game_id, ply, kind, summary, punish, better, verdict_version) VALUES ('g', 2, 'material', '', '', '', 2)").run();
  assert.deepEqual((await gameSlips(db, 'g')).map((s) => s.ply), plies);
  assert.equal((db.prepare("SELECT explanation FROM game_slips WHERE game_id = 'g' AND ply = 6").get() as { explanation: string }).explanation, explanation);
});
