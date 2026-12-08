import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Position } from '../src/lib/position.ts';
import { SquareSet, attacks, makeSquare, parseSquare, parseUci } from '../src/lib/squares.ts';

const sq = (name: string) => parseSquare(name)!;
const names = (set: Iterable<number>) => [...set].map(makeSquare);
const after = (...sans: string[]) => sans.reduce((pos, san) => pos.play(pos.parseSan(san)!).after, Position.start());

test('a rook stops at the first piece in its way and attacks it', () => {
  const occupied = SquareSet.of([sq('a4'), sq('d6')]);
  assert.deepEqual(names(attacks({ role: 'rook', color: 'white' }, sq('d4'), occupied)).sort(),
    ['a4', 'b4', 'c4', 'd1', 'd2', 'd3', 'd5', 'd6', 'e4', 'f4', 'g4', 'h4']);
});

test('pawns attack diagonally forward, knights jump and stay on the board', () => {
  assert.deepEqual(names(attacks({ role: 'pawn', color: 'black' }, sq('a5'), SquareSet.of([]))), ['b4']);
  assert.deepEqual(names(attacks({ role: 'knight', color: 'white' }, sq('h1'), SquareSet.of([]))), ['f2', 'g3']);
});

test('a square set intersects, subtracts and counts', () => {
  const a = SquareSet.of([0, 31, 32, 63]), b = SquareSet.of([31, 63]);
  assert.deepEqual([...a.intersect(b)], [31, 63]);
  assert.deepEqual([...a.diff(b)], [0, 32]);
  assert.equal(a.union(SquareSet.of([5])).size(), 5);
  assert.ok(a.diff(a).isEmpty());
});

test('the FEN names an en passant square only when the capture is legal', () => {
  assert.equal(after('e4').fen(), 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1');
  assert.equal(after('e4', 'd5', 'e5', 'f5').epd(), 'rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6');
});

test('castling can be given as the king taking its own rook, and lists as the two-square move', () => {
  const pos = after('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5');
  assert.equal(pos.play(parseUci('e1h1')!).san, 'O-O');
  assert.deepEqual(names(pos.dests().get(sq('e1'))!).sort(), ['e2', 'f1', 'g1']);
});

test('a pawn reaching the last rank becomes a queen unless told otherwise', () => {
  const pos = Position.fromFen('4k3/P7/8/8/8/8/8/4K3 w - - 0 1');
  assert.equal(pos.play(parseUci('a7a8')!).san, 'a8=Q+');
  assert.equal(pos.play(parseUci('a7a8n')!).san, 'a8=N');
  assert.equal(pos.isLegal(parseUci('e1e2q')!), false);
});

test('castling rights without the king and rook at home are dropped', () => {
  assert.equal(Position.fromFen('4k3/8/8/8/8/8/8/4K3 w KQkq - 0 1').epd(), '4k3/8/8/8/8/8/8/4K3 w - -');
  assert.deepEqual(Position.fromFen('r3k3/8/8/8/8/8/8/4K2R w Kq - 0 1').castling('black'), { king: false, queen: true });
});

test('a position where the side not to move is in check is refused', () => {
  assert.throws(() => Position.fromFen('7k/8/8/8/8/8/8/K6R w - - 0 1'));
});

test('the end of a game is checkmate, stalemate or too little material', () => {
  assert.ok(after('f3', 'e5', 'g4', 'Qh4').isCheckmate());
  assert.ok(Position.fromFen('k7/8/1Q6/8/8/8/8/7K b - - 0 1').isStalemate());
  assert.ok(Position.fromFen('8/8/8/8/8/8/8/k1K4N w - - 0 1').isEnd());
  assert.equal(Position.start().isEnd(), false);
});

test('a SAN is read leniently but an illegal one is not', () => {
  const pos = Position.start();
  assert.deepEqual(pos.parseSan('Ngf3'), { from: sq('g1'), to: sq('f3'), promotion: undefined });
  assert.equal(pos.parseSan('Ke2'), undefined);
});

test('the board lists the pieces of a side that attack a square', () => {
  const pos = after('e4', 'e5', 'Nf3', 'Nc6');
  assert.deepEqual(names(pos.board.attackers(sq('e5'), 'white')), ['f3']);
  assert.deepEqual(names(pos.board.attackers(sq('e5'), 'black')), ['c6']);
});
