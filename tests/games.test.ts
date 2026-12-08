import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { epd, moveFromSan, play, startPosition } from '../src/lib/server/chess.ts';
import { openDb } from '../src/lib/server/db.ts';
import { courseStays, ensureGamesSchema, gamesReport } from '../src/lib/server/games.ts';
import { ensureProgressSchema } from '../src/lib/server/progress.ts';

function freshDb(): DatabaseSync {
  const db = openDb(':memory:');
  ensureGamesSchema(db);
  ensureProgressSchema(db);
  return db;
}

/** Records a game's course events: the first `inCourse` moves follow the course and the next one, if any, leaves it. */
function record(db: DatabaseSync, game: string, opening: string, you: 'white' | 'black', sans: string[], inCourse: number, best?: string) {
  const insert = db.prepare(`INSERT INTO game_events (game_id, opening, ply, from_epd, uci, san, by_me, kind, loss_cp, best_san)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  let pos = startPosition();
  for (const [i, san] of sans.slice(0, inCourse + 1).entries()) {
    const played = play(pos, moveFromSan(pos, san));
    const left = i === inCourse;
    insert.run(game, opening, i + 1, epd(pos), played.uci, played.san, pos.turn === you ? 1 : 0, left ? 'offbook' : 'main', left ? 180 : null, left ? best ?? null : null);
    pos = played.after;
  }
}

test('a game is measured by the course it followed furthest, up to the move that left it', () => {
  const db = freshDb();
  record(db, 'g1', 'london', 'white', ['d4', 'd5', 'Bf4', 'Nf6', 'e3', 'c5'], 5, 'e6');
  record(db, 'g1', 'london-indian', 'white', ['d4', 'd5'], 1, 'Nf6');
  assert.deepEqual(courseStays(db).get('g1'), { course: 'London System', plies: 5, left: { san: 'c5', byMe: false } });
});

test('a game that ends inside a course has not left it', () => {
  const db = freshDb();
  record(db, 'g2', 'english', 'white', ['c4', 'e5'], 2);
  assert.deepEqual(courseStays(db).get('g2'), { course: 'English Opening', plies: 2, left: null });
  assert.equal(courseStays(db).get('missing'), undefined);
});

test('a departure carries the moves to draw, seen from your side', () => {
  const db = freshDb();
  record(db, 'g3', 'scotch', 'white', ['e4', 'e5', 'Nf3', 'Nc6', 'd4', 'Bb4+'], 5, 'exd4');
  record(db, 'g4', 'italian', 'black', ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'd3'], 6, 'O-O');
  const arrows = (course: string) => {
    const { uci, bestUci, byMe, you } = gamesReport(db).deviations.find((d) => d.course === course && d.kind === 'left')!;
    return { uci, bestUci, byMe, you };
  };
  assert.deepEqual(arrows('scotch'), { uci: 'f8b4', bestUci: 'e5d4', byMe: false, you: 'white' });
  assert.deepEqual(arrows('italian'), { uci: 'd2d3', bestUci: 'e1g1', byMe: false, you: 'black' });
});
