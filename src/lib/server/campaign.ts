import type { DatabaseSync } from 'node:sqlite';
import { type Campaign, type Due, type MapNode, type OpeningState, type PlannedLine, type Side, campaign, cardKey, openingState } from '../campaign.ts';
import { BOSS, type Guardian, boss, miniGuardians, mistakeKey, parseMistake } from '../guardians.ts';
import { movesText } from '../levels.ts';
import { isError } from '../types.ts';
import type { MoveRow } from './db.ts';
import { lastDrills, linePasses } from './drills.ts';
import { guardianWins } from './guardians.ts';
import { OPENINGS, type Opening } from './openings.ts';
import { dueCards, getSetting } from './progress.ts';
import { appDb } from './tree.ts';

type Move = Pick<MoveRow, 'from_epd' | 'to_epd' | 'uci' | 'san' | 'kind' | 'level' | 'ply' | 'share' | 'games'>;

export interface Line extends PlannedLine {
  moves: Move[];
  /** The tree edges the line runs along. */
  edges: number[];
}

export interface Tree {
  /** Positions after the defining moves, laid out as a fan: [x, y], the defining position at [0, 0]. */
  nodes: [number, number][];
  edges: { from: number; to: number; move: Move }[];
  /** The node each position is drawn at. */
  index: Map<string, number>;
}

export interface Plan {
  id: string;
  name: string;
  trunk: string;
  games: number;
  startPly: number;
  children: Map<string, Move[]>;
  sides: Record<Side, Line[]>;
  /** Each side's moves as its World Tree draws them. */
  trees: Record<Side, Tree>;
  /** Other openings its lines transpose into, the most shared positions first. */
  transposes: string[];
}

export type EdgeState = 'fog' | 'bud' | 'next' | 'grown' | 'thorn' | 'wilting';

export interface WorldTreeView {
  trunk: string;
  nodes: [number, number][];
  edges: [number, number, EdgeState][];
  /** A wilting leaf links to Review with its line's due moves. */
  leaves: { node: number; state: 'grown' | 'next' | 'wilting'; text: string; tend?: string }[];
}

export interface LineView {
  id: string;
  name: string;
  text: string;
  weight: number;
  level: number;
  /** Its moves you haven't seen in Learn. */
  fresh: number;
  /** How your last drill of it went, if you've drilled it. */
  drilled?: { right: number; missed: number };
  learn: string;
  drill: string;
}

/** The opening and level a campaign step is in. */
export interface Place {
  side: Side;
  opening: string;
  name: string;
  /** Null for the boss, and for a step that isn't in one level. */
  level: number | null;
  lines: number;
  grown: number;
  /** The level's guardians not beaten yet. */
  guardians: number;
}

export interface Tending {
  lines: number;
  /** Moves due for review across those lines, each counted once. */
  moves: number;
  /** The openings they're in, in the order the route grows them. */
  openings: string[];
  href: string;
}

export type NextStep =
  | { kind: 'start' | 'done'; side: Side }
  | { kind: 'tend'; side: Side; tending: Tending }
  | { kind: 'line'; side: Side; line: LineView; place: Place }
  | { kind: 'fight'; side: Side; guardian: GuardianView; place: Place };

const KIND_ORDER = ['trunk', 'main', 'variant', 'punish', 'mistake', 'blunder'];
const BEST_ORDER = ['punish', 'trunk', 'main', 'variant'];
const turnOf = (epd: string): Side => (epd.split(' ')[1] === 'w' ? 'white' : 'black');

function rootOf(moves: Move[]): string {
  const reached = new Set(moves.map((m) => m.to_epd));
  return moves.find((m) => !reached.has(m.from_epd))!.from_epd;
}

function linesUpTo(children: Map<string, Move[]>, root: string, maxLevel: number): Move[][] {
  const lines: Move[][] = [];
  const walk = (at: string, steps: Move[], seen: Set<string>) => {
    const next = (children.get(at) ?? []).filter((m) => m.level <= maxLevel && !seen.has(m.to_epd));
    if (!next.length) return void (steps.length && lines.push(steps));
    for (const m of next) walk(m.to_epd, [...steps, m], new Set(seen).add(m.to_epd));
  };
  walk(root, [], new Set([root]));
  return lines;
}

