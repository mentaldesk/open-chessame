export type MoveKind = 'trunk' | 'main' | 'variant' | 'mistake' | 'blunder' | 'punish';

/** A bad move the course teaches how to punish. */
export const isError = (kind: MoveKind | undefined) => kind === 'blunder' || kind === 'mistake';

export interface Explanation {
  idea: string;
  gives_up: string;
  opponent_view: string;
  punish: string;
  quiz_question: string;
  quiz_answer: string;
}

export interface TreeMove {
  uci: string;
  san: string;
  from: string;
  to: string;
  kind: MoveKind;
  level: number;
  ply: number;
  share: number | null;
  /** Centipawns after the move, from White's point of view. */
  eval: number;
  loss: number;
  /** The engine's best line after the move, in UCI. */
  pv: string[];
  explanation: Explanation | null;
  /** The coach has spoken beats for this move. */
  narrated: boolean;
  flagged: boolean;
  /** 0 unseen, 1 seen, 2 understood, 3 recalled, 4 sparred, 5 proven. */
  mastery: number;
  by: 'white' | 'black';
  /** A move worth knowing by heart for the side that plays it: a sound move, or the first move of a punishment. */
  learnable: boolean;
  /** A learnable move for the side being studied. */
  card: boolean;
}

export interface TreePosition {
  fen: string;
  turn: 'white' | 'black';
  check: boolean;
  name: string | null;
  dests: Record<string, string[]>;
  /** UCI moves from the starting position. */
  path: string[];
}

export type BoardPosition = Pick<TreePosition, 'fen' | 'turn' | 'check' | 'dests'>;

export interface Tree {
  opening: { id: string; name: string };
  side: 'white' | 'black';
  root: string;
  /** Position after the moves that define the opening. */
  start: string;
  positions: Record<string, TreePosition>;
  /** Positions where another opening's course takes over. */
  links: Record<string, { id: string; name: string }>;
  moves: Record<string, TreeMove[]>;
  levels: number;
}

export const MASTERY = ['Unseen', 'Seen', 'Understood', 'Recalled', 'Sparred', 'Proven'] as const;

export interface Tally {
  games: number;
  wins: number;
  draws: number;
}

/** A move reached in the player's own games, with how those games ended. */
export interface PlayedNode extends Tally {
  san: string;
  ids: string[];
  name?: string;
  course?: { id: string; name: string };
  children: PlayedNode[];
}

export type BeatLine = 'played' | 'better';

export interface Shape {
  orig: string;
  dest?: string;
  brush: 'green' | 'red' | 'yellow';
}

/** One thing the coach says, with what the board shows while it is said. */
export interface Beat {
  say: string;
  line: BeatLine;
  /** The move of that line the board has reached, or -1 for the position before it. */
  step: number;
  shapes: Shape[];
}
