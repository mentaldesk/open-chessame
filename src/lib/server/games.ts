import type { DatabaseSync } from 'node:sqlite';
import { opposite } from '../squares.ts';
import { canonUci, epd, fen, fromFen, moveFromSan, moveFromUci, play, startPosition } from './chess.ts';
import { cached, type MoveRow } from './db.ts';
import { Engine } from './engine.ts';
import { uuidV5 } from './logs.ts';
import { OPENINGS } from './openings.ts';
import { SPARRING_HELP } from '../coaching.ts';
import { british } from '../variation.ts';
import { bump, ensureProgressSchema, getSetting, recordReview, setSetting } from './progress.ts';

const DEPTH = 14;

export function ensureGamesSchema(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS games (
      id TEXT PRIMARY KEY, played_at TEXT NOT NULL, speed TEXT, color TEXT NOT NULL, my_rating INTEGER,
      opp_rating INTEGER, opp_name TEXT, result TEXT NOT NULL, moves TEXT NOT NULL, opening_name TEXT
    );
    CREATE TABLE IF NOT EXISTS game_events (
      game_id TEXT NOT NULL, opening TEXT NOT NULL, ply INTEGER NOT NULL, from_epd TEXT NOT NULL, uci TEXT NOT NULL,
      san TEXT NOT NULL, by_me INTEGER NOT NULL, kind TEXT NOT NULL, loss_cp INTEGER, best_san TEXT,
      PRIMARY KEY (game_id, opening, ply)
    );
    CREATE TABLE IF NOT EXISTS game_moves (
      game_id TEXT NOT NULL, ply INTEGER NOT NULL, san TEXT NOT NULL, cp INTEGER NOT NULL, best_san TEXT,
      win_drop REAL NOT NULL, mark TEXT NOT NULL, PRIMARY KEY (game_id, ply)
    );
    CREATE TABLE IF NOT EXISTS game_help (game_id TEXT NOT NULL, ply INTEGER NOT NULL, help TEXT NOT NULL, PRIMARY KEY (game_id, ply));
    CREATE TABLE IF NOT EXISTS coached_log (game_id TEXT NOT NULL, ply INTEGER NOT NULL, PRIMARY KEY (game_id, ply));
    CREATE TABLE IF NOT EXISTS leak_log (game_id TEXT NOT NULL, ply INTEGER NOT NULL, opening TEXT NOT NULL, from_epd TEXT NOT NULL, uci TEXT NOT NULL, PRIMARY KEY (game_id, ply));
  `);
  const columns = db.prepare("SELECT name FROM pragma_table_info('games')").all().map((c) => c.name);
  if (!columns.includes('source')) db.exec("ALTER TABLE games ADD COLUMN source TEXT NOT NULL DEFAULT 'lichess'; ALTER TABLE games ADD COLUMN level INTEGER;");
  toSixteenLevels(db);
}

/** Play had twelve levels; each moves to the one of sixteen that plays most like it. */
const FROM_TWELVE = [1, 3, 8, 8, 9, 10, 11, 12, 13, 14, 15, 16];

function toSixteenLevels(db: DatabaseSync) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'settings'").get() || getSetting(db, 'play:levels') === '16') return;
  const remap = FROM_TWELVE.map((to, i) => `WHEN ${i + 1} THEN ${to}`).join(' ');
  db.exec(`UPDATE games SET level = CASE level ${remap} ELSE level END WHERE source = 'app'`);
  const saved = FROM_TWELVE[Number(getSetting(db, 'play:level')) - 1];
  if (saved) setSetting(db, 'play:level', String(saved));
  setSetting(db, 'play:levels', '16');
}

/**
 * Matches every stored game against every opening tree: which course moves were played,
 * and the first move that left the course. Rebuilds the events and the Proven counts.
 */
export async function analyseGames(db: DatabaseSync): Promise<{ games: number; inCourse: number }> {
  ensureGamesSchema(db);
  const engine = new Engine();
  const games = db.prepare('SELECT * FROM games').all() as unknown as { id: string; color: string; moves: string }[];
  db.exec('DELETE FROM game_events');
  const insert = db.prepare(`INSERT OR REPLACE INTO game_events
    (game_id, opening, ply, from_epd, uci, san, by_me, kind, loss_cp, best_san) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  let inCourse = 0;

  for (const opening of OPENINGS) {
    const rows = db.prepare('SELECT * FROM moves WHERE opening = ?').all(opening.id) as unknown as MoveRow[];
    const edges = new Map(rows.map((m) => [m.from_epd + m.uci, m]));
    const known = new Set(rows.flatMap((m) => [m.from_epd, m.to_epd]));
    let start = startPosition();
    for (const san of opening.trunk) start = play(start, moveFromSan(start, san)).after;
    const startKey = epd(start);

    for (const game of games) {
      const sans = game.moves.split(' ');
      let pos = startPosition();
      const line: { from: string; uci: string; san: string; byMe: boolean; fenBefore: string; turn: string }[] = [];
      let reached = false;
      for (const san of sans) {
        let played;
        try {
          played = play(pos, moveFromSan(pos, san));
        } catch {
          break;
        }
        line.push({ from: epd(pos), uci: played.uci, san: played.san, byMe: pos.turn === game.color, fenBefore: fen(pos), turn: pos.turn });
        pos = played.after;
        if (epd(pos) === startKey) reached = true;
        if (line.length > opening.trunk.length + 16) break;
      }
      if (!reached) continue;
      inCourse++;

      for (const [i, step] of line.entries()) {
        if (!known.has(step.from)) break;
        const edge = edges.get(step.from + step.uci);
        if (edge) {
          insert.run(game.id, opening.id, i + 1, step.from, step.uci, step.san, step.byMe ? 1 : 0, edge.kind, edge.loss_cp, edge.best_san);
          continue;
        }
        const sign = step.turn === 'white' ? 1 : -1;
        const [best] = await cached(db, `sf:${DEPTH}:${step.fenBefore}:`, () => engine.analyse(step.fenBefore, DEPTH));
        const [mine] = await cached(db, `sf:${DEPTH}:${step.fenBefore}:${step.uci}`, () => engine.analyse(step.fenBefore, DEPTH, [step.uci]));
        const before = fromFen(step.fenBefore);
        const bestSan = play(before, moveFromUci(before, best.uci)).san;
        insert.run(game.id, opening.id, i + 1, step.from, step.uci, step.san, step.byMe ? 1 : 0, 'offbook',
          Math.max(0, sign * (best.cp - mine.cp)), bestSan);
        break;
      }
    }

  }

  ensureProgressSchema(db);
  db.exec('UPDATE mastery SET proven = 0');
  const proven = db.prepare(`SELECT from_epd, uci, COUNT(DISTINCT game_id) AS n FROM game_events e
    WHERE by_me = 1 AND kind IN ${COURSE} AND NOT EXISTS (SELECT 1 FROM game_help h WHERE h.game_id = e.game_id AND h.ply = e.ply)
    GROUP BY from_epd, uci`).all() as { from_epd: string; uci: string; n: number }[];
  for (const p of proven) {
    db.prepare('INSERT OR IGNORE INTO mastery (from_epd, uci) VALUES (?, ?)').run(p.from_epd, p.uci);
    db.prepare('UPDATE mastery SET proven = ? WHERE from_epd = ? AND uci = ?').run(p.n, p.from_epd, p.uci);
  }
  sparCoachedMoves(db);
  queueLeaks(db);
  engine.quit();
  return { games: games.length, inCourse };
}

