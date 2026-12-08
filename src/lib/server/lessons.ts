import type { DatabaseSync } from 'node:sqlite';
import type { Beat, BeatLine } from '../types.ts';
import { boardView } from './chess.ts';
import { type Show, frames } from './slips.ts';
import { type Chess, fromFen, moveFromSan, play } from './chess.ts';
import type { MoveRow } from './db.ts';
import { isError } from '../types.ts';
import { finishedLine } from './settle.ts';

export function ensureLessonSchema(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS lesson_beats (
    from_epd TEXT NOT NULL, uci TEXT NOT NULL, body TEXT NOT NULL, model TEXT NOT NULL, created TEXT NOT NULL,
    PRIMARY KEY (from_epd, uci))`);
  const columns = db.prepare("SELECT name FROM pragma_table_info('lesson_beats')").all().map((c) => c.name);
  for (const column of ['problems', 'lines']) if (!columns.includes(column)) db.exec(`ALTER TABLE lesson_beats ADD COLUMN ${column} TEXT`);
}

type LessonMove = Pick<MoveRow, 'opening' | 'from_epd' | 'uci' | 'pv' | 'kind' | 'best_san'>;
type LessonBoard = { before: Chess; lines: Record<BeatLine, string[]> };

function lessonStart(db: DatabaseSync, move: LessonMove): Chess {
  return fromFen((db.prepare('SELECT fen FROM positions WHERE opening = ? AND epd = ?').get(move.opening, move.from_epd) as { fen: string }).fen);
}

/** The position a course move is played from, and the lines its beats can step through in this opening. */
export function lessonLines(db: DatabaseSync, move: LessonMove): LessonBoard {
  const before = lessonStart(db, move);
  const better = isError(move.kind) && move.best_san ? [play(before, moveFromSan(before, move.best_san)).uci] : [];
  return { before, lines: { played: finishedLine(db, before, [move.uci, ...(JSON.parse(move.pv) as string[])]), better } };
}

/** The lines a move's beats were written for, which can be another opening's, or this opening's own if none were stored. */
export function lessonBoard(db: DatabaseSync, move: LessonMove): LessonBoard {
  const row = db.prepare('SELECT lines FROM lesson_beats WHERE from_epd = ? AND uci = ?').get(move.from_epd, move.uci) as { lines: string | null } | undefined;
  return row?.lines ? { before: lessonStart(db, move), lines: JSON.parse(row.lines) } : lessonLines(db, move);
}

export function lessonBeats(db: DatabaseSync, fromEpd: string, uci: string): Beat[] | null {
  ensureLessonSchema(db);
  const row = db.prepare('SELECT body FROM lesson_beats WHERE from_epd = ? AND uci = ?').get(fromEpd, uci) as { body: string } | undefined;
  return row ? JSON.parse(row.body) : null;
}

/** A course move's beats with the lines they play through, or nothing if they have not been written. */
export function lessonShow(db: DatabaseSync, opening: string, fromEpd: string, uci: string): Show | null {
  const beats = lessonBeats(db, fromEpd, uci);
  const checked = db.prepare('SELECT problems FROM lesson_beats WHERE from_epd = ? AND uci = ?').get(fromEpd, uci) as { problems: string | null } | undefined;
  const move = db.prepare('SELECT * FROM moves WHERE opening = ? AND from_epd = ? AND uci = ?').get(opening, fromEpd, uci) as unknown as MoveRow | undefined;
  if (!beats || !move) return null;
  const { before, lines } = lessonBoard(db, move);
  const path = JSON.parse((db.prepare('SELECT path FROM positions WHERE opening = ? AND epd = ?').get(opening, fromEpd) as { path: string }).path) as string[];
  return {
    start: { ...boardView(before), dests: {} }, last: path.at(-1) ?? null, beats, flagged: !!checked?.problems && checked.problems !== '[]',
    lines: { played: frames(before, lines.played), better: frames(before, lines.better) },
  };
}
