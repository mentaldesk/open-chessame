import { gamesReport } from '#lib/server/games.ts';
import { played } from '#lib/server/played.ts';
import { listGames } from '#lib/server/play.ts';
import { profile } from '#lib/server/profile.ts';
import { accounts, syncDue } from '#lib/server/sync.ts';
import { appDb } from '#lib/server/tree.ts';

export function load() {
	return { report: gamesReport(appDb()), games: listGames(appDb()), played: played(appDb()).trees, profile: profile(appDb()), accounts: accounts(appDb()).filter((a) => a.user), syncDue: syncDue(appDb()) };
}
