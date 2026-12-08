import { movesText } from '../levels.ts';
import type { MoveKind, Tally } from '../types.ts';
import { OPENINGS, openingStarts } from './openings.ts';
import { played } from './played.ts';
import { type ProgressRow, masteryOf } from './progress.ts';
import { courseMoves, movesByPosition, readiness } from './readiness.ts';
import { appDb } from './tree.ts';

export interface SideMastery {
  side: 'white' | 'black';
  total: number;
  /** Count of moves at each rung, 0 unseen to 5 proven. */
  mastery: number[];
  /** The player's own games on this side that reached the opening. */
  played?: Tally;
  /** Share of club games reaching the opening in which you can recall every move for this side, into any opening it leads to. */
  ready: number;
}

export interface AtlasNode {
  /** The moves that lead here from the parent, e.g. "2. Nf3 Nc6". */
  label: string;
  opening?: { id: string; name: string; built: boolean; moves: number; levels: number; explained: number; sides: SideMastery[] };
  children: AtlasNode[];
}

interface Row extends ProgressRow {
  opening: string;
  to_epd: string;
  ply: number;
  kind: MoveKind;
  share: number | null;
  level: number;
  learnable: number;
  explained: number;
}

interface Trie {
  sans: string[];
  depth: number;
  opening?: string;
  children: Map<string, Trie>;
}

const RECALLED = 3;

const tally = (rungs: Iterable<number>) => {
  const mastery = [0, 0, 0, 0, 0, 0];
  let total = 0;
  for (const rung of rungs) {
    mastery[rung]++;
    total++;
  }
  return { total, mastery };
};

/** Every opening arranged by the moves they share. */
export function loadAtlas(): AtlasNode[] {
  const rows = appDb().prepare(`SELECT m.opening, m.from_epd, m.to_epd, m.uci, m.ply, m.kind, m.level, m.share, (e.uci IS NOT NULL) AS explained,
      (m.kind IN ('trunk', 'main', 'variant') OR (m.kind = 'punish' AND EXISTS (SELECT 1 FROM moves b
        WHERE b.opening = m.opening AND b.to_epd = m.from_epd AND b.kind IN ('blunder', 'mistake')))) AS learnable,
      p.seen_at, p.understood_at, p.card, p.due, COALESCE(p.sparred, 0) AS sparred, COALESCE(p.proven, 0) AS proven
    FROM moves m
    LEFT JOIN explanations e ON e.from_epd = m.from_epd AND e.uci = m.uci
    LEFT JOIN mastery p ON p.from_epd = m.from_epd AND p.uci = m.uci`).all() as unknown as Row[];
  const byOpening = Map.groupBy(rows, (r) => r.opening);
  const games = played(appDb()).byOpening;
  const starts = new Map([...openingStarts()].map(([epd, o]) => [o.id, epd]));
  const everywhere = movesByPosition(rows);

  const detail = (node: AtlasShape): AtlasNode => {
    let opening: AtlasNode['opening'];
    if (node.opening) {
      const meta = OPENINGS.find((o) => o.id === node.opening!.id)!;
      const mine = byOpening.get(meta.id) ?? [];
      const taught = mine.filter((r) => r.kind !== 'punish');
      const children = courseMoves(meta.id, everywhere, mine);
      const sides = ([meta.side, meta.side === 'white' ? 'black' : 'white'] as const).map((side) => {
        const moves = mine.filter((r) => r.learnable && (r.ply % 2 === 1) === (side === 'white'));
        const own = games[meta.id]?.[side];
        const start = starts.get(meta.id);
        const ready = start && mine.length ? readiness(children, start, side, (m) => masteryOf(m) >= RECALLED) : 0;
        return { side, ...tally(moves.map((r) => masteryOf(r))), played: own?.games ? own : undefined, ready };
      });
      opening = {
        id: meta.id, name: meta.name, built: mine.length > 0, moves: taught.length, sides,
        levels: Math.max(1, ...mine.map((r) => r.level)), explained: taught.filter((r) => r.explained).length,
      };
    }
    return { label: node.label, opening, children: node.children.map(detail) };
  };
  return atlasShape().map(detail);
}

export interface AtlasShape {
  label: string;
  opening?: { id: string };
  children: AtlasShape[];
}

/** Every opening arranged by the moves they share, without progress. */
export function atlasShape(): AtlasShape[] {
  const root: Trie = { sans: [], depth: 0, children: new Map() };
  for (const opening of OPENINGS) {
    let node = root;
    for (const [i, san] of opening.trunk.entries()) {
      if (!node.children.has(san)) node.children.set(san, { sans: [san], depth: i + 1, children: new Map() });
      node = node.children.get(san)!;
    }
    node.opening = opening.id;
  }

  const build = (node: Trie): AtlasShape => {
    let sans = node.sans;
    while (!node.opening && node.children.size === 1) {
      node = [...node.children.values()][0];
      sans = [...sans, ...node.sans];
    }
    return { label: movesText(sans, node.depth - sans.length), opening: node.opening ? { id: node.opening } : undefined, children: [...node.children.values()].map(build) };
  };
  return [...root.children.values()].map(build);
}
