import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const env = process.env;

/** The desktop app sets these to the player's own folder and to its install folder. */
const data = resolve(env.CHESSAME_DATA ?? 'data');
const resources = resolve(env.CHESSAME_RESOURCES ?? '.');

export const resourcesReadOnly = env.CHESSAME_RESOURCES !== undefined;

export const dbFile = env.CHESSAME_DB ?? join(data, 'chessame.db');
export const speechDir = join(data, 'speech');
export const accountFile = join(data, 'account.json');

export const courseDir = env.CHESSAME_COURSE ?? join(resources, 'course');
export const openingNamesDir = join(resources, 'data', 'chess-openings');
export const maiaDir = env.MAIA_DIR ?? join(resources, 'data', 'maia');
export const maiaModel = join(maiaDir, 'maia3-5m.onnx');
export const maiaWorker = env.CHESSAME_MAIA_WORKER ?? resolve('src/lib/server/maia-worker.ts');
export const narrationDir = join(resources, 'data', 'narration');

function engine(name: string, override: string | undefined): string {
  const bundled = join(resources, 'engines', process.platform === 'win32' ? `${name}.exe` : name);
  return existsSync(bundled) ? bundled : (override ?? name);
}

export const stockfishBinary = engine('stockfish', env.STOCKFISH);
