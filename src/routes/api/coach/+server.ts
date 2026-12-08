import { json } from '@sveltejs/kit';
import { coachLevel } from '#lib/coaching.ts';
import { coachNote, judge, look, soundAdvice } from '#lib/server/coach.ts';
import { setSetting } from '#lib/server/progress.ts';
import { appDb } from '#lib/server/tree.ts';

export async function POST({ request }) {
	const { action, fen, before, rating, uci, player, level, course } = await request.json();
	const options = { before: before ?? undefined, rating: Number(rating) || undefined, uci: uci ?? undefined, course: course ?? undefined };
	try {
		if (action === 'look') return json(await look(appDb(), fen, options));
		if (action === 'note') return json(await coachNote(appDb(), fen, options));
		if (action === 'spar-level') {
			setSetting(appDb(), 'coach:spar_level', String(coachLevel(level)));
			return json({ ok: true });
		}
		if (action === 'advice') return json(await soundAdvice(appDb(), fen));
		if (action === 'judge') return json(await judge(appDb(), fen, uci, player === 'black' ? 'black' : 'white'));
		return json({ error: 'Unknown action' }, { status: 400 });
	} catch (error) {
		return json({ error: (error as Error).message }, { status: 400 });
	}
}
