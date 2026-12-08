import { Position } from './position.ts';
import { parseUci, squareRank } from './squares.ts';
import type { BoardPosition } from './types.ts';

/** Plays a move the tree doesn't know, in the browser. Pawns reaching the last rank become queens. */
export function playUci(fen: string, uci: string): { san: string; uci: string; position: BoardPosition } | undefined {
  const pos = Position.fromFen(fen);
  const move = parseUci(uci);
  if (!move || !pos.isLegal(move)) return undefined;
  const promotes = !move.promotion && pos.board.get(move.from)?.role === 'pawn' && (squareRank(move.to) === 0 || squareRank(move.to) === 7);
  const { san, after } = pos.play(move);
  return { san, uci: promotes ? `${uci}q` : uci, position: { fen: after.fen(), turn: after.turn, check: after.isCheck(), dests: {} } };
}
