import { type Color, type Role, attacks, makeSquare } from '../squares.ts';
import { type Chess, moveFromUci, play } from './chess.ts';

export const VALUE: Record<Role, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 99 };
const ROLES: Role[] = ['queen', 'rook', 'bishop', 'knight', 'pawn'];
const cap = (c: Color) => (c === 'white' ? 'White' : 'Black');

function count(pos: Chess, color: Color, role: Role): number {
  return pos.board[color].intersect(pos.board[role]).size();
}

/** Material in pawns, White minus Black. */
export function materialPoints(pos: Chess): number {
  return ROLES.reduce((sum, r) => sum + VALUE[r] * (count(pos, 'white', r) - count(pos, 'black', r)), 0);
}

/** "White is up a knight; Black is up 2 pawns", or "Material is level". */
export function materialBalance(pos: Chess): string {
  const ahead: Record<Color, string[]> = { white: [], black: [] };
  for (const role of ROLES) {
    const diff = count(pos, 'white', role) - count(pos, 'black', role);
    if (diff) ahead[diff > 0 ? 'white' : 'black'].push(Math.abs(diff) === 1 ? `a ${role}` : `${Math.abs(diff)} ${role}s`);
  }
  const parts = (['white', 'black'] as Color[]).filter((c) => ahead[c].length).map((c) => `${cap(c)} has an extra ${ahead[c].join(' and ')}`.replace('extra a ', 'extra '));
  const points = materialPoints(pos);
  if (!parts.length) return 'Material is level.';
  const net = points === 0 ? 'roughly level in value' : `${cap(points > 0 ? 'white' : 'black')} is ahead by about ${Math.abs(points)} pawn${Math.abs(points) === 1 ? '' : 's'} in value`;
  return `${parts.join('; ')} (${net}).`;
}

function pieceNames(pos: Chess, squares: Iterable<number>): string[] {
  return [...squares].map((sq) => `${pos.board.get(sq)!.role} ${makeSquare(sq)}`);
}

/** Every piece that an enemy piece attacks, with its attackers, defenders and whether it is in danger. */
export function attackedPieces(pos: Chess): string[] {
  const out: string[] = [];
  for (const sq of pos.board.occupied) {
    const piece = pos.board.get(sq)!;
    if (piece.role === 'king') continue;
    const enemy: Color = piece.color === 'white' ? 'black' : 'white';
    const attackers = pos.board.attackers(sq, enemy);
    if (attackers.isEmpty()) continue;
    const defenders = pos.board.attackers(sq, piece.color);
    const cheapest = Math.min(...[...attackers].map((a) => VALUE[pos.board.get(a)!.role]));
    const danger = defenders.isEmpty() ? 'UNDEFENDED'
      : cheapest < VALUE[piece.role] ? 'attacked by a less valuable piece'
      : attackers.size() > defenders.size() ? 'attacked more times than it is defended'
      : 'defended as many times as it is attacked';
    out.push(`${cap(piece.color)} ${piece.role} ${makeSquare(sq)}: attacked by ${pieceNames(pos, attackers).join(', ')}; ` +
      `defended by ${defenders.isEmpty() ? 'nothing' : pieceNames(pos, defenders).join(', ')} (${danger})`);
  }
  return out;
}

/** Captures in a line, in words: "5... Qxe5: queen takes knight". */
export function capturesAlong(start: Chess, ucis: string[]): string[] {
  const out: string[] = [];
  let pos = start;
  for (const uci of ucis) {
    const move = moveFromUci(pos, uci);
    const mover = pos.board.get(move.from)!;
    const victim = pos.board.get(move.to) ?? (mover.role === 'pawn' && move.to === pos.epSquare ? { role: 'pawn' as Role } : undefined);
    const played = play(pos, move);
    const castles = played.san.startsWith('O-O');
    if (victim && !castles) {
      out.push(`${pos.fullmoves}${pos.turn === 'white' ? '.' : '...'} ${played.san}: ${cap(pos.turn)}'s ${mover.role} takes a ${victim.role}`);
    }
    pos = played.after;
  }
  return out;
}

export function boardFacts(label: string, pos: Chess): string {
  const attacked = attackedPieces(pos);
  return [
    `${label}: ${materialBalance(pos)}${pos.isCheck() ? ` ${cap(pos.turn)} is in check.` : ''}`,
    attacked.length ? `Pieces under attack ${label.toLowerCase()}:\n${attacked.map((a) => `  - ${a}`).join('\n')}` : `No piece is under attack ${label.toLowerCase()}.`,
  ].join('\n');
}

/** The enemy pieces that can win the piece on `sq`: any attacker when nothing defends it, else those worth less. */
function takers(pos: Chess, sq: number): number[] {
  const piece = pos.board.get(sq)!;
  const attackers = [...pos.board.attackers(sq, piece.color === 'white' ? 'black' : 'white')];
  if (pos.board.attackers(sq, piece.color).isEmpty()) return attackers;
  return attackers.filter((a) => VALUE[pos.board.get(a)!.role] < VALUE[piece.role]);
}

/** "it can be taken by bishop b2, and nothing defends it" when the piece on `sq` can be won, else nothing. */
function exposure(pos: Chess, sq: number): string {
  const by = takers(pos, sq);
  if (!by.length) return '';
  const defended = !pos.board.attackers(sq, pos.board.get(sq)!.color).isEmpty();
  return `but it can be taken by ${pieceNames(pos, by).join(' or ')}${defended ? ', which is worth less' : ', and nothing defends it'}`;
}

const COUNT = ['', 'one', 'two', 'three', 'four'];

