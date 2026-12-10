import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, mock, test } from 'node:test';
import { finishLichessSignIn, lichessSignInUrl, readAccount, saveAccount } from '../src/lib/server/account.ts';
import { openDb } from '../src/lib/server/db.ts';
import { recordGuardianWin } from '../src/lib/server/guardians.ts';
import { getSetting, setSetting } from '../src/lib/server/progress.ts';
import { ensureSyncSchema } from '../src/lib/server/sync-progress.ts';
import { Syncer } from '../src/lib/server/syncer.ts';
import { fakeChessame, fakeLichess } from './fake-servers.ts';

const ORIGIN = 'http://127.0.0.1:27317';
const TESTER = { id: 'tester', username: 'Tester' };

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

function machine(api = chessame.url) {
  const db = openDb(':memory:');
  ensureSyncSchema(db);
  const file = join(mkdtempSync(join(tmpdir(), 'chessame-account-')), 'account.json');
  return { db, file, syncer: new Syncer(() => db, file, api) };
}

const options = (deviceName = 'A machine') => ({ lichess: lichess.url, api: chessame.url, deviceName });

/** Signs in as the player would, approving on Lichess, and waits for the first sync. */
async function signIn(m: ReturnType<typeof machine>, account = TESTER, deviceName?: string) {
  const query = lichess.approve(lichessSignInUrl(ORIGIN, undefined, lichess.url), account);
  const { token } = await finishLichessSignIn(query, options(deviceName));
  await m.syncer.signIn(token);
  return token;
}

test('sign-in asks Lichess for PKCE and no scopes, back to the local server', () => {
  const url = new URL(lichessSignInUrl(ORIGIN, undefined, lichess.url));
  assert.equal(url.origin + url.pathname, `${lichess.url}/oauth`);
  const params = Object.fromEntries(url.searchParams);
  assert.deepEqual(Object.keys(params).sort(), ['client_id', 'code_challenge', 'code_challenge_method', 'redirect_uri', 'response_type', 'state']);
  assert.equal(params.client_id, 'open-chessame');
  assert.equal(params.response_type, 'code');
  assert.equal(params.code_challenge_method, 'S256');
  assert.equal(params.redirect_uri, `${ORIGIN}/auth/lichess/callback`);
});

test('the callback swaps the code for a device token, and the Lichess token is revoked', async () => {
  const player = { id: 'callback', username: 'Callback' };
  const query = lichess.approve(lichessSignInUrl(ORIGIN, '/profile', lichess.url), player);
  const { token, back } = await finishLichessSignIn(query, options('Laptop'));
  assert.equal(back, '/profile');
  assert.deepEqual(token.lichess, player);
  assert.equal(lichess.tokens.size, 0);
  assert.equal(lichess.revoked.length, 1);
  await assert.rejects(finishLichessSignIn(query, options()), /expired/);
});

