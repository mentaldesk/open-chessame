import type { Side } from '#lib/campaign.ts';
import { type AtlasNode, loadAtlas } from '#lib/server/atlas.ts';
import { type GuardianView, type LineView, type Tending, campaignFor, campaignStart, guardiansOf, lineView, nextSteps, plans, suggestedStart, tendingOf } from '#lib/server/campaign.ts';
import { dueCards, getSetting, setSetting } from '#lib/server/progress.ts';
import { appDb } from '#lib/server/tree.ts';

export interface OpeningView {
	id: string;
	name: string;
	trunk: string;
	found: boolean;
	bloom: boolean;
	ready: number;
	/** Has the campaign's next step. */
	next: boolean;
	grown: number;
	lines: number;
	levels: { level: number; lines: number; grown: number; state: 'cleared' | 'open' | 'locked'; guardians: GuardianView[] }[];
	boss?: GuardianView;
	/** Its guardians that are awake and not beaten yet, in the order the campaign fights them. */
	awake: GuardianView[];
	line?: LineView;
	tending?: Tending;
}

export function load({ url }) {
	const db = appDb();
	const asked = url.searchParams.get('side');
	if (asked === 'white' || asked === 'black') setSetting(db, 'campaign:side', asked);
	const side: Side = getSetting(db, 'campaign:side') === 'black' ? 'black' : 'white';
	const start = campaignStart(db, side);
	const atlas = loadAtlas();
	const ready = new Map<string, number>();
	const walk = (n: AtlasNode) => {
		if (n.opening) ready.set(n.opening.id, n.opening.sides.find((s) => s.side === side)?.ready ?? 0);
		n.children.forEach(walk);
	};
	atlas.forEach(walk);

	const due = dueCards(db);
	const c = campaignFor(db, side, atlas, start ?? '', due);
	const { states, route, at, wilting } = c;
	const next = route.at(at);
	const openings: Record<string, OpeningView> = {};
	for (const p of plans()) {
		const s = states.get(p.id)!;
		const first = s.buds[0];
		const guardians = s.found ? guardiansOf(p, side, s) : [];
		openings[p.id] = {
			id: p.id, name: p.name, trunk: p.trunk, found: s.found, bloom: s.bloom, ready: ready.get(p.id) ?? 0,
			next: next?.id === p.id, grown: s.grown.filter(Boolean).length, lines: s.grown.length,
			levels: s.levels.map((l) => ({
				level: l.level, lines: l.lines, grown: l.grown, state: l.cleared ? 'cleared' : l.level === s.unlocked ? 'open' : 'locked',
				guardians: guardians.filter((g) => g.level === l.level),
			})),
			boss: guardians.find((g) => g.level === null),
			awake: guardians.filter((g) => g.state === 'awake'),
			line: first === undefined ? undefined : lineView(db, p, p.sides[side][first], side),
			tending: tendingOf(side, wilting.filter((w) => w.id === p.id), due, p.id),
		};
	}
	const views = Object.values(openings);
	return {
		side, start: start ?? null, atlas, openings,
		suggested: start ? null : suggestedStart(side),
		steps: nextSteps(db, side, start ? c : undefined, due),
		totals: {
			grown: views.reduce((sum, o) => sum + o.grown, 0),
			lines: views.reduce((sum, o) => sum + o.lines, 0),
			found: views.filter((o) => o.found).length,
			cleared: views.reduce((sum, o) => sum + o.levels.filter((l) => l.state === 'cleared').length, 0),
			beaten: [...states.values()].reduce((sum, s) => sum + s.levels.reduce((n, l) => n + l.guardians.filter((g) => g.beaten).length, 0) + (s.boss === 'beaten' ? 1 : 0), 0),
			openings: views.length,
		},
	};
}