/** At each position where it's your move, the one sound move the campaign teaches: the punishing move, else the course's main move. */
function bestMoves(children: Map<string, Move[]>, side: Side): Set<Move> {
  const best = new Set<Move>();
  for (const [at, moves] of children) {
    if (turnOf(at) !== side) continue;
    const sound = moves.filter((m) => !isError(m.kind))
      .sort((a, b) => BEST_ORDER.indexOf(a.kind) - BEST_ORDER.indexOf(b.kind) || a.level - b.level || (b.share ?? 0) - (a.share ?? 0) || (b.games ?? 0) - (a.games ?? 0));
    if (sound.length) best.add(sound[0]);
  }
  return best;
}

function layout(children: Map<string, Move[]>, start: string): Tree & { edgeOf: Map<Move, number> } {
  const index = new Map<string, number>([[start, 0]]);
  const parent: number[] = [-1];
  const depth: number[] = [0];
  const kids: number[][] = [[]];
  const edges: Tree['edges'] = [];
  const edgeOf = new Map<Move, number>();
  const queue = [start];
  while (queue.length) {
    const at = queue.shift()!;
    const from = index.get(at)!;
    const next = [...(children.get(at) ?? [])].sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || (b.share ?? 0) - (a.share ?? 0));
    for (const m of next) {
      if (index.has(m.to_epd)) continue;
      const to = parent.length;
      index.set(m.to_epd, to);
      parent.push(from);
      depth.push(depth[from] + 1);
      kids.push([]);
      kids[from].push(to);
      edgeOf.set(m, edges.length);
      edges.push({ from, to, move: m });
      queue.push(m.to_epd);
    }
  }
  const leaves = (n: number): number => (kids[n].length ? kids[n].reduce((s, k) => s + leaves(k), 0) : 1);
  const angle: number[] = new Array(parent.length).fill(0);
  const SPREAD = (220 / 180) * Math.PI;
  let next = 0;
  const total = leaves(0);
  const place = (n: number) => {
    if (!kids[n].length) angle[n] = -SPREAD / 2 + ((next++ + 0.5) / total) * SPREAD;
    else {
      kids[n].forEach(place);
      angle[n] = (angle[kids[n][0]] + angle[kids[n].at(-1)!]) / 2;
    }
  };
  place(0);
  const deepest = Math.max(1, ...depth);
  const nodes = angle.map((a, n): [number, number] => {
    const r = Math.sqrt(depth[n] / deepest);
    return [+(r * Math.sin(a)).toFixed(4), +(-r * Math.cos(a)).toFixed(4)];
  });
  return { index, nodes, edges, edgeOf };
}

/** Each side's lines in the order the campaign teaches them. */
export function plan(opening: Opening, moves: Move[]): Plan {
  const children = Map.groupBy(moves, (m) => m.from_epd);
  const root = rootOf(moves);
  let start = root;
  for (const san of opening.trunk) start = children.get(start)!.find((m) => m.san === san)!.to_epd;
  const startPly = opening.trunk.length;
  const levels = Math.max(...moves.map((m) => m.level));
  const games = (children.get(start) ?? []).reduce((sum, m) => sum + (m.games ?? 0), 0);

  const sides = {} as Plan['sides'];
  const trees = {} as Plan['trees'];
  for (const side of ['white', 'black'] as const) {
    const best = bestMoves(children, side);
    const taught = new Map([...children].map(([at, next]) => [at, next.filter((m) => turnOf(at) !== side || isError(m.kind) || best.has(m))]));
    const { edgeOf, ...tree } = layout(taught, start);
    trees[side] = tree;
    const grown = new Set<Move>();
    const lines: Line[] = [];
    const slip = (m: Move) => turnOf(m.from_epd) === side && isError(m.kind);
    const cardsOf = (line: Move[]) => {
      const mine = line.filter((m) => turnOf(m.from_epd) === side && !isError(m.kind));
      const past = mine.filter((m) => m.ply > startPly);
      return (past.length ? past : mine).map((m) => cardKey(m.from_epd, m.uci));
    };
    const weightOf = (line: Move[]) => line.reduce((w, m) => (m.ply > startPly && (turnOf(m.from_epd) !== side || slip(m)) ? w * (m.share ?? 1) : w), 1);
    for (let level = 1; level <= levels; level++) {
      const todo = linesUpTo(taught, root, level).map((line) => ({ line, weight: weightOf(line), slips: line.some(slip) }))
        .sort((a, b) => Number(a.slips) - Number(b.slips) || b.weight - a.weight);
      for (const { line, weight, slips } of todo) {
        if (line.every((m) => grown.has(m))) continue;
        line.forEach((m) => grown.add(m));
        lines.push({
          level, weight: +weight.toPrecision(3), end: line.at(-1)!.to_epd, slip: slips, moves: line,
          mistakes: line.filter((m) => isError(m.kind) && turnOf(m.from_epd) !== side).map((m) => mistakeKey(m.from_epd, m.uci)),
          cards: cardsOf(line),
          edges: line.flatMap((m) => edgeOf.get(m) ?? []),
        });
      }
    }
    sides[side] = lines;
  }
  return { id: opening.id, name: opening.name, trunk: movesText(opening.trunk), games, startPly, children, sides, trees, transposes: [] };
}

