import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { epd, fen, positionsAlong, startPosition } from '../src/lib/server/chess.ts';
import { openDb } from '../src/lib/server/db.ts';

test('opening an older database marks the cards the Opus check passed on 22 November 2026', () => {
  const dir = mkdtempSync(join(tmpdir(), 'chessame-'));
  const file = join(dir, 'old.db');
  const start = startPosition();
  const old = openDb(file);
  old.exec(`ALTER TABLE explanations DROP COLUMN checked; ALTER TABLE explanations DROP COLUMN critic;
    CREATE TABLE settled (epd TEXT PRIMARY KEY, line TEXT NOT NULL);`);
  old.prepare('INSERT INTO positions VALUES (?, ?, ?, ?, ?)').run('italian', epd(start), fen(start), '[]', null);
  const cards = [
    { uci: 'e2e4', settled: 'e4d5', model: 'sonnet', created: '2026-11-22T05:00:00.000Z' },
    { uci: 'd2d4', settled: '', model: 'opus', created: '2026-11-19T05:00:00.000Z' },
    { uci: 'g1f3', settled: '', model: 'hand', created: '2026-11-22T06:00:00.000Z' },
    { uci: 'c2c4', settled: 'c4d5', model: 'sonnet', created: '2026-11-23T05:00:00.000Z' },
  ];
  for (const card of cards) {
    old.prepare(`INSERT INTO moves (opening, from_epd, uci, san, to_epd, kind, ply, level, eval_cp, best_cp, best_san, loss_cp, pv)
      VALUES ('italian', ?, ?, '', '', 'main', 1, 1, 0, 0, '', 0, '["d7d5"]')`).run(epd(start), card.uci);
    old.prepare("INSERT INTO explanations VALUES (?, ?, '{}', ?, '[]', ?)").run(epd(start), card.uci, card.model, card.created);
    if (card.settled) old.prepare('INSERT INTO settled VALUES (?, ?)').run(epd(positionsAlong(start, [card.uci, 'd7d5']).at(-1)!), card.settled);
  }
  old.close();

  const db = openDb(file);
  assert.deepEqual(db.prepare('SELECT uci, critic, checked FROM explanations ORDER BY uci').all().map((r) => ({ ...r })), [
    { uci: 'c2c4', critic: null, checked: null },
    { uci: 'd2d4', critic: null, checked: null },
    { uci: 'e2e4', critic: 'opus', checked: '2026-11-22T06:14:00.000Z' },
    { uci: 'g1f3', critic: 'opus', checked: '2026-11-22T06:14:00.000Z' },
  ]);
  db.close();
  rmSync(dir, { recursive: true });
});
