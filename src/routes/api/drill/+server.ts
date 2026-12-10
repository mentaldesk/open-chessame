import { json } from '@sveltejs/kit';
import { finishDrill, gradePunishment, logReach, recordAnswer } from '#lib/server/drills.ts';
import { syncer } from '#lib/server/syncer.ts';
import { appDb } from '#lib/server/tree.ts';
import { whyOptions } from '#lib/server/why-options.ts';

export async function POST({ request }) {
	const body = await request.json();
	const db = appDb();
	try {
		if (body.action === 'why') return json({ wrong: (await whyOptions(db, body.opening, body.from, body.uci)) ?? null });
		if (body.action === 'punish') return json(await gradePunishment(body.fen, body.uci, body.expected));
		if (body.action === 'finish') {
			const passed = finishDrill(db, body.finished);
			void syncer.sync();
			return json({ passed });
		}
		if (body.action === 'answer') recordAnswer(db, body.answer);
		else if (body.action === 'reach') {
			logReach(db, body.opening, body.line, body.reached);
			void syncer.sync();
		} else return json({ error: 'Unknown action' }, { status: 400 });
		return json({ ok: true });
	} catch (error) {
		return json({ error: (error as Error).message }, { status: 500 });
	}
}
