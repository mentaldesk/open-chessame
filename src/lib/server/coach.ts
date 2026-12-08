import type { DatabaseSync } from 'node:sqlite';
import { type Color, type Role, type Square, makeSquare, parseSquare } from '../squares.ts';
import { ADVICE, type AdviceKind, type Help, type Phase, coachLevel, moreHelp, offerAfter } from '../coaching.ts';
import { winShare } from '../line.ts';
import { type Beat, isError } from '../types.ts';
import { WORDING_RULES, aheadOfBoard, criticise, type Problem } from './beat-critic.ts';
import { type RawBeat, resolveBeats } from './beats.ts';
import { type Chess, boardView, epd, fen, fromFen, lineSteps, lineToSan, moveFromUci, pieceList, play, positionsAlong } from './chess.ts';
import { callClaude } from './claude.ts';
import { cached } from './db.ts';
import { type EngineLine, sharedEngine } from './engine.ts';
import { boardFacts, materialBalance, materialPoints, quietFacts } from './facts.ts';
import { ensureGamesSchema } from './games.ts';
import { maiaGuesses } from './maia.ts';
import { REVIEW_DEPTH, reviewLine } from './play.ts';
import type { MoveKind } from './db.ts';
import { OPENINGS } from './openings.ts';
import { getSetting, setSetting } from './progress.ts';
import { punishLine } from './punish.ts';
import { finishedLine, settle } from './settle.ts';
import { type Threat, evalAgrees, threatLine, threatened } from './threats.ts';
import { type Show, frames, lineFacts } from './slips.ts';
import { type Verdict, verdict } from './verdict.ts';

export function ensureCoachSchema(db: DatabaseSync) {
  ensureGamesSchema(db);
  db.exec(`
    CREATE TABLE IF NOT EXISTS coach_notes (epd TEXT NOT NULL, uci TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY (epd, uci));
  `);
  const columns = db.prepare("SELECT name FROM pragma_table_info('games')").all().map((c) => c.name);
  if (!columns.includes('coaching')) db.exec('ALTER TABLE games ADD COLUMN coaching INTEGER');
}

export interface CoachSettings {
  level: number;
  /** Seconds of thinking before the coach offers help. */
  offerAfter: number;
}

export function coachSettings(db: DatabaseSync): CoachSettings {
  return { level: coachLevel(getSetting(db, 'coach:level')), offerAfter: offerAfter(getSetting(db, 'coach:offer_after')) };
}

/** Spar keeps the level last picked there, starting from the default. */
export function sparCoaching(db: DatabaseSync): number {
  return coachLevel(getSetting(db, 'coach:spar_level') ?? coachSettings(db).level);
}

export function setCoachSettings(db: DatabaseSync, settings: Partial<CoachSettings>) {
  if (settings.level !== undefined) setSetting(db, 'coach:level', String(coachLevel(settings.level)));
  if (settings.offerAfter !== undefined) setSetting(db, 'coach:offer_after', String(offerAfter(settings.offerAfter)));
}

/** Keeps the most the coach gave away before the move at `ply`. */
export function recordHelp(db: DatabaseSync, game: string, ply: number, help: Help) {
  ensureCoachSchema(db);
  const had = db.prepare('SELECT help FROM game_help WHERE game_id = ? AND ply = ?').get(game, ply) as { help: Help } | undefined;
  db.prepare('INSERT OR REPLACE INTO game_help (game_id, ply, help) VALUES (?, ?, ?)').run(game, ply, moreHelp(had?.help, help));
}

export function helpTaken(db: DatabaseSync, game: string): Record<number, Help> {
  ensureCoachSchema(db);
  const rows = db.prepare('SELECT ply, help FROM game_help WHERE game_id = ?').all(game) as { ply: number; help: Help }[];
  return Object.fromEntries(rows.map((r) => [r.ply, r.help]));
}

const NON_PAWN: Partial<Record<Role, number>> = { knight: 3, bishop: 3, rook: 5, queen: 9 };
const HOME = { white: ['b1', 'c1', 'f1', 'g1'], black: ['b8', 'c8', 'f8', 'g8'] };

export function phaseOf(pos: Chess): Phase {
  let material = 0;
  for (const sq of pos.board.occupied) material += NON_PAWN[pos.board.get(sq)!.role] ?? 0;
  if (material <= 26 || (pos.board.queen.isEmpty() && material <= 32)) return 'endgame';
  const settled = (['white', 'black'] as const).every((color) => {
    const minors = pos.board[color].intersect(pos.board.knight.union(pos.board.bishop));
    const home = [...minors].filter((sq) => HOME[color].includes(makeSquare(sq)));
    const king = pos.board.kingOf(color);
    return !home.length && king !== undefined && ![4, 60].includes(king);
  });
  return pos.fullmoves <= 12 && !settled ? 'opening' : 'middlegame';
}

