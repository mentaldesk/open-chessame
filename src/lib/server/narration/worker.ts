import { writeFileSync } from 'node:fs';
import { parentPort, workerData } from 'node:worker_threads';
import { Narrator, type Word, wav } from './kokoro.ts';

export interface Request {
  id: string;
  text: string;
  voice: string;
  out: string;
}

export type Reply = { id: string; ok: true; words: Word[] } | { id: string; ok: false; error: string };

const narrator = await Narrator.load(workerData.dir);

parentPort!.on('message', async ({ id, text, voice, out }: Request) => {
  let reply: Reply;
  try {
    const { samples, words } = await narrator.speak(text, voice);
    writeFileSync(out, wav(samples));
    reply = { id, ok: true, words };
  } catch (e) {
    reply = { id, ok: false, error: (e as Error).message };
  }
  parentPort!.postMessage(reply);
});
