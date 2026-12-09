import { HELP } from '../coaching.ts';

/** A row's columns as they travel between machines, without its key. */
export type Data = Record<string, unknown>;

export interface Rule {
  table: string;
  /** The primary key, which gives the row its key on the wire. */
  key: string[];
  columns: string[];
  /** Columns each machine works out again after a pull, so never sent. */
  rebuilt?: string[];
  merge: (a: Data, b: Data) => Data;
  /** Rows carry `changed_at`, when they last changed on any machine. */
  clock?: boolean;
  /** A deleted row is sent with its columns null, so the delete reaches the other machines. */
  deletes?: boolean;
  /** SQL that holds for a row that syncs. */
  where?: (row: string) => string;
}

type Ranked = (string | number | null)[];

function compare(a: Ranked, b: Ranked): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const [x, y] = [a[i] ?? null, b[i] ?? null];
    if (x === y) continue;
    if (x === null || y === null) return x === null ? -1 : 1;
    return x < y ? -1 : 1;
  }
  return 0;
}

const canonical = (d: Data) => JSON.stringify(Object.keys(d).sort().map((k) => [k, d[k] ?? null]));

export const same = (a: Data, b: Data) => canonical(a) === canonical(b);

/** Keeps the side that ranks higher, ties broken by content so the order they meet in never matters. */
const higher = (rank: (d: Data) => Ranked) => (a: Data, b: Data): Data =>
  compare([...rank(a), canonical(a)], [...rank(b), canonical(b)]) >= 0 ? a : b;

/** Rows only ever added, and work a model or the engine paid for: two machines rarely differ, and then either will do. */
export const either = higher(() => []);

const plies = (moves: unknown) => (typeof moves === 'string' && moves ? moves.split(' ').length : 0);

/** Finished beats unfinished, and the longer of two finished games wins. Of two unfinished, the later change wins, so a take-back holds. */
export const game = higher((g) => (g.result === 'unfinished' ? [0, 0, (g.changed_at as string) ?? null] : [1, plies(g.moves), null]));

/** The most help the coach gave, in the order `moreHelp` uses. */
export const help = higher((h) => [HELP.indexOf(h.help as (typeof HELP)[number])]);

/** The later change wins, a delete included. */
export const latest = higher((s) => [(s.changed_at as string) ?? null]);

const earliest = (a: unknown, b: unknown) => (a == null ? b : b == null ? a : a < b ? a : b);
const latestOf = (a: unknown, b: unknown) => (a == null ? b : b == null ? a : a > b ? a : b);

/** First seen on any machine, last understood on any, and sparred on either. */
export const progressDates = (a: Data, b: Data): Data => ({
  seen_at: earliest(a.seen_at, b.seen_at) ?? null,
  understood_at: latestOf(a.understood_at, b.understood_at) ?? null,
  sparred: Math.max(Number(a.sparred ?? 0), Number(b.sparred ?? 0)),
});

/** A newer verdict wins; of two the same age, the one with more written about it. */
export const slip = higher((s) => [Number(s.verdict_version ?? 0), s.explanation == null ? 0 : 1, s.theme == null ? 0 : 1]);

/** Of two copies of where practice stood before its log began, the one with more attempts. */
export const slipStart = higher((s) => [Number(s.attempts ?? 0)]);

const reps = (card: unknown) => (typeof card === 'string' ? Number(JSON.parse(card).reps ?? 0) : -1);

/** As `slipStart`, counting the card's reviews. */
export const masteryStart = higher((s) => [reps(s.card)]);

/** Settings that describe this machine rather than the player. */
const LOCAL_SETTINGS = ['ai', 'games_synced_at', 'play:levels', 'lichess_token'];

export const syncedSetting = (key: string) => !LOCAL_SETTINGS.includes(key) && !key.endsWith('_sync');

const log = (table: string, columns: string[]): Rule => ({ table, key: ['id'], columns, merge: either, where: (r) => `${r}.id IS NOT NULL` });

