import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { aheadOfBoard } from '../src/lib/server/beat-critic.ts';
import { fromFen, moveFromUci, play } from '../src/lib/server/chess.ts';
import { loadCourse } from '../src/lib/server/course.ts';
import { type MoveRow, openDb } from '../src/lib/server/db.ts';
import { lessonBeats, lessonBoard } from '../src/lib/server/lessons.ts';
import { courseDir } from '../src/lib/server/paths.ts';
import { type Explanation, quizAheadOfBoard } from '../src/lib/server/verify.ts';

function withCourse(check: (db: DatabaseSync) => void) {
  const dir = mkdtempSync(join(tmpdir(), 'chessame-beats-'));
  const db = openDb(join(dir, 'course.db'));
  try {
    loadCourse(db, courseDir, true);
    check(db);
  } finally {
    db.close();
    rmSync(dir, { recursive: true });
  }
}

test('no lesson beat in the course, in any opening with its move, steps past its line or names a piece on a square the board has not shown', () => {
  withCourse((db) => {
    assert.equal(db.prepare('SELECT count(*) AS n FROM lesson_beats WHERE lines IS NULL').get()!.n, 0);
    const moves = db.prepare('SELECT m.* FROM moves m JOIN lesson_beats b ON b.from_epd = m.from_epd AND b.uci = m.uci').all() as unknown as MoveRow[];
    const slips = moves.flatMap((m) => aheadOfBoard(lessonBoard(db, m), lessonBeats(db, m.from_epd, m.uci)!)
      .map((p) => `${m.opening} L${m.level} ${m.kind} ${m.san}: "${p.sentence}" ${p.issue}`));
    assert.deepEqual(slips, []);
  });
});

test('a move several openings share, and so share its explanation and beats, is the same kind of error in all of them or in none', () => {
  withCourse((db) => {
    const split = db.prepare(`SELECT san, group_concat(opening || ' ' || kind, ', ') AS kinds FROM moves WHERE kind <> 'punish'
        GROUP BY from_epd, uci HAVING COUNT(DISTINCT CASE WHEN kind IN ('mistake', 'blunder') THEN kind ELSE 'sound' END) > 1`).all();
    assert.deepEqual(split.map((r) => `${r.san}: ${r.kinds}`), []);
  });
});

test('no why-question in the course that passed its checks names a piece on a square that neither the board beside it nor a move it names shows', () => {
  withCourse((db) => {
    const rows = db.prepare(`SELECT m.opening, m.san, m.uci, p.fen, e.body FROM moves m
        JOIN explanations e ON e.from_epd = m.from_epd AND e.uci = m.uci AND e.problems = '[]'
        JOIN positions p ON p.opening = m.opening AND p.epd = m.from_epd
        WHERE m.kind <> 'punish' GROUP BY m.from_epd, m.uci`).all() as { opening: string; san: string; uci: string; fen: string; body: string }[];
    const slips = rows.flatMap((r) => {
      const e = JSON.parse(r.body) as Explanation;
      const before = fromFen(r.fen);
      return quizAheadOfBoard(before, play(before, moveFromUci(before, r.uci)).after, e.quiz_question, e.quiz_answer)
        .map((p) => `${r.opening} ${r.san}: "${e.quiz_question}" ${p}`);
    });
    assert.deepEqual(slips, []);
  });
});