export type Stake =
  | { kind: 'check' }
  | { kind: 'mate' }
  | { kind: 'mate-threat' }
  | { kind: 'win' }
  | { kind: 'recapture' }
  | { kind: 'hanging' }
  | { kind: 'threat' }
  | { kind: 'trap'; san: string }
  | { kind: 'only' };

export interface Natural {
  uci: string;
  san: string;
  p: number;
  /** Points of winning chance it gives up against the engine's best move. */
  drop: number;
}

export interface Look {
  fen: string;
  phase: Phase;
  best: { uci: string; san: string };
  /** The move to suggest when it isn't the engine's best, such as the course's move in Spar. */
  move?: { uci: string; san: string };
  /** What is concretely at stake, most pressing first. */
  stakes: Stake[];
  /** Nothing worth offering help for, something, or so much that a natural move blunders. */
  at: 'quiet' | 'some' | 'high';
  natural: Natural[];
  hint: string;
  comment?: string;
  /** Said before you move when most natural moves run into a strong reply, without saying which. */
  danger?: string;
}

const MATE = 9000;
const BIG_GAP = 15;
const BLUNDER = 15;
const NATURAL_MOVES = 3;
const TOLD_PLIES = 8;

const QUIET = 'Nothing is under threat.';

/** Follows the kind of move the engine prefers, so the hint and the idea agree. */
function quietHint(pos: Chess, phase: Phase, best?: string): string {
  const color = pos.turn;
  const has = (sq: string, roles: Role[]) => {
    const piece = pos.board.get(parseSquare(sq)!);
    return piece?.color === color && roles.includes(piece.role);
  };
  const move = best ? moveFromUci(pos, best) : undefined;
  const moving = move ? pos.board.get(move.from)!.role : undefined;
  const from = move ? makeSquare(move.from) : '';
  const castles = !!move && moving === 'king' && Math.abs((move.to & 7) - (move.from & 7)) > 1;
  const develops = (moving === 'knight' || moving === 'bishop') && HOME[color].includes(from);
  const rank = color === 'white' ? '2' : '7';
  if (phase === 'endgame') return `${QUIET} In the endgame your king is a strong piece, so think about bringing it forward.`;
  if (castles) return `${QUIET} Think about getting your king castled.`;
  if (develops) return `${QUIET} Bring out a piece you haven't moved yet.`;
  if (moving === 'pawn' && phase === 'opening' && 'de'.includes(from[0])) return `${QUIET} Take a share of the centre with a pawn.`;
  if (moving === 'pawn') return `${QUIET} Look for a pawn move that gives your pieces more room.`;
  if (phase === 'opening' && !moving) {
    if (has(`d${rank}`, ['pawn']) && has(`e${rank}`, ['pawn'])) return `${QUIET} Take a share of the centre with a pawn.`;
    if (HOME[color].some((sq) => has(sq, ['knight', 'bishop']))) return `${QUIET} Bring out a piece you haven't moved yet.`;
    const rights = pos.castling(color);
    if (rights.king || rights.queen) return `${QUIET} Think about getting your king castled.`;
  }
  return `${QUIET} Find your least active piece and give it a better square.`;
}

const HINTS: Record<Stake['kind'], string> = {
  check: 'You are in check. Look at every way out of it, not just the first one you see.',
  mate: 'There is a checkmate to be found here. Look at every check.',
  'mate-threat': 'Your opponent is threatening checkmate. Find a way to stop it.',
  win: 'There is a chance to win material here. Look at checks, captures and threats.',
  recapture: 'Your opponent has just taken something. Look at how to win the material back.',
  hanging: 'You may have a piece that is hanging, which needs defending.',
  threat: 'Your opponent is threatening something. What would they play if it were their move?',
  trap: 'Careful: the obvious move here runs into trouble. Check what your opponent could do after it.',
  only: 'Only one move really works here, so compare your candidate moves before you choose.',
};

export function hintFor(stakes: Stake[], pos: Chess, best?: string): string {
  return stakes.length ? HINTS[stakes[0].kind] : quietHint(pos, phaseOf(pos), best);
}

