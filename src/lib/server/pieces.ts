import type { DatabaseSync } from 'node:sqlite';
import { type PieceSet, isPieceSet } from '../pieces.ts';
import { getSetting, setSetting } from './progress.ts';

export function pieceSet(db: DatabaseSync): PieceSet {
  const set = getSetting(db, 'pieces');
  return isPieceSet(set) ? set : 'painted';
}

export const setPieceSet = (db: DatabaseSync, set: PieceSet) => setSetting(db, 'pieces', set);