/** "two Black pieces can now be taken: ..." when the side to move has more than one piece that can be won. */
function loosePieces(pos: Chess): string {
  const loose = [...pos.board[pos.turn]].filter((sq) => pos.board.get(sq)!.role !== 'king' && takers(pos, sq).length);
  if (loose.length < 2) return '';
  const each = loose.map((sq) => `${pieceNames(pos, [sq])[0]} (by ${pieceNames(pos, takers(pos, sq)).join(' or ')})`);
  return `${COUNT[loose.length] ?? loose.length} ${cap(pos.turn)} pieces can now be taken: ${each.join(' and ')}`;
}

/** What each move in a line attacks, leaves loose or moves away from: "5. d5: the pawn now attacks knight c6 and bishop e6 (two pieces at once)". */
export function moveEffects(start: Chess, ucis: string[], also: (after: Chess) => string = () => ''): string[] {
  const out: string[] = [];
  let pos = start;
  for (const uci of ucis) {
    const move = moveFromUci(pos, uci);
    const played = play(pos, move);
    const after = played.after;
    const piece = after.board.get(move.to);
    const notes: string[] = [];
    if (piece && !played.san.startsWith('O-O')) {
      const reach = attacks(piece, move.to, after.board.occupied).intersect(after.board[after.turn]);
      const targets = [...reach].filter((sq) => after.board.get(sq)!.role !== 'king');
      const fled = piece.role === 'king' ? [] : takers(pos, move.from).filter((sq) => sq !== move.to);
      notes.push(
        targets.length ? `the ${piece.role} now attacks ${pieceNames(after, targets).join(' and ')}${targets.length > 1 ? ' (several pieces at once)' : ''}` : '',
        after.isCheck() ? 'it gives check' : '',
        loosePieces(after),
        fled.length ? `it leaves ${makeSquare(move.from)}, where ${pieceNames(pos, fled).join(' or ')} could take it` : '',
        piece.role === 'king' ? '' : exposure(after, move.to),
      );
    }
    notes.push(also(after));
    const said = notes.filter(Boolean);
    if (said.length) out.push(`${pos.fullmoves}${pos.turn === 'white' ? '.' : '...'} ${played.san}: ${said.join('; ')}`);
    pos = after;
  }
  return out;
}

const HOME: Record<Color, Record<string, string[]>> = {
  white: { knight: ['b1', 'g1'], bishop: ['c1', 'f1'] },
  black: { knight: ['b8', 'g8'], bishop: ['c8', 'f8'] },
};

function developed(pos: Chess, color: Color): string {
  let out = 0;
  for (const role of ['knight', 'bishop'] as Role[]) {
    for (const sq of pos.board[color].intersect(pos.board[role])) if (!HOME[color][role].includes(makeSquare(sq))) out++;
  }
  const rights = pos.castling(color);
  const king = makeSquare(pos.board.kingOf(color)!);
  const home = color === 'white' ? 'e1' : 'e8';
  const castle = king !== home ? `king on ${king}` : !rights.king && !rights.queen ? 'king on its home square, cannot castle' : 'has not castled yet';
  return `${cap(color)}: ${out} of 4 minor pieces developed, ${castle}`;
}

function mobility(pos: Chess, sq: number): number {
  const piece = pos.board.get(sq)!;
  return attacks(piece, sq, pos.board.occupied).diff(pos.board[piece.color]).size();
}

/** Facts that explain a quiet move: development, lines opened or blocked, what it defends, the centre. */
export function quietFacts(before: Chess, after: Chess, uci: string): string {
  const move = moveFromUci(before, uci);
  const mover = before.turn;
  const moved = after.board.get(move.to)!;
  const lines: string[] = [];

  lines.push(`Development after the move. ${developed(after, 'white')}. ${developed(after, 'black')}.`);

  const changes: string[] = [];
  for (const sq of after.board.occupied) {
    const piece = after.board.get(sq)!;
    if (sq === move.to || piece.role === 'pawn' || piece.role === 'king') continue;
    const was = before.board.get(sq);
    if (!was || was.role !== piece.role || was.color !== piece.color) continue;
    const a = mobility(before, sq), b = mobility(after, sq);
    if (a === b) continue;
    changes.push(`${cap(piece.color)}'s ${piece.role} on ${makeSquare(sq)} ${b > a ? 'gains' : 'loses'} scope (${a} squares before, ${b} after)`);
  }
  if (moved.role !== 'pawn' && moved.role !== 'king' && !before.board.get(move.to)) {
    changes.unshift(`the moved ${moved.role} reaches ${mobility(after, move.to)} squares from ${makeSquare(move.to)} (${mobility(before, move.from)} from ${makeSquare(move.from)})`);
  }
  lines.push(changes.length ? `Lines opened or blocked by the move: ${changes.join('; ')}.` : 'The move opens or blocks no lines for other pieces.');

  const defends = [...attacks(moved, move.to, after.board.occupied).intersect(after.board[mover])]
    .filter((sq) => after.board.get(sq)!.role !== 'king');
  if (defends.length) lines.push(`From ${makeSquare(move.to)} the ${moved.role} defends: ${pieceNames(after, defends).join(', ')}.`);

  const centre = ['d4', 'e4', 'd5', 'e5'].map((name) => {
    const sq = (name.charCodeAt(0) - 97) + (Number(name[1]) - 1) * 8;
    const occupant = after.board.get(sq);
    const w = after.board.attackers(sq, 'white').size();
    const b = after.board.attackers(sq, 'black').size();
    return `${name} ${occupant ? `(${cap(occupant.color)} ${occupant.role})` : '(empty)'} is controlled ${w} times by White and ${b} by Black`;
  });
  lines.push(`The centre after the move: ${centre.join('; ')}.`);
  return lines.join('\n');
}
