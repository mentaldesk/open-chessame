import type { DatabaseSync } from 'node:sqlite';
import { parseSquare } from '../squares.ts';
import { LEVELS, levelName } from '../levels.ts';
import { winShare } from '../line.ts';
import type { BoardPosition } from '../types.ts';
import { type Help, coachLevel } from '../coaching.ts';
import { type Chess, boardView, epd, fen, moveFromSan, moveFromUci, play, startPosition } from './chess.ts';
import { ensureCoachSchema, recordHelp } from './coach.ts';
import { cached } from './db.ts';
import { type EngineLine, sharedEngine } from './engine.ts';
import { analyseGames, type CourseStay, courseStays, ensureGamesSchema } from './games.ts';
import { maiaMove } from './maia.ts';
import { openingName } from './names.ts';
import { getOpening } from './openings.ts';
import { explainAhead } from './slips.ts';
import { british } from '../variation.ts';

export const REVIEW_DEPTH = 12;

export type Result = 'unfinished' | 'win' | 'loss' | 'draw';

export interface GameState {
  id: string;
  color: 'white' | 'black';
  level: number | null;
  opponent: string;
  sans: string[];
  position: BoardPosition;
  last: string | null;
  /** The position before the last move. */
  before: string | null;
  result: Result;
  ending: string | null;
  coaching: number;
}

interface GameRow {
  id: string;
  played_at: string;
  color: 'white' | 'black';
  level: number | null;
  opp_name: string | null;
  result: Result;
  moves: string;
  source: string;
  opening_name: string | null;
  coaching: number | null;
}

function row(db: DatabaseSync, id: string): GameRow {
  ensureCoachSchema(db);
  const game = db.prepare('SELECT * FROM games WHERE id = ?').get(id) as unknown as GameRow | undefined;
  if (!game) throw new Error('Unknown game');
  return game;
}

const sansOf = (game: GameRow) => game.moves.split(' ').filter(Boolean);

export function replay(sans: string[]) {
  const positions: Chess[] = [startPosition()];
  const ucis: string[] = [];
  for (const san of sans) {
    const played = play(positions.at(-1)!, moveFromSan(positions.at(-1)!, san));
    positions.push(played.after);
    ucis.push(played.uci);
  }
  return { positions, ucis, pos: positions.at(-1)! };
}

function endingOf(positions: Chess[]): { text: string; winner?: 'white' | 'black' } | null {
  const pos = positions.at(-1)!;
  if (pos.isCheckmate()) return { text: 'Checkmate.', winner: pos.turn === 'white' ? 'black' : 'white' };
  if (pos.isStalemate()) return { text: 'Stalemate.' };
  if (pos.isInsufficientMaterial()) return { text: 'Neither side has enough material to win.' };
  if (pos.halfmoves >= 100) return { text: 'Fifty moves without a capture or pawn move.' };
  if (positions.filter((p) => epd(p) === epd(pos)).length >= 3) return { text: 'The same position three times.' };
  return null;
}

function stateOf(game: GameRow, ending: string | null = null): GameState {
  const sans = sansOf(game);
  const { positions, pos, ucis } = replay(sans);
  return {
    id: game.id, color: game.color, level: game.level, opponent: game.opp_name ?? 'Opponent', sans,
    position: boardView(pos), last: ucis.at(-1) ?? null, before: positions.length > 1 ? fen(positions.at(-2)!) : null,
    result: game.result, ending, coaching: game.coaching ?? 0,
  };
}

export function gameState(db: DatabaseSync, id: string): GameState {
  const game = row(db, id);
  return stateOf(game, game.result === 'unfinished' ? null : endingOf(replay(sansOf(game)).positions)?.text ?? 'Resigned.');
}

export function newGame(db: DatabaseSync, options: { color: 'white' | 'black'; level: number; opening?: string; coaching?: number }): GameState {
  ensureCoachSchema(db);
  if (!LEVELS[options.level - 1]) throw new Error('Unknown level');
  const id = `app-${Date.now().toString(36)}`;
  const sans = options.opening ? getOpening(options.opening).trunk : [];
  db.prepare(`INSERT INTO games (id, played_at, speed, color, opp_name, result, moves, source, level, coaching)
    VALUES (?, ?, 'app', ?, ?, 'unfinished', ?, 'app', ?, ?)`)
    .run(id, new Date().toISOString(), options.color, levelName(options.level), sans.join(' '), options.level, coachLevel(options.coaching ?? 0));
  return gameState(db, id);
}

export function setCoaching(db: DatabaseSync, id: string, level: number): GameState {
  row(db, id);
  db.prepare('UPDATE games SET coaching = ? WHERE id = ?').run(coachLevel(level), id);
  return gameState(db, id);
}

