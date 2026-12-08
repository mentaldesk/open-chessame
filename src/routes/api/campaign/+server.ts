import { json } from '@sveltejs/kit';
import { atlasShape } from '#lib/server/atlas.ts';
import { campaignFor, campaignStart, fightFor, nextSteps, plans, startKey } from '#lib/server/campaign.ts';
import { recordGuardianWin } from '#lib/server/guardians.ts';
import { dueCards, setSetting } from '#lib/server/progress.ts';
import { appDb } from '#lib/server/tree.ts';

export function GET({ url }) {
	const side = url.searchParams.get('side') === 'black' ? 'black' : 'white';
	const db = appDb();
	const start = campaignStart(db, side);
	const due = dueCards(db);
	return json(nextSteps(db, side, start ? campaignFor(db, side, atlasShape(), start, due) : undefined, due).now);
}

export async function POST({ request }) {
	const body = await request.json();
	if (!['white', 'black'].includes(body.side)) return json({ error: 'Unknown side' }, { status: 400 });
	if (body.action === 'start' && plans().some((p) => p.id === body.opening)) {
		setSetting(appDb(), startKey(body.side), body.opening);
		return json({ ok: true });
	}
	if (body.action === 'guardian') {
		const fight = fightFor(appDb(), body.opening, body.side, body.guardian);
		if (fight?.state !== 'awake') return json({ error: 'That guardian is not awake' }, { status: 400 });
		recordGuardianWin(appDb(), body.opening, body.side, body.guardian);
		return json({ ok: true });
	}
	return json({ error: 'Unknown action' }, { status: 400 });
}
