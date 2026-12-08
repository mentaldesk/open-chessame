import { fightLink } from './guardians.ts';
import type { LineView, NextStep, Place } from './server/campaign.ts';

export const mapLink = (side: string, opening?: string) => `/campaign?side=${side}${opening ? `&opening=${opening}` : ''}`;

export function stepHref(step: NextStep): string {
  if (step.kind === 'tend') return step.tending.href;
  if (step.kind === 'line') return step.line.fresh ? step.line.learn : step.line.drill;
  if (step.kind === 'fight') return fightLink(step.place.opening, step.side, step.guardian.key);
  return mapLink(step.side);
}

export function stepLabel(step: NextStep): string {
  if (step.kind === 'tend') return `Tend ${step.tending.lines} wilting ${step.tending.lines === 1 ? 'line' : 'lines'}`;
  if (step.kind === 'line') return step.line.fresh ? 'Learn the next line' : 'Drill the next line';
  if (step.kind === 'fight') return `Fight ${step.guardian.name}`;
  return 'Back to the campaign';
}

/** Whether you've learned the line, and how your last drill of it went. */
export function stageOf(line: LineView): string {
  if (line.fresh) return `New: ${line.fresh} ${line.fresh === 1 ? 'move' : 'moves'} to learn`;
  if (!line.drilled) return 'Learned: drill it to grow it';
  if (line.drilled.missed) return `Learned: your last drill missed ${line.drilled.missed}`;
  return "Learned: your last drill wasn't finished";
}

export function placeText(place: Place): string {
  if (place.level === null) return place.name;
  return `${place.name} · level ${place.level}`;
}

/** What growing the line does for its level. */
export function growing(place: Place): string {
  if (place.level === null || place.lines - place.grown !== 1) return `${place.grown} of ${place.lines} lines in level ${place.level} grown`;
  if (!place.guardians) return `The last line in level ${place.level}: growing it clears the level`;
  return `The last line in level ${place.level}: growing it wakes ${place.guardians === 1 ? 'its guardian' : `its ${place.guardians} guardians`}`;
}
