export type Color = 'white' | 'black';
export type Role = 'pawn' | 'knight' | 'bishop' | 'rook' | 'queen' | 'king';
export interface Piece {
  color: Color;
  role: Role;
}

/** 0 is a1, 7 is h1, 63 is h8. */
export type Square = number;

export interface Move {
  from: Square;
  to: Square;
  promotion?: Role;
}

export const squareFile = (sq: Square) => sq & 7;
export const squareRank = (sq: Square) => sq >> 3;
export const opposite = (color: Color): Color => (color === 'white' ? 'black' : 'white');
export const makeSquare = (sq: Square) => 'abcdefgh'[squareFile(sq)] + (squareRank(sq) + 1);

export function parseSquare(name: string): Square | undefined {
  if (!/^[a-h][1-8]$/.test(name)) return undefined;
  return name.charCodeAt(0) - 97 + (name.charCodeAt(1) - 49) * 8;
}

const PROMOTION: Record<string, Role> = { n: 'knight', b: 'bishop', r: 'rook', q: 'queen' };
const LETTER: Record<Role, string> = { pawn: 'p', knight: 'n', bishop: 'b', rook: 'r', queen: 'q', king: 'k' };

export function parseUci(uci: string): Move | undefined {
  const from = parseSquare(uci.slice(0, 2));
  const to = parseSquare(uci.slice(2, 4));
  const promotion = uci.length === 5 ? PROMOTION[uci[4]] : undefined;
  if (from === undefined || to === undefined || uci.length > 5 || (uci.length === 5 && !promotion)) return undefined;
  return { from, to, promotion };
}

export const makeUci = (move: Move) => makeSquare(move.from) + makeSquare(move.to) + (move.promotion ? LETTER[move.promotion] : '');

const popcount = (n: number) => {
  let count = 0;
  for (; n; n &= n - 1) count++;
  return count;
};

/** Iterates from a1 to h8. */
export class SquareSet implements Iterable<Square> {
  readonly #lo: number;
  readonly #hi: number;

  private constructor(lo: number, hi: number) {
    this.#lo = lo >>> 0;
    this.#hi = hi >>> 0;
  }

  static of(squares: Iterable<Square>): SquareSet {
    let lo = 0, hi = 0;
    for (const sq of squares) {
      if (sq < 32) lo |= 1 << sq;
      else hi |= 1 << (sq - 32);
    }
    return new SquareSet(lo, hi);
  }

  has(sq: Square): boolean {
    return ((sq < 32 ? this.#lo >>> sq : this.#hi >>> (sq - 32)) & 1) === 1;
  }

  intersect(other: SquareSet) {
    return new SquareSet(this.#lo & other.#lo, this.#hi & other.#hi);
  }

  union(other: SquareSet) {
    return new SquareSet(this.#lo | other.#lo, this.#hi | other.#hi);
  }

  diff(other: SquareSet) {
    return new SquareSet(this.#lo & ~other.#lo, this.#hi & ~other.#hi);
  }

  isEmpty() {
    return this.#lo === 0 && this.#hi === 0;
  }

  size() {
    return popcount(this.#lo) + popcount(this.#hi);
  }

  *[Symbol.iterator]() {
    for (let sq = 0; sq < 64; sq++) if (this.has(sq)) yield sq;
  }
}

const KNIGHT_JUMPS = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const KING_STEPS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const STRAIGHT = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAGONAL = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

const onBoard = (file: number, rank: number) => file >= 0 && file < 8 && rank >= 0 && rank < 8;

/** A rook, bishop or queen stops at the first occupied square, and attacks it. */
export function attacks(piece: Piece, square: Square, occupied: SquareSet): SquareSet {
  const file = squareFile(square), rank = squareRank(square);
  const found: Square[] = [];
  const leap = (steps: number[][]) => {
    for (const [df, dr] of steps) if (onBoard(file + df, rank + dr)) found.push((rank + dr) * 8 + file + df);
  };
  const slide = (directions: number[][]) => {
    for (const [df, dr] of directions) {
      for (let f = file + df, r = rank + dr; onBoard(f, r); f += df, r += dr) {
        found.push(r * 8 + f);
        if (occupied.has(r * 8 + f)) break;
      }
    }
  };
  const ahead = piece.color === 'white' ? 1 : -1;
  if (piece.role === 'pawn') leap([[-1, ahead], [1, ahead]]);
  else if (piece.role === 'knight') leap(KNIGHT_JUMPS);
  else if (piece.role === 'king') leap(KING_STEPS);
  else slide(piece.role === 'rook' ? STRAIGHT : piece.role === 'bishop' ? DIAGONAL : [...STRAIGHT, ...DIAGONAL]);
  return SquareSet.of(found);
}
