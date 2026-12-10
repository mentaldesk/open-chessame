import type { DatabaseSync } from 'node:sqlite';
import { Chess } from 'chess.js';
import { ensureGamesSchema } from './games.ts';
import { openingName } from './names.ts';
import { deleteSetting, getSetting, setSetting } from './progress.ts';

export const SITES = [
  { id: 'lichess', name: 'Lichess', profile: 'https://lichess.org/@/' },
  { id: 'chesscom', name: 'Chess.com', profile: 'https://www.chess.com/member/' },
] as const;
export type SiteId = (typeof SITES)[number]['id'];

export interface Account { id: SiteId; name: string; user?: string; url?: string }

export interface ImportedGame {
  id: string; source: SiteId; played_at: string; speed: string; color: 'white' | 'black'; my_rating: number | null;
  opp_rating: number | null; opp_name: string | null; result: 'win' | 'draw' | 'loss'; moves: string; opening_name: string | null;
}

const FIRST_SYNC = 500;
const DAY = 24 * 60 * 60 * 1000;
const SYNCED_AT = 'games_synced_at';
export const USER_AGENT = 'open-chessame (https://github.com/mentaldesk/open-chessame)';
const userKey = (site: SiteId) => `${site}_user`;
const stateKey = (site: SiteId) => `${site}_sync`;

export function accounts(db: DatabaseSync): Account[] {
  return SITES.map((s) => {
    const user = getSetting(db, userKey(s.id));
    return { id: s.id, name: s.name, user, url: user && s.profile + user };
  });
}

/** Checks the player exists and stores the name as the site spells it. An empty name removes it. */
export async function setUsername(db: DatabaseSync, site: SiteId, name: string): Promise<string | undefined> {
  name = name.trim();
  if (!name) {
    deleteSetting(db, userKey(site));
    return undefined;
  }
  if (!/^[\w-]+$/.test(name)) throw new Error('A username has only letters, digits, - and _');
  const player = site === 'lichess' ? await lichessPlayer(name) : await chesscomPlayer(name);
  if (player !== getSetting(db, userKey(site))) deleteSetting(db, SYNCED_AT);
  setSetting(db, userKey(site), player);
  return player;
}

/** The Lichess account signed in with becomes the Lichess username, unless the player set one. */
export function adoptLichessUser(db: DatabaseSync, name: string): boolean {
  if (getSetting(db, userKey('lichess'))) return false;
  deleteSetting(db, SYNCED_AT);
  setSetting(db, userKey('lichess'), name);
  return true;
}

export function syncDue(db: DatabaseSync, now = Date.now()): boolean {
  const last = getSetting(db, SYNCED_AT);
  return accounts(db).some((a) => a.user) && (!last || now - Date.parse(last) > DAY);
}

export interface Imported { site: string; user: string; added: number }