/** Records help the coach gave towards the player's next move. */
export function tookHelp(db: DatabaseSync, id: string, help: Help) {
  const game = row(db, id);
  const sans = sansOf(game);
  if (game.result !== 'unfinished' || replay(sans).pos.turn !== game.color) throw new Error('It is not your move');
  recordHelp(db, id, sans.length + 1, help);
}

function append(db: DatabaseSync, game: GameRow, uci: string): GameState {
  if (game.result !== 'unfinished') throw new Error('This game is over');
  const sans = sansOf(game);
  const { positions, pos } = replay(sans);
  const played = play(pos, moveFromUci(pos, uci));
  sans.push(played.san);
  const ending = endingOf([...positions, played.after]);
  game.moves = sans.join(' ');
  game.result = !ending ? 'unfinished' : !ending.winner ? 'draw' : ending.winner === game.color ? 'win' : 'loss';
  db.prepare('UPDATE games SET moves = ?, result = ?, opening_name = ? WHERE id = ?').run(game.moves, game.result, openingName(sans), game.id);
  if (ending) void finish(db, game.id);
  return stateOf(game, ending?.text ?? null);
}

export function playMove(db: DatabaseSync, id: string, uci: string): GameState {
  const game = row(db, id);
  const pos = replay(sansOf(game)).pos;
  if (pos.turn !== game.color) throw new Error('It is not your move');
  if (uci.length === 4 && /[18]$/.test(uci) && pos.board.pawn.has(parseSquare(uci.slice(0, 2))!)) uci += 'q';
  return append(db, game, uci);
}

export async function maiaReply(db: DatabaseSync, id: string): Promise<GameState> {
  const game = row(db, id);
  const pos = replay(sansOf(game)).pos;
  const level = LEVELS[(game.level ?? 1) - 1];
  if (pos.turn === game.color || game.result !== 'unfinished') return gameState(db, id);
  const uci = await maiaMove(level.rating, fen(pos), 1);
  const now = row(db, id);
  if (now.moves !== game.moves || now.result !== 'unfinished') return gameState(db, id);
  return append(db, now, uci);
}

/** Takes back the player's last move, and Maia's reply to it, as help towards the move played instead. */
export function takeBack(db: DatabaseSync, id: string): GameState {
  const game = row(db, id);
  if (game.result !== 'unfinished') throw new Error('This game is over');
  const sans = sansOf(game);
  const { positions } = replay(sans);
  let ply = sans.length;
  while (ply > 0 && positions[ply - 1].turn !== game.color) ply--;
  if (!ply) throw new Error('You have no move to take back');
  game.moves = sans.slice(0, ply - 1).join(' ');
  db.prepare('UPDATE games SET moves = ?, opening_name = ? WHERE id = ?').run(game.moves, openingName(sansOf(game)), id);
  recordHelp(db, id, ply, 'takeback');
  return stateOf(game);
}

export function resign(db: DatabaseSync, id: string): GameState {
  const game = row(db, id);
  if (game.result === 'unfinished') {
    db.prepare("UPDATE games SET result = 'loss' WHERE id = ?").run(id);
    void finish(db, id);
  }
  return gameState(db, id);
}

async function finish(db: DatabaseSync, id: string) {
  try {
    await reviewGame(db, id);
    await analyseGames(db);
    explainAhead(db);
  } catch (error) {
    console.error(`Could not analyse game ${id}:`, error);
  }
}

export interface ReviewedMove {
  ply: number;
  san: string;
  /** Centipawns after the move, from White's point of view. */
  cp: number;
  best_san: string | null;
  /** Points of winning chance (0 to 100) the move gave away. */
  win_drop: number;
  mark: '' | 'inaccuracy' | 'mistake' | 'blunder';
}

export async function reviewLine(db: DatabaseSync, pos: Chess): Promise<EngineLine> {
  const [line] = await cached(db, `sf:${REVIEW_DEPTH}:${fen(pos)}:`, () => sharedEngine().analyse(fen(pos), REVIEW_DEPTH));
  return line;
}

