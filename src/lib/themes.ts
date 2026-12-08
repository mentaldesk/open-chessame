/** What went wrong in a mistake, named so it says what to practise. */
export const THEMES = [
  { id: 'hanging', name: 'Left a piece or pawn undefended', advice: 'Before you move, check what the move stops defending and what your opponent can simply take.' },
  { id: 'fork', name: 'Walked into a fork or double attack', advice: 'Look for one enemy move that attacks two of your pieces at once, knights and queens above all.' },
  { id: 'pin', name: 'Fell for a pin or skewer', advice: 'Watch for your pieces lined up on a file, rank or diagonal with something more valuable behind.' },
  { id: 'discovered', name: 'Allowed a discovered attack', advice: 'When an enemy piece stands in front of a bishop, rook or queen, ask what happens when it moves away.' },
  { id: 'defender', name: 'Removed or overloaded a defender', advice: 'Count what each of your pieces is defending before you move it or let it be traded.' },
  { id: 'trapped', name: 'Got a piece trapped', advice: 'Before a piece goes deep into enemy territory, find its way back.' },
  { id: 'exchange', name: 'Came out behind in a series of captures', advice: 'Count attackers and defenders on the square, and the value of what comes off, before starting a trade.' },
  { id: 'king', name: 'Exposed your king', advice: 'Be slow to move the pawns in front of your king, and take checks and open lines towards it seriously.' },
  { id: 'mate', name: 'Allowed checkmate', advice: 'When your king is short of squares, check every enemy check before you move.' },
  { id: 'missed', name: 'Missed a tactic that won material or mated', advice: 'Each move, look at every check and capture you have before settling for a quiet move.' },
  { id: 'threat', name: 'Ignored a threat', advice: 'Ask what your opponent’s last move is threatening before you carry on with your own plan.' },
  { id: 'slipped', name: 'Let an advantage slip', advice: 'When you are ahead, look for the simplest move that keeps what you have: trade pieces, stop counterplay.' },
  { id: 'passive', name: 'Played a passive or planless move', advice: 'Give each move a job: develop a piece, improve your worst piece, or fight for a key square.' },
  { id: 'pawns', name: 'Weakened your pawns or gave up the centre', advice: 'Pawn moves cannot be taken back. Check which squares the pawn stops guarding.' },
  { id: 'other', name: 'Something else', advice: 'Open the game to see what happened.' },
] as const;

export type ThemeId = (typeof THEMES)[number]['id'];
export const themeOf = (id: string | null | undefined) => THEMES.find((t) => t.id === id) ?? THEMES.at(-1)!;

/** Stands in for a cause until the coach has explained the mistake. */
export const unexplained = (ai: boolean) => ({
  id: 'unexplained',
  name: 'Not explained yet',
  advice: ai
    ? 'The coach is still explaining these. Each one moves to its cause once it is explained.'
    : 'The AI coach names what went wrong in each mistake. Set one up in Profile.',
});
