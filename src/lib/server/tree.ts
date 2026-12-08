import { ensureLessonSchema } from './lessons.ts';
import { type Tree, type TreeMove, type TreePosition, isError } from '../types.ts';
import { boardView, epd, fromFen, moveFromSan, play, startPosition } from './chess.ts';
import { openCourseDb } from './course.ts';
import type { MoveRow, PositionRow } from './db.ts';
import { ensureDrillSchema } from './drills.ts';
import { getOpening, openingStarts } from './openings.ts';
import { type ProgressRow, ensureProgressSchema, getSetting, masteryOf } from './progress.ts';
import { british } from '../variation.ts';

let shared: ReturnType<typeof openCourseDb> | undefined;

/** One connection for the web server, with the learner tables present. */
export function appDb() {
  if (!shared) {
    shared = openCourseDb();
    ensureProgressSchema(shared);
    ensureDrillSchema(shared);
  }
  return shared;
}

export function sideFor(openingId: string): 'white' | 'black' {
  return (getSetting(appDb(), `side:${openingId}`) as 'white' | 'black' | undefined) ?? getOpening(openingId).side;
}

export function loadTree(openingId: string): Tree {
  const db = appDb();
  const opening = getOpening(openingId);
  const side = sideFor(openingId);

  const positions: Record<string, TreePosition> = {};
  for (const row of db.prepare('SELECT * FROM positions WHERE opening = ?').all(openingId) as unknown as PositionRow[]) {
    const pos = fromFen(row.fen);
    positions[row.epd] = { ...boardView(pos), fen: row.fen, name: row.name && british(row.name), path: JSON.parse(row.path) };
  }

  const explanations = new Map<string, { body: string; problems: string }>();
  for (const e of db.prepare('SELECT * FROM explanations').all() as unknown as { from_epd: string; uci: string; body: string; problems: string }[]) {
    explanations.set(e.from_epd + e.uci, e);
  }
  ensureLessonSchema(db);
  const narrated = new Set((db.prepare('SELECT from_epd, uci FROM lesson_beats').all() as { from_epd: string; uci: string }[]).map((b) => b.from_epd + b.uci));
  const progress = new Map<string, ProgressRow>();
  for (const p of db.prepare('SELECT * FROM mastery').all() as unknown as ProgressRow[]) {
    progress.set(p.from_epd + p.uci, p);
  }

  const rows = db.prepare('SELECT * FROM moves WHERE opening = ?').all(openingId) as unknown as MoveRow[];
  const blunderTargets = new Set(rows.filter((m) => isError(m.kind)).map((m) => m.to_epd));
  const moves: Record<string, TreeMove[]> = {};
  const order = ['trunk', 'main', 'variant', 'mistake', 'blunder', 'punish'];
  for (const m of rows) {
    const by = positions[m.from_epd].turn;
    const learnable = ['trunk', 'main', 'variant'].includes(m.kind) || (m.kind === 'punish' && blunderTargets.has(m.from_epd));
    const e = explanations.get(m.from_epd + m.uci);
    (moves[m.from_epd] ??= []).push({
      uci: m.uci, san: m.san, from: m.from_epd, to: m.to_epd, kind: m.kind, level: m.level, ply: m.ply, share: m.share,
      eval: m.eval_cp, loss: m.loss_cp, pv: JSON.parse(m.pv),
      explanation: e ? JSON.parse(e.body) : null,
      narrated: narrated.has(m.from_epd + m.uci),
      flagged: e ? JSON.parse(e.problems).length > 0 : false,
      mastery: masteryOf(progress.get(m.from_epd + m.uci)),
      by, learnable, card: learnable && by === side,
    });
  }
  for (const list of Object.values(moves)) {
    list.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || (b.share ?? 0) - (a.share ?? 0));
  }

  let pos = startPosition();
  for (const san of opening.trunk) pos = play(pos, moveFromSan(pos, san)).after;
  return {
    opening: { id: opening.id, name: opening.name },
    side,
    root: epd(startPosition()),
    start: epd(pos),
    positions,
    links: Object.fromEntries([...openingStarts()].filter(([key, o]) => o.id !== openingId && key !== epd(pos) && positions[key]).map(([key, o]) => [key, { id: o.id, name: o.name }])),
    moves,
    levels: Math.max(1, ...rows.map((m) => m.level)),
  };
}
