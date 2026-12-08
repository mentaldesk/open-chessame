import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type ReadinessMove, courseMoves, movesByPosition, readiness } from '../src/lib/server/readiness.ts';
import type { MoveKind } from '../src/lib/types.ts';

type Move = ReadinessMove & { name: string };
const move = (name: string, from_epd: string, to_epd: string, kind: MoveKind = 'main', share: number | null = null, opening = 'test'): Move =>
  ({ name, opening, from_epd, to_epd, kind, share });
const graph = (moves: Move[]) => courseMoves('test', movesByPosition(moves), moves);

const moves = [
  move('e4', 'start w', 'e4 b'),
  move('f3', 'start w', 'f3 b', 'mistake'),
  move('c5', 'e4 b', 'c5 w', 'main', 0.6),
  move('e5', 'e4 b', 'e5 w', 'variant', 0.4),
  move('Nf3 after c5', 'c5 w', 'c5Nf3 b'),
  move('Nf3 after e5', 'e5 w', 'e5Nf3 b'),
];
const knowing = (...names: string[]) => (m: Move) => names.includes(m.name);

test('readiness is nothing until you know your first move', () => {
  assert.equal(readiness(graph(moves), 'start w', 'white', knowing('Nf3 after c5', 'Nf3 after e5')), 0);
});

test("readiness counts the opponent's replies by how often club players choose them", () => {
  assert.equal(readiness(graph(moves), 'start w', 'white', knowing('e4', 'Nf3 after c5')), 0.6);
  assert.equal(readiness(graph(moves), 'start w', 'white', knowing('e4', 'Nf3 after e5')), 0.4);
});

test('readiness is complete without knowing your own mistakes', () => {
  assert.equal(readiness(graph(moves), 'start w', 'white', knowing('e4', 'Nf3 after c5', 'Nf3 after e5')), 1);
});

test('readiness needs the move that punishes an opponent mistake', () => {
  const withBlunder = [...moves, move('Qh4', 'e4 b', 'Qh4 w', 'blunder', 0.2), move('Nf3 punishing Qh4', 'Qh4 w', 'Qh4Nf3 b', 'punish')];
  const all = ['e4', 'Nf3 after c5', 'Nf3 after e5'];
  assert.equal(readiness(graph(withBlunder), 'start w', 'white', knowing(...all)), 1 / 1.2);
  assert.equal(readiness(graph(withBlunder), 'start w', 'white', knowing(...all, 'Nf3 punishing Qh4')), 1);
});

test('replies without club statistics share equally', () => {
  const line = [move('e4', 'start w', 'e4 b'), move('a6', 'e4 b', 'a6 w'), move('h6', 'e4 b', 'h6 w'), move('d4', 'a6 w', 'd4 b'), move('Nf3', 'h6 w', 'Nf3 b')];
  assert.equal(readiness(graph(line), 'start w', 'white', knowing('e4', 'd4')), 0.5);
});

test('a line that leads into another opening needs that opening’s moves too', () => {
  const both = [...moves, move('d6', 'c5Nf3 b', 'c5Nf3d6 w', 'main', 1, 'other'), move('d4', 'c5Nf3d6 w', 'd4 b', 'main', null, 'other')];
  const ours = courseMoves('test', movesByPosition(both), both);
  assert.equal(readiness(ours, 'start w', 'white', knowing('e4', 'Nf3 after c5', 'Nf3 after e5')), 0.4);
  assert.equal(readiness(ours, 'start w', 'white', knowing('e4', 'Nf3 after c5', 'Nf3 after e5', 'd4')), 1);
});
