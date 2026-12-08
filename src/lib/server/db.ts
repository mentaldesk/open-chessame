import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fromFen, positionsAlong } from './chess.ts';
import { materialBalance } from './facts.ts';
import { dbFile } from './paths.ts';
import { settledBalance } from './settle.ts';

export type MoveKind = 'trunk' | 'main' | 'variant' | 'mistake' | 'blunder' | 'punish';

export interface MoveRow {
  opening: string;
  from_epd: string;
  uci: string;
  san: string;
  to_epd: string;
  kind: MoveKind;
  ply: number;
  level: number;
  /** Share of games at club level that chose this move, when explorer data exists. */
  share: number | null;
  games: number | null;
  /** Centipawns from White's point of view. */
  eval_cp: number;
  best_cp: number;
  best_san: string;
  /** Centipawns the mover gives up against the engine's best move. */
  loss_cp: number;
  /** Engine continuation after the move, as a JSON array of UCI moves. */
  pv: string;
}

export interface PositionRow {
  opening: string;
  epd: string;
  fen: string;
  /** JSON array of UCI moves from the starting position (first path found). */
  path: string;
  name: string | null;
}

export function openDb(file = dbFile): DatabaseSync {
  mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  const columns = (table: string) => db.prepare(`SELECT name FROM pragma_table_info('${table}')`).all().map((c) => c.name);
  if (columns('moves').length && !columns('moves').includes('level')) db.exec('DROP TABLE moves; DROP TABLE positions;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS positions (
      opening TEXT NOT NULL, epd TEXT NOT NULL, fen TEXT NOT NULL, path TEXT NOT NULL, name TEXT,
      PRIMARY KEY (opening, epd)
    );
    CREATE TABLE IF NOT EXISTS moves (
      opening TEXT NOT NULL, from_epd TEXT NOT NULL, uci TEXT NOT NULL, san TEXT NOT NULL, to_epd TEXT NOT NULL,
      kind TEXT NOT NULL, ply INTEGER NOT NULL, level INTEGER NOT NULL DEFAULT 1, share REAL, games INTEGER,
      eval_cp INTEGER NOT NULL, best_cp INTEGER NOT NULL, best_san TEXT NOT NULL,
      loss_cp INTEGER NOT NULL, pv TEXT NOT NULL,
      PRIMARY KEY (opening, from_epd, uci)
    );
    CREATE TABLE IF NOT EXISTS explanations (
      from_epd TEXT NOT NULL, uci TEXT NOT NULL, body TEXT NOT NULL, model TEXT NOT NULL,
      problems TEXT NOT NULL, created TEXT NOT NULL, checked TEXT, critic TEXT,
      PRIMARY KEY (from_epd, uci)
    );
    CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `);
  if (!columns('explanations').includes('critic')) {
    db.exec('BEGIN IMMEDIATE');
    if (!columns('explanations').includes('critic')) {
      db.exec('ALTER TABLE explanations ADD COLUMN checked TEXT; ALTER TABLE explanations ADD COLUMN critic TEXT;');
      markOpusRecheck(db);
    }
    db.exec('COMMIT');
  }
  return db;
}

/** Marks the cards the Opus check passed on 22 November 2026: hand fixes, and moves whose first course row stops mid-exchange (#31). */
function markOpusRecheck(db: DatabaseSync) {
  const cards = db.prepare(`SELECT MIN(m.rowid), e.rowid AS id, e.model, p.fen, m.uci, m.pv FROM moves m
      JOIN explanations e ON e.from_epd = m.from_epd AND e.uci = m.uci
      JOIN positions p ON p.opening = m.opening AND p.epd = m.from_epd
      WHERE m.kind <> 'punish' AND e.created < '2026-11-22T07' GROUP BY m.from_epd, m.uci`).all() as { id: number; model: string; fen: string; uci: string; pv: string }[];
  const mark = db.prepare("UPDATE explanations SET checked = '2026-11-22T06:14:00.000Z', critic = 'opus' WHERE rowid = ?");
  for (const card of cards) {
    const end = positionsAlong(fromFen(card.fen), [card.uci, ...JSON.parse(card.pv)]).at(-1)!;
    if (card.model === 'hand' || settledBalance(db, end) !== materialBalance(end)) mark.run(card.id);
  }
}

export function cachedValue<T>(db: DatabaseSync, key: string): T | undefined {
  const hit = db.prepare('SELECT value FROM cache WHERE key = ?').get(key) as { value: string } | undefined;
  return hit ? (JSON.parse(hit.value) as T) : undefined;
}

export async function cached<T>(db: DatabaseSync, key: string, compute: () => Promise<T>): Promise<T> {
  const hit = cachedValue<T>(db, key);
  if (hit !== undefined) return hit;
  const value = await compute();
  db.prepare('INSERT OR REPLACE INTO cache (key, value) VALUES (?, ?)').run(key, JSON.stringify(value));
  return value;
}