/** Stakes that still apply when the move to suggest is not the engine's best, as in a course line. */
const DEFENCE: Stake['kind'][] = ['check', 'mate-threat', 'recapture', 'hanging', 'threat'];

const ORDER: Stake['kind'][] = ['check', 'mate', 'mate-threat', 'win', 'recapture', 'hanging', 'threat', 'trap', 'only'];

const share = (pos: Chess, cp: number) => (pos.turn === 'white' ? winShare(cp) : 100 - winShare(cp));

const engineLines = (db: DatabaseSync, pos: Chess, depth: number, multipv = 1): Promise<EngineLine[]> =>
  cached(db, `sf:${depth}:${fen(pos)}:${multipv > 1 ? `multi${multipv}` : ''}`, () => sharedEngine().analyse(fen(pos), depth, undefined, multipv));

/** Pawns of material the side to move wins along the line, when the evaluation agrees. */
const materialWon = (pos: Chess, line: EngineLine): number => (evalAgrees(pos, line) ? punishLine(pos, line.pv).gain : 0);

async function naturalMoves(db: DatabaseSync, pos: Chess, rating: number | undefined, best: EngineLine): Promise<Natural[]> {
  if (!rating) return [];
  let guesses;
  try {
    guesses = (await maiaGuesses(rating, fen(pos))).slice(0, NATURAL_MOVES);
  } catch {
    return [];
  }
  const out: Natural[] = [];
  for (const g of guesses) {
    const move = play(pos, moveFromUci(pos, g.uci));
    const [line] = move.uci === best.uci ? [best] : await moveLine(db, pos, move.uci);
    out.push({ uci: move.uci, san: move.san, p: g.p, drop: Math.max(0, share(pos, best.cp) - share(pos, line.cp)) });
  }
  return out;
}

const moveLine = (db: DatabaseSync, pos: Chess, uci: string) =>
  cached(db, `sf:${REVIEW_DEPTH}:${fen(pos)}:${uci}`, () => sharedEngine().analyse(fen(pos), REVIEW_DEPTH, [uci]));

/** `before` is the position before the opponent's last move, so a recapture isn't counted as winning material. */
export async function lookAt(db: DatabaseSync, pos: Chess, options: { before?: Chess; rating?: number; uci?: string } = {}): Promise<Look> {
  const sign = pos.turn === 'white' ? 1 : -1;
  const best = await reviewLine(db, pos);
  const [first, second] = await engineLines(db, pos, REVIEW_DEPTH, 3);
  const threat = await threatLine(db, pos);
  const natural = await naturalMoves(db, pos, options.rating, best);

  const stakes: Stake[] = [];
  if (pos.isCheck()) stakes.push({ kind: 'check' });
  if (sign * best.cp >= MATE) stakes.push({ kind: 'mate' });
  const gain = materialWon(pos, best);
  const lostLast = options.before ? sign * (materialPoints(options.before) - materialPoints(pos)) : 0;
  if (gain - Math.max(0, lostLast) >= 1) stakes.push({ kind: 'win' });
  else if (lostLast >= 1 && gain >= 1) stakes.push({ kind: 'recapture' });
  if (threat) {
    const theirs = threat.pos.turn === 'white' ? 1 : -1;
    if (theirs * threat.line.cp >= MATE) stakes.push({ kind: 'mate-threat' });
    else if (threatened(threat)) {
      const target = moveFromUci(threat.pos, threat.line.uci).to;
      stakes.push({ kind: threat.pos.board.get(target) ? 'hanging' : 'threat' });
    }
  }
  const trap = natural[0] && natural[0].uci !== best.uci && natural[0].drop >= BLUNDER ? natural[0] : undefined;
  if (trap) stakes.push({ kind: 'trap', san: trap.san });
  if (first && second && share(pos, first.cp) - share(pos, second.cp) >= BIG_GAP) stakes.push({ kind: 'only' });
  stakes.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));

  const phase = phaseOf(pos);
  const counted = stakes.filter((s) => s.kind !== 'check');
  return {
    fen: fen(pos), phase, natural, stakes,
    best: { uci: best.uci, san: play(pos, moveFromUci(pos, best.uci)).san },
    move: options.uci ? { uci: options.uci, san: play(pos, moveFromUci(pos, options.uci)).san } : undefined,
    at: trap ? 'high' : counted.length ? 'some' : 'quiet',
    hint: hintFor(options.uci && options.uci !== best.uci ? stakes.filter((s) => DEFENCE.includes(s.kind)) : stakes, pos, options.uci ?? best.uci),
    comment: options.before && threat && stakes.some((s) => ['mate-threat', 'hanging', 'threat'].includes(s.kind)) ? threatComment(options.before, pos, threat) : undefined,
    danger: await dangerOf(db, pos, natural, best),
  };
}

