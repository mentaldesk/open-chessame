import { attacks, parseSquare, squareFile, squareRank } from '../squares.ts';
import type { Beat, BeatLine, Shape } from '../types.ts';
import { type Chess, play, moveFromUci } from './chess.ts';

export interface RawBeat {
  say: string;
  line: BeatLine;
  upto: string;
  arrows: string[];
  squares: string[];
}

export const BEATS_SCHEMA = {
  type: 'object',
  properties: {
    beats: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          say: { type: 'string' },
          line: { type: 'string', enum: ['played', 'better'] },
          upto: { type: 'string' },
          arrows: { type: 'array', items: { type: 'string' } },
          squares: { type: 'array', items: { type: 'string' } },
        },
        required: ['say', 'line', 'upto', 'arrows', 'squares'],
        additionalProperties: false,
      },
    },
  },
  required: ['beats'],
  additionalProperties: false,
};

const bare = (san: string) => san.replace(/^\d+\.+\s*|[+#!?]/g, '').trim();

/** An arrow as the board can draw it, or nothing if no piece in `pos` goes that way. `last` is the move that led to `pos`. */
export function soundArrow(pos: Chess, last: string | undefined, arrow: string, player: 'white' | 'black'): Shape | undefined {
  const [orig, dest] = [arrow.slice(0, 2), arrow.slice(2, 4)];
  const from = parseSquare(orig);
  const to = parseSquare(dest);
  if (from === undefined || to === undefined) return;
  const moved = last && pos.board.get(parseSquare(last.slice(2, 4))!);
  if (moved && (orig + dest === last.slice(0, 4) || dest + orig === last.slice(0, 4))) {
    return { orig: last.slice(0, 2), dest: last.slice(2, 4), brush: moved.color === player ? 'green' : 'red' };
  }
  const piece = pos.board.get(from);
  if (!piece) return;
  const brush = piece.color === player ? 'green' : 'red';
  if (attacks(piece, from, pos.board.occupied).has(to)) return { orig, dest, brush };
  if (piece.role !== 'pawn' || squareFile(from) !== squareFile(to)) return;
  const ahead = (squareRank(to) - squareRank(from)) * (piece.color === 'white' ? 1 : -1);
  if (ahead > 0) return { orig, dest, brush };
}

/** Turns the beats a writer proposed into ones the board can show, dropping anything that is not true of the position. */
export function resolveBeats(before: Chess, lines: Record<BeatLine, string[]>, raw: RawBeat[], player: 'white' | 'black'): Beat[] {
  const walked = Object.fromEntries((['played', 'better'] as const).map((name) => {
    const positions = [before];
    const sans: string[] = [];
    for (const uci of lines[name]) {
      const played = play(positions.at(-1)!, moveFromUci(positions.at(-1)!, uci));
      positions.push(played.after);
      sans.push(bare(played.san));
    }
    return [name, { positions, sans }];
  })) as Record<BeatLine, { positions: Chess[]; sans: string[] }>;

  const at: Record<BeatLine, number> = { played: -1, better: -1 };
  return raw.filter((b) => b.say.trim()).map((b) => {
    const { positions, sans } = walked[b.line];
    const want = bare(b.upto);
    const numbered = /^(\d+)(\.+)/.exec(b.upto.trim());
    const matches = (san: string, i: number) => san === want &&
      (!numbered || (positions[i].fullmoves === Number(numbered[1]) && (positions[i].turn === 'white') === (numbered[2] === '.')));
    let step = want ? sans.findIndex((san, i) => i >= at[b.line] && matches(san, i)) : -1;
    if (want && step < 0) step = sans.indexOf(want);
    if (want && step < 0) step = at[b.line];
    if (b.line === 'played') step = Math.max(0, step);
    at[b.line] = step;
    const pos = positions[step + 1];
    const shapes: Shape[] = [];
    for (const arrow of b.arrows) {
      const shape = soundArrow(pos, lines[b.line][step], arrow, player);
      if (shape) shapes.push(shape);
    }
    for (const square of b.squares) if (parseSquare(square) !== undefined) shapes.push({ orig: square, brush: 'yellow' });
    return { say: b.say.trim(), line: b.line, step, shapes };
  });
}
