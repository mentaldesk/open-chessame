import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type MapNode, type Passes, type PlannedOpening, type Wins, awake, campaign, cardKey, neighbours } from '../src/lib/campaign.ts';
import { BOSS, mistakeKey } from '../src/lib/guardians.ts';
import { growing, stageOf } from '../src/lib/next-step.ts';
import { type Line, type NextStep, dueMoves, lineView, lyingInWait, nextSteps, plan, worldTree } from '../src/lib/server/campaign.ts';
import { openDb } from '../src/lib/server/db.ts';
import type { MoveRow } from '../src/lib/server/db.ts';
import { ensureDrillSchema, recordAnswer } from '../src/lib/server/drills.ts';
import { dueCards, ensureProgressSchema, markSeen, recordReview } from '../src/lib/server/progress.ts';

const leaf = (id: string): MapNode => ({ opening: { id }, children: [] });
// a and b share a branch; c and d are further away.
const MAP: MapNode[] = [{ children: [leaf('a'), leaf('b')] }, leaf('c'), { children: [leaf('d')] }];

/** An opening whose lines have these levels and weights, ending at `<id>:<index>`. */
const opening = (id: string, games: number, ...lines: [number, number][]): PlannedOpening =>
  ({ id, games, lines: lines.map(([level, weight], i) => ({ level, weight, end: `${id}:${i}`, slip: false, mistakes: [], cards: [`${id}:${i}:move`] })) });

const passed = (...ends: string[]): Passes => {
  const passes: Passes = new Map();
  for (const end of ends) {
    const id = end.split(':')[0];
    passes.set(id, (passes.get(id) ?? new Set()).add(end));
  }
  return passes;
};

const A = opening('a', 100, [1, 0.6], [1, 0.4], [2, 1], [3, 1]);
const B = opening('b', 1000, [1, 1], [2, 0.05]);
const C = opening('c', 100, [1, 1], [2, 1]);
const D = opening('d', 100, [1, 1]);
const ALL = [A, B, C, D];
const found = (passes: Passes, start = 'a', wins?: Wins) => [...campaign(MAP, ALL, start, passes, wins).states].filter(([, s]) => s.found).map(([id]) => id);
const steps = (c: ReturnType<typeof campaign>) => c.route.map((s) => `${s.id}:${'line' in s ? s.line : s.guardian}`);
const won = (...keys: string[]): Wins => {
  const wins: Wins = new Map();
  for (const key of keys) {
    const [id, guardian] = key.split(':');
    wins.set(id, (wins.get(id) ?? new Set()).add(guardian));
  }
  return wins;
};
const ENDS = ALL.flatMap((o) => o.lines.map((l) => l.end));
const next = (passes: Passes, start = 'a', wins?: Wins) => {
  const c = campaign(MAP, ALL, start, passes, wins);
  return steps(c)[c.at];
};

test('a line is grown when its end has a pass in that opening', () => {
  const { states } = campaign(MAP, ALL, 'a', passed('a:1', 'b:9'));
  assert.deepEqual(states.get('a')!.grown, [false, true, false, false]);
  assert.deepEqual(states.get('b')!.grown, [false, false]);
});

test('the unlocked level is the first one with a line not grown, and its other lines are buds', () => {
  const a = campaign(MAP, ALL, 'a', passed('a:0')).states.get('a')!;
  assert.equal(a.unlocked, 1);
  assert.deepEqual(a.buds, [1]);
  assert.deepEqual(a.levels.map((l) => [l.level, l.grown, l.lines, l.cleared]), [[1, 1, 2, false], [2, 0, 1, false], [3, 0, 1, false]]);

  const later = campaign(MAP, ALL, 'a', passed('a:0', 'a:1', 'a:3')).states.get('a')!;
  assert.equal(later.unlocked, 2);
  assert.deepEqual(later.buds, [2]);
  assert.deepEqual(later.levels.map((l) => l.cleared), [true, false, true]);
});