test('a sign-in the player turns down, or Lichess refuses, says so', async () => {
  const state = new URL(lichessSignInUrl(ORIGIN, undefined, lichess.url)).searchParams.get('state')!;
  await assert.rejects(finishLichessSignIn(new URLSearchParams({ error: 'access_denied', state }), options()), /chose not to sign in/);

  const first = lichessSignInUrl(ORIGIN, undefined, lichess.url);
  const other = lichess.approve(lichessSignInUrl(ORIGIN, undefined, lichess.url), TESTER);
  const crossed = new URLSearchParams({ code: other.get('code')!, state: new URL(first).searchParams.get('state')! });
  await assert.rejects(finishLichessSignIn(crossed, options()), /Couldn't finish signing in with Lichess/);
});

test("when the server refuses the sign-in, the app revokes the Lichess token itself", async () => {
  const query = lichess.approve(lichessSignInUrl(ORIGIN, undefined, lichess.url), TESTER);
  const revoked = lichess.revoked.length;
  chessame.settings.minVersion = 2;
  try {
    await assert.rejects(finishLichessSignIn(query, options()), /Update it/);
  } finally {
    chessame.settings.minVersion = 1;
  }
  assert.equal(lichess.revoked.length, revoked + 1);
  assert.equal(lichess.tokens.size, 0);
});

test("signing in on two machines brings each one's progress to the other", async () => {
  const [a, b] = [machine(), machine()];
  setSetting(a.db, 'pieces', 'classic');
  recordGuardianWin(b.db, 'italian', 'white', 'Baldo');

  await signIn(a, TESTER, 'Desktop');
  assert.equal(statSync(a.file).mode & 0o777, 0o600);
  assert.equal(readAccount(a.file)?.lichess.username, 'Tester');
  assert.ok(a.syncer.status().syncedAt);
  assert.equal(getSetting(a.db, 'lichess_user'), 'Tester');

  await signIn(b, TESTER, 'Laptop');
  await a.syncer.sync();
  for (const { db } of [a, b]) {
    assert.equal(getSetting(db, 'pieces'), 'classic');
    assert.equal(getSetting(db, 'lichess_user'), 'Tester');
    assert.deepEqual(db.prepare('SELECT guardian FROM guardian_wins').all().map((r) => r.guardian), ['Baldo']);
  }
  assert.deepEqual((await a.syncer.me()).devices.map((d) => [d.name, d.current]), [['Desktop', true], ['Laptop', false]]);
  const row = chessame.requests.find((r) => r.path === '/v1/sync/pull');
  assert.equal(row?.version, '1');
  await a.syncer.deleteAccount();
});

test('a Lichess username the player set is kept', async () => {
  const m = machine();
  setSetting(m.db, 'lichess_user', 'SomeoneElse');
  await signIn(m);
  assert.equal(getSetting(m.db, 'lichess_user'), 'SomeoneElse');
  await m.syncer.deleteAccount();
});

test("signing in as another player sends that player everything", async () => {
  const m = machine();
  recordGuardianWin(m.db, 'italian', 'white', 'Baldo');
  await signIn(m);
  await m.syncer.signOut();
  await signIn(m, { id: 'other', username: 'Other' });
  const page = await chessame.players.get('other')!.server.pull(0);
  assert.ok(page.rows.some((r) => r.table === 'guardian_wins'));
  await m.syncer.deleteAccount();
});

test('a 401 signs this machine out', async () => {
  const [a, b] = [machine(), machine()];
  await signIn(a);
  const { deviceId } = await signIn(b);
  await a.syncer.signOutDevice(deviceId);
  await b.syncer.sync();
  assert.equal(existsSync(b.file), false);
  assert.equal(b.syncer.status().lichess, undefined);
  assert.match(b.syncer.status().signedOut!, /signed out/);
  await a.syncer.deleteAccount();
});

test('a 426 pauses syncing until the app is updated', async () => {
  const m = machine();
  await signIn(m);
  chessame.settings.minVersion = 2;
  try {
    await m.syncer.sync();
    assert.equal(m.syncer.status().update, true);
    const sent = chessame.requests.length;
    await m.syncer.sync();
    assert.equal(chessame.requests.length, sent);
  } finally {
    chessame.settings.minVersion = 1;
  }
  assert.equal(m.syncer.status().lichess?.username, 'Tester');
  await m.syncer.deleteAccount();
});

test('a failed sync tries again later, waiting longer each time', async () => {
  mock.method(console, 'error', () => {});
  const m = machine('http://127.0.0.1:1');
  saveAccount(m.file, { deviceToken: 'token', deviceId: 'device', lichess: TESTER });
  const waits = [];
  for (let i = 0; i < 7; i++) {
    const at = Date.now();
    await m.syncer.sync();
    waits.push(Math.round((Date.parse(m.syncer.status().retryAt!) - at) / 1000));
  }
  assert.deepEqual(waits, [30, 60, 120, 240, 480, 600, 600]);
  assert.match(m.syncer.status().error!, /Couldn't reach/);
  assert.ok(existsSync(m.file));
  mock.restoreAll();
});

test('one sync at a time: asking during a sync syncs once more after it', async () => {
  const m = machine();
  await signIn(m);
  chessame.requests.length = 0;
  await Promise.all([m.syncer.sync(), m.syncer.sync(), m.syncer.sync()]);
  assert.equal(chessame.requests.filter((r) => r.path === '/v1/sync/pull').length, 2);
  await m.syncer.deleteAccount();
});

test('signing out and deleting the account sign this machine out', async () => {
  const m = machine();
  await signIn(m);
  await m.syncer.signOut();
  assert.equal(existsSync(m.file), false);
  assert.deepEqual(chessame.players.get('tester')?.devices, []);

  await signIn(m);
  await m.syncer.deleteAccount();
  assert.equal(existsSync(m.file), false);
  assert.equal(chessame.players.has('tester'), false);
  assert.equal(m.syncer.status().signedOut, undefined);
});
