import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Side } from '../campaign.ts';
import { ensureLog } from './logs.ts';

export function ensureGuardianSchema(db: DatabaseSync) {
  ensureLog(db, 'guardian_wins', 'opening TEXT NOT NULL, side TEXT NOT NULL, guardian TEXT NOT NULL, at TEXT NOT NULL');
}

export function recordGuardianWin(db: DatabaseSync, opening: string, side: Side, guardian: string) {
  ensureGuardianSchema(db);
  db.prepare('INSERT INTO guardian_wins (id, opening, side, guardian, at) VALUES (?, ?, ?, ?, ?)').run(randomUUID(), opening, side, guardian, new Date().toISOString());
}

/** The guardians of an opening beaten as `side`. */
export function guardianWins(db: DatabaseSync, opening: string, side: Side): Set<string> {
  ensureGuardianSchema(db);
  const rows = db.prepare('SELECT DISTINCT guardian FROM guardian_wins WHERE opening = ? AND side = ?').all(opening, side) as { guardian: string }[];
  return new Set(rows.map((r) => r.guardian));
}