const COURSE = "('trunk', 'main', 'variant', 'punish')";

/** A course move played after a hint, a danger warning or a take-back counts as Sparred instead of Proven, once per game. */
function sparCoachedMoves(db: DatabaseSync) {
  const moves = db.prepare(`SELECT e.game_id, e.ply, e.from_epd, e.uci FROM game_events e JOIN game_help h ON h.game_id = e.game_id AND h.ply = e.ply
    WHERE e.by_me = 1 AND e.kind IN ${COURSE} AND h.help IN (${SPARRING_HELP.map((h) => `'${h}'`).join(', ')})
      AND NOT EXISTS (SELECT 1 FROM coached_log l WHERE l.game_id = e.game_id AND l.ply = e.ply)
    GROUP BY e.game_id, e.ply`).all() as { game_id: string; ply: number; from_epd: string; uci: string }[];
  const log = db.prepare('INSERT INTO coached_log (game_id, ply) VALUES (?, ?)');
  for (const m of moves) {
    bump(db, { from: m.from_epd, uci: m.uci }, 'sparred');
    log.run(m.game_id, m.ply);
  }
}

/**
 * Where a real game shows you did not know the course move, that move becomes due for
 * review now. Each slip is queued once, under an id two machines that both see it agree on.
 */
function queueLeaks(db: DatabaseSync) {
  const slips = db.prepare(`SELECT e.game_id, e.ply, e.opening, e.from_epd FROM game_events e
    WHERE e.by_me = 1 AND NOT EXISTS (SELECT 1 FROM leak_log l WHERE l.game_id = e.game_id AND l.ply = e.ply)
      AND (e.kind IN ('blunder', 'mistake') OR (e.kind = 'offbook' AND e.loss_cp >= 30)
        OR (e.kind <> 'punish' AND EXISTS (SELECT 1 FROM moves b WHERE b.opening = e.opening AND b.to_epd = e.from_epd AND b.kind IN ('blunder', 'mistake'))))
    GROUP BY e.game_id, e.ply`).all() as { game_id: string; ply: number; opening: string; from_epd: string }[];
  const courseMove = db.prepare(`SELECT uci FROM moves WHERE opening = ? AND from_epd = ? AND kind IN ('trunk', 'main', 'punish', 'variant')
    ORDER BY kind = 'variant', share DESC LIMIT 1`);
  const log = db.prepare('INSERT OR IGNORE INTO leak_log (game_id, ply, opening, from_epd, uci) VALUES (?, ?, ?, ?, ?)');
  for (const slip of slips) {
    const target = courseMove.get(slip.opening, slip.from_epd) as { uci: string } | undefined;
    if (!target) continue;
    recordReview(db, { opening: slip.opening, from: slip.from_epd, uci: target.uci }, 1, 'game', uuidV5(`leak ${slip.game_id} ${slip.ply}`));
    log.run(slip.game_id, slip.ply, slip.opening, slip.from_epd, target.uci);
  }
}

