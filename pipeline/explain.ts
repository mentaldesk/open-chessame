import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { criticise as gradedCheck } from '../src/lib/server/beat-critic.ts';
import { callClaude } from '../src/lib/server/claude.ts';
import { openCourseDb, saveCourse } from '../src/lib/server/course.ts';
import type { MoveRow } from '../src/lib/server/db.ts';
import { sharedEngine } from '../src/lib/server/engine.ts';
import { buildMoveFacts, settleMove } from '../src/lib/server/move-facts.ts';
import { getOpening } from '../src/lib/server/openings.ts';
import { type Explanation, checkExplanation, quizAheadOfBoard } from '../src/lib/server/verify.ts';

const { values: args } = parseArgs({
  options: {
    opening: { type: 'string', default: 'italian' },
    model: { type: 'string', default: 'opus' },
    'max-level': { type: 'string', default: '99' },
    'max-ply': { type: 'string', default: '99' },
    'min-ply': { type: 'string', default: '0' },
    rewrites: { type: 'string', default: '2' },
    limit: { type: 'string', default: '9999' },
    kind: { type: 'string' },
    'critic-model': { type: 'string', default: 'sonnet' },
    'no-critic': { type: 'boolean', default: false },
    concurrency: { type: 'string', default: '4' },
    force: { type: 'boolean', default: false },
    flagged: { type: 'boolean', default: false },
    recheck: { type: 'boolean', default: false },
    'facts-with': { type: 'string' },
    moves: { type: 'string' },
    before: { type: 'string', default: '9' },
  },
});

const SYSTEM = `You write the explanations for a chess opening course aimed at club players (roughly 1200-1800).
For one move you are given facts computed by a chess engine and a games database. Explain the move in plain language.

Rules:
- Use only the facts supplied. The piece lists are the truth about where everything stands.
- Claims about what attacks or defends what must come from the "pieces under attack" lists. Do not work them out yourself.
- Claims about development, lines opened or blocked, what a piece defends and who controls the centre must come from the matching facts.
- Say "usually" or "most often" about a reply only when a percentage is given for it. Otherwise call it the engine's choice.
- Never say a move is forced or that a piece "has to" go somewhere unless the facts say it is the only legal move.
- If material is won or lost in the engine's line, say so plainly: who wins what. That is usually the main point.
- When the facts say the captures are not finished where the line stops, the learner sees them played out: give the material after them, and never say the line stops early or mid-trade.
- When the facts say the best move wins more, the move's cost is that difference: say what the best line wins instead, and claim the move loses material only if its own line shows that.
- Write to the learner about the position. Never mention the facts, the course's labels, or what a line does not show.
- Only name a move in notation if it appears in the facts. Describe longer-term plans in words instead.
- Explain ideas (development, the centre, king safety, targets, tempo), not engine numbers. Never quote an evaluation.
- Be concrete and brief: one to three sentences per field. No filler, no praise.
- "idea": why the mover plays this move. For a blunder or mistake: why it is tempting.
- "gives_up": what the move concedes or risks. Empty string if nothing worth saying.
- "opponent_view": how the other side should think now and what they usually reply, and why.
- "punish": for a blunder or mistake only, how the opponent exploits it. The punishment is already worked out for you: the engine's line, what each move attacks, the captures and the final material. Put that into words; do not invent a different reason. Otherwise empty string.
- "quiz_question" and "quiz_answer": one question testing understanding of the reason for the move, not recall of the move itself.
- The question is asked on its own, beside the board after the move. When it is about a later position, it names every move that leads there in notation, starting with the reply to this move, such as "After 7... Nf6 8. h3 Nxe4". Never describe a later move only in words.`;

const SCHEMA = {
  type: 'object',
  properties: Object.fromEntries(
    ['idea', 'gives_up', 'opponent_view', 'punish', 'quiz_question', 'quiz_answer'].map((k) => [k, { type: 'string' }]),
  ),
  required: ['idea', 'gives_up', 'opponent_view', 'punish', 'quiz_question', 'quiz_answer'],
  additionalProperties: false,
};

const CRITIC = `You are a strict fact-checker for a chess opening course. You get computed facts about one move and a draft explanation of it.
List every statement in the draft that the facts contradict or do not support: wrong claims about which piece attacks or defends what, about material, about where pieces stand, about lines and diagonals that do not exist, or about what a move threatens.
Check each concrete claim by tracing the squares in the piece lists. Also list any crucial omission, such as material being won or lost in the engine's line without the draft saying so.
Do not comment on style or wording, and do not object to general chess principles stated as principles. Report only claims that are wrong or unsupported about this position. If the draft is sound, return an empty list.`;

const CRITIC_SCHEMA = {
  type: 'object',
  properties: { errors: { type: 'array', items: { type: 'string' } } },
  required: ['errors'],
  additionalProperties: false,
};

const db = openCourseDb();
type Todo = MoveRow & { stored: string | null; critic: string | null; problems: string | null };
const every = args.opening === 'all';
const criticModel = args['no-critic'] ? null : args['critic-model'];

const rows = (db.prepare(`SELECT m.*, e.body AS stored, e.critic, e.problems FROM moves m
    LEFT JOIN explanations e ON e.from_epd = m.from_epd AND e.uci = m.uci
    WHERE (? OR m.opening = ?) AND m.kind <> 'punish' AND m.level <= ? AND m.ply <= ? AND m.ply >= ? AND (? OR e.uci IS NULL OR ? OR (? AND e.problems <> '[]')) AND (? IS NULL OR m.kind = ?) AND (e.uci IS NULL OR e.created < ?)
    GROUP BY m.from_epd, m.uci ORDER BY m.level, m.ply`)
  .all(every ? 1 : 0, args.opening, Number(args['max-level']), Number(args['max-ply']), Number(args['min-ply']), args.recheck ? 1 : 0, args.force ? 1 : 0, args.flagged ? 1 : 0, args.kind ?? null, args.kind ?? null, args.before) as unknown as Todo[]);

