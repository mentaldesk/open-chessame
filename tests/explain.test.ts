import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, beforeEach, test } from 'node:test';
import { openDb } from '../src/lib/server/db.ts';
import { sharedEngine } from '../src/lib/server/engine.ts';
import { ensureGamesSchema } from '../src/lib/server/games.ts';
import { reviewGame } from '../src/lib/server/play.ts';
import { explainAll, explainSlip, gameSlips } from '../src/lib/server/slips.ts';

const bin = mkdtempSync(join(tmpdir(), 'fake-claude-'));
const calls = join(bin, 'calls');
const replies = {
  beats: { beats: [{ say: 'Nf6 leaves f7 to the queen.', line: 'played', upto: '', arrows: [], squares: [] }] },
  problems: { problems: [] },
  theme: { theme: 'other' },
};
writeFileSync(join(bin, 'claude'), `#!/usr/bin/env node
const fs = require('node:fs');
const kind = Object.keys(JSON.parse(process.argv[process.argv.indexOf('--json-schema') + 1]).properties)[0];
fs.appendFileSync(${JSON.stringify(calls)}, kind + '\\n');
process.stdin.resume();
process.stdin.on('end', () => setTimeout(() => console.log(JSON.stringify({ structured_output: ${JSON.stringify(replies)}[kind] })), 300));
`);
chmodSync(join(bin, 'claude'), 0o755);
process.env.PATH = `${bin}:${process.env.PATH}`;

const called = () => (existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n') : []);

async function gameDb(result: string, moves: string, color = 'black') {
  const db = openDb(':memory:');
  ensureGamesSchema(db);
  db.prepare("INSERT INTO games (id, played_at, color, opp_name, result, moves) VALUES ('g', '2026-11-24', ?, 'Maia', ?, ?)").run(color, result, moves);
  await reviewGame(db, 'g');
  return db;
}

beforeEach(() => rmSync(calls, { force: true }));
after(() => sharedEngine().quit());

test('a click during the background run shares its Claude call', async () => {
  const db = await gameDb('loss', 'e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7#');
  const background = explainAll(db);
  while (!called().length) await new Promise((r) => setTimeout(r, 20));
  const clicked = await explainSlip(db, 'g', 6);
  assert.equal(await background, 1);
  assert.deepEqual(called(), ['beats', 'problems', 'theme']);
  assert.deepEqual(clicked.beats.map((b) => b.say), ['Nf6 leaves f7 to the queen.']);
});

test('opening a game just finished while the background run sorts out its slips', async () => {
  const db = await gameDb('loss', 'e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7#');
  const [slips] = await Promise.all([gameSlips(db, 'g'), explainAll(db)]);
  assert.ok(slips.some((s) => s.ply === 6));
});

test('slips stored by an older verdict are worked out again, keeping their practice cards', async () => {
  const db = await gameDb('loss', 'e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7#');
  const [slip] = await gameSlips(db, 'g');
  const stale = (summary: string) => db.prepare(`UPDATE game_slips SET summary = ?, explanation = '{"beats":[]}', theme = 'other', card = 'c', due = '2026-12-01', verdict_version = 1`).run(summary);
  const row = () => ({ ...db.prepare('SELECT summary, explanation, theme, card, due FROM game_slips WHERE ply = ?').get(slip.ply) });
  stale('An older verdict.');
  await gameSlips(db, 'g');
  assert.deepEqual(row(), { summary: slip.summary, explanation: null, theme: null, card: 'c', due: '2026-12-01' });
  stale(slip.summary);
  await gameSlips(db, 'g');
  assert.deepEqual(row(), { summary: slip.summary, explanation: '{"beats":[]}', theme: 'other', card: 'c', due: '2026-12-01' });
});

test('the background run leaves games still being played', async () => {
  const db = await gameDb('unfinished', 'e4 e5 Bc4 Nc6 Qh5 Nf6');
  assert.equal(await explainAll(db), 0);
  assert.deepEqual(called(), []);
});

test("the background run leaves the opponent's mistakes", async () => {
  const db = await gameDb('win', 'e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7#', 'white');
  assert.equal(await explainAll(db), 0);
  assert.deepEqual(called(), []);
});
