import { boardView, canonUci } from './board.ts';
import { Position } from './position.ts';
import { parseUci, squareRank } from './squares.ts';
import type { BoardPosition } from './types.ts';

export interface PlayedMove {
  uci: string;
  san: string;
  position: BoardPosition;
}

/** Plays a move in the browser, promoting to a queen when none is given. Undefined if it is illegal. */
export function playUci(fen: string, uci: string): PlayedMove | undefined {
  const pos = Position.fromFen(fen);
  const move = parseUci(uci);
  if (!move) return;
  if (!move.promotion && pos.board.pawn.has(move.from) && [0, 7].includes(squareRank(move.to))) move.promotion = 'queen';
  if (!pos.isLegal(move)) return;
  const { san, after } = pos.play(move);
  return { uci: canonUci(pos, move), san, position: boardView(after) };
}

/** Each move of a line played in turn, stopping at the first illegal one. */
export function playLine(fen: string, ucis: string[]): PlayedMove[] {
  const line: PlayedMove[] = [];
  for (const uci of ucis) {
    const played = playUci(line.at(-1)?.position.fen ?? fen, uci);
    if (!played) break;
    line.push(played);
  }
  return line;
}

/** The SAN of each move of a line, stopping at the first illegal one. */
export const lineSans = (fen: string, ucis: string[]): string[] => playLine(fen, ucis).map((m) => m.san);
