import { readFileSync, readdirSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { type Chess, epd, fen, moveFromSan, moveFromUci, play, startPosition } from '../src/lib/server/chess.ts';
import { openCourseDb, saveCourse } from '../src/lib/server/course.ts';
import { type MoveKind, type MoveRow, cached } from '../src/lib/server/db.ts';
import { Engine, type EngineLine } from '../src/lib/server/engine.ts';
import { clubMoves, explorerEnabled } from '../src/lib/server/explorer.ts';
import { getOpening, openingStarts } from '../src/lib/server/openings.ts';
import { openingNamesDir } from '../src/lib/server/paths.ts';
import { ensureProgressSchema } from '../src/lib/server/progress.ts';
import { materialLost, punishLine } from '../src/lib/server/punish.ts';
import { isError } from '../src/lib/types.ts';

const { values: args } = parseArgs({
  options: {
    opening: { type: 'string', default: 'italian' },
    plies: { type: 'string', default: '10' },
    depth: { type: 'string', default: '18' },
    'min-share': { type: 'string', default: '0.03' },
    'min-sound-share': { type: 'string', default: '0.08' },
    'main-cp': { type: 'string', default: '60' },
    'min-reach': { type: 'string', default: '0.2' },
    'branch-plies': { type: 'string', default: '4' },
    'blunder-cp': { type: 'string', default: '150' },
    'mistake-cp': { type: 'string', default: '70' },
  },
});
const opening = getOpening(args.opening);
const PLIES = Number(args.plies);
const DEPTH = Number(args.depth);
const MIN_SHARE = Number(args['min-share']);
const MIN_SOUND_SHARE = Number(args['min-sound-share']);
const MAIN_CP = Number(args['main-cp']);
const MIN_REACH = Number(args['min-reach']);
const BRANCH_PLIES = Number(args['branch-plies']);
const BLUNDER_CP = Number(args['blunder-cp']);
const MISTAKE_CP = Number(args['mistake-cp']);

const db = openCourseDb();
ensureProgressSchema(db);
const engine = new Engine();
const useExplorer = explorerEnabled();

const names = new Map<string, string>();
const namedChildren = new Map<string, Map<string, number>>();
loadNamedLines();

const insertPosition = db.prepare('INSERT OR IGNORE INTO positions (opening, epd, fen, path, name) VALUES (?, ?, ?, ?, ?)');
const moveSql = `INTO moves
  (opening, from_epd, uci, san, to_epd, kind, ply, share, games, eval_cp, best_cp, best_san, loss_cp, pv)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
const insertMove = db.prepare(`INSERT OR REPLACE ${moveSql}`);
const insertMoveIfNew = db.prepare(`INSERT OR IGNORE ${moveSql}`);
// Openings that share a move share its explanation and beats, so they must agree on whether it is a mistake.
const sharedKind = db.prepare("SELECT kind FROM moves WHERE from_epd = ? AND uci = ? AND opening <> ? AND kind IN ('main', 'variant', 'mistake', 'blunder') LIMIT 1");

db.prepare('DELETE FROM moves WHERE opening = ?').run(opening.id);
db.prepare('DELETE FROM positions WHERE opening = ?').run(opening.id);

let pos = startPosition();
const path: string[] = [];
savePosition(pos, path);
for (const san of opening.trunk) {
  const uci = play(pos, moveFromSan(pos, san)).uci;
  pos = (await addMoves(pos, path, [{ uci, kind: 'trunk' }]))[0].after;
  path.push(uci);
}

const expanded = new Map<string, 'full' | 'reply'>();
await expand(pos, path, 1);
assignLevels();

const counts = db.prepare('SELECT kind, COUNT(*) AS n FROM moves WHERE opening = ? GROUP BY kind').all(opening.id);
console.log(`${opening.name}. Source: ${useExplorer ? 'Lichess explorer + named lines' : 'named lines only (no Lichess token)'}`);
console.log(counts.map((c) => `${c.kind}: ${c.n}`).join(', '));
saveCourse(db);
engine.quit();

/** The main line runs to full depth; side lines stop sooner the rarer they are, but never before half depth. */
function depthFor(reach: number): number {
  return Math.max(Math.ceil(PLIES / 2), Math.round(PLIES * Math.sqrt(reach)));
}

interface Candidate {
  uci: string;
  kind?: MoveKind;
  share?: number;
  games?: number;
  named?: number;
}

function analyse(position: string, moves?: string[]): Promise<EngineLine[]> {
  return cached(db, `sf:${DEPTH}:${position}:${moves?.join(',') ?? ''}`, () => engine.analyse(position, DEPTH, moves));
}

/** Past the depth or reach cutoff a line keeps only its main move, until it is `until` plies long and ends on the course side's move. */
async function expand(pos: Chess, path: string[], reach: number, until = 0): Promise<void> {
  const key = epd(pos);
  // Another opening starts here and has its own course, so this one hands over.
  if (path.length > opening.trunk.length && openingStarts().has(key)) return;
  const deep = path.length >= opening.trunk.length + depthFor(reach);
  const mode = deep || reach < MIN_REACH ? 'reply' : 'full';
  if (mode === 'reply') {
    until ||= deep ? path.length : path.length + BRANCH_PLIES;
    if (path.length >= until && pos.turn !== opening.side) return;
  }
  if (expanded.get(key) === 'full' || expanded.get(key) === mode) return;
  expanded.set(key, mode);

  const candidates = new Map<string, Candidate>();
  const named = namedChildren.get(key) ?? new Map<string, number>();
  if (useExplorer) {
    for (const m of await clubMoves(db, fen(pos))) {
      const uci = play(pos, moveFromUci(pos, m.uci)).uci;
      if (m.share >= MIN_SHARE || (named.has(uci) && m.share >= MIN_SHARE / 3)) {
        candidates.set(uci, { uci, share: m.share, games: m.games, named: named.get(uci) });
      }
    }
  } else {
    for (const [uci, count] of named) candidates.set(uci, { uci, named: count });
  }
  if (candidates.size === 0 && pos.turn !== opening.side) return;

  const children = await addMoves(pos, path, [...candidates.values()], mode === 'reply' || candidates.size === 0);
  const mainShare = children.find((c) => c.kind === 'main')?.share;
  for (const child of children) {
    if (child.kind === 'blunder' || child.kind === 'mistake') addPunishment(child.after, [...path, child.uci], child.line);
    // Reach is relative to the main move, so the main continuation of any kept branch runs to full depth.
    else await expand(child.after, [...path, child.uci], reach * Math.min(1, (child.share ?? 1) / (mainShare ?? 1)), until);
  }
}

/** Evaluates the candidates, classifies them and stores the ones worth teaching, or only the main move. */
async function addMoves(pos: Chess, path: string[], candidates: Candidate[], mainOnly = false) {
  const position = fen(pos);
  const [best] = await analyse(position);
  if (mainOnly && !candidates.some((c) => c.uci === best.uci)) candidates = [...candidates, { uci: best.uci }];
  const lines = await analyse(position, candidates.map((c) => c.uci));
  const sign = pos.turn === 'white' ? 1 : -1;
  const bestSan = play(pos, moveFromUci(pos, best.uci)).san;

  const scored = candidates.map((c) => {
    const line = lines.find((l) => l.uci === c.uci);
    if (!line) throw new Error(`Engine returned no line for ${c.uci} in ${position}`);
    const loss = Math.max(0, sign * (best.cp - line.cp));
    const played = play(pos, moveFromUci(pos, c.uci));
    const losesMaterial = materialLost(pos, best.pv, line.pv) >= 1;
    const elsewhere = sharedKind.get(epd(pos), c.uci, opening.id) as { kind: MoveKind } | undefined;
    const error: MoveKind | undefined = elsewhere ? (isError(elsewhere.kind) ? elsewhere.kind : undefined)
      : loss >= BLUNDER_CP ? 'blunder' : loss >= MISTAKE_CP && losesMaterial ? 'mistake' : undefined;
    return { ...c, line, loss, error, ...played };
  });

  const weight = (c: Candidate) => c.share ?? c.named ?? 0;
  const sound = scored.filter((c) => c.kind !== 'trunk' && !c.error).sort((a, b) => weight(b) - weight(a));
  const main = sound.find((c) => c.loss < MAIN_CP) ?? sound[0];
  const kept = mainOnly ? [main] : scored.filter((c) => c.kind === 'trunk' || c === main || c.error
    || c.share === undefined || c.share >= MIN_SOUND_SHARE || (c.named && c.share >= MIN_SHARE));

  for (const c of kept) {
    c.kind ??= c.error ?? (c === main ? 'main' : 'variant');
    savePosition(c.after, [...path, c.uci]);
    insertMove.run(opening.id, epd(pos), c.uci, c.san, epd(c.after), c.kind, path.length + 1, c.share ?? null, c.games ?? null,
      c.line.cp, best.cp, bestSan, c.loss, JSON.stringify(c.line.pv.slice(1, 9)));
  }
  return kept as (typeof scored[number] & { kind: MoveKind })[];
}

/** Stores the engine's refutation of a blunder or mistake as playable moves. */
function addPunishment(start: Chess, path: string[], line: EngineLine) {
  let pos = start;
  const rest = line.pv.slice(1);
  const pv = rest.slice(0, punishLine(start, rest).plies);
  for (const [i, uci] of pv.entries()) {
    const played = play(pos, moveFromUci(pos, uci));
    path = [...path, uci];
    savePosition(played.after, path);
    insertMoveIfNew.run(opening.id, epd(pos), uci, played.san, epd(played.after), 'punish', path.length, null, null,
      line.cp, line.cp, played.san, 0, JSON.stringify(pv.slice(i + 1)));
    pos = played.after;
  }
}

/**
 * Level 1 is the trunk and main line. Each variant on the way to a move adds its
 * popularity rank among its siblings, so common alternatives come before rare ones.
 */
function assignLevels() {
  const moves = db.prepare('SELECT * FROM moves WHERE opening = ?').all(opening.id) as unknown as MoveRow[];
  const byFrom = Map.groupBy(moves, (m) => m.from_epd);
  const level = new Map<string, number>([[epd(startPosition()), 1]]);
  const queue = [epd(startPosition())];
  const update = db.prepare('UPDATE moves SET level = ? WHERE opening = ? AND from_epd = ? AND uci = ?');
  while (queue.length) {
    const from = queue.shift()!;
    const children = byFrom.get(from) ?? [];
    const variants = children.filter((m) => m.kind === 'variant').sort((a, b) => (b.share ?? 0) - (a.share ?? 0));
    for (const m of children) {
      const moveLevel = level.get(from)! + (m.kind === 'variant' ? variants.indexOf(m) + 1 : 0);
      update.run(moveLevel, opening.id, m.from_epd, m.uci);
      if (!level.has(m.to_epd) || level.get(m.to_epd)! > moveLevel) {
        level.set(m.to_epd, moveLevel);
        queue.push(m.to_epd);
      }
    }
  }
}

function savePosition(pos: Chess, path: string[]) {
  insertPosition.run(opening.id, epd(pos), fen(pos), JSON.stringify(path), names.get(epd(pos)) ?? null);
}

function loadNamedLines() {
  const dir = openingNamesDir;
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.tsv'))) {
    for (const row of readFileSync(`${dir}/${file}`, 'utf8').trim().split('\n').slice(1)) {
      const [, name, pgn] = row.split('\t');
      const inOpening = name.startsWith(opening.namePrefix);
      let pos = startPosition();
      for (const san of pgn.split(' ').filter((t) => !/^\d+\.$/.test(t))) {
        const played = play(pos, moveFromSan(pos, san));
        if (inOpening) {
          const children = namedChildren.get(epd(pos)) ?? new Map<string, number>();
          children.set(played.uci, (children.get(played.uci) ?? 0) + 1);
          namedChildren.set(epd(pos), children);
        }
        pos = played.after;
      }
      if (!names.has(epd(pos))) names.set(epd(pos), name);
    }
  }
}
