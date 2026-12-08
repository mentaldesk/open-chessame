import { Chess as Game, type Move as GameMove, type Square as SquareName } from 'chess.js';
import { type Color, type Move, type Piece, type Role, type Square, SquareSet, attacks, makeSquare, makeUci, parseSquare, squareFile, squareRank } from './squares.ts';

const ROLE: Record<string, Role> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const LETTER: Record<Role, string> = { pawn: 'p', knight: 'n', bishop: 'b', rook: 'r', queen: 'q', king: 'k' };

/** Where the pieces stand, without whose move it is. */
export class Board implements Iterable<[Square, Piece]> {
  readonly #pieces: (Piece | undefined)[];

  private constructor(pieces: (Piece | undefined)[]) {
    this.#pieces = pieces;
  }

  /** From a FEN or just its placement field. */
  static fromFen(fen: string): Board | undefined {
    const rows = fen.split(' ')[0].split('/');
    if (rows.length !== 8) return undefined;
    const pieces: (Piece | undefined)[] = Array(64).fill(undefined);
    for (const [i, row] of rows.entries()) {
      let file = 0;
      for (const ch of row) {
        if (/[1-8]/.test(ch)) file += Number(ch);
        else if (ROLE[ch.toLowerCase()] && file < 8) pieces[(7 - i) * 8 + file++] = { role: ROLE[ch.toLowerCase()], color: ch === ch.toLowerCase() ? 'black' : 'white' };
        else return undefined;
      }
      if (file !== 8) return undefined;
    }
    return new Board(pieces);
  }

  get(sq: Square): Piece | undefined {
    return this.#pieces[sq];
  }

  has(sq: Square): boolean {
    return this.#pieces[sq] !== undefined;
  }

  take(sq: Square): Piece | undefined {
    const piece = this.#pieces[sq];
    this.#pieces[sq] = undefined;
    return piece;
  }