test('an opening with every level cleared wakes its boss, and beating the boss puts it in bloom', () => {
  const a = campaign(MAP, ALL, 'a', passed('a:0', 'a:1', 'a:2', 'a:3')).states.get('a')!;
  assert.equal(a.unlocked, null);
  assert.equal(a.boss, 'awake');
  assert.equal(a.bloom, false);
  assert.deepEqual(a.buds, []);
  assert.deepEqual(awake(a), [BOSS]);

  const bloom = campaign(MAP, ALL, 'a', passed('a:0', 'a:1', 'a:2', 'a:3'), won('a:boss')).states.get('a')!;
  assert.equal(bloom.boss, 'beaten');
  assert.equal(bloom.bloom, true);
});

test('the route takes each opening level by level, goes to the most common line among the openings found, and finds more as it goes', () => {
  assert.deepEqual(steps(campaign(MAP, ALL, 'a', new Map())),
    ['a:0', 'a:1', 'a:2', 'b:0', 'a:3', 'a:boss', 'b:1', 'b:boss', 'c:0', 'c:1', 'c:boss', 'd:0', 'd:boss']);
});

test('the next step is the first on the route not done, wherever the others were done', () => {
  assert.equal(next(passed()), 'a:0');
  assert.equal(next(passed('a:1', 'a:2')), 'a:0');
  assert.equal(next(passed('a:0', 'a:1', 'b:0')), 'a:2');
  assert.equal(next(passed(...ENDS)), 'a:boss');
  assert.equal(next(passed(...ENDS), 'a', won('a:boss', 'c:boss')), 'b:boss');
  assert.equal(next(passed(...ENDS), 'a', won(...ALL.map((o) => `${o.id}:boss`))), undefined);
});

test('only the starting opening and openings with a grown line are found at first', () => {
  assert.deepEqual(found(passed()), ['a']);
  assert.deepEqual(found(passed('c:0')), ['a', 'c']);
});

test('an opening comes out of the fog when the route reaches its first line', () => {
  assert.deepEqual(found(passed('a:0', 'a:1')), ['a']);
  assert.deepEqual(found(passed('a:0', 'a:1', 'a:2')), ['a', 'b']);
  assert.deepEqual(found(passed('a:0', 'a:1', 'a:2', 'a:3', 'b:0', 'b:1'), 'a', won('a:boss', 'b:boss')), ['a', 'b', 'c'], 'd is open to the route, but comes after c');
});

test("an opening cleared ahead of the route is found, but its neighbours wait for the route", () => {
  assert.deepEqual(found(passed('b:0', 'b:1')), ['a', 'b']);
});

test('an opening the route has reached has buds in its first level, and the rest stay in the fog', () => {
  const { states } = campaign(MAP, ALL, 'a', passed('a:0', 'a:1', 'a:2'));
  assert.deepEqual(states.get('b')!.buds, [0]);
  assert.equal(states.get('c')!.found, false);
  assert.deepEqual(states.get('c')!.buds, []);
});

test('a line ending where an earlier one does is not on the route, since one pass grows both', () => {
  const twins = opening('a', 100, [1, 0.5], [1, 0.4], [1, 0.1]);
  twins.lines[1].end = twins.lines[0].end;
  assert.deepEqual(steps(campaign(MAP, [twins], 'a', new Map())), ['a:0', 'a:2', 'a:boss']);
});

test('a sound line comes before a line through your own mistake, however common the mistake', () => {
  const a = opening('a', 100, [1, 1], [2, 1], [3, 0.01]);
  const b = opening('b', 100, [1, 0.9]);
  b.lines[0].slip = true;
  assert.deepEqual(steps(campaign(MAP, [a, b], 'a', new Map())), ['a:0', 'a:1', 'a:2', 'a:boss', 'b:0', 'b:boss']);
});

/** A with a mistake in each of its first two levels, met again in level 3, and b beside it. */
const guarded = () => {
  const a = opening('a', 100, [1, 0.6], [1, 0.4], [2, 1], [3, 1]);
  a.lines[1].mistakes = ['m1'];
  a.lines[2].mistakes = ['m2'];
  a.lines[3].mistakes = ['m1', 'm3'];
  return [a, opening('b', 1000, [1, 1]), C, D];
};

