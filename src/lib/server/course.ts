import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { epd, fromFen, positionsAlong } from './chess.ts';
import { openDb } from './db.ts';
import { ensureLessonSchema } from './lessons.ts';
import { courseDir, resourcesReadOnly } from './paths.ts';
import { ensureSettledSchema } from './settle.ts';
import { ensureWhySchema } from './why-options.ts';

const TABLES = {
  positions: 'opening, epd',
  moves: 'opening, from_epd, uci',
  explanations: 'from_epd, uci',
  lesson_beats: 'from_epd, uci',
  why_options: 'from_epd, uci',
  settled: 'epd',
  best_lines: 'epd',
};
type Table = keyof typeof TABLES;
const tables = Object.keys(TABLES) as Table[];

type Row = Record<string, SQLInputValue>;

export function openCourseDb(dir = courseDir): DatabaseSync {
  const db = openDb();
  loadCourse(db, dir);
  return db;
}

/** Replaces each table whose file changed since it was last loaded or saved; a table filled before any load is saved instead, unless the course is read-only. */
export function loadCourse(db: DatabaseSync, dir = courseDir, readOnly = resourcesReadOnly) {
  ensureCourseSchema(db);
  if (!existsSync(dir)) console.warn(`The course is missing: ${dir}`);
  for (const table of tables) {
    const file = join(dir, `${table}.jsonl`);
    if (!existsSync(file)) continue;
    const text = readFileSync(file, 'utf8');
    const recorded = recordedHash(db, table);
    if (recorded === hash(text)) continue;
    if (!readOnly && recorded === undefined && db.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get()) saveTable(db, table, dir);
    else replaceTable(db, table, text);
  }
}

export function saveCourse(db: DatabaseSync, dir = courseDir) {
  ensureCourseSchema(db);
  dropTextOfUntaughtMoves(db);
  for (const table of tables) saveTable(db, table, dir);
}

/** So that a move which leaves the course, or becomes a punishment, is written about afresh if it comes back. */
function dropTextOfUntaughtMoves(db: DatabaseSync) {
  for (const table of ['explanations', 'lesson_beats', 'why_options']) {
    db.exec(`DELETE FROM ${table} WHERE NOT EXISTS (SELECT 1 FROM moves m
      WHERE m.from_epd = ${table}.from_epd AND m.uci = ${table}.uci AND m.kind <> 'punish')`);
  }
}

function ensureCourseSchema(db: DatabaseSync) {
  ensureLessonSchema(db);
  ensureWhySchema(db);
  ensureSettledSchema(db);
  db.exec('CREATE TABLE IF NOT EXISTS course_files (name TEXT PRIMARY KEY, hash TEXT NOT NULL)');
}

function saveTable(db: DatabaseSync, table: Table, dir: string) {
  let rows = db.prepare(`SELECT * FROM ${table} ORDER BY ${TABLES[table]}`).all() as Row[];
  if (table === 'settled') {
    const ends = courseLineEnds(db);
    rows = rows.filter((r) => ends.has(r.epd as string));
  }
  const text = rows.map((r) => JSON.stringify({ ...r }) + '\n').join('');
  const file = join(dir, `${table}.jsonl`);
  mkdirSync(dir, { recursive: true });
  if (!existsSync(file) || readFileSync(file, 'utf8') !== text) writeFileSync(file, text);
  recordHash(db, table, text);
}

function replaceTable(db: DatabaseSync, table: Table, text: string) {
  const columns = db.prepare(`SELECT name FROM pragma_table_info('${table}')`).all().map((c) => c.name as string);
  const insert = db.prepare(`INSERT OR REPLACE INTO ${table} (${columns}) VALUES (${columns.map(() => '?')})`);
  db.exec('BEGIN IMMEDIATE');
  try {
    // The settled table also holds positions from the learner's games.
    if (table !== 'settled') db.exec(`DELETE FROM ${table}`);
    for (const line of text.split('\n')) {
      if (!line) continue;
      const row = JSON.parse(line) as Row;
      insert.run(...columns.map((c) => row[c] ?? null));
    }
    recordHash(db, table, text);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

/** The positions where the course's engine lines end, which are the ones `settleMove` settles. */
function courseLineEnds(db: DatabaseSync): Set<string> {
  const fens = new Map(db.prepare('SELECT opening, epd, fen FROM positions').all().map((p) => [`${p.opening} ${p.epd}`, p.fen as string]));
  const ends = new Set<string>();
  for (const m of db.prepare('SELECT opening, from_epd, uci, pv FROM moves').all() as { opening: string; from_epd: string; uci: string; pv: string }[]) {
    const fen = fens.get(`${m.opening} ${m.from_epd}`);
    if (fen) ends.add(epd(positionsAlong(fromFen(fen), [m.uci, ...(JSON.parse(m.pv) as string[])]).at(-1)!));
  }
  return ends;
}

function hash(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function recordedHash(db: DatabaseSync, table: Table): string | undefined {
  return (db.prepare('SELECT hash FROM course_files WHERE name = ?').get(table) as { hash: string } | undefined)?.hash;
}

function recordHash(db: DatabaseSync, table: Table, text: string) {
  db.prepare('INSERT OR REPLACE INTO course_files (name, hash) VALUES (?, ?)').run(table, hash(text));
}
