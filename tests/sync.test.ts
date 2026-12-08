import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { ensureGamesSchema } from '../src/lib/server/games.ts';
import { ensureProgressSchema, getSetting, setSetting } from '../src/lib/server/progress.ts';
import { accounts, type ChesscomGame, chesscomGame, chesscomGames, importGames, lichessGames, setUsername, syncDue } from '../src/lib/server/sync.ts';

let db: DatabaseSync;

beforeEach(() => {
  db = new DatabaseSync(':memory:');
  ensureProgressSchema(db);
  ensureGamesSchema(db);
});

afterEach(() => mock.restoreAll());

/** Answers each request from the longest route the URL starts with, or 404. */
function serve(routes: Record<string, unknown>) {
  return mock.method(globalThis, 'fetch', async (url: string) => {
    const key = Object.keys(routes).filter((k) => url.startsWith(k)).sort((a, b) => b.length - a.length)[0];
    if (!key) return new Response('{}', { status: 404 });
    const body = routes[key];
    if (body instanceof Response) return body;
    return new Response(typeof body === 'string' ? body : JSON.stringify(body));
  });
}

const urls = (fetch: ReturnType<typeof serve>) => fetch.mock.calls.map((c) => new URL(c.arguments[0] as string));

const lichessGame = (over: object = {}) => ({
  id: 'g1', variant: 'standard', speed: 'blitz', status: 'mate', createdAt: 1_700_000_000_000,
  players: { white: { user: { name: 'Tester' }, rating: 1500 }, black: { user: { name: 'Rival' }, rating: 1600 } },
  winner: 'white', moves: 'e4 e5 Nf3', opening: { name: "King's Knight Opening" }, ...over,
});
const ndjson = (...games: object[]) => games.map((g) => JSON.stringify(g)).join('\n') + '\n';

const pgn = (moves: string) => `[Event "Live Chess"]
[Site "Chess.com"]
[UTCDate "2026.09.24"]
[UTCTime "17:25:26"]
[Result "*"]

${moves} *`;

const chesscom = (over: Partial<ChesscomGame> = {}): ChesscomGame => ({
  url: 'https://www.chess.com/game/live/123', pgn: pgn('1. e4 {[%clk 0:02:59.9]} 1... e5 {[%clk 0:02:58]} 2. Nf3 {[%clk 0:02:57]}'),
  rules: 'chess', time_class: 'blitz', end_time: 1_790_000_000,
  initial_setup: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  white: { username: 'Tester', rating: 1500, result: 'win' }, black: { username: 'rival', rating: 1600, result: 'resigned' }, ...over,
});

test('a token saved by an earlier version is forgotten', () => {
  setSetting(db, 'lichess_token', 'lip_old');
  ensureProgressSchema(db);
  assert.equal(getSetting(db, 'lichess_token'), undefined);
});

test('a username is checked with Lichess and stored as Lichess spells it', async () => {
  const fetch = serve({ 'https://lichess.org/api/user/tester': { username: 'Tester' } });
  assert.equal(await setUsername(db, 'lichess', '  tester \n'), 'Tester');
  assert.equal(getSetting(db, 'lichess_user'), 'Tester');
  const init = fetch.mock.calls[0].arguments[1] as RequestInit;
  assert.match((init.headers as Record<string, string>)['User-Agent'], /open-chessame/);
});

test('Chess.com spells the name in the profile URL', async () => {
  serve({ 'https://api.chess.com/pub/player/hikaru': { username: 'hikaru', url: 'https://www.chess.com/member/Hikaru' } });
  assert.equal(await setUsername(db, 'chesscom', 'HIKARU'), 'Hikaru');
  assert.deepEqual(accounts(db).find((a) => a.id === 'chesscom'), { id: 'chesscom', name: 'Chess.com', user: 'Hikaru', url: 'https://www.chess.com/member/Hikaru' });
});

test('an unknown player is not stored and the saved name is kept', async () => {
  setSetting(db, 'lichess_user', 'Old');
  serve({});
  await assert.rejects(setUsername(db, 'lichess', 'nobody'), /Lichess has no player called nobody/);
  assert.equal(getSetting(db, 'lichess_user'), 'Old');
});

