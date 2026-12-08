import { BOSS } from './guardians.ts';

export type Side = 'white' | 'black';

export interface MapNode {
  opening?: { id: string };
  children: MapNode[];
}

export interface PlannedLine {
  level: number;
  /** Share of club games reaching the opening that follow the line. */
  weight: number;
  /** The position the line ends at, which its drill passes are kept under. */
  end: string;
  /** Runs through one of your own mistakes. */
  slip: boolean;
  /** The opponent's mistakes along the line, by their guardians' keys. */
  mistakes: string[];
  /** The moves a drill of the line asks you to play, by `cardKey`. A review due for any of them wilts the line. */
  cards: string[];
}

export interface PlannedOpening {
  id: string;
  /** Club games that reach the opening's defining position. */
  games: number;
  /** In the order the campaign teaches them: by level, then sound lines before slips, then by weight. */
  lines: PlannedLine[];
  /** Other openings its lines transpose into, the most shared positions first. */
  transposes?: string[];
}

/** For each opening, the line ends with a pass. */
export type Passes = Map<string, Set<string>>;

/** For each opening, the guardians beaten. */
export type Wins = Map<string, Set<string>>;

/** The moves with a review due, by `cardKey`. */
export type Due = Set<string>;

export const cardKey = (from: string, uci: string) => `${uci}@${from}`;

export interface LevelState {
  level: number;
  lines: number;
  grown: number;
  /** One for each of the opponent's mistakes first met in the level. They wake once every line in it is grown. */
  guardians: { key: string; beaten: boolean }[];
  cleared: boolean;
}

export interface OpeningState {
  found: boolean;
  grown: boolean[];
  levels: LevelState[];
  /** The first level not cleared, or null once every level is. */
  unlocked: number | null;
  /** The boss wakes once every level is cleared, and beating it puts the opening in bloom. */
  boss: 'asleep' | 'awake' | 'beaten';
  bloom: boolean;
  buds: number[];
  /** Grown lines with a review due for one of their moves. */
  wilting: number[];
}

export type Step = { id: string; line: number } | { id: string; guardian: string };

export interface Campaign {
  states: Map<string, OpeningState>;
  /** Every line and guardian of every opening, in the order the campaign takes them. */
  route: Step[];
  /** The first step on the route not done yet, or the route's length once every step is. */
  at: number;
  /** Every wilting line, in the order the route grows them. */
  wilting: { id: string; line: number }[];
}

/** Clearing this many levels of an opening lets the route move on to its neighbours. */
const SPREAD_AFTER = 2;

/** The openings nearest to `id` on the map that aren't open yet, or with none near it, the ones its lines transpose into. */
export function neighbours(map: MapNode[], id: string, isOpen: (id: string) => boolean, transposes: string[] = []): string[] {
  interface Placed { node: MapNode; parent?: Placed }
  const all: Placed[] = [];
  const walk = (node: MapNode, parent?: Placed) => {
    const p = { node, parent };
    all.push(p);
    node.children.forEach((c) => walk(c, p));
  };
  map.forEach((n) => walk(n));
  const inFog = (nodes: MapNode[]): string[] =>
    nodes.flatMap((n) => (n.opening && !isOpen(n.opening.id) ? [n.opening.id] : inFog(n.children)));
  for (let at = all.find((p) => p.node.opening?.id === id); at; at = at.parent) {
    const next = inFog(at.node.children);
    if (next.length) return next;
  }
  const away = transposes.filter((t) => !isOpen(t));
  return away.length ? away : inFog(map);
}

interface Level {
  level: number;
  lines: number[];
  guardians: string[];
}

/** Each level's lines, and the mistakes first met in it. */
function levelsOf(opening: PlannedOpening): Level[] {
  const met = new Set<string>();
  return [...new Set(opening.lines.map((l) => l.level))].sort((a, b) => a - b).map((level) => {
    const lines = opening.lines.flatMap((l, i) => (l.level === level ? [i] : []));
    const guardians = [...new Set(lines.flatMap((i) => opening.lines[i].mistakes))].filter((key) => !met.has(key));
    guardians.forEach((key) => met.add(key));
    return { level, lines, guardians };
  });
}

