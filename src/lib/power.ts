import { Board } from './position.ts';
import { type Color, type Role, type Square, attacks, makeSquare, opposite, squareFile, squareRank } from './squares.ts';

export const VALUE: Record<Role, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 100 };

export const sideName = (c: Color) => (c === 'white' ? 'White' : 'Black');

export interface Attack {
  from: Square;
  /** Lined up behind a piece of the same side that attacks the square first. */
  xray: boolean;
}

const movesAlong = (role: Role, diagonal: boolean) => role === 'queen' || role === (diagonal ? 'bishop' : 'rook');

/** The pieces of one side that attack a square, including queens, rooks and bishops lined up behind them. */
export function attackersOf(board: Board, square: Square, color: Color): Attack[] {
  const found: Attack[] = [];
  for (const from of board[color]) {
    const piece = board.get(from)!;
    if (!attacks(piece, from, board.occupied).has(square)) continue;
    found.push({ from, xray: false });
    if (piece.role === 'knight' || piece.role === 'king') continue;
    const df = Math.sign(squareFile(from) - squareFile(square));
    const dr = Math.sign(squareRank(from) - squareRank(square));
    for (let f = squareFile(from) + df, r = squareRank(from) + dr; f >= 0 && f < 8 && r >= 0 && r < 8; f += df, r += dr) {
      const behind = board.get(r * 8 + f);
      if (!behind) continue;
      if (behind.color !== color || !movesAlong(behind.role, df !== 0 && dr !== 0)) break;
      found.push({ from: r * 8 + f, xray: true });
    }
  }
  return found;
}

export interface PowerMap {
  board: Board;
  /** For each colour and square, the pieces of that colour attacking the square. */
  attackers: Record<Color, Attack[][]>;
}

export function powerMap(fen: string): PowerMap | undefined {
  const board = Board.fromFen(fen);
  if (!board) return undefined;
  const attackers: Record<Color, Attack[][]> = { white: [], black: [] };
  for (let square = 0; square < 64; square++) {
    attackers.white.push(attackersOf(board, square, 'white'));
    attackers.black.push(attackersOf(board, square, 'black'));
  }
  return { board, attackers };
}

/** Attackers minus defenders of each square, from one side's point of view. */
export function balance(map: PowerMap, you: Color): number[] {
  const them = map.attackers[opposite(you)];
  return map.attackers[you].map((mine, square) => mine.length - them[square].length);
}

export interface Badge {
  square: Square;
  attackers: number;
  defenders: number;
  /** More attackers than defenders, or a cheaper piece attacks it. */
  winnable: boolean;
}

export function badges(map: PowerMap): Badge[] {
  const out: Badge[] = [];
  for (const square of map.board.occupied) {
    const piece = map.board.get(square)!;
    if (piece.role === 'king') continue;
    const attackers = map.attackers[opposite(piece.color)][square];
    if (!attackers.length) continue;
    const defenders = map.attackers[piece.color][square].length;
    const cheapest = Math.min(...attackers.filter((a) => !a.xray).map((a) => VALUE[map.board.get(a.from)!.role]));
    out.push({ square, attackers: attackers.length, defenders, winnable: attackers.length > defenders || cheapest < VALUE[piece.role] });
  }
  return out;
}

function count(list: Attack[]): string {
  const behind = list.filter((a) => a.xray).length;
  return behind ? `${list.length} (${behind} lined up behind)` : `${list.length}`;
}

/** "e4 White pawn: attacked 1, defended 1", or for an empty square, how many pieces of each side cover it. */
export function describeSquare(map: PowerMap, square: Square): string {
  const name = makeSquare(square);
  const piece = map.board.get(square);
  if (!piece) return `${name}: covered by White ${count(map.attackers.white[square])}, Black ${count(map.attackers.black[square])}`;
  const attackers = map.attackers[opposite(piece.color)][square];
  if (piece.role === 'king') {
    const checks = attackers.filter((a) => !a.xray).length;
    return `${name} ${sideName(piece.color)} king: ${checks ? `in check from ${checks}` : 'not in check'}`;
  }
  return `${name} ${sideName(piece.color)} ${piece.role}: attacked ${count(attackers)}, defended ${count(map.attackers[piece.color][square])}`;
}
