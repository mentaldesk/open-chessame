import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { LEVELS, opponent } from '../src/lib/levels.ts';
import { openDb } from '../src/lib/server/db.ts';
import { ensureGamesSchema } from '../src/lib/server/games.ts';
import { getSetting } from '../src/lib/server/progress.ts';

test('you face the sea as White and the forest as Black, someone different at every level, each with a portrait', () => {
  for (const side of ['white', 'black'] as const) {
    const faced = LEVELS.map((l) => opponent(l.level, side));
    assert.equal(new Set(faced.map((o) => o.name)).size, LEVELS.length);
    assert.ok(faced.every((o) => o.portrait.includes(side === 'white' ? '/sea-' : '/forest-')));
    for (const o of faced) assert.ok(existsSync(`static${o.portrait}`), o.portrait);
  }
});

test('games and the saved level move from the twelve old levels to the sixteen that play most like them, once', () => {
  const db = openDb(':memory:');
  db.exec(`CREATE TABLE games (id TEXT PRIMARY KEY, played_at TEXT NOT NULL, speed TEXT, color TEXT NOT NULL, my_rating INTEGER,
    opp_rating INTEGER, opp_name TEXT, result TEXT NOT NULL, moves TEXT NOT NULL, opening_name TEXT, source TEXT NOT NULL DEFAULT 'lichess', level INTEGER)`);
  const insert = db.prepare("INSERT INTO games (id, played_at, color, result, moves, source, level) VALUES (?, '', 'white', 'win', '', ?, ?)");
  for (let level = 1; level <= 12; level++) insert.run(`app-${level}`, 'app', level);
  insert.run('lichess', 'lichess', null);
  db.exec("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL); INSERT INTO settings VALUES ('play:level', '2')");

  ensureGamesSchema(db);
  const levels = () => db.prepare("SELECT level FROM games WHERE source = 'app' ORDER BY rowid").all().map((g) => g.level);
  assert.deepEqual(levels(), [1, 3, 8, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
  assert.equal(getSetting(db, 'play:level'), '3');
  assert.equal(db.prepare("SELECT level FROM games WHERE id = 'lichess'").get()!.level, null);

  insert.run('app-new', 'app', 2);
  ensureGamesSchema(db);
  assert.equal(levels().at(-1), 2);
  assert.equal(getSetting(db, 'play:level'), '3');
});
