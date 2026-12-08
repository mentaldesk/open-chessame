import { epd, moveFromSan, play, startPosition } from './chess.ts';

export interface Opening {
  id: string;
  name: string;
  /** The moves that define the opening, in SAN from the starting position. */
  trunk: string[];
  /** Named lines in the Lichess openings table whose name starts with this belong to the opening. */
  namePrefix: string;
  /** The side the opening is named for; the course is told mainly from this side. */
  side: 'white' | 'black';
}

const o = (id: string, name: string, trunk: string, namePrefix: string, side: 'white' | 'black'): Opening =>
  ({ id, name, trunk: trunk.split(' '), namePrefix, side });

export const OPENINGS: Opening[] = [
  o('italian', 'Italian Game', 'e4 e5 Nf3 Nc6 Bc4', 'Italian Game', 'white'),
  o('ruy-lopez', 'Ruy Lopez', 'e4 e5 Nf3 Nc6 Bb5', 'Ruy Lopez', 'white'),
  o('scotch', 'Scotch Game', 'e4 e5 Nf3 Nc6 d4', 'Scotch Game', 'white'),
  o('philidor', 'Philidor Defence', 'e4 e5 Nf3 d6', 'Philidor Defense', 'black'),
  o('petrov', 'Petrov Defence', 'e4 e5 Nf3 Nf6', "Petrov's Defense", 'black'),
  o('vienna', 'Vienna Game', 'e4 e5 Nc3', 'Vienna Game', 'white'),
  o('kings-gambit', "King's Gambit", 'e4 e5 f4', "King's Gambit", 'white'),
  o('sicilian', 'Sicilian Defence', 'e4 c5', 'Sicilian Defense', 'black'),
  o('alapin', 'Alapin Sicilian', 'e4 c5 c3', 'Sicilian Defense: Alapin Variation', 'white'),
  o('smith-morra', 'Smith-Morra Gambit', 'e4 c5 d4 cxd4 c3', 'Sicilian Defense: Smith-Morra Gambit', 'white'),
  o('closed-sicilian', 'Closed Sicilian', 'e4 c5 Nc3 Nc6 g3', 'Sicilian Defense: Closed', 'white'),
  o('grand-prix', 'Grand Prix Attack', 'e4 c5 Nc3 Nc6 f4', 'Sicilian Defense: Grand Prix Attack', 'white'),
  o('french', 'French Defence', 'e4 e6', 'French Defense', 'black'),
  o('caro-kann', 'Caro-Kann Defence', 'e4 c6', 'Caro-Kann Defense', 'black'),
  o('scandinavian', 'Scandinavian Defence', 'e4 d5', 'Scandinavian Defense', 'black'),
  o('pirc', 'Pirc Defence', 'e4 d6 d4 Nf6', 'Pirc Defense', 'black'),
  o('alekhine', 'Alekhine Defence', 'e4 Nf6', 'Alekhine Defense', 'black'),
  o('queens-gambit', "Queen's Gambit", 'd4 d5 c4', "Queen's Gambit", 'white'),
  o('slav', 'Slav Defence', 'd4 d5 c4 c6', 'Slav Defense', 'black'),
  o('london', 'London System', 'd4 d5 Bf4', "Queen's Pawn Game: Accelerated London System", 'white'),
  o('london-indian', 'London System against 1... Nf6', 'd4 Nf6 Bf4', 'Indian Defense: Accelerated London System', 'white'),
  o('kings-indian', "King's Indian Defence", 'd4 Nf6 c4 g6', "King's Indian Defense", 'black'),
  o('grunfeld', 'Grünfeld Defence', 'd4 Nf6 c4 g6 Nc3 d5', 'Grünfeld Defense', 'black'),
  o('nimzo-indian', 'Nimzo-Indian Defence', 'd4 Nf6 c4 e6 Nc3 Bb4', 'Nimzo-Indian Defense', 'black'),
  o('catalan', 'Catalan Opening', 'd4 Nf6 c4 e6 g3', 'Catalan Opening', 'white'),
  o('dutch', 'Dutch Defence', 'd4 f5', 'Dutch Defense', 'black'),
  o('englund', 'Englund Gambit', 'd4 e5', 'Englund Gambit', 'black'),
  o('english', 'English Opening', 'c4', 'English Opening', 'white'),
];

export function getOpening(id: string): Opening {
  const opening = OPENINGS.find((o) => o.id === id);
  if (!opening) throw new Error(`Unknown opening "${id}". Known: ${OPENINGS.map((o) => o.id).join(', ')}`);
  return opening;
}

let starts: Map<string, Opening> | undefined;

/** Each opening keyed by the position its defining moves reach. */
export function openingStarts(): Map<string, Opening> {
  if (starts) return starts;
  starts = new Map();
  for (const opening of OPENINGS) {
    let pos = startPosition();
    for (const san of opening.trunk) pos = play(pos, moveFromSan(pos, san)).after;
    starts.set(epd(pos), opening);
  }
  return starts;
}
