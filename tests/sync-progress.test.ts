import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { epd, moveFromSan, play, startPosition } from '../src/lib/server/chess.ts';
import { recordHelp } from '../src/lib/server/coach.ts';
import { loadCourse } from '../src/lib/server/course.ts';
import { openDb } from '../src/lib/server/db.ts';
import { finishDrill, logReach, recordAnswer } from '../src/lib/server/drills.ts';
import { analyseGames } from '../src/lib/server/games.ts';
import { recordGuardianWin } from '../src/lib/server/guardians.ts';
import { uuidV5 } from '../src/lib/server/logs.ts';
import { NOT_SYNCED, RULE, RULES, syncedSetting } from '../src/lib/server/merge.ts';
import { newGame } from '../src/lib/server/play.ts';
import { type MoveKey, bump, deleteSetting, getSetting, markSeen, markUnderstood, recordReview, setSetting } from '../src/lib/server/progress.ts';
import { logAttempt, storeSchedule } from '../src/lib/server/slips.ts';
import { logSpar } from '../src/lib/server/spar.ts';
import { ensureSyncSchema, syncProgress } from '../src/lib/server/sync-progress.ts';
import { MemoryServer } from '../src/lib/server/sync-server.ts';

const COURSE = 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3'.split(' ');

/** The Italian's course moves, and Ng5 after 3...Bc5 as a mistake. */
function addCourse(db: DatabaseSync): MoveKey[] {
  const insert = db.prepare(`INSERT INTO moves (opening, from_epd, uci, san, to_epd, kind, ply, eval_cp, best_cp, best_san, loss_cp, pv)
    VALUES ('italian', ?, ?, ?, ?, ?, ?, 0, 0, '', 0, '[]')`);
  const keys: MoveKey[] = [];
  let pos = startPosition();
  for (const [i, san] of COURSE.entries()) {
    const played = play(pos, moveFromSan(pos, san));
    insert.run(epd(pos), played.uci, played.san, epd(played.after), i < 5 ? 'trunk' : 'main', i + 1);
    keys.push({ opening: 'italian', from: epd(pos), uci: played.uci });
    if (san === 'Bc5') {
      const mistake = play(played.after, moveFromSan(played.after, 'Ng5'));
      insert.run(epd(played.after), mistake.uci, mistake.san, epd(mistake.after), 'mistake', i + 2);
    }
    pos = played.after;
  }
  return keys;
}

function machine() {
  const db = openDb(':memory:');
  ensureSyncSchema(db);
  return { db, keys: addCourse(db) };
}

/** Syncs each machine in turn until a round sends nothing. */
async function syncAll(server: MemoryServer, ...dbs: DatabaseSync[]) {
  for (let round = 0; round < 6; round++) {
    let pushed = 0;
    for (const db of dbs) pushed += (await syncProgress(db, server)).pushed;
    if (!pushed) return round;
  }
  throw new Error('The machines never settled');
}

/** Everything the player would see of their progress: every synced table, what is rebuilt from it, and when rows last changed. */
function progress(db: DatabaseSync) {
  const out: Record<string, unknown[]> = {};
  for (const rule of RULES) {
    const columns = [...rule.key, ...rule.columns, ...(rule.rebuilt ?? [])];
    const rows = db.prepare(`SELECT ${columns.join(', ')} FROM ${rule.table} ORDER BY ${rule.key.join(', ')}`).all().map((r) => ({ ...r }));
    out[rule.table] = rule.table === 'settings' ? rows.filter((r) => syncedSetting(r.key as string)) : rows;
  }
  out.game_events = db.prepare('SELECT * FROM game_events ORDER BY game_id, opening, ply').all().map((r) => ({ ...r }));
  out.sync_clock = db.prepare('SELECT * FROM sync_clock ORDER BY tbl, key').all().map((r) => ({ ...r }));
  return out;
}

const count = (db: DatabaseSync, sql: string, ...params: (string | number)[]) => (db.prepare(`SELECT COUNT(*) AS n FROM ${sql}`).get(...params) as { n: number }).n;
const outbox = (db: DatabaseSync) => db.prepare('SELECT tbl, key FROM sync_outbox ORDER BY n').all().map((r) => `${r.tbl} ${r.key}`);

