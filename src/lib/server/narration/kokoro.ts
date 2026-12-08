import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { InferenceSession, Tensor } from 'onnxruntime-node';
import { type Fallback, type Lexicon, type Token, lexicon, phonemize } from './g2p.ts';
import { unknownWords } from './unknown.ts';

// Chunking and word timing follow Kokoro's own pipeline (https://github.com/hexgrad/kokoro, Apache-2.0).

export const RATE = 24_000;
const LIMIT = 510;
const STYLE = 256;

export interface Word {
  text: string;
  start: number;
}

const toPhonemes = (tokens: Token[]) => tokens.map((t) => t.phonemes + (t.whitespace ? ' ' : '')).join('').trim();

function lastBreak(tokens: Token[], count: number): number {
  for (const marks of ['!.?…', ':;', ',—']) {
    let z = tokens.findLastIndex((t) => t.phonemes!.length === 1 && marks.includes(t.phonemes!));
    if (z < 0) continue;
    z++;
    if (z < tokens.length && (tokens[z].phonemes === ')' || tokens[z].phonemes === '”')) z++;
    if (count - toPhonemes(tokens.slice(0, z)).length <= LIMIT) return z;
  }
  return tokens.length;
}

/** Splits tokens into runs short enough for the model, breaking at the strongest punctuation that fits. */
export function chunks(tokens: Token[]): Token[][] {
  const out: Token[][] = [];
  let run: Token[] = [];
  let count = 0;
  for (const t of tokens) {
    t.phonemes ??= '';
    let next = t.phonemes + (t.whitespace ? ' ' : '');
    if (count + next.trimEnd().length > LIMIT) {
      const z = lastBreak(run, count + next.trimEnd().length);
      out.push(run.slice(0, z));
      run = run.slice(z);
      count = toPhonemes(run).length;
      if (!run.length) next = next.trimStart();
    }
    run.push(t);
    count += next.length;
  }
  if (run.length) out.push(run);
  return out;
}

/** When each token starts, in seconds, from the model's duration of each phoneme in 40ths of a second. */
export function starts(tokens: Token[], durations: number[]): (number | undefined)[] {
  const result: (number | undefined)[] = tokens.map(() => undefined);
  if (!tokens.length || durations.length < 3) return result;
  let left = 2 * Math.max(0, durations[0] - 3);
  let right = left;
  let i = 1;
  for (const [k, t] of tokens.entries()) {
    if (i >= durations.length - 1) break;
    if (!t.phonemes) {
      if (t.whitespace) {
        i++;
        left = right + durations[i];
        right = left + durations[i];
        i++;
      }
      continue;
    }
    const j = i + t.phonemes.length;
    if (j >= durations.length) break;
    result[k] = left / 80;
    const own = durations.slice(i, j).reduce((a, b) => a + b, 0);
    const space = t.whitespace ? durations[j] : 0;
    left = right + 2 * own + space;
    right = left + space;
    i = j + (t.whitespace ? 1 : 0);
  }
  return result;
}

export function wav(samples: Float32Array): Buffer {
  const out = Buffer.alloc(44 + samples.length * 2);
  out.write('RIFF', 0);
  out.writeUInt32LE(36 + samples.length * 2, 4);
  out.write('WAVEfmt ', 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(RATE, 24);
  out.writeUInt32LE(RATE * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write('data', 36);
  out.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((s, i) => out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s)) * 32767), 44 + i * 2));
  return out;
}

const readJson = (file: string) => JSON.parse(readFileSync(file, 'utf8'));

/** Kokoro over ONNX Runtime, with misaki's pronunciation. Runs inference on the calling thread. */
export class Narrator {
  private session: InferenceSession;
  private dir: string;
  private vocab: Record<string, number>;
  private voices = new Map<string, Float32Array>();
  private accents = new Map<boolean, { lex: Lexicon; fallback: Fallback }>();

  private constructor(session: InferenceSession, dir: string) {
    this.session = session;
    this.dir = dir;
    this.vocab = readJson(join(dir, 'tokenizer.json')).model.vocab;
  }

  static async load(dir: string, model = join(dir, 'kokoro.onnx')) {
    return new Narrator(await InferenceSession.create(model, { executionProviders: ['cpu'], graphOptimizationLevel: 'all' }), dir);
  }

  private voice(id: string): Float32Array {
    let pack = this.voices.get(id);
    if (!pack) {
      const raw = readFileSync(join(this.dir, 'voices', `${id}.bin`));
      pack = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
      this.voices.set(id, pack);
    }
    return pack;
  }

  private accent(british: boolean) {
    let accent = this.accents.get(british);
    if (!accent) {
      const name = british ? 'gb' : 'us';
      const lex = lexicon(british, readJson(join(this.dir, 'misaki', `${name}_gold.json`)), readJson(join(this.dir, 'misaki', `${name}_silver.json`)));
      accent = { lex, fallback: unknownWords(lex) };
      this.accents.set(british, accent);
    }
    return accent;
  }

  phonemes(text: string, voice: string): Token[][] {
    const { lex, fallback } = this.accent(voice.startsWith('b'));
    return text.trim().split(/\n+/).flatMap((line) => chunks(phonemize(line, lex, fallback)));
  }

  /** Says the text in the voice: 24 kHz mono samples, and when each word starts. */
  async speak(text: string, voice: string): Promise<{ samples: Float32Array; words: Word[] }> {
    const pack = this.voice(voice);
    const parts: Float32Array[] = [];
    const words: Word[] = [];
    let offset = 0;
    for (const run of this.phonemes(text, voice)) {
      const ps = toPhonemes(run).slice(0, LIMIT);
      if (!ps) continue;
      const ids = [0, ...[...ps].flatMap((c) => (c in this.vocab ? [this.vocab[c]] : [])), 0];
      const output = await this.session.run({
        input_ids: new Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
        style: new Tensor('float32', pack.slice((ps.length - 1) * STYLE, ps.length * STYLE), [1, STYLE]),
        speed: new Tensor('float32', new Float32Array([1]), [1]),
      });
      const audio = output.waveform.data as Float32Array;
      const durations = Array.from(output.durations.data as Float32Array, (d) => Math.max(1, Math.round(d)));
      starts(run, durations).forEach((start, k) => {
        if (start !== undefined) words.push({ text: run[k].text, start: Math.round((offset + start) * 1000) / 1000 });
      });
      parts.push(audio);
      offset += audio.length / RATE;
    }
    const samples = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) {
      samples.set(p, at);
      at += p.length;
    }
    return { samples, words };
  }
}
