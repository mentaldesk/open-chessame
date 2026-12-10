import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openDb } from '../src/lib/server/db.ts';
import { recordGuardianWin } from '../src/lib/server/guardians.ts';
import { ApiError, ChessameServer, SYNC_VERSION, signInWithLichess } from '../src/lib/server/chessame-server.ts';
import { getSetting, setSetting } from '../src/lib/server/progress.ts';
import { ensureSyncSchema, syncProgress } from '../src/lib/server/sync-progress.ts';
import { fakeChessame, fakeLichess } from './fake-servers.ts';

let lichess: Awaited<ReturnType<typeof fakeLichess>>;
let chessame: Awaited<ReturnType<typeof fakeChessame>>;

before(async () => {
  lichess = await fakeLichess();
  chessame = await fakeChessame(lichess);
});

after(async () => {
  await chessame.close();
  await lichess.close();
});

let tokens = 0;
async function device(id: string, name = 'A machine') {
  const token = `lio_${++tokens}`;
  lichess.tokens.set(token, { id, username: id.toUpperCase() });
  return signInWithLichess(token, name, chessame.url);
}

const status = (promise: Promise<unknown>) => promise.then(() => 200, (error: ApiError) => error.status);

test('a Lichess token is swapped once for a device token', async () => {
  lichess.tokens.set('lio_once', { id: 'once', username: 'Once' });
  const signedIn = await signInWithLichess('lio_once', 'Laptop', chessame.url);
  assert.deepEqual(signedIn.lichess, { id: 'once', username: 'Once' });
  assert.ok(signedIn.deviceToken && signedIn.deviceId);
  assert.ok(lichess.revoked.includes('lio_once'));
  assert.equal(await status(signInWithLichess('lio_once', 'Laptop', chessame.url)), 401);
});

test('two machines sync through the server, every request carrying the sync version and the device token', async () => {
  const [a, b] = [await device('pair', 'Desktop'), await device('pair', 'Laptop')];
  const [one, two] = [openDb(':memory:'), openDb(':memory:')];
  ensureSyncSchema(one);
  ensureSyncSchema(two);
  setSetting(one, 'pieces', 'classic');
  recordGuardianWin(one, 'italian', 'white', 'Baldo');
  chessame.requests.length = 0;

  assert.equal((await syncProgress(one, new ChessameServer(a.deviceToken, chessame.url))).pushed, 2);
  assert.equal((await syncProgress(two, new ChessameServer(b.deviceToken, chessame.url))).pulled, 2);
  assert.equal(getSetting(two, 'pieces'), 'classic');
  assert.deepEqual(two.prepare('SELECT guardian FROM guardian_wins').all().map((r) => r.guardian), ['Baldo']);
  assert.ok(chessame.requests.length >= 3);
  for (const r of chessame.requests) {
    assert.equal(r.version, String(SYNC_VERSION));
    assert.ok([a.deviceToken, b.deviceToken].includes(r.token!));
  }
});

test('a push the server finds too big goes again in halves, in order', async () => {
  const { deviceToken } = await device('big');
  const server = new ChessameServer(deviceToken, chessame.url);
  const rows = Array.from({ length: 7 }, (_, i) => ({ table: 'settings', key: `k${i}`, data: { value: String(i) } }));
  chessame.settings.maxRows = 3;
  chessame.requests.length = 0;
  try {
    await server.push(rows);
  } finally {
    chessame.settings.maxRows = 1000;
  }
  assert.deepEqual((await server.pull(0)).rows.map((r) => r.key), rows.map((r) => r.key));
  assert.deepEqual(chessame.requests.filter((r) => r.rows).map((r) => r.rows), [7, 4, 2, 2, 3]);
});

test('the machines signed in, signing one out, the export and deleting the account', async () => {
  const [a, b] = [await device('owner', 'Desktop'), await device('owner', 'Laptop')];
  const server = new ChessameServer(a.deviceToken, chessame.url);
  await server.push([{ table: 'settings', key: 'pieces', data: { value: 'classic' } }]);

  const me = await server.me();
  assert.equal(me.lichess.username, 'OWNER');
  assert.deepEqual(me.devices.map((d) => [d.name, d.current]), [['Desktop', true], ['Laptop', false]]);

  await server.signOut(b.deviceId);
  assert.equal(await status(new ChessameServer(b.deviceToken, chessame.url).pull(0)), 401);
  assert.equal(await status(server.signOut(b.deviceId)), 404);
  assert.deepEqual((await server.me()).devices.map((d) => d.name), ['Desktop']);

  const exported = await server.export();
  assert.equal(exported.headers.get('content-type'), 'application/x-ndjson');
  assert.deepEqual((await exported.text()).trim().split('\n').map((line) => JSON.parse(line).key), ['pieces']);

  await server.deleteAccount();
  assert.equal(await status(server.me()), 401);
});

test('a version the server no longer takes gets 426, and an unreachable server status 0', async () => {
  const server = new ChessameServer((await device('old')).deviceToken, chessame.url);
  chessame.settings.minVersion = SYNC_VERSION + 1;
  try {
    assert.equal(await status(server.pull(0)), 426);
  } finally {
    chessame.settings.minVersion = 1;
  }
  assert.equal(await status(new ChessameServer('token', 'http://127.0.0.1:1').pull(0)), 0);
});