  clone(): Board {
    return new Board([...this.#pieces]);
  }

  *[Symbol.iterator](): Iterator<[Square, Piece]> {
    for (const [sq, piece] of this.#pieces.entries()) if (piece) yield [sq, piece];
  }

  #where(test: (p: Piece) => boolean): SquareSet {
    return SquareSet.of([...this].filter(([, p]) => test(p)).map(([sq]) => sq));
  }

  get occupied() { return this.#where(() => true); }
  get white() { return this.#where((p) => p.color === 'white'); }
  get black() { return this.#where((p) => p.color === 'black'); }
  get pawn() { return this.#where((p) => p.role === 'pawn'); }
  get knight() { return this.#where((p) => p.role === 'knight'); }
  get bishop() { return this.#where((p) => p.role === 'bishop'); }
  get rook() { return this.#where((p) => p.role === 'rook'); }
  get queen() { return this.#where((p) => p.role === 'queen'); }
  get king() { return this.#where((p) => p.role === 'king'); }

  kingOf(color: Color): Square | undefined {
    return [...this].find(([, p]) => p.role === 'king' && p.color === color)?.[0];
  }

  attackers(square: Square, color: Color): SquareSet {
    const occupied = this.occupied;
    return SquareSet.of([...this].filter(([from, p]) => p.color === color && attacks(p, from, occupied).has(square)).map(([from]) => from));
  }
}

function destination(san: string, from: Square): Square {
  if (san.startsWith('O-O')) return squareRank(from) * 8 + (san.startsWith('O-O-O') ? 2 : 6);
  return parseSquare(san.replace(/[+#]|=[NBRQ]/g, '').slice(-2))!;
}

interface Played {
  san: string;
  after: Position;
}

/** Immutable: playing a move gives a new one. */
export class Position {
  readonly board: Board;
  readonly turn: Color;
  readonly epSquare: Square | undefined;
  readonly halfmoves: number;
  readonly fullmoves: number;
  readonly #game: Game;
  readonly #fen: string;
  #sans?: Map<Square, string[]>;
  /** The last move tried, since a move is usually checked and then played. */
  #last?: { uci: string; played: Played | undefined };

  private constructor(game: Game) {
    this.#game = game;
    this.#fen = game.fen();
    const [placement, turn, , ep, half, full] = this.#fen.split(' ');
    this.board = Board.fromFen(placement)!;
    this.turn = turn === 'w' ? 'white' : 'black';
    this.epSquare = parseSquare(ep);
    this.halfmoves = Number(half);
    this.fullmoves = Number(full);
  }

  static start(): Position {
    return new Position(new Game());
  }

  /** Throws if the FEN is malformed or the side not to move is in check. */
  static fromFen(fen: string): Position {
    const game = new Game(fen);
    for (const color of ['w', 'b'] as const) game.setCastlingRights(color, {});
    if (game.isAttacked(game.findPiece({ type: 'k', color: game.turn() === 'w' ? 'b' : 'w' })[0], game.turn())) {
      throw new Error(`The side not to move is in check: ${fen}`);
    }
    return new Position(game);
  }

  fen(): string {
    return this.#fen;
  }

  /** The FEN without the move counters, so transpositions share it. */
  epd(): string {
    return this.#fen.split(' ').slice(0, 4).join(' ');
  }

  castling(color: Color): { king: boolean; queen: boolean } {
    const rights = this.#game.getCastlingRights(color === 'white' ? 'w' : 'b');
    return { king: rights.k, queen: rights.q };
  }

  isCheck(): boolean {
    return this.#game.inCheck();
  }

  isCheckmate(): boolean {
    return this.#game.isCheckmate();
  }

  isStalemate(): boolean {
    return this.#game.isStalemate();
  }

  isInsufficientMaterial(): boolean {
    return this.#game.isInsufficientMaterial();
  }

  /** Checkmate, stalemate, or too little material left for either side to mate. */
  isEnd(): boolean {
    return this.isCheckmate() || this.isStalemate() || this.isInsufficientMaterial();
  }

  sans(): string[] {
    return [...this.#bySquare().values()].flat();
  }

  /** Castling is the king's two-square move. */
  dests(): Map<Square, Square[]> {
    const out = new Map<Square, Square[]>();
    for (const [from, sans] of this.#bySquare()) out.set(from, [...new Set(sans.map((san) => destination(san, from)))]);
    return out;
  }

  isLegal(move: Move): boolean {
    return this.#try(move) !== undefined;
  }

  parseSan(san: string): Move | undefined {
    const game = new Game(this.#fen);
    let found: GameMove;
    try {
      found = game.move(san);
    } catch {
      return undefined;
    }
    const move = { from: parseSquare(found.from)!, to: parseSquare(found.to)!, promotion: found.promotion && ROLE[found.promotion] };
    this.#last = { uci: makeUci(move), played: { san: found.san, after: new Position(game) } };
    return move;
  }

  /** Plays a legal move, promoting to a queen if no piece is given. Throws if the move is illegal. */
  play(move: Move): Played {
    const played = this.#try(move);
    if (!played) throw new Error(`Illegal move ${makeUci(move)} in ${this.#fen}`);
    return played;
  }

  #bySquare(): Map<Square, string[]> {
    if (!this.#sans) {
      this.#sans = new Map();
      for (const [sq, piece] of this.board) {
        const sans = piece.color === this.turn ? this.#game.moves({ square: makeSquare(sq) as SquareName }) : [];
        if (sans.length) this.#sans.set(sq, sans);
      }
    }
    return this.#sans;
  }

  #try(move: Move): Played | undefined {
    const normal = this.#normalise(move);
    if (!normal) return undefined;
    const uci = makeUci(normal);
    if (this.#last?.uci === uci) return this.#last.played;
    const game = new Game(this.#fen);
    let played: Played | undefined;
    try {
      const { san } = game.move({ from: makeSquare(normal.from), to: makeSquare(normal.to), promotion: normal.promotion && LETTER[normal.promotion] });
      played = { san, after: new Position(game) };
    } catch {
      played = undefined;
    }
    this.#last = { uci, played };
    return played;
  }

  /** Castling written as the king taking its own rook becomes the king's two-square move, and a promotion with no piece given becomes a queen. */
  #normalise(move: Move): Move | undefined {
    const piece = this.board.get(move.from);
    const target = this.board.get(move.to);
    let to = move.to;
    if (piece?.role === 'king' && target?.role === 'rook' && target.color === piece.color && squareRank(to) === squareRank(move.from)) {
      to = squareRank(to) * 8 + (squareFile(to) > squareFile(move.from) ? 6 : 2);
    }
    const promotes = piece?.role === 'pawn' && (squareRank(to) === 0 || squareRank(to) === 7);
    if (move.promotion && (!promotes || move.promotion === 'pawn' || move.promotion === 'king')) return undefined;
    return { from: move.from, to, promotion: promotes ? (move.promotion ?? 'queen') : undefined };
  }
}
