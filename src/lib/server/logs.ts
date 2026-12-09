import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

const NAMESPACE = 'c09835ea-8474-4e7c-a755-0d7b8cebf772';

export function uuidV5(name: string, namespace = NAMESPACE): string {
  const hash = createHash('sha1').update(Buffer.from(namespace.replaceAll('-', ''), 'hex')).update(name).digest();
  hash[6] = (hash[6] & 0x0f) | 0x50;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.toString('hex', 0, 16);
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

/** Runs `run` in a transaction if `needed` still holds once it has the lock: another process may have just run it. */
export function upgrade(db: DatabaseSync, needed: () => unknown, run: () => void) {
  if (!needed()) return;
  db.exec('BEGIN IMMEDIATE');
  try {
    if (needed()) run();
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

/** A table of rows only ever added, keyed by GUID so two machines' rows never clash. */
export function ensureLog(db: DatabaseSync, table: string, columns: string) {
  const create = `CREATE TABLE IF NOT EXISTS ${table} (id TEXT PRIMARY KEY, ${columns})`;
  upgrade(db, () => db.prepare(`SELECT 1 FROM pragma_table_info('${table}') WHERE name = 'id' AND type = 'INTEGER'`).get(), () => rekey(db, table, create));
  db.exec(create);
}

/** Gives each row an id made from its table and contents, so copies of one database agree on them. */
function rekey(db: DatabaseSync, table: string, create: string) {
  const old = `${table}_integer_ids`;
  db.exec(`ALTER TABLE ${table} RENAME TO ${old}; ${create}`);
  const names = db.prepare(`SELECT name FROM pragma_table_info('${old}') WHERE name <> 'id'`).all().map((c) => c.name as string);
  const insert = db.prepare(`INSERT INTO ${table} (id, ${names.join(', ')}) VALUES (?${', ?'.repeat(names.length)})`);
  const seen = new Map<string, number>();
  for (const row of db.prepare(`SELECT ${names.join(', ')} FROM ${old} ORDER BY id`).all()) {
    const values = names.map((n) => row[n] as string | number | null);
    const content = JSON.stringify(values);
    const copy = (seen.get(content) ?? 0) + 1;
    seen.set(content, copy);
    insert.run(uuidV5(`${table} ${content} ${copy}`), ...values);
  }
  db.exec(`DROP TABLE ${old}`);
}
