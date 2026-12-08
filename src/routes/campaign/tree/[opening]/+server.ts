import { error, json } from '@sveltejs/kit';
import type { Side } from '#lib/campaign.ts';
import { atlasShape } from '#lib/server/atlas.ts';
import { campaignFor, campaignStart, plans, worldTree } from '#lib/server/campaign.ts';
import { dueCards } from '#lib/server/progress.ts';
import { appDb } from '#lib/server/tree.ts';

export function GET({ params, url }) {
	const plan = plans().find((p) => p.id === params.opening);
	if (!plan) error(404, 'Unknown opening');
	const side: Side = url.searchParams.get('side') === 'black' ? 'black' : 'white';
	const db = appDb();
	const due = dueCards(db);
	const { states, route, at } = campaignFor(db, side, atlasShape(), campaignStart(db, side) ?? '', due);
	const step = route[at];
	const next = step?.id === plan.id && 'line' in step ? [step.line] : [];
	return json(worldTree(plan, side, states.get(plan.id)!, next, due));
}