test('a name with other characters is refused without asking the site', async () => {
  const fetch = serve({});
  await assert.rejects(setUsername(db, 'chesscom', '../games'), /only letters, digits/);
  assert.equal(fetch.mock.callCount(), 0);
});

test('an empty name removes the username', async () => {
  setSetting(db, 'chesscom_user', 'Tester');
  assert.equal(await setUsername(db, 'chesscom', ' '), undefined);
  assert.equal(accounts(db).find((a) => a.id === 'chesscom')?.user, undefined);
});

test('a sync is due with a username and no sync in the last 24 hours', () => {
  const now = Date.parse('2026-11-25T12:00:00Z');
  assert.equal(syncDue(db, now), false);
  setSetting(db, 'lichess_user', 'Tester');
  assert.equal(syncDue(db, now), true);
  setSetting(db, 'games_synced_at', '2026-11-25T00:00:00Z');
  assert.equal(syncDue(db, now), false);
  assert.equal(syncDue(db, now + 13 * 60 * 60 * 1000), true);
});

test('a new username makes a sync due straight away', async () => {
  setSetting(db, 'lichess_user', 'Old');
  setSetting(db, 'games_synced_at', new Date().toISOString());
  serve({ 'https://lichess.org/api/user/new': { username: 'New' } });
  await setUsername(db, 'lichess', 'new');
  assert.equal(syncDue(db), true);
});

test('the first Lichess sync asks for the latest 500 games, later ones for games since the last', async () => {
  const fetch = serve({ 'https://lichess.org/api/games/user/Tester': ndjson() });
  await lichessGames('Tester');
  await lichessGames('Tester', 123);
  const [first, later] = urls(fetch).map((u) => Object.fromEntries(u.searchParams));
  assert.deepEqual(first, { moves: 'true', opening: 'true', ongoing: 'true', max: '500' });
  assert.deepEqual(later, { moves: 'true', opening: 'true', ongoing: 'true', since: '123' });
});

test('Lichess games are stored from the player side, standard chess only', async () => {
  serve({
    'https://lichess.org/api/games/user/tester': ndjson(
      lichessGame(),
      lichessGame({ id: 'g2', winner: undefined, players: { white: { user: { name: 'Rival' }, rating: 1700 }, black: { user: { name: 'TESTER' }, rating: 1550 } } }),
      lichessGame({ id: 'g3', variant: 'chess960' }),
    ),
  });
  const { games } = await lichessGames('tester');
  assert.deepEqual(games.map((g) => [g.id, g.color, g.result, g.my_rating, g.opp_name]), [['g1', 'white', 'win', 1500, 'Rival'], ['g2', 'black', 'draw', 1550, 'Rival']]);
  assert.equal(games[0].played_at, '2023-11-14T22:13:20.000Z');
  assert.equal(games[0].source, 'lichess');
});

test('a Lichess game still being played holds the next sync back to when it started', async () => {
  const replies = (...games: object[]) => serve({ 'https://lichess.org/api/games/user/Tester': ndjson(...games) });
  replies(lichessGame({ createdAt: 2000 }), lichessGame({ id: 'live', status: 'started', createdAt: 1000 }));
  assert.equal((await lichessGames('Tester')).next, 1000);
  mock.restoreAll();
  replies(lichessGame({ createdAt: 2000 }));
  assert.equal((await lichessGames('Tester')).next, 2001);
  mock.restoreAll();
  replies();
  assert.equal((await lichessGames('Tester')).next, undefined);
  assert.equal((await lichessGames('Tester', 50)).next, 50);
});

test('Chess.com results are wins, draws and losses for the player', () => {
  const result = (mine: string) => chesscomGame('tester', chesscom({ white: { username: 'Tester', result: mine } }))?.result;
  assert.deepEqual(['win', 'agreed', 'repetition', 'stalemate', 'timevsinsufficient', 'resigned', 'checkmated', 'timeout'].map(result),
    ['win', 'draw', 'draw', 'draw', 'draw', 'loss', 'loss', 'loss']);
  assert.equal(chesscomGame('rival', chesscom())?.color, 'black');
});

