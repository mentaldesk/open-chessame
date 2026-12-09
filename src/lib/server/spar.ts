import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { ensureLog } from './logs.ts';

type Side = 'white' | 'black';

/** One Spar game. `end` is where it left the course, or the end of the course line it completed. */
export interface SparGame {
  opening: string;
  side: Side;
  start: string;
  result: 'completed' | 'off';
  end: string;
  played?: string | null;
  variation: string;
}

export interface SparTally {
  games: number;
  completed: number;
}

export interface SparStats {
  all: SparTally;
  /** The last RECENT games, once there are more than that. */
  recent?: SparTally;
  slips: { epd: string; count: number; played: { uci: string; count: number }[] }[];
  variations: { name: string; games: number; completed: number }[];
}

export const RECENT = 20;

export function ensureSparSchema(db: DatabaseSync) {
  ensureLog(db, 'spar_log', `opening TEXT NOT NULL, side TEXT NOT NULL, at TEXT NOT NULL, start_epd TEXT NOT NULL,
    result TEXT NOT NULL, end_epd TEXT NOT NULL, played_uci TEXT, variation TEXT NOT NULL`);
}

export function logSpar(db: DatabaseSync, g: SparGame) {
  ensureSparSchema(db);
  db.prepare('INSERT INTO spar_log (id, opening, side, at, start_epd, result, end_epd, played_uci, variation) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(randomUUID(), g.opening, g.side, new Date().toISOString(), g.start, g.result, g.end, g.played ?? null, g.variation);
}

export function sparTallies(db: DatabaseSync): Record<string, Partial<Record<Side, SparTally>>> {
  ensureSparSchema(db);
  const rows = db.prepare(`SELECT opening, side, COUNT(*) AS games, SUM(result = 'completed') AS completed FROM spar_log GROUP BY opening, side`)
    .all() as unknown as ({ opening: string; side: Side } & SparTally)[];
  const out: Record<string, Partial<Record<Side, SparTally>>> = {};
  for (const r of rows) (out[r.opening] ??= {})[r.side] = { games: r.games, completed: r.completed };
  return out;
}

export function sparStats(db: DatabaseSync, opening: string, side: Side): SparStats {
  ensureSparSchema(db);
  const tally = (sql: string) => {
    const r = db.prepare(`SELECT COUNT(*) AS games, COALESCE(SUM(result = 'completed'), 0) AS completed FROM (${sql})`).get(opening, side) as unknown as SparTally;
    return { games: r.games, completed: r.completed };
  };
  const all = tally('SELECT result FROM spar_log WHERE opening = ? AND side = ?');
  const recent = all.games > RECENT ? tally(`SELECT result FROM spar_log WHERE opening = ? AND side = ? ORDER BY at DESC LIMIT ${RECENT}`) : undefined;

  const off = db.prepare(`SELECT end_epd AS epd, played_uci AS uci, COUNT(*) AS count FROM spar_log
    WHERE opening = ? AND side = ? AND result = 'off' GROUP BY end_epd, played_uci ORDER BY count DESC`)
    .all(opening, side) as unknown as { epd: string; uci: string | null; count: number }[];
  const slips = [...Map.groupBy(off, (r) => r.epd)].map(([epd, rows]) => ({
    epd, count: rows.reduce((n, r) => n + r.count, 0), played: rows.filter((r) => r.uci).map((r) => ({ uci: r.uci!, count: r.count })),
  })).sort((a, b) => b.count - a.count);

  const variations = (db.prepare(`SELECT variation AS name, COUNT(*) AS games, SUM(result = 'completed') AS completed FROM spar_log
    WHERE opening = ? AND side = ? GROUP BY variation ORDER BY games DESC, name`)
    .all(opening, side) as unknown as SparStats['variations']).map((r) => ({ name: r.name, games: r.games, completed: r.completed }));
  return { all, recent, slips, variations };
}
