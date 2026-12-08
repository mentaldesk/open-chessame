import type { DatabaseSync } from 'node:sqlite';
import type { PlayedNode, Tally } from '../types.ts';
import { epd, moveFromSan, play, startPosition } from './chess.ts';
import { ensureGamesSchema } from './games.ts';
import { positionName } from './names.ts';
import { OPENINGS, openingStarts } from './openings.ts';

type Side = 'white' | 'black';

export interface Played {
  trees: Record<Side, PlayedNode[]>;
  byOpening: Record<string, Record<Side, Tally>>;
}

const count = (t: Tally, result: string) => {
  t.games++;
  if (result === 'win') t.wins++;
  if (result === 'draw') t.draws++;
};

/** Finished games arranged by their first moves, and counted against each opening whose course they entered by any move order. */
export function played(db: DatabaseSync, depth = 8): Played {
  ensureGamesSchema(db);
  const games = db.prepare(`SELECT id, color, result, moves FROM games WHERE moves <> '' AND result IN ('win', 'loss', 'draw')`)
    .all() as unknown as { id: string; color: Side; result: string; moves: string }[];
  const trees: Played['trees'] = { white: [], black: [] };
  const byOpening: Played['byOpening'] = {};
  const starts = openingStarts();
  const within = new Map<string, string[]>();
  for (const opening of OPENINGS) {
    const rows = db.prepare('SELECT epd FROM positions WHERE opening = ? AND json_array_length(path) >= ?').all(opening.id, opening.trunk.length) as { epd: string }[];
    for (const { epd: key } of rows) within.set(key, [...(within.get(key) ?? []), opening.id]);
  }

  for (const game of games) {
    let level = trees[game.color];
    let pos = startPosition();
    let name: string | undefined;
    const reached = new Set<string>();
    for (const [i, san] of game.moves.split(' ').slice(0, 40).entries()) {
      pos = play(pos, moveFromSan(pos, san)).after;
      const key = epd(pos);
      const opening = starts.get(key);
      for (const id of within.get(key) ?? []) {
        if (reached.has(id)) continue;
        reached.add(id);
        byOpening[id] ??= { white: { games: 0, wins: 0, draws: 0 }, black: { games: 0, wins: 0, draws: 0 } };
        count(byOpening[id][game.color], game.result);
      }
      if (i >= depth) continue;
      name = positionName(key) ?? name;
      let node = level.find((n) => n.san === san);
      if (!node) {
        node = { san, games: 0, wins: 0, draws: 0, ids: [], name, children: [] };
        if (opening) node.course = { id: opening.id, name: opening.name };
        level.push(node);
      }
      count(node, game.result);
      node.ids.push(game.id);
      level = node.children;
    }
  }
  const sort = (nodes: PlayedNode[]) => {
    nodes.sort((a, b) => b.games - a.games);
    for (const n of nodes) sort(n.children);
  };
  sort(trees.white);
  sort(trees.black);
  return { trees, byOpening };
}
