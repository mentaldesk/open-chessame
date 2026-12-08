import { error } from '@sveltejs/kit';
import { coachSettings } from '#lib/server/coach.ts';
import { gameState } from '#lib/server/play.ts';
import { appDb } from '#lib/server/tree.ts';

export function load({ params }) {
	let game;
	try {
		game = gameState(appDb(), params.id);
	} catch {
		error(404, 'Unknown game');
	}
	return { game, offerAfter: coachSettings(appDb()).offerAfter };
}
