import { aiReady } from '#lib/server/ai.ts';
import { pieceSet } from '#lib/server/pieces.ts';
import { narratorVoice, speechAvailable } from '#lib/server/speech.ts';
import { appDb } from '#lib/server/tree.ts';

export function load({ depends, url }) {
	depends('app:due');
	// Reading the path reruns this on every navigation, so cards that fall due while the app is open are counted.
	void url.pathname;
	const due = appDb().prepare('SELECT COUNT(*) AS n FROM mastery WHERE due IS NOT NULL AND due <= ?')
		.get(new Date().toISOString()) as { n: number };
	return { due: due.n, speech: speechAvailable(), voice: narratorVoice(appDb()), pieces: pieceSet(appDb()), ai: aiReady(appDb()) };
}
