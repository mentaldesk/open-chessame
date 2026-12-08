import { parseSquare } from '../squares.ts';
import { type Chess, positionsAlong } from './chess.ts';
import { VALUE, materialPoints } from './facts.ts';
import { exchangeLine } from './settle.ts';

const MAX_PLIES = 10;
const QUIET_PLIES = 6;

/**
 * How much of the engine's line after a bad move is worth showing: up to the point where
 * the side punishing it has won material and the next two moves do not change the count.
 */
export function punishLine(afterError: Chess, pv: string[]): { plies: number; gain: number } {
  const sign = afterError.turn === 'white' ? 1 : -1;
  const line = positionsAlong(afterError, pv.slice(0, MAX_PLIES + 2));
  const gain = line.map((pos) => sign * (materialPoints(pos) - materialPoints(afterError)));
  const last = Math.min(line.length - 1, MAX_PLIES);
  for (let i = 1; i <= last; i++) {
    const settled = [i + 1, i + 2].every((j) => j >= gain.length || gain[j] === gain[i]);
    if (gain[i] >= 1 && settled) return { plies: i, gain: gain[i] };
  }
  return gain[last] >= 1 ? { plies: last, gain: gain[last] } : { plies: Math.min(last, QUIET_PLIES), gain: 0 };
}

/**
 * What a threat wins along `pv`: the material punishLine counts, won at `move` by the first capture that
 * reaches it through checks and captures and takes a piece worth more than its own or undefended.
 */
export function threatWin(start: Chess, pv: string[]): { plies: number; gain: number; move: number } | undefined {
  const { plies, gain } = punishLine(start, pv);
  if (gain < 1) return;
  const sign = start.turn === 'white' ? 1 : -1;
  const positions = positionsAlong(start, pv.slice(0, plies));
  const won = positions.map((pos) => sign * (materialPoints(pos) - materialPoints(start)));
  const takesPiece = (i: number) => {
    const [from, to] = [pv[i - 1].slice(0, 2), pv[i - 1].slice(2, 4)].map((sq) => parseSquare(sq)!);
    const taken = positions[i - 1].board.get(to);
    return !taken || VALUE[positions[i - 1].board.get(from)!.role] < VALUE[taken.role] || positions[i].board.attackers(to, taken.color).isEmpty();
  };
  for (let i = 1; i <= plies; i += 2) {
    if (won[i] >= gain && won[i - 1] < gain && takesPiece(i)) return { plies, gain, move: i };
    if (!positions[i].isCheck() && won[i] === won[i - 1]) return;
  }
}

/**
 * Pawns of material the mover ends up behind by choosing `line` over `best`, both engine
 * lines from the same position. Comparing the two keeps a gambit pawn won back from counting, and
 * each is counted once the captures under way where it is cut have finished.
 */
export function materialLost(before: Chess, best: string[], line: string[]): number {
  const plies = Math.min(best.length, line.length, MAX_PLIES);
  const sign = before.turn === 'white' ? 1 : -1;
  const end = (pv: string[]) => {
    const cut = positionsAlong(before, pv.slice(0, plies)).at(-1)!;
    return materialPoints(positionsAlong(cut, exchangeLine(cut, pv.slice(plies))).at(-1)!);
  };
  return sign * (end(best) - end(line)) + 0;
}