/** For each opening, the others that reach any of the positions its course reaches after its defining moves. */
function transpositions(byOpening: Map<string, Move[]>, startPly: Map<string, number>): Map<string, string[]> {
  const reached = new Map([...byOpening].map(([id, moves]) => [id, new Set(moves.filter((m) => m.ply > startPly.get(id)!).map((m) => m.to_epd))]));
  return new Map([...reached].map(([id, mine]) => {
    const shared = [...reached].flatMap(([other, theirs]) => {
      const n = other === id ? 0 : [...theirs].filter((epd) => mine.has(epd)).length;
      return n ? [[other, n] as const] : [];
    });
    return [id, shared.sort((a, b) => b[1] - a[1]).map(([other]) => other)];
  }));
}

let cached: Plan[] | undefined;

export function plans(): Plan[] {
  if (!cached) {
    const rows = appDb().prepare('SELECT opening, from_epd, to_epd, uci, san, kind, level, ply, share, games FROM moves').all() as unknown as (Move & { opening: string })[];
    const byOpening = Map.groupBy(rows, (r) => r.opening);
    cached = OPENINGS.filter((o) => byOpening.has(o.id)).map((o) => plan(o, byOpening.get(o.id)!));
    const transposes = transpositions(byOpening, new Map(cached.map((p) => [p.id, p.startPly])));
    for (const p of cached) p.transposes = transposes.get(p.id) ?? [];
  }
  return cached;
}

export const startKey = (side: Side) => `campaign:start:${side}`;

/** Of the openings `side` chooses, the one most club games reach. */
export function suggestedStart(side: Side): string {
  const ours = new Set(OPENINGS.filter((o) => o.side === side).map((o) => o.id));
  return plans().filter((p) => ours.has(p.id)).reduce((a, b) => (b.games > a.games ? b : a)).id;
}

const passesOf = (db: DatabaseSync, id: string, side: Side) => new Set(Object.keys(linePasses(db, id, side)));

export function campaignFor(db: DatabaseSync, side: Side, map: MapNode[], start: string, due = dueCards(db)): Campaign {
  const all = plans();
  const passes = new Map(all.map((p) => [p.id, passesOf(db, p.id, side)]));
  const wins = new Map(all.map((p) => [p.id, guardianWins(db, p.id, side)]));
  return campaign(map, all.map((p) => ({ id: p.id, games: p.games, lines: p.sides[side], transposes: p.transposes })), start, passes, wins, due);
}

/** The moves of a line a drill asks for that are due for review, in the order you play them. */
export function dueMoves(line: Line, due: Due): Move[] {
  const cards = new Set(line.cards);
  return line.moves.filter((m) => {
    const key = cardKey(m.from_epd, m.uci);
    return cards.has(key) && due.has(key);
  });
}

const pathOf = (line: Line) => line.moves.map((m) => m.uci).join(',');

/** Review of the moves due in your wilting lines: in one line, in one opening, or in all of them. */
export function tendLink(side: Side, opening?: string, line?: Line): string {
  return `/review?tend=${side}${opening ? `&opening=${opening}` : ''}${line ? `&line=${pathOf(line)}` : ''}&campaign`;
}

export function tendingOf(side: Side, lines: { id: string; line: number }[], due: Due, opening?: string, all = plans()): Tending | undefined {
  if (!lines.length) return;
  const byId = new Map(all.map((p) => [p.id, p]));
  const moves = lines.flatMap(({ id, line }) => dueMoves(byId.get(id)!.sides[side][line], due).map((m) => cardKey(m.from_epd, m.uci)));
  return { lines: lines.length, moves: new Set(moves).size, openings: [...new Set(lines.map((l) => l.id))], href: tendLink(side, opening) };
}

export interface DueCard {
  opening: string;
  from: string;
  uci: string;
}

