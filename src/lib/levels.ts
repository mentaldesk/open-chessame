export interface Level {
  level: number;
  /** The Lichess rating of the players Maia imitates. */
  rating: number;
}

export const LEVELS: Level[] = Array.from({ length: 16 }, (_, i) => ({ level: i + 1, rating: 400 + 100 * i }));

export const levelName = (level: number) => (LEVELS[level - 1] ? `Maia ${LEVELS[level - 1].rating}` : 'Maia');

export function movesText(sans: string[], startPly = 0): string {
  return sans.map((san, i) => {
    const ply = startPly + i + 1;
    return (ply % 2 === 1 ? `${(ply + 1) / 2}. ` : i === 0 ? `${ply / 2}... ` : '') + san;
  }).join(' ');
}

const SEA = ['The Rockpool Child', 'The Bait Digger', 'The Oyster Girl', 'The Beachcomber', 'The Gull Keeper', 'The Mudlark', 'The Wrecker', 'The Eelwife', 'The Drowned Sailor', 'The Selkie', 'The Tide Witch', 'The Siren', 'The Kraken Priest', 'The Abyssal Knight', 'The Drowned Queen', 'The Old Man of the Sea'];
const FOREST = ['The Acorn Child', 'The Berry Picker', 'The Owlet Keeper', 'The Charcoal Burner', 'The Shepherd', 'The Beekeeper', 'The Poacher', 'The Herbwife', 'The Ranger', 'The Druid', 'The Moss Witch', 'The Sporewarden', 'The Briar Knight', 'The Dryad', 'The Green Man', 'The Elder Treant'];

/** Who you face at a level: the sea when you play White, the forest when you play Black. */
export function opponent(level: number, you: 'white' | 'black') {
  const realm = you === 'white' ? 'sea' : 'forest';
  return { name: (realm === 'sea' ? SEA : FOREST)[level - 1] ?? 'Maia', portrait: `/theme/opponents/${realm}-${String(level).padStart(2, '0')}.webp` };
}
