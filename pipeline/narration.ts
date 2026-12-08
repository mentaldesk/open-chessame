import { createHash } from 'node:crypto';
import { copyFileSync, createReadStream, createWriteStream, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import type { ReadableStream } from 'node:stream/web';
import { pipeline } from 'node:stream/promises';
import { NARRATION_FILES, type NarrationFile } from '../src/lib/server/narration/files.ts';
import { narrationDir } from '../src/lib/server/paths.ts';

async function sha256(file: string) {
  const hash = createHash('sha256');
  await pipeline(createReadStream(file), hash);
  return hash.digest('hex');
}

async function fetchFile({ path, url, sha256: want }: NarrationFile) {
  const target = join(narrationDir, path);
  if (existsSync(target) && (await sha256(target)) === want) return console.log(`have ${path}`);
  mkdirSync(dirname(target), { recursive: true });
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`${url}: ${res.status} ${res.statusText}`);
  const size = Number(res.headers.get('content-length'));
  console.log(`getting ${path}${size ? ` (${Math.round(size / 1e6)} MB)` : ''}`);
  const partial = `${target}.part`;
  await pipeline(Readable.fromWeb(res.body as ReadableStream<Uint8Array>), createWriteStream(partial));
  const got = await sha256(partial);
  if (got !== want) {
    rmSync(partial);
    throw new Error(`${path} has SHA-256 ${got}, not ${want}`);
  }
  renameSync(partial, target);
}

for (const file of NARRATION_FILES) await fetchFile(file);
copyFileSync(new URL('../src/lib/server/narration/NOTICE', import.meta.url), join(narrationDir, 'NOTICE'));
console.log(`Narration is ready in ${narrationDir}. Restart the app to use it.`);
