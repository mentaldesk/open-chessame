import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { epd, fen, fromFen, moveFromUci, play, startPosition } from '../src/lib/server/chess.ts';
import { type MoveRow, openDb } from '../src/lib/server/db.ts';
import { buildMoveFacts } from '../src/lib/server/move-facts.ts';
import { getOpening } from '../src/lib/server/openings.ts';
import { ensureSettledSchema } from '../src/lib/server/settle.ts';

const dir = mkdtempSync(join(tmpdir(), 'chessame-facts-'));
after(() => rmSync(dir, { recursive: true }));

function mistakeFacts(startFen: string, uci: string, pv: string[], best: string[]) {
  const db = openDb(join(dir, `${Math.random()}.db`));
  const from = fromFen(startFen);
  const played = play(from, moveFromUci(from, uci));
  const bestSan = play(from, moveFromUci(from, best[0])).san;
  db.prepare("INSERT INTO positions VALUES ('italian', ?, ?, '[]', NULL)").run(epd(from), fen(from));
  db.prepare("INSERT INTO positions VALUES ('italian', ?, ?, '[]', NULL)").run(epd(played.after), fen(played.after));
  db.prepare(`INSERT INTO moves (opening, from_epd, uci, san, to_epd, kind, ply, level, share, games, eval_cp, best_cp, best_san, loss_cp, pv)
    VALUES ('italian', ?, ?, ?, ?, 'mistake', 1, 1, NULL, NULL, 0, 300, ?, 300, ?)`).run(epd(from), uci, played.san, epd(played.after), bestSan, JSON.stringify(pv));
  ensureSettledSchema(db);
  db.prepare('INSERT INTO best_lines VALUES (?, ?)').run(epd(from), best.join(' '));
  return buildMoveFacts(db, getOpening('italian'), db.prepare('SELECT * FROM moves').get() as unknown as MoveRow).facts;
}

function factsFor(startFen: string, ucis: string[], uci: string) {
  const db = openDb(join(dir, `${Math.random()}.db`));
  const from = fromFen(startFen);
  const addPosition = db.prepare("INSERT INTO positions VALUES ('italian', ?, ?, '[]', NULL)");
  addPosition.run(epd(from), fen(from));
  const addMove = db.prepare(`INSERT INTO moves (opening, from_epd, uci, san, to_epd, kind, ply, level, share, games, eval_cp, best_cp, best_san, loss_cp, pv)
    VALUES ('italian', ?, ?, ?, ?, 'main', 1, 1, NULL, NULL, 0, 0, ?, 0, '[]')`);
  for (const u of ucis) {
    const played = play(from, moveFromUci(from, u));
    addPosition.run(epd(played.after), fen(played.after));
    addMove.run(epd(from), u, played.san, epd(played.after), played.san);
  }
  const move = db.prepare('SELECT * FROM moves WHERE uci = ?').get(uci) as unknown as MoveRow;
  return buildMoveFacts(db, getOpening('italian'), move).facts;
}

const start = fen(startPosition());

test('a move the course covers alone is not presented as forced', () => {
  assert.match(factsFor(start, ['e2e4'], 'e2e4'), /no other move from this position, but other moves are legal/);
});

test('a move with course alternatives lists them instead', () => {
  const facts = factsFor(start, ['e2e4', 'd2d4'], 'e2e4');
  assert.match(facts, /Other moves the course covers from the same position: d4/);
  assert.doesNotMatch(facts, /not forced/);
});

test('the only legal move is called that', () => {
  assert.match(factsFor('7k/8/8/8/8/8/6q1/7K w - - 0 1', ['h1g2'], 'h1g2'), /It is the only legal move\./);
});

test('a mistake whose own line loses nothing is compared with the line the best move wins more in', () => {
  const hanging = '4k3/8/8/8/3n4/8/8/3QK3 w - - 0 1';
  const facts = mistakeFacts(hanging, 'e1f2', ['d4e6', 'f2g3'], ['d1d4', 'e8e7']);
  assert.match(facts, /Instead, the best move Qxd4 wins more: the engine continues 1\. Qxd4, and then White has an extra queen .* That is 3 pawns' worth more than at the end of the line after Kf2\./);
  assert.doesNotMatch(mistakeFacts(hanging, 'd1e2', ['d4e2', 'e1e2'], ['d1d4', 'e8e7']), /wins more/);
});

test('a capture both moves make is not counted as what the mistake misses', () => {
  const recapture = 'r2Qk3/8/8/4p3/8/5N2/8/4K3 b - - 0 1';
  assert.match(mistakeFacts(recapture, 'e8d8', ['f3e5'], ['a8d8', 'e1e2']), /the best move Rxd8 wins more: the engine continues 1\.\.\. Rxd8, .* That is a pawn's worth more than at the end of the line after Kxd8\./);
});