test("a level's guardians are the opponent's mistakes first met in it", () => {
  const a = campaign(MAP, guarded(), 'a', new Map()).states.get('a')!;
  assert.deepEqual(a.levels.map((l) => l.guardians.map((g) => g.key)), [['m1'], ['m2'], ['m3']]);
});

test("a level's guardians wake when every line in it is grown, whatever happens in the levels before it", () => {
  const state = (...ends: string[]) => campaign(MAP, guarded(), 'a', passed(...ends)).states.get('a')!;
  assert.deepEqual(awake(state('a:0')), []);
  assert.deepEqual(awake(state('a:0', 'a:1')), ['m1']);
  assert.deepEqual(awake(state('a:3')), ['m3']);
});

test('beating every guardian in a grown level clears it, and the next level opens', () => {
  const grown = passed('a:0', 'a:1');
  const before = campaign(MAP, guarded(), 'a', grown).states.get('a')!;
  assert.equal(before.levels[0].cleared, false);
  assert.equal(before.unlocked, 1);
  assert.deepEqual(before.buds, []);

  const after = campaign(MAP, guarded(), 'a', grown, won('a:m1')).states.get('a')!;
  assert.equal(after.levels[0].cleared, true);
  assert.equal(after.unlocked, 2);
  assert.deepEqual(after.buds, [2]);
});

test("the route fights a level's guardians once its lines are grown, and the boss once every level is cleared", () => {
  assert.deepEqual(steps(campaign(MAP, guarded(), 'a', new Map())).slice(0, 8), ['a:0', 'a:1', 'a:m1', 'a:2', 'a:m2', 'b:0', 'b:boss', 'a:3']);
  assert.deepEqual(steps(campaign(MAP, guarded(), 'a', new Map())).slice(8, 10), ['a:m3', 'a:boss']);
});

test("the route moves on to an opening's neighbours only once the guardians of its second level are beaten", () => {
  const lines = passed('a:0', 'a:1', 'a:2');
  const at = (wins: Wins) => {
    const c = campaign(MAP, guarded(), 'a', lines, wins);
    return { next: steps(c)[c.at], found: [...c.states].filter(([, s]) => s.found).map(([id]) => id) };
  };
  assert.deepEqual(at(won()), { next: 'a:m1', found: ['a'] });
  assert.deepEqual(at(won('a:m1')), { next: 'a:m2', found: ['a'] });
  assert.deepEqual(at(won('a:m1', 'a:m2')), { next: 'b:0', found: ['a', 'b'] });
});

test('an opening with nothing near it on the map moves on to the openings its lines transpose into', () => {
  const map: MapNode[] = [{ children: [leaf('a'), leaf('b')] }, { children: [leaf('c'), leaf('d')] }, leaf('e')];
  const open = (...ids: string[]) => (id: string) => ids.includes(id);
  assert.deepEqual(neighbours(map, 'e', open('e')), ['a', 'b', 'c', 'd']);
  assert.deepEqual(neighbours(map, 'e', open('e'), ['d']), ['d']);
  assert.deepEqual(neighbours(map, 'e', open('e', 'd'), ['d']), ['a', 'b', 'c'], 'once those are open, the first openings down each branch');
  assert.deepEqual(neighbours(map, 'a', open('a'), ['d']), ['b'], 'an opening with neighbours on the map keeps them');
});

type Move = Pick<MoveRow, 'from_epd' | 'to_epd' | 'uci' | 'san' | 'kind' | 'level' | 'ply' | 'share' | 'games'>;
const move = (san: string, from_epd: string, to_epd: string, ply: number, level: number, kind: MoveRow['kind'] = 'main', share: number | null = null): Move =>
  ({ san, uci: san, from_epd, to_epd, ply, level, kind, share, games: 100 });

