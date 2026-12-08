import type { DatabaseSync } from 'node:sqlite';
import { cached } from './db.ts';

export interface ExplorerMove {
  uci: string;
  games: number;
  share: number;
}

interface ExplorerResponse {
  white: number;
  draws: number;
  black: number;
  moves: { uci: string; white: number; draws: number; black: number }[];
}

const RATINGS = '1400,1600,1800';
const SPEEDS = 'blitz,rapid,classical';

export const explorerEnabled = () => Boolean(process.env.LICHESS_TOKEN);

/** What club players actually play from this position, from the Lichess opening explorer. */
export async function clubMoves(db: DatabaseSync, fen: string): Promise<ExplorerMove[]> {
  const response = await cached(db, `explorer:${RATINGS}:${SPEEDS}:${fen}`, () => fetchExplorer(fen, process.env.LICHESS_TOKEN));
  const total = response.white + response.draws + response.black;
  return response.moves.map((m) => {
    const games = m.white + m.draws + m.black;
    return { uci: m.uci, games, share: total ? games / total : 0 };
  });
}

async function fetchExplorer(fen: string, token: string | undefined): Promise<ExplorerResponse> {
  const url = new URL('https://explorer.lichess.ovh/lichess');
  url.search = new URLSearchParams({ variant: 'standard', speeds: SPEEDS, ratings: RATINGS, moves: '20', topGames: '0', recentGames: '0', fen }).toString();
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (res.ok) return (await res.json()) as ExplorerResponse;
    if (res.status !== 429 || attempt >= 5) throw new Error(`Explorer returned ${res.status} for ${fen}`);
    await new Promise((r) => setTimeout(r, 60_000));
  }
}
