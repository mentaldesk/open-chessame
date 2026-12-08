import { parseArgs } from 'node:util';
import { openCourseDb, saveCourse } from '../src/lib/server/course.ts';
import type { MoveRow } from '../src/lib/server/db.ts';
import { sharedEngine } from '../src/lib/server/engine.ts';
import { ensureWhySchema, writeWhy } from '../src/lib/server/why-options.ts';

const { values: args } = parseArgs({
  options: {
    opening: { type: 'string', default: 'italian' },
    model: { type: 'string', default: 'opus' },
    'critic-model': { type: 'string', default: 'sonnet' },
    'max-level': { type: 'string', default: '99' },
    rewrites: { type: 'string', default: '2' },
    limit: { type: 'string', default: '9999' },
    concurrency: { type: 'string', default: '4' },
    force: { type: 'boolean', default: false },
  },
});

const db = openCourseDb();
ensureWhySchema(db);
const every = args.opening === 'all';
const todo = (db.prepare(`SELECT m.* FROM moves m
    JOIN explanations e ON e.from_epd = m.from_epd AND e.uci = m.uci AND e.problems = '[]'
    LEFT JOIN why_options w ON w.from_epd = m.from_epd AND w.uci = m.uci
    WHERE (? OR m.opening = ?) AND m.kind IN ('trunk', 'main', 'variant') AND m.level <= ? AND (? OR w.uci IS NULL)
    GROUP BY m.from_epd, m.uci ORDER BY m.level, m.ply LIMIT ?`)
  .all(every ? 1 : 0, args.opening, Number(args['max-level']), args.force ? 1 : 0, Number(args.limit)) as unknown as MoveRow[]);

console.log(`Writing wrong answers for ${todo.length} why-questions with ${args.model}`);
let short = 0;
const queue = [...todo];
await Promise.all(Array.from({ length: Number(args.concurrency) }, async () => {
  for (let move = queue.shift(); move; move = queue.shift()) {
    try {
      const { wrong, problems } = await writeWhy(db, move, args.model, args['critic-model'], Number(args.rewrites));
      if (wrong.length < 2) short++;
      console.log(`${wrong.length < 2 ? 'SHORT' : wrong.length < 3 ? ' two ' : ' ok  '} ${move.opening} ply ${move.ply} ${move.san}${problems.length ? ': ' + problems.join(' | ') : ''}`);
    } catch (error) {
      console.error(`${move.san} (ply ${move.ply}) failed: ${error}`);
    }
  }
}));
console.log(`Done. ${short} of ${todo.length} have fewer than two usable wrong answers and are left out of drills.`);
saveCourse(db);
sharedEngine().quit();
