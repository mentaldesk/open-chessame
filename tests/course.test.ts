import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { epd, fen, positionsAlong, startPosition } from '../src/lib/server/chess.ts';
import { loadCourse, saveCourse } from '../src/lib/server/course.ts';
import { openDb } from '../src/lib/server/db.ts';

const start = startPosition();
const lineEnd = epd(positionsAlong(start, ['e2e4', 'e7e5']).at(-1)!);

function withDir(run: (dir: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), 'chessame-course-'));
  try {
    run(dir);
  } finally {
    rmSync(dir, { recursive: true });
  }
}

function courseDb(dir: string, name: string): DatabaseSync {
  const db = openDb(join(dir, name));
  db.prepare('INSERT INTO positions VALUES (?, ?, ?, ?, ?)').run('italian', epd(start), fen(start), '[]', null);
  db.prepare(`INSERT INTO moves (opening, from_epd, uci, san, to_epd, kind, ply, level, share, games, eval_cp, best_cp, best_san, loss_cp, pv)
    VALUES ('italian', ?, 'e2e4', 'e4', '', 'trunk', 1, 1, 0.5, 1200, 30, 30, 'e4', 0, '["e7e5"]')`).run(epd(start));
  db.prepare("INSERT INTO explanations VALUES (?, 'e2e4', '{\"idea\":\"Centre.\"}', 'sonnet', '[]', '2026-11-22T05:00:00.000Z', NULL, NULL)").run(epd(start));
  return db;
}

const rows = (db: DatabaseSync, sql: string) => db.prepare(sql).all().map((r) => ({ ...r }));

test('a saved course loads into an empty database unchanged, without the settled lines from games', () => {
  withDir((dir) => {
    const source = courseDb(dir, 'source.db');
    source.exec('CREATE TABLE IF NOT EXISTS settled (epd TEXT PRIMARY KEY, line TEXT NOT NULL)');
    source.prepare("INSERT INTO settled VALUES (?, 'g1f3'), ('game position', 'a2a3')").run(lineEnd);
    saveCourse(source, join(dir, 'course'));

    const fresh = openDb(join(dir, 'fresh.db'));
    loadCourse(fresh, join(dir, 'course'));
    for (const table of ['positions', 'moves', 'explanations']) {
      assert.deepEqual(rows(fresh, `SELECT * FROM ${table}`), rows(source, `SELECT * FROM ${table}`), table);
    }
    assert.deepEqual(rows(fresh, 'SELECT * FROM settled'), [{ epd: lineEnd, line: 'g1f3' }]);
  });
});

test('a changed file replaces its table, and an unchanged one is left alone', () => {
  withDir((dir) => {
    const course = join(dir, 'course');
    const db = courseDb(dir, 'app.db');
    saveCourse(db, course);
    db.exec("UPDATE moves SET san = 'local edit'");
    loadCourse(db, course);
    assert.equal(rows(db, 'SELECT san FROM moves')[0].san, 'local edit');

    const file = join(course, 'moves.jsonl');
    writeFileSync(file, readFileSync(file, 'utf8').replace('"san":"e4"', '"san":"pulled"'));
    loadCourse(db, course);
    assert.equal(rows(db, 'SELECT san FROM moves')[0].san, 'pulled');
  });
});

test('a database that held the course before it ever loaded the files saves it over them', () => {
  withDir((dir) => {
    const course = join(dir, 'course');
    saveCourse(openDb(join(dir, 'empty.db')), course);
    const db = courseDb(dir, 'old.db');
    loadCourse(db, course);
    assert.equal(rows(db, 'SELECT COUNT(*) AS n FROM moves')[0].n, 1);
    assert.match(readFileSync(join(course, 'moves.jsonl'), 'utf8'), /"uci":"e2e4"/);
  });
});

test('a read-only course loads over a database that held the course before, and is never written', () => {
  withDir((dir) => {
    const course = join(dir, 'course');
    saveCourse(openDb(join(dir, 'empty.db')), course);
    const shipped = readFileSync(join(course, 'moves.jsonl'), 'utf8');
    const db = courseDb(dir, 'old.db');
    loadCourse(db, course, true);
    assert.equal(rows(db, 'SELECT COUNT(*) AS n FROM moves')[0].n, 0);
    assert.equal(readFileSync(join(course, 'moves.jsonl'), 'utf8'), shipped);
  });
});

test('saving drops the text of moves the course no longer teaches, punishments included', () => {
  withDir((dir) => {
    const db = courseDb(dir, 'app.db');
    const after = epd(positionsAlong(start, ['e2e4']).at(-1)!);
    db.prepare(`INSERT INTO moves (opening, from_epd, uci, san, to_epd, kind, ply, level, share, games, eval_cp, best_cp, best_san, loss_cp, pv)
      VALUES ('italian', ?, 'e7e5', 'e5', '', 'punish', 2, 1, 0.5, 1200, 30, 30, 'e5', 0, '[]')`).run(after);
    db.prepare("INSERT INTO explanations VALUES (?, 'e7e5', '{}', 'opus', '[]', '2026-12-01T00:00:00.000Z', NULL, NULL)").run(after);
    db.prepare("INSERT INTO explanations VALUES (?, 'd2d4', '{}', 'opus', '[]', '2026-12-01T00:00:00.000Z', NULL, NULL)").run(epd(start));
    saveCourse(db, join(dir, 'course'));
    assert.deepEqual(rows(db, 'SELECT uci FROM explanations'), [{ uci: 'e2e4' }]);
    assert.doesNotMatch(readFileSync(join(dir, 'course', 'explanations.jsonl'), 'utf8'), /e7e5|d2d4/);
  });
});
