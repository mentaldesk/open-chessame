import { loadAtlas } from '#lib/server/atlas.ts';
import { sparTallies } from '#lib/server/spar.ts';
import { appDb } from '#lib/server/tree.ts';

export function load() {
	return { atlas: loadAtlas(), spar: sparTallies(appDb()) };
}