function threatComment(before: Chess, pos: Chess, threat: Threat): string | undefined {
  const last = [...before.dests()].flatMap(([from, tos]) => [...tos].map((to) => play(before, { from, to })))
    .find((m) => epd(m.after) === epd(pos));
  if (!last || last.uci.slice(2, 4) !== threat.line.uci.slice(0, 2)) return;
  const they = other(pos);
  const san = play(threat.pos, moveFromUci(threat.pos, threat.line.uci)).san;
  const theirs = threat.pos.turn === 'white' ? 1 : -1;
  if (theirs * threat.line.cp >= MATE) return `${they}'s ${last.san} threatens checkmate, starting ${san}.`;
  const won = threatened(threat);
  if (!won) return;
  const wins = lineSteps(threat.pos, threat.line.pv.slice(0, won.move)).at(-1)!.san;
  return `${they}'s ${last.san} threatens ${won.move > 1 ? `${san}, then ${wins}` : san}, winning material.`;
}

const DANGER = 10;

export async function dangerOf(db: DatabaseSync, pos: Chess, natural: Natural[], best: EngineLine): Promise<string | undefined> {
  const total = natural.reduce((sum, n) => sum + n.p, 0);
  const bad = natural.filter((n) => n.uci !== best.uci && n.drop >= DANGER);
  if (!total || bad.reduce((sum, n) => sum + n.p, 0) / total < 0.5) return;
  const kinds = new Set<string>();
  for (const n of bad) {
    const [line] = await moveLine(db, pos, n.uci);
    kinds.add(verdict(pos, n.uci, { cp: line.cp, pv: line.pv.slice(1) }, best).kind);
  }
  const they = other(pos);
  if (kinds.has('mate')) return `Careful: there are natural moves here that would let ${they} checkmate you.`;
  if (kinds.has('material')) return `There's an opportunity for ${they} to capture material here, if you're not careful.`;
  return `Careful: most natural moves here give ${they} a strong reply.`;
}

const looking = new Map<string, Promise<Look>>();

export function look(db: DatabaseSync, fenText: string, options: { before?: string; rating?: number; uci?: string } = {}): Promise<Look> {
  const key = `${fenText}|${options.before ?? ''}|${options.rating ?? ''}|${options.uci ?? ''}`;
  if (!looking.has(key)) {
    const run = lookAt(db, fromFen(fenText), { before: options.before ? fromFen(options.before) : undefined, rating: options.rating, uci: options.uci });
    looking.set(key, run.finally(() => looking.delete(key)));
  }
  return looking.get(key)!;
}

export interface Note {
  idea: string;
  /** What the move does and its immediate point, written under it; the beats are for Show me. */
  point: string;
  beats: Beat[];
  flagged: boolean;
}

interface StoredNote {
  idea: string;
  point: string;
  beats: Beat[];
  problems: Problem[];
  lines: { played: string[]; better: string[] };
}

const NOTE_SYSTEM = `You are a chess coach sitting beside a club player during their own game. It is their move and they have asked for help.
You get computed facts: the position, what the engine found at stake, the hint the player has already been given, the move you are going to suggest with the engine's line after it (line "best"), and sometimes a tempting move that fails, with how it is punished (line "tempting").

Write the next two steps of help, each giving away more than the last:
- idea: one spoken sentence on what to aim for and which piece does it. Build on the hint. Refer to pieces by kind ("your knight", "their queen"), never by square, and do not give the move away. Examples: "Your knight can attack two pieces at once." "Your bishop is needed to guard the king, so keep it where it is." "Your queen can take something that is not defended."
- point: the move and its immediate point, in one or two short spoken sentences under 35 words: what it attacks, defends, prepares or stops in this position. Say nothing about replies or later moves, and name no move in notation except this one. Example: "Nf3 develops your knight towards the centre and attacks the pawn on e5."
- beats: the move itself, shown on a demonstration board, in two to four beats. Each beat is one short spoken sentence and what the board shows while you say it:
  - say: plain spoken English, addressed to the player as "you". Name a move in notation only if it is in one of the lines. No evaluation numbers.
  - line: which line the board is on.
  - upto: the last move of that line played on the board when you say this, written exactly as in the line; an empty string for the position before the line's first move.
  - arrows: from-square and to-square pairs such as "b5d6" for an attack, a defence or a threat you mention, only for pieces on the board in that position.
  - squares: squares to highlight, usually empty.
  Start with the move and what it does, then what it leads to (step the board through the line as you name the moves). If line "tempting" is given, end with one beat on why that move fails.
Keep the beats under 70 words in all. Use only the facts supplied.

${WORDING_RULES}`;

