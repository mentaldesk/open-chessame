import assert from 'node:assert/strict';
import { test } from 'node:test';
import { epd, moveFromSan, play, startPosition } from '../src/lib/server/chess.ts';
import { courseLine, learnRatings, lineFrom, lineThrough, offCourseText, playedByLearner, sparredMoves, stepsTo } from '../src/lib/line.ts';
import { playUci } from '../src/lib/play.ts';
import type { MoveKind, Tree } from '../src/lib/types.ts';

type Line = { level: number; sans: string[]; kinds?: Record<number, MoveKind> };

function treeOf(side: 'white' | 'black', lines: Line[], trunk = 0): Tree {
  const root = epd(startPosition());
  const tree: Tree = { opening: { id: 'test', name: 'Test' }, side, root, start: root, positions: {}, links: {}, moves: {}, levels: 1 };
  tree.positions[root] = { fen: '', turn: 'white', check: false, name: null, dests: {}, path: [] };
  for (const line of lines) {
    let pos = startPosition();
    let path: string[] = [];
    for (const [i, san] of line.sans.entries()) {
      const from = epd(pos);
      const played = play(pos, moveFromSan(pos, san));
      pos = played.after;
      path = [...path, played.uci];
      const to = epd(pos);
      tree.positions[to] ??= { fen: '', turn: pos.turn, check: false, name: null, dests: {}, path };
      if (i + 1 === trunk) tree.start = to;
      const list = (tree.moves[from] ??= []);
      if (list.some((m) => m.uci === played.uci)) continue;
      list.push({
        uci: played.uci, san, from, to, kind: line.kinds?.[i] ?? (i < trunk ? 'trunk' : 'main'), level: line.level, ply: i + 1,
        share: null, eval: 0, loss: 0, explanation: null, narrated: false, flagged: false, mastery: 0,
        by: i % 2 ? 'black' : 'white', learnable: true, card: (i % 2 ? 'black' : 'white') === side,
      });
      tree.levels = Math.max(tree.levels, line.level);
    }
  }
  return tree;
}

