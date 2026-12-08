import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { callClaude } from '../src/lib/server/claude.ts';
import { openCourseDb } from '../src/lib/server/course.ts';
import type { MoveRow } from '../src/lib/server/db.ts';
import { sharedEngine } from '../src/lib/server/engine.ts';
import { buildMoveFacts, settleMove } from '../src/lib/server/move-facts.ts';
import { getOpening } from '../src/lib/server/openings.ts';
import { slipFacts } from '../src/lib/server/slips.ts';
import type { Beat } from '../src/lib/types.ts';

const { values: args } = parseArgs({
  options: {
    lessons: { type: 'string', default: '30' },
    slips: { type: 'string', default: '15' },
    model: { type: 'string', default: 'opus' },
    seed: { type: 'string', default: '1' },
    out: { type: 'string', default: 'out/beat-check.json' },
  },
});

const CRITIC = `You are a strict fact-checker for a chess coach's spoken explanations. You get computed facts about one move and what the coach says about it, sentence by sentence.
List every sentence that the facts contradict or do not support: wrong claims about which piece attacks or defends what, about material, about where pieces stand, about lines and diagonals that do not exist, about what a move threatens, or about what usually happens next.
Check each concrete claim by tracing the squares in the piece lists and the lines. Do not comment on style, and do not object to general chess principles stated as principles.
For each problem give the sentence, what is wrong, and how serious it is: "wrong" if a learner would be taught something false about this position, "loose" if it is imprecise or unsupported but not misleading. If everything is sound, return an empty list.`;

const SCHEMA = {
  type: 'object',
  properties: {
    problems: {
      type: 'array',
      items: {
        type: 'object',
        properties: { sentence: { type: 'string' }, issue: { type: 'string' }, severity: { type: 'string', enum: ['wrong', 'loose'] } },
        required: ['sentence', 'issue', 'severity'],
        additionalProperties: false,
      },
    },
  },
  required: ['problems'],
  additionalProperties: false,
};

interface Problem { sentence: string; issue: string; severity: 'wrong' | 'loose' }
const db = openCourseDb();
const pick = `ORDER BY ((rowid * 2654435761 + ${Number(args.seed)} * 40503) % 1000003)`;

const judge = async (facts: string, says: string[]) =>
  (await callClaude<{ problems: Problem[] }>(args.model, CRITIC, `FACTS\n${facts}\n\nWHAT THE COACH SAYS\n${says.map((s, i) => `${i + 1}. ${s}`).join('\n')}`, SCHEMA)).problems;

const lessons = db.prepare(`SELECT m.*, b.body AS beats FROM lesson_beats b JOIN moves m ON m.from_epd = b.from_epd AND m.uci = b.uci
    GROUP BY b.from_epd, b.uci ${pick.replace('rowid', 'b.rowid')} LIMIT ?`).all(Number(args.lessons)) as unknown as (MoveRow & { beats: string })[];
const slips = db.prepare(`SELECT game_id, ply, summary, explanation FROM game_slips WHERE explanation LIKE '{"beats"%' ${pick} LIMIT ?`)
  .all(Number(args.slips)) as unknown as { game_id: string; ply: number; summary: string; explanation: string }[];

const report = await Promise.all([
  ...lessons.map(async (m) => {
    const says = (JSON.parse(m.beats) as Beat[]).map((b) => b.say);
    await settleMove(db, m);
    return { kind: 'lesson', what: `${m.opening} L${m.level} ply ${m.ply} ${m.san} (${m.kind})`, says, problems: await judge(buildMoveFacts(db, getOpening(m.opening), m).facts, says) };
  }),
  ...slips.map(async (s) => {
    const says = (JSON.parse(s.explanation).beats as Beat[]).map((b) => b.say);
    return { kind: 'slip', what: `${s.game_id} ply ${s.ply}`, says, problems: await judge((await slipFacts(db, s.game_id, s.ply, s.summary)).prompt, says) };
  }),
]);
writeFileSync(args.out, JSON.stringify(report, null, 1));
for (const kind of ['lesson', 'slip']) {
  const rows = report.filter((r) => r.kind === kind);
  const sentences = rows.reduce((n, r) => n + r.says.length, 0);
  const count = (severity: string) => rows.reduce((n, r) => n + r.problems.filter((p) => p.severity === severity).length, 0);
  const hit = (severity: string) => rows.filter((r) => r.problems.some((p) => p.severity === severity)).length;
  console.log(`${kind}s: ${rows.length} checked, ${sentences} sentences. Wrong: ${count('wrong')} sentences in ${hit('wrong')} explanations. Loose: ${count('loose')} in ${hit('loose')}.`);
}
sharedEngine().quit();