const noteSchema = (lines: string[]) => ({
  type: 'object',
  properties: {
    idea: { type: 'string' },
    point: { type: 'string' },
    beats: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          say: { type: 'string' },
          line: { type: 'string', enum: lines },
          upto: { type: 'string' },
          arrows: { type: 'array', items: { type: 'string' } },
          squares: { type: 'array', items: { type: 'string' } },
        },
        required: ['say', 'line', 'upto', 'arrows', 'squares'],
        additionalProperties: false,
      },
    },
  },
  required: ['idea', 'point', 'beats'],
  additionalProperties: false,
});

const side = (pos: Chess) => (pos.turn === 'white' ? 'White' : 'Black');
const other = (pos: Chess) => (pos.turn === 'white' ? 'Black' : 'White');

async function stakeFacts(db: DatabaseSync, pos: Chess, found: Look, best: EngineLine): Promise<string[]> {
  const out: string[] = [];
  for (const stake of found.stakes) {
    if (stake.kind === 'check') out.push(`${side(pos)} is in check.`);
    if (stake.kind === 'mate') out.push(`${side(pos)} has a forced checkmate, starting ${lineToSan(pos, best.pv, 1)}.`);
    if (stake.kind === 'win') out.push(`The engine's line for ${side(pos)} wins material (see line "best").`);
    if (stake.kind === 'recapture') out.push(`${other(pos)} has just captured, so ${side(pos)} is behind on material until it is won back.`);
    if (stake.kind === 'only') out.push('Every other move is clearly worse than the best one.');
    if (['mate-threat', 'hanging', 'threat'].includes(stake.kind)) {
      const threat = await threatLine(db, pos);
      if (!threat) continue;
      const plies = Math.max(1, punishLine(threat.pos, threat.line.pv).plies);
      const end = positionsAlong(threat.pos, threat.line.pv.slice(0, plies)).at(-1)!;
      const result = stake.kind === 'mate-threat' ? 'it would lead to checkmate' : `then ${materialBalance(end)}`;
      out.push(`What ${other(pos)} threatens: if it were ${other(pos)}'s move, ${other(pos)} would play ${lineToSan(threat.pos, threat.line.pv, plies)}, and ${result}`);
    }
    if (stake.kind === 'trap') {
      const tempting = found.natural.find((n) => n.san === stake.san)!;
      const [line] = await moveLine(db, pos, tempting.uci);
      out.push(`The most natural-looking move is ${stake.san}, and it fails: ${verdict(pos, tempting.uci, { cp: line.cp, pv: line.pv.slice(1) }, best).summary}`);
    }
  }
  return out.length ? out : ['Nothing is under threat and there is no material to win. The best move is a matter of improving the position.'];
}

async function shownLine(db: DatabaseSync, pos: Chess, line: string[]): Promise<string[]> {
  const cut = line.slice(0, TOLD_PLIES);
  if (!cut.length) return cut;
  await settle(db, positionsAlong(pos, cut).at(-1)!);
  const finished = finishedLine(db, pos, cut);
  await settle(db, positionsAlong(pos, finished).at(-1)!);
  return finished;
}

/** A course being sparred: the note keeps to its line rather than the engine's. */
export interface Course {
  name: string;
  /** The course's most played continuation after the move to suggest. */
  line: string[];
}