const only = args.moves ? new Set(readFileSync(args.moves, 'utf8').trim().split('\n')) : undefined;
const matched: Todo[] = [];
let passed = 0;
for (const move of rows) {
  if (only && !only.has(`${move.from_epd}\t${move.uci}`)) continue;
  if (args.recheck && !move.stored) continue;
  if (args.recheck && !args.force && criticModel && move.critic === criticModel && move.problems === '[]') {
    passed++;
    continue;
  }
  if (args['facts-with']) {
    await settleMove(db, move);
    if (!buildMoveFacts(db, getOpening(move.opening), move).facts.includes(args['facts-with'])) continue;
  }
  matched.push(move);
}
const todo = matched.slice(0, Number(args.limit));

console.log(`${args.recheck ? 'Rechecking' : 'Explaining'} ${todo.length} of ${matched.length} moves with ${args.model}${passed ? `, skipping ${passed} that already passed ${criticModel}` : ''}`);
let flagged = 0;
let rewritten = 0;
const queue = [...todo];
await Promise.all(Array.from({ length: Number(args.concurrency) }, worker));
console.log(`Done. ${rewritten} of ${todo.length} rewritten, ${flagged} still have problems after rewrites.`);
saveCourse(db);
sharedEngine().quit();

async function worker() {
  for (let move = queue.shift(); move; move = queue.shift()) {
    try {
      await explain(move);
    } catch (error) {
      console.error(`${move.san} (ply ${move.ply}) failed: ${error}`);
    }
  }
}

async function explain(move: Todo) {
  await settleMove(db, move);
  const { facts, known, givenSans, before, after } = buildMoveFacts(db, getOpening(move.opening), move);
  const stored = args.recheck && move.stored ? (JSON.parse(move.stored) as Explanation) : undefined;

  const review = async (draft: Explanation) => {
    if (move.kind !== 'blunder' && move.kind !== 'mistake') draft.punish = '';
    const mechanical = checkExplanation(draft, known, givenSans);
    const board = quizAheadOfBoard(before, after, draft.quiz_question, draft.quiz_answer);
    const critic = args['no-critic'] ? [] : args.recheck ? await graded(facts, draft) : await criticise(facts, draft);
    return [...mechanical, ...board.map((e) => `quiz: ${e}`), ...critic.map((e) => `critic: ${e}`)];
  };

  let body = stored ?? (await askClaude(facts));
  let problems = await review(body);
  for (let attempt = 0; problems.length && attempt < Number(args.rewrites); attempt++) {
    const quizOnly = problems.every((p) => p.startsWith('quiz: '));
    const rewrite = await askClaude(`${facts}\n\nYour previous answer was checked and these problems were found:\n- ${problems.join('\n- ')}\nPrevious answer: ${JSON.stringify(body)}\nRewrite it so every claim matches the facts. Drop any claim you cannot support from the facts.`);
    body = quizOnly ? { ...body, quiz_question: rewrite.quiz_question, quiz_answer: rewrite.quiz_answer } : rewrite;
    problems = await review(body);
  }
  if (problems.length) flagged++;
  const now = new Date().toISOString();
  const checked = criticModel ? now : null;
  if (body === stored) {
    db.prepare('UPDATE explanations SET problems = ?, checked = ?, critic = ? WHERE from_epd = ? AND uci = ?')
      .run(JSON.stringify(problems), checked, criticModel, move.from_epd, move.uci);
    console.log(`${problems.length ? 'FLAG' : ' ok '} ${move.opening} ply ${move.ply} ${move.san}`);
    return;
  }
  rewritten++;
  db.prepare('INSERT OR REPLACE INTO explanations (from_epd, uci, body, model, problems, created, checked, critic) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(move.from_epd, move.uci, JSON.stringify(body), args.model, JSON.stringify(problems), now, checked, criticModel);
  console.log(`${problems.length ? 'FLAG' : stored ? ' fix' : ' ok '} ${move.opening} ply ${move.ply} ${move.san}${problems.length ? ': ' + problems.join(' | ') : ''}`);
}

async function askClaude(prompt: string): Promise<Explanation> {
  const body = await callClaude<Explanation>(args.model, SYSTEM, prompt, SCHEMA);
  for (const key of Object.keys(body) as (keyof Explanation)[]) {
    if (!/[a-z]{3}/i.test(body[key])) body[key] = '';
  }
  return body;
}

async function graded(facts: string, draft: Explanation): Promise<string[]> {
  const says = Object.entries(draft).filter(([, text]) => text).map(([field, text]) => `${field}: ${text}`);
  return (await gradedCheck(facts, says, args['critic-model'])).filter((p) => p.severity === 'wrong').map((p) => `"${p.sentence}": ${p.issue}`);
}

async function criticise(facts: string, draft: Explanation): Promise<string[]> {
  const prompt = `FACTS\n${facts}\n\nDRAFT\n${JSON.stringify(draft, null, 1)}`;
  return (await callClaude<{ errors: string[] }>(args['critic-model'], CRITIC, prompt, CRITIC_SCHEMA)).errors;
}

