import { openCourseDb } from '../src/lib/server/course.ts';
import { analyseGames } from '../src/lib/server/games.ts';
import { reviewAll } from '../src/lib/server/play.ts';
import { sharedEngine } from '../src/lib/server/engine.ts';
import { explainAll } from '../src/lib/server/slips.ts';
import { ensureProgressSchema } from '../src/lib/server/progress.ts';
import { importGames } from '../src/lib/server/sync.ts';

const db = openCourseDb();
ensureProgressSchema(db);
const { imported, errors } = await importGames(db);
if (!imported.length && !errors.length) console.log('No usernames saved: add your Lichess or Chess.com username on the Profile page');
for (const i of imported) console.log(`${i.site}: ${i.added} new games for ${i.user}`);
for (const e of errors) console.error(e);
const analysed = await analyseGames(db);
console.log(`${await reviewAll(db)} games scored move by move`);
console.log(`${analysed.inCourse} of ${analysed.games} games reached an opening in the course`);
console.log(`${await explainAll(db, { log: console.error })} of your mistakes and blunders explained`);
sharedEngine().quit();
