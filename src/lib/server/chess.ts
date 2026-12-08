import { canonUci, boardView } from '../board.ts';
import { Position } from '../position.ts';
import { type Move, type Role, makeSquare, parseUci } from '../squares.ts';

export { type Position as Chess, boardView, canonUci };

export function startPosition(): Position {
  return Position.start();
}

export function fromFen(fen: string): Position {
  return Position.fromFen(fen);
}

export function fen(pos: Position): string {
  return pos.fen();
}

/** Position key without move counters, so transpositions share a key. */
export function epd(pos: Position): string {
  return pos.epd();
}

export function moveFromSan(pos: Position, san: string): Move {
  const move = pos.parseSan(san);
  if (!move) throw new Error(`Illegal SAN ${san} in ${fen(pos)}`);
  return move;
}

export function moveFromUci(pos: Position, uci: string): Move {
  const move = parseUci(uci);
  if (!move || !pos.isLegal(move)) throw new Error(`Illegal UCI ${uci} in ${fen(pos)}`);
  return move;
}

export interface Played {
  san: string;
  uci: string;
  after: Position;
}

export function play(pos: Position, move: Move): Played {
  const { san, after } = pos.play(move);
  return { san, uci: canonUci(pos, move), after };
}

/** Plays a UCI line and returns it in numbered SAN, e.g. "4... Nf6 5. d3". */
export function lineToSan(start: Position, ucis: string[], limit = ucis.length): string {
  let pos = start;
  const parts: string[] = [];
  for (const [i, uci] of ucis.slice(0, limit).entries()) {
    const played = play(pos, moveFromUci(pos, uci));
    if (pos.turn === 'white') parts.push(`${pos.fullmoves}. ${played.san}`);
    else parts.push(i === 0 ? `${pos.fullmoves}... ${played.san}` : played.san);
    pos = played.after;
  }
  return parts.join(' ');
}

export function lineSteps(start: Position, ucis: string[]) {
  let pos = start;
  return ucis.map((uci) => {
    const played = play(pos, moveFromUci(pos, uci));
    pos = played.after;
    return { san: played.san, uci: played.uci, position: boardView(pos) };
  });
}

export function positionsAlong(start: Position, ucis: string[]): Position[] {
  const out = [start];
  let pos = start;
  for (const uci of ucis) {
    pos = play(pos, moveFromUci(pos, uci)).after;
    out.push(pos);
  }
  return out;
}

const LETTER: Record<Role, string> = { king: 'K', queen: 'Q', rook: 'R', bishop: 'B', knight: 'N', pawn: '' };

/** "White: Ke1 Qd1 ... | Black: Ke8 ..." so the model never has to parse a FEN. */
export function pieceList(pos: Position): string {
  const sides = { white: [] as string[], black: [] as string[] };
  for (const [sq, piece] of pos.board) sides[piece.color].push(LETTER[piece.role] + makeSquare(sq));
  const order = (s: string) => 'KQRBN'.indexOf(s[0]) + (/^[a-h]/.test(s) ? 10 : 0);
  const fmt = (list: string[]) => list.sort((a, b) => order(a) - order(b) || a.localeCompare(b)).join(' ');
  return `White: ${fmt(sides.white)} | Black: ${fmt(sides.black)}`;
}

/** Every legal move in SAN, leaving out promotions to anything but a queen. */
export function legalSans(pos: Position): string[] {
  return pos.sans().filter((san) => !/=[RBN]/.test(san));
}

/** The same position with the other side to move, if that is a legal position. */
export function flipTurn(pos: Position): Position | undefined {
  const [placement, turn, castling] = pos.fen().split(' ');
  try {
    return Position.fromFen(`${placement} ${turn === 'w' ? 'b' : 'w'} ${castling} - ${pos.halfmoves} ${pos.fullmoves}`);
  } catch {
    return undefined;
  }
}

export function hasPiece(pos: Position, role: Role, square: string): boolean {
  for (const sq of pos.board[role]) if (makeSquare(sq) === square) return true;
  return false;
}
