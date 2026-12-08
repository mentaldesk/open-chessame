import { error } from '@sveltejs/kit';
import { existsSync, readFileSync } from 'node:fs';
import { lessonBeats } from '#lib/server/lessons.ts';
import { explainSlip, slipSummary } from '#lib/server/slips.ts';
import { clipFile, finished, speech, speechAvailable } from '#lib/server/speech.ts';
import { appDb } from '#lib/server/tree.ts';
import { VOICES, isVoice } from '#lib/voices.ts';

async function script(params: URLSearchParams, voice: string): Promise<string> {
  const text = params.get('text');
  if (text) return text.slice(0, 600);
  if (params.has('sample')) return `Hello, I'm ${VOICES.find((v) => v.id === voice)!.name}. 16. Nb5 loses a knight: Black simply plays 16... cxb5.`;
  const [from, uci] = [params.get('from'), params.get('uci')];
  if (from && uci) return (lessonBeats(appDb(), from, uci) ?? error(404, 'No narration for this move yet')).map((b) => b.say).join(' ');
  const game = params.get('game');
  const ply = Number(params.get('ply'));
  if (!game || !ply) error(400, 'Nothing to say');
  if (params.get('detail') !== 'full') return slipSummary(appDb(), game, ply);
  return (await explainSlip(appDb(), game, ply)).beats.map((b) => b.say).join(' ');
}

const wav = (file: string) => new Response(readFileSync(file), { headers: { 'content-type': 'audio/wav', 'cache-control': 'private, max-age=86400' } });

export async function GET({ url }) {
  if (!speechAvailable()) error(503, 'Narration is not set up. Run pnpm narration.');
  const clip = url.searchParams.get('clip');
  if (clip) {
    if (!/^[0-9a-f]{40}$/.test(clip)) error(404, 'No such recording');
    try {
      await finished(clip);
    } catch (e) {
      error(500, (e as Error).message);
    }
    if (!existsSync(clipFile(clip))) error(404, 'No such recording');
    return wav(clipFile(clip));
  }
  const voice = url.searchParams.get('voice');
  if (!isVoice(voice)) error(400, 'Unknown voice');
  try {
    return wav(clipFile((await speech(await script(url.searchParams, voice), voice)).id));
  } catch (e) {
    error(500, (e as Error).message);
  }
}