async function noteFacts(db: DatabaseSync, pos: Chess, found: Look, uci: string, course?: Course) {
  const best = await reviewLine(db, pos);
  const line = uci === best.uci ? best : (await moveLine(db, pos, uci))[0];
  const trap = course ? undefined : found.stakes.find((s) => s.kind === 'trap');
  const tempting = trap ? found.natural.find((n) => n.san === trap.san) : undefined;
  const temptingLine = tempting ? (await moveLine(db, pos, tempting.uci))[0] : undefined;
  if (course) positionsAlong(pos, [uci, ...course.line]);
  const lines = {
    played: course ? [uci, ...course.line] : await shownLine(db, pos, line.pv),
    better: temptingLine ? await shownLine(db, pos, temptingLine.pv) : [],
  };
  const after = play(pos, moveFromUci(pos, uci)).after;
  const facts = [
    `${side(pos)} to move, and the player is ${side(pos)}. ${pieceList(pos)}`,
    boardFacts('Now', pos),
    `WHAT IS AT STAKE:\n${(await stakeFacts(db, pos, found, best)).map((s) => `  - ${s}`).join('\n')}`,
    `THE HINT ALREADY GIVEN: "${found.hint}"`,
    course ? `COURSE: the player is sparring the ${course.name} course. Line "best" is the course's own line, not the engine's; any reply you mention must come from it.` : '',
    lineFacts(db, `LINE "best" (the move to suggest: ${lineToSan(pos, [uci])}${course ? ', then the course\'s most played moves' : ''})`, pos, lines.played, line.cp),
    temptingLine ? lineFacts(db, 'LINE "tempting" (a natural move that fails)', pos, lines.better, temptingLine.cp) : '',
    quietFacts(pos, after, uci),
  ].filter(Boolean).join('\n\n');
  return { facts, lines };
}

const toLine = (name: string) => (name === 'tempting' ? 'better' : 'played');

async function writeNote(db: DatabaseSync, pos: Chess, found: Look, uci: string, course?: Course): Promise<StoredNote> {
  const { facts, lines } = await noteFacts(db, pos, found, uci, course);
  const schema = noteSchema(lines.better.length ? ['best', 'tempting'] : ['best']);
  const write = async (feedback = '') => {
    const reply = await callClaude<{ idea: string; point: string; beats: RawBeat[] }>('sonnet', NOTE_SYSTEM, feedback ? `${facts}\n\n${feedback}` : facts, schema);
    const beats = resolveBeats(pos, lines, reply.beats.map((b) => ({ ...b, line: toLine(b.line) })), pos.turn);
    return { idea: reply.idea.trim(), point: reply.point.trim(), beats };
  };
  const complete = (n: { idea: string; point: string; beats: Beat[] }) => !!(n.idea && n.point && n.beats.length);
  let note = await write();
  if (!complete(note)) throw new Error('The coach came back with nothing to say');
  let problems: Problem[] = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    const says = [note.idea, note.point, ...note.beats.map((b) => b.say)];
    problems = [...aheadOfBoard({ before: pos, lines }, note.beats), ...(await criticise(facts, says)).filter((p) => p.severity === 'wrong')];
    if (!problems.length || attempt) break;
    const next = await write(`Your previous help was checked against the facts and these sentences are wrong:\n${problems.map((p) => `- "${p.sentence}": ${p.issue}`).join('\n')}\n` +
      `Previous help: ${JSON.stringify(says)}\nWrite it again so every sentence matches the facts. Drop any claim you cannot support.`);
    if (complete(next)) note = next;
  }
  return { ...note, problems, lines };
}

const writing = new Map<string, Promise<StoredNote>>();

function storedNote(db: DatabaseSync, pos: Chess, uci: string): StoredNote | undefined {
  ensureCoachSchema(db);
  const row = db.prepare('SELECT body FROM coach_notes WHERE epd = ? AND uci = ?').get(epd(pos), uci) as { body: string } | undefined;
  const note = row ? (JSON.parse(row.body) as Partial<StoredNote>) : undefined;
  return note?.point ? (note as StoredNote) : undefined;
}

const noteKey = (uci: string, course?: Course) => [uci, ...(course?.line ?? [])].join(' ');

/** Written once and kept. `uci` defaults to the engine's best move. */
export async function coachNote(db: DatabaseSync, fenText: string, options: { before?: string; rating?: number; uci?: string; course?: Course } = {}): Promise<Note & { uci: string; san: string }> {
  const pos = fromFen(fenText);
  const found = await look(db, fenText, options);
  const uci = options.uci ?? found.best.uci;
  const stored = noteKey(uci, options.course);
  const key = `${epd(pos)}|${stored}`;
  let note = storedNote(db, pos, stored);
  if (!note) {
    if (!writing.has(key)) {
      writing.set(key, writeNote(db, pos, found, uci, options.course).then((written) => {
        db.prepare('INSERT OR REPLACE INTO coach_notes (epd, uci, body) VALUES (?, ?, ?)').run(epd(pos), stored, JSON.stringify(written));
        return written;
      }).finally(() => writing.delete(key)));
    }
    note = await writing.get(key)!;
  }
  return { uci, san: play(pos, moveFromUci(pos, uci)).san, idea: note.idea, point: note.point, beats: note.beats, flagged: note.problems.length > 0 };
}

