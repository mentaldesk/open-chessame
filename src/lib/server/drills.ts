import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { parseSquare } from '../squares.ts';
import { winShare } from '../line.ts';
import { fen, fromFen, lineToSan, moveFromUci, play } from './chess.ts';
import { sharedEngine } from './engine.ts';
import { ensureLog } from './logs.ts';
import { type MoveKey, markUnderstood, recordReview } from './progress.ts';

const DEPTH = 14;
/** Points of winning chance a punishing move may give up against the engine's best and still count. */
const MARGIN = 3;

export type AnswerKind = 'recall' | 'why' | 'skip';

export interface Answer extends MoveKey {
  session: string;
  opening: string;
  /** The position the drilled line ends at. */
  line: string;
  kind: AnswerKind;
  correct: boolean;
}

export function ensureDrillSchema(db: DatabaseSync) {
  ensureLog(db, 'drill_answers', `session TEXT NOT NULL, opening TEXT NOT NULL, line TEXT NOT NULL,
    from_epd TEXT NOT NULL, uci TEXT NOT NULL, kind TEXT NOT NULL, correct INTEGER NOT NULL, at TEXT NOT NULL`);
  ensureLog(db, 'reach_log', 'opening TEXT NOT NULL, line TEXT NOT NULL, at TEXT NOT NULL, ms INTEGER NOT NULL, takebacks INTEGER NOT NULL, flags INTEGER NOT NULL');
  db.exec(`CREATE TABLE IF NOT EXISTS drill_passes (
    session TEXT PRIMARY KEY, opening TEXT NOT NULL, line TEXT NOT NULL, side TEXT NOT NULL, at TEXT NOT NULL
  )`);
}

/** Logs a first answer and passes it on: playing the move is a review, a right why or punishment shows the move is understood. */
export function recordAnswer(db: DatabaseSync, a: Answer) {
  db.prepare('INSERT INTO drill_answers (id, session, opening, line, from_epd, uci, kind, correct, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(randomUUID(), a.session, a.opening, a.line, a.from, a.uci, a.kind, a.correct ? 1 : 0, new Date().toISOString());
  const key = { opening: a.opening, from: a.from, uci: a.uci };
  if (a.kind === 'recall') recordReview(db, key, a.correct ? 3 : 1, 'drill');
  else if (a.correct) markUnderstood(db, key);
}

export interface DrillResult {
  right: number;
  total: number;
  at: string;
}

/** The latest drill of each line of an opening, keyed by the position the line ends at. */
export function lastDrills(db: DatabaseSync, opening: string): Record<string, DrillResult> {
  const rows = db.prepare(`SELECT line, SUM(correct) AS right, COUNT(*) AS total, MAX(at) AS at FROM drill_answers
    WHERE opening = ? GROUP BY line, session ORDER BY MAX(at)`).all(opening) as unknown as (DrillResult & { line: string })[];
  return Object.fromEntries(rows.map(({ line, ...r }) => [line, r]));
}

export interface Finished {
  session: string;
  opening: string;
  line: string;
  side: 'white' | 'black';
  /** Questions asked for the first time, not counting second looks. */
  questions: number;
}

/** Records the drill as a pass of its line when it has a right first answer to every question. */
export function finishDrill(db: DatabaseSync, f: Finished): boolean {
  const { answers, right } = db.prepare('SELECT COUNT(*) AS answers, COALESCE(SUM(correct), 0) AS right FROM drill_answers WHERE session = ? AND opening = ? AND line = ?')
    .get(f.session, f.opening, f.line) as { answers: number; right: number };
  const passed = f.questions > 0 && answers === f.questions && right === f.questions;
  if (passed) {
    db.prepare('INSERT OR IGNORE INTO drill_passes (session, opening, line, side, at) VALUES (?, ?, ?, ?, ?)')
      .run(f.session, f.opening, f.line, f.side, new Date().toISOString());
  }
  return passed;
}

/** When each line of an opening was first passed as `side`, keyed by the position the line ends at. */
export function linePasses(db: DatabaseSync, opening: string, side: 'white' | 'black'): Record<string, string> {
  const rows = db.prepare('SELECT line, MIN(at) AS at FROM drill_passes WHERE opening = ? AND side = ? GROUP BY line').all(opening, side) as { line: string; at: string }[];
  return Object.fromEntries(rows.map((r) => [r.line, r.at]));
}

export interface Reached {
  ms: number;
  takebacks: number;
  flags: number;
  /** The learner's course moves played on the way. */
  credit: MoveKey[];
}

export function logReach(db: DatabaseSync, opening: string, line: string, r: Reached) {
  db.prepare('INSERT INTO reach_log (id, opening, line, at, ms, takebacks, flags) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(randomUUID(), opening, line, new Date().toISOString(), Math.round(r.ms), r.takebacks, r.flags);
  for (const key of r.credit) recordReview(db, { ...key, opening }, r.takebacks ? 2 : 3, 'reach');
}

/** The fastest time in milliseconds for each line of an opening. */
export function bestReaches(db: DatabaseSync, opening: string): Record<string, number> {
  const rows = db.prepare('SELECT line, MIN(ms) AS ms FROM reach_log WHERE opening = ? GROUP BY line').all(opening) as { line: string; ms: number }[];
  return Object.fromEntries(rows.map((r) => [r.line, r.ms]));
}

export interface Punishment {
  ok: boolean;
  san: string;
  best: string;
}

/** Whether a move punishes the position about as well as `expected` or the engine's best. */
export async function gradePunishment(position: string, uci: string, expected: string): Promise<Punishment> {
  const before = fromFen(position);
  const promotes = uci.length === 4 && /[18]$/.test(uci) && before.board.pawn.has(parseSquare(uci.slice(0, 2))!);
  const tried = play(before, moveFromUci(before, promotes ? uci + 'q' : uci));
  const named = lineToSan(before, [expected]).replace(/^\d+\.+ /, '');
  if (tried.uci === expected) return { ok: true, san: tried.san, best: named };
  const engine = sharedEngine();
  const [best] = await engine.analyse(fen(before), DEPTH);
  const line = tried.uci === best.uci ? best : (await engine.analyse(fen(before), DEPTH, [tried.uci]))[0];
  const sign = before.turn === 'white' ? 1 : -1;
  return { ok: sign * (winShare(best.cp) - winShare(line.cp)) < MARGIN, san: tried.san, best: named };
}
