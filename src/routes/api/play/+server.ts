import { json } from '@sveltejs/kit';
import { isHelp } from '#lib/coaching.ts';
import { type GameState, maiaReply, newGame, playMove, resign, setCoaching, takeBack, tookHelp } from '#lib/server/play.ts';
import { setSetting } from '#lib/server/progress.ts';
import { syncer } from '#lib/server/syncer.ts';
import { appDb } from '#lib/server/tree.ts';

function ended(state: GameState) {
	if (state.result !== 'unfinished') void syncer.sync();
	return state;
}

export async function POST({ request }) {
	const body = await request.json();
	const db = appDb();
	try {
		if (body.action === 'new') {
			setSetting(db, 'play:level', String(body.level));
			return json(newGame(db, body));
		}
		if (body.action === 'move') return json(ended(playMove(db, body.id, body.uci)));
		if (body.action === 'reply') return json(ended(await maiaReply(db, body.id)));
		if (body.action === 'resign') return json(ended(resign(db, body.id)));
		if (body.action === 'takeback') return json(takeBack(db, body.id));
		if (body.action === 'coaching') return json(setCoaching(db, body.id, body.level));
		if (body.action === 'help' && isHelp(body.help)) {
			tookHelp(db, body.id, body.help);
			return json({ ok: true });
		}
		return json({ error: 'Unknown action' }, { status: 400 });
	} catch (error) {
		return json({ error: (error as Error).message }, { status: 400 });
	}
}
