import type { Beat, BeatLine } from '../types.ts';
import type { RawBeat } from './beats.ts';
import { type Chess, hasPiece, positionsAlong } from './chess.ts';
import { callClaude, factChecks } from './claude.ts';
import { namedPieces } from './verify.ts';

const CRITIC = `You are a strict fact-checker for a chess coach's spoken explanations. You get computed facts about one move and what the coach says about it, sentence by sentence.
List every sentence that the facts contradict or do not support: wrong claims about which piece attacks or defends what, about material, about where pieces stand, about lines and diagonals that do not exist, about what a move threatens, or about what usually happens next.
Check each concrete claim by tracing the squares in the piece lists and the lines. Do not comment on style, and do not object to general chess principles stated as principles.
For each problem give the sentence, what is wrong, and how serious it is: "wrong" if a learner would be taught something false about this position, "loose" if it is imprecise or unsupported but not misleading. If everything is sound, return an empty list.`;

const SCHEMA = {
  type: 'object',
  properties: {
    problems: {
      type: 'array',
      items: {
        type: 'object',
        properties: { sentence: { type: 'string' }, issue: { type: 'string' }, severity: { type: 'string', enum: ['wrong', 'loose'] } },
        required: ['sentence', 'issue', 'severity'],
        additionalProperties: false,
      },
    },
  },
  required: ['problems'],
  additionalProperties: false,
};

export interface Problem {
  sentence: string;
  issue: string;
  severity: 'wrong' | 'loose';
}

/** Rules both beat writers share, aimed at the mistakes a sample of their output showed most. */
export const WORDING_RULES = `Words with a precise meaning, use them only when the facts show it:
- "pin": only when the piece cannot move without exposing a more valuable piece or the king directly behind it on the same line. A piece that is merely attacked is not pinned.
- "loose", "hanging", "undefended": only for a piece the facts list as undefended. A defended piece that is attacked by something cheaper is "attacked", not loose.
- "fork": only when one piece attacks two or more pieces at once.
- "wins", "a pawn up", "a piece down": only as the material count at the end of the line says.
- "usually", "most often": only for the reply with the highest percentage. Otherwise say it is the engine's choice.`;

export async function criticise(facts: string, says: string[], model = 'opus'): Promise<Problem[]> {
  if (!factChecks()) return [];
  const prompt = `FACTS\n${facts}\n\nWHAT THE COACH SAYS\n${says.map((s, i) => `${i + 1}. ${s}`).join('\n')}`;
  return (await callClaude<{ problems: Problem[] }>(model, CRITIC, prompt, SCHEMA)).problems;
}

export interface Board {
  before: Chess;
  lines: Record<BeatLine, string[]>;
}

/** Sentences that name a piece on a square the board has not shown by the time they are said, such as "the bishop on g2" while it is still on f1. */
export function aheadOfBoard({ before, lines }: Board, beats: Beat[]): Problem[] {
  const along = { played: positionsAlong(before, lines.played), better: positionsAlong(before, lines.better) };
  const reached = { played: 0, better: 0 };
  const problems: Problem[] = [];
  for (const beat of beats) {
    if (beat.step >= lines[beat.line].length) {
      problems.push({ sentence: beat.say, issue: `the board cannot show this: line "${beat.line}" has only ${lines[beat.line].length} moves`, severity: 'wrong' });
      continue;
    }
    reached[beat.line] = Math.max(reached[beat.line], beat.step + 1);
    const shown = [...along.played.slice(0, reached.played + 1), ...along.better.slice(0, reached.better + 1)];
    for (const { role, square } of namedPieces(beat.say)) {
      if (shown.some((pos) => hasPiece(pos, role, square))) continue;
      problems.push({ sentence: beat.say, issue: `the board has not shown a ${role} on ${square} when this is said. Make upto the move that puts it there, or leave it out`, severity: 'wrong' });
    }
  }
  return problems;
}

/**
 * Checks beats against the board and the facts and has them rewritten, up to twice, while a sentence is wrong.
 * Returns the last version with whatever is still wrong.
 */
export async function checkedBeats(facts: string, board: Board, first: Beat[], rewrite: (feedback: string) => Promise<RawBeat[]>, resolve: (raw: RawBeat[]) => Beat[], rewrites = 2): Promise<{ beats: Beat[]; problems: Problem[] }> {
  let beats = first;
  for (let attempt = 0; ; attempt++) {
    const wrong = [...aheadOfBoard(board, beats), ...(await criticise(facts, beats.map((b) => b.say))).filter((p) => p.severity === 'wrong')];
    if (!wrong.length || attempt >= rewrites) return { beats, problems: wrong };
    const feedback = `Your previous beats were checked against the facts and these sentences are wrong:\n${wrong.map((p) => `- "${p.sentence}": ${p.issue}`).join('\n')}\n` +
      `Previous beats: ${JSON.stringify(beats.map((b) => b.say))}\nWrite the beats again so every sentence matches the facts. Drop any claim you cannot support.`;
    const next = resolve(await rewrite(feedback));
    if (next.length) beats = next;
  }
}
