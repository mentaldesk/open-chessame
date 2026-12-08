import type { DatabaseSync } from 'node:sqlite';
import { type Chess, fromFen, legalSans, lineToSan, moveFromSan, moveFromUci, pieceList, play, positionsAlong, startPosition } from './chess.ts';
import type { MoveRow, PositionRow } from './db.ts';
import { boardFacts, capturesAlong, materialBalance, materialPoints, moveEffects, quietFacts } from './facts.ts';
import { punishLine } from './punish.ts';
import { bestLine, exchangeLine, finishedLine, settle, settleBest, settledBalance } from './settle.ts';
import { threatLine, threatNote } from './threats.ts';
import type { Opening } from './openings.ts';
import { isError } from '../types.ts';

export const KIND_NOTE: Record<string, string> = {
  trunk: 'one of the moves that define the opening',
  main: 'the main continuation',
  variant: 'a playable alternative',
  mistake: 'a mistake the course teaches how to punish',
  blunder: 'a serious mistake the course teaches how to punish',
  punish: 'part of the punishment of a mistake',
};

const pawns = (cp: number) => (cp >= 0 ? '+' : '') + (cp / 100).toFixed(2);

/** The engine moves after the move whose effects the facts spell out. */
const EFFECT_PLIES = 4;

/** The best move's line through the material it wins, when that ends ahead of the move's own line and the own line loses nothing. */
function missedWin(db: DatabaseSync, before: Chess, after: Chess, pv: string[], best: string[]) {
  const sign = before.turn === 'white' ? 1 : -1;
  const own = positionsAlong(after, finishedLine(db, after, pv)).at(-1)!;
  const cut = best.slice(0, punishLine(before, best).plies);
  const line = [...cut, ...exchangeLine(positionsAlong(before, cut).at(-1)!, best.slice(cut.length))];
  const end = positionsAlong(before, line).at(-1)!;
  const more = sign * (materialPoints(end) - materialPoints(own));
  return sign * (materialPoints(own) - materialPoints(before)) > -1 && more >= 1 ? { line, end, more } : undefined;
}

export interface MoveFacts {
  facts: string;
  /** Positions the facts describe, for the mechanical check. */
  known: Chess[];
  /** Moves quoted in the facts, which an explanation may therefore mention. */
  givenSans: string[];
  before: Chess;
  after: Chess;
}

/** Run before `buildMoveFacts`, which needs the captures the line stops short of and, for a mistake, the best move's line. */
export async function settleMove(db: DatabaseSync, move: MoveRow): Promise<void> {
  const row = db.prepare('SELECT fen FROM positions WHERE opening = ? AND epd = ?').get(move.opening, move.from_epd) as { fen: string };
  const before = fromFen(row.fen);
  const line = [move.uci, ...(JSON.parse(move.pv) as string[])];
  await settle(db, positionsAlong(before, line).at(-1)!);
  for (const pos of positionsAlong(before, line.slice(0, EFFECT_PLIES + 1)).slice(1)) await threatLine(db, pos);
  if (isError(move.kind)) await settleBest(db, before, play(before, moveFromSan(before, move.best_san)).uci);
}

/** Everything computed about one move, as text for a model to explain from. */
export function buildMoveFacts(db: DatabaseSync, opening: Opening, move: MoveRow): MoveFacts {
  const getPosition = (epd: string) =>
    db.prepare('SELECT * FROM positions WHERE opening = ? AND epd = ?').get(opening.id, epd) as unknown as PositionRow;
  const movesFrom = (epd: string) =>
    db.prepare("SELECT * FROM moves WHERE opening = ? AND from_epd = ? AND kind <> 'punish' ORDER BY kind, share DESC")
      .all(opening.id, epd) as unknown as MoveRow[];

  const before = fromFen(getPosition(move.from_epd).fen);
  const after = play(before, moveFromUci(before, move.uci)).after;
  const pv: string[] = JSON.parse(move.pv);
  const path: string[] = JSON.parse(getPosition(move.from_epd).path);
  const siblings = movesFrom(move.from_epd).filter((m) => m.uci !== move.uci);
  const replies = movesFrom(move.to_epd);
  const captures = capturesAlong(after, pv);
  const effects = moveEffects(before, [move.uci, ...pv.slice(0, EFFECT_PLIES)], (pos) => threatNote(db, pos));
  const end = positionsAlong(after, pv).at(-1)!;
  const reached = getPosition(move.to_epd).name;
  const best = isError(move.kind) ? bestLine(db, before) : undefined;
  const missed = best && missedWin(db, before, after, pv, best);
  const describe = (m: MoveRow) => {
    const name = getPosition(m.to_epd).name;
    const share = m.share === null ? '' : `, played in ${Math.round(m.share * 100)}% of club games`;
    return `${m.san} (${KIND_NOTE[m.kind]}${name ? `, "${name}"` : ''}${share})`;
  };

  const facts = [
    `Course: ${opening.name}${reached ? `. This move reaches: ${reached}` : ''}`,
    `Line so far: ${lineToSan(startPosition(), path) || '(starting position)'}`,
    `Pieces before the move: ${pieceList(before)}`,
    `The move: ${lineToSan(before, [move.uci])} by ${before.turn === 'white' ? 'White' : 'Black'}. In the course it is ${KIND_NOTE[move.kind]}.`,
    missed ? `Instead, the best move ${move.best_san} wins more: the engine continues ${lineToSan(before, missed.line)}, and then ${materialBalance(missed.end).replace(/^M/, 'm')} That is ${missed.more === 1 ? "a pawn's" : `${missed.more} pawns'`} worth more than at the end of the line after ${move.san}.` : '',
    move.share === null ? '' : `Club players choose it in ${Math.round(move.share * 100)}% of games from here.`,
    boardFacts('Before the move', before),
    `Pieces after the move: ${pieceList(after)}`,
    boardFacts('After the move', after),
    quietFacts(before, after, move.uci),
    `Engine (pawns, + favours White): best here is ${move.best_san} at ${pawns(move.best_cp)}; after ${move.san} it is ${pawns(move.eval_cp)}.`,
    `Engine's best play after the move: ${lineToSan(after, pv)}`,
    effects.length ? `What the moves attack as they are played:\n${effects.map((e) => `  - ${e}`).join('\n')}` : '',
    captures.length ? `Captures in that line:\n${captures.map((c) => `  - ${c}`).join('\n')}` : 'There are no captures in that line.',
    `At the end of that line: ${settledBalance(db, end)} Pieces then: ${pieceList(end)}`,
    siblings.length ? `Other moves the course covers from the same position: ${siblings.map(describe).join('; ')}`
      : legalSans(before).length === 1 ? 'It is the only legal move.'
      : 'The course covers no other move from this position, but other moves are legal, so this move is not forced.',
    replies.length ? `Replies the course covers: ${replies.map(describe).join('; ')}` : '',
  ].filter(Boolean).join('\n');

  return {
    facts,
    known: [before, ...positionsAlong(after, pv), ...(missed ? positionsAlong(before, missed.line).slice(1) : [])],
    givenSans: [...facts.matchAll(/\b(?:O-O-O|O-O|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8])/g)].map((m) => m[0]),
    before,
    after,
  };
}
