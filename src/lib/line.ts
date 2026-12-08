import { type Tree, type TreeMove, isError } from './types.ts';

export interface Step {
  from: string;
  move: TreeMove;
}

export const findMove = (tree: Tree, epd: string, uci: string) =>
  tree.moves[epd]?.find((m) => m.uci === uci || m.uci.slice(0, 4) === uci);

/** The course's moves along `path` from the starting position, as far as the course has them. */
export function stepsAlong(tree: Tree, path: string[]): Step[] {
  const steps: Step[] = [];
  let at = tree.root;
  for (const uci of path) {
    const move = findMove(tree, at, uci);
    if (!move) break;
    steps.push({ from: at, move });
    at = move.to;
  }
  return steps;
}

/** The moves from the starting position that reach a position in the tree. */
export const stepsTo = (tree: Tree, epd: string): Step[] => stepsAlong(tree, tree.positions[epd]?.path ?? []);

/** A line given as UCI moves joined by commas, if the course has every one of them. */
export function lineFrom(tree: Tree, param: string | null): Step[] | undefined {
  const path = param?.split(',') ?? [];
  const steps = stepsAlong(tree, path);
  return path.length && steps.length === path.length ? steps : undefined;
}

export function lineText(steps: Step[]): string {
  return steps.map((s) => (s.move.ply % 2 === 1 ? `${(s.move.ply + 1) / 2}. ` : '') + s.move.san).join(' ');
}

export function numbered(move: TreeMove): string {
  return `${Math.ceil(move.ply / 2)}${move.ply % 2 === 1 ? '.' : '...'} ${move.san}`;
}

export const endOf = (tree: Tree, steps: Step[]) => (steps.length ? steps[steps.length - 1].move.to : tree.root);

/** A move Learn's play-back leaves to the learner: one of their cards, or a later move of a punishment they're carrying out. */
export const playedByLearner = (tree: Tree, step: Step) => step.move.card || (step.move.kind === 'punish' && step.move.by === tree.side);

/** Learn's rating for each card in a played-back line. A miss later in a punishment counts against its first move. */
export function learnRatings(tree: Tree, steps: Step[], missed: Record<number, boolean>): { step: Step; rating: 1 | 3 }[] {
  const out: { step: Step; rating: 1 | 3 }[] = [];
  for (const [i, step] of steps.entries()) {
    if (step.move.card) out.push({ step, rating: missed[i] ? 1 : 3 });
    else if (missed[i] && playedByLearner(tree, step) && out.length) out[out.length - 1].rating = 1;
  }
  return out;
}

/** Every line from the root to a leaf, using only moves up to `maxLevel`. Main moves come first. */
export function linesUpTo(tree: Tree, maxLevel: number): Step[][] {
  const lines: Step[][] = [];
  const walk = (at: string, steps: Step[], seen: Set<string>) => {
    const next = (tree.moves[at] ?? []).filter((m) => m.level <= maxLevel && !seen.has(m.to));
    if (!next.length) return void (steps.length && lines.push(steps));
    for (const move of next) walk(move.to, [...steps, { from: at, move }], new Set(seen).add(move.to));
  };
  walk(tree.root, [], new Set([tree.root]));
  return lines;
}

/** The lowest-level line that continues from `epd` with a sound move. */
export function lineThrough(tree: Tree, epd: string): { level: number; steps: Step[] } | undefined {
  if (!tree.positions[epd]) return undefined;
  for (let level = 1; level <= tree.levels; level++) {
    const steps = linesUpTo(tree, level).find((line) => line.some((s) => s.from === epd && !isError(s.move.kind)));
    if (steps) return { level, steps };
  }
  return undefined;
}

/** The learner's own moves in a Spar game that began at `start`. */
export const sparredMoves = (tree: Tree, steps: Step[], start: string) =>
  steps.filter((s) => tree.positions[s.from].turn === tree.side && s.move.ply > tree.positions[start].path.length);

/** Every move the course plays from a position, most played first. */
export const courseMoves = (tree: Tree, epd: string) =>
  (tree.moves[epd] ?? []).filter((m) => !isError(m.kind)).sort((a, b) => (b.share ?? -1) - (a.share ?? -1));

/** The course's most played moves after `uci` is played from `epd`, up to `plies` of them. */
export function courseLine(tree: Tree, epd: string, uci: string, plies = 4): string[] {
  const line: string[] = [];
  let at = findMove(tree, epd, uci)?.to;
  while (at && line.length < plies) {
    const next = courseMoves(tree, at)[0];
    if (!next) break;
    line.push(next.uci);
    at = next.to;
  }
  return line;
}

/** The most specific opening name the line has reached since the course's defining moves. */
export const nameOf = (tree: Tree, steps: Step[]) =>
  steps.filter((s) => s.move.ply >= tree.positions[tree.start].path.length).reverse()
    .map((s) => tree.positions[s.move.to].name).find(Boolean) ?? tree.opening.name;

/** What to say when the learner plays `san` where the course doesn't, or plays one of its known mistakes. */
export function offCourseText(tree: Tree, steps: Step[], san: string, known: boolean): string {
  const at = endOf(tree, steps);
  const moves = courseMoves(tree, at).map((m) => (m.share === null ? m.san : `${m.san} (${Math.round(m.share * 100)}%)`));
  const said = moves.length > 1 ? `usually plays ${moves.slice(0, -1).join(', ')} or ${moves.at(-1)}` : `plays ${moves[0]}`;
  const who = tree.positions[at].turn === 'white' ? 'White' : 'Black';
  return `${known ? `${san} is a known mistake.` : `${san} isn't part of the ${nameOf(tree, steps)}.`}${moves.length ? ` Here ${who} ${said}.` : ''}`;
}

export function winShare(cp: number): number {
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

export async function post<T = unknown>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error((await res.text()) || res.statusText);
  return res.json();
}