// 1. e4 defines the opening; Black answers c5, e5 or the blunder Qh4, which White punishes. After c5, White's Qh5 is a mistake.
const COURSE = [
  move('e4', 'root w', 'e4 b', 1, 1, 'trunk'),
  move('c5', 'e4 b', 'c5 w', 2, 1, 'main', 0.5),
  move('Qh4', 'e4 b', 'Qh4 w', 2, 1, 'blunder', 0.1),
  move('e5', 'e4 b', 'e5 w', 2, 2, 'variant', 0.4),
  move('Nf3', 'c5 w', 'c5Nf3 b', 3, 1),
  move('Qh5', 'c5 w', 'c5Qh5 b', 3, 1, 'mistake', 0.2),
  move('Nf6', 'c5Qh5 b', 'c5Qh5Nf6 w', 4, 1, 'punish'),
  move('Nf3', 'e5 w', 'e5Nf3 b', 3, 2),
  move('Nxh4', 'Qh4 w', 'Nxh4 b', 3, 1, 'punish'),
];
const OPENING = { id: 'test', name: 'Test', trunk: ['e4'], namePrefix: 'Test', side: 'white' as const };

test("each line lists the opponent's mistakes along it, not your own", () => {
  const p = plan(OPENING, COURSE);
  assert.deepEqual(p.sides.white.map((l) => l.mistakes), [[], [mistakeKey('e4 b', 'Qh4')], [], []]);
  assert.deepEqual(p.sides.black.find((l) => l.end === 'c5Qh5Nf6 w')!.mistakes, [mistakeKey('c5 w', 'Qh5')]);
});

test('a mini-guardian lies in wait after your last choice of move on the way to its mistake', () => {
  const p = plan(OPENING, [...COURSE, move('Bc4', 'c5 w', 'c5Bc4 b', 3, 2, 'mistake', 0.1), move('d5', 'c5Bc4 b', 'c5Bc4d5 w', 4, 2, 'punish')]);
  assert.deepEqual(lyingInWait(p, 'black', mistakeKey('c5 w', 'Qh5')), { maxLevel: 1, path: [] }, 'in level 1, c5 is your only move');
  assert.deepEqual(lyingInWait(p, 'black', mistakeKey('c5 w', 'Bc4')), { maxLevel: 2, path: ['e4', 'c5'] }, "in level 2 you could play e5, which the campaign doesn't teach");
});

test('at your turn the campaign teaches only your best move, and every move your opponent might play', () => {
  const p = plan(OPENING, COURSE);
  assert.ok(p.sides.white.some((l) => l.end === 'e5Nf3 b'), "Black's e5 is White's to answer");
  assert.ok(!p.sides.black.some((l) => l.moves.some((m) => m.san === 'e5')), 'as Black, c5 is the main move');
  assert.ok(!p.trees.black.index.has('e5 w'), "the World Tree leaves out moves the campaign doesn't teach");
  assert.ok(p.trees.white.index.has('e5 w'));

  const punishing = plan(OPENING, [...COURSE, move('Bc4', 'Qh4 w', 'Qh4Bc4 b', 3, 1, 'main'), move('Nc3', 'Qh4 w', 'Qh4Nc3 b', 3, 1, 'variant')]);
  assert.deepEqual(punishing.sides.white.filter((l) => l.moves[1].san === 'Qh4').map((l) => l.moves[2].san), ['Nxh4'], 'after a mistake, the move that punishes it');
});

test("lines come level by level, then by the share of games following the opponent's moves", () => {
  const lines = plan(OPENING, COURSE).sides.white;
  assert.deepEqual(lines.map((l) => [l.level, l.end, l.weight]), [[1, 'c5Nf3 b', 0.5], [1, 'Nxh4 b', 0.1], [1, 'c5Qh5Nf6 w', 0.1], [2, 'e5Nf3 b', 0.4]]);
  assert.deepEqual(lines[0].moves.map((m) => m.san), ['e4', 'c5', 'Nf3']);
});