export function coachShow(db: DatabaseSync, fenText: string, uci: string, last: string | null = null, line: string[] = []): Show | null {
  const pos = fromFen(fenText);
  const note = storedNote(db, pos, [uci, ...line].join(' '));
  if (!note) return null;
  return {
    start: { ...boardView(pos), dests: {} }, last, beats: note.beats, flagged: note.problems.length > 0,
    lines: { played: frames(pos, note.lines.played), better: frames(pos, note.lines.better) },
  };
}

export type Mark = '' | 'inaccuracy' | 'mistake' | 'blunder';

export interface Judgement {
  mark: Mark;
  /** What the coach says about a mistake or blunder, to the player; empty for anything milder. */
  text: string;
  /** Leaving the course, or playing a mistake it knows. */
  course: string;
}

const MARKS: [number, Mark][] = [[15, 'blunder'], [10, 'mistake'], [5, 'inaccuracy']];

/** Marks a move the way game review does, and words a mistake or blunder for the player. */
export async function judge(db: DatabaseSync, beforeFen: string, uci: string, player: 'white' | 'black'): Promise<Judgement> {
  const before = fromFen(beforeFen);
  const after = play(before, moveFromUci(before, uci)).after;
  const best = await reviewLine(db, before);
  const reply = after.isEnd() ? { cp: after.isCheckmate() ? (after.turn === 'white' ? -10000 : 10000) : 0, pv: [] } : await reviewLine(db, after);
  const drop = Math.max(0, share(before, best.cp) - share(before, reply.cp));
  const mark = MARKS.find(([points]) => drop >= points)?.[1] ?? '';
  const course = courseNote(db, before, uci, player);
  if (mark !== 'mistake' && mark !== 'blunder') return { mark, text: '', course };
  return { mark, text: callout(verdict(before, uci, reply, best), mark, before.turn === player, before.turn), course };
}

export function courseNote(db: DatabaseSync, before: Chess, uci: string, player: 'white' | 'black'): string {
  const key = epd(before);
  const hit = db.prepare('SELECT opening FROM positions WHERE epd = ? ORDER BY LENGTH(path) DESC LIMIT 1').get(key) as { opening: string } | undefined;
  const name = hit && OPENINGS.find((o) => o.id === hit.opening)?.name;
  if (!hit || !name) return '';
  const moves = db.prepare('SELECT uci, san, kind, share FROM moves WHERE opening = ? AND from_epd = ?').all(hit.opening, key) as { uci: string; san: string; kind: MoveKind; share: number | null }[];
  const played = moves.find((m) => m.uci === uci);
  const mine = before.turn === player;
  if (played && isError(played.kind)) {
    return `${played.san} is a known mistake in the ${name} course${mine ? '.' : ', and the course shows how to punish it.'}`;
  }
  const sound = moves.filter((m) => !isError(m.kind)).sort((a, b) => (b.share ?? -1) - (a.share ?? -1))
    .map((m) => (m.share === null ? m.san : `${m.san} (${Math.round(m.share * 100)}%)`));
  if (played || !sound.length) return '';
  const plays = sound.length > 1 ? `${sound.slice(0, -1).join(', ')} or ${sound.at(-1)}` : sound[0];
  return `${mine ? 'You have' : `${side(before)} has`} left the ${name} course here, which plays ${plays}.`;
}

export function callout(v: Pick<Verdict, 'kind' | 'cost'>, mark: 'mistake' | 'blunder', mine: boolean, mover: 'white' | 'black'): string {
  const missedMate = v.kind === 'missed' && !v.cost;
  if (mine) {
    const was = `That was a ${mark}`;
    if (v.kind === 'mate') return `${was}: it allows a forced checkmate.`;
    if (v.kind === 'material') return `${was}: it loses ${v.cost}.`;
    if (missedMate) return `${was}: it misses a forced checkmate.`;
    if (v.kind === 'missed') return `${was}: it misses the chance to win ${v.cost}.`;
    return `${was}: it leaves your position ${mark === 'blunder' ? 'much ' : ''}worse, though it doesn't lose material straight away.`;
  }
  const did = `${mover === 'white' ? 'White' : 'Black'} has just ${mark === 'blunder' ? 'blundered' : 'made a mistake'}`;
  if (v.kind === 'mate') return `${did}: there is a forced checkmate for you now.`;
  if (v.kind === 'material') return `${did}: it loses ${v.cost}.`;
  if (missedMate) return `${did}, missing a forced checkmate.`;
  if (v.kind === 'missed') return `${did}, missing the chance to win ${v.cost}.`;
  return `${did}: their position is ${mark === 'blunder' ? 'much ' : ''}worse now.`;
}