/** The reviews that tend your wilting lines, each move once, narrowed to one opening and to one line, given as its uci moves joined by commas. */
export function tending(db: DatabaseSync, side: Side, opening?: string | null, line?: string | null, due = dueCards(db)): DueCard[] {
  const cards = new Map<string, DueCard>();
  for (const p of plans()) {
    if (opening && p.id !== opening) continue;
    const lines = p.sides[side];
    const state = openingState({ id: p.id, games: p.games, lines }, passesOf(db, p.id, side), new Set(), due);
    for (const i of state.wilting) {
      if (line && pathOf(lines[i]) !== line) continue;
      for (const m of dueMoves(lines[i], due)) {
        const key = cardKey(m.from_epd, m.uci);
        if (!cards.has(key)) cards.set(key, { opening: p.id, from: m.from_epd, uci: m.uci });
      }
    }
  }
  return [...cards.values()];
}

export type GuardianState = 'asleep' | 'awake' | 'beaten';

export interface GuardianView extends Guardian {
  state: GuardianState;
  /** The level it guards, or null for the boss. */
  level: number | null;
}

export interface Fight extends GuardianView {
  boss: boolean;
  level: number;
  /** The mistakes it steers towards. */
  targets: { from: string; uci: string }[];
  /** It keeps to lines of this level and below. */
  maxLevel: number;
  /** The moves played before the game starts: up to your last choice of move on the way to its mistake, so you can't play around it. */
  path: string[];
}

/** Every guardian of an opening, level by level and the boss last, with how far you've got with each. */
export function guardiansOf(plan: Plan, side: Side, state: OpeningState): GuardianView[] {
  const names = miniGuardians(plan.id, side, state.levels.flatMap((l) => l.guardians.map((g) => g.key)));
  const minis = state.levels.flatMap((l) => l.guardians.map((g) => ({
    ...names.get(g.key)!, level: l.level,
    state: (g.beaten ? 'beaten' : l.grown === l.lines ? 'awake' : 'asleep') as GuardianState,
  })));
  return [...minis, { ...boss(plan.id, side), level: null, state: state.boss }];
}

export function fightFor(db: DatabaseSync, id: string, side: Side, key: string): Fight | undefined {
  const plan = plans().find((p) => p.id === id);
  if (!plan) return;
  const lines = plan.sides[side];
  const guardian = guardiansOf(plan, side, stateOf(db, plan, side)).find((g) => g.key === key);
  if (!guardian) return;
  const maxLevel = Math.max(...lines.map((l) => l.level));
  if (key === BOSS) {
    const targets = [...new Set(lines.flatMap((l) => l.mistakes))].map((k) => parseMistake(k)!);
    return { ...guardian, boss: true, level: maxLevel, targets, maxLevel, path: [] };
  }
  return { ...guardian, boss: false, level: guardian.level!, targets: [parseMistake(key)!], ...lyingInWait(plan, side, key) };
}

/** Where a mini-guardian waits: the moves up to your last choice of sound move on the way to its mistake, in the first line through it. */
export function lyingInWait(plan: Plan, side: Side, key: string): { maxLevel: number; path: string[] } {
  const line = plan.sides[side].find((l) => l.mistakes.includes(key))!;
  const target = parseMistake(key)!;
  const at = line.moves.findIndex((m) => m.from_epd === target.from && m.uci === target.uci);
  const choice = line.moves.slice(0, at).findLastIndex((m) => turnOf(m.from_epd) === side
    && (plan.children.get(m.from_epd) ?? []).filter((c) => !isError(c.kind) && c.level <= line.level).length > 1);
  return { maxLevel: line.level, path: line.moves.slice(0, choice + 1).map((m) => m.uci) };
}

export const campaignStart = (db: DatabaseSync, side: Side) => getSetting(db, startKey(side));

export function lineText(plan: Plan, line: Line): string {
  return movesText(line.moves.slice(plan.startPly).map((m) => m.san), plan.startPly);
}

const seen = (db: DatabaseSync, m: Move) =>
  !!db.prepare('SELECT 1 FROM mastery WHERE from_epd = ? AND uci = ? AND (seen_at IS NOT NULL OR card IS NOT NULL)').get(m.from_epd, m.uci);

export function lineView(db: DatabaseSync, plan: Plan, line: Line, side: Side): LineView {
  const path = pathOf(line);
  const last = lastDrills(db, plan.id)[line.end];
  return {
    id: plan.id, name: plan.name, text: lineText(plan, line), weight: line.weight, level: line.level,
    fresh: line.moves.filter((m) => !seen(db, m)).length,
    drilled: last && { right: last.right, missed: last.total - last.right },
    learn: `/o/${plan.id}/learn?side=${side}&line=${path}&campaign`, drill: `/o/${plan.id}/drill?side=${side}&line=${path}&campaign`,
  };
}