export interface CourseStay {
  course: string;
  plies: number;
  /** The move that left the course; null when the game ended still in it. */
  left: { san: string; byMe: boolean } | null;
}

/** For each game that reached a course, how far it followed the course it stayed in longest. */
export function courseStays(db: DatabaseSync): Map<string, CourseStay> {
  ensureGamesSchema(db);
  const names = new Map(OPENINGS.map((o) => [o.id, o.name]));
  const rows = db.prepare(`SELECT game_id, opening, SUM(kind <> 'offbook') AS plies,
      MAX(CASE WHEN kind = 'offbook' THEN san END) AS san, MAX(CASE WHEN kind = 'offbook' THEN by_me END) AS by_me
    FROM game_events GROUP BY game_id, opening ORDER BY plies DESC`).all() as
    { game_id: string; opening: string; plies: number; san: string | null; by_me: number | null }[];
  const stays = new Map<string, CourseStay>();
  for (const r of rows) {
    const course = names.get(r.opening);
    if (!course || stays.has(r.game_id)) continue;
    stays.set(r.game_id, { course, plies: r.plies, left: r.san === null ? null : { san: r.san, byMe: !!r.by_me } });
  }
  return stays;
}

export interface Deviation {
  kind: 'left' | 'mistake' | 'unpunished';
  course: string;
  name: string;
  from: string;
  line: string;
  byMe: boolean;
  you: 'white' | 'black';
  /** The move played; no `uci` when the game ended instead. */
  san: string;
  uci?: string;
  best: string;
  bestUci: string;
  /** For an unpunished mistake, the opponent's move that could have been punished. */
  after?: string;
  times: number;
  loss?: number;
}

export interface GamesReport {
  total: number;
  openings: { name: string; games: number; wins: number; losses: number; course: boolean }[];
  deviations: Deviation[];
}

