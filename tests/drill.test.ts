import assert from 'node:assert/strict';
import { test } from 'node:test';
import { drillQuestions, drillSteps, epdOf, graspOf, questionText, reachNote, skipFor } from '../src/lib/drill.ts';
import { stepsTo } from '../src/lib/line.ts';
import { epd, fen, moveFromSan, play, startPosition } from '../src/lib/server/chess.ts';
import type { Explanation, MoveKind, Tree, TreeMove } from '../src/lib/types.ts';

type Spec = { from: string; to: string; kind: MoveKind; card?: boolean; mastery?: number; why?: boolean; share?: number };

/** A tree named by the positions its moves reach; each move's UCI and SAN are the name of the position it reaches. */
function tree(specs: Spec[], start = 'R'): Tree {
  const paths: Record<string, string[]> = { R: [] };
  const moves: Record<string, TreeMove[]> = {};
  for (const s of specs) {
    paths[s.to] ??= [...paths[s.from], s.to];
    const explanation = s.why ? ({ quiz_question: `Why ${s.to}?`, quiz_answer: 'Because.', idea: '', punish: `${s.to} loses.` } as Explanation) : null;
    (moves[s.from] ??= []).push({
      uci: s.to, san: s.to, from: s.from, to: s.to, kind: s.kind, level: 1, ply: paths[s.to].length, share: s.share ?? null,
      mastery: s.mastery ?? 0, card: s.card ?? false, flagged: false, explanation,
    } as TreeMove);
  }
  const positions = Object.fromEntries(Object.entries(paths).map(([key, path]) => [key, { name: null, path } as unknown as Tree['positions'][string]]));
  return { opening: { id: 'x', name: 'X' }, side: 'black', root: 'R', start, positions, links: {}, moves, levels: 1 };
}

const line: Spec[] = [
  { from: 'R', to: 'A', kind: 'trunk' },
  { from: 'A', to: 'B', kind: 'trunk', card: true, why: true },
  { from: 'B', to: 'C', kind: 'main' },
  { from: 'C', to: 'D', kind: 'main', card: true, why: true },
  { from: 'D', to: 'E', kind: 'main' },
  { from: 'E', to: 'F', kind: 'main', card: true, why: true, mastery: 2 },
];

test('a drill covers the learner’s moves past the opening’s defining moves', () => {
  const t = tree(line, 'B');
  assert.deepEqual(drillSteps(t, stepsTo(t, 'F')).map((s) => s.move.san), ['D', 'F']);
  const whole = tree(line, 'F');
  assert.deepEqual(drillSteps(whole, stepsTo(whole, 'F')).map((s) => s.move.san), ['B', 'D', 'F'], 'all of them when the line is no longer than the defining moves');
});

test('a skip-it question uses the most played mistake that has a punishment', () => {
  const t = tree([
    ...line,
    { from: 'C', to: 'X', kind: 'mistake', share: 0.3, mastery: 1 },
    { from: 'C', to: 'Y', kind: 'blunder', share: 0.1, mastery: 1 },
    { from: 'Y', to: 'Y1', kind: 'punish' },
    { from: 'Y1', to: 'Y2', kind: 'punish' },
    { from: 'E', to: 'Z', kind: 'blunder', share: 0.2, mastery: 1 },
  ]);
  const [, d] = stepsTo(t, 'F').filter((s) => s.move.card);
  assert.equal(skipFor(t, d)?.error.san, 'Y', 'X has no punishment to find');
  const [, , f] = stepsTo(t, 'F').filter((s) => s.move.card);
  assert.equal(skipFor(t, f), undefined);
});

test('a skip-it question only asks about a mistake you have seen in Learn', () => {
  const ask = (seen: [number, number]) => {
    const t = tree([
      ...line,
      { from: 'C', to: 'X', kind: 'blunder', share: 0.3, mastery: seen[0] },
      { from: 'X', to: 'X1', kind: 'punish' },
      { from: 'C', to: 'Y', kind: 'blunder', share: 0.1, mastery: seen[1] },
      { from: 'Y', to: 'Y1', kind: 'punish' },
    ]);
    return skipFor(t, stepsTo(t, 'F').filter((s) => s.move.card)[1])?.error.san;
  };
  assert.equal(ask([0, 0]), undefined);
  assert.equal(ask([0, 1]), 'Y');
  assert.equal(ask([1, 1]), 'X');
});

