import type { Role } from '../squares.ts';
import { type Chess, flipTurn, hasPiece, legalSans, play } from './chess.ts';

export interface Explanation {
  idea: string;
  gives_up: string;
  opponent_view: string;
  punish: string;
  quiz_question: string;
  quiz_answer: string;
}

const ROLE: Record<string, Role> = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight' };
const bare = (san: string) => san.replace(/[+#!?]/g, '');

/**
 * Mechanical check that the text only mentions moves and pieces that exist.
 * `known` are the positions the model was shown; `given` are moves quoted in its facts.
 */
export function checkExplanation(body: Explanation, known: Chess[], given: string[]): string[] {
  return checkText(Object.values(body).join('\n'), known, given);
}

export function checkText(text: string, known: Chess[], given: string[]): string[] {
  const allowed = new Set(given.map(bare));
  for (const pos of known) {
    for (const p of [pos, flipTurn(pos)]) if (p) for (const san of legalSans(p)) allowed.add(bare(san));
  }
  const problems = new Set<string>();

  for (const [token] of text.matchAll(/\b(?:O-O-O|O-O|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8])/g)) {
    if (allowed.has(token)) continue;
    const standsThere = /^[KQRBN][a-h][1-8]$/.test(token) && known.some((p) => hasPiece(p, ROLE[token[0]], token.slice(1)));
    if (!standsThere) problems.add(`"${token}" is not a move or piece in the positions given`);
  }

  for (const [, role, square] of text.matchAll(/\b(king|queen|rook|bishop|knight|pawn)s?\s+(?:on|at)\s+([a-h][1-8])\b/gi)) {
    if (!known.some((p) => hasPiece(p, role.toLowerCase() as Role, square))) {
      problems.add(`there is no ${role.toLowerCase()} on ${square} in the positions given`);
    }
  }
  return [...problems];
}

const NAMED = String.raw`\b(?:the|White's|Black's|your|its|their|our|this|that)\s+`;
const PIECE_ON = new RegExp(String.raw`${NAMED}(king|queen|rook|bishop|knight|pawn)(s?)\s+on\s+([a-h][1-8](?:(?:,\s*|,?\s+and\s+)[a-h][1-8]\b)*)`, 'gi');
const SQUARE_PIECE = new RegExp(String.raw`${NAMED}([a-h][1-8])[- ](king|queen|rook|bishop|knight|pawn)\b(?!\s+(?:moves?|push|plan|set-?up|support|structure|break))`, 'gi');
/** Words that make the piece after them a plan or a move rather than one standing there: "preparing the bishop on g7", "takes with the knight on d4". */
const NOT_THERE = /\b(?:prepar\w*|ready|heading|heads?|aim\w*|puts?|putting|posts?|posting|plac\w*|bring\w*|fianchetto\w*|develop\w*|lands?|for|no|without|(?:tak\w*|took|\w*captur\w*|checks?|checking)\s+with)\s+$/i;

/** Pieces a sentence says stand on a square, such as "the bishop on g2" or "the e4 pawn". */
export function namedPieces(say: string): { role: Role; square: string }[] {
  const named: { role: Role; square: string }[] = [];
  for (const m of say.matchAll(PIECE_ON)) {
    if (NOT_THERE.test(say.slice(0, m.index))) continue;
    const squares = m[2] ? m[3].match(/[a-h][1-8]/gi)! : [m[3].slice(0, 2)];
    for (const square of squares) named.push({ role: m[1].toLowerCase() as Role, square: square.toLowerCase() });
  }
  for (const m of say.matchAll(SQUARE_PIECE)) {
    if (!NOT_THERE.test(say.slice(0, m.index))) named.push({ role: m[2].toLowerCase() as Role, square: m[1].toLowerCase() });
  }
  return named;
}

const MOVE_NAMED = /(?:(\d+)\.(\.\.)?\s*|(\.\.\.)\s*)?\b(O-O-O|O-O|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8]|[a-h][1-8])(?![\w-])/g;

/** Positions reached by the moves a text names: a numbered one only as the line's next move, others for either side, a bare "d4" only when numbered or right after a move. */
function playedThrough(start: Chess, text: string): Chess[] {
  const reached: Chess[] = [];
  let pos = start;
  let end = 0;
  for (const m of text.matchAll(MOVE_NAMED)) {
    const [named, number, black, dots, san] = m;
    if (!number && !dots && /^[a-h][1-8]$/.test(san) && text.slice(end, m.index).trim()) continue;
    const tries = number ? [pos].filter((p) => Number(number) === p.fullmoves && (black ? 'black' : 'white') === p.turn)
      : [pos, flipTurn(pos)].filter((p): p is Chess => !!p && (!dots || p.turn === 'black'));
    for (const p of tries) {
      const move = p.parseSan(san);
      const played = move && play(p, move);
      if (!played || played.san.includes('x') !== san.includes('x')) continue;
      pos = played.after;
      reached.push(pos);
      end = m.index + named.length;
      break;
    }
  }
  return reached;
}

/** Pieces a why-question or an answer names on a square that neither the board it is asked beside nor a move named before it shows. */
export function quizAheadOfBoard(before: Chess, after: Chess, question: string, answer: string): string[] {
  const asked = [before, after, ...playedThrough(after, question)];
  const answered = [...asked, ...playedThrough(asked.at(-1)!, answer)];
  const missing = (text: string, shown: Chess[]) => namedPieces(text).filter(({ role, square }) => !shown.some((p) => hasPiece(p, role, square)));
  return [...missing(question, asked).map((p) => ({ ...p, where: 'question' })), ...missing(answer, answered).map((p) => ({ ...p, where: 'answer' }))]
    .map(({ role, square, where }) => `the ${where} names a ${role} on ${square}, which the board beside the question doesn't show and no move named before it puts there. ` +
      'The question must name, in notation, every move that leads to the position it is about.');
}
