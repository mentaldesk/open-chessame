import type { Side } from '#lib/campaign.ts';
import { campaignPlace, tending } from '#lib/server/campaign.ts';
import { OPENINGS } from '#lib/server/openings.ts';
import { appDb, loadTree } from '#lib/server/tree.ts';
import type { Tree } from '#lib/types.ts';

export function load({ url }) {
	const opening = url.searchParams.get('opening');
	const all = url.searchParams.has('all');
	const asked = url.searchParams.get('tend');
	const tend: Side | null = asked === 'white' || asked === 'black' ? asked : null;
	const rows = tend ? [] : appDb().prepare(`SELECT m.opening, p.from_epd, p.uci FROM mastery p
		JOIN moves m ON m.from_epd = p.from_epd AND m.uci = p.uci
		WHERE p.card IS NOT NULL AND (? OR p.due <= ?) AND (? IS NULL OR m.opening = ?) GROUP BY p.from_epd, p.uci ORDER BY p.due LIMIT 40`)
		.all(all ? 1 : 0, new Date().toISOString(), opening, opening) as { opening: string; from_epd: string; uci: string }[];
	const cards = tend ? tending(appDb(), tend, opening, url.searchParams.get('line')).slice(0, 40) : rows.map((r) => ({ opening: r.opening, from: r.from_epd, uci: r.uci }));
	const trees: Record<string, Tree> = {};
	for (const o of OPENINGS) if (cards.some((c) => c.opening === o.id)) trees[o.id] = loadTree(o.id);
	const place = tend && opening ? (campaignPlace(appDb(), opening, tend, { level: null }) ?? null) : null;
	return { cards, trees, all, opening, tend, place };
}
