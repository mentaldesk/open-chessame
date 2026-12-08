import { error } from '@sveltejs/kit';
import { campaignPlace } from '#lib/server/campaign.ts';
import { OPENINGS } from '#lib/server/openings.ts';
import { setSetting } from '#lib/server/progress.ts';
import { appDb, loadTree } from '#lib/server/tree.ts';

export function load({ params, url }) {
	if (!OPENINGS.some((o) => o.id === params.opening)) error(404, 'Unknown opening');
	const side = url.searchParams.get('side');
	if (side === 'white' || side === 'black') setSetting(appDb(), `side:${params.opening}`, side);
	const tree = loadTree(params.opening);
	const line = url.searchParams.get('line');
	const campaign = url.searchParams.has('campaign') ? (campaignPlace(appDb(), params.opening, tree.side, { line }) ?? null) : null;
	return { tree, at: url.searchParams.get('at'), line, campaign };
}
