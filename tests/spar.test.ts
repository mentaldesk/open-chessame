import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { RECENT, type SparGame, logSpar, sparStats, sparTallies } from '../src/lib/server/spar.ts';

const game = (g: Partial<SparGame>): SparGame => ({
  opening: 'italian', side: 'white', start: 'root', result: 'completed', end: 'leaf', variation: 'Italian Game: Giuoco Piano', ...g,
});

test('Spar games are counted per opening and side', () => {
  const db = new DatabaseSync(':memory:');
  logSpar(db, game({}));
  logSpar(db, game({ result: 'off', end: 'p1', played: 'h2h3' }));
  logSpar(db, game({ side: 'black' }));
  logSpar(db, game({ opening: 'london' }));
  assert.deepEqual(sparTallies(db), {
    italian: { white: { games: 2, completed: 1 }, black: { games: 1, completed: 1 } },
    london: { white: { games: 1, completed: 1 } },
  });
  assert.deepEqual(sparStats(db, 'italian', 'white').all, { games: 2, completed: 1 });
  assert.deepEqual(sparStats(db, 'scotch', 'white').all, { games: 0, completed: 0 });
});

test('where you leave the course lists the most common positions first, with the moves played there', () => {
  const db = new DatabaseSync(':memory:');
  logSpar(db, game({ result: 'off', end: 'p1', played: 'h2h3', variation: 'Italian Game' }));
  logSpar(db, game({ result: 'off', end: 'p2', played: 'a2a3', variation: 'Italian Game' }));
  logSpar(db, game({ result: 'off', end: 'p2', played: 'a2a3', variation: 'Italian Game' }));
  logSpar(db, game({ result: 'off', end: 'p2', played: 'b2b4', variation: 'Italian Game' }));
  logSpar(db, game({}));
  const stats = sparStats(db, 'italian', 'white');
  assert.deepEqual(stats.slips, [
    { epd: 'p2', count: 3, played: [{ uci: 'a2a3', count: 2 }, { uci: 'b2b4', count: 1 }] },
    { epd: 'p1', count: 1, played: [{ uci: 'h2h3', count: 1 }] },
  ]);
  assert.deepEqual(stats.variations, [
    { name: 'Italian Game', games: 4, completed: 0 },
    { name: 'Italian Game: Giuoco Piano', games: 1, completed: 1 },
  ]);
});

test('the recent window covers only the latest games, once there are more than that', (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  const db = new DatabaseSync(':memory:');
  const spar = (g: Partial<SparGame>) => {
    logSpar(db, game(g));
    t.mock.timers.tick(60_000);
  };
  for (let i = 0; i < RECENT; i++) spar({ result: 'off', end: 'p1', played: 'h2h3' });
  assert.equal(sparStats(db, 'italian', 'white').recent, undefined);
  for (let i = 0; i < RECENT; i++) spar({});
  assert.deepEqual(sparStats(db, 'italian', 'white').recent, { games: RECENT, completed: RECENT });
});
