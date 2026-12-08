import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, beforeEach, test } from 'node:test';
import { epd, fen as fenOf, fromFen } from '../src/lib/server/chess.ts';
import { callout, coachNote, coachSettings, coachShow, courseNote, dangerOf, ensureCoachSchema, helpTaken, hintFor, judge, lookAt, movesOfKind, phaseOf, recordHelp, setCoachSettings, soundAdvice } from '../src/lib/server/coach.ts';
import { openDb } from '../src/lib/server/db.ts';
import { sharedEngine } from '../src/lib/server/engine.ts';
import { newGame, playMove, replay, reviewLine, takeBack, tookHelp } from '../src/lib/server/play.ts';
import { ADVICE, goneWith } from '../src/lib/coaching.ts';
import { ensureProgressSchema } from '../src/lib/server/progress.ts';

const bin = mkdtempSync(join(tmpdir(), 'fake-claude-'));
const calls = join(bin, 'calls');
const replies = {
  idea: { idea: 'Your queen can guard the pawn their queen is aiming at.', point: 'Qf3 guards f2 and stops the mate.', beats: [{ say: 'Qf3 guards f2.', line: 'best', upto: 'Qf3', arrows: ['f3f2'], squares: [] }] },
  problems: { problems: [] },
};
writeFileSync(join(bin, 'claude'), `#!/usr/bin/env node
const fs = require('node:fs');
const kind = Object.keys(JSON.parse(process.argv[process.argv.indexOf('--json-schema') + 1]).properties)[0];
fs.appendFileSync(${JSON.stringify(calls)}, kind + '\\n');
process.stdin.resume();
process.stdin.on('end', () => console.log(JSON.stringify({ structured_output: ${JSON.stringify(replies)}[kind] })));
`);
chmodSync(join(bin, 'claude'), 0o755);
process.env.PATH = `${bin}:${process.env.PATH}`;
const called = () => (existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n') : []);

beforeEach(() => rmSync(calls, { force: true }));
after(() => sharedEngine().quit());

const MATE_THREAT = 'r1b1k1nr/pppp1ppp/2n5/2b1p3/2B1P2q/2N5/PPPP1PPP/R1BQK1NR w KQkq - 6 5';

test('the phase of the game', () => {
  assert.equal(phaseOf(fromFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')), 'opening');
  assert.equal(phaseOf(fromFen('r4rk1/pp2qppp/2n1bn2/2bpp3/4P3/2NP1N2/PPPBBPPP/R2Q1RK1 w - - 0 14')), 'middlegame');
  assert.equal(phaseOf(fromFen('8/5pk1/6p1/8/3R4/6P1/r4PK1/8 w - - 0 40')), 'endgame');
});

test('a quiet position gets a general hint and no offer', async () => {
  const db = openDb(':memory:');
  const look = await lookAt(db, fromFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'));
  assert.equal(look.at, 'quiet');
  assert.deepEqual(look.stakes, []);
  assert.equal(look.hint, 'Nothing is under threat. Take a share of the centre with a pawn.');
});

test('a threat of checkmate comes first in the hint', async () => {
  const look = await lookAt(openDb(':memory:'), fromFen(MATE_THREAT));
  assert.equal(look.stakes[0].kind, 'mate-threat');
  assert.equal(look.at, 'some');
  assert.equal(look.hint, 'Your opponent is threatening checkmate. Find a way to stop it.');
});

test('taking back a piece just lost is a recapture, not winning material', async () => {
  const db = openDb(':memory:');
  const now = fromFen('r1bqk1nr/pppp1ppp/2n5/4p3/2B1P3/2b2N2/PPPP1PPP/R1BQK2R w KQkq - 0 5');
  const before = fromFen('r1bqk1nr/pppp1ppp/2n5/4p3/1bB1P3/2N2N2/PPPP1PPP/R1BQK2R b KQkq - 5 4');
  const stakes = (await lookAt(db, now, { before })).stakes.map((s) => s.kind);
  assert.equal(stakes[0], 'recapture');
  assert.ok(!stakes.includes('win'));
  assert.equal((await lookAt(db, now)).stakes[0].kind, 'win');
});

test('with nothing at stake the hint is what the player has still to do', () => {
  const hint = (fen: string) => hintFor([], fromFen(fen));
  assert.equal(hint('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2'), "Nothing is under threat. Bring out a piece you haven't moved yet.");
  assert.equal(hint('r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQK2R w KQkq - 1 5'), "Nothing is under threat. Bring out a piece you haven't moved yet.");
  assert.equal(hint('r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2NP1N2/PPPB1PPP/R2QK2R w KQkq - 1 6'), 'Nothing is under threat. Think about getting your king castled.');
  assert.equal(hint('r1bq1rk1/pppp1ppp/2n2n2/2b1p3/2B1P3/2NP1N2/PPPB1PPP/R2Q1RK1 w - - 1 7'), 'Nothing is under threat. Find your least active piece and give it a better square.');
  assert.equal(hint('8/5pk1/6p1/8/3R4/6P1/r4PK1/8 w - - 0 40'), 'Nothing is under threat. In the endgame your king is a strong piece, so think about bringing it forward.');
});

test("with nothing at stake the hint follows the kind of move the engine prefers", () => {
  const pos = fromFen('r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R w KQkq - 1 5');
  assert.equal(hintFor([], pos, 'c2c3'), 'Nothing is under threat. Look for a pawn move that gives your pieces more room.');
  assert.equal(hintFor([], pos, 'e1g1'), 'Nothing is under threat. Think about getting your king castled.');
  assert.equal(hintFor([], pos, 'b1c3'), "Nothing is under threat. Bring out a piece you haven't moved yet.");
  assert.equal(hintFor([], pos, 'd1e2'), 'Nothing is under threat. Find your least active piece and give it a better square.');
});

test('the help recorded for a move is the most the coach gave away', () => {
  const db = openDb(':memory:');
  recordHelp(db, 'g', 3, 'hint');
  recordHelp(db, 'g', 3, 'move');
  recordHelp(db, 'g', 3, 'idea');
  recordHelp(db, 'g', 5, 'hint');
  assert.deepEqual(helpTaken(db, 'g'), { 3: 'move', 5: 'hint' });
});

test('help goes towards the move the player is about to play, and only on their turn', () => {
  const db = openDb(':memory:');
  const game = newGame(db, { color: 'white', level: 4, coaching: 1 });
  assert.equal(game.coaching, 1);
  tookHelp(db, game.id, 'hint');
  playMove(db, game.id, 'e2e4');
  assert.throws(() => tookHelp(db, game.id, 'idea'), /not your move/);
  assert.deepEqual(helpTaken(db, game.id), { 1: 'hint' });
});

test('a note kept from before the move had its own short text is written again', async () => {
  const db = openDb(':memory:');
  ensureCoachSchema(db);
  const pos = fromFen(MATE_THREAT);
  db.prepare("INSERT INTO coach_notes (epd, uci, body) VALUES (?, 'd1f3', ?)").run(epd(pos), JSON.stringify({ idea: 'old', beats: [], problems: [], lines: { played: [], better: [] } }));
  const note = await coachNote(db, MATE_THREAT, { uci: 'd1f3' });
  assert.equal(note.point, replies.idea.point);
  assert.deepEqual(called(), ['idea', 'problems']);
});

test('the idea and the move are written once, checked, and kept', async () => {
  const db = openDb(':memory:');
  const [first, second] = await Promise.all([coachNote(db, MATE_THREAT), coachNote(db, MATE_THREAT)]);
  assert.deepEqual(called(), ['idea', 'problems']);
  assert.equal(first.san, 'Qf3');
  assert.equal(first.idea, replies.idea.idea);
  assert.equal(first.point, replies.idea.point);
  assert.deepEqual(second, first);
  assert.deepEqual(first.beats[0].shapes, [{ orig: 'f3', dest: 'f2', brush: 'green' }]);
  await coachNote(db, MATE_THREAT);
  assert.equal(called().length, 2);
  const show = coachShow(db, MATE_THREAT, first.uci);
  assert.equal(show?.lines.played[0].san, 'Qf3');
});

test('a blunder is called out for either side, saying what it lost or gave away', async () => {
  const db = openDb(':memory:');
  const before = 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3';
  assert.deepEqual(await judge(db, before, 'g8f6', 'black'), { mark: 'blunder', text: 'That was a blunder: it allows a forced checkmate.', course: '' });
  assert.deepEqual(await judge(db, before, 'g8f6', 'white'), { mark: 'blunder', text: 'Black has just blundered: there is a forced checkmate for you now.', course: '' });
  assert.equal((await judge(db, before, 'g7g6', 'black')).text, '');
});

test('call-outs by kind of slip', () => {
  assert.equal(callout({ kind: 'material', cost: 'a knight' }, 'blunder', true, 'white'), 'That was a blunder: it loses a knight.');
  assert.equal(callout({ kind: 'material', cost: 'a rook for a bishop' }, 'blunder', false, 'black'), 'Black has just blundered: it loses a rook for a bishop.');
  assert.equal(callout({ kind: 'missed', cost: 'a queen' }, 'mistake', true, 'white'), 'That was a mistake: it misses the chance to win a queen.');
  assert.equal(callout({ kind: 'missed' }, 'blunder', false, 'white'), 'White has just blundered, missing a forced checkmate.');
  assert.equal(callout({ kind: 'positional' }, 'mistake', false, 'white'), 'White has just made a mistake: their position is worse now.');
});

test("taking back undoes the player's move and Maia's reply, and counts towards the move played instead", () => {
  const db = openDb(':memory:');
  const game = newGame(db, { color: 'black', level: 4, opening: 'italian', coaching: 2 });
  const ply = game.sans.length + 1;
  playMove(db, game.id, 'g8f6');
  const back = takeBack(db, game.id);
  assert.deepEqual(back.sans, game.sans);
  assert.deepEqual(helpTaken(db, game.id), { [ply]: 'takeback' });
  const fresh = openDb(':memory:');
  assert.throws(() => takeBack(fresh, newGame(fresh, { color: 'white', level: 4 }).id), /no move to take back/);
});

test('the offer waits a minute unless set otherwise', () => {
  const db = openDb(':memory:');
  ensureProgressSchema(db);
  assert.deepEqual(coachSettings(db), { level: 1, offerAfter: 60 });
  setCoachSettings(db, { level: 2, offerAfter: 45 });
  assert.deepEqual(coachSettings(db), { level: 2, offerAfter: 45 });
});

test("the opponent's move is commented on when the piece it moved threatens something", async () => {
  const db = openDb(':memory:');
  const before = fromFen('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2');
  const look = await lookAt(db, fromFen('rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2'), { before });
  assert.equal(look.comment, "White's Nf3 threatens Nxe5, winning material.");
});

test('a quiet move is not called a threat when the material falls only later in the line', async () => {
  const db = openDb(':memory:');
  const { positions } = replay('e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 Nxf7 Kxf7 Qf3+ Qf6'.split(' '));
  for (const ply of [12, 14]) {
    const look = await lookAt(db, positions[ply], { before: positions[ply - 1] });
    assert.equal(look.comment, undefined);
    assert.ok(!look.stakes.some((s) => s.kind === 'threat' || s.kind === 'hanging'));
  }
});

test('a threat that wins material a move later names the move that wins it', async () => {
  const before = fromFen('r3k3/pp3ppp/8/8/8/2N5/PP3PPP/2B3K1 w - - 0 1');
  const look = await lookAt(openDb(':memory:'), fromFen('r3k3/pp3ppp/8/1N6/8/8/PP3PPP/2B3K1 b - - 1 1'), { before });
  assert.equal(look.comment, "White's Nb5 threatens Nc7+, then Nxa8, winning material.");
});

test('leaving the course and playing a mistake it knows are pointed out, for either side', () => {
  const db = openDb(':memory:');
  const pos = fromFen('rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2');
  db.prepare("INSERT INTO positions (opening, epd, fen, path, name) VALUES ('italian', ?, ?, '[\"e2e4\",\"e7e5\",\"g1f3\"]', NULL)").run(epd(pos), 'x');
  const move = db.prepare("INSERT INTO moves (opening, from_epd, uci, san, to_epd, kind, ply, share, eval_cp, best_cp, best_san, loss_cp, pv) VALUES ('italian', ?, ?, ?, 'x', ?, 4, ?, 0, 0, 'Nc6', 0, '[]')");
  move.run(epd(pos), 'b8c6', 'Nc6', 'main', 0.6);
  move.run(epd(pos), 'd7d6', 'd6', 'variant', 0.2);
  move.run(epd(pos), 'f7f6', 'f6', 'mistake', 0.05);
  assert.equal(courseNote(db, pos, 'g8f6', 'white'), 'Black has left the Italian Game course here, which plays Nc6 (60%) or d6 (20%).');
  assert.equal(courseNote(db, pos, 'g8f6', 'black'), 'You have left the Italian Game course here, which plays Nc6 (60%) or d6 (20%).');
  assert.equal(courseNote(db, pos, 'f7f6', 'white'), 'f6 is a known mistake in the Italian Game course, and the course shows how to punish it.');
  assert.equal(courseNote(db, pos, 'b8c6', 'white'), '');
});

test('a danger warning comes before you move when most natural moves run into a strong reply', async () => {
  const db = openDb(':memory:');
  const pos = fromFen('r1bqkbnr/pppp1ppp/8/4p3/2BnP3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4');
  const best = await reviewLine(db, pos);
  const natural = (san: string, uci: string, p: number, drop: number) => ({ san, uci, p, drop });
  const grab = natural('Nxe5', 'f3e5', 0.6, 30);
  const warning = await dangerOf(db, pos, [grab, natural('Nxd4', 'f3d4', 0.4, 0)], best);
  assert.match(warning ?? '', /Black/);
  assert.doesNotMatch(warning ?? '', /Nxe5|Qg5/);
  assert.equal(await dangerOf(db, pos, [{ ...grab, p: 0.2 }, natural('Nxd4', 'f3d4', 0.8, 0)], best), undefined);
});

test("when the move to suggest isn't the engine's, the hint keeps only what any move must answer", async () => {
  const db = openDb(':memory:');
  const pos = fromFen('r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4');
  assert.equal((await lookAt(db, pos)).hint, 'There is a checkmate to be found here. Look at every check.');
  const course = await lookAt(db, pos, { uci: 'h5e2' });
  assert.equal(course.move?.san, 'Qe2');
  assert.equal(course.hint, 'You may have a piece that is hanging, which needs defending.');
});

test('in Spar the note keeps to the course line, and is kept apart from the engine-line note', async () => {
  const db = openDb(':memory:');
  const pos = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
  const course = { name: 'Italian Game', line: ['b8c6', 'f1c4'] };
  const note = await coachNote(db, pos, { uci: 'g1f3', course });
  assert.equal(note.san, 'Nf3');
  assert.deepEqual(coachShow(db, pos, 'g1f3', null, course.line)?.lines.played.map((f) => f.san), ['Nf3', 'Nc6', 'Bc4']);
  assert.equal(coachShow(db, pos, 'g1f3'), null);
});

const castleEarly = ADVICE.opening.findIndex((p) => p.kinds?.includes('castle'));

test("advice to castle isn't given when castling now loses", async () => {
  const { pos } = replay('e4 e5 d4 d6 Nf3 Bg4 Be2 Bxf3 Bxf3 f5 exf5 Nc6 Bh5+ g6 fxg6 hxg6 Bxg6+ Kd7'.split(' '));
  assert.equal(phaseOf(pos), 'opening');
  assert.deepEqual(movesOfKind(pos, 'castle'), ['e1g1']);
  assert.ok(!(await soundAdvice(openDb(':memory:'), fenOf(pos))).includes(castleEarly));
});

test("advice is given only where it applies and a move of its kind is sound", async () => {
  const db = openDb(':memory:');
  const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  assert.deepEqual(await soundAdvice(db, start), [0, 2, 3]);
  const italian = 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
  assert.ok((await soundAdvice(db, italian)).includes(castleEarly));
  const castled = fromFen('r1bq1rk1/pppp1ppp/2n2n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 1 7');
  assert.deepEqual(movesOfKind(castled, 'castle'), []);
  const ending = fromFen('8/5pk1/6p1/8/3R4/6P1/r4PK1/8 w - - 0 40');
  assert.deepEqual(movesOfKind(ending, 'passed-pawn'), []);
  assert.deepEqual(movesOfKind(ending, 'trade'), []);
});

test('taking back a move takes away what the coach said about it and every position after it', () => {
  const { positions, ucis } = replay('e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 Nxf7 Kxf7 Qf3+ Qf6 Nc3 Qxf3'.split(' '));
  const fens = positions.map(fenOf);
  const blunder = `${fens[14]}|${ucis[14]}`;
  assert.equal(goneWith(blunder, blunder), true);
  assert.equal(goneWith(`${fens[15]}|${ucis[15]}`, blunder), true);
  assert.equal(goneWith(`danger:${fens[16]}`, blunder), true);
  assert.equal(goneWith(`advice:middlegame:2:${fens[16]}`, blunder), true);
  assert.equal(goneWith(`danger:${fens[14]}`, blunder), false);
  assert.equal(goneWith(`${fens[12]}|${ucis[12]}`, blunder), false);
});
