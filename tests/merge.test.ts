import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Data, either, game, help, latest, masteryStart, progressDates, slip, slipStart, syncedSetting } from '../src/lib/server/merge.ts';
import { reschedule } from '../src/lib/server/progress.ts';

function* orders<T>(items: T[]): Generator<T[]> {
  if (items.length <= 1) yield items;
  else for (const [i, item] of items.entries()) for (const rest of orders(items.filter((_, j) => j !== i))) yield [item, ...rest];
}

/** Every order of `sides`, merged one after another and also with the result again, ends with `expected`. */
function mergesTo(merge: (a: Data, b: Data) => Data, sides: Data[], expected: Data) {
  for (const order of orders(sides)) {
    const merged = order.reduce((a, b) => merge(a, b));
    assert.deepEqual(merged, expected, JSON.stringify(order));
    for (const side of order) assert.deepEqual(merge(merged, side), expected);
    assert.deepEqual(merge(merged, merged), expected);
  }
  for (const a of sides) for (const b of sides) assert.deepEqual(merge(a, b), merge(b, a));
}

test('a log row on two machines is the same row, kept once', () => {
  const row = { opening: 'italian', from_epd: 'p', uci: 'e2e4', at: '2026-12-01T10:00:00.000Z', mode: 'drill', rating: 3 };
  mergesTo(either, [row, { ...row }], row);
});

test('work paid for is kept whichever machine did it, and two copies settle on one', () => {
  const sides = [{ body: 'one note' }, { body: 'another note' }, { body: 'a third' }];
  mergesTo(either, sides, either(either(sides[0], sides[1]), sides[2]));
});

test('a finished game beats an unfinished one, and the longer of two finished games wins', () => {
  const unfinished = { result: 'unfinished', moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3', changed_at: '2026-12-02T10:00:00.000Z' };
  const short = { result: 'loss', moves: 'e4 e5 Qh5', changed_at: '2026-12-01T10:00:00.000Z' };
  const long = { result: 'win', moves: 'e4 e5 Nf3 Nc6 Bc4', changed_at: '2026-12-01T09:00:00.000Z' };
  mergesTo(game, [unfinished, short, long], long);
});

test('of two unfinished games, the later change wins, so a take-back made after the longer copy holds', () => {
  const longer = { result: 'unfinished', moves: 'e4 e5 Nf3 Nc6', changed_at: '2026-12-01T10:00:00.000Z' };
  const takenBack = { result: 'unfinished', moves: 'e4 e5', changed_at: '2026-12-01T10:01:00.000Z' };
  mergesTo(game, [longer, takenBack], takenBack);
});

test('help taken before a move merges as moreHelp does', () => {
  mergesTo(help, [{ help: 'warning' }, { help: 'move' }, { help: 'hint' }], { help: 'move' });
  mergesTo(help, [{ help: 'takeback' }, { help: 'hint' }], { help: 'takeback' });
});

test('the later change to a setting wins, a delete included', () => {
  const set = { value: 'classic', changed_at: '2026-12-01T10:00:00.000Z' };
  const changed = { value: 'wood', changed_at: '2026-12-02T10:00:00.000Z' };
  const deleted = { value: null, changed_at: '2026-12-03T10:00:00.000Z' };
  const unknown = { value: 'marble', changed_at: null };
  mergesTo(latest, [set, changed, unknown], changed);
  mergesTo(latest, [set, changed, deleted, unknown], deleted);
});

test('settings about this machine never sync', () => {
  for (const key of ['ai', 'games_synced_at', 'lichess_sync', 'chesscom_sync', 'play:levels', 'lichess_token']) assert.equal(syncedSetting(key), false, key);
  for (const key of ['pieces', 'play:level', 'lichess_user', 'side:italian', 'campaign:start:white']) assert.equal(syncedSetting(key), true, key);
});

test('a move keeps the first time it was seen, the last time it was understood, and whether it was sparred', () => {
  const a = { seen_at: '2026-12-02T10:00:00.000Z', understood_at: '2026-12-02T10:05:00.000Z', sparred: 0 };
  const b = { seen_at: '2026-12-01T10:00:00.000Z', understood_at: null, sparred: 2 };
  const c = { seen_at: null, understood_at: '2026-12-03T10:00:00.000Z', sparred: 1 };
  mergesTo(progressDates, [a, b, c], { seen_at: '2026-12-01T10:00:00.000Z', understood_at: '2026-12-03T10:00:00.000Z', sparred: 2 });
});

test('a slip keeps the newer verdict, and of two the same age the one with an explanation and theme', () => {
  const verdict = { kind: 'material', summary: 'Loses a pawn.', punish: 'e5d4', better: 'c2c3', verdict_version: 2 };
  const bare = { ...verdict, explanation: null, theme: null };
  const explained = { ...verdict, explanation: '{"beats":[]}', theme: null };
  const themed = { ...verdict, explanation: '{"beats":[]}', theme: 'hanging-piece' };
  const older = { ...themed, summary: 'Drops a pawn.', verdict_version: 1 };
  mergesTo(slip, [bare, explained, themed, older], themed);
});

test('of two copies of where practice stood before its log, the one with more attempts or reviews', () => {
  const card = (reviews: number) => {
    let s = reschedule(null, 3, new Date('2026-11-01T10:00:00.000Z'));
    for (let i = 1; i < reviews; i++) s = reschedule(s.card, 3, new Date(`2026-11-0${i + 1}T10:00:00.000Z`));
    return s;
  };
  mergesTo(slipStart, [{ attempts: 1, missed: 0 }, { attempts: 3, missed: 1 }], { attempts: 3, missed: 1 });
  mergesTo(masteryStart, [card(1), card(3), card(2)], card(3));
});
