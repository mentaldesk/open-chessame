import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stepsTo } from '../src/lib/line.ts';
import { lineSans, playUci } from '../src/lib/play-on.ts';
import { fen, moveFromSan, play, startPosition } from '../src/lib/server/chess.ts';
import type { MoveKind, Tree, TreeMove } from '../src/lib/types.ts';
import { british, nextUnseen, variationName } from '../src/lib/variation.ts';

function fenAfter(...sans: string[]): string {
  let pos = startPosition();
  for (const san of sans) pos = play(pos, moveFromSan(pos, san)).after;
  return fen(pos);
}

/** A tree whose moves are [from, to, kind, level, mastery], named by the position they reach. */
function tree(moves: [string, string, MoveKind, number, number][]): Tree {
  const paths: Record<string, string[]> = { R: [] };
  const byFrom: Record<string, TreeMove[]> = {};
  for (const [from, to, kind, level, mastery] of moves) {
    paths[to] = [...paths[from], to];
    (byFrom[from] ??= []).push({ uci: to, san: to, from, to, kind, level, mastery, ply: paths[to].length } as TreeMove);
  }
  const positions = Object.fromEntries(Object.entries(paths).map(([key, path]) => [key, { name: null, path } as unknown as Tree['positions'][string]]));
  return { opening: { id: 'x', name: 'X' }, side: 'white', root: 'R', start: 'R', positions, links: {}, moves: byFrom, levels: 3 };
}

test('a variation is named by the last two parts of its opening name', () => {
  assert.equal(variationName("English Opening: King's English Variation, Four Knights Variation, Fianchetto Line"), 'Four Knights Variation, Fianchetto Line');
  assert.equal(variationName("English Opening: King's English Variation"), "King's English Variation");
  assert.equal(variationName('English Opening'), null);
});

test('the next unseen move branches from the deepest fork of the line first', () => {
  const t = tree([['R', 'A', 'trunk', 1, 1], ['R', 'F', 'variant', 1, 0], ['A', 'B', 'main', 1, 1], ['A', 'C', 'variant', 2, 1], ['B', 'D', 'main', 1, 1], ['B', 'E', 'variant', 3, 0]]);
  assert.equal(nextUnseen(t, stepsTo(t, 'D'))?.to, 'E');
  assert.equal(nextUnseen(t, stepsTo(t, 'C'))?.to, 'E');
});

test('the next unseen move under a fork is the one with the lowest level', () => {
  const t = tree([['R', 'A', 'main', 1, 1], ['A', 'B', 'main', 1, 1], ['R', 'C', 'variant', 1, 1], ['C', 'D', 'variant', 3, 0], ['C', 'E', 'variant', 2, 0]]);
  assert.equal(nextUnseen(t, stepsTo(t, 'B'))?.to, 'E');
});

test('punishments do not count as unseen, so a fully seen course has no next move', () => {
  const t = tree([['R', 'A', 'main', 1, 1], ['R', 'B', 'blunder', 2, 1], ['B', 'C', 'punish', 2, 0]]);
  assert.equal(nextUnseen(t, stepsTo(t, 'A')), undefined);
});

test('playing on follows the stored engine line from the end of a variation', () => {
  const start = fenAfter('c4', 'e5', 'Nc3', 'Nf6', 'Nf3', 'Nc6', 'g3', 'Bc5');
  const pv = ['f1g2', 'e8g8', 'e1g1', 'f8e8', 'e2e3', 'd7d6', 'd2d4', 'c5b6'];
  assert.deepEqual(lineSans(start, pv), ['Bg2', 'O-O', 'O-O', 'Re8', 'e3', 'd6', 'd4', 'Bb6']);
});

test('playing a move in the browser writes castling as the king’s two-square move and promotes to a queen', () => {
  const castle = playUci(fenAfter('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5'), 'e1g1');
  assert.equal(castle?.san, 'O-O');
  assert.equal(castle?.uci, 'e1g1');
  assert.equal(castle?.position.turn, 'black');
  assert.equal(playUci('7k/P7/8/8/8/8/8/K7 w - - 0 1', 'a7a8')?.san, 'a8=Q+');
  assert.equal(playUci(fenAfter('e4'), 'e2e4'), undefined);
});

test('opening names from the Lichess table are shown in British spelling', () => {
  assert.equal(british('Slav Defense'), 'Slav Defence');
  assert.equal(british('Italian Game: Classical Variation, Center Attack'), 'Italian Game: Classical Variation, Centre Attack');
  assert.equal(british('Scandinavian Defense: Mieses-Kotroc Variation'), 'Scandinavian Defence: Mieses-Kotroc Variation');
});