test('a line through your own mistake comes after the level\'s other lines, and counts how often club players make it', () => {
  const black = plan(OPENING, COURSE).sides.black;
  const white = plan(OPENING, COURSE).sides.white;
  assert.equal(white.findIndex((l) => l.end === 'c5Qh5Nf6 w'), 2);
  assert.equal(black.findIndex((l) => l.end === 'Nxh4 b'), 2);
  assert.equal(black.find((l) => l.end === 'Nxh4 b')!.weight, 0.1);
});

test("a grown line through the opponent's mistake is a thorn", () => {
  const p = plan(OPENING, COURSE);
  const grownEdges = (line: number) => {
    const tree = worldTree(p, 'white', { found: true, grown: p.sides.white.map((_, i) => i === line), levels: [], unlocked: 1, boss: 'asleep', bloom: false, buds: [], wilting: [] }, []);
    return p.sides.white[line].edges.map((e) => tree.edges[e][2]);
  };
  assert.deepEqual(grownEdges(0), ['grown', 'grown']);
  assert.deepEqual(grownEdges(1), ['thorn', 'grown']);
});

/** A, with its first two lines sharing a move and every line's own last move. */
const shared = () => {
  const a = opening('a', 100, [1, 0.6], [1, 0.4], [2, 1], [3, 1]);
  a.lines[0].cards.push('shared');
  a.lines[1].cards.push('shared');
  return [a, B, C, D];
};
const wilting = (passes: Passes, ...due: string[]) => campaign(MAP, shared(), 'a', passes, new Map(), new Set(due)).states.get('a')!.wilting;

test('a grown line wilts while a review is due for one of its moves', () => {
  const grown = passed('a:0', 'a:1');
  assert.deepEqual(wilting(grown), []);
  assert.deepEqual(wilting(grown, 'a:1:move'), [1]);
  assert.deepEqual(wilting(grown, 'shared'), [0, 1], 'a move in two lines wilts both');
  assert.deepEqual(wilting(passed('a:0'), 'shared'), [0], "a line that isn't grown doesn't wilt");
  assert.deepEqual(wilting(grown, 'b:0:move', 'elsewhere'), [], "a review due outside the opening's lines");
});

test('a wilting line stops wilting once its due reviews are done, wherever they were done', () => {
  const db = openDb(':memory:');
  ensureProgressSchema(db);
  const key = { opening: 'a', from: 'a position', uci: 'e2e4' };
  recordReview(db, key, 3, 'drill');
  const a = opening('a', 100, [1, 1]);
  a.lines[0].cards = [cardKey(key.from, key.uci)];
  const wiltingOn = (day: Date) => campaign(MAP, [a], 'a', passed('a:0'), new Map(), dueCards(db, day)).states.get('a')!.wilting;
  const later = new Date(Date.now() + 30 * 86_400_000);
  assert.deepEqual(wiltingOn(new Date()), [], 'just reviewed');
  assert.deepEqual(wiltingOn(later), [0], 'due again a month on');
  db.prepare('UPDATE mastery SET due = ?').run(new Date(later.getTime() + 86_400_000).toISOString());
  assert.deepEqual(wiltingOn(later), [], 'reviewed again, in Review or anywhere else');
});

test('a wilting line still counts as grown for its level, the route and In bloom', () => {
  const ends = passed(...ENDS);
  const wins = won(...ALL.map((o) => `${o.id}:boss`));
  const dry = campaign(MAP, shared(), 'a', ends, wins);
  const wilted = campaign(MAP, shared(), 'a', ends, wins, new Set(['shared', 'a:2:move', 'a:3:move']));
  assert.deepEqual(wilted.states.get('a')!.wilting, [0, 1, 2, 3]);
  assert.deepEqual(wilted.states.get('a')!.grown, dry.states.get('a')!.grown);
  assert.deepEqual(wilted.states.get('a')!.levels.map((l) => l.cleared), [true, true, true]);
  assert.equal(wilted.states.get('a')!.bloom, true);
  assert.equal(wilted.at, dry.at);

  const partway = campaign(MAP, shared(), 'a', passed('a:0', 'a:1'), new Map(), new Set(['shared']));
  assert.equal(steps(partway)[partway.at], 'a:2', "wilting lines don't hold back the next line");
});