test('a Chess.com game keeps its moves without clocks, its start time and a site-prefixed id', () => {
  const game = chesscomGame('Tester', chesscom({ url: 'https://www.chess.com/game/daily/987', time_class: 'daily' }))!;
  assert.equal(game.moves, 'e4 e5 Nf3');
  assert.equal(game.played_at, '2026-09-24T17:25:26.000Z');
  assert.equal(game.id, 'chesscom-daily-987');
  assert.equal(game.speed, 'correspondence');
  assert.equal(game.opening_name, "King's Knight Opening");
  assert.deepEqual([game.source, game.opp_name, game.opp_rating], ['chesscom', 'rival', 1600]);
});

test('only standard Chess.com games from the usual start are kept', () => {
  assert.equal(chesscomGame('Tester', chesscom({ rules: 'chess960' })), undefined);
  assert.equal(chesscomGame('Tester', chesscom({ initial_setup: '4k3/8/8/8/8/8/8/4K2R w K - 0 1' })), undefined);
});

test('the first Chess.com sync walks back from the latest month until it has 500 games', async () => {
  const many = Array.from({ length: 500 }, (_, i) => chesscom({ url: `https://www.chess.com/game/live/${i}` }));
  const fetch = serve({
    'https://api.chess.com/pub/player/tester/games/archives': { archives: ['2026/09', '2026/10', '2026/11'].map((m) => `https://api.chess.com/pub/player/tester/games/${m}`) },
    'https://api.chess.com/pub/player/tester/games/2026/11': { games: many },
    'https://api.chess.com/pub/player/tester/games/2026/1': { games: [chesscom()] },
  });
  const first = await chesscomGames('Tester');
  assert.equal(first.games.length, 500);
  assert.equal(first.next, '2026/10');
  assert.deepEqual(urls(fetch).map((u) => u.pathname), ['/pub/player/tester/games/archives', '/pub/player/tester/games/2026/11']);
});

test('later Chess.com syncs fetch the month before the latest and on', async () => {
  const fetch = serve({
    'https://api.chess.com/pub/player/tester/games/archives': { archives: ['2025/11', '2025/12', '2026/01'].map((m) => `https://api.chess.com/pub/player/tester/games/${m}`) },
    'https://api.chess.com/pub/player/tester/games/': { games: [chesscom()] },
  });
  const later = await chesscomGames('Tester', '2025/12');
  assert.equal(later.next, '2025/12');
  assert.deepEqual(urls(fetch).slice(1).map((u) => u.pathname), ['/pub/player/tester/games/2026/01', '/pub/player/tester/games/2025/12']);
});

test('a site that fails does not stop the other, and the sync is tried again next visit', async () => {
  setSetting(db, 'lichess_user', 'Tester');
  setSetting(db, 'chesscom_user', 'Tester');
  serve({
    'https://lichess.org/api/games/user/Tester': ndjson(lichessGame()),
    'https://api.chess.com/pub/player/tester/games/archives': new Response('', { status: 500 }),
  });
  const { imported, errors } = await importGames(db);
  assert.deepEqual(imported, [{ site: 'Lichess', user: 'Tester', added: 1 }]);
  assert.deepEqual(errors, ['Chess.com returned 500 for /player/tester/games/archives']);
  assert.equal(getSetting(db, 'games_synced_at'), undefined);
  assert.deepEqual(JSON.parse(getSetting(db, 'lichess_sync')!), { user: 'Tester', next: 1_700_000_000_001 });
});

test('a sync stores each game once and records when it ran', async () => {
  setSetting(db, 'lichess_user', 'Tester');
  const fetch = serve({ 'https://lichess.org/api/games/user/Tester': ndjson(lichessGame()) });
  assert.equal((await importGames(db)).imported[0].added, 1);
  assert.equal((await importGames(db)).imported[0].added, 0);
  assert.equal(urls(fetch)[1].searchParams.get('since'), '1700000000001');
  assert.equal(syncDue(db), false);
  assert.deepEqual(db.prepare('SELECT id, source FROM games').all().map((r) => ({ ...r })), [{ id: 'g1', source: 'lichess' }]);
});

test('sync state belongs to the username it was saved for', async () => {
  setSetting(db, 'lichess_user', 'New');
  setSetting(db, 'lichess_sync', JSON.stringify({ user: 'Old', next: 999 }));
  const fetch = serve({ 'https://lichess.org/api/games/user/New': ndjson() });
  await importGames(db);
  assert.equal(urls(fetch)[0].searchParams.get('max'), '500');
});
