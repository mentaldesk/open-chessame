import { json, text } from '@sveltejs/kit';
import { COACH_LEVELS } from '#lib/coaching.ts';
import { isPieceSet } from '#lib/pieces.ts';
import { aiSetup, readSetup, setAiSetup, testAi } from '#lib/server/ai.ts';
import { coachSettings, setCoachSettings } from '#lib/server/coach.ts';
import { localModels } from '#lib/server/local-llm.ts';
import { setPieceSet } from '#lib/server/pieces.ts';
import { explainAhead } from '#lib/server/slips.ts';
import { setNarratorVoice } from '#lib/server/speech.ts';
import { SITES, setUsername } from '#lib/server/sync.ts';
import { appDb } from '#lib/server/tree.ts';
import { isVoice } from '#lib/voices.ts';

export async function POST({ request }) {
	const body = await request.json();
	if ('voice' in body) {
		if (!isVoice(body.voice)) return text('Unknown voice', { status: 400 });
		setNarratorVoice(appDb(), body.voice);
		return json({ voice: body.voice });
	}
	if ('coaching' in body) {
		if (!COACH_LEVELS.some((l) => l.level === body.coaching)) return text('Unknown coaching level', { status: 400 });
		setCoachSettings(appDb(), { level: body.coaching });
		return json(coachSettings(appDb()));
	}
	if ('offerAfter' in body) {
		if (!(body.offerAfter >= 10 && body.offerAfter <= 600)) return text('Offer help after 10 to 600 seconds', { status: 400 });
		setCoachSettings(appDb(), { offerAfter: body.offerAfter });
		return json(coachSettings(appDb()));
	}
	if ('site' in body) {
		const site = SITES.find((s) => s.id === body.site);
		if (!site) return text('Unknown site', { status: 400 });
		try {
			return json({ user: (await setUsername(appDb(), site.id, String(body.username ?? ''))) ?? null });
		} catch (error) {
			return text((error as Error).message, { status: 400 });
		}
	}
	if ('pieces' in body) {
		if (!isPieceSet(body.pieces)) return text('Unknown piece set', { status: 400 });
		setPieceSet(appDb(), body.pieces);
		return json({ pieces: body.pieces });
	}
	if ('ai' in body) {
		const setup = readSetup(body.ai);
		if (!setup) return text('Unknown AI coach', { status: 400 });
		setAiSetup(appDb(), setup);
		explainAhead(appDb());
		return json(setup);
	}
	if ('aiTest' in body) {
		const result = await testAi(aiSetup(appDb()));
		const now = aiSetup(appDb());
		if (now.kind === 'agent' && result.choices) setAiSetup(appDb(), { ...now, choices: result.choices });
		return json(result);
	}
	if ('localModels' in body) {
		try {
			return json(await localModels(String(body.localModels)));
		} catch (error) {
			return text((error as Error).message, { status: 502 });
		}
	}
	return text('Nothing to save', { status: 400 });
}