/** A site that fails is reported and does not stop the others. */
export async function importGames(db: DatabaseSync): Promise<{ imported: Imported[]; errors: string[] }> {
  ensureGamesSchema(db);
  const insert = db.prepare(`INSERT OR IGNORE INTO games
    (id, source, played_at, speed, color, my_rating, opp_rating, opp_name, result, moves, opening_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const imported: Imported[] = [];
  const errors: string[] = [];
  for (const { id, name, user } of accounts(db)) {
    if (!user) continue;
    try {
      const saved = JSON.parse(getSetting(db, stateKey(id)) ?? '{}') as { user?: string; next?: number | string };
      const from = saved.user === user ? saved.next : undefined;
      const { games, next } = id === 'lichess' ? await lichessGames(user, from as number | undefined) : await chesscomGames(user, from as string | undefined);
      let added = 0;
      for (const g of games) {
        added += Number(insert.run(g.id, g.source, g.played_at, g.speed, g.color, g.my_rating, g.opp_rating, g.opp_name, g.result, g.moves, g.opening_name).changes);
      }
      if (next !== undefined) setSetting(db, stateKey(id), JSON.stringify({ user, next }));
      imported.push({ site: name, user, added });
    } catch (error) {
      const message = (error as Error).message;
      errors.push(message.includes(name) ? message : `${name}: ${message}`);
    }
  }
  if (imported.length && !errors.length) setSetting(db, SYNCED_AT, new Date().toISOString());
  return { imported, errors };
}

async function siteFetch(site: string, url: string, accept = 'application/json') {
  const res = await fetch(url, { headers: { Accept: accept, 'User-Agent': USER_AGENT } }).catch(() => {
    throw new Error(`Could not reach ${site}`);
  });
  if (res.status === 429) throw new Error(`${site} asked for fewer requests: try again in a minute`);
  return res;
}

const resultFor = (color: 'white' | 'black', winner: 'white' | 'black' | undefined) => (!winner ? 'draw' : winner === color ? 'win' : 'loss');

async function lichessPlayer(name: string): Promise<string> {
  const res = await siteFetch('Lichess', `https://lichess.org/api/user/${name}`);
  if (res.status === 404) throw new Error(`Lichess has no player called ${name}`);
  if (!res.ok) throw new Error(`Lichess returned ${res.status}`);
  return ((await res.json()) as { username: string }).username;
}

interface LichessGame {
  id: string;
  variant: string;
  speed: string;
  status: string;
  createdAt: number;
  players: Record<'white' | 'black', { user?: { name: string }; rating?: number; aiLevel?: number }>;
  winner?: 'white' | 'black';
  moves?: string;
  opening?: { name: string };
}

/**
 * The latest standard games the first time, then those started since `since` (ms).
 * `next` stays before any game still being played, so it is fetched once it ends.
 */
export async function lichessGames(user: string, since?: number): Promise<{ games: ImportedGame[]; next?: number }> {
  const query = new URLSearchParams({ moves: 'true', opening: 'true', ongoing: 'true' });
  if (since) query.set('since', String(since));
  else query.set('max', String(FIRST_SYNC));
  const res = await siteFetch('Lichess', `https://lichess.org/api/games/user/${user}?${query}`, 'application/x-ndjson');
  if (!res.ok) throw new Error(`Lichess returned ${res.status} for ${user}'s games`);
  const games: ImportedGame[] = [];
  let newest = since ?? 0;
  let ongoing = Infinity;
  for (const line of (await res.text()).split('\n').filter(Boolean)) {
    const g = JSON.parse(line) as LichessGame;
    if (g.status === 'created' || g.status === 'started') {
      ongoing = Math.min(ongoing, g.createdAt);
      continue;
    }
    newest = Math.max(newest, g.createdAt + 1);
    if (g.variant !== 'standard' || !g.moves) continue;
    const color = g.players.white.user?.name.toLowerCase() === user.toLowerCase() ? 'white' : 'black';
    const opp = g.players[color === 'white' ? 'black' : 'white'];
    games.push({
      id: g.id, source: 'lichess', played_at: new Date(g.createdAt).toISOString(), speed: g.speed, color,
      my_rating: g.players[color].rating ?? null, opp_rating: opp.rating ?? null,
      opp_name: opp.user?.name ?? (opp.aiLevel ? `Stockfish level ${opp.aiLevel}` : null),
      result: resultFor(color, g.winner), moves: g.moves, opening_name: g.opening?.name ?? null,
    });
  }
  const next = Math.min(newest || Infinity, ongoing);
  return { games, next: next === Infinity ? undefined : next };
}

async function chesscomJson<T>(path: string): Promise<T> {
  const res = await siteFetch('Chess.com', `https://api.chess.com/pub${path}`);
  if (!res.ok) throw new Error(`Chess.com returned ${res.status} for ${path}`);
  return (await res.json()) as T;
}

async function chesscomPlayer(name: string): Promise<string> {
  const res = await siteFetch('Chess.com', `https://api.chess.com/pub/player/${name.toLowerCase()}`);
  if (res.status === 404) throw new Error(`Chess.com has no player called ${name}`);
  if (!res.ok) throw new Error(`Chess.com returned ${res.status}`);
  return ((await res.json()) as { url: string }).url.split('/').at(-1)!;
}

interface ChesscomSide { username: string; rating?: number; result: string }
export interface ChesscomGame {
  url: string;
  pgn?: string;
  rules: string;
  time_class: string;
  end_time: number;
  initial_setup?: string;
  white: ChesscomSide;
  black: ChesscomSide;
}

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const DRAWS = new Set(['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient']);

export function chesscomGame(user: string, g: ChesscomGame): ImportedGame | undefined {
  if (g.rules !== 'chess' || !g.pgn || (g.initial_setup && g.initial_setup !== START)) return undefined;
  const game = new Chess();
  try {
    game.loadPgn(g.pgn);
  } catch {
    return undefined;
  }
  const sans = game.history();
  if (!sans.length) return undefined;
  const color = g.white.username.toLowerCase() === user.toLowerCase() ? 'white' : 'black';
  const me = g[color];
  const opp = g[color === 'white' ? 'black' : 'white'];
  const { UTCDate: date, UTCTime: time } = game.getHeaders();
  const started = date && time ? new Date(`${date.replaceAll('.', '-')}T${time}Z`) : new Date(g.end_time * 1000);
  return {
    id: `chesscom-${g.url.split('/').slice(-2).join('-')}`, source: 'chesscom', played_at: started.toISOString(),
    speed: g.time_class === 'daily' ? 'correspondence' : g.time_class, color, my_rating: me.rating ?? null,
    opp_rating: opp.rating ?? null, opp_name: opp.username,
    result: me.result === 'win' ? 'win' : DRAWS.has(me.result) ? 'draw' : 'loss',
    moves: sans.join(' '), opening_name: openingName(sans),
  };
}

const previousMonth = (month: string) => {
  const [y, m] = month.split('/').map(Number);
  return m === 1 ? `${y - 1}/12` : `${y}/${String(m - 1).padStart(2, '0')}`;
};

/**
 * Monthly archives from `from` ('YYYY/MM') on, or back from the latest until there are enough games.
 * `next` is the month before the latest, because a finished game can take a day to reach its archive.
 */
export async function chesscomGames(user: string, from?: string): Promise<{ games: ImportedGame[]; next?: string }> {
  const name = user.toLowerCase();
  const { archives } = await chesscomJson<{ archives: string[] }>(`/player/${name}/games/archives`);
  const months = archives.map((url) => url.split('/').slice(-2).join('/'));
  let games: ImportedGame[] = [];
  for (const month of months.filter((m) => !from || m >= from).reverse()) {
    const archive = await chesscomJson<{ games: ChesscomGame[] }>(`/player/${name}/games/${month}`);
    games.push(...archive.games.flatMap((g) => chesscomGame(user, g) ?? []));
    if (!from && games.length >= FIRST_SYNC) break;
  }
  if (!from) games = games.sort((a, b) => b.played_at.localeCompare(a.played_at)).slice(0, FIRST_SYNC);
  const latest = months.at(-1);
  return { games, next: latest ? previousMonth(latest) : from };
}
