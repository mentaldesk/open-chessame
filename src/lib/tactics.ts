import { Board } from './position.ts';
import { VALUE, attackersOf } from './power.ts';
import { type Color, type Piece, type Role, type Square, attacks, makeSquare, opposite, squareFile, squareRank } from './squares.ts';

export interface Pin {
  id: string;
  pinner: Square;
  pinned: Square;
  behind: Square;
  text: string;
}

export interface Fork {
  id: string;
  attacker: Square;
  targets: Square[];
  text: string;
}

export interface Tactics {
  pins: Pin[];
  forks: Fork[];
}

const STRAIGHT = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAGONAL = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const LINES: Partial<Record<Role, number[][]>> = { rook: STRAIGHT, bishop: DIAGONAL, queen: [...STRAIGHT, ...DIAGONAL] };

const defended = (board: Board, square: Square, color: Color) => attackersOf(board, square, color).length > 0;

/** "Bb5", or "the pawn on e5". */
const pieceRef = (p: Piece, sq: Square) => (p.role === 'pawn' ? `the pawn on ${makeSquare(sq)}` : `${p.role === 'knight' ? 'N' : p.role[0].toUpperCase()}${makeSquare(sq)}`);
const capitalise = (s: string) => s[0].toUpperCase() + s.slice(1);
const listed = (items: string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

function firstTwo(board: Board, from: Square, df: number, dr: number): Square[] {
  const found: Square[] = [];
  for (let f = squareFile(from) + df, r = squareRank(from) + dr; f >= 0 && f < 8 && r >= 0 && r < 8 && found.length < 2; f += df, r += dr) {
    if (board.has(r * 8 + f)) found.push(r * 8 + f);
  }
  return found;
}

function pinsOn(board: Board): Pin[] {
  const pins: Pin[] = [];
  for (const [from, pinner] of board) {
    for (const [df, dr] of LINES[pinner.role] ?? []) {
      const [pinned, behind] = firstTwo(board, from, df, dr);
      if (behind === undefined) continue;
      const front = board.get(pinned)!, back = board.get(behind)!;
      if (front.color === pinner.color || back.color === pinner.color) continue;
      const king = back.role === 'king';
      if (!king && VALUE[front.role] > VALUE[back.role]) continue;
      const without = board.clone();
      without.take(pinned);
      const loose = !king && VALUE[back.role] <= VALUE[pinner.role];
      if (loose && defended(without, behind, back.color)) continue;
      const who = pieceRef(pinner, from);
      const target = `${loose ? 'undefended ' : ''}${back.role} on ${makeSquare(behind)}`;
      pins.push({
        id: `pin-${makeSquare(from)}-${makeSquare(pinned)}`,
        pinner: from,
        pinned,
        behind,
        text: `${capitalise(front.role)} on ${makeSquare(pinned)} is pinned by ${who} to the ${target}. ${king ? "It can't move off that line, or its king would be in check." : `If it moves, ${who} takes the ${back.role}.`}`
      });
    }
  }
  return pins;
}

function forksOn(board: Board, pins: Pin[]): Fork[] {
  const forks: Fork[] = [];
  for (const [from, attacker] of board) {
    const enemy = opposite(attacker.color);
    const ownPin = pins.find((p) => p.pinned === from && board.get(p.behind)!.role === 'king');
    const backed = defended(board, from, attacker.color);
    const targets = [...attacks(attacker, from, board.occupied).intersect(board[enemy])].filter((to) => {
      if (ownPin && to !== ownPin.pinner) return false;
      const target = board.get(to)!;
      if (target.role !== 'king' && VALUE[target.role] <= VALUE[attacker.role] && defended(board, to, enemy)) return false;
      const takesBack = attacks(target, to, board.occupied).has(from) && !pins.some((p) => p.pinned === to && p.pinner !== from);
      return !takesBack || (VALUE[target.role] !== VALUE[attacker.role] && backed);
    });
    if (targets.length < 2) continue;
    targets.sort((a, b) => VALUE[board.get(b)!.role] - VALUE[board.get(a)!.role] || makeSquare(a).localeCompare(makeSquare(b)));
    const names = targets.map((t) => `the ${board.get(t)!.role} on ${makeSquare(t)}`);
    forks.push({ id: `fork-${makeSquare(from)}`, attacker: from, targets, text: `${capitalise(pieceRef(attacker, from))} forks ${listed(names)}.` });
  }
  return forks;
}

/** Pins and forks in the position, for both sides, leaving out those that cost nothing to meet. */
export function findTactics(fen: string): Tactics | undefined {
  const board = Board.fromFen(fen);
  if (!board) return undefined;
  const pins = pinsOn(board);
  return { pins, forks: forksOn(board, pins) };
}
