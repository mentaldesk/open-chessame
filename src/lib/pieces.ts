export const PIECE_SETS = [
  { id: 'painted', name: 'Painted classic', says: 'Birch and marble against obsidian, painted with moss and barnacles.' },
  { id: 'recoloured', name: 'Recoloured classic', says: 'Plain ivory and obsidian, the clearest at a glance.' },
] as const;

export type PieceSet = (typeof PIECE_SETS)[number]['id'];
export const isPieceSet = (id: unknown): id is PieceSet => PIECE_SETS.some((s) => s.id === id);
