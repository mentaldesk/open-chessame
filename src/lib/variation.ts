import type { Step } from './line.ts';
import type { Tree, TreeMove } from './types.ts';

const unseen = (move: TreeMove) => move.mastery === 0 && move.kind !== 'punish';

/** A name from the Lichess openings table in the British spelling the rest of the app uses. */
export const british = (name: string) => name.replace(/\bDefense\b/g, 'Defence').replace(/\bCenter\b/g, 'Centre');

/** The name of the last named position on the line. */
export const nameOf = (tree: Tree, steps: Step[]) =>
  [...steps].reverse().map((s) => tree.positions[s.move.to].name).find(Boolean) ?? tree.opening.name;

/** The most specific part of an opening name, e.g. "Four Knights Variation, Fianchetto Line"; null for a bare family name. */
export function variationName(name: string): string | null {
  const i = name.indexOf(': ');
  return i < 0 ? null : name.slice(i + 2).split(', ').slice(-2).join(', ');
}

/** The unseen move closest to the line: below its deepest fork first, the lowest level first. Undefined once every move is seen. */
export function nextUnseen(tree: Tree, steps: Step[]): TreeMove | undefined {
  for (const fork of [tree.root, ...steps.map((s) => s.move.to)].reverse()) {
    let best: TreeMove | undefined;
    const visited = new Set<string>();
    const walk = (at: string) => {
      if (visited.has(at)) return;
      visited.add(at);
      for (const move of tree.moves[at] ?? []) {
        if (unseen(move) && (!best || move.level < best.level)) best = move;
        walk(move.to);
      }
    };
    walk(fork);
    if (best) return best;
  }
}
