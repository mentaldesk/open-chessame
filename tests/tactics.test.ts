import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeSquare } from '../src/lib/squares.ts';
import { findTactics } from '../src/lib/tactics.ts';

const tactics = (fen: string) => findTactics(fen)!;
const pins = (fen: string) => tactics(fen).pins.map((p) => [p.pinner, p.pinned, p.behind].map(makeSquare).join(' '));
const forks = (fen: string) => tactics(fen).forks.map((f) => `${makeSquare(f.attacker)}: ${f.targets.map(makeSquare).join(' ')}`);

test('an invalid FEN gives no tactics', () => {
  assert.equal(findTactics('not a fen'), undefined);
});

test('the starting position has no pins or forks', () => {
  assert.deepEqual(tactics('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'), { pins: [], forks: [] });
});

test('a piece in front of its king is pinned', () => {
  const found = tactics('4k3/8/2n5/1B6/8/8/8/6K1 w - - 0 1');
  assert.deepEqual(pins('4k3/8/2n5/1B6/8/8/8/6K1 w - - 0 1'), ['b5 c6 e8']);
  assert.equal(found.pins[0].text, "Knight on c6 is pinned by Bb5 to the king on e8. It can't move off that line, or its king would be in check.");
});

test('a piece in front of something worth more than the pinning piece is pinned, defended or not', () => {
  const fen = '4qk2/8/2n5/1B6/8/8/8/6K1 w - - 0 1';
  assert.deepEqual(pins(fen), ['b5 c6 e8']);
  assert.equal(tactics(fen).pins[0].text, 'Knight on c6 is pinned by Bb5 to the queen on e8. If it moves, Bb5 takes the queen.');
});

test('a pin to a defended piece of the same value is an even trade, not a pin', () => {
  assert.deepEqual(pins('4b3/5k2/2n5/1B6/8/8/8/6K1 w - - 0 1'), []);
});

test('a pin to an undefended piece counts whatever it is worth', () => {
  const fen = '4b3/8/2n5/1B6/8/8/8/k5K1 w - - 0 1';
  assert.deepEqual(pins(fen), ['b5 c6 e8']);
  assert.equal(tactics(fen).pins[0].text, 'Knight on c6 is pinned by Bb5 to the undefended bishop on e8. If it moves, Bb5 takes the bishop.');
});

test('the pinned piece is not counted as defending the piece behind it', () => {
  assert.deepEqual(pins('4r1k1/8/8/4r3/8/8/8/4R1K1 w - - 0 1'), ['e1 e5 e8']);
  assert.deepEqual(pins('4r3/5k2/8/4r3/8/8/8/4R1K1 w - - 0 1'), []);
});

test('a piece in between breaks the pin', () => {
  assert.deepEqual(pins('4k3/3p4/2n5/1B6/8/8/8/6K1 w - - 0 1'), []);
});

test('skewers are left out: the more valuable piece is in front', () => {
  assert.deepEqual(pins('4r1k1/8/2q5/1B6/8/8/8/6K1 w - - 0 1'), []);
  assert.deepEqual(pins('4r3/8/2k5/1B6/8/8/8/6K1 w - - 0 1'), []);
});

test('a knight attacking a rook and a queen forks them', () => {
  const fen = 'r3q2k/2N5/8/8/8/8/8/6K1 w - - 0 1';
  assert.deepEqual(forks(fen), ['c7: e8 a8']);
  assert.equal(tactics(fen).forks[0].text, 'Nc7 forks the queen on e8 and the rook on a8.');
});

test('a fork that gives check names the king first', () => {
  const fen = 'r3k3/2N5/8/8/8/8/8/6K1 b - - 0 1';
  assert.deepEqual(forks(fen), ['c7: e8 a8']);
  assert.equal(tactics(fen).forks[0].text, 'Nc7 forks the king on e8 and the rook on a8.');
});

test('a target of the same value that can take back does not count', () => {
  assert.deepEqual(forks('7k/2b5/5n2/3N4/8/8/8/6K1 w - - 0 1'), []);
});

test('a pinned target cannot take back, so it counts', () => {
  const fen = '7k/2b5/5n2/3N4/3B4/8/8/6K1 w - - 0 1';
  assert.deepEqual(forks(fen), ['d5: c7 f6']);
  assert.equal(tactics(fen).forks[0].text, 'Nd5 forks the bishop on c7 and the knight on f6.');
});

test('a pawn attacking two pawns is not a fork unless they are pinned', () => {
  assert.deepEqual(forks('7k/8/3p1p2/4P3/8/8/8/6K1 w - - 0 1'), []);
  const pinned = '3k4/8/3p1p2/4P3/7B/8/8/3R2K1 w - - 0 1';
  assert.deepEqual(pins(pinned), ['d1 d6 d8', 'h4 f6 d8']);
  assert.deepEqual(forks(pinned), ['e5: d6 f6']);
  assert.equal(tactics(pinned).forks[0].text, 'The pawn on e5 forks the pawn on d6 and the pawn on f6.');
});

test('a defended pawn forks a bishop and a knight; an undefended one is just taken', () => {
  const fen = '7k/8/2n1b3/3P4/4P3/8/8/6K1 w - - 0 1';
  assert.deepEqual(forks(fen), ['d5: c6 e6']);
  assert.equal(tactics(fen).forks[0].text, 'The pawn on d5 forks the knight on c6 and the bishop on e6.');
  assert.deepEqual(forks('7k/8/2n1b3/3P4/8/8/8/6K1 w - - 0 1'), []);
});

test('an undefended attacker is no fork when a target can take it', () => {
  assert.deepEqual(forks('r6k/5q2/8/3B4/8/8/8/6K1 w - - 0 1'), []);
  const fen = 'r6k/5q2/8/3B4/4P3/8/8/6K1 w - - 0 1';
  assert.deepEqual(forks(fen), ['d5: f7 a8']);
  assert.equal(tactics(fen).forks[0].text, 'Bd5 forks the queen on f7 and the rook on a8.');
});

test('a king takes an undefended piece that checks it, so that is no fork', () => {
  assert.deepEqual(forks('4k3/3Q4/8/8/8/7r/8/6K1 b - - 0 1'), []);
  assert.deepEqual(forks('4k3/3Q4/1N6/8/8/7r/8/6K1 b - - 0 1'), ['d7: e8 h3']);
});

test('a piece pinned to its own king forks nothing', () => {
  assert.deepEqual(forks('4k3/8/2n5/8/1R1R4/8/8/6K1 w - - 0 1'), ['c6: b4 d4']);
  assert.deepEqual(forks('4k3/8/2n5/1B6/1R1R4/8/8/6K1 w - - 0 1'), []);
});

test('a piece pinned by the attacker itself can still take it', () => {
  assert.deepEqual(forks('4k3/3q4/8/1B6/r7/8/8/6K1 w - - 0 1'), []);
  assert.deepEqual(forks('4k3/3q4/8/1B6/r1P5/8/8/6K1 w - - 0 1'), ['b5: d7 a4']);
});
