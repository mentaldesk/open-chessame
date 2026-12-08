import { error } from '@sveltejs/kit';
import { helpTaken } from '#lib/server/coach.ts';
import { gameInfo, reviewGame, reviewPositions } from '#lib/server/play.ts';
import { gameSlips } from '#lib/server/slips.ts';
import { appDb } from '#lib/server/tree.ts';

export async function load({ params, url }) {
	const db = appDb();
	let game;
	try {
		game = gameInfo(db, params.id);
	} catch {
		error(404, 'Unknown game');
	}
	return {
		game, moves: await reviewGame(db, params.id), positions: reviewPositions(db, game.sans),
		slips: await gameSlips(db, params.id), at: Number(url.searchParams.get('at')) || 0, help: helpTaken(db, params.id),
	};
}