test('wilting lines come in the order the route grows them, a twin with the line it shares an end with', () => {
  const lines = shared();
  const due = new Set(['a:3:move', 'b:0:move', 'a:0:move', 'c:0:move']);
  const c = campaign(MAP, lines, 'a', passed(...ENDS), new Map(), due);
  assert.deepEqual(c.wilting.map((w) => `${w.id}:${w.line}`), ['a:0', 'b:0', 'a:3', 'c:0']);

  const twins = opening('a', 100, [1, 0.5], [1, 0.4], [1, 0.1]);
  twins.lines[2].end = twins.lines[0].end;
  const order = campaign(MAP, [twins], 'a', passed('a:0', 'a:1'), new Map(), new Set(['a:1:move', 'a:2:move'])).wilting;
  assert.deepEqual(order.map((w) => w.line), [2, 1], 'line 2 is off the route, grown with line 0');
});

test("a line's moves to review are the ones its drill asks: yours, sound, and past the defining moves", () => {
  const p = plan(OPENING, COURSE);
  const card = (from: string, san: string) => cardKey(from, san);
  assert.deepEqual(p.sides.white.map((l) => [l.end, l.cards]), [
    ['c5Nf3 b', [card('c5 w', 'Nf3')]],
    ['Nxh4 b', [card('Qh4 w', 'Nxh4')]],
    ['c5Qh5Nf6 w', [card('root w', 'e4')]],
    ['e5Nf3 b', [card('e5 w', 'Nf3')]],
  ]);
  const black = p.sides.black.find((l) => l.end === 'c5Qh5Nf6 w')!;
  assert.deepEqual(black.cards, [card('e4 b', 'c5'), card('c5Qh5 b', 'Nf6')], "the opponent's mistake and your own moves before it aren't asked");
  assert.deepEqual(dueMoves(black, new Set([card('c5Qh5 b', 'Nf6'), card('c5 w', 'Qh5')])).map((m) => m.san), ['Nf6']);
});

test("a wilting line's branch wilts from its first due move to its leaf, which links to Review", () => {
  const p = plan(OPENING, COURSE);
  const lines = p.sides.black;
  const at = lines.findIndex((l) => l.end === 'c5Qh5Nf6 w');
  const state = { found: true, grown: lines.map((_, i) => i === at), levels: [], unlocked: 1, boss: 'asleep' as const, bloom: false, buds: [], wilting: [at] };
  const view = (...due: string[]) => {
    const tree = worldTree(p, 'black', state, [], new Set(due));
    return { edges: lines[at].edges.map((e) => tree.edges[e][2]), leaf: tree.leaves.find((l) => l.node === p.trees.black.index.get('c5Qh5Nf6 w')) };
  };
  assert.deepEqual(view(cardKey('c5Qh5 b', 'Nf6')).edges, ['grown', 'thorn', 'wilting']);
  assert.deepEqual(view(cardKey('e4 b', 'c5')).edges, ['wilting', 'thorn', 'wilting'], "the opponent's mistake stays a thorn");
  assert.deepEqual(view(cardKey('e4 b', 'c5')).leaf, { node: p.trees.black.index.get('c5Qh5Nf6 w'), state: 'wilting', text: '1... c5 2. Qh5 Nf6', tend: '/review?tend=black&opening=test&line=e4,c5,Qh5,Nf6&campaign' });
});

const progress = () => {
  const db = openDb(':memory:');
  ensureProgressSchema(db);
  ensureDrillSchema(db);
  return db;
};
const learn = (db: ReturnType<typeof openDb>, line: Line) => markSeen(db, line.moves.map((m) => ({ from: m.from_epd, uci: m.uci })));

