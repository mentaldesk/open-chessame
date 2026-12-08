import { type Step, courseMoves, findMove, numbered } from './line.ts';
import { type Tree, type TreeMove, isError } from './types.ts';

export type Question =
  | { kind: 'recall'; step: Step }
  | { kind: 'why'; step: Step }
  | { kind: 'skip'; step: Step; error: TreeMove; punish: TreeMove };

const WHY_LIMIT = 3;

export const epdOf = (fen: string) => fen.split(' ').slice(0, 4).join(' ');

export const label = (ply: number, san: string) => `${Math.ceil(ply / 2)}${ply % 2 === 1 ? '.' : '...'} ${san}`;

/** The learner's own course moves along a line, past the opening's defining moves when there are any. */
export function drillSteps(tree: Tree, steps: Step[]): Step[] {
  const mine = steps.filter((s) => s.move.card);
  const defined = tree.positions[tree.start]?.path.length ?? 0;
  const past = mine.filter((s) => s.move.ply > defined);
  return past.length ? past : mine;
}

/** The most played known mistake the learner has seen in Learn and could make instead of this move, with the move that punishes it. */
export function skipFor(tree: Tree, step: Step): { error: TreeMove; punish: TreeMove } | undefined {
  const errors = (tree.moves[step.from] ?? []).filter((m) => isError(m.kind) && m.mastery > 0 && m.uci !== step.move.uci)
    .sort((a, b) => (b.share ?? -1) - (a.share ?? -1));
  for (const error of errors) {
    const punish = tree.moves[error.to]?.find((m) => m.kind === 'punish');
    if (punish) return { error, punish };
  }
}

/** Every move to play first, then up to three why-questions that `canAsk` allows, not-yet-understood moves first, and the known mistakes to punish. */
export function drillQuestions(tree: Tree, steps: Step[], canAsk: (step: Step) => boolean = () => true): Question[] {
  const mine = drillSteps(tree, steps);
  const askable = mine.filter((s) => s.move.explanation?.quiz_question && s.move.explanation.quiz_answer && !s.move.flagged && canAsk(s));
  const why = new Set([...askable.filter((s) => s.move.mastery < 2), ...askable.filter((s) => s.move.mastery >= 2)].slice(0, WHY_LIMIT));
  const rest = mine.flatMap((step): Question[] => {
    const skip = skipFor(tree, step);
    return [...(why.has(step) ? [{ kind: 'why' as const, step }] : []), ...(skip ? [{ kind: 'skip' as const, step, ...skip }] : [])];
  });
  return [...mine.map((step) => ({ kind: 'recall' as const, step })), ...rest];
}

const Side = (c: 'white' | 'black') => (c === 'white' ? 'White' : 'Black');

/** What a question asks, as it is shown and read aloud. */
export function questionText(tree: Tree, steps: Step[], question: Question): string {
  if (question.kind === 'why') return question.step.move.explanation?.quiz_question ?? '';
  if (question.kind === 'skip') {
    const opponent = tree.side === 'white' ? 'black' : 'white';
    return `${Side(tree.side)} plays ${numbered(question.error)} instead of ${numbered(question.step.move)}. You’re ${Side(opponent)} now: how do you punish it?`;
  }
  const prev = steps[steps.indexOf(question.step) - 1];
  return `${prev ? `After ${numbered(prev.move)}, play` : 'Play'} ${Side(tree.side)}’s move.`;
}

export type Grasp = 'solid' | 'unsure' | 'missed';

export function graspOf(answers: { recall?: boolean; why?: boolean; skip?: boolean }): Grasp {
  if (answers.recall === false) return 'missed';
  return answers.why === false || answers.skip === false ? 'unsure' : 'solid';
}

export interface ReachNote {
  text: string;
  /** A move-order problem, rather than news that the line is back on the course. */
  flag: boolean;
}

/** What to say about a move played on the way to a position; `line` is the course's own way there, whose mistakes aren't flagged. */
export function reachNote(tree: Tree, starts: Record<string, string>, line: Set<string>, from: string, uci: string, san: string, ply: number, to: string): ReachNote | undefined {
  const named = label(ply, san);
  if (!tree.positions[from]) return tree.positions[to] ? { text: `${named} brings the game back onto the course.`, flag: false } : undefined;
  const move = findMove(tree, from, uci);
  if (move) return isError(move.kind) && !line.has(to) ? { text: `${named} is a ${move.kind} the course warns about.${move.explanation?.punish ? ` ${move.explanation.punish}` : ''}`, flag: true } : undefined;
  if (tree.positions[to]) return undefined;
  const plays = courseMoves(tree, from).map((m) => label(m.ply, m.san));
  const opening = starts[to];
  return {
    text: `${named} leaves the course${opening ? ` for the ${opening}` : ''}.${plays.length ? ` Here the course plays ${plays.join(' or ')}.` : ''}`,
    flag: true,
  };
}