const italian = () => treeOf('white', [
  { level: 1, sans: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3'] },
  { level: 2, sans: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'd3'] },
  { level: 2, sans: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5'], kinds: { 6: 'mistake' } },
], 5);

test('a line through a position continues it with a sound move, at the lowest level that has one', () => {
  const tree = italian();
  const twoKnights = endOf(tree, ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6']);
  const line = lineThrough(tree, twoKnights);
  assert.equal(line?.level, 2);
  assert.deepEqual(line?.steps.map((s) => s.move.san), ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'd3']);
  assert.equal(lineThrough(tree, tree.root)?.level, 1);
  assert.equal(lineThrough(tree, 'not a position'), undefined);
});

test('Spar credits your moves from wherever the game started', () => {
  const tree = italian();
  const line = stepsTo(tree, endOf(tree, ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3']));
  assert.deepEqual(sparredMoves(tree, line, tree.root).map((s) => s.move.san), ['e4', 'Nf3', 'Bc4', 'c3']);
  assert.deepEqual(sparredMoves(tree, line, tree.start).map((s) => s.move.san), ['c3']);
});

test('leaving the course names the opening and every course move, most played first', () => {
  const tree = italian();
  const at = endOf(tree, ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6']);
  tree.positions[endOf(tree, ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'])].name = 'Italian Game';
  tree.positions[at].name = 'Italian Game: Two Knights Defense';
  tree.moves[at].find((m) => m.san === 'd3')!.share = 0.4;
  tree.moves[at].push({ ...tree.moves[at][0], san: 'O-O', uci: 'e1g1', kind: 'variant', share: 0.25 });
  tree.moves[at].push({ ...tree.moves[at][0], san: 'Nc3', uci: 'b1c3', kind: 'variant', share: 0.5 });
  const steps = stepsTo(tree, at);
  assert.equal(offCourseText(tree, steps, 'h3', false),
    "h3 isn't part of the Italian Game: Two Knights Defense. Here White usually plays Nc3 (50%), d3 (40%) or O-O (25%).");
  assert.equal(offCourseText(tree, steps, 'Ng5', true),
    'Ng5 is a known mistake. Here White usually plays Nc3 (50%), d3 (40%) or O-O (25%).');
});

test('before the opening is reached, leaving it names the course', () => {
  const tree = italian();
  tree.positions[endOf(tree, ['e4', 'e5'])].name = "King's Pawn Game";
  assert.equal(offCourseText(tree, stepsTo(tree, endOf(tree, ['e4', 'e5'])), 'd4', false), "d4 isn't part of the Test. Here White plays Nf3.");
});

test('a move outside the tree is played in the browser', () => {
  const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  assert.equal(playUci(start, 'g1f3')?.san, 'Nf3');
  assert.equal(playUci(start, 'e2e5'), undefined);
  const castle = playUci('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', 'e1g1');
  assert.equal(castle?.san, 'O-O');
  assert.equal(castle?.position.turn, 'black');
  const promoted = playUci('8/4P3/8/8/8/8/8/k6K w - - 0 1', 'e7e8');
  assert.equal(promoted?.san, 'e8=Q');
  assert.equal(promoted?.uci, 'e7e8q');
});

function endOf(tree: Tree, sans: string[]) {
  let pos = startPosition();
  for (const san of sans) pos = play(pos, moveFromSan(pos, san)).after;
  const key = epd(pos);
  assert.ok(tree.positions[key]);
  return key;
}

test("the coach's course line follows the course's sound moves after the suggested one", () => {
  const tree = italian();
  const afterE5 = endOf(tree, ['e4', 'e5']);
  assert.deepEqual(courseLine(tree, afterE5, 'g1f3', 3), ['b8c6', 'f1c4', 'f8c5']);
  const twoKnights = endOf(tree, ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6']);
  assert.deepEqual(courseLine(tree, twoKnights, 'd2d3'), []);
  assert.deepEqual(courseLine(tree, tree.root, 'a2a3'), []);
});

test('a line given as moves is followed exactly, and refused when the course lacks a move', () => {
  const tree = italian();
  assert.deepEqual(lineFrom(tree, 'e2e4,e7e5,g1f3,b8c6,f1c4,g8f6,d2d3')?.map((s) => s.move.san), ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'd3']);
  assert.equal(lineFrom(tree, 'e2e4,e7e5,d2d4'), undefined);
  assert.equal(lineFrom(tree, null), undefined);
});

const shilling = () => {
  const punish = { 6: 'punish', 7: 'punish', 8: 'punish', 9: 'punish', 10: 'punish' } as const;
  const tree = treeOf('white', [{ level: 1, sans: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nd4', 'Nxe5', 'Qg5', 'Nxf7', 'Qxg2', 'Rf1'], kinds: { 5: 'mistake', ...punish } }]);
  for (const m of Object.values(tree.moves).flat()) if (m.kind === 'mistake' || (m.kind === 'punish' && m.ply > 7)) m.card = m.learnable = false;
  return { tree, steps: stepsTo(tree, endOf(tree, ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nd4', 'Nxe5', 'Qg5', 'Nxf7', 'Qxg2', 'Rf1'])) };
};

test('Learn leaves every move of a punishment to the learner, not just the first', () => {
  const { tree, steps } = shilling();
  assert.deepEqual(steps.filter((s) => playedByLearner(tree, s)).map((s) => s.move.san), ['e4', 'Nf3', 'Bc4', 'Nxe5', 'Nxf7', 'Rf1']);
});

test('a miss later in a punishment counts against its first move, the only one with a card', () => {
  const { tree, steps } = shilling();
  const rated = (missed: Record<number, boolean>) => learnRatings(tree, steps, missed).map((r) => `${r.step.move.san} ${r.rating}`);
  assert.deepEqual(rated({}), ['e4 3', 'Nf3 3', 'Bc4 3', 'Nxe5 3']);
  assert.deepEqual(rated({ 8: true }), ['e4 3', 'Nf3 3', 'Bc4 3', 'Nxe5 1']);
  assert.deepEqual(rated({ 2: true, 10: true }), ['e4 3', 'Nf3 1', 'Bc4 3', 'Nxe5 1']);
});
