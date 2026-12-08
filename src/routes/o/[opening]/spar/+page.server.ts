import { error } from '@sveltejs/kit';
import { campaignPlace, fightFor } from '#lib/server/campaign.ts';
import { coachSettings, sparCoaching } from '#lib/server/coach.ts';
import { maiaRatings } from '#lib/server/maia.ts';
import { OPENINGS } from '#lib/server/openings.ts';
import { getSetting, setSetting } from '#lib/server/progress.ts';
import { sparStats } from '#lib/server/spar.ts';
import { appDb, loadTree } from '#lib/server/tree.ts';

export function load({ params, url }) {
	if (!OPENINGS.some((o) => o.id === params.opening)) error(404, 'Unknown opening');
	const side = url.searchParams.get('side');
	if (side === 'white' || side === 'black') setSetting(appDb(), `side:${params.opening}`, side);
	const ratings = maiaRatings();
	const saved = Number(getSetting(appDb(), 'maia:rating'));
	const tree = loadTree(params.opening);
	const guardian = url.searchParams.get('guardian');
	const fight = guardian ? (fightFor(appDb(), params.opening, tree.side, guardian) ?? null) : null;
	return {
		tree,
		at: url.searchParams.get('at'),
		fight,
		campaign: fight && url.searchParams.has('campaign') ? (campaignPlace(appDb(), params.opening, tree.side, { level: fight.boss ? null : fight.level }) ?? null) : null,
		stats: sparStats(appDb(), params.opening, tree.side),
		maia: { ratings, rating: ratings.includes(saved as never) ? saved : ratings.includes(1500) ? 1500 : ratings[0] },
		coaching: { level: sparCoaching(appDb()), offerAfter: coachSettings(appDb()).offerAfter }
	};
}
