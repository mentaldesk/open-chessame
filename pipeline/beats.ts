import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { BEATS_SCHEMA, type RawBeat, resolveBeats } from '../src/lib/server/beats.ts';
import { lineToSan } from '../src/lib/server/chess.ts';
import { callClaude } from '../src/lib/server/claude.ts';
import { openCourseDb, saveCourse } from '../src/lib/server/course.ts';
import type { MoveRow } from '../src/lib/server/db.ts';
import { WORDING_RULES, aheadOfBoard, checkedBeats } from '../src/lib/server/beat-critic.ts';
import { ensureLessonSchema, lessonBeats, lessonBoard, lessonLines } from '../src/lib/server/lessons.ts';
import { sharedEngine } from '../src/lib/server/engine.ts';
import { buildMoveFacts, settleMove } from '../src/lib/server/move-facts.ts';
import { getOpening } from '../src/lib/server/openings.ts';

const { values: args } = parseArgs({
  options: {
    opening: { type: 'string' },
    model: { type: 'string', default: 'sonnet' },
    'max-level': { type: 'string', default: '2' },
    limit: { type: 'string', default: '99999' },
    concurrency: { type: 'string', default: '8' },
    force: { type: 'boolean', default: false },
    'no-check': { type: 'boolean', default: false },
    recheck: { type: 'boolean', default: false },
    moves: { type: 'string' },
  },
});

const SYSTEM = `You are a chess coach teaching one move of an opening to a club player, out loud, beside a demonstration board.
You get facts computed by an engine and a games database, a written explanation of the move that has already been fact-checked, and one or two lines of moves.
- Line "played": the move being taught, then the engine's continuation.
- Line "better": only for a mistake or blunder, the move that should have been played.

Turn the written explanation into three to six beats. Each beat is one short spoken sentence (two at most) and what the board shows while you say it:
- say: plain spoken English. Say only things the written explanation or the facts support. Name a move in notation only if it is in one of the lines. No evaluation numbers, no percentages.
- line: which line the board is on for this beat.
- upto: the last move of that line that has been played on the board when you say this, written exactly as it appears in the line. The first beat normally has the move being taught as its upto.
- arrows: things to point at in the position shown, each as a from-square and to-square such as "c4f7". Use them for an attack, a defence, a threat, or a square a piece is heading for. Only pieces that are on the board in that position.
- squares: squares to highlight, such as the centre squares being fought over or a weak point. Usually one or two, often none.

For a sound move cover: what the move does, what it gives up if anything, and how the other side usually answers (step the board to that reply if it is in the line).
For a mistake or blunder cover: why it is tempting, how it is punished (step the board through the moves as you name them), and what should have been played (switch to line "better").
Keep the whole thing under 80 words.

${WORDING_RULES}`;

const db = openCourseDb();
ensureLessonSchema(db);
const picked = db.prepare(`SELECT m.*, b.problems IS NOT NULL AS checked FROM moves m
    JOIN explanations e ON e.from_epd = m.from_epd AND e.uci = m.uci
    LEFT JOIN lesson_beats b ON b.from_epd = m.from_epd AND b.uci = m.uci
    WHERE m.kind <> 'punish' AND m.level <= ? AND (? IS NULL OR m.opening = ?) AND (b.uci IS NULL OR ? OR (? AND (b.problems IS NULL OR ?)))
    GROUP BY m.from_epd, m.uci ORDER BY MIN(m.level), m.ply`)
  .all(Number(args['max-level']), args.opening ?? null, args.opening ?? null, args.force ? 1 : 0, args['no-check'] ? 0 : 1, args.recheck ? 1 : 0) as unknown as (MoveRow & { checked: number })[];
const offBoard = (move: MoveRow) => aheadOfBoard(lessonBoard(db, move), lessonBeats(db, move.from_epd, move.uci)!).length > 0;
const only = args.moves ? new Set(readFileSync(args.moves, 'utf8').trim().split('\n')) : undefined;
const todo = picked
  .filter((m) => !only || only.has(`${m.from_epd}\t${m.uci}`))
  .filter((m) => args.force || !m.checked || offBoard(m)).slice(0, Number(args.limit));

console.log(`Writing or checking beats for ${todo.length} moves with ${args.model}`);
let failed = 0;
let flagged = 0;
let rewritten = 0;
const queue = [...todo];
await Promise.all(Array.from({ length: Number(args.concurrency) }, async () => {
  for (let move = queue.shift(); move; move = queue.shift()) {
    try {
      await write(move);
    } catch (error) {
      failed++;
      console.error(`${move.opening} ${move.san} (ply ${move.ply}) failed: ${error}`);
    }
  }
}));
console.log(`Done. ${todo.length - failed} done, ${rewritten} rewritten, ${flagged} still flagged, ${failed} failed.`);
saveCourse(db);
sharedEngine().quit();

async function write(move: MoveRow) {
  await settleMove(db, move);
  const { facts } = buildMoveFacts(db, getOpening(move.opening), move);
  const stored = args.force ? null : lessonBeats(db, move.from_epd, move.uci);
  const { before, lines } = stored ? lessonBoard(db, move) : lessonLines(db, move);
  const written = db.prepare('SELECT body FROM explanations WHERE from_epd = ? AND uci = ?').get(move.from_epd, move.uci) as { body: string };
  const { quiz_question: _q, quiz_answer: _a, ...explanation } = JSON.parse(written.body);
  const prompt = [
    facts,
    `THE WRITTEN EXPLANATION (already checked):\n${JSON.stringify(explanation)}`,
    `LINE "played": ${lineToSan(before, lines.played)}`,
    lines.better.length ? `LINE "better": ${lineToSan(before, lines.better)}` : 'There is no line "better" for this move; keep every beat on line "played".',
  ].join('\n\n');
  const ask = async (feedback = '') => (await callClaude<{ beats: RawBeat[] }>(args.model, SYSTEM, feedback ? `${prompt}\n\n${feedback}` : prompt, BEATS_SCHEMA)).beats;
  const resolve = (raw: RawBeat[]) => resolveBeats(before, lines, raw.map((b) => (lines.better.length ? b : { ...b, line: 'played' as const })), before.turn);
  const first = stored ?? resolve(await ask());
  if (!first.length) throw new Error('no beats came back');
  const { beats, problems } = args['no-check'] ? { beats: first, problems: null } : await checkedBeats(prompt, { before, lines }, first, ask, resolve);
  if (beats !== first) rewritten++;
  if (problems?.length) flagged++;
  db.prepare('INSERT OR REPLACE INTO lesson_beats (from_epd, uci, body, model, created, problems, lines) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(move.from_epd, move.uci, JSON.stringify(beats), args.model, new Date().toISOString(), problems ? JSON.stringify(problems) : null, JSON.stringify(lines));
  console.log(`${problems?.length ? 'FLAG' : beats !== first ? ' fix' : ' ok '} ${move.opening} L${move.level} ply ${move.ply} ${move.san}`);
}
