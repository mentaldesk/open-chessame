import { aiReady } from '#lib/server/ai.ts';
import { drills } from '#lib/server/slips.ts';
import { themeOf, unexplained } from '#lib/themes.ts';
import { appDb } from '#lib/server/tree.ts';

export async function load({ url }) {
	const theme = url.searchParams.get('theme');
	const pending = unexplained(aiReady(appDb()));
	const all = (await drills(appDb())).filter((d) => !theme || (d.theme ?? pending.id) === theme);
	const first = all.findIndex((d) => d.game === url.searchParams.get('game') && d.ply === Number(url.searchParams.get('ply')));
	return { drills: all, first: Math.max(0, first), theme: !theme ? null : theme === pending.id ? pending : themeOf(theme) };
}