test('the drill asks every move, then why and skip-it questions in line order', () => {
  const t = tree([...line, { from: 'C', to: 'Y', kind: 'blunder', mastery: 1 }, { from: 'Y', to: 'Y1', kind: 'punish' }]);
  const asked = drillQuestions(t, stepsTo(t, 'F')).map((q) => `${q.kind} ${q.step.move.san}`);
  assert.deepEqual(asked, ['recall B', 'recall D', 'recall F', 'why B', 'why D', 'skip D', 'why F']);
});

test('why-questions go to moves not yet understood first, three at most', () => {
  const specs: Spec[] = [{ from: 'R', to: 'A', kind: 'main', card: true, why: true, mastery: 2 }];
  for (const [from, to] of [['A', 'B'], ['B', 'C'], ['C', 'D']]) specs.push({ from, to, kind: 'main', card: true, why: true });
  const t = tree(specs, 'R');
  const why = drillQuestions(t, stepsTo(t, 'D')).filter((q) => q.kind === 'why').map((q) => q.step.move.san);
  assert.deepEqual(why, ['B', 'C', 'D']);
});

test('a why-question that can’t be asked makes room for another', () => {
  const specs: Spec[] = [{ from: 'R', to: 'A', kind: 'main', card: true, why: true, mastery: 2 }];
  for (const [from, to] of [['A', 'B'], ['B', 'C'], ['C', 'D']]) specs.push({ from, to, kind: 'main', card: true, why: true });
  const t = tree(specs, 'R');
  const why = drillQuestions(t, stepsTo(t, 'D'), (s) => s.move.san !== 'B').filter((q) => q.kind === 'why').map((q) => q.step.move.san);
  assert.deepEqual(why, ['A', 'C', 'D']);
});

test('each kind of question says what it asks', () => {
  const t = tree([...line, { from: 'C', to: 'Y', kind: 'blunder', mastery: 1 }, { from: 'Y', to: 'Y1', kind: 'punish' }]);
  const steps = stepsTo(t, 'F');
  const asked = drillQuestions(t, steps).map((q) => questionText(t, steps, q));
  assert.deepEqual(asked.slice(0, 3), ['After 1. A, play Black’s move.', 'After 2. C, play Black’s move.', 'After 3. E, play Black’s move.']);
  assert.ok(asked.includes('Why B?'));
  assert.ok(asked.includes('Black plays 2... Y instead of 2... D. You’re White now: how do you punish it?'));
});

test('the moves on the way to a position are noted when they leave the course or are known mistakes', () => {
  const t = tree([...line, { from: 'C', to: 'Y', kind: 'blunder', why: true }, { from: 'B', to: 'C2', kind: 'variant', share: 0.4 }]);
  t.moves.B[0].share = 0.5;
  const none = new Set<string>();
  assert.equal(reachNote(t, {}, none, 'C', 'D', 'D', 4, 'D'), undefined, 'a course move');
  assert.deepEqual(reachNote(t, {}, none, 'C', 'Y', 'Y', 4, 'Y'), { text: '2... Y is a blunder the course warns about. Y loses.', flag: true });
  assert.deepEqual(reachNote(t, { Q: 'Petrov Defence' }, none, 'B', 'Q', 'Nf6', 3, 'Q'), { text: '2. Nf6 leaves the course for the Petrov Defence. Here the course plays 2. C or 2. C2.', flag: true });
  assert.equal(reachNote(t, {}, new Set(['Y']), 'C', 'Y', 'Y', 4, 'Y'), undefined, 'a mistake on the way the course itself goes');
  assert.equal(reachNote(t, {}, none, 'B', 'D', 'D', 3, 'D'), undefined, 'a transposition to another course position');
  assert.deepEqual(reachNote(t, {}, none, 'Q', 'E', 'E', 4, 'E'), { text: '2... E brings the game back onto the course.', flag: false });
  assert.equal(reachNote(t, {}, none, 'Q', 'Q2', 'Q2', 4, 'Q2'), undefined, 'still off the course');
});

test('grasp is missed without the move, unsure without the reason', () => {
  assert.equal(graspOf({ recall: true, why: true }), 'solid');
  assert.equal(graspOf({ recall: true }), 'solid');
  assert.equal(graspOf({ recall: true, skip: false }), 'unsure');
  assert.equal(graspOf({ recall: false, why: true }), 'missed');
});

test('the browser’s position key matches the stored one, en passant included', () => {
  let pos = startPosition();
  for (const san of ['e4', 'a6', 'e5', 'd5']) {
    pos = play(pos, moveFromSan(pos, san)).after;
    assert.equal(epdOf(fen(pos)), epd(pos));
  }
  assert.match(epd(pos), / d6$/);
});
