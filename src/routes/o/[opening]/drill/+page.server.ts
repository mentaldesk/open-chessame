import { error } from '@sveltejs/kit';
import { drillSteps } from '#lib/drill.ts';
import { endOf, lineFrom, stepsTo } from '#lib/line.ts';
import { campaignPlace } from '#lib/server/campaign.ts';
import { OPENINGS } from '#lib/server/openings.ts';
import { setSetting } from '#lib/server/progress.ts';
import { appDb, loadTree } from '#lib/server/tree.ts';
import { cachedWhy } from '#lib/server/why-options.ts';

export function load({ params, url }) {
	if (!OPENINGS.some((o) => o.id === params.opening)) error(404, 'Unknown opening');
	const side = url.searchParams.get('side');
	if (side === 'white' || side === 'black') setSetting(appDb(), `side:${params.opening}`, side);
	const tree = loadTree(params.opening);
	const line = lineFrom(tree, url.searchParams.get('line'));
	const at = line ? endOf(tree, line) : (url.searchParams.get('at') ?? '');
	if (!tree.positions[at]) error(404, 'That position is not in this course');
	const steps = line ?? stepsTo(tree, at);
	const why: Record<string, string[]> = {};
	for (const s of drillSteps(tree, steps)) {
		const wrong = cachedWhy(appDb(), s.from, s.move.uci);
		if (wrong) why[s.from + s.move.uci] = wrong;
	}
	const path = steps.map((s) => s.move.uci);
	const campaign = url.searchParams.has('campaign') ? (campaignPlace(appDb(), params.opening, tree.side, { line: path.join(',') }) ?? null) : null;
	return { tree, at, path, why, campaign };
}
