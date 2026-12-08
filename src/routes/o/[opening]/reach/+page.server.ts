import { error } from '@sveltejs/kit';
import { bestReaches } from '#lib/server/drills.ts';
import { OPENINGS, openingStarts } from '#lib/server/openings.ts';
import { appDb, loadTree } from '#lib/server/tree.ts';

export function load({ params, url }) {
	if (!OPENINGS.some((o) => o.id === params.opening)) error(404, 'Unknown opening');
	const tree = loadTree(params.opening);
	const at = url.searchParams.get('at') ?? '';
	if (!tree.positions[at]) error(404, 'That position is not in this course');
	const starts = Object.fromEntries([...openingStarts()].map(([key, o]) => [key, o.name]));
	return { tree, at, starts, best: bestReaches(appDb(), params.opening)[at] ?? null };
}