const IMPORTED = { id: 'lichess-g1', moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 Ng5' };

function importGame(db: DatabaseSync) {
  db.prepare(`INSERT OR IGNORE INTO games (id, source, played_at, speed, color, my_rating, opp_rating, opp_name, result, moves, opening_name)
    VALUES (?, 'lichess', '2026-12-01T09:00:00.000Z', 'blitz', 'white', 1500, 1500, 'Someone', 'loss', ?, 'Italian Game')`).run(IMPORTED.id, IMPORTED.moves);
}

test('every table in a fresh database syncs, is rebuilt, or stays on its machine, and so does every column of a synced table', () => {
  const db = openDb(':memory:');
  loadCourse(db, mkdtempSync(join(tmpdir(), 'chessame-course-')));
  ensureSyncSchema(db);
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'").all().map((t) => t.name as string);
  const unlisted = tables.filter((t) => !RULE.has(t) && !NOT_SYNCED.includes(t));
  assert.deepEqual(unlisted, [], 'tables the sync rules do not list');
  for (const rule of RULES) {
    const columns = db.prepare(`SELECT name FROM pragma_table_info('${rule.table}')`).all().map((c) => c.name as string);
    assert.deepEqual(columns.toSorted(), [...rule.key, ...rule.columns, ...(rule.rebuilt ?? [])].toSorted(), rule.table);
  }

  const created = ['src/lib/server', 'pipeline'].flatMap((dir) => readdirSync(dir).filter((f) => f.endsWith('.ts'))
    .flatMap((f) => [...readFileSync(join(dir, f), 'utf8').matchAll(/CREATE TABLE (?:IF NOT EXISTS )?(?!IF\b)(\w+)|ensureLog\(db, '(\w+)'/g)].map((m) => m[1] ?? m[2])));
  assert.deepEqual([...new Set(created)].filter((t) => !RULE.has(t) && !NOT_SYNCED.includes(t)), [], 'tables created somewhere that the sync rules do not list');
});

test('a change to a row that syncs puts its key in the outbox once; settings about this machine never get there', () => {
  const { db, keys } = machine();
  markSeen(db, [keys[0]]);
  markSeen(db, [keys[0]]);
  setSetting(db, 'pieces', 'wood');
  setSetting(db, 'ai', '{"kind":"claude-cli"}');
  setSetting(db, 'lichess_sync', '{}');
  setSetting(db, 'games_synced_at', '2026-12-01');
  recordReview(db, keys[1], 3, 'learn');
  const review = db.prepare('SELECT id FROM review_log').get() as { id: string };
  const move = (k: MoveKey) => `mastery ${JSON.stringify([k.from, k.uci])}`;
  assert.deepEqual(outbox(db), [move(keys[0]), 'settings pieces', `review_log ${review.id}`, move(keys[1])]);
});

test('two machines that change different things while apart end with the same progress', async () => {
  const server = new MemoryServer();
  const a = machine();
  const b = machine();
  const [e4, , nf3, , bc4, , c3] = a.keys;

  markSeen(a.db, [e4, nf3]);
  recordReview(a.db, e4, 3, 'learn');
  setSetting(a.db, 'pieces', 'wood');
  setSetting(a.db, 'lichess_user', 'someone');
  setSetting(a.db, 'ai', '{"kind":"claude-cli"}');
  await syncAll(server, a.db, b.db);
  assert.equal(getSetting(b.db, 'pieces'), 'wood');
  assert.equal(getSetting(b.db, 'ai'), undefined);
  assert.equal(count(b.db, 'review_log'), 1);

  for (const { db } of [a, b]) {
    importGame(db);
    await analyseGames(db);
    db.prepare(`INSERT INTO game_slips (game_id, ply, kind, summary, punish, better, verdict_version) VALUES (?, 7, 'material', 'Loses a pawn.', '', '', 2)`).run(IMPORTED.id);
  }
  a.db.prepare("UPDATE game_slips SET explanation = '{\"beats\":[],\"problems\":[]}' WHERE game_id = ?").run(IMPORTED.id);
  logAttempt(a.db, IMPORTED.id, 7, 1, new Date('2026-12-04T10:00:00.000Z'));
  logAttempt(b.db, IMPORTED.id, 7, 3, new Date('2026-12-05T10:00:00.000Z'));

  const played = newGame(a.db, { color: 'white', level: 3 });
  a.db.prepare("UPDATE games SET moves = 'e4 e5 Nf3 Nc6 Bc4', result = 'win' WHERE id = ?").run(played.id);
  recordHelp(a.db, played.id, 3, 'hint');
  await analyseGames(a.db);
  recordAnswer(a.db, { session: 's1', opening: 'italian', line: 'leaf', from: c3.from, uci: c3.uci, kind: 'recall', correct: true });
  finishDrill(a.db, { session: 's1', opening: 'italian', line: 'leaf', side: 'white', questions: 1 });
  logSpar(a.db, { opening: 'italian', side: 'white', start: e4.from, result: 'completed', end: c3.from, variation: 'Italian Game' });
  recordGuardianWin(a.db, 'italian', 'white', 'boss');
  markUnderstood(a.db, nf3);

  await wait(5);
  markSeen(b.db, [e4, bc4]);
  recordReview(b.db, e4, 1, 'review');
  bump(b.db, bc4, 'sparred');
  logReach(b.db, 'italian', 'leaf', { ms: 4200, takebacks: 0, flags: 0, credit: [bc4] });
  setSetting(b.db, 'pieces', 'marble');
  deleteSetting(b.db, 'lichess_user');

  const seenOnA = (a.db.prepare('SELECT seen_at FROM mastery WHERE from_epd = ? AND uci = ?').get(e4.from, e4.uci) as { seen_at: string }).seen_at;
  await syncAll(server, a.db, b.db);
  assert.deepEqual(progress(b.db), progress(a.db));

  for (const { db } of [a, b]) {
    assert.equal(count(db, 'review_log WHERE id = ?', uuidV5(`leak ${IMPORTED.id} 7`)), 1, 'the slip in the game both machines saw is reviewed once');
    assert.equal(count(db, 'review_log WHERE from_epd = ? AND uci = ?', e4.from, e4.uci), 2);
    const mastery = (k: MoveKey) => db.prepare('SELECT * FROM mastery WHERE from_epd = ? AND uci = ?').get(k.from, k.uci) as Record<string, unknown>;
    assert.equal(mastery(e4).seen_at, seenOnA);
    assert.equal(JSON.parse(mastery(e4).card as string).reps, 2);
    assert.ok(mastery(nf3).understood_at);
    assert.ok((mastery(nf3).sparred as number) > 0, 'sparred after a hint in a game played on A');
    assert.ok((mastery(bc4).sparred as number) > 0, 'sparred on B');
    assert.equal(mastery(bc4).proven, 2);
    assert.equal(getSetting(db, 'pieces'), 'marble');
    assert.equal(getSetting(db, 'lichess_user'), undefined);
    const slip = db.prepare('SELECT attempts, missed, solved_at FROM game_slips WHERE game_id = ?').get(IMPORTED.id) as Record<string, unknown>;
    assert.deepEqual({ ...slip }, { attempts: 2, missed: 0, solved_at: '2026-12-05T10:00:00.000Z' });
    for (const table of ['drill_passes', 'spar_log', 'guardian_wins', 'reach_log', 'coached_log', 'leak_log', 'game_help']) assert.equal(count(db, table), 1, table);
  }
  assert.equal(getSetting(a.db, 'ai'), '{"kind":"claude-cli"}');
  assert.equal(getSetting(b.db, 'ai'), undefined);
  const explanation = (db: DatabaseSync) => (db.prepare('SELECT explanation FROM game_slips WHERE game_id = ?').get(IMPORTED.id) as { explanation: string | null }).explanation;
  assert.ok(explanation(a.db));
  assert.equal(explanation(b.db), null, 'an explanation stays on the machine that wrote it');
  const sent = (await server.pull(0)).rows;
  assert.deepEqual(sent.filter((r) => NOT_SYNCED.includes(r.table) || (r.table === 'games' && r.data.source !== 'app')), [], 'analysis and imported games stay on each machine');

  for (const { db } of [a, b]) assert.deepEqual(await syncProgress(db, server), { pulled: 0, pushed: 0 });

  const c = machine();
  await syncProgress(c.db, server);
  importGame(c.db);
  await analyseGames(c.db);
  c.db.prepare(`INSERT INTO game_slips (game_id, ply, kind, summary, punish, better, verdict_version) VALUES (?, 7, 'material', 'Loses a pawn.', '', '', 2)`).run(IMPORTED.id);
  storeSchedule(c.db, IMPORTED.id, 7);
  assert.equal(count(c.db, 'review_log WHERE id = ?', uuidV5(`leak ${IMPORTED.id} 7`)), 1, 'a game imported after syncing has its slip reviewed once');
  const practised = c.db.prepare('SELECT attempts, solved_at FROM game_slips WHERE game_id = ?').get(IMPORTED.id) as Record<string, unknown>;
  assert.deepEqual({ ...practised }, { attempts: 2, solved_at: '2026-12-05T10:00:00.000Z' }, 'practice on a slip reaches a machine that finds it later');
});

test('pulling everything again changes nothing and sends nothing back', async () => {
  const server = new MemoryServer();
  const a = machine();
  const b = machine();
  markSeen(a.db, [a.keys[0]]);
  recordReview(a.db, a.keys[2], 3, 'learn');
  importGame(a.db);
  await analyseGames(a.db);
  setSetting(b.db, 'pieces', 'wood');
  await syncAll(server, a.db, b.db);
  const before = progress(b.db);
  b.db.exec('UPDATE sync_state SET after = 0');
  const again = await syncProgress(b.db, server);
  assert.ok(again.pulled > 0);
  assert.equal(again.pushed, 0);
  assert.deepEqual(progress(b.db), before);
});

test('a game another machine analysed does not queue its slips for review again', async () => {
  const server = new MemoryServer();
  const a = machine();
  const b = machine();
  importGame(a.db);
  await analyseGames(a.db);
  assert.equal(count(a.db, 'leak_log'), 1);
  await syncAll(server, a.db, b.db);
  assert.equal(count(b.db, 'leak_log'), 1);
  assert.equal(count(b.db, "review_log WHERE mode = 'game'"), 1);
  await analyseGames(b.db);
  assert.deepEqual(outbox(b.db), []);
});

test('after the server is restored from a backup, both machines send everything again and lose nothing', async () => {
  const server = new MemoryServer();
  const a = machine();
  const b = machine();
  recordReview(a.db, a.keys[0], 3, 'learn');
  await syncAll(server, a.db, b.db);
  const backup = server.backup();
  recordReview(a.db, a.keys[2], 3, 'learn');
  setSetting(a.db, 'pieces', 'wood');
  await syncAll(server, a.db, b.db);
  server.restore(backup);
  recordReview(b.db, a.keys[4], 1, 'review');
  await syncAll(server, b.db, a.db);
  assert.deepEqual(progress(b.db), progress(a.db));
  assert.equal(count(a.db, 'review_log'), 3);
  assert.equal(getSetting(b.db, 'pieces'), 'wood');
});

test('a row an older version logged without an id gets one before it is sent', async () => {
  const server = new MemoryServer();
  const a = machine();
  const b = machine();
  a.db.prepare("INSERT INTO review_log (opening, from_epd, uci, at, mode, rating) VALUES ('italian', ?, ?, '2026-12-01T10:00:00.000Z', 'learn', 3)")
    .run(a.keys[0].from, a.keys[0].uci);
  assert.deepEqual(outbox(a.db), []);
  await syncAll(server, a.db, b.db);
  const ids = (db: DatabaseSync) => db.prepare('SELECT id FROM review_log').all().map((r) => r.id);
  assert.equal(ids(a.db).length, 1);
  assert.ok(ids(a.db)[0]);
  assert.deepEqual(ids(b.db), ids(a.db));
});

test('a card the log does not account for replays from where it stood', async () => {
  const server = new MemoryServer();
  const db = openDb(':memory:');
  db.exec(`CREATE TABLE progress (opening TEXT, from_epd TEXT, uci TEXT, seen_at TEXT, understood_at TEXT, card TEXT, due TEXT, sparred INTEGER, proven INTEGER);
    INSERT INTO progress VALUES ('italian', 'p', 'e2e4', '2026-11-01T10:00:00.000Z', NULL,
      '{"due":"2026-11-20T10:00:00.000Z","stability":9,"difficulty":5,"elapsed_days":3,"scheduled_days":9,"learning_steps":0,"reps":4,"lapses":0,"state":2,"last_review":"2026-11-11T10:00:00.000Z"}',
      '2026-11-20T10:00:00.000Z', 0, 0);`);
  ensureSyncSchema(db);
  const card = (on = db) => ({ ...on.prepare("SELECT card, due FROM mastery WHERE from_epd = 'p'").get() }) as { card: string; due: string };
  const copied = card();
  assert.equal(count(db, 'mastery_start'), 1);
  recordReview(db, { from: 'p', uci: 'e2e4' }, 3, 'review');
  assert.equal(JSON.parse(card().card).reps, 5);

  const other = openDb(':memory:');
  ensureSyncSchema(other);
  await syncAll(server, db, other);
  assert.deepEqual(card(other), card());
  assert.notDeepEqual(card(), copied);
});

test('a row pulled from another machine is not sent back, and keeps when it changed there', async () => {
  const server = new MemoryServer();
  const a = machine();
  const b = machine();
  setSetting(a.db, 'pieces', 'wood');
  await syncProgress(a.db, server);
  await wait(5);
  assert.deepEqual(await syncProgress(b.db, server), { pulled: 1, pushed: 0 });
  const clock = (db: DatabaseSync) => ({ ...db.prepare("SELECT at FROM sync_clock WHERE key = 'pieces'").get() });
  assert.deepEqual(clock(b.db), clock(a.db));
});

test('two machines that sync at the same moment still settle on the same progress', async () => {
  const server = new MemoryServer();
  const a = machine();
  const b = machine();
  markSeen(a.db, [a.keys[0]]);
  await wait(5);
  markSeen(b.db, [b.keys[0]]);
  setSetting(b.db, 'pieces', 'wood');
  await wait(5);
  setSetting(a.db, 'pieces', 'marble');
  await Promise.all([syncProgress(a.db, server), syncProgress(b.db, server)]);
  await syncAll(server, a.db, b.db);
  assert.deepEqual(progress(b.db), progress(a.db));
  assert.equal(getSetting(b.db, 'pieces'), 'marble');
});
