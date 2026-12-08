import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { type AnswerKind, ensureDrillSchema, finishDrill, linePasses, recordAnswer } from '../src/lib/server/drills.ts';
import { ensureProgressSchema } from '../src/lib/server/progress.ts';

function drilled(answers: [AnswerKind, boolean][], session = 'one', side: 'white' | 'black' = 'white') {
  const db = new DatabaseSync(':memory:');
  ensureProgressSchema(db);
  ensureDrillSchema(db);
  answers.forEach(([kind, correct], i) => recordAnswer(db, { session, opening: 'italian', line: 'end', from: `pos${i}`, uci: 'e2e4', kind, correct }));
  return { db, finish: (questions = answers.length) => finishDrill(db, { session, opening: 'italian', line: 'end', side, questions }) };
}

test('a drill with every question right first time passes its line', () => {
  const { db, finish } = drilled([['recall', true], ['recall', true], ['why', true], ['skip', true]]);
  assert.equal(finish(), true);
  assert.deepEqual(Object.keys(linePasses(db, 'italian', 'white')), ['end']);
});

test('one wrong first answer means no pass', () => {
  const { db, finish } = drilled([['recall', true], ['why', false]]);
  assert.equal(finish(), false);
  assert.deepEqual(linePasses(db, 'italian', 'white'), {});
});

test('a drill stopped before its last question is not a pass', () => {
  const { db, finish } = drilled([['recall', true], ['recall', true]]);
  assert.equal(finish(3), false);
  assert.deepEqual(linePasses(db, 'italian', 'white'), {});
});

test('a pass belongs to the side the line was drilled as', () => {
  const { db, finish } = drilled([['recall', true]], 'one', 'black');
  finish();
  assert.deepEqual(linePasses(db, 'italian', 'white'), {});
  assert.deepEqual(Object.keys(linePasses(db, 'italian', 'black')), ['end']);
});
