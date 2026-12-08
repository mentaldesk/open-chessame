import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { maiaGuesses, maiaMove, maiaRatings, stopMaia } from '../src/lib/server/maia.ts';
import { maiaModel } from '../src/lib/server/paths.ts';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

test('Maia plays from its own process: its first choice at temperature 0, a draw from its guesses at 1', { skip: !existsSync(maiaModel) && 'run pnpm maia first' }, async (t) => {
  t.after(stopMaia);
  assert.deepEqual(maiaRatings(), [400, 500, 600, 700, 800, 900, 1000, 1100, 1200, 1300, 1400, 1500, 1600, 1700, 1800, 1900]);
  const guesses = await maiaGuesses(1100, START);
  assert.equal(guesses.length, 20);
  assert.ok(guesses.every((g, i) => i === 0 || g.p <= guesses[i - 1].p));
  assert.equal(await maiaMove(1100, START), guesses[0].uci);
  const drawn = new Set(await Promise.all(Array.from({ length: 40 }, () => maiaMove(400, START, 1))));
  assert.ok(drawn.size > 1, [...drawn].join(' '));
  process.env.CHESSAME_MAIA_SEED = '1';
  t.after(() => delete process.env.CHESSAME_MAIA_SEED);
  const seeded = new Set(await Promise.all(Array.from({ length: 10 }, () => maiaMove(400, START, 1))));
  assert.equal(seeded.size, 1, [...seeded].join(' '));
  await assert.rejects(maiaMove(1100, '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1'), /No legal moves/);
});
