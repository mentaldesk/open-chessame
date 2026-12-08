import { json, text } from '@sveltejs/kit';
import { analyseGames } from '#lib/server/games.ts';
import { reviewAll } from '#lib/server/play.ts';
import { explainAhead } from '#lib/server/slips.ts';
import { importGames } from '#lib/server/sync.ts';
import { appDb } from '#lib/server/tree.ts';

let running: ReturnType<typeof sync> | undefined;

async function sync() {
	const db = appDb();
	const imported = await importGames(db);
	const analysed = await analyseGames(db);
	await reviewAll(db);
	explainAhead(db);
	return { ...imported, ...analysed };
}

export async function POST() {
	running ??= sync().finally(() => (running = undefined));
	try {
		return json(await running);
	} catch (error) {
		return text((error as Error).message, { status: 500 });
	}
}
