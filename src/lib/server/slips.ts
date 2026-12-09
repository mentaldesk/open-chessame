import { randomUUID } from 'node:crypto';
import { parseSquare } from '../squares.ts';
import type { DatabaseSync } from 'node:sqlite';
import { winShare } from '../line.ts';
import { THEMES, type ThemeId } from '../themes.ts';
import type { Beat, BeatLine, BoardPosition } from '../types.ts';
import { aiReady } from './ai.ts';
import { type Problem, WORDING_RULES, checkedBeats } from './beat-critic.ts';
import { BEATS_SCHEMA, type RawBeat, resolveBeats } from './beats.ts';
import { type Chess, boardView, fen, lineToSan, moveFromUci, pieceList, play, positionsAlong } from './chess.ts';
import { callClaude } from './claude.ts';
import { sharedEngine } from './engine.ts';
import { finishedLine, settle, settledBalance } from './settle.ts';
import { boardFacts, capturesAlong, materialBalance, moveEffects } from './facts.ts';
import { ensureGamesSchema } from './games.ts';
import { upgrade } from './logs.ts';
import { REVIEW_DEPTH, gameInfo, replay, reviewGame, reviewLine } from './play.ts';
import { reschedule } from './progress.ts';
import { type Line, verdict } from './verdict.ts';

export interface Frame {
  san: string;
  uci: string;
  position: BoardPosition;
}

export interface Explanation {
  beats: Beat[];
  /** Sentences a second check still found wrong after rewrites. Absent until the check has run. */
  problems?: Problem[];
}

export interface Slip {
  ply: number;
  kind: string;
  summary: string;
  /** The opponent answered with a mistake or blunder of their own. */
  unpunished: boolean;
  punish: Frame[];
  punishEnd: string;
  better: Frame[];
  betterEnd: string;
  explanation: Explanation | null;
  solved: boolean;
}

interface Row {
  game_id: string;
  ply: number;
  kind: string;
  summary: string;
  punish: string;
  better: string;
  explanation: string | null;
  solved_at: string | null;
}

