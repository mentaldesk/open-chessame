import { json } from '@sveltejs/kit';
import { fromFen } from '#lib/server/chess.ts';
import { sharedEngine } from '#lib/server/engine.ts';

/** The engine's evaluation of a position, with its best line in UCI. */
export async function POST({ request }) {
	const { fen } = await request.json();
	try {
		const pos = fromFen(fen);
		if (pos.isEnd()) return json({ cp: pos.isCheckmate() ? (pos.turn === 'white' ? -10000 : 10000) : 0, pv: [] });
		const [best] = await sharedEngine().analyse(fen, 16);
		return json({ cp: best.cp, pv: best.pv.slice(0, 8) });
	} catch (error) {
		return json({ error: (error as Error).message }, { status: 400 });
	}
}
