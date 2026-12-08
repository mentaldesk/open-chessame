import type { Tally } from './types.ts';

export const score = (t: Tally) => (t.wins + t.draws / 2) / t.games;

export const tallyText = (t: Tally) => `won ${t.wins} of ${t.games}${t.draws ? `, drew ${t.draws}` : ''}`;

/** Green for winning, red for losing, fading towards neutral when there are under five games. */
export function heat(t: Tally): string {
  const lean = score(t) - 0.5;
  const strength = Math.abs(lean) * 2 * (0.3 + 0.7 * Math.min(1, t.games / 5));
  return `color-mix(in srgb, var(${lean >= 0 ? '--main' : '--blunder'}) ${Math.round(strength * 55)}%, var(--hover))`;
}
