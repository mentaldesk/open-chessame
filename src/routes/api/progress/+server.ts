import { json } from '@sveltejs/kit';
import { bump, markSeen, recordReview, setSetting } from '#lib/server/progress.ts';
import { logSpar } from '#lib/server/spar.ts';
import { syncer } from '#lib/server/syncer.ts';
import { appDb } from '#lib/server/tree.ts';

export async function POST({ request }) {
	const body = await request.json();
	const db = appDb();
	if (body.action === 'seen') markSeen(db, body.keys);
	else if (body.action === 'review') return json({ due: recordReview(db, body.key, body.rating, body.mode ?? 'review') });
	else if (body.action === 'spar') for (const key of body.keys) bump(db, key, 'sparred');
	else if (body.action === 'spar-game') {
		logSpar(db, body.game);
		void syncer.sync();
	}
	else if (body.action === 'side') setSetting(db, `side:${body.opening}`, body.side);
	else return json({ error: 'Unknown action' }, { status: 400 });
	return json({ ok: true });
}
