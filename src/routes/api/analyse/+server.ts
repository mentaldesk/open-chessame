import { json } from '@sveltejs/kit';
import { parseSquare } from '#lib/squares.ts';
import { boardView, fen, fromFen, lineSteps, lineToSan, moveFromUci, play } from '#lib/server/chess.ts';
import { sharedEngine } from '#lib/server/engine.ts';
import { attempt, explainSlip } from '#lib/server/slips.ts';
import { appDb } from '#lib/server/tree.ts';

const DEPTH = 16;
const PLIES = 8;

export async function POST({ request }) {
	const body = await request.json();
	try {
		if (body.action === 'explain') return json(await explainSlip(appDb(), body.game, body.ply));
		if (body.action === 'attempt') return json(await attempt(appDb(), body.game, body.ply, body.uci));
		let pos = fromFen(body.fen);
		const engine = sharedEngine();

		let moved: { san: string; uci: string } | null = null;
		if (body.uci) {
			let uci: string = body.uci;
			if (uci.length === 4 && /[18]$/.test(uci) && pos.board.pawn.has(parseSquare(uci.slice(0, 2))!)) uci += 'q';
			const played = play(pos, moveFromUci(pos, uci));
			moved = { san: played.san, uci: played.uci };
			pos = played.after;
		}
		const here = fen(pos);
		const describe = (l: { cp: number; pv: string[] }) => ({ san: lineToSan(pos, l.pv.slice(0, 1)), cp: l.cp, moves: lineSteps(pos, l.pv.slice(0, PLIES)) });
		const lines = pos.isEnd() ? [] : (await engine.analyse(here, DEPTH, undefined, 3)).map(describe);
		const compare = body.compare && !body.uci ? describe((await engine.analyse(here, DEPTH, [body.compare]))[0]) : null;
		return json({ position: boardView(pos), moved, lines, compare });
	} catch (error) {
		return json({ error: (error as Error).message }, { status: 400 });
	}
}
