import { aiSetup } from '#lib/server/ai.ts';
import { usesClaudeCli } from '#lib/server/claude.ts';
import { coachSettings } from '#lib/server/coach.ts';
import { accounts } from '#lib/server/sync.ts';
import { syncer } from '#lib/server/syncer.ts';
import { appDb } from '#lib/server/tree.ts';

export function load() {
	const sync = syncer.status();
	const devices = sync.lichess ? syncer.me().then((me) => me.devices, (error) => (error as Error).message) : undefined;
	return { accounts: accounts(appDb()), coaching: coachSettings(appDb()), aiSetup: aiSetup(appDb()), claudeCli: usesClaudeCli(), sync, devices };
}
