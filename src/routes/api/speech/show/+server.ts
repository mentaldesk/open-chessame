import { error, json } from '@sveltejs/kit';
import { coachShow } from '#lib/server/coach.ts';
import { lessonShow } from '#lib/server/lessons.ts';
import { slipShow } from '#lib/server/slips.ts';
import { record, speechAvailable } from '#lib/server/speech.ts';
import { appDb } from '#lib/server/tree.ts';
import { isVoice } from '#lib/voices.ts';

export async function GET({ url }) {
  if (!speechAvailable()) error(503, 'Narration is not set up. Run pnpm narration.');
  const voice = url.searchParams.get('voice');
  const game = url.searchParams.get('game');
  const ply = Number(url.searchParams.get('ply'));
  const from = url.searchParams.get('from');
  const uci = url.searchParams.get('uci');
  const opening = url.searchParams.get('opening');
  const coach = url.searchParams.get('coach');
  const lesson = from && uci && opening ? lessonShow(appDb(), opening, from, uci) : coach && uci ? coachShow(appDb(), coach, uci, url.searchParams.get('last'), url.searchParams.get('line')?.split(',').filter(Boolean)) : null;
  if (!isVoice(voice) || (!lesson && (!game || !ply))) error(400, 'Nothing to show');
  try {
    const show = lesson ?? (await slipShow(appDb(), game!, ply));
    return json({ ...show, beats: show.beats.map((beat) => ({ ...beat, clip: record(beat.say, voice) })) });
  } catch (e) {
    error(500, (e as Error).message);
  }
}
