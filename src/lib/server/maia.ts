import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { maiaModel, maiaWorker } from './paths.ts';

export interface Guess {
  uci: string;
  /** How likely a player of the rating is to choose this move. */
  p: number;
}

export const MAIA_RATINGS = Array.from({ length: 16 }, (_, i) => 400 + 100 * i);

export const maiaRatings = () => (existsSync(maiaModel) ? MAIA_RATINGS : []);

/** Maia-3 runs as a separate program, as Stockfish does, and answers over a pipe. */
class Maia {
  private proc: ChildProcessWithoutNullStreams;
  private waiting = new Map<number, { resolve: (guesses: Guess[]) => void; reject: (error: Error) => void }>();
  private next = 0;

  constructor() {
    this.proc = spawn(process.execPath, ['--no-warnings', maiaWorker, maiaModel], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    });
    const fail = (error: Error) => {
      if (maia === this) maia = undefined;
      for (const { reject } of this.waiting.values()) reject(error);
      this.waiting.clear();
    };
    this.proc.on('error', fail);
    this.proc.on('exit', () => fail(new Error('Maia stopped')));
    this.proc.stderr.on('data', (chunk) => process.stderr.write(chunk));
    this.proc.stdin.on('error', () => undefined);
    createInterface({ input: this.proc.stdout }).on('line', (line) => {
      const answer = JSON.parse(line) as { id: number; guesses?: Guess[]; error?: string };
      const waiter = this.waiting.get(answer.id);
      this.waiting.delete(answer.id);
      if (answer.guesses) waiter?.resolve(answer.guesses);
      else waiter?.reject(new Error(answer.error));
    });
  }

  stop() {
    this.proc.kill();
  }

  /** Every legal move with its probability, most likely first. */
  guesses(fen: string, elo: number): Promise<Guess[]> {
    const id = this.next++;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.proc.stdin.write(`${JSON.stringify({ id, fen, elo })}\n`);
    });
  }
}

let maia: Maia | undefined;

/** With CHESSAME_MAIA_SEED set, as the videos do, the same position always gets the same draw. */
function draw(rating: number, fen: string): number {
  const seed = process.env.CHESSAME_MAIA_SEED;
  if (seed === undefined) return Math.random();
  return createHash('sha256').update(`${seed} ${rating} ${fen}`).digest().readUInt32BE() / 2 ** 32;
}

/** At temperature 0 Maia plays its likeliest move; at 1 it draws from its guesses, mistakes included, as players do. */
export async function maiaMove(rating: number, fen: string, temperature = 0): Promise<string> {
  const guesses = await maiaGuesses(rating, fen);
  if (!guesses.length) throw new Error(`No legal moves in ${fen}`);
  if (!temperature) return guesses[0].uci;
  const weights = guesses.map((g) => g.p ** (1 / temperature));
  let roll = draw(rating, fen) * weights.reduce((sum, w) => sum + w, 0);
  for (const [i, w] of weights.entries()) if ((roll -= w) <= 0) return guesses[i].uci;
  return guesses[0].uci;
}

/** The moves a player of the rating would choose, most likely first. */
export function maiaGuesses(rating: number, fen: string): Promise<Guess[]> {
  maia ??= new Maia();
  return maia.guesses(fen, rating);
}

export function stopMaia() {
  maia?.stop();
  maia = undefined;
}
