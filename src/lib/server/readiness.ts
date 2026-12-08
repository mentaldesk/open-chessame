import { type MoveKind, isError } from '../types.ts';

export interface ReadinessMove {
  opening: string;
  from_epd: string;
  to_epd: string;
  kind: MoveKind;
  share: number | null;
}

const turnOf = (epd: string): 'white' | 'black' => (epd.split(' ')[1] === 'w' ? 'white' : 'black');

/** For each position, the moves of the first course that has any there. */
export function movesByPosition<M extends ReadinessMove>(moves: M[]): Map<string, M[]> {
  const by = new Map<string, M[]>();
  for (const course of Map.groupBy(moves, (m) => m.opening).values()) {
    for (const [at, here] of Map.groupBy(course, (m) => m.from_epd)) if (!by.has(at)) by.set(at, here);
  }
  return by;
}

/** An opening's own moves, carrying on into another course's where its own course stops. */
export function courseMoves<M extends ReadinessMove>(opening: string, everywhere: Map<string, M[]>, moves: M[]): (at: string) => M[] {
  const own = Map.groupBy(moves.filter((m) => m.opening === opening), (m) => m.from_epd);
  return (at) => own.get(at) ?? everywhere.get(at) ?? [];
}

/** The share of club games reaching `start` in which you know a sound move for `side` at every turn, until the moves run out. */
export function readiness<M extends ReadinessMove>(children: (at: string) => M[], start: string, side: 'white' | 'black', known: (move: M) => boolean): number {
  const memo = new Map<string, number>();
  const ready = (at: string, path: Set<string>): number => {
    const cached = memo.get(at);
    if (cached !== undefined) return cached;
    const next = children(at).filter((m) => !path.has(m.to_epd));
    const deeper = (m: M) => ready(m.to_epd, new Set(path).add(m.to_epd));
    let value = 1;
    if (turnOf(at) === side) {
      const sound = next.filter((m) => !isError(m.kind));
      if (sound.length) value = Math.max(0, ...sound.filter(known).map(deeper));
    } else if (next.length) {
      const weights = next.map((m) => m.share ?? 1 / next.length);
      const total = weights.reduce((a, b) => a + b, 0);
      value = next.reduce((sum, m, i) => sum + (weights[i] / total) * deeper(m), 0);
    }
    memo.set(at, value);
    return value;
  };
  return ready(start, new Set([start]));
}
