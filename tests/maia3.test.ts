import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Chess } from 'chess.js';
import { encode, moveIndex, openMaia3 } from '../src/lib/server/maia3.ts';
import { maiaModel } from '../src/lib/server/paths.ts';

test('moves are indexed from-square by to-square, with the 256 promotions after them', () => {
  assert.equal(moveIndex('a1a1'), 0);
  assert.equal(moveIndex('e2e4'), 12 * 64 + 28);
  assert.equal(moveIndex('a7a8q'), 4096);
  assert.equal(moveIndex('b7a8r'), 4096 + 8 * 4 + 1);
  assert.equal(moveIndex('h7h8n'), 4351);
});

test('the board is seen from the side to move, the same in all eight history slots', () => {
  const at = (tokens: Float32Array, square: number, history: number, feature: number) => tokens[square * 96 + history * 12 + feature];
  const white = encode(new Chess());
  const black = encode(new Chess('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1'));
  for (let h = 0; h < 8; h++) {
    assert.equal(at(white, 4, h, 5), 1, 'own king on e1');
    assert.equal(at(white, 60, h, 11), 1, "opponent's king on e8");
    assert.equal(at(black, 4, h, 5), 1, "Black's king, mirrored to e1");
    assert.equal(at(black, 36, h, 6), 1, "White's e4 pawn, mirrored to e5");
  }
  assert.equal(white.reduce((a, b) => a + b, 0), 32 * 8);
});

test("Maia-3's move probabilities match CSSLab's own code", { skip: !existsSync(maiaModel) && 'run pnpm maia first' }, async () => {
  const maia = await openMaia3(maiaModel);
  const reference: { fen: string; elo: number; top: { uci: string; p: number }[] }[] = JSON.parse(readFileSync(new URL('maia3-reference.json', import.meta.url), 'utf8'));
  for (const { fen, elo, top } of reference) {
    const guesses = await maia.guesses(fen, elo);
    assert.equal(guesses.reduce((a, g) => a + g.p, 0).toFixed(5), '1.00000');
    for (const [i, expected] of top.entries()) {
      assert.equal(guesses[i].uci, expected.uci, `${fen} at ${elo}`);
      assert.ok(Math.abs(guesses[i].p - expected.p) < 1e-4, `${fen} at ${elo}: ${guesses[i].uci} ${guesses[i].p} vs ${expected.p}`);
    }
  }
});

test('the AGPL Maia files import nothing from the app, and the app imports neither of them', () => {
  const imports = (file: string) => [...readFileSync(file, 'utf8').matchAll(/from '([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(imports('src/lib/server/maia3.ts'), ['chess.js', 'onnxruntime-node']);
  assert.deepEqual(imports('src/lib/server/maia-worker.ts'), ['node:readline', './maia3.ts']);
  const app = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => /\.(ts|svelte)$/.test(f) && !f.endsWith('maia-worker.ts'));
  for (const file of app) assert.ok(!imports(`src/${file}`).some((m) => /maia3\.ts|maia-worker/.test(m)), file);
});
