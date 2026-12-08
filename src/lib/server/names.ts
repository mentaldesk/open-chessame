import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { epd, moveFromSan, play, startPosition } from './chess.ts';
import { openingNamesDir } from './paths.ts';
import { british } from '../variation.ts';

let names: Map<string, string> | undefined;

function load() {
  const map = new Map<string, string>();
  const dir = openingNamesDir;
  if (!existsSync(dir)) {
    console.warn(`Opening names are missing: ${dir}`);
    return map;
  }
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.tsv'))) {
    for (const row of readFileSync(`${dir}/${file}`, 'utf8').trim().split(/\r?\n/).slice(1)) {
      const [, name, pgn] = row.split('\t');
      let pos = startPosition();
      for (const san of pgn.split(' ').filter((t) => !/^\d+\.$/.test(t))) pos = play(pos, moveFromSan(pos, san)).after;
      if (!map.has(epd(pos))) map.set(epd(pos), british(name));
    }
  }
  return map;
}

export function positionName(key: string): string | undefined {
  names ??= load();
  return names.get(key);
}

/** The name of the deepest named opening position the game passed through. */
export function openingName(sans: string[]): string | null {
  names ??= load();
  let pos = startPosition();
  let name: string | null = null;
  for (const san of sans.slice(0, 40)) {
    pos = play(pos, moveFromSan(pos, san)).after;
    name = names.get(epd(pos)) ?? name;
  }
  return name;
}
