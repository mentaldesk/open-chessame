import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import { stockfishBinary } from './paths.ts';

export interface EngineLine {
  uci: string;
  /** Centipawns from White's point of view; mates are scored near ±10000. */
  cp: number;
  pv: string[];
}

export class Engine {
  private proc: ChildProcessWithoutNullStreams;
  private listeners = new Set<(line: string) => void>();
  private queue: Promise<unknown> = Promise.resolve();
  private dead: Error | undefined;
  private failed: ((error: Error) => void) | undefined;

  constructor(binary = stockfishBinary) {
    this.proc = spawn(binary);
    this.proc.on('error', (error) => {
      this.dead = new Error(`Stockfish could not start: ${error.message}`);
      this.failed?.(this.dead);
    });
    this.proc.stdin.on('error', () => undefined);
    createInterface({ input: this.proc.stdout }).on('line', (line) => {
      for (const listener of this.listeners) listener(line);
    });
    this.send('uci');
    // With more threads, its answer to a position varies, and is sometimes a bad one.
    this.send('setoption name Threads value 1');
    this.send('setoption name Hash value 256');
  }

  private send(command: string) {
    this.proc.stdin.write(command + '\n');
  }

  /** Evaluates the position; with `moves`, evaluates exactly those moves (or the best `multipv` of them); otherwise the best `multipv` moves. */
  analyse(fen: string, depth: number, moves?: string[], multipv?: number): Promise<EngineLine[]> {
    const run = () =>
      new Promise<EngineLine[]>((resolve, reject) => {
        if (this.dead) return reject(this.dead);
        this.failed = reject;
        const whiteToMove = fen.split(' ')[1] === 'w';
        const lines = new Map<number, EngineLine>();
        const listener = (line: string) => {
          if (line.startsWith('bestmove')) {
            this.listeners.delete(listener);
            resolve([...lines.entries()].sort((a, b) => a[0] - b[0]).map(([, l]) => l));
            return;
          }
          const m = /^info .*?multipv (\d+) score (cp|mate) (-?\d+).*? pv (.+)$/.exec(line);
          if (!m) return;
          const raw = m[2] === 'cp' ? Number(m[3]) : Math.sign(Number(m[3])) * (10000 - Math.abs(Number(m[3])));
          const pv = m[4].split(' ');
          lines.set(Number(m[1]), { uci: pv[0], cp: whiteToMove ? raw : -raw, pv });
        };
        this.listeners.add(listener);
        this.send(`setoption name MultiPV value ${multipv ?? moves?.length ?? 1}`);
        this.send(`position fen ${fen}`);
        this.send(`go depth ${depth}${moves ? ' searchmoves ' + moves.join(' ') : ''}`);
      });
    const result = this.queue.then(run);
    this.queue = result.catch(() => undefined);
    return result;
  }

  quit() {
    this.send('quit');
  }
}

let shared: Engine | undefined;

export const sharedEngine = () => (shared ??= new Engine());