const stateOf = (db: DatabaseSync, plan: Plan, side: Side) =>
  openingState({ id: plan.id, games: plan.games, lines: plan.sides[side] }, passesOf(db, plan.id, side), guardianWins(db, plan.id, side));

function placeOf(plan: Plan, side: Side, state: OpeningState, level: number | null): Place {
  const at = level === null ? undefined : state.levels.find((l) => l.level === level);
  return {
    side, opening: plan.id, name: plan.name, level: at?.level ?? null,
    lines: at?.lines ?? state.grown.length, grown: at?.grown ?? state.grown.filter(Boolean).length,
    guardians: at?.guardians.filter((g) => !g.beaten).length ?? 0,
  };
}

/** Where a page opened from the campaign is: the level of its line, given as uci moves joined by commas, or the level asked for. */
export function campaignPlace(db: DatabaseSync, id: string, side: Side, at: { line?: string | null; level?: number | null }): Place | undefined {
  const plan = plans().find((p) => p.id === id);
  if (!plan) return;
  const level = at.level !== undefined ? at.level : (plan.sides[side].find((l) => pathOf(l) === at.line)?.level ?? null);
  return placeOf(plan, side, stateOf(db, plan, side), level);
}

/** The one thing to do next, and the one after: tending comes first, unless the next line is learned and only needs drilling. */
export function nextSteps(db: DatabaseSync, side: Side, c: Campaign | undefined, due: Due, all = plans()): { now: NextStep; then?: NextStep } {
  if (!c) return { now: { kind: 'start', side } };
  const step = c.route[c.at];
  let route: NextStep = { kind: 'done', side };
  if (step) {
    const plan = all.find((p) => p.id === step.id)!;
    const state = c.states.get(step.id)!;
    if ('line' in step) {
      const line = plan.sides[side][step.line];
      route = { kind: 'line', side, line: lineView(db, plan, line, side), place: placeOf(plan, side, state, line.level) };
    } else {
      const guardian = guardiansOf(plan, side, state).find((g) => g.key === step.guardian)!;
      route = { kind: 'fight', side, guardian, place: placeOf(plan, side, state, guardian.level) };
    }
  }
  const tending = tendingOf(side, c.wilting, due, undefined, all);
  if (!tending) return { now: route };
  const tend: NextStep = { kind: 'tend', side, tending };
  return route.kind === 'line' && !route.line.fresh ? { now: route, then: tend } : { now: tend, then: route };
}

const RANK: EdgeState[] = ['fog', 'bud', 'next', 'grown'];

export function worldTree(plan: Plan, side: Side, state: OpeningState, next: number[], due: Due = new Set()): WorldTreeView {
  const lines = plan.sides[side];
  const tree = plan.trees[side];
  const edges = tree.edges.map((): EdgeState => 'fog');
  const mark = (line: Line, s: EdgeState) => {
    for (const e of line.edges) if (RANK.indexOf(s) > RANK.indexOf(edges[e])) edges[e] = s;
  };
  state.buds.forEach((i) => mark(lines[i], 'bud'));
  next.forEach((i) => mark(lines[i], 'next'));
  lines.forEach((line, i) => state.grown[i] && mark(line, 'grown'));
  tree.edges.forEach(({ move }, e) => {
    if (edges[e] === 'grown' && isError(move.kind) && turnOf(move.from_epd) !== side) edges[e] = 'thorn';
  });
  for (const i of state.wilting) {
    const line = lines[i];
    const from = line.moves.indexOf(dueMoves(line, due)[0]);
    for (const e of line.edges) if (edges[e] === 'grown' && line.moves.indexOf(tree.edges[e].move) >= from) edges[e] = 'wilting';
  }
  const leaves = lines.flatMap((line, i): WorldTreeView['leaves'] => {
    const node = tree.index.get(line.end);
    const text = lineText(plan, line);
    if (node === undefined) return [];
    if (state.wilting.includes(i)) return [{ node, state: 'wilting', text, tend: tendLink(side, plan.id, line) }];
    const leaf = state.grown[i] ? 'grown' : next.includes(i) ? 'next' : undefined;
    return leaf ? [{ node, state: leaf, text }] : [];
  });
  return { trunk: plan.trunk, nodes: tree.nodes, edges: tree.edges.map((e, i) => [e.from, e.to, edges[i]]), leaves };
}
