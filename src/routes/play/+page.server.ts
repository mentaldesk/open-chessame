import { LEVELS } from '#lib/levels.ts';
import { coachSettings } from '#lib/server/coach.ts';
import { ensureGamesSchema } from '#lib/server/games.ts';
import { maiaRatings } from '#lib/server/maia.ts';
import { OPENINGS } from '#lib/server/openings.ts';
import { getSetting } from '#lib/server/progress.ts';
import { appDb } from '#lib/server/tree.ts';

export function load() {
	const db = appDb();
	ensureGamesSchema(db);
	const ratings = maiaRatings();
	const levels = LEVELS.filter((l) => ratings.includes(l.rating));
	const saved = Number(getSetting(db, 'play:level'));
	return {
		levels,
		level: levels.some((l) => l.level === saved) ? saved : (levels.find((l) => l.rating === 1100) ?? levels[0])?.level,
		coaching: coachSettings(db).level,
		openings: OPENINGS.map((o) => ({ id: o.id, name: o.name })),
		unfinished: db.prepare("SELECT id, played_at, opp_name, color FROM games WHERE source = 'app' AND result = 'unfinished' ORDER BY played_at DESC LIMIT 5")
			.all() as { id: string; played_at: string; opp_name: string; color: string }[]
	};
}