export function gamesReport(db: DatabaseSync): GamesReport {
  ensureGamesSchema(db);
  const games = db.prepare("SELECT opening_name, result FROM games WHERE moves <> ''").all() as { opening_name: string | null; result: string }[];
  const families = new Map<string, { games: number; wins: number; losses: number }>();
  for (const g of games) {
    const family = british((g.opening_name ?? 'Unknown').split(':')[0]);
    const row = families.get(family) ?? { games: 0, wins: 0, losses: 0 };
    row.games++;
    if (g.result === 'win') row.wins++;
    if (g.result === 'loss') row.losses++;
    families.set(family, row);
  }
  const lineOf = (opening: string, from: string) => {
    const row = db.prepare('SELECT path FROM positions WHERE opening = ? AND epd = ?').get(opening, from) as { path: string } | undefined;
    return row ? (JSON.parse(row.path) as string[]).length : 0;
  };
  return {
    total: games.length,
    openings: [...families].map(([name, row]) => ({ name, ...row, course: OPENINGS.some((o) => british(o.namePrefix.split(':')[0]) === name) }))
      .sort((a, b) => b.games - a.games),
    deviations: OPENINGS.flatMap((o) => {
      const at = (from: string) => `move ${Math.floor(lineOf(o.id, from) / 2) + 1}`;
      const base = (from: string, byMe: boolean) => {
        const pos = fromFen(from);
        return { course: o.id, name: o.name, from, line: at(from), byMe, you: byMe ? pos.turn : opposite(pos.turn), bestOf: (san: string | null) => (san ? canonUci(pos, moveFromSan(pos, san)) : '') };
      };
      const left = db.prepare(`SELECT from_epd, uci, san, best_san, by_me, COUNT(*) AS times, AVG(loss_cp) AS loss FROM game_events
        WHERE opening = ? AND kind = 'offbook' GROUP BY from_epd, uci`).all(o.id) as
        { from_epd: string; uci: string; san: string; best_san: string | null; by_me: number; times: number; loss: number }[];
      const mistakes = db.prepare(`SELECT from_epd, uci, san, best_san, COUNT(*) AS times, AVG(loss_cp) AS loss FROM game_events
        WHERE opening = ? AND kind IN ('blunder', 'mistake') AND by_me = 1 GROUP BY from_epd, uci`).all(o.id) as
        { from_epd: string; uci: string; san: string; best_san: string | null; times: number; loss: number }[];
      const unpunished = db.prepare(`SELECT b.to_epd AS from_epd, b.san AS blunder, r.san AS played, r.uci AS uci, p.san AS punish, COUNT(*) AS times
        FROM (SELECT e.*, m.to_epd FROM game_events e JOIN moves m ON m.opening = e.opening AND m.from_epd = e.from_epd AND m.uci = e.uci
              WHERE e.opening = ? AND e.kind IN ('blunder', 'mistake') AND e.by_me = 0) b
        JOIN moves p ON p.opening = b.opening AND p.from_epd = b.to_epd AND p.kind = 'punish'
        LEFT JOIN game_events r ON r.game_id = b.game_id AND r.opening = b.opening AND r.ply = b.ply + 1
        WHERE r.kind IS NULL OR r.kind <> 'punish' GROUP BY b.to_epd, r.san`).all(o.id) as
        { from_epd: string; blunder: string; played: string | null; uci: string | null; punish: string; times: number }[];
      const found = [
        ...mistakes.map((m) => ({ kind: 'mistake' as const, ...base(m.from_epd, true), san: m.san, uci: m.uci, best: m.best_san ?? '', times: m.times, loss: Math.round(m.loss) })),
        ...unpunished.map((u) => ({ kind: 'unpunished' as const, ...base(u.from_epd, true), san: u.played ?? '(game ended)', uci: u.uci ?? undefined, best: u.punish, after: u.blunder, times: u.times })),
        ...left.map((l) => ({ kind: 'left' as const, ...base(l.from_epd, !!l.by_me), san: l.san, uci: l.uci, best: l.best_san ?? '', times: l.times, loss: Math.round(l.loss) })),
      ];
      return found.map(({ bestOf, ...d }): Deviation => ({ ...d, bestUci: bestOf(d.best) }));
    }).sort((a, b) => b.times - a.times || Number(b.byMe) - Number(a.byMe) || (b.loss ?? 0) - (a.loss ?? 0)),
  };
}
