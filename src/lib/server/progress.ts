import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { type Card, type Grade, Rating, State, createEmptyCard, fsrs } from 'ts-fsrs';
import { type Due, cardKey } from '../campaign.ts';
import { ensureLog, upgrade } from './logs.ts';

const scheduler = fsrs();

export interface ProgressRow {
  from_epd: string;
  uci: string;
  seen_at: string | null;
  understood_at: string | null;
  card: string | null;
  due: string | null;
  sparred: number;
  proven: number;
}

/** Mastery belongs to a move, whichever openings contain it. */
export function ensureProgressSchema(db: DatabaseSync) {
  ensureLog(db, 'review_log', 'opening TEXT NOT NULL, from_epd TEXT NOT NULL, uci TEXT NOT NULL, at TEXT NOT NULL, mode TEXT NOT NULL, rating INTEGER NOT NULL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    DELETE FROM settings WHERE key = 'lichess_token';
  `);
  ensureMastery(db);
  upgrade(db, () => !db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'mastery_start'").get(), () => startMastery(db));
}

function ensureMastery(db: DatabaseSync) {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t) => t.name);
  if (tables.includes('mastery')) return;
  db.exec(`
    CREATE TABLE mastery (
      from_epd TEXT NOT NULL, uci TEXT NOT NULL,
      seen_at TEXT, understood_at TEXT, card TEXT, due TEXT,
      sparred INTEGER NOT NULL DEFAULT 0, proven INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (from_epd, uci)
    );
  `);
  if (!tables.includes('progress')) return;
  db.exec(`
    INSERT INTO mastery (from_epd, uci, seen_at, understood_at, sparred, proven)
      SELECT from_epd, uci, MIN(seen_at), MIN(understood_at), SUM(sparred), MAX(proven) FROM progress GROUP BY from_epd, uci;
    UPDATE mastery SET (card, due) = (SELECT p.card, p.due FROM progress p
      WHERE p.from_epd = mastery.from_epd AND p.uci = mastery.uci AND p.card IS NOT NULL ORDER BY p.due DESC LIMIT 1);
  `);
}

/** Keeps each card that its logged reviews don't account for, such as one copied from the old progress table, to replay from. */
function startMastery(db: DatabaseSync) {
  db.exec('CREATE TABLE mastery_start (from_epd TEXT NOT NULL, uci TEXT NOT NULL, card TEXT, due TEXT, PRIMARY KEY (from_epd, uci))');
  const keep = db.prepare('INSERT INTO mastery_start (from_epd, uci, card, due) VALUES (?, ?, ?, ?)');
  for (const m of db.prepare('SELECT from_epd, uci, card, due FROM mastery WHERE card IS NOT NULL').all() as { from_epd: string; uci: string; card: string; due: string }[]) {
    if (masterySchedule(db, m.from_epd, m.uci).card !== m.card) keep.run(m.from_epd, m.uci, m.card, m.due);
  }
}

export interface MoveKey {
  opening?: string;
  from: string;
  uci: string;
}

function touch(db: DatabaseSync, k: MoveKey) {
  db.prepare('INSERT OR IGNORE INTO mastery (from_epd, uci) VALUES (?, ?)').run(k.from, k.uci);
}

export function markSeen(db: DatabaseSync, keys: MoveKey[]) {
  const now = new Date().toISOString();
  for (const k of keys) {
    touch(db, k);
    db.prepare('UPDATE mastery SET seen_at = COALESCE(seen_at, ?) WHERE from_epd = ? AND uci = ?')
      .run(now, k.from, k.uci);
  }
}

export function markUnderstood(db: DatabaseSync, k: MoveKey) {
  const now = new Date().toISOString();
  touch(db, k);
  db.prepare('UPDATE mastery SET seen_at = COALESCE(seen_at, ?), understood_at = ? WHERE from_epd = ? AND uci = ?')
    .run(now, now, k.from, k.uci);
}

export function bump(db: DatabaseSync, k: MoveKey, column: 'sparred' | 'proven', by = 1) {
  touch(db, k);
  db.prepare(`UPDATE mastery SET ${column} = ${column} + ? WHERE from_epd = ? AND uci = ?`)
    .run(by, k.from, k.uci);
}

function revive(json: string): Card {
  const card = JSON.parse(json);
  return { ...card, due: new Date(card.due), last_review: card.last_review ? new Date(card.last_review) : undefined };
}

/** The card after one more attempt, for anything scheduled outside the mastery table. */
export function reschedule(card: string | null, rating: 1 | 2 | 3 | 4, now = new Date()): { card: string; due: string } {
  const grade = [Rating.Again, Rating.Hard, Rating.Good, Rating.Easy][rating - 1] as Grade;
  const next = scheduler.next(card ? revive(card) : createEmptyCard(now), now, grade).card;
  return { card: JSON.stringify(next), due: next.due.toISOString() };
}

export interface Schedule {
  card: string | null;
  due: string | null;
}

/** A move's card: where it stood in mastery_start, then every review logged after that, oldest first. */
export function masterySchedule(db: DatabaseSync, from: string, uci: string): Schedule {
  const start = db.prepare('SELECT card, due FROM mastery_start WHERE from_epd = ? AND uci = ?').get(from, uci) as Schedule | undefined;
  const schedule: Schedule = { card: null, due: null, ...start };
  const after = schedule.card ? (JSON.parse(schedule.card).last_review ?? '') : '';
  const log = db.prepare('SELECT at, rating FROM review_log WHERE from_epd = ? AND uci = ? AND at > ? ORDER BY at, id').all(from, uci, after) as { at: string; rating: 1 | 2 | 3 | 4 }[];
  for (const { at, rating } of log) Object.assign(schedule, reschedule(schedule.card, rating, new Date(at)));
  return schedule;
}

export function storeMastery(db: DatabaseSync, from: string, uci: string): Schedule {
  const s = masterySchedule(db, from, uci);
  db.prepare('UPDATE mastery SET card = ?, due = ? WHERE from_epd = ? AND uci = ?').run(s.card, s.due, from, uci);
  return s;
}

/** Records one recall attempt and reschedules the card. `rating`: 1 again, 2 hard, 3 good, 4 easy. An `id` already logged is not counted again. */
export function recordReview(db: DatabaseSync, k: MoveKey, rating: 1 | 2 | 3 | 4, mode: string, id: string = randomUUID()) {
  const now = new Date().toISOString();
  touch(db, k);
  db.prepare('INSERT OR IGNORE INTO review_log (id, opening, from_epd, uci, at, mode, rating) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, k.opening ?? '', k.from, k.uci, now, mode, rating);
  db.prepare('UPDATE mastery SET seen_at = COALESCE(seen_at, ?) WHERE from_epd = ? AND uci = ?').run(now, k.from, k.uci);
  return new Date(storeMastery(db, k.from, k.uci).due!);
}

export function dueCards(db: DatabaseSync, now = new Date()): Due {
  const rows = db.prepare('SELECT from_epd, uci FROM mastery WHERE card IS NOT NULL AND due <= ?').all(now.toISOString()) as { from_epd: string; uci: string }[];
  return new Set(rows.map((r) => cardKey(r.from_epd, r.uci)));
}

/** 0 unseen, 1 seen, 2 understood, 3 recalled, 4 sparred, 5 proven. */
export function masteryOf(row: ProgressRow | undefined): number {
  if (!row) return 0;
  if (row.proven > 0) return 5;
  if (row.sparred > 0) return 4;
  if (row.card && JSON.parse(row.card).state === State.Review) return 3;
  if (row.understood_at) return 2;
  return row.seen_at || row.card ? 1 : 0;
}

export function getSetting(db: DatabaseSync, key: string): string | undefined {
  return (db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined)?.value;
}

export function setSetting(db: DatabaseSync, key: string, value: string) {
  db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(key, value);
}

export function deleteSetting(db: DatabaseSync, key: string) {
  db.prepare('DELETE FROM settings WHERE key = ?').run(key);
}
