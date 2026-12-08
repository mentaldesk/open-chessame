import type { Color, Role } from '../squares.ts';
import { type Chess, fen, fromFen, lineToSan, moveFromUci, play, positionsAlong } from './chess.ts';
import { materialPoints } from './facts.ts';
import { punishLine } from './punish.ts';

export interface Line {
  /** Centipawns from White's point of view. */
  cp: number;
  pv: string[];
}

export interface Verdict {
  kind: 'mate' | 'material' | 'missed' | 'positional';
  summary: string;
  /** What was lost or missed, such as "a knight for a pawn"; absent for a mate or a positional slip. */
  cost?: string;
  /** The opponent's line after the move, cut where the damage is done. */
  punish: string[];
  /** The engine's line from the position before the move. */
  better: string[];
}

const ROLES: Role[] = ['queen', 'rook', 'bishop', 'knight', 'pawn'];
const MATE = 9000;
const BETTER_PLIES = 8;

/** What each side has lost by the end, with like-for-like trades left out: "a knight", "2 pawns". */
function exchange(from: Chess, to: Chess, mover: Color): { lost: string; won: string } {
  const gone = (color: Color, role: Role) => from.board[color].intersect(from.board[role]).size() - to.board[color].intersect(to.board[role]).size();
  const words = (color: Color) => {
    const other: Color = color === 'white' ? 'black' : 'white';
    const parts = ROLES.map((role) => [role, gone(color, role) - Math.max(0, gone(other, role))] as const)
      .filter(([, n]) => n > 0)
      .map(([role, n]) => (n === 1 ? `a ${role}` : `${n} ${role}s`));
    return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : (parts[0] ?? '');
  };
  return { lost: words(mover), won: words(mover === 'white' ? 'black' : 'white') };
}

/** The longest stretch of a line, up to a limit, that does not stop in the middle of an exchange. */
function settled(start: Chess, pv: string[]): string[] {
  const material = positionsAlong(start, pv.slice(0, BETTER_PLIES + 2)).map(materialPoints);
  for (let i = Math.min(pv.length, BETTER_PLIES); i > 1; i--) {
    if ([i + 1, i + 2].every((j) => j >= material.length || material[j] === material[i])) return pv.slice(0, i);
  }
  return pv.slice(0, 1);
}

/** `before` without the piece both moves take back, so neither is said to win it. */
function withoutRecapture(before: Chess, uci: string, best: string | undefined): Chess {
  const to = moveFromUci(before, uci).to;
  const taken = before.board.get(to);
  if (!best || !taken || taken.color === before.turn || moveFromUci(before, best).to !== to) return before;
  const pos = fromFen(fen(before));
  pos.board.take(to);
  const sign = before.turn === 'white' ? 1 : -1;
  return sign * materialPoints(pos) <= 0 ? pos : before;
}

const pawns = (cp: number) => (Math.abs(cp) >= MATE ? 'a forced mate' : (cp > 0 ? '+' : '') + (cp / 100).toFixed(1));

/** What a move cost, from the engine's line after it and the engine's line instead of it. */
export function verdict(before: Chess, uci: string, reply: Line, best: Line): Verdict {
  const mover = before.turn;
  const sign = mover === 'white' ? 1 : -1;
  const played = play(before, moveFromUci(before, uci));
  const punish = reply.pv.slice(0, punishLine(played.after, reply.pv).plies);
  const better = settled(before, best.pv);
  const end = positionsAlong(played.after, punish).at(-1)!;
  const bestEnd = positionsAlong(before, better).at(-1)!;
  const behind = sign * (materialPoints(bestEnd) - materialPoints(end));
  const start = withoutRecapture(before, uci, best.pv[0]);
  const { lost, won } = exchange(start, end, mover);
  const { lost: bestLost, won: bestWon } = exchange(start, bestEnd, mover);
  const reply1 = lineToSan(played.after, reply.pv, 1);
  const best1 = lineToSan(before, best.pv, 1);
  const instead = `Better was ${best1}, which ${bestWon && sign * (materialPoints(bestEnd) - materialPoints(start)) >= 1 ? `wins ${bestWon}${bestLost ? ` for ${bestLost}` : ''}` : 'keeps the material as it is'}.`;

  if (sign * reply.cp <= -MATE && sign * best.cp > -MATE) {
    return { kind: 'mate', punish: reply.pv.slice(0, 10), better, summary: `${played.san} allows a forced checkmate, starting ${reply1}. Better was ${best1}.` };
  }
  if (behind >= 1 && lost && sign * (materialPoints(start) - materialPoints(end)) >= 1) {
    const how = punish.length <= 1 ? `${reply1} takes it at once.` : `It goes by force, starting ${reply1}.`;
    const cost = `${lost}${won ? ` for ${won}` : ''}`;
    return { kind: 'material', punish, better, cost, summary: `${played.san} loses ${cost}. ${how} ${instead}` };
  }
  if (sign * best.cp >= MATE && sign * reply.cp < MATE) {
    return { kind: 'missed', punish, better: best.pv.slice(0, 10), summary: `${played.san} misses a forced checkmate, starting ${best1}.` };
  }
  if (behind >= 1 && bestWon) {
    const cost = `${bestWon}${bestLost ? ` for ${bestLost}` : ''}`;
    return { kind: 'missed', punish, better, cost, summary: `${played.san} misses the chance to win ${cost}, starting ${best1}.` };
  }
  const who = mover === 'white' ? 'White' : 'Black';
  return {
    kind: 'positional', punish, better,
    summary: `${played.san} does not lose material; it gives ${who} a worse position. The engine's evaluation goes from ${pawns(best.cp)} to ${pawns(reply.cp)} (+ favours White). Better was ${best1}.`,
  };
}
