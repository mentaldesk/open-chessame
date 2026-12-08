import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { Worker } from 'node:worker_threads';
import { spoken } from '../spoken.ts';
import { type Voice, isVoice } from '../voices.ts';
import { ENGINE, NARRATION_FILES } from './narration/files.ts';
import type { Word } from './narration/kokoro.ts';
import type { Reply, Request } from './narration/worker.ts';
import { narrationDir, speechDir } from './paths.ts';
import { getSetting, setSetting } from './progress.ts';

export const speechAvailable = () => NARRATION_FILES.every((file) => existsSync(join(narrationDir, file.path)));

export function narratorVoice(db: DatabaseSync): Voice | undefined {
  const voice = getSetting(db, 'narrator_voice');
  return isVoice(voice) ? voice : undefined;
}

export const setNarratorVoice = (db: DatabaseSync, voice: Voice) => setSetting(db, 'narrator_voice', voice);

interface Job extends Request {
  resolve: (words: Word[]) => void;
  reject: (error: Error) => void;
}

/** Sends the worker one recording at a time, so one that someone is waiting for can go next. */
class Speaker {
  private worker: Worker;
  private queue: Job[] = [];
  private busy: Job | undefined;
  private failure: Error | undefined;

  constructor() {
    // ONNX Runtime reports usage to Microsoft unless this is in the process's own environment.
    process.env.ORT_DISABLE_TELEMETRY = '1';
    this.worker = new Worker(new URL('./narration/worker.ts', import.meta.url), { workerData: { dir: narrationDir } });
    this.worker.unref();
    this.worker.on('message', (reply: Reply) => {
      const job = this.busy;
      if (!job || reply.id !== job.id) return;
      this.busy = undefined;
      if (reply.ok) job.resolve(reply.words);
      else job.reject(new Error(reply.error));
      this.send();
    });
    this.worker.on('error', (error) => (this.failure = error as Error));
    this.worker.on('exit', () => {
      for (const job of [this.busy, ...this.queue]) job?.reject(new Error(`The speech worker stopped: ${this.failure?.message ?? 'no reason given'}`));
      this.queue = [];
      speaker = undefined;
    });
  }

  say(id: string, text: string, voice: string, out: string): Promise<Word[]> {
    return new Promise((resolve, reject) => {
      this.queue.push({ id, text, voice, out, resolve, reject });
      this.send();
    });
  }

  hurry(id: string) {
    const i = this.queue.findIndex((job) => job.id === id);
    if (i > 0) this.queue.unshift(...this.queue.splice(i, 1));
  }

  private send() {
    if (this.busy || !this.queue.length) return;
    const { id, text, voice, out } = (this.busy = this.queue.shift()!);
    this.worker.postMessage({ id, text, voice, out } satisfies Request);
  }
}

let speaker: Speaker | undefined;
const making = new Map<string, Promise<Clip>>();

export type { Word };

export interface Clip {
  /** The recording's name under the speech folder, without its extension. */
  id: string;
  words: Word[];
}

export const clipFile = (id: string) => `${speechDir}/${id}.wav`;

const timingsFile = (id: string) => `${speechDir}/${id}.json`;

export function warmSpeech() {
  if (speechAvailable()) speaker ??= new Speaker();
}

/** Names the recording of the text in the voice, starting to make it unless it is kept or already being made. */
export function record(text: string, voice: string): string {
  const say = spoken(text);
  const id = createHash('sha1').update(`${ENGINE}\n${voice}\n${say}`).digest('hex');
  if ((existsSync(clipFile(id)) && existsSync(timingsFile(id))) || making.has(id)) return id;
  mkdirSync(speechDir, { recursive: true });
  const partial = `${clipFile(id)}.part`;
  const job = (speaker ??= new Speaker()).say(id, say, voice, partial).then((words) => {
    writeFileSync(timingsFile(id), JSON.stringify(words));
    renameSync(partial, clipFile(id));
    return { id, words };
  }).finally(() => making.delete(id));
  job.catch(() => {});
  making.set(id, job);
  return id;
}

/** Waits for a recording that is still being made, moving it to the front of the queue. */
export async function finished(id: string) {
  speaker?.hurry(id);
  await making.get(id);
}

/** A recording of the text in the voice, with when each word starts; made on first request and kept. */
export async function speech(text: string, voice: string): Promise<Clip> {
  const id = record(text, voice);
  await finished(id);
  return { id, words: JSON.parse(readFileSync(timingsFile(id), 'utf8')) };
}
