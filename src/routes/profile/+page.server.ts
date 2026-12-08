import { aiSetup } from '#lib/server/ai.ts';
import { usesClaudeCli } from '#lib/server/claude.ts';
import { coachSettings } from '#lib/server/coach.ts';
import { accounts } from '#lib/server/sync.ts';
import { appDb } from '#lib/server/tree.ts';

export function load() {
	return { accounts: accounts(appDb()), coaching: coachSettings(appDb()), aiSetup: aiSetup(appDb()), claudeCli: usesClaudeCli() };
}
