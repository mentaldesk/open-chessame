import { type TreeMove, isError } from './types.ts';

type Moves = Record<string, Pick<TreeMove, 'uci' | 'to' | 'kind' | 'level' | 'share'>[]>;

export interface Target {
  from: string;
  uci: string;
}

/** The course's moves at `at` within a guardian's levels. */
export const within = <M extends { level: number }>(moves: Record<string, M[]>, at: string, maxLevel: number): M[] =>
  (moves[at] ?? []).filter((m) => m.level <= maxLevel);

function parentsOf(moves: Moves, maxLevel: number): Map<string, string[]> {
  const parents = new Map<string, string[]>();
  for (const [from, ms] of Object.entries(moves)) {
    for (const m of ms) if (m.level <= maxLevel) parents.set(m.to, [...(parents.get(m.to) ?? []), from]);
  }
  return parents;
}

function ancestors(parents: Map<string, string[]>, targets: Target[]): Set<string> {
  const out = new Set(targets.map((t) => t.from));
  const queue = [...out];
  while (queue.length) {
    for (const p of parents.get(queue.pop()!) ?? []) if (!out.has(p)) out.add(p), queue.push(p);
  }
  return out;
}

/** The positions from which one of the targets can still be reached through the guardian's levels. */
export const reaching = (moves: Moves, targets: Target[], maxLevel: number) => ancestors(parentsOf(moves, maxLevel), targets);

/** One of the mistakes still within reach of `at`, at random. */
export function pickTarget(moves: Moves, targets: Target[], at: string, maxLevel: number, roll = Math.random()): Target | undefined {
  const parents = parentsOf(moves, maxLevel);
  const within = targets.filter((t) => ancestors(parents, [t]).has(at));
  return within[Math.floor(roll * within.length)];
}

function weighted<M extends { share: number | null }>(options: M[], roll: number): M | undefined {
  const total = options.reduce((sum, m) => sum + (m.share ?? 0.05), 0);
  let left = roll * total;
  for (const m of options) if ((left -= m.share ?? 0.05) <= 0) return m;
  return options[0];
}

/** A guardian's reply: its mistake once it's here, otherwise a step towards one, otherwise a reply as club players choose it. */
export function guardianMove<M extends Moves[string][number]>(
  moves: Record<string, M[]>, at: string, targets: Target[], toward: Set<string>, maxLevel: number, roll = Math.random(),
): M | undefined {
  const options = within(moves, at, maxLevel);
  const mistakes = options.filter((m) => targets.some((t) => t.from === at && t.uci === m.uci));
  if (mistakes.length) return mistakes[Math.floor(roll * mistakes.length)];
  const closer = options.filter((m) => !isError(m.kind) && toward.has(m.to));
  return weighted(closer.length ? closer : options, roll);
}
