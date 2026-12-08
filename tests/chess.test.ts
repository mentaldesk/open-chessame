import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { type Chess, canonUci, epd, fen, flipTurn, fromFen, lineSteps, moveFromSan, play, positionsAlong, startPosition } from '../src/lib/server/chess.ts';
import { aheadOfBoard } from '../src/lib/server/beat-critic.ts';
import { resolveBeats, soundArrow } from '../src/lib/server/beats.ts';
import { attackedPieces, capturesAlong, materialBalance, moveEffects } from '../src/lib/server/facts.ts';
import { materialLost, punishLine, threatWin } from '../src/lib/server/punish.ts';
import { exchangeLine, finishedLine } from '../src/lib/server/settle.ts';
import { checkExplanation, quizAheadOfBoard } from '../src/lib/server/verify.ts';

function after(...sans: string[]): Chess {
  let pos = startPosition();
  for (const san of sans) pos = play(pos, moveFromSan(pos, san)).after;
  return pos;
}
const ucis = (pos: Chess, ...sans: string[]) => sans.map((san) => {
  const played = play(pos, moveFromSan(pos, san));
  pos = played.after;
  return played.uci;
});
const explanation = (idea: string) => ({ idea, gives_up: '', opponent_view: '', punish: '', quiz_question: '', quiz_answer: '' });

test('castling is written as the king moving two squares', () => {
  const pos = after('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5');
  assert.equal(canonUci(pos, moveFromSan(pos, 'O-O')), 'e1g1');
});