export function ensureSlipSchema(db: DatabaseSync) {
  ensureGamesSchema(db);
  db.exec(`CREATE TABLE IF NOT EXISTS game_slips (
    game_id TEXT NOT NULL, ply INTEGER NOT NULL, kind TEXT NOT NULL, summary TEXT NOT NULL, punish TEXT NOT NULL, better TEXT NOT NULL,
    explanation TEXT, attempts INTEGER NOT NULL DEFAULT 0, solved_at TEXT, PRIMARY KEY (game_id, ply))`);
  const columns = db.prepare("SELECT name FROM pragma_table_info('game_slips')").all().map((c) => c.name);
  if (!columns.includes('theme')) db.exec('ALTER TABLE game_slips ADD COLUMN theme TEXT');
  if (!columns.includes('due')) db.exec('ALTER TABLE game_slips ADD COLUMN card TEXT; ALTER TABLE game_slips ADD COLUMN due TEXT; ALTER TABLE game_slips ADD COLUMN missed INTEGER NOT NULL DEFAULT 0');
  if (!columns.includes('verdict_version')) db.exec('ALTER TABLE game_slips ADD COLUMN verdict_version INTEGER NOT NULL DEFAULT 1');
  upgrade(db, () => !db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'slip_log'").get(), () => db.exec(`
    CREATE TABLE slip_log (id TEXT PRIMARY KEY, game_id TEXT NOT NULL, ply INTEGER NOT NULL, at TEXT NOT NULL, rating INTEGER NOT NULL);
    CREATE TABLE slip_start (
      game_id TEXT NOT NULL, ply INTEGER NOT NULL, card TEXT, due TEXT, attempts INTEGER NOT NULL, missed INTEGER NOT NULL,
      solved_at TEXT, PRIMARY KEY (game_id, ply)
    );
    UPDATE game_slips SET solved_at = strftime('%Y-%m-%dT%H:%M:%fZ', solved_at) WHERE solved_at IS NOT NULL;
    INSERT INTO slip_start SELECT game_id, ply, card, due, attempts, missed, solved_at FROM game_slips WHERE attempts > 0;
  `));
}

export interface Schedule {
  card: string | null;
  due: string | null;
  attempts: number;
  missed: number;
  solved_at: string | null;
}

/** A slip's practice schedule: where it stood when slip_log began, then every attempt logged since, oldest first. */
export function slipSchedule(db: DatabaseSync, id: string, ply: number): Schedule {
  const start = db.prepare('SELECT card, due, attempts, missed, solved_at FROM slip_start WHERE game_id = ? AND ply = ?').get(id, ply) as Schedule | undefined;
  const schedule: Schedule = { card: null, due: null, attempts: 0, missed: 0, solved_at: null, ...start };
  const log = db.prepare('SELECT at, rating FROM slip_log WHERE game_id = ? AND ply = ? ORDER BY at, id').all(id, ply) as { at: string; rating: 1 | 2 | 3 }[];
  for (const { at, rating } of log) {
    Object.assign(schedule, reschedule(schedule.card, rating, new Date(at)));
    schedule.attempts++;
    schedule.missed = rating === 1 ? 1 : 0;
    if (rating > 1) schedule.solved_at ??= at;
  }
  return schedule;
}

export function storeSchedule(db: DatabaseSync, id: string, ply: number) {
  const s = slipSchedule(db, id, ply);
  db.prepare('UPDATE game_slips SET card = ?, due = ?, attempts = ?, missed = ?, solved_at = ? WHERE game_id = ? AND ply = ?')
    .run(s.card, s.due, s.attempts, s.missed, s.solved_at, id, ply);
}

export function logAttempt(db: DatabaseSync, id: string, ply: number, rating: 1 | 2 | 3, at = new Date()) {
  db.prepare('INSERT INTO slip_log (id, game_id, ply, at, rating) VALUES (?, ?, ?, ?, ?)').run(randomUUID(), id, ply, at.toISOString(), rating);
  storeSchedule(db, id, ply);
}

/** Raise when `verdict()` says something different, so stored slips are worked out again. */
const VERDICT_VERSION = 2;

const split = (ucis: string) => (ucis ? ucis.split(' ') : []);

async function lineAt(db: DatabaseSync, pos: Chess): Promise<Line> {
  return pos.isEnd() ? { cp: pos.isCheckmate() ? (pos.turn === 'white' ? -10000 : 10000) : 0, pv: [] } : reviewLine(db, pos);
}

const ensuring = new Map<string, Promise<void>>();

/** Works out and stores a verdict for every marked move of a game, once. */
function ensureSlips(db: DatabaseSync, id: string): Promise<void> {
  if (!ensuring.has(id)) ensuring.set(id, storeSlips(db, id).finally(() => ensuring.delete(id)));
  return ensuring.get(id)!;
}

/** Rows for moves no longer marked go, and the rest are kept with what was written about them, wherever they were worked out. */
async function storeSlips(db: DatabaseSync, id: string) {
  ensureSlipSchema(db);
  const marked = (await reviewGame(db, id)).filter((m) => m.mark);
  const stored = new Map((db.prepare('SELECT ply, verdict_version FROM game_slips WHERE game_id = ?').all(id) as { ply: number; verdict_version: number }[])
    .map((r) => [r.ply, r.verdict_version]));
  const plies = new Set(marked.map((m) => m.ply));
  for (const ply of stored.keys()) if (!plies.has(ply)) db.prepare('DELETE FROM game_slips WHERE game_id = ? AND ply = ?').run(id, ply);
  const todo = marked.filter((m) => stored.get(m.ply) !== VERDICT_VERSION);
  if (!todo.length) return;
  const { positions, ucis } = replay(gameInfo(db, id).sans);
  const insert = db.prepare('INSERT INTO game_slips (game_id, ply, kind, summary, punish, better) VALUES (?, ?, ?, ?, ?, ?)');
  const rewrite = db.prepare('UPDATE game_slips SET kind = ?, summary = ?, punish = ?, better = ?, explanation = NULL, theme = NULL WHERE game_id = ? AND ply = ? AND summary <> ?');
  for (const m of todo) {
    const v = verdict(positions[m.ply - 1], ucis[m.ply - 1], await lineAt(db, positions[m.ply]), await lineAt(db, positions[m.ply - 1]));
    const slip = [v.kind, v.summary, v.punish.join(' '), v.better.join(' ')] as const;
    if (stored.has(m.ply)) rewrite.run(...slip, id, m.ply, v.summary);
    else {
      insert.run(id, m.ply, ...slip);
      storeSchedule(db, id, m.ply);
    }
  }
  db.prepare('UPDATE game_slips SET verdict_version = ? WHERE game_id = ?').run(VERDICT_VERSION, id);
}

export function frames(start: Chess, ucis: string[]): Frame[] {
  const out: Frame[] = [];
  let pos = start;
  for (const uci of ucis) {
    const played = play(pos, moveFromUci(pos, uci));
    pos = played.after;
    out.push({ san: played.san, uci: played.uci, position: { ...boardView(pos), dests: {} } });
  }
  return out;
}

function endText(start: Chess, ucis: string[]) {
  const end = positionsAlong(start, ucis).at(-1)!;
  return end.isCheckmate() ? 'Checkmate.' : materialBalance(end);
}

export async function gameSlips(db: DatabaseSync, id: string): Promise<Slip[]> {
  await ensureSlips(db, id);
  const moves = await reviewGame(db, id);
  const { positions } = replay(gameInfo(db, id).sans);
  const rows = db.prepare('SELECT * FROM game_slips WHERE game_id = ? ORDER BY ply').all(id) as unknown as Row[];
  return rows.map((r) => {
    const next = moves[r.ply];
    return {
      ply: r.ply, kind: r.kind, summary: r.summary,
      unpunished: !!next && (next.mark === 'mistake' || next.mark === 'blunder'),
      punish: frames(positions[r.ply], split(r.punish)), punishEnd: endText(positions[r.ply], split(r.punish)),
      better: frames(positions[r.ply - 1], split(r.better)), betterEnd: endText(positions[r.ply - 1], split(r.better)),
      explanation: r.explanation?.startsWith('{"beats"') ? JSON.parse(r.explanation) : null, solved: !!r.solved_at,
    };
  });
}

const SYSTEM = `You are a chess coach talking a club player through one move from their own game, out loud, beside a demonstration board.
You get computed facts: the position, a verdict on the move, and two lines of moves.
- Line "played": the move they played, then the engine's reply line.
- Line "better": the engine's preferred move, then its line.

Write four to six beats. Each beat is one short spoken sentence (two at most) and what the board shows while you say it:
- say: plain spoken English, addressed to the player as "you". Name a move in notation only if it is in one of the two lines. No evaluation numbers.
- line: which line the board is on for this beat.
- upto: the last move of that line that has been played on the board when you say this, written exactly as it appears in the line. Use an empty string for the position before the line's first move.
- arrows: things to point at in the position shown, each as a from-square and to-square such as "b5d6". Use them for an attack, a defence or a threat that you mention. Only pieces that are on the board in that position.
- squares: squares to highlight, such as a weak square or a piece left undefended. Usually empty.

Cover, in this order: what the move was trying to do or overlooked, how it is punished (step the board through the moves as you name them), what that cost, and why the preferred move is better (switch to line "better").
Say what it cost with the board at the end of that line, after any recapture, never on a capture the line answers.
Keep the whole thing under 90 words. Use only the facts supplied.

${WORDING_RULES}`;

const TOLD_PLIES = 8;

export function lineFacts(db: DatabaseSync, label: string, pos: Chess, line: string[], cp: number): string {
  return [
    `${label}: ${lineToSan(pos, line)} (engine evaluation ${(cp / 100).toFixed(2)}, + favours White)`,
    ...moveEffects(pos, line).map((e) => `  - ${e}`),
    ...capturesAlong(pos, line).map((c) => `  - capture: ${c}`),
    `  - at the end of this line: ${settledBalance(db, positionsAlong(pos, line).at(-1)!)}`,
  ].join('\n');
}

/** The computed facts a slip's explanation is written from. */
export async function slipFacts(db: DatabaseSync, id: string, ply: number, summary: string) {
  const { positions, ucis } = replay(gameInfo(db, id).sans);
  const before = positions[ply - 1];
  const reply = await lineAt(db, positions[ply]);
  const best = await lineAt(db, before);
  const lines = await shownLines(db, before, ucis[ply - 1], reply, best);
  for (const line of [lines.played, lines.better]) await settle(db, positionsAlong(before, line).at(-1)!);
  const prompt = [
    `${before.turn === 'white' ? 'White' : 'Black'} to move, and the player is ${before.turn === 'white' ? 'White' : 'Black'}. ${pieceList(before)}`,
    boardFacts('Before the move', before),
    `VERDICT: ${summary}`,
    lineFacts(db, 'LINE "played"', before, lines.played, reply.cp),
    lineFacts(db, 'LINE "better"', before, lines.better, best.cp),
  ].join('\n\n');
  return { before, lines, prompt };
}

interface Ahead {
  explaining: Map<string, Promise<Explanation>>;
  pending?: number;
  again: boolean;
}

// On globalThis so a dev server reload doesn't start a second run or a second write of the same slip.
const ahead: Ahead = ((globalThis as { explainAhead?: Ahead }).explainAhead ??= { explaining: new Map(), again: false });
const explaining = ahead.explaining;

/** A written explanation of one slip, made once and kept. */
export function explainSlip(db: DatabaseSync, id: string, ply: number): Promise<Explanation> {
  const key = `${id}:${ply}`;
  if (!explaining.has(key)) explaining.set(key, writeExplanation(db, id, ply).finally(() => explaining.delete(key)));
  return explaining.get(key)!;
}

async function writeExplanation(db: DatabaseSync, id: string, ply: number): Promise<Explanation> {
  await ensureSlips(db, id);
  const row = db.prepare('SELECT * FROM game_slips WHERE game_id = ? AND ply = ?').get(id, ply) as unknown as Row | undefined;
  if (!row) throw new Error('That move was not marked as a slip');
  const stored = row.explanation ? (JSON.parse(row.explanation) as Partial<Explanation>) : undefined;
  if (stored?.beats && stored.problems) return stored as Explanation;
  const { before, lines, prompt } = await slipFacts(db, id, ply, row.summary);
  const write = async (feedback = '') => (await callClaude<{ beats: RawBeat[] }>('sonnet', SYSTEM, feedback ? `${prompt}\n\n${feedback}` : prompt, BEATS_SCHEMA)).beats;
  const resolve = (raw: RawBeat[]) => resolveBeats(before, lines, raw, before.turn);
  const first = stored?.beats ?? resolve(await write());
  if (!first.length) throw new Error('The explanation came back empty');
  const text: Explanation = await checkedBeats(prompt, { before, lines }, first, write, resolve);
  db.prepare('UPDATE game_slips SET explanation = ? WHERE game_id = ? AND ply = ?').run(JSON.stringify(text), id, ply);
  return text;
}

async function shownLines(db: DatabaseSync, before: Chess, played: string, reply: Line, best: Line): Promise<Record<BeatLine, string[]>> {
  const cut = { played: [played, ...reply.pv].slice(0, TOLD_PLIES), better: best.pv.slice(0, TOLD_PLIES) };
  for (const line of Object.values(cut)) await settle(db, positionsAlong(before, line).at(-1)!);
  return { played: finishedLine(db, before, cut.played), better: finishedLine(db, before, cut.better) };
}

const THEME_SYSTEM = `You label one mistake from a club player's chess game with the single theme that best says what went wrong, so they know what to practise.
You get the verdict on the move, a coach's explanation, and the engine's lines. Choose the most specific theme that fits; use "other" only if none does.
Themes:
${THEMES.map((t) => `- ${t.id}: ${t.name}`).join('\n')}`;

const THEME_SCHEMA = {
  type: 'object',
  properties: { theme: { type: 'string', enum: THEMES.map((t) => t.id) } },
  required: ['theme'],
  additionalProperties: false,
};

/** Names what went wrong in a slip, once, from its verdict and explanation. */
export async function themeSlip(db: DatabaseSync, id: string, ply: number): Promise<ThemeId> {
  const { beats } = await explainSlip(db, id, ply);
  const row = db.prepare('SELECT * FROM game_slips WHERE game_id = ? AND ply = ?').get(id, ply) as unknown as Row & { theme: ThemeId | null };
  if (row.theme) return row.theme;
  const { positions, ucis } = replay(gameInfo(db, id).sans);
  const before = positions[ply - 1];
  const reply = await lineAt(db, positions[ply]);
  const best = await lineAt(db, before);
  const lines = await shownLines(db, before, ucis[ply - 1], reply, best);
  for (const line of [lines.played, lines.better]) await settle(db, positionsAlong(before, line).at(-1)!);
  const prompt = [
    `VERDICT: ${row.summary}`,
    `EXPLANATION: ${beats.map((b) => b.say).join(' ')}`,
    lineFacts(db, 'THE MOVE PLAYED AND WHAT FOLLOWS', before, lines.played, reply.cp),
    lineFacts(db, "THE ENGINE'S PREFERRED MOVE AND WHAT FOLLOWS", before, lines.better, best.cp),
  ].join('\n\n');
  const { theme } = await callClaude<{ theme: ThemeId }>('sonnet', THEME_SYSTEM, prompt, THEME_SCHEMA);
  db.prepare('UPDATE game_slips SET theme = ? WHERE game_id = ? AND ply = ?').run(theme, id, ply);
  return theme;
}

export async function slipSummary(db: DatabaseSync, id: string, ply: number): Promise<string> {
  await ensureSlips(db, id);
  const row = db.prepare('SELECT summary FROM game_slips WHERE game_id = ? AND ply = ?').get(id, ply) as { summary: string } | undefined;
  if (!row) throw new Error('That move was not marked as a slip');
  return row.summary;
}

export interface Show {
  /** A second check still found a sentence wrong. */
  flagged: boolean;
  /** The position before the move, which every line starts from. */
  start: BoardPosition;
  last: string | null;
  lines: Record<BeatLine, Frame[]>;
  beats: Beat[];
}

/** A slip's explanation with the lines its beats play through. */
export async function slipShow(db: DatabaseSync, id: string, ply: number): Promise<Show> {
  const { beats, problems } = await explainSlip(db, id, ply);
  const { positions, ucis } = replay(gameInfo(db, id).sans);
  const before = positions[ply - 1];
  const lines = await shownLines(db, before, ucis[ply - 1], await lineAt(db, positions[ply]), await lineAt(db, before));
  return {
    start: { ...boardView(before), dests: {} }, last: ucis[ply - 2] ?? null, beats, flagged: !!problems?.length,
    lines: { played: frames(before, lines.played), better: frames(before, lines.better) },
  };
}

const MINE = "((s.ply % 2 = 1) = (g.color = 'white'))";

interface ExplainOptions {
  log?: (line: string) => void;
  progress?: (left: number) => void;
}

/** Writes the explanations still missing for the player's own mistakes and blunders in finished games, newest game first. */
export async function explainAll(db: DatabaseSync, { log = () => {}, progress = () => {} }: ExplainOptions = {}): Promise<number> {
  const tried = new Set<string>();
  let done = 0;
  for (;;) {
    await ensureAllSlips(db);
    const todo = (db.prepare(`SELECT s.game_id, s.ply FROM game_slips s JOIN games g ON g.id = s.game_id JOIN game_moves m ON m.game_id = s.game_id AND m.ply = s.ply
      WHERE (s.explanation IS NULL OR s.explanation NOT LIKE '{"beats"%"problems"%' OR s.theme IS NULL) AND m.mark IN ('mistake', 'blunder') AND ${MINE}
        AND g.result <> 'unfinished' ORDER BY g.played_at DESC, s.ply`).all() as { game_id: string; ply: number }[]).filter((t) => !tried.has(`${t.game_id}:${t.ply}`));
    if (!todo.length) return done;
    let left = todo.length;
    progress(left);
    await Promise.all(todo.slice(0, 6).map(async (t) => {
      tried.add(`${t.game_id}:${t.ply}`);
      try {
        await themeSlip(db, t.game_id, t.ply);
        done++;
      } catch (error) {
        log(`${t.game_id} move ${t.ply}: ${(error as Error).message}`);
      }
      progress(--left);
    }));
  }
}

/** Runs explainAll in the background, or has the run in progress go round once more when it is done. */
export function explainAhead(db: DatabaseSync) {
  if (!aiReady(db)) return;
  if (ahead.pending !== undefined) {
    ahead.again = true;
    return;
  }
  ahead.pending = 0;
  (async () => {
    do {
      ahead.again = false;
      await explainAll(db, { log: (line) => console.error(`Could not explain ${line}`), progress: (left) => (ahead.pending = left) });
    } while (ahead.again);
  })().catch((error) => console.error('Explaining mistakes failed:', error)).finally(() => (ahead.pending = undefined));
}

export const pendingExplanations = () => ahead.pending ?? 0;

async function ensureAllSlips(db: DatabaseSync) {
  ensureSlipSchema(db);
  const ids = db.prepare('SELECT DISTINCT game_id AS id FROM game_moves').all() as { id: string }[];
  for (const { id } of ids) await ensureSlips(db, id);
}

export interface Drill {
  game: string;
  ply: number;
  played_at: string;
  opponent: string | null;
  color: 'white' | 'black';
  theme: string | null;
  /** The opponent had just slipped, so the task is to punish it. */
  punish: boolean;
  position: BoardPosition;
  last: string | null;
  solved: boolean;
  /** Never tried, or scheduled to come round again by now. */
  due: boolean;
}

/** The player's own mistakes and blunders as positions to try again: those due first, then the rest by when they come round. */
export async function drills(db: DatabaseSync): Promise<Drill[]> {
  await ensureAllSlips(db);
  const now = new Date().toISOString();
  const rows = db.prepare(`SELECT s.game_id AS game, s.ply, s.kind, s.theme, s.solved_at, (s.due IS NULL OR s.due <= ?) AS due, g.played_at, g.opp_name AS opponent, g.color, g.moves
    FROM game_slips s JOIN games g ON g.id = s.game_id JOIN game_moves m ON m.game_id = s.game_id AND m.ply = s.ply
    WHERE m.mark IN ('mistake', 'blunder') AND ${MINE} ORDER BY (s.due IS NULL OR s.due <= ?) DESC, s.due IS NOT NULL, s.due, g.played_at DESC, s.ply`)
    .all(now, now) as unknown as { game: string; ply: number; kind: string; theme: string | null; solved_at: string | null; due: number; played_at: string; opponent: string | null; color: 'white' | 'black'; moves: string }[];
  return rows.map((r) => {
    const { positions, ucis } = replay(r.moves.split(' ').slice(0, r.ply - 1));
    return {
      game: r.game, ply: r.ply, played_at: r.played_at, opponent: r.opponent, color: r.color, theme: r.theme, punish: r.kind === 'missed',
      position: boardView(positions.at(-1)!), last: ucis.at(-1) ?? null, solved: !!r.solved_at, due: !!r.due,
    };
  });
}

export interface Attempt {
  ok: boolean;
  san: string;
  /** Points of winning chance the try gives up against the engine's best move. */
  drop: number;
  best: string;
  played: string;
  summary: string;
}

/** Marks a try at a slip, good if it keeps within five points of the engine's best move, and schedules when it comes round again. */
export async function attempt(db: DatabaseSync, id: string, ply: number, uci: string): Promise<Attempt> {
  await ensureSlips(db, id);
  const row = db.prepare('SELECT * FROM game_slips WHERE game_id = ? AND ply = ?').get(id, ply) as unknown as Row | undefined;
  if (!row) throw new Error('That move was not marked as a slip');
  const info = gameInfo(db, id);
  const before = replay(info.sans.slice(0, ply - 1)).positions.at(-1)!;
  const promotes = uci.length === 4 && /[18]$/.test(uci) && before.board.pawn.has(parseSquare(uci.slice(0, 2))!);
  const tried = play(before, moveFromUci(before, promotes ? uci + 'q' : uci));
  const best = await lineAt(db, before);
  const line = tried.uci === best.pv[0] ? best : (await sharedEngine().analyse(fen(before), REVIEW_DEPTH, [tried.uci]))[0];
  const sign = before.turn === 'white' ? 1 : -1;
  const drop = Math.max(0, sign * (winShare(best.cp) - winShare(line.cp)));
  const ok = drop < 5;
  logAttempt(db, id, ply, ok ? ((row as Row & { missed: number }).missed ? 2 : 3) : 1);
  return { ok, san: tried.san, drop, best: lineToSan(before, best.pv, 1), played: info.sans[ply - 1], summary: row.summary };
}
