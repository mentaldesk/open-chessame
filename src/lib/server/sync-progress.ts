import { randomUUID } from 'node:crypto';
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { ensureCoachSchema } from './coach.ts';
import { ensureDrillSchema } from './drills.ts';
import { analyseGames } from './games.ts';
import { ensureGuardianSchema } from './guardians.ts';
import { upgrade } from './logs.ts';
import { type Data, RULE, RULES, RULES_VERSION, type Rule, keySql, keyValues, known, same, syncedSetting } from './merge.ts';
import { ensureProgressSchema, storeMastery } from './progress.ts';
import { ensureSlipSchema, storeSchedule } from './slips.ts';
import { ensureSparSchema } from './spar.ts';
import { BATCH, type PulledRow, type PushRow, type SyncServer } from './sync-server.ts';

/** Every table the player's progress lives in, the sync's own, and the triggers that fill the outbox. */
export function ensureSyncSchema(db: DatabaseSync) {
  ensureProgressSchema(db);
  ensureDrillSchema(db);
  ensureCoachSchema(db);
  ensureSlipSchema(db);
  ensureSparSchema(db);
  ensureGuardianSchema(db);
  db.exec(`
    CREATE TABLE IF NOT EXISTS sync_outbox (n INTEGER PRIMARY KEY AUTOINCREMENT, tbl TEXT NOT NULL, key TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS sync_outbox_row ON sync_outbox (tbl, key);
    CREATE TABLE IF NOT EXISTS sync_clock (tbl TEXT NOT NULL, key TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (tbl, key));
    CREATE TABLE IF NOT EXISTS sync_state (
      id INTEGER PRIMARY KEY CHECK (id = 1), epoch TEXT, after INTEGER NOT NULL DEFAULT 0, rules TEXT,
      applying INTEGER NOT NULL DEFAULT 0, analyse INTEGER NOT NULL DEFAULT 0
    );
    INSERT OR IGNORE INTO sync_state (id) VALUES (1);
  `);
  const wanted = new Map(RULES.flatMap((r) => Object.entries(triggers(r))));
  const stale = () => {
    const have = new Map(db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'sync\\_%' ESCAPE '\\'").all().map((t) => [t.name, t.sql]));
    return have.size !== wanted.size || [...wanted].some(([name, sql]) => have.get(name) !== sql);
  };
  upgrade(db, stale, () => {
    for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'sync\\_%' ESCAPE '\\'").all()) db.exec(`DROP TRIGGER ${name}`);
    for (const sql of wanted.values()) db.exec(sql);
  });
}

const now = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

/** Each change to a row that syncs puts its key in the outbox, unless it came from a pull. */
function triggers(rule: Rule): Record<string, string> {
  const { table } = rule;
  const when = (row: string) => ['COALESCE((SELECT applying FROM sync_state), 0) = 0', rule.where?.(row)].filter(Boolean).join(' AND ');
  const body = (row: string) => {
    const key = keySql(rule, row);
    const clock = rule.clock
      ? ` DELETE FROM sync_clock WHERE tbl = '${table}' AND key = ${key}; INSERT INTO sync_clock (tbl, key, at) VALUES ('${table}', ${key}, ${now});`
      : '';
    return `BEGIN DELETE FROM sync_outbox WHERE tbl = '${table}' AND key = ${key}; INSERT INTO sync_outbox (tbl, key) VALUES ('${table}', ${key});${clock} END`;
  };
  const columns = [...rule.key, ...rule.columns];
  const changed = columns.map((c) => `NEW.${c} IS NOT OLD.${c}`).join(' OR ');
  const out: Record<string, string> = {
    [`sync_${table}_insert`]: `CREATE TRIGGER sync_${table}_insert AFTER INSERT ON ${table} WHEN ${when('NEW')} ${body('NEW')}`,
    [`sync_${table}_update`]: `CREATE TRIGGER sync_${table}_update AFTER UPDATE OF ${columns.join(', ')} ON ${table} WHEN ${when('NEW')} AND (${changed}) ${body('NEW')}`,
  };
  if (rule.deletes) out[`sync_${table}_delete`] = `CREATE TRIGGER sync_${table}_delete AFTER DELETE ON ${table} WHEN ${when('OLD')} ${body('OLD')}`;
  return out;
}

const whereKey = (rule: Rule) => rule.key.map((k) => `${k} = ?`).join(' AND ');

/** A row as it would be sent; a deleted one that syncs its deletes has its columns null. */
function readRow(db: DatabaseSync, rule: Rule, key: string): Data | undefined {
  const row = db.prepare(`SELECT * FROM ${rule.table} WHERE ${whereKey(rule)}`).get(...keyValues(rule, key)) as Data | undefined;
  const at = rule.clock ? (db.prepare('SELECT at FROM sync_clock WHERE tbl = ? AND key = ?').get(rule.table, key) as { at: string } | undefined)?.at : undefined;
  if (!row && !(rule.deletes && at)) return undefined;
  return known(rule, { ...row, changed_at: at });
}

function writeRow(db: DatabaseSync, rule: Rule, key: string, data: Data) {
  const values = keyValues(rule, key);
  if (rule.deletes && rule.columns.every((c) => data[c] == null)) {
    db.prepare(`DELETE FROM ${rule.table} WHERE ${whereKey(rule)}`).run(...values);
  } else {
    const columns = [...rule.key, ...rule.columns];
    const update = rule.columns.length ? `DO UPDATE SET ${rule.columns.map((c) => `${c} = excluded.${c}`).join(', ')}` : 'DO NOTHING';
    db.prepare(`INSERT INTO ${rule.table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')}) ON CONFLICT (${rule.key.join(', ')}) ${update}`)
      .run(...values, ...rule.columns.map((c) => data[c] as SQLInputValue));
  }
  if (!rule.clock) return;
  db.prepare('DELETE FROM sync_clock WHERE tbl = ? AND key = ?').run(rule.table, key);
  if (data.changed_at) db.prepare('INSERT INTO sync_clock (tbl, key, at) VALUES (?, ?, ?)').run(rule.table, key, data.changed_at as string);
}

function queue(db: DatabaseSync, table: string, key: string, send = true) {
  db.prepare('DELETE FROM sync_outbox WHERE tbl = ? AND key = ?').run(table, key);
  if (send) db.prepare('INSERT INTO sync_outbox (tbl, key) VALUES (?, ?)').run(table, key);
}

/** Puts every row that syncs in the outbox, for a server that has never seen this machine or lost what it had. */
function queueEverything(db: DatabaseSync) {
  db.exec('DELETE FROM sync_outbox');
  for (const rule of RULES) {
    db.exec(`INSERT INTO sync_outbox (tbl, key) SELECT '${rule.table}', ${keySql(rule, rule.table)} FROM ${rule.table} WHERE ${rule.where?.(rule.table) ?? 1}`);
    if (rule.deletes) {
      db.exec(`INSERT INTO sync_outbox (tbl, key) SELECT tbl, key FROM sync_clock c WHERE tbl = '${rule.table}'
        AND NOT EXISTS (SELECT 1 FROM ${rule.table} r WHERE ${keySql(rule, 'r')} = c.key)`);
    }
  }
}

/** An older version of the app logs rows without an id; they get one before they leave this machine. */
function giveIds(db: DatabaseSync) {
  for (const rule of RULES.filter((r) => r.key[0] === 'id' && r.where)) {
    for (const { rowid } of db.prepare(`SELECT rowid FROM ${rule.table} WHERE id IS NULL`).all()) {
      db.prepare(`UPDATE ${rule.table} SET id = ? WHERE rowid = ?`).run(randomUUID(), rowid as number);
    }
  }
}

/** What a pull changed that the app works out from synced rows. */
class Changed {
  moves = new Map<string, [string, string]>();
  slips = new Map<string, [string, number]>();
  games = false;

  note(rule: Rule, key: string, data: Data) {
    const k = keyValues(rule, key);
    if (rule.table === 'review_log') this.moves.set(JSON.stringify([data.from_epd, data.uci]), [data.from_epd as string, data.uci as string]);
    if (rule.table === 'mastery_start') this.moves.set(key, k as [string, string]);
    if (rule.table === 'slip_log') this.slips.set(JSON.stringify([data.game_id, data.ply]), [data.game_id as string, data.ply as number]);
    if (rule.table === 'slip_start' || rule.table === 'game_slips') this.slips.set(key, k as [string, number]);
    if (['games', 'game_help', 'leak_log', 'coached_log'].includes(rule.table)) this.games = true;
  }

  replay(db: DatabaseSync) {
    for (const [from, uci] of this.moves.values()) {
      db.prepare('INSERT OR IGNORE INTO mastery (from_epd, uci) VALUES (?, ?)').run(from, uci);
      storeMastery(db, from, uci);
    }
    for (const [game, ply] of this.slips.values()) storeSchedule(db, game, ply);
    if (this.games) db.exec('UPDATE sync_state SET analyse = 1');
    this.moves.clear();
    this.slips.clear();
    this.games = false;
  }
}

/** Merges each pulled row into this machine's. The merged row goes back to the server when its copy is behind, and not when it already matches. */
function apply(db: DatabaseSync, rows: PulledRow[], changed: Changed) {
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec('UPDATE sync_state SET applying = 1');
    for (const row of rows) {
      const rule = RULE.get(row.table);
      if (!rule || (rule.table === 'settings' && !syncedSetting(row.key))) continue;
      const incoming = known(rule, row.data);
      const local = readRow(db, rule, row.key);
      const merged = local ? rule.merge(local, incoming) : incoming;
      if (!local || !same(merged, local)) {
        writeRow(db, rule, row.key, merged);
        changed.note(rule, row.key, merged);
      }
      queue(db, rule.table, row.key, !same(merged, incoming));
    }
    changed.replay(db);
    db.prepare('UPDATE sync_state SET applying = 0, after = ?').run(rows.at(-1)?.n ?? state(db).after);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

/** The next rows to send, and the last outbox entry they cover. */
function outgoing(db: DatabaseSync): { rows: PushRow[]; upTo: number } | undefined {
  const entries = db.prepare('SELECT n, tbl, key FROM sync_outbox ORDER BY n LIMIT ?').all(BATCH) as { n: number; tbl: string; key: string }[];
  if (!entries.length) return undefined;
  const rows: PushRow[] = [];
  for (const { tbl, key } of entries) {
    const rule = RULE.get(tbl);
    const data = rule && readRow(db, rule, key);
    if (data) rows.push({ table: tbl, key, data });
  }
  return { rows, upTo: entries.at(-1)!.n };
}

interface State {
  epoch: string | null;
  after: number;
  rules: string | null;
  analyse: number;
}

const state = (db: DatabaseSync) => db.prepare('SELECT epoch, after, rules, analyse FROM sync_state').get() as unknown as State;

/** For a new sign-in, which may be another player's: the next sync pulls everything and sends everything. */
export function forgetServer(db: DatabaseSync) {
  ensureSyncSchema(db);
  db.exec('UPDATE sync_state SET epoch = NULL, after = 0');
}

/** Pulls and merges what changed on the player's other machines, then pushes what changed here. A server new to this machine, or restored from a backup, gets everything. */
export async function syncProgress(db: DatabaseSync, server: SyncServer): Promise<{ pulled: number; pushed: number }> {
  ensureSyncSchema(db);
  giveIds(db);
  if (state(db).rules !== RULES_VERSION) db.prepare('UPDATE sync_state SET after = 0, rules = ?').run(RULES_VERSION);
  const changed = new Changed();
  let pulled = 0;
  for (;;) {
    const { after, epoch } = state(db);
    const page = await server.pull(after);
    if (page.epoch !== epoch) {
      queueEverything(db);
      db.prepare('UPDATE sync_state SET epoch = ?, after = 0').run(page.epoch);
      if (after) continue;
    }
    apply(db, page.rows, changed);
    pulled += page.rows.length;
    if (page.rows.length < BATCH) break;
  }
  if (state(db).analyse) {
    await analyseGames(db);
    db.exec('UPDATE sync_state SET analyse = 0');
  }
  let pushed = 0;
  for (let batch = outgoing(db); batch; batch = outgoing(db)) {
    if (batch.rows.length) await server.push(batch.rows);
    db.prepare('DELETE FROM sync_outbox WHERE n <= ?').run(batch.upTo);
    pushed += batch.rows.length;
  }
  return { pulled, pushed };
}