test('an engine line comes back as steps with the board after each move', () => {
  const pos = after('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5');
  const steps = lineSteps(pos, ['e1g1', 'g8f6', 'd2d3']);
  assert.deepEqual(steps.map((s) => [s.san, s.uci]), [['O-O', 'e1g1'], ['Nf6', 'g8f6'], ['d3', 'd2d3']]);
  assert.equal(steps[2].position.fen, fen(after('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'O-O', 'Nf6', 'd3')));
  assert.equal(steps[2].position.turn, 'black');
  assert.ok(steps[2].position.dests.e8?.includes('g8'));
});

test('transpositions share a position key', () => {
  assert.equal(epd(after('e4', 'e5', 'Nf3', 'Nc6')), epd(after('Nf3', 'Nc6', 'e4', 'e5')));
});

test('the checker accepts real pieces and moves', () => {
  const pos = after('e4', 'e5', 'Nf3', 'Nc6', 'Bc4');
  assert.deepEqual(checkExplanation(explanation('The bishop on c4 eyes f7; Black replies Bc5 or Nf6.'), [pos], []), []);
});

test('the checker rejects invented pieces and moves', () => {
  const pos = after('e4', 'e5', 'Nf3', 'Nc6', 'Bc4');
  const problems = checkExplanation(explanation('The rook on f8 defends and Qxf7 is mate.'), [pos], []);
  assert.equal(problems.length, 2);
});

test('a why-question about a later position has to name the moves that lead there', () => {
  const before = after('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'd6', 'd4', 'exd4', 'cxd4', 'Bb6');
  const castled = play(before, moveFromSan(before, 'O-O')).after;
  const answer = 'The rook. Castling put it on f1, and from there 9. Re1 attacks the knight on e4. Later 10. Rxe4 takes it.';
  assert.deepEqual(quizAheadOfBoard(before, castled, "In the engine's line after 7. O-O, Black's knight takes the e4 pawn. Which piece goes after it?", answer).length, 1);
  assert.deepEqual(quizAheadOfBoard(before, castled, 'After 7... Nf6 8. h3 Nxe4, which piece goes after the knight on e4?', answer), []);
});

test('a why-question names moves only for the side and move number it gives them', () => {
  const before = after('e4', 'e5', 'Nc3', 'Nf6', 'Bc4', 'Bc5', 'd3', 'O-O', 'Nf3', 'h6', 'O-O', 'Nc6');
  const moved = play(before, moveFromSan(before, 'Be3')).after;
  const question = "After 7. Be3, what problem does Black's bishop on c5 have, and how does 7...d6 solve it?";
  assert.deepEqual(quizAheadOfBoard(before, moved, question, 'After 7...d6, if White plays Bxc5, Black takes back with the d6 pawn.'), []);
});

test('a pawn fork is reported as attacking several pieces and winning one', () => {
  const pos = after('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'd6', 'd4', 'Be6');
  const line = ucis(pos, 'd5', 'Bd7', 'dxc6', 'bxc6');
  assert.match(moveEffects(pos, line)[0], /pawn now attacks .*knight c6.*bishop e6.*several pieces at once/);
  assert.deepEqual(capturesAlong(pos, line), ["6. dxc6: White's pawn takes a knight", "6... bxc6: Black's pawn takes a pawn"]);
  let end = pos;
  for (const san of ['d5', 'Bd7', 'dxc6', 'bxc6']) end = play(end, moveFromSan(end, san)).after;
  assert.match(materialBalance(end), /White has an extra knight; Black has an extra pawn/);
});

test('a piece attacked more often than defended is flagged', () => {
  const pos = after('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nd4', 'Nxe5', 'Qg5');
  const knight = attackedPieces(pos).find((line) => line.startsWith('White knight e5'));
  assert.match(knight ?? '', /UNDEFENDED/);
});

test('a punishment line stops once material is won and stays won', () => {
  assert.deepEqual(punishLine(after('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'd3', 'Nxe4'), ['d3e4', 'd7d6', 'e1g1', 'c8g4']), { plies: 1, gain: 3 });
});

test('a pawn that is taken straight back is not a material win', () => {
  assert.deepEqual(punishLine(after('e4', 'd5'), ['e4d5', 'd8d5', 'b1c3', 'd5a5']), { plies: 4, gain: 0 });
});

test('a threat wins material by checks and captures, ending in a capture that wins a piece', () => {
  const friedLiver = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5', 'd5', 'exd5', 'Nxd5', 'Nxf7', 'Kxf7'];
  const kxf7 = flipTurn(after(...friedLiver))!;
  assert.equal(threatWin(kxf7, ucis(kxf7, 'Ke8', 'd4', 'Nb6', 'Bd3', 'Qxd4', 'Qh5+')), undefined);
  assert.equal(threatWin(kxf7, ucis(kxf7, 'Be6', 'd4', 'exd4', 'O-O', 'Kg8')), undefined);
  const qf6 = flipTurn(after(...friedLiver, 'Qf3+', 'Qf6'))!;
  assert.equal(threatWin(qf6, ucis(qf6, 'Qxf3', 'gxf3', 'Be6', 'Bxd5', 'Bxd5', 'Nc3')), undefined);
  assert.equal(threatWin(qf6, ucis(qf6, 'Qxf3', 'Nc3', 'Be6', 'gxf3', 'Nf6', 'Bxe6+', 'Kxe6')), undefined);
  assert.equal(threatWin(qf6, ucis(qf6, 'Qxf3', 'Nc3', 'Qxg2', 'Bxd5+', 'Qxd5', 'Nxd5', 'Nd4', 'Nxc7', 'Nxc2+', 'Kd1')), undefined);
  const giuoco = flipTurn(after('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6'))!;
  assert.deepEqual(threatWin(giuoco, ucis(giuoco, 'Nxe4', 'O-O', 'Nxf2', 'Rxf2', 'Bxf2+', 'Kxf2', 'e4', 'Ne1')), { plies: 6, gain: 1, move: 1 });
  const re1 = flipTurn(after('e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Be7', 'Re1'))!;
  assert.deepEqual(threatWin(re1, ucis(re1, 'Bxc6', 'dxc6', 'Nxe5', 'Nd7', 'Nc4', 'Nf8', 'Ne3')), { plies: 3, gain: 1, move: 3 });
  const nf3 = flipTurn(after('e4', 'e5', 'Nf3'))!;
  assert.deepEqual(threatWin(nf3, ucis(nf3, 'Nxe5', 'Nc6', 'Nxc6', 'bxc6', 'Nc3', 'd5')), { plies: 4, gain: 1, move: 1 });
  const fork = fromFen('r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1');
  assert.deepEqual(threatWin(fork, ucis(fork, 'Nc7+', 'Kd7', 'Nxa8', 'Kc6')), { plies: 3, gain: 5, move: 3 });
});

test('winning back a gambit pawn is not counted as losing material', () => {
  const pos = after('d4', 'd5', 'c4', 'dxc4', 'e3');
  assert.equal(materialLost(pos, ucis(pos, 'Nf6', 'Bxc4', 'e6', 'Nf3'), ucis(pos, 'e6', 'Bxc4', 'Nf6', 'Nf3')), 0);
  assert.equal(materialLost(pos, ucis(pos, 'Nf6', 'Bxc4', 'e6', 'Nf3'), ucis(pos, 'Qd5', 'Nc3', 'Qa5', 'Bxc4')), 0);
  assert.equal(materialLost(pos, ucis(pos, 'Nf6', 'Bxc4', 'e6', 'Nf3'), ucis(pos, 'Bh3', 'Nxh3', 'e6', 'Bxc4')), 3);
});

test('material lost is counted after the recapture that follows the cut, not before it', () => {
  const pos = after('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'd6', 'd4', 'exd4', 'cxd4');
  const best = ucis(pos, 'Bb6', 'Bb5', 'Bd7', 'Nc3', 'Nge7', 'h3', 'O-O', 'O-O', 'h6', 'Re1', 'f5', 'e5');
  const check = ucis(pos, 'Bb4+', 'Nc3', 'Nf6', 'O-O', 'Bxc3', 'bxc3', 'Nxe4', 'Re1', 'd5', 'Rxe4', 'dxe4', 'Ng5');
  assert.equal(materialLost(pos, best, check), -3);
});

test('a verdict names the piece a move hangs and leaves out the traded queens', async () => {
  const { verdict } = await import('../src/lib/server/verdict.ts');
  const { fromFen } = await import('../src/lib/server/chess.ts');
  const before = fromFen('r4rk1/ppq2pp1/2pbp2p/4Nb2/2QP1P2/2N5/PP3PPP/3RR1K1 w - - 2 16');
  const v = verdict(before, 'c3b5', { cp: -649, pv: ['c6b5', 'c4c7', 'd6c7', 'g2g4', 'f5h7'] }, { cp: -39, pv: ['h2h3', 'a8d8'] });
  assert.equal(v.kind, 'material');
  assert.match(v.summary, /^Nb5 loses a knight\. It goes by force, starting 16\.\.\. cxb5\./);
  assert.deepEqual(v.punish, ['c6b5', 'c4c7', 'd6c7']);
});

test("a recapture's verdict says what it loses afterwards, not the piece both moves take back", async () => {
  const { verdict } = await import('../src/lib/server/verdict.ts');
  const { fromFen } = await import('../src/lib/server/chess.ts');
  const line = (ucis: string) => ucis.split(' ');
  const afterBxc6 = fromFen('r2qkbnr/pppb1ppp/2B5/4p3/4P3/5N2/PPP2PPP/RNBQK2R b KQkq - 0 6');
  const bxc6 = verdict(afterBxc6, 'b7c6', { cp: 215, pv: line('f3e5 f8d6 e5c4 d6e7 b1c3 g8f6 f2f3 e8g8') }, { cp: -16, pv: line('d7c6 d1e2 f8d6 e1g1 g8e7 f1d1 d8c8 c2c4 b7b6 b1c3 e8g8 a2a3') });
  assert.equal(bxc6.kind, 'material');
  assert.equal(bxc6.cost, 'a pawn');
  assert.equal(bxc6.summary, 'bxc6 loses a pawn. 7. Nxe5 takes it at once. Better was 6... Bxc6, which keeps the material as it is.');
  const afterQxd8 = fromFen('r2Qkbnr/ppp2ppp/2b5/4p3/4P3/5N2/PPP2PPP/RNB1K2R b KQkq - 0 7');
  const kxd8 = verdict(afterQxd8, 'e8d8', { cp: 189, pv: line('f3e5 c6e8 c1f4 d8c8 b1c3 f8b4 f4d2 b7b6') }, { cp: -89, pv: line('a8d8 f3d2 f7f5 b1c3 f8b4 e1g1 b4c3 b2c3 f5e4 d2b3 c6d5 c3c4') });
  assert.equal(kxd8.summary, 'Kxd8 loses a pawn. 8. Nxe5 takes it at once. Better was 7... Rxd8, which keeps the material as it is.');
});

test('a verdict says what the best move would have won when the move played loses nothing', async () => {
  const { verdict } = await import('../src/lib/server/verdict.ts');
  const { fromFen } = await import('../src/lib/server/chess.ts');
  const before = fromFen('rnb1kbnr/pppp1ppp/8/4p1q1/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3');
  const v = verdict(before, 'h2h3', { cp: 60, pv: ['g5f6', 'b1c3', 'f8c5', 'f1c4'] }, { cp: 900, pv: ['f3g5', 'g8f6', 'd2d3', 'f8c5', 'b1c3'] });
  assert.equal(v.kind, 'missed');
  assert.equal(v.summary, 'h3 misses the chance to win a queen, starting 3. Nxg5.');
});

test('notation is rewritten the way it is spoken', async () => {
  const { spoken } = await import('../src/lib/spoken.ts');
  assert.equal(spoken('Nb5 loses a knight. It goes by force, starting 16... cxb5.'), 'knight b5 loses a knight. It goes by force, starting c takes b5.');
  assert.equal(spoken('After 17. Qxc7 Bxc7 and 21... Qxd4+, 18. O-O is fine.'), 'After queen takes c7 bishop takes c7 and queen takes d4 check, castles kingside is fine.');
  assert.equal(spoken('The d4 pawn and Rad1; then e8=Q# or ...fxe4.'), 'The d4 pawn and rook a d1; then e8 promoting to a queen checkmate or f takes e4.');
});

test('spoken text records where each move is said', async () => {
  const { spokenWithMoves } = await import('../src/lib/spoken.ts');
  const { text, mentions } = spokenWithMoves('After 16... cxb5 the queens come off with 17. Qxc7 Bxc7.');
  assert.equal(text, 'After c takes b5 the queens come off with queen takes c7 bishop takes c7.');
  assert.deepEqual(mentions.map((m) => m.san), ['cxb5', 'Qxc7', 'Bxc7']);
});

test('beats are tied to the line and lose arrows that are not true of the position', async () => {
  const { resolveBeats } = await import('../src/lib/server/beats.ts');
  const { fromFen } = await import('../src/lib/server/chess.ts');
  const before = fromFen('r4rk1/ppq2pp1/2pbp2p/4Nb2/2QP1P2/2N5/PP3PPP/3RR1K1 w - - 2 16');
  const lines = { played: ['c3b5', 'c6b5', 'c4c7', 'd6c7'], better: ['h2h3', 'a8d8'] };
  const beats = resolveBeats(before, lines, [
    { say: 'It hits three things.', line: 'played', upto: 'Nb5', arrows: ['b5d6', 'b5a7', 'b5c7', 'b5h8', 'a1a8'], squares: [] },
    { say: 'But the pawn takes it.', line: 'played', upto: '16... cxb5', arrows: ['b5c4'], squares: ['c4'] },
    { say: 'A quiet move was fine.', line: 'better', upto: 'h3', arrows: [], squares: [] },
  ], 'white');
  assert.deepEqual(beats.map((b) => [b.line, b.step]), [['played', 0], ['played', 1], ['better', 0]]);
  assert.deepEqual(beats[0].shapes.map((s) => s.dest), ['d6', 'a7', 'c7']);
  assert.deepEqual(beats[1].shapes, [{ orig: 'b5', dest: 'c4', brush: 'red' }, { orig: 'c4', brush: 'yellow' }]);
});

test('a beat that names a piece on a square the board has not reached is flagged', () => {
  const before = startPosition();
  const board = { before, lines: { played: ucis(before, 'c4', 'e5', 'g3', 'Nf6', 'Nc3', 'd5', 'cxd5', 'Nxd5', 'Bg2'), better: [] } };
  const beat = (step: number, say: string) => ({ say, line: 'played' as const, step, shapes: [] });
  const flagged = (...beats: ReturnType<typeof beat>[]) => aheadOfBoard(board, beats).map((p) => p.sentence);
  const swap = 'If Black pushes d5, White swaps, and the bishop on g2 eyes the centre.';
  assert.deepEqual(flagged(beat(0, 'White plays c4.'), beat(7, swap)), [swap]);
  assert.deepEqual(flagged(beat(0, 'White plays c4.'), beat(8, swap)), []);
  assert.deepEqual(flagged(beat(9, 'And then?')), ['And then?']);
});

test('a piece the board has shown, or one a move is heading for, is not flagged', () => {
  const before = startPosition();
  const board = { before, lines: { played: ucis(before, 'c4', 'e5', 'g3', 'Nf6', 'Nc3', 'd5', 'cxd5'), better: [] } };
  const beats = [
    { say: 'g3 prepares the bishop on g2, and the f1 bishop waits.', line: 'played' as const, step: 2, shapes: [] },
    { say: 'White takes, and the c4 pawn is gone. The knights on c3 and f6 watch d5.', line: 'played' as const, step: 6, shapes: [] },
  ];
  assert.deepEqual(aheadOfBoard(board, beats), []);
});

const NIMZO_GAME = ['e3', 'Nf6', 'g3', 'd5', 'Bg2', 'e5', 'Ne2', 'Bg4', 'O-O', 'Bc5', 'b3', 'Bf5', 'Bb2', 'Bd6', 'd4', 'Nbd7', 'c4', 'Be4'];

test('a piece that captures into an undefended square is reported as one that can be taken', () => {
  const pos = after(...NIMZO_GAME);
  const effects = moveEffects(pos, ucis(pos, 'Nd2', 'Bxg2', 'Kxg2', 'e4', 'Nc3', 'Bb4', 'f3', 'Bxc3'));
  assert.match(effects.at(-1)!, /Bxc3: the bishop now attacks .*; but it can be taken by bishop b2, and nothing defends it$/);
  assert.doesNotMatch(effects[0], /can be taken/);
});

test('a defended piece attacked by a cheaper one is reported as one that can be taken', () => {
  const pos = after('d4', 'd5', 'f3', 'Nf6', 'e3');
  assert.match(moveEffects(pos, ucis(pos, 'Ne4'))[0], /Ne4: .*but it can be taken by pawn f3, which is worth less$/);
  const fair = after('e4', 'e5', 'Nf3', 'Nc6');
  assert.deepEqual(moveEffects(fair, ucis(fair, 'Bb5', 'a6')), ['3. Bb5: the bishop now attacks knight c6', '3... a6: the pawn now attacks bishop b5']);
});

test('a move that leaves two pieces en prise says so, and a piece that runs says what it ran from', () => {
  const pos = after('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6', 'd4', 'exd4', 'cxd4', 'Bb4+', 'Nc3', 'Nxe4', 'O-O');
  assert.deepEqual(moveEffects(pos, ucis(pos, 'Bxc3', 'd5', 'Bf6', 'Re1')).slice(1), [
    '9. d5: the pawn now attacks knight c6; two Black pieces can now be taken: bishop c3 (by pawn b2) and knight c6 (by pawn d5)',
    '9... Bf6: the bishop now attacks pawn b2; it leaves c3, where pawn b2 could take it',
    '10. Re1: the rook now attacks knight e4; two Black pieces can now be taken: knight e4 (by rook e1) and knight c6 (by pawn d5)',
  ]);
  const scandi = after('e4', 'd5');
  assert.doesNotMatch(moveEffects(scandi, ucis(scandi, 'exd5'))[0], /leaves/);
});

test('a beat names which of two moves with the same notation it means by the move number', () => {
  const before = after(...NIMZO_GAME);
  const line = ucis(before, 'Nd2', 'Bxg2', 'Kxg2', 'e4', 'Nc3', 'Bb4', 'f3', 'Bxc3', 'Bxc3');
  const beat = (upto: string) => ({ say: 'x', line: 'played' as const, upto, arrows: [], squares: [] });
  const steps = resolveBeats(before, { played: line, better: [] }, [beat('13... Bxc3'), beat('14. Bxc3')], 'white').map((b) => b.step);
  assert.deepEqual(steps, [7, 8]);
  assert.deepEqual(resolveBeats(before, { played: line, better: [] }, [beat('14. Bxc3')], 'white').map((b) => b.step), [8]);
});

test('a shown line that stops on a capture carries on through the settled recapture', () => {
  const db = new DatabaseSync(':memory:');
  const start = after(...NIMZO_GAME);
  const line = ucis(start, 'Nd2', 'Bxg2', 'Kxg2', 'e4', 'Nc3', 'Bb4', 'f3', 'Bxc3');
  assert.deepEqual(finishedLine(db, start, line), line);
  db.prepare('INSERT INTO settled (epd, line) VALUES (?, ?)').run(epd(positionsAlong(start, line).at(-1)!), 'b2c3');
  assert.deepEqual(finishedLine(db, start, line), [...line, 'b2c3']);
  db.prepare('INSERT INTO settled (epd, line) VALUES (?, ?)').run(epd(start), 'd2c3');
  assert.deepEqual(finishedLine(db, start, []), []);
});

test('a line cut off mid-exchange is followed until the captures finish', () => {
  const fork = after('e4', 'e5', 'Nf3', 'd6', 'd4', 'exd4', 'Nxd4', 'Be7', 'Bc4', 'Nf6', 'Nc3', 'O-O', 'O-O', 'Nxe4', 'Nxe4', 'd5', 'Bd3');
  assert.deepEqual(exchangeLine(fork, ucis(fork, 'dxe4', 'Bxe4', 'Nd7', 'c3')), ucis(fork, 'dxe4', 'Bxe4'));
  const quiet = after('e4', 'e5', 'Nf3');
  assert.deepEqual(exchangeLine(quiet, ucis(quiet, 'Nc6', 'Bc4', 'Bc5')), []);
});

test('a check does not end an exchange, so the capture it sets up is followed', () => {
  const pos = after('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'O-O', 'Nf6', 'c3', 'h6', 'd4', 'Bb6', 'Nxe5', 'Nxe5', 'dxe5', 'Nxe4', 'Bxf7+', 'Kxf7');
  assert.deepEqual(exchangeLine(pos, ucis(pos, 'Qd5+', 'Kf8', 'Qxe4', 'd5', 'Qd3', 'Kf7')), ucis(pos, 'Qd5+', 'Kf8', 'Qxe4'));
});

test('an arrow drawn backwards along the move just played is turned round', () => {
  const [, afterG3] = positionsAlong(startPosition(), ['g2g3']);
  assert.deepEqual(soundArrow(afterG3, 'g2g3', 'g3g2', 'white'), { orig: 'g2', dest: 'g3', brush: 'green' });
  assert.equal(soundArrow(afterG3, 'g2g3', 'e2e1', 'white'), undefined);
  assert.deepEqual(soundArrow(afterG3, 'g2g3', 'e7e5', 'white'), { orig: 'e7', dest: 'e5', brush: 'red' });
});
