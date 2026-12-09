import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { ensureDrillSchema } from '../src/lib/server/drills.ts';
import { ensureGuardianSchema, recordGuardianWin } from '../src/lib/server/guardians.ts';
import { uuidV5 } from '../src/lib/server/logs.ts';
import { ensureProgressSchema, recordReview } from '../src/lib/server/progress.ts';
import { ensureSparSchema } from '../src/lib/server/spar.ts';

const TABLES = ['review_log', 'drill_answers', 'reach_log', 'spar_log', 'guardian_wins'];

const OLD_SHAPE = `
  CREATE TABLE review_log (id INTEGER PRIMARY KEY, opening TEXT NOT NULL, from_epd TEXT NOT NULL, uci TEXT NOT NULL,
    at TEXT NOT NULL, mode TEXT NOT NULL, rating INTEGER NOT NULL);
  CREATE TABLE drill_answers (id INTEGER PRIMARY KEY, session TEXT NOT NULL, opening TEXT NOT NULL, line TEXT NOT NULL,
    from_epd TEXT NOT NULL, uci TEXT NOT NULL, kind TEXT NOT NULL, correct INTEGER NOT NULL, at TEXT NOT NULL);
  CREATE TABLE reach_log (id INTEGER PRIMARY KEY, opening TEXT NOT NULL, line TEXT NOT NULL, at TEXT NOT NULL,
    ms INTEGER NOT NULL, takebacks INTEGER NOT NULL, flags INTEGER NOT NULL);
  CREATE TABLE spar_log (id INTEGER PRIMARY KEY, opening TEXT NOT NULL, side TEXT NOT NULL, at TEXT NOT NULL, start_epd TEXT NOT NULL,
    result TEXT NOT NULL, end_epd TEXT NOT NULL, played_uci TEXT, variation TEXT NOT NULL);
  CREATE TABLE guardian_wins (id INTEGER PRIMARY KEY, opening TEXT NOT NULL, side TEXT NOT NULL, guardian TEXT NOT NULL, at TEXT NOT NULL);
`;

const ROWS: Record<string, unknown[][]> = {
  review_log: [
    ['italian', 'p1', 'e2e4', '2026-11-26T09:00:00.000Z', 'learn', 3],
    ['italian', 'p1', 'e2e4', '2026-11-26T09:00:00.000Z', 'learn', 3],
    ['italian', 'p2', 'g1f3', '2026-11-27T09:00:00.000Z', 'review', 1],
  ],
  drill_answers: [['s1', 'italian', 'leaf', 'p1', 'e2e4', 'recall', 1, '2026-11-26T10:00:00.000Z']],
  reach_log: [['italian', 'leaf', '2026-11-26T11:00:00.000Z', 5300, 0, 0]],
  spar_log: [
    ['italian', 'white', '2026-11-26T12:00:00.000Z', 'root', 'off', 'p2', 'h2h3', 'Italian Game'],
    ['italian', 'white', '2026-11-26T12:05:00.000Z', 'root', 'completed', 'leaf', null, 'Italian Game'],
  ],
  guardian_wins: [['italian', 'white', 'boss', '2026-11-26T13:00:00.000Z']],
};

/** A database from before log rows had GUIDs, its integer ids starting at `firstId`. */
function oldDatabase(firstId = 1) {
  const db = new DatabaseSync(':memory:');
  db.exec(OLD_SHAPE);
  for (const [table, rows] of Object.entries(ROWS)) {
    const names = db.prepare(`SELECT name FROM pragma_table_info('${table}')`).all().map((c) => c.name);
    const insert = db.prepare(`INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`);
    rows.forEach((row, i) => insert.run(firstId + i, ...(row as (string | number | null)[])));
  }
  return db;
}

function upgrade(db: DatabaseSync) {
  ensureProgressSchema(db);
  ensureDrillSchema(db);
  ensureSparSchema(db);
  ensureGuardianSchema(db);
}

const rows = (db: DatabaseSync, table: string) => db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all().map((r) => ({ ...r }));
const ids = (db: DatabaseSync) => Object.fromEntries(TABLES.map((t) => [t, rows(db, t).map((r) => r.id)]));
const UUID_V5 = /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test('uuidV5 gives the version 5 UUID of a name', () => {
  assert.equal(uuidV5('www.example.com', '6ba7b810-9dad-11d1-80b4-00c04fd430c8'), '2ed6657d-e927-568b-95e1-2665a8aea6a2');
});

test('log tables from before GUIDs keep every row, now with an id made from its contents', () => {
  const db = oldDatabase();
  upgrade(db);
  for (const table of TABLES) {
    assert.equal(db.prepare(`SELECT type FROM pragma_table_info('${table}') WHERE name = 'id'`).get()?.type, 'TEXT', table);
    const after = rows(db, table);
    assert.deepEqual(after.map(({ id, ...r }) => Object.values(r)), ROWS[table], table);
    assert.ok(after.every((r) => UUID_V5.test(r.id as string)), table);
    assert.equal(new Set(after.map((r) => r.id)).size, after.length, `${table} ids are unique, identical rows too`);
  }
});

test('two copies of a database give their rows the same ids, whatever integer ids they had', () => {
  const one = oldDatabase();
  const other = oldDatabase(101);
  upgrade(one);
  upgrade(other);
  assert.deepEqual(ids(other), ids(one));
});

test('upgrading again changes nothing', () => {
  const db = oldDatabase();
  upgrade(db);
  const before = ids(db);
  upgrade(db);
  assert.deepEqual(ids(db), before);
});

test('rows added after the upgrade get random ids', () => {
  const db = oldDatabase();
  upgrade(db);
  recordReview(db, { opening: 'italian', from: 'p1', uci: 'e2e4' }, 3, 'review');
  recordGuardianWin(db, 'italian', 'black', 'boss');
  for (const table of ['review_log', 'guardian_wins']) {
    const added = rows(db, table).at(-1)!;
    assert.match(added.id as string, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/, table);
  }
  assert.equal(rows(db, 'review_log').length, ROWS.review_log.length + 1);
});