const INACCURACY = 5;
const CENTRE = ['d4', 'e4', 'd5', 'e5'];
const PAWN_CENTRE = [...CENTRE, 'c4', 'c5', 'f4', 'f5'];

const fileOf = (sq: Square) => sq & 7;
const rankOf = (sq: Square) => sq >> 3;
const fromCentre = (sq: Square) => Math.max(Math.abs(fileOf(sq) - 3.5), Math.abs(rankOf(sq) - 3.5));

function passed(pos: Chess, sq: Square, color: Color): boolean {
  const ahead = color === 'white' ? 1 : -1;
  for (const enemy of pos.board.pawn.intersect(pos.board[color === 'white' ? 'black' : 'white'])) {
    if (Math.abs(fileOf(enemy) - fileOf(sq)) <= 1 && (rankOf(enemy) - rankOf(sq)) * ahead > 0) return false;
  }
  return true;
}

/** The legal moves of a kind a principle recommends, as UCI; none when the principle doesn't apply. */
export function movesOfKind(pos: Chess, kind: AdviceKind): string[] {
  const color = pos.turn;
  const own = pos.board[color];
  const pawns = (c: Color) => [...pos.board.pawn.intersect(pos.board[c])];
  if (kind === 'trade' && (color === 'white' ? 1 : -1) * materialPoints(pos) < 1) return [];
  if (kind === 'rook' && ![...pawns('white').map((sq) => passed(pos, sq, 'white')), ...pawns('black').map((sq) => passed(pos, sq, 'black'))].some(Boolean)) return [];
  const out = new Set<string>();
  for (const [from, dests] of pos.dests()) {
    const piece = pos.board.get(from)!;
    for (const to of dests) {
      const promotion = piece.role === 'pawn' && (rankOf(to) === 0 || rankOf(to) === 7) ? 'queen' as const : undefined;
      const move = play(pos, { from, to, promotion });
      const castles = move.san.startsWith('O-O');
      const target = castles ? undefined : pos.board.get(to);
      const fits =
        kind === 'castle' ? castles
        : kind === 'develop' ? (piece.role === 'knight' || piece.role === 'bishop') && HOME[color].includes(makeSquare(from))
        : kind === 'centre' ? (piece.role === 'pawn' ? PAWN_CENTRE : CENTRE).includes(makeSquare(to)) && !castles
        : kind === 'open-file' ? piece.role === 'rook' && fileOf(from) !== fileOf(to) && !pawns(color).some((sq) => fileOf(sq) === fileOf(to))
        : kind === 'piece' ? ['knight', 'bishop', 'rook', 'queen'].includes(piece.role)
        : kind === 'king-centre' ? piece.role === 'king' && !castles && fromCentre(to) < fromCentre(from)
        : kind === 'passed-pawn' ? piece.role === 'pawn' && passed(pos, from, color)
        : kind === 'trade' ? !!target && target.role !== 'pawn' && !own.has(to)
        : piece.role === 'rook';
      if (fits) out.add(move.uci);
    }
  }
  return [...out];
}

/** Whether a move of the kind is about as good as the engine's best here. */
async function soundKind(db: DatabaseSync, pos: Chess, kind: AdviceKind, best: EngineLine): Promise<boolean> {
  const moves = movesOfKind(pos, kind);
  if (!moves.length) return false;
  if (moves.includes(best.uci)) return true;
  const [line] = await cached(db, `sf:${REVIEW_DEPTH}:${fen(pos)}:${kind}`, () => sharedEngine().analyse(fen(pos), REVIEW_DEPTH, moves, 1));
  return !!line && share(pos, best.cp) - share(pos, line.cp) < INACCURACY;
}

/** The principles for this phase of the game that it's sound to give now, by their place in ADVICE. */
export async function soundAdvice(db: DatabaseSync, fenText: string): Promise<number[]> {
  const pos = fromFen(fenText);
  if (pos.isEnd()) return [];
  const best = await reviewLine(db, pos);
  const out: number[] = [];
  for (const [i, principle] of ADVICE[phaseOf(pos)].entries()) {
    if (!principle.kinds) out.push(i);
    else for (const kind of principle.kinds) if (await soundKind(db, pos, kind, best)) {
      out.push(i);
      break;
    }
  }
  return out;
}
