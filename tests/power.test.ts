import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseSquare } from '../src/lib/squares.ts';
import { type PowerMap, badges, balance, describeSquare, powerMap } from '../src/lib/power.ts';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const sq = (name: string) => parseSquare(name)!;
const map = (fen: string) => powerMap(fen)!;
const from = (m: PowerMap, square: string, color: 'white' | 'black') =>
  m.attackers[color][sq(square)].map((a) => `${a.xray ? 'x' : ''}${'abcdefgh'[a.from & 7]}${(a.from >> 3) + 1}`).sort();
const badgeOn = (m: PowerMap, square: string) => badges(m).find((b) => b.square === sq(square));

test('an invalid FEN gives no map', () => {
  assert.equal(powerMap('not a fen'), undefined);
});

test('the starting position has no attacked pieces', () => {
  assert.deepEqual(badges(map(START)), []);
});

test('a bishop behind a pawn backs up the square the pawn takes on', () => {
  const m = map(START);
  assert.deepEqual(from(m, 'e3', 'white'), ['d2', 'f2', 'xc1']);
  assert.deepEqual(from(m, 'd3', 'white'), ['c2', 'e2', 'xf1']);
  assert.equal(balance(m, 'white')[sq('e3')], 3);
  assert.equal(balance(m, 'black')[sq('e6')], 3);
});

test('a pawn does not open a line along the file it stands on', () => {
  const m = map(START);
  assert.deepEqual(from(m, 'd4', 'white'), []);
  assert.equal(balance(m, 'white')[sq('d4')], 0);
});

test('an X-ray through a pawn reaches only the square the pawn takes on', () => {
  const m = map('6k1/8/8/8/8/2P5/1B6/Q5K1 w - - 0 1');
  assert.deepEqual(from(m, 'd4', 'white'), ['c3', 'xa1', 'xb2']);
  assert.deepEqual(from(m, 'e5', 'white'), []);
});

test('a queen behind a rook on a file counts as a defender', () => {
  const m = map('6k1/8/5n2/3N4/1n6/8/3R4/3Q2K1 w - - 0 1');
  assert.deepEqual(from(m, 'd5', 'white'), ['d2', 'xd1']);
  assert.deepEqual(badgeOn(m, 'd5'), { square: sq('d5'), attackers: 2, defenders: 2, winnable: false });
});

test('a queen behind a bishop on a diagonal counts', () => {
  const m = map('6k1/8/8/8/8/8/1B6/Q5K1 w - - 0 1');
  assert.deepEqual(from(m, 'd4', 'white'), ['b2', 'xa1']);
});

test('nothing sees through an enemy piece, a knight, or a piece that moves the other way', () => {
  assert.deepEqual(from(map('6k1/8/8/8/3n4/8/8/3Q2K1 w - - 0 1'), 'd6', 'white'), []);
  assert.deepEqual(from(map('6k1/8/8/8/8/8/3N4/3Q2K1 w - - 0 1'), 'd4', 'white'), []);
  assert.deepEqual(from(map('6k1/8/8/8/8/2R5/1B6/6K1 w - - 0 1'), 'd4', 'white'), []);
});

test('an undefended piece attacked by anything can be won', () => {
  assert.deepEqual(badgeOn(map('6k1/8/8/3n4/8/8/8/3Q2K1 w - - 0 1'), 'd5'), { square: sq('d5'), attackers: 1, defenders: 0, winnable: true });
});

test('a defended piece attacked by a cheaper one can be won', () => {
  const m = map('rnbqkbnr/ppp1pppp/8/3p4/4P3/2N5/PPPP1PPP/R1BQKBNR b KQkq - 1 2');
  assert.deepEqual(badgeOn(m, 'd5'), { square: sq('d5'), attackers: 2, defenders: 1, winnable: true });
  assert.deepEqual(badgeOn(m, 'e4'), { square: sq('e4'), attackers: 1, defenders: 1, winnable: false });
  assert.equal(badgeOn(map('6k1/2p5/3n4/4P3/8/8/8/6K1 w - - 0 1'), 'd6')?.winnable, true);
});

test('a defended piece attacked by one of equal value is safe', () => {
  assert.deepEqual(badgeOn(map('6k1/2p5/3n4/8/4N3/8/8/6K1 w - - 0 1'), 'd6'), { square: sq('d6'), attackers: 1, defenders: 1, winnable: false });
});

test('more attackers than defenders can win a piece', () => {
  assert.equal(badgeOn(map('6k1/2p5/3n4/8/2N1N3/8/8/6K1 w - - 0 1'), 'd6')?.winnable, true);
});

test('only pieces that can take first count as the cheapest attacker', () => {
  const m = map('3r2k1/3q4/8/8/3Q4/4P3/8/3R2K1 w - - 0 1');
  assert.deepEqual(from(m, 'd4', 'black'), ['d7', 'xd8']);
  assert.deepEqual(badgeOn(m, 'd4'), { square: sq('d4'), attackers: 2, defenders: 2, winnable: false });
  assert.deepEqual(badgeOn(m, 'd7'), { square: sq('d7'), attackers: 2, defenders: 1, winnable: true });
});

test('a king attacking a defended piece cannot win it', () => {
  assert.deepEqual(badgeOn(map('8/8/8/8/8/4K3/3n4/1k6 w - - 0 1'), 'd2'), { square: sq('d2'), attackers: 1, defenders: 0, winnable: true });
  assert.deepEqual(badgeOn(map('8/8/8/8/8/4K3/3n4/2k5 w - - 0 1'), 'd2'), { square: sq('d2'), attackers: 1, defenders: 1, winnable: false });
});

test('the king gets no badge, even in check', () => {
  const m = map('4k3/8/8/8/8/8/8/4R1K1 b - - 0 1');
  assert.equal(badgeOn(m, 'e8'), undefined);
  assert.equal(describeSquare(m, sq('e8')), 'e8 Black king: in check from 1');
  assert.equal(describeSquare(m, sq('g1')), 'g1 White king: not in check');
});

test('control is relative to the side you play', () => {
  const m = map('rnbqkbnr/ppp1pppp/8/3p4/4P3/2N5/PPPP1PPP/R1BQKBNR b KQkq - 1 2');
  const white = balance(m, 'white'), black = balance(m, 'black');
  assert.equal(white[sq('d5')], 1);
  assert.deepEqual(black, white.map((n) => -n || 0));
});

test('hover text gives the counts in words', () => {
  const m = map('rnbqkbnr/ppp1pppp/8/3p4/4P3/2N5/PPPP1PPP/R1BQKBNR b KQkq - 1 2');
  assert.equal(describeSquare(m, sq('e4')), 'e4 White pawn: attacked 1, defended 1');
  assert.equal(describeSquare(m, sq('d5')), 'd5 Black pawn: attacked 2, defended 1');
  assert.equal(describeSquare(map(START), sq('e3')), 'e3: covered by White 3 (1 lined up behind), Black 0');
});
