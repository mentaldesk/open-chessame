import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, test } from 'node:test';
import { narratorVoice, setNarratorVoice } from '../src/lib/server/speech.ts';
import { ensureProgressSchema, setSetting } from '../src/lib/server/progress.ts';

let db: DatabaseSync;

beforeEach(() => {
  db = new DatabaseSync(':memory:');
  ensureProgressSchema(db);
});

test('there is no voice until one is chosen', () => {
  assert.equal(narratorVoice(db), undefined);
});

test('the chosen voice is kept, and a later choice replaces it', () => {
  setNarratorVoice(db, 'bf_emma');
  assert.equal(narratorVoice(db), 'bf_emma');
  setNarratorVoice(db, 'am_michael');
  assert.equal(narratorVoice(db), 'am_michael');
});

test('a saved voice the app no longer has is ignored', () => {
  setSetting(db, 'narrator_voice', 'xx_retired');
  assert.equal(narratorVoice(db), undefined);
});
