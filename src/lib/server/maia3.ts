// SPDX-License-Identifier: AGPL-3.0-only
import { Chess } from 'chess.js';
import { InferenceSession, Tensor } from 'onnxruntime-node';

const HISTORY = 8;
const PIECES = 'pnbrqk';
const PROMOTIONS = 'qrbn';

export interface Guess {
  uci: string;
  /** How likely a player of the rating is to choose this move. */
  p: number;
}

const squareIndex = (square: string) => (Number(square[1]) - 1) * 8 + (square.charCodeAt(0) - 97);
const mirror = (uci: string) => uci[0] + (9 - Number(uci[1])) + uci[2] + (9 - Number(uci[3])) + uci.slice(4);

/** Maia-3's index for a move seen from the side to move, which always plays up the board. */
export function moveIndex(uci: string): number {
  const from = squareIndex(uci.slice(0, 2));
  const to = squareIndex(uci.slice(2, 4));
  if (uci.length === 4) return from * 64 + to;
  return 4096 + ((from % 8) * 8 + (to % 8)) * 4 + PROMOTIONS.indexOf(uci[4]);
}

/** The board from the side to move, each square one of 12 pieces, repeated for the 8 positions of history. */
export function encode(chess: Chess): Float32Array {
  const tokens = new Float32Array(64 * 12 * HISTORY);
  const black = chess.turn() === 'b';
  for (const row of chess.board()) {
    for (const piece of row) {
      if (!piece) continue;
      const square = squareIndex(piece.square);
      const seen = black ? (7 - Math.floor(square / 8)) * 8 + (square % 8) : square;
      const feature = PIECES.indexOf(piece.type) + (piece.color === chess.turn() ? 0 : 6);
      for (let h = 0; h < HISTORY; h++) tokens[seen * 12 * HISTORY + h * 12 + feature] = 1;
    }
  }
  return tokens;
}

export async function openMaia3(model: string) {
  const session = await InferenceSession.create(model);
  return {
    /** Every legal move with the chance a player of `elo` facing `opponentElo` picks it, most likely first. */
    async guesses(fen: string, elo: number, opponentElo = elo): Promise<Guess[]> {
      const chess = new Chess(fen);
      const black = chess.turn() === 'b';
      const legal = chess.moves({ verbose: true }).map((m) => m.from + m.to + (m.promotion ?? ''));
      if (!legal.length) return [];
      const { policy } = await session.run({
        tokens: new Tensor('float32', encode(chess), [1, 64, 12 * HISTORY]),
        elo_self: new Tensor('float32', [elo], [1]),
        elo_oppo: new Tensor('float32', [opponentElo], [1]),
      });
      const logits = policy.data as Float32Array;
      const scores = legal.map((uci) => logits[moveIndex(black ? mirror(uci) : uci)]);
      const top = Math.max(...scores);
      const weights = scores.map((s) => Math.exp(s - top));
      const total = weights.reduce((a, b) => a + b, 0);
      return legal.map((uci, i) => ({ uci, p: weights[i] / total })).sort((a, b) => b.p - a.p);
    },
  };
}
