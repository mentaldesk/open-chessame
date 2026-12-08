import { json } from '@sveltejs/kit';
import { parseSquare } from '#lib/squares.ts';
import { boardView, fen, fromFen, moveFromUci, play } from '#lib/server/chess.ts';
import { sharedEngine } from '#lib/server/engine.ts';
import { maiaMove, maiaRatings } from '#lib/server/maia.ts';
import { setSetting } from '#lib/server/progress.ts';
import { appDb } from '#lib/server/tree.ts';

/** With `uci`, plays the learner's move; without it, plays Maia's reply. */
export async function POST({ request }) {
	const body = await request.json();
	const before = fromFen(body.fen);
	let uci: string = body.uci;
	if (uci) {
		if (uci.length === 4 && /[18]$/.test(uci) && before.board.pawn.has(parseSquare(uci.slice(0, 2))!)) uci += 'q';
	} else {
		const rating = Number(body.rating);
		if (!maiaRatings().includes(rating as never)) return json({ error: 'Maia is not installed' }, { status: 503 });
		setSetting(appDb(), 'maia:rating', String(rating));
		uci = await maiaMove(rating, body.fen);
	}
	const played = play(before, moveFromUci(before, uci));
	const after = played.after;
	const over = !after.isEnd() ? null : after.isCheckmate() ? `Checkmate. ${after.turn === 'white' ? 'Black' : 'White'} wins.` : after.isStalemate() ? 'Stalemate. A draw.' : 'A draw by insufficient material.';
	const cp = over ? null : (await sharedEngine().analyse(fen(after), 12))[0]?.cp ?? null;
	return json({ uci: played.uci, san: played.san, position: boardView(after), cp, over });
}