export const RULES: Rule[] = [
  log('review_log', ['opening', 'from_epd', 'uci', 'at', 'mode', 'rating']),
  log('drill_answers', ['session', 'opening', 'line', 'from_epd', 'uci', 'kind', 'correct', 'at']),
  log('reach_log', ['opening', 'line', 'at', 'ms', 'takebacks', 'flags']),
  log('spar_log', ['opening', 'side', 'at', 'start_epd', 'result', 'end_epd', 'played_uci', 'variation']),
  log('guardian_wins', ['opening', 'side', 'guardian', 'at']),
  log('slip_log', ['game_id', 'ply', 'at', 'rating']),
  { table: 'drill_passes', key: ['session'], columns: ['opening', 'line', 'side', 'at'], merge: either },
  { table: 'leak_log', key: ['game_id', 'ply'], columns: ['opening', 'from_epd', 'uci'], merge: either },
  { table: 'coached_log', key: ['game_id', 'ply'], columns: [], merge: either },
  {
    table: 'games', key: ['id'], merge: game, clock: true,
    columns: ['played_at', 'speed', 'color', 'my_rating', 'opp_rating', 'opp_name', 'result', 'moves', 'opening_name', 'source', 'level', 'coaching'],
  },
  { table: 'game_help', key: ['game_id', 'ply'], columns: ['help'], merge: help },
  {
    table: 'settings', key: ['key'], columns: ['value'], merge: latest, clock: true, deletes: true,
    where: (r) => `${r}.key NOT IN (${LOCAL_SETTINGS.map((k) => `'${k}'`).join(', ')}) AND substr(${r}.key, -5) <> '_sync'`,
  },
  {
    table: 'game_slips', key: ['game_id', 'ply'], merge: slip,
    columns: ['kind', 'summary', 'punish', 'better', 'explanation', 'theme', 'verdict_version'],
    rebuilt: ['card', 'due', 'attempts', 'missed', 'solved_at'],
  },
  { table: 'slip_start', key: ['game_id', 'ply'], columns: ['card', 'due', 'attempts', 'missed', 'solved_at'], merge: slipStart },
  { table: 'coach_notes', key: ['epd', 'uci'], columns: ['body'], merge: either },
  { table: 'game_moves', key: ['game_id', 'ply'], columns: ['san', 'cp', 'best_san', 'win_drop', 'mark'], merge: either },
  { table: 'mastery', key: ['from_epd', 'uci'], columns: ['seen_at', 'understood_at', 'sparred'], merge: progressDates, rebuilt: ['card', 'due', 'proven'] },
  { table: 'mastery_start', key: ['from_epd', 'uci'], columns: ['card', 'due'], merge: masteryStart },
];

export const RULE = new Map(RULES.map((r) => [r.table, r]));

/** Tables each machine keeps for itself: the course, caches, what is worked out from synced rows, and the sync's own state. */
export const NOT_SYNCED = [
  'game_events',
  'positions', 'moves', 'explanations', 'lesson_beats', 'why_options', 'settled', 'best_lines', 'cache', 'course_files',
  'sync_outbox', 'sync_clock', 'sync_state',
];

/** Changes when a table or column starts or stops syncing, so a machine pulls everything again. */
export const RULES_VERSION = RULES.map((r) => `${r.table}(${[...r.key, ...r.columns].join(',')})`).join(' ');

export const keySql = (rule: Rule, row: string) =>
  rule.key.length === 1 ? `${row}.${rule.key[0]}` : `json_array(${rule.key.map((k) => `${row}.${k}`).join(', ')})`;

export const keyValues = (rule: Rule, key: string): (string | number)[] => (rule.key.length === 1 ? [key] : JSON.parse(key));

/** What a row says, in the columns this version knows. */
export function known(rule: Rule, data: Data): Data {
  const out: Data = {};
  for (const c of rule.columns) out[c] = data[c] ?? null;
  if (rule.clock) out.changed_at = data.changed_at ?? null;
  return out;
}
