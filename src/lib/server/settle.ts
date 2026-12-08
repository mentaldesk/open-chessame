import type { DatabaseSync } from 'node:sqlite';
import { type Chess, epd, fen, lineToSan, positionsAlong } from './chess.ts';
import { sharedEngine } from './engine.ts';
import { materialBalance, materialPoints } from './facts.ts';

const DEPTH = 14;
const TREE_DEPTH = 18;
const MAX_PLIES = 10;

export function ensureSettledSchema(db: DatabaseSync) {
  db.exec('CREATE TABLE IF NOT EXISTS settled (epd TEXT PRIMARY KEY, line TEXT NOT NULL)');
  db.exec('CREATE TABLE IF NOT EXISTS best_lines (epd TEXT PRIMARY KEY, line TEXT NOT NULL)');
}

/** The start of `pv` up to where the material stops changing for two moves other than checks; empty if it is not changing now. */
export function exchangeLine(start: Chess, pv: string[]): string[] {
  const line = pv.slice(0, MAX_PLIES + 2);
  const positions = positionsAlong(start, line);
  const material = positions.map(materialPoints);
  const settledAt = (i: number) => {
    for (let j = i + 1, quiet = 0; j < positions.length && quiet < 2; j++) {
      if (material[j] !== material[i]) return false;
      if (!positions[j].isCheck()) quiet++;
    }
    return true;
  };
  return line.slice(0, positions.findIndex((_, i) => settledAt(i)));
}

/** Works out, once, how the engine expects the captures to finish from this position. */
export async function settle(db: DatabaseSync, pos: Chess): Promise<void> {
  ensureSettledSchema(db);
  if (pos.isEnd() || db.prepare('SELECT 1 FROM settled WHERE epd = ?').get(epd(pos))) return;
  const [best] = await sharedEngine().analyse(fen(pos), DEPTH);
  db.prepare('INSERT OR REPLACE INTO settled (epd, line) VALUES (?, ?)').run(epd(pos), exchangeLine(pos, best?.pv ?? []).join(' '));
}

/** Works out, once, the engine's line from this position after its best move, `uci`. */
export async function settleBest(db: DatabaseSync, pos: Chess, uci: string): Promise<void> {
  ensureSettledSchema(db);
  if (db.prepare('SELECT 1 FROM best_lines WHERE epd = ?').get(epd(pos))) return;
  const [best] = await sharedEngine().analyse(fen(pos), TREE_DEPTH, [uci]);
  db.prepare('INSERT OR REPLACE INTO best_lines (epd, line) VALUES (?, ?)').run(epd(pos), (best?.pv ?? []).slice(0, MAX_PLIES + 2).join(' '));
}

/** The line `settleBest` found from this position, if it has been worked out. */
export function bestLine(db: DatabaseSync, pos: Chess): string[] | undefined {
  ensureSettledSchema(db);
  const row = db.prepare('SELECT line FROM best_lines WHERE epd = ?').get(epd(pos)) as { line: string } | undefined;
  return row?.line ? row.line.split(' ') : undefined;
}

/** `line` carried on through the captures `settle` found still going where it stops. */
export function finishedLine(db: DatabaseSync, start: Chess, line: string[]): string[] {
  ensureSettledSchema(db);
  if (!line.length) return line;
  const row = db.prepare('SELECT line FROM settled WHERE epd = ?').get(epd(positionsAlong(start, line).at(-1)!)) as { line: string } | undefined;
  return row?.line ? [...line, ...row.line.split(' ')] : line;
}

/** The material count at `pos`, with the count after the captures finish when `settle` has found they have not. */
export function settledBalance(db: DatabaseSync, pos: Chess): string {
  ensureSettledSchema(db);
  const row = db.prepare('SELECT line FROM settled WHERE epd = ?').get(epd(pos)) as { line: string } | undefined;
  if (!row?.line) return materialBalance(pos);
  const line = row.line.split(' ');
  const end = positionsAlong(pos, line).at(-1)!;
  if (!end.isCheckmate() && materialPoints(end) === materialPoints(pos)) return materialBalance(pos);
  return `${materialBalance(pos)} But the captures are not finished there: the engine continues ${lineToSan(pos, line)}, and then ${end.isCheckmate() ? 'it is checkmate.' : materialBalance(end)} Judge the material by that later count, not by where the line stops.`;
}