test("a line says how many of its moves you haven't seen, and how your last drill of it went", () => {
  const db = progress();
  const p = plan(OPENING, COURSE);
  const [first, second] = p.sides.white;
  assert.equal(lineView(db, p, second, 'white').fresh, 3);
  learn(db, first);
  assert.equal(lineView(db, p, second, 'white').fresh, 2, 'it shares 1. e4 with the first line');
  assert.equal(lineView(db, p, first, 'white').drilled, undefined);
  for (const [kind, correct] of [['recall', true], ['why', false]] as const) {
    recordAnswer(db, { session: 'one', opening: 'test', line: first.end, from: 'c5 w', uci: 'Nf3', kind, correct });
  }
  assert.deepEqual(lineView(db, p, first, 'white').drilled, { right: 1, missed: 1 });
  assert.equal(lineView(db, p, first, 'white').drill, '/o/test/drill?side=white&line=e4,c5,Nf3&campaign');
});

test('the next step learns the next line, drills it once learned, and tends wilting lines before a line with new moves', () => {
  const db = progress();
  const p = plan(OPENING, COURSE);
  const lines = p.sides.white;
  const steps = (grown: Line[], due: string[] = [], wins: string[] = []) => {
    const passes: Passes = new Map([['test', new Set(grown.map((l) => l.end))]]);
    const c = campaign([leaf('test')], [{ id: 'test', games: p.games, lines }], 'test', passes, new Map([['test', new Set(wins)]]), new Set(due));
    const brief = (s?: NextStep) => s && (s.kind === 'line' ? `${s.line.fresh ? 'learn' : 'drill'} ${s.line.text}` : s.kind === 'fight' ? `fight ${s.guardian.key}` : s.kind);
    const { now, then } = nextSteps(db, 'white', c, new Set(due), [p]);
    return { now: brief(now), then: brief(then), place: 'place' in now ? now.place : undefined };
  };
  assert.deepEqual(steps([]), { now: 'learn 1... c5 2. Nf3', then: undefined, place: { side: 'white', opening: 'test', name: 'Test', level: 1, lines: 3, grown: 0, guardians: 1 } });
  learn(db, lines[0]);
  assert.equal(steps([]).now, 'drill 1... c5 2. Nf3');

  const wilting = lines[0].cards;
  assert.deepEqual(steps([lines[0]], wilting), { now: 'tend', then: 'learn 1... Qh4 2. Nxh4', place: undefined });
  learn(db, lines[1]);
  assert.deepEqual(steps([lines[0]], wilting), { now: 'drill 1... Qh4 2. Nxh4', then: 'tend', place: { side: 'white', opening: 'test', name: 'Test', level: 1, lines: 3, grown: 1, guardians: 1 } },
    'a learned line is drilled before tending, so tending never comes between learning it and drilling it');

  const qh4 = mistakeKey('e4 b', 'Qh4');
  assert.equal(steps(lines.slice(0, 3)).now, `fight ${qh4}`);
  assert.equal(steps(lines, [], [qh4, BOSS]).now, 'done');
  assert.equal(nextSteps(db, 'white', undefined, new Set(), [p]).now.kind, 'start');
});

test("the campaign says what's left of a line's level, and whether you've learned it", () => {
  const place = { side: 'white' as const, opening: 'test', name: 'Test', level: 1, lines: 3, grown: 1, guardians: 2 };
  assert.equal(growing(place), '1 of 3 lines in level 1 grown');
  assert.equal(growing({ ...place, grown: 2 }), 'The last line in level 1: growing it wakes its 2 guardians');
  assert.equal(growing({ ...place, grown: 2, guardians: 0 }), 'The last line in level 1: growing it clears the level');

  const line = { id: 'test', name: 'Test', text: '', weight: 1, level: 1, fresh: 0, learn: '', drill: '' };
  assert.equal(stageOf({ ...line, fresh: 3 }), 'New: 3 moves to learn');
  assert.equal(stageOf(line), 'Learned: drill it to grow it');
  assert.equal(stageOf({ ...line, drilled: { right: 4, missed: 0 } }), "Learned: your last drill wasn't finished");
  assert.equal(stageOf({ ...line, drilled: { right: 4, missed: 1 } }), 'Learned: your last drill missed 1');
});