/** The order you'd grow every line in by always growing the most common bud among the openings the route has opened up, fighting each level's guardians once its lines are grown. */
function route(map: MapNode[], openings: PlannedOpening[], start: string): Step[] {
  const byId = new Map(openings.map((o) => [o.id, o]));
  const open = new Set(byId.has(start) ? [start] : []);
  const ends = new Map(openings.map((o) => [o.id, new Set<string>()]));
  const first = new Map(openings.map((o) => [o.id, 0]));
  const levels = new Map(openings.map((o) => [o.id, levelsOf(o)]));
  const fought = new Map(openings.map((o) => [o.id, 0]));
  const spread = new Set<string>();
  const isOpen = (id: string) => open.has(id) || !byId.has(id);
  const steps: Step[] = [];
  for (;;) {
    let best: { o: PlannedOpening; line: number; slip: boolean; games: number } | undefined;
    for (const id of open) {
      const o = byId.get(id)!;
      const line = first.get(id)!;
      if (line >= o.lines.length) continue;
      const { slip, weight } = o.lines[line];
      const games = o.games * weight;
      if (!best || (slip === best.slip ? games > best.games : !slip)) best = { o, line, slip, games };
    }
    if (!best) return steps;
    const { o, line } = best;
    steps.push({ id: o.id, line });
    const grown = ends.get(o.id)!.add(o.lines[line].end);
    let next = line;
    while (next < o.lines.length && grown.has(o.lines[next].end)) next++;
    first.set(o.id, next);
    const ls = levels.get(o.id)!;
    let f = fought.get(o.id)!;
    for (; f < ls.length && ls[f].lines.every((i) => grown.has(o.lines[i].end)); f++) {
      for (const guardian of ls[f].guardians) steps.push({ id: o.id, guardian });
      if (f === ls.length - 1) steps.push({ id: o.id, guardian: BOSS });
    }
    fought.set(o.id, f);
    if (f >= Math.min(SPREAD_AFTER, ls.length) && !spread.has(o.id)) {
      spread.add(o.id);
      for (const n of neighbours(map, o.id, isOpen, o.transposes)) open.add(n);
    }
  }
}

export function openingState(opening: PlannedOpening, passed: Set<string>, won: Set<string>, due: Due = new Set()): OpeningState {
  const grown = opening.lines.map((l) => passed.has(l.end));
  const wilting = opening.lines.flatMap((l, i) => (grown[i] && l.cards.some((c) => due.has(c)) ? [i] : []));
  const levels = levelsOf(opening).map(({ level, lines, guardians }): LevelState => {
    const done = lines.filter((i) => grown[i]).length;
    const gs = guardians.map((key) => ({ key, beaten: won.has(key) }));
    return { level, lines: lines.length, grown: done, guardians: gs, cleared: done === lines.length && gs.every((g) => g.beaten) };
  });
  const unlocked = levels.find((l) => !l.cleared)?.level ?? null;
  const boss = levels.length && unlocked === null ? (won.has(BOSS) ? 'beaten' : 'awake') : 'asleep';
  const buds = opening.lines.flatMap((l, i) => (l.level === unlocked && !grown[i] ? [i] : []));
  return { found: grown.some(Boolean), grown, levels, unlocked, boss, bloom: boss === 'beaten', buds, wilting };
}

/** The guardians awake in an opening: those of every level whose lines are all grown, and the boss, that aren't beaten yet. */
export function awake(state: OpeningState): string[] {
  const minis = state.levels.flatMap((l) => (l.grown === l.lines ? l.guardians.filter((g) => !g.beaten).map((g) => g.key) : []));
  return state.boss === 'awake' ? [...minis, BOSS] : minis;
}

export function campaign(map: MapNode[], openings: PlannedOpening[], start: string, passes: Passes, wins: Wins = new Map(), due: Due = new Set()): Campaign {
  const steps = route(map, openings, start);
  const states = new Map(openings.map((o) => [o.id, openingState(o, passes.get(o.id) ?? new Set(), wins.get(o.id) ?? new Set(), due)]));
  const done = (s: Step) => ('line' in s ? states.get(s.id)!.grown[s.line] : !!wins.get(s.id)?.has(s.guardian));
  const next = steps.findIndex((s) => !done(s));
  const at = next < 0 ? steps.length : next;
  const reached = new Set(steps.slice(0, at + 1).map((s) => s.id));
  for (const [id, state] of states) {
    state.found ||= id === start || reached.has(id);
    if (!state.found) state.buds = [];
  }
  const byId = new Map(openings.map((o) => [o.id, o]));
  const endOf = (id: string, line: number) => `${id} ${byId.get(id)!.lines[line].end}`;
  const order = new Map<string, number>();
  steps.forEach((s, i) => 'line' in s && order.set(endOf(s.id, s.line), i));
  const place = (w: { id: string; line: number }) => order.get(endOf(w.id, w.line)) ?? steps.length;
  const wilting = [...states].flatMap(([id, s]) => s.wilting.map((line) => ({ id, line }))).sort((a, b) => place(a) - place(b));
  return { states, route: steps, at, wilting };
}