/** Scores every move of a game against the engine, once, and stores the result. */
export async function reviewGame(db: DatabaseSync, id: string): Promise<ReviewedMove[]> {
  const sans = sansOf(row(db, id));
  const select = () => db.prepare('SELECT ply, san, cp, best_san, win_drop, mark FROM game_moves WHERE game_id = ? ORDER BY ply').all(id) as unknown as ReviewedMove[];
  const stored = select();
  if (stored.length === sans.length) return stored;

  const { positions } = replay(sans);
  const evals: { cp: number; best: string | null }[] = [];
  for (const pos of positions) {
    if (pos.isEnd()) {
      evals.push({ cp: pos.isCheckmate() ? (pos.turn === 'white' ? -10000 : 10000) : 0, best: null });
      continue;
    }
    const line = await reviewLine(db, pos);
    evals.push({ cp: line.cp, best: play(pos, moveFromUci(pos, line.uci)).san });
  }
  db.prepare('DELETE FROM game_moves WHERE game_id = ?').run(id);
  const insert = db.prepare('INSERT INTO game_moves (game_id, ply, san, cp, best_san, win_drop, mark) VALUES (?, ?, ?, ?, ?, ?, ?)');
  for (const [i, san] of sans.entries()) {
    const sign = positions[i].turn === 'white' ? 1 : -1;
    const drop = Math.max(0, sign * (winShare(evals[i].cp) - winShare(evals[i + 1].cp)));
    const mark = drop >= 15 ? 'blunder' : drop >= 10 ? 'mistake' : drop >= 5 ? 'inaccuracy' : '';
    insert.run(id, i + 1, san, evals[i + 1].cp, evals[i].best === san ? null : evals[i].best, drop, mark);
  }
  return select();
}

export async function reviewAll(db: DatabaseSync): Promise<number> {
  ensureGamesSchema(db);
  const ids = db.prepare(`SELECT id FROM games g WHERE moves <> '' AND NOT EXISTS (SELECT 1 FROM game_moves m WHERE m.game_id = g.id)`).all() as { id: string }[];
  for (const { id } of ids) await reviewGame(db, id);
  return ids.length;
}

export interface GameSummary {
  id: string;
  played_at: string;
  source: string;
  color: 'white' | 'black';
  opponent: string | null;
  result: Result;
  opening: string | null;
  moves: number;
  inaccuracies: number | null;
  mistakes: number | null;
  blunders: number | null;
  /** The player's winning chances through the game, 0 to 100, thinned to a few dozen points. */
  curve: number[];
  course: CourseStay | null;
}

const CURVE_POINTS = 50;

export function listGames(db: DatabaseSync, limit = 100): GameSummary[] {
  ensureGamesSchema(db);
  const mine = "((m.ply % 2 = 1) = (g.color = 'white'))";
  const games = db.prepare(`SELECT g.id, g.played_at, g.source, g.color, g.opp_name AS opponent, g.result, g.opening_name AS opening,
      (LENGTH(g.moves) - LENGTH(REPLACE(g.moves, ' ', '')) + 2) / 2 AS moves,
      SUM(m.mark = 'inaccuracy' AND ${mine}) AS inaccuracies, SUM(m.mark = 'mistake' AND ${mine}) AS mistakes, SUM(m.mark = 'blunder' AND ${mine}) AS blunders
    FROM games g LEFT JOIN game_moves m ON m.game_id = g.id WHERE g.moves <> ''
    GROUP BY g.id ORDER BY g.played_at DESC LIMIT ?`).all(limit) as unknown as GameSummary[];
  const cps = db.prepare('SELECT cp FROM game_moves WHERE game_id = ? ORDER BY ply');
  const stays = courseStays(db);
  for (const game of games) {
    game.course = stays.get(game.id) ?? null;
    game.opening = game.opening && british(game.opening);
    const all = (cps.all(game.id) as { cp: number }[]).map((m) => (game.color === 'white' ? winShare(m.cp) : 100 - winShare(m.cp)));
    const stride = Math.max(1, Math.ceil(all.length / CURVE_POINTS));
    game.curve = all.filter((_, i) => i % stride === 0 || i === all.length - 1).map(Math.round);
  }
  return games;
}

export interface ReviewPosition {
  position: BoardPosition;
  last: string | null;
  /** The opening course this position belongs to, if any. */
  course: { id: string; name: string; epd: string } | null;
}

export function reviewPositions(db: DatabaseSync, sans: string[]): ReviewPosition[] {
  const { positions, ucis } = replay(sans);
  const inCourse = db.prepare('SELECT opening FROM positions WHERE epd = ? ORDER BY LENGTH(path) DESC LIMIT 1');
  return positions.map((pos, i) => {
    const hit = i > 0 && i <= 40 ? (inCourse.get(epd(pos)) as { opening: string } | undefined) : undefined;
    return {
      position: { ...boardView(pos), dests: {} },
      last: ucis[i - 1] ?? null,
      course: hit ? { id: hit.opening, name: getOpening(hit.opening).name, epd: epd(pos) } : null,
    };
  });
}

export function gameInfo(db: DatabaseSync, id: string) {
  const game = row(db, id);
  return { id: game.id, played_at: game.played_at, source: game.source, color: game.color, opponent: game.opp_name, result: game.result, opening: game.opening_name && british(game.opening_name), sans: sansOf(game) };
}
