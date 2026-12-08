import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { type Chess, fen, flipTurn, moveFromSan, play, startPosition } from '../src/lib/server/chess.ts';
import { threatNote } from '../src/lib/server/threats.ts';

function after(...sans: string[]): Chess {
  let pos = startPosition();
  for (const san of sans) pos = play(pos, moveFromSan(pos, san)).after;
  return pos;
}

const ITALIAN = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6', 'd4', 'exd4', 'cxd4', 'Bb4+', 'Nc3', 'Nxe4'];

test('a threat the engine found is told as what the other side would win if nothing were done', () => {
  const pos = after(...ITALIAN, 'O-O', 'Bxc3', 'd5');
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE cache (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  assert.equal(threatNote(db, pos), '');
  db.prepare('INSERT INTO cache (key, value) VALUES (?, ?)').run(`sf:10:${fen(flipTurn(pos)!)}:`, JSON.stringify([{ uci: 'd5c6', cp: -100, pv: ['d5c6'] }]));
  assert.equal(threatNote(db, pos), "if Black did nothing, White would win material with dxc6, taking the knight on c6 (3 pawns' worth)");
});
