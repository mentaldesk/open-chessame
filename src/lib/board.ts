import type { Position } from './position.ts';
import { type Move, type Square, makeSquare, makeUci, squareFile, squareRank } from './squares.ts';
import type { BoardPosition } from './types.ts';

/** UCI with castling written as the king's two-square move, as engines write it. */
export function canonUci(pos: Position, move: Move): string {
  if (pos.board.get(move.from)?.role === 'king') {
    const delta = squareFile(move.to) - squareFile(move.from);
    if (pos.board[pos.turn].has(move.to) || Math.abs(delta) === 2) {
      const file = delta > 0 ? 6 : 2;
      return makeSquare(move.from) + makeSquare((squareRank(move.from) * 8 + file) as Square);
    }
  }
  return makeUci(move);
}

export function boardView(pos: Position): BoardPosition {
  const dests: Record<string, string[]> = {};
  for (const [from, tos] of pos.dests()) dests[makeSquare(from)] = tos.map(makeSquare);
  return { fen: pos.fen(), turn: pos.turn, check: pos.isCheck(), dests };
}
