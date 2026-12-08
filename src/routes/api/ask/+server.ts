import { json } from '@sveltejs/kit';
import { fen, fromFen, legalSans, lineToSan, moveFromSan, moveFromUci, play } from '#lib/server/chess.ts';
import { callClaude } from '#lib/server/claude.ts';
import type { MoveRow, PositionRow } from '#lib/server/db.ts';
import { sharedEngine } from '#lib/server/engine.ts';
import { buildMoveFacts, settleMove } from '#lib/server/move-facts.ts';
import { getOpening } from '#lib/server/openings.ts';
import { appDb } from '#lib/server/tree.ts';

const SYSTEM = `You are a chess coach answering a club player's question about a position in an opening course.
You get computed facts about the last move played, the course's explanation, and engine analysis of any moves the student asked about.
Answer the question directly in plain language, in at most five sentences. Use only the facts and engine lines supplied.
Only name a move in notation if it appears in what you were given. If the facts do not cover what was asked, say so instead of guessing.`;

export async function POST({ request }) {
	const { opening, from, uci, question } = await request.json();
	const db = appDb();
	const move = db.prepare('SELECT * FROM moves WHERE opening = ? AND from_epd = ? AND uci = ?').get(opening, from, uci) as unknown as MoveRow | undefined;
	if (!move) return json({ error: 'Unknown move' }, { status: 404 });
	const before = db.prepare('SELECT * FROM positions WHERE opening = ? AND epd = ?').get(opening, from) as unknown as PositionRow;
	const position = play(fromFen(before.fen), moveFromUci(fromFen(before.fen), uci)).after;
	const explanation = db.prepare('SELECT body FROM explanations WHERE from_epd = ? AND uci = ?').get(from, uci) as { body: string } | undefined;

	const legal = new Set(legalSans(position).map((s) => s.replace(/[+#]/g, '')));
	const asked = [...new Set([...String(question).matchAll(/\b(?:O-O-O|O-O|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8])/g)].map((m) => m[0]))]
		.filter((san) => legal.has(san)).slice(0, 3);
	const analysis: string[] = [];
	if (asked.length) {
		const ucis = asked.map((san) => play(position, moveFromSan(position, san)).uci);
		for (const line of await sharedEngine().analyse(fen(position), 16, ucis)) {
			analysis.push(`${lineToSan(position, line.pv.slice(0, 8))} — engine evaluation ${(line.cp / 100).toFixed(2)} (+ favours White)`);
		}
	}

	await settleMove(db, move);
	const prompt = [
		`FACTS ABOUT THE LAST MOVE\n${buildMoveFacts(db, getOpening(opening), move).facts}`,
		explanation ? `COURSE EXPLANATION\n${explanation.body}` : '',
		analysis.length ? `ENGINE ANALYSIS OF MOVES THE STUDENT ASKED ABOUT (from the current position)\n${analysis.join('\n')}` : '',
		`STUDENT'S QUESTION\n${question}`
	].filter(Boolean).join('\n\n');
	return json({ answer: await callClaude('sonnet', SYSTEM, prompt) });
}
