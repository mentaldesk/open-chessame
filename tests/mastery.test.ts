import assert from 'node:assert/strict';
import { test } from 'node:test';
import { counts } from '../src/lib/coaching.ts';
import { epd, moveFromSan, play, startPosition } from '../src/lib/server/chess.ts';
import { recordHelp } from '../src/lib/server/coach.ts';
import { openDb } from '../src/lib/server/db.ts';
import { analyseGames, ensureGamesSchema } from '../src/lib/server/games.ts';
import { ensureProgressSchema } from '../src/lib/server/progress.ts';

test('what a move can count towards, by the help taken before it', () => {
  assert.deepEqual(counts(undefined), { sparred: true, proven: true });
  for (const help of ['hint', 'warning', 'takeback'] as const) assert.deepEqual(counts(help), { sparred: true, proven: false });
  for (const help of ['idea', 'move'] as const) assert.deepEqual(counts(help), { sparred: false, proven: false });
});

test('a coached game counts a course move as Proven, Sparred or neither by the help taken before it', async () => {
  const db = openDb(':memory:');
  ensureGamesSchema(db);
  ensureProgressSchema(db);
  const sans = 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3'.split(' ');
  const course = db.prepare(`INSERT INTO moves (opening, from_epd, uci, san, to_epd, kind, ply, eval_cp, best_cp, best_san, loss_cp, pv)
    VALUES ('italian', ?, ?, ?, ?, ?, ?, 0, 0, '', 0, '[]')`);
  let pos = startPosition();
  const keys: { from: string; uci: string }[] = [];
  for (const [i, san] of sans.entries()) {
    const played = play(pos, moveFromSan(pos, san));
    course.run(epd(pos), played.uci, played.san, epd(played.after), i < 5 ? 'trunk' : 'main', i + 1);
    keys.push({ from: epd(pos), uci: played.uci });
    pos = played.after;
  }
  db.prepare("INSERT INTO games (id, played_at, color, opp_name, result, moves, source) VALUES ('g', '2026-11-24', 'white', 'Maia', 'win', ?, 'app')").run(sans.join(' '));
  recordHelp(db, 'g', 3, 'hint');
  recordHelp(db, 'g', 5, 'idea');

  const mastery = () => keys.filter((_, i) => i % 2 === 0).map((k) =>
    db.prepare('SELECT sparred, proven FROM mastery WHERE from_epd = ? AND uci = ?').get(k.from, k.uci) as { sparred: number; proven: number } | undefined);
  await analyseGames(db);
  const first = mastery();
  await analyseGames(db);
  assert.deepEqual(mastery(), first);
  assert.deepEqual(first.map((m) => m && { ...m }), [
    { sparred: 0, proven: 1 },
    { sparred: 1, proven: 0 },
    undefined,
    { sparred: 0, proven: 1 },
  ]);
});
