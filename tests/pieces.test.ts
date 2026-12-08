import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { PIECE_SETS } from '../src/lib/pieces.ts';
import { openDb } from '../src/lib/server/db.ts';
import { pieceSet, setPieceSet } from '../src/lib/server/pieces.ts';
import { ensureProgressSchema, setSetting } from '../src/lib/server/progress.ts';

test('pieces are painted until another set is chosen, and an unknown saved set falls back to painted', () => {
  const db = openDb(':memory:');
  ensureProgressSchema(db);
  assert.equal(pieceSet(db), 'painted');
  setPieceSet(db, 'recoloured');
  assert.equal(pieceSet(db), 'recoloured');
  setSetting(db, 'pieces', 'cburnett');
  assert.equal(pieceSet(db), 'painted');
});

test('every set has all twelve pieces', () => {
  for (const set of PIECE_SETS)
    for (const colour of 'wb')
      for (const role of ['pawn', 'knight', 'bishop', 'rook', 'queen', 'king'])
        assert.ok(existsSync(`static/theme/pieces/${set.id}/${colour}${role}.webp`), `${set.id} ${colour}${role}`);
});
