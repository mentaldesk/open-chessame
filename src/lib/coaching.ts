export interface CoachLevel {
  level: number;
  name: string;
  says: string;
}

export const COACH_LEVELS: CoachLevel[] = [
  { level: 0, name: 'Off', says: 'Says nothing. Game review afterwards works as usual.' },
  { level: 1, name: 'On request', says: 'Says nothing until you press Help.' },
  {
    level: 2, name: 'Offers help',
    says: 'Offers help when you seem stuck and something is at stake, gives general advice for the phase of the game, and says when a blunder has just been played.',
  },
  {
    level: 3, name: 'Talks you through',
    says: 'As Offers help, and comments on moves as they are played, calls out mistakes, and warns of danger before you move.',
  },
];

export const DEFAULT_COACH_LEVEL = 1;
export const DEFAULT_OFFER_AFTER = 60;

export const coachLevel = (value: unknown): number =>
  COACH_LEVELS.some((l) => l.level === Number(value)) ? Number(value) : DEFAULT_COACH_LEVEL;

export const offerAfter = (value: unknown): number => {
  const seconds = Math.round(Number(value));
  return Number.isFinite(seconds) && seconds >= 10 && seconds <= 600 ? seconds : DEFAULT_OFFER_AFTER;
};

export const HELP_STEPS = ['hint', 'idea', 'move'] as const;

/** What the coach gave away before a move, least first. */
export const HELP = ['warning', 'hint', 'takeback', 'idea', 'move'] as const;
export type Help = (typeof HELP)[number];

export const isHelp = (value: unknown): value is Help => HELP.includes(value as Help);

export const moreHelp = (a: Help | undefined, b: Help): Help => (a && HELP.indexOf(a) > HELP.indexOf(b) ? a : b);

/** Help after which a course move still counts as Sparred, though not as Proven. */
export const SPARRING_HELP: Help[] = ['warning', 'hint', 'takeback'];

/** What a move played after this help can count towards. */
export const counts = (help: Help | undefined) => ({ sparred: !help || SPARRING_HELP.includes(help), proven: !help });

export const HELP_NAME: Record<Help, string> = { warning: 'a danger warning', hint: 'a hint', takeback: 'a take-back', idea: 'the idea', move: 'the move' };

export type Phase = 'opening' | 'middlegame' | 'endgame';

/** The kinds of move a principle recommends; one that only cautions recommends none. */
export type AdviceKind = 'castle' | 'develop' | 'centre' | 'open-file' | 'piece' | 'king-centre' | 'passed-pawn' | 'trade' | 'rook';

export interface Principle {
  text: string;
  kinds?: AdviceKind[];
}

export const ADVICE: Record<Phase, Principle[]> = {
  opening: [
    { text: 'Remember, the goal of the opening is to take control of the centre and develop your four minor pieces.', kinds: ['centre', 'develop'] },
    { text: 'Castle early: it keeps your king safe and brings a rook towards the centre.', kinds: ['castle'] },
    { text: "Try not to move the same piece twice in the opening, unless it's in danger or wins something." },
    { text: 'Be wary of bringing your queen out early, where it can be chased around with tempo.' },
  ],
  middlegame: [
    { text: 'In the middlegame, look at every check, capture and threat, for both sides, before you move.' },
    { text: "Before choosing your move, ask what your opponent's last move is trying to do." },
    { text: 'Put your rooks on open files, where they can reach the other side of the board.', kinds: ['open-file'] },
    { text: 'Find your worst-placed piece and give it a better square.', kinds: ['piece'] },
  ],
  endgame: [
    { text: "In the endgame, bring your king towards the centre: it's a strong piece now.", kinds: ['king-centre'] },
    { text: 'Passed pawns should be pushed, with your pieces behind them.', kinds: ['passed-pawn'] },
    { text: "When you're ahead in material, trade pieces, not pawns.", kinds: ['trade'] },
    { text: "Rooks belong behind passed pawns, yours or your opponent's.", kinds: ['rook'] },
  ],
};

/** Your own moves in a phase between two pieces of general advice. */
export const ADVICE_EVERY = 8;

const plyOf = (fen: string) => {
  const [, turn, , , , move] = fen.split(' ');
  return 2 * (Number(move) - 1) + (turn === 'b' ? 1 : 0);
};

/** A coach key is `before|uci` for a move, or ends in the FEN of the position it is about. */
const reached = (key: string) => (key.includes('|') ? plyOf(key.split('|')[0]) + 1 : plyOf(key.slice(key.lastIndexOf(':') + 1)));

/** Whether taking back the move keyed `taken` also takes away what the coach keyed `key`: that move, or a position after it. */
export const goneWith = (key: string, taken: string) => reached(key) > plyOf(taken.split('|')[0]);
