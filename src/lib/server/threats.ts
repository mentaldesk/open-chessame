import type { DatabaseSync } from 'node:sqlite';
import { parseSquare } from '../squares.ts';
import { type Chess, fen, flipTurn, lineSteps, positionsAlong } from './chess.ts';
import { cached, cachedValue } from './db.ts';
import { type EngineLine, sharedEngine } from './engine.ts';
import { materialPoints } from './facts.ts';
import { threatWin } from './punish.ts';

const THREAT_DEPTH = 10;

export interface Threat {
  pos: Chess;
  line: EngineLine;
}

/** Whether the evaluation puts the side to move a pawn ahead of the material now, since a line can stop mid-exchange. */
export const evalAgrees = (pos: Chess, line: EngineLine) => (pos.turn === 'white' ? 1 : -1) * (line.cp - materialPoints(pos) * 100) >= 100;

export const threatened = (threat: Threat) => (evalAgrees(threat.pos, threat.line) ? threatWin(threat.pos, threat.line.pv) : undefined);

/** The position with the other side to move, as if the side to move had passed. */
function passed(pos: Chess): Chess | undefined {
  const flipped = pos.isCheck() ? undefined : flipTurn(pos);
  return flipped && !flipped.isEnd() ? flipped : undefined;
}

const key = (flipped: Chess) => `sf:${THREAT_DEPTH}:${fen(flipped)}:`;

/** The opponent's best line if they could move now, which is what they threaten. */
export async function threatLine(db: DatabaseSync, pos: Chess): Promise<Threat | undefined> {
  const flipped = passed(pos);
  if (!flipped) return;
  const [line] = await cached(db, key(flipped), () => sharedEngine().analyse(fen(flipped), THREAT_DEPTH));
  return line ? { pos: flipped, line } : undefined;
}

const worth = (pawns: number) => (pawns === 1 ? "a pawn's" : `${pawns} pawns'`);

/** "if Black did nothing, White would win material with bxc3, taking the bishop on c3 (3 pawns' worth)", from a line `threatLine` found. */
export function threatNote(db: DatabaseSync, pos: Chess): string {
  const flipped = passed(pos);
  const [line] = (flipped && cachedValue<EngineLine[]>(db, key(flipped))) || [];
  const win = line && threatened({ pos: flipped!, line });
  if (!win) return '';
  const moves = line.pv.slice(0, win.move);
  const taken = positionsAlong(flipped!, moves).at(-2)!.board.get(parseSquare(moves.at(-1)!.slice(2, 4))!);
  const sans = lineSteps(flipped!, moves).map((s) => s.san).join(' ');
  const side = (c: string) => (c === 'white' ? 'White' : 'Black');
  return `if ${side(pos.turn)} did nothing, ${side(flipped!.turn)} would win material with ${sans}` +
    `${taken ? `, taking the ${taken.role} on ${moves.at(-1)!.slice(2, 4)}` : ''} (${worth(win.gain)} worth)`;
}
