import type { DatabaseSync } from 'node:sqlite';
import { callClaude } from './claude.ts';
import type { MoveRow } from './db.ts';
import { buildMoveFacts, settleMove } from './move-facts.ts';
import { getOpening } from './openings.ts';
import { checkText, quizAheadOfBoard } from './verify.ts';

const SYSTEM = `You write the wrong answers for a multiple-choice question in a chess opening course for club players (roughly 1200-1800).
You get facts about one move computed by a chess engine, the course's explanation of the move, a question about the reason for the move and its correct answer.
Write the number of wrong answers asked for.

Rules:
- Each must sound plausible to a club player: about this position, in the same style, length and level of detail as the correct answer.
- Make them wrong about the reasoning, never about the board. Every piece, square, attack and defence they mention must be true according to the facts. What is wrong is the reason: it is not why this move is played, or it would be the reason for a different move.
- None may be a partial version of the correct answer, or a second true reason for the move.
- Do not make any of them obviously sillier than the others, and never write "all of the above" or similar.`;

const WANTED = 3;

const schema = (n: number) => ({
  type: 'object',
  properties: { wrong: { type: 'array', items: { type: 'string' }, minItems: n, maxItems: n } },
  required: ['wrong'],
  additionalProperties: false,
});

const CRITIC = `You check the wrong answers of a multiple-choice question in a chess opening course for club players.
You get facts about one move computed by a chess engine, the question, its correct answer and numbered wrong answers.
Wrong answers are meant to give a reason that is not why the move is played. Do not report one for that, or for being a poor plan.
A wrong answer is bad only if:
- it is a true reason for this move, or a fair answer to the question in its own right; or
- it overlaps the correct answer enough that a student could argue for it; or
- it misstates the board: a piece on a square where there is none, or an attack, defence or blocked line that the facts contradict.
Check each piece, square and attack an answer mentions against the facts before calling it misstated. Report each bad answer by its number with a short reason. If all are fine, return an empty list.`;

const CRITIC_SCHEMA = {
  type: 'object',
  properties: {
    bad: {
      type: 'array',
      items: { type: 'object', properties: { number: { type: 'integer' }, reason: { type: 'string' } }, required: ['number', 'reason'], additionalProperties: false },
    },
  },
  required: ['bad'],
  additionalProperties: false,
};

export function ensureWhySchema(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS why_options (
    from_epd TEXT NOT NULL, uci TEXT NOT NULL, wrong TEXT NOT NULL, model TEXT NOT NULL,
    problems TEXT NOT NULL, created TEXT NOT NULL, PRIMARY KEY (from_epd, uci))`);
}

/** The stored wrong answers that passed the checks for a move's why-question; undefined if none were ever written. */
export function storedWhy(db: DatabaseSync, from: string, uci: string): string[] | undefined {
  ensureWhySchema(db);
  const row = db.prepare('SELECT wrong FROM why_options WHERE from_epd = ? AND uci = ?').get(from, uci) as { wrong: string } | undefined;
  return row && JSON.parse(row.wrong);
}

const usable = (wrong: string[] | undefined) => (wrong && wrong.length >= 2 ? wrong : undefined);

/** Writes and checks wrong answers for a move's why-question, replacing rejected ones up to `rewrites` times; stores and returns those that passed. */
export async function writeWhy(db: DatabaseSync, move: MoveRow, model: string, critic: string, rewrites = 2): Promise<{ wrong: string[]; problems: string[] }> {
  ensureWhySchema(db);
  const row = db.prepare('SELECT body FROM explanations WHERE from_epd = ? AND uci = ?').get(move.from_epd, move.uci) as { body: string } | undefined;
  if (!row) throw new Error(`No explanation for ${move.san}`);
  const e = JSON.parse(row.body);
  await settleMove(db, move);
  const { facts, known, givenSans, before, after } = buildMoveFacts(db, getOpening(move.opening), move);
  const prompt = `${facts}\n\nCOURSE EXPLANATION\n${JSON.stringify(e, null, 1)}\n\nQUESTION\n${e.quiz_question}\n\nCORRECT ANSWER\n${e.quiz_answer}`;

  const review = async (wrong: string[]) => {
    const found = wrong.map((w) => [...checkText(w, known, givenSans), ...quizAheadOfBoard(before, after, e.quiz_question, w)]);
    const numbered = wrong.map((w, i) => `${i + 1}. ${w}`).join('\n');
    const { bad } = await callClaude<{ bad: { number: number; reason: string }[] }>(critic, CRITIC,
      `FACTS\n${facts}\n\nQUESTION\n${e.quiz_question}\n\nCORRECT ANSWER\n${e.quiz_answer}\n\nWRONG ANSWERS\n${numbered}`, CRITIC_SCHEMA);
    for (const b of bad) found[b.number - 1]?.push(`critic: ${b.reason}`);
    return found;
  };

  const passed: string[] = [];
  const problems: string[] = [];
  for (let attempt = 0; attempt <= rewrites && passed.length < WANTED; attempt++) {
    const need = WANTED - passed.length;
    const ask = attempt === 0 ? `${prompt}\n\nWrite ${need} wrong answers.`
      : `${prompt}\n\nThese wrong answers passed the checks: ${JSON.stringify(passed)}\nThese were rejected:\n- ${problems.join('\n- ')}\nWrite ${need} more, different from all of them and avoiding those problems.`;
    const wrong = (await callClaude<{ wrong: string[] }>(model, SYSTEM, ask, schema(need))).wrong;
    const found = await review(wrong);
    wrong.forEach((w, i) => (found[i].length ? problems.push(...found[i].map((p) => `"${w}": ${p}`)) : passed.push(w)));
  }
  db.prepare('INSERT OR REPLACE INTO why_options (from_epd, uci, wrong, model, problems, created) VALUES (?, ?, ?, ?, ?, ?)')
    .run(move.from_epd, move.uci, JSON.stringify(passed), model, JSON.stringify(problems), new Date().toISOString());
  return { wrong: passed, problems };
}

const pending = new Map<string, Promise<string[] | undefined>>();

/** At least two wrong answers for a move's why-question, written now if they never have been; undefined if too few passed. */
export function whyOptions(db: DatabaseSync, opening: string, from: string, uci: string): Promise<string[] | undefined> {
  const stored = storedWhy(db, from, uci);
  if (stored) return Promise.resolve(usable(stored));
  const key = from + uci;
  let job = pending.get(key);
  if (!job) {
    const move = db.prepare('SELECT * FROM moves WHERE opening = ? AND from_epd = ? AND uci = ?').get(opening, from, uci) as unknown as MoveRow | undefined;
    if (!move) return Promise.resolve(undefined);
    job = writeWhy(db, move, 'opus', 'sonnet').then((r) => usable(r.wrong)).finally(() => pending.delete(key));
    pending.set(key, job);
  }
  return job;
}

export function cachedWhy(db: DatabaseSync, from: string, uci: string): string[] | undefined {
  return usable(storedWhy(db, from, uci));
}

/** Every move, as its from-position and UCI run together, whose why-question can be asked with the stored wrong answers. */
export function cachedWhyKeys(db: DatabaseSync): string[] {
  ensureWhySchema(db);
  const rows = db.prepare('SELECT from_epd, uci, wrong FROM why_options').all() as { from_epd: string; uci: string; wrong: string }[];
  return rows.filter((r) => usable(JSON.parse(r.wrong))).map((r) => r.from_epd + r.uci);
}
