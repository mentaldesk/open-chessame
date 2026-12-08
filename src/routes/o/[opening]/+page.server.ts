import { error } from '@sveltejs/kit';
import { aiReady } from '#lib/server/ai.ts';
import { bestReaches, lastDrills, linePasses } from '#lib/server/drills.ts';
import { OPENINGS } from '#lib/server/openings.ts';
import { appDb, loadTree } from '#lib/server/tree.ts';
import { cachedWhyKeys } from '#lib/server/why-options.ts';

export function load({ params, url }) {
	if (!OPENINGS.some((o) => o.id === params.opening)) error(404, 'Unknown opening');
	const tree = loadTree(params.opening);
	return {
		tree, at: url.searchParams.get('at'), drills: lastDrills(appDb(), params.opening), reaches: bestReaches(appDb(), params.opening),
		passes: linePasses(appDb(), params.opening, tree.side), answerable: aiReady(appDb()) ? null : cachedWhyKeys(appDb()),
	};
}
