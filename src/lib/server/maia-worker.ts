// SPDX-License-Identifier: AGPL-3.0-only
/** Runs Maia-3 as its own program: one JSON request a line on stdin, one JSON answer a line on stdout. */
import { createInterface } from 'node:readline';
import { openMaia3 } from './maia3.ts';

const maia = await openMaia3(process.argv[2]);
for await (const line of createInterface({ input: process.stdin })) {
  const { id, fen, elo } = JSON.parse(line) as { id: number; fen: string; elo: number };
  try {
    process.stdout.write(`${JSON.stringify({ id, guesses: await maia.guesses(fen, elo) })}\n`);
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ id, error: String(error) })}\n`);
  }
}
