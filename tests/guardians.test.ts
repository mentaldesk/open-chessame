import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { guardianMove, pickTarget, reaching } from '../src/lib/fight.ts';
import { BOSS, boss, miniGuardians, mistakeKey } from '../src/lib/guardians.ts';
import { plans } from '../src/lib/server/campaign.ts';
import { guardianWins, recordGuardianWin } from '../src/lib/server/guardians.ts';
import { OPENINGS } from '../src/lib/server/openings.ts';
import type { MoveKind } from '../src/lib/types.ts';

const m = (uci: string, to: string, kind: MoveKind, level: number, share: number | null = null) => ({ uci, to, kind, level, share });

// You play White. Black answers 1. e4 with c5, e5 (level 2) or the blunder Qh4. After 2. Nf3, Qa5 is a mistake; after e5 Nf3, f6 is.
const MOVES = {
  root: [m('e2e4', 'p1', 'trunk', 1)],
  p1: [m('c7c5', 'p2', 'main', 1, 0.5), m('e7e5', 'p3', 'variant', 2, 0.4), m('d8h4', 'p4', 'blunder', 1, 0.1)],
  p2: [m('g1f3', 'p5', 'main', 1)],
  p3: [m('g1f3', 'p9', 'main', 2)],
  p4: [m('g1h3', 'p8', 'punish', 1)],
  p5: [m('d7d6', 'p6', 'main', 1, 0.9), m('d8a5', 'p7', 'mistake', 1, 0.1)],
  p9: [m('b8c6', 'p10', 'main', 2, 0.9), m('f7f6', 'p11', 'mistake', 2, 0.1)],
};
const QA5 = { from: 'p5', uci: 'd8a5' };
const F6 = { from: 'p9', uci: 'f7f6' };
const QH4 = { from: 'p1', uci: 'd8h4' };
const ROLLS = [0, 0.25, 0.5, 0.75, 0.99];
const plays = (at: string, targets: typeof QA5[], maxLevel: number) =>
  new Set(ROLLS.map((roll) => guardianMove(MOVES, at, targets, reaching(MOVES, targets, maxLevel), maxLevel, roll)?.uci));

test('a guardian steers for its mistake, passing up the others, and plays it when it gets there', () => {
  assert.deepEqual(plays('p1', [QA5], 1), new Set(['c7c5']));
  assert.deepEqual(plays('p5', [QA5], 1), new Set(['d8a5']));
  assert.deepEqual(plays('p1', [F6], 2), new Set(['e7e5']));
});

test('once you play around its mistake, it replies as club players do, mistakes included', () => {
  assert.deepEqual(plays('p5', [F6], 2), new Set(['d7d6', 'd8a5']));
});

test("a guardian keeps to its level's lines, and its line ends where they do", () => {
  assert.deepEqual(plays('p1', [], 1), new Set(['c7c5', 'd8h4']));
  assert.deepEqual(plays('p3', [QA5], 1), new Set([undefined]));
});

test('a boss picks one of the mistakes still within reach, at random', () => {
  const all = [QA5, F6, QH4];
  assert.deepEqual(new Set(ROLLS.map((roll) => pickTarget(MOVES, all, 'p1', 2, roll))), new Set([QA5, F6, QH4]));
  assert.deepEqual(new Set(ROLLS.map((roll) => pickTarget(MOVES, all, 'p2', 2, roll))), new Set([QA5]));
  assert.equal(pickTarget(MOVES, all, 'p6', 2), undefined);
});

test('guardian wins are kept for each opening and side', () => {
  const db = new DatabaseSync(':memory:');
  recordGuardianWin(db, 'italian', 'white', 'a');
  recordGuardianWin(db, 'italian', 'white', 'a');
  recordGuardianWin(db, 'italian', 'white', BOSS);
  recordGuardianWin(db, 'italian', 'black', 'b');
  assert.deepEqual(guardianWins(db, 'italian', 'white'), new Set(['a', BOSS]));
  assert.deepEqual(guardianWins(db, 'italian', 'black'), new Set(['b']));
  assert.deepEqual(guardianWins(db, 'scotch', 'white'), new Set());
});

test("mini-guardians have names that suit their opening, the same each time, no two alike, and none naming its move", () => {
  const keys = Array.from({ length: 126 }, (_, i) => mistakeKey(`position ${i} w`, `e${i % 8}e5`));
  const names = miniGuardians('english', 'white', keys);
  const again = miniGuardians('english', 'white', [...keys].reverse());
  assert.equal(new Set([...names.values()].map((g) => g.name)).size, keys.length);
  assert.deepEqual([...names].map(([k, g]) => [k, g.name]), [...names].map(([k]) => [k, again.get(k)!.name]));
  assert.match(names.get(keys[0])!.name, /^(Albert|Alice|Frederick|Harriet|Edward|Florence|George|Agnes|William|Beatrice|Charles|Matilda|Thomas|Walter) the /);
  assert.match(names.get(keys[0])!.portrait, /^\/theme\/guardians\/kind-sea-/);
  assert.match(miniGuardians('english', 'black', keys).get(keys[0])!.portrait, /^\/theme\/guardians\/kind-forest-/);
  assert.ok([...names.values()].every((g) => !/e\de5/.test(g.name)));
});

test('each opening has its own boss in each realm', () => {
  assert.deepEqual(boss('english', 'white'), { key: BOSS, name: 'Arthur the Lyonesse Kraken', portrait: '/theme/guardians/sea-english.webp' });
  assert.equal(boss('english', 'black').portrait, '/theme/guardians/forest-english.webp');
});

test('every opening has a boss of its own in each realm, and every guardian has a portrait', () => {
  const keys = Array.from({ length: 300 }, (_, i) => `key ${i}`);
  for (const side of ['white', 'black'] as const) {
    const bosses = OPENINGS.map((o) => boss(o.id, side));
    assert.equal(new Set(bosses.map((b) => b.name)).size, OPENINGS.length, `${side} bosses all differ`);
    const portraits = new Set([...bosses, ...OPENINGS.flatMap((o) => [...miniGuardians(o.id, side, keys).values()])].map((g) => g.portrait));
    for (const portrait of portraits) assert.ok(existsSync(`static${portrait}`), portrait);
  }
});

test("in every opening on the course, each mini-guardian has a first name of its own, and none shares its boss's", () => {
  for (const p of plans()) {
    for (const side of ['white', 'black'] as const) {
      const keys = [...new Set(p.sides[side].flatMap((l) => l.mistakes))];
      const firsts = [...miniGuardians(p.id, side, keys).values()].map((g) => g.name.split(' the ')[0]);
      assert.equal(new Set(firsts).size, keys.length, `${p.id} as ${side}`);
      const bossWords = boss(p.id, side).name.split(' ');
      assert.deepEqual(firsts.filter((f) => bossWords.includes(f)), [], `${p.id} as ${side}`);
    }
  }
});
