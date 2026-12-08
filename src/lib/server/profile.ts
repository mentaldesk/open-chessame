import { themeOf, unexplained } from '../themes.ts';
import type { DatabaseSync } from 'node:sqlite';
import { aiReady } from './ai.ts';
import { ensureGamesSchema } from './games.ts';

export interface Profile {
  games: number;
  byColor: { color: string; games: number; wins: number; losses: number; draws: number }[];
  /** Your slips per game, by stage of the game. */
  phases: { phase: string; inaccuracies: number; mistakes: number; blunders: number }[];
  /** A rough sort of your mistakes and blunders by what went wrong. */
  patterns: { theme: string; name: string; advice: string; count: number }[];
}

export function profile(db: DatabaseSync): Profile {
  ensureGamesSchema(db);
  const mine = "((m.ply % 2 = 1) = (g.color = 'white'))";
  const byColor = db.prepare(`SELECT color, COUNT(*) AS games, SUM(result = 'win') AS wins, SUM(result = 'loss') AS losses, SUM(result = 'draw') AS draws
    FROM games WHERE moves <> '' AND result <> 'unfinished' GROUP BY color`).all() as Profile['byColor'];
  const games = byColor.reduce((sum, c) => sum + c.games, 0);
  const phases = db.prepare(`SELECT CASE WHEN m.ply <= 20 THEN 'Moves 1 to 10' WHEN m.ply <= 50 THEN 'Moves 11 to 25' ELSE 'Move 26 on' END AS phase,
      SUM(m.mark = 'inaccuracy') AS inaccuracies, SUM(m.mark = 'mistake') AS mistakes, SUM(m.mark = 'blunder') AS blunders
    FROM game_moves m JOIN games g ON g.id = m.game_id WHERE ${mine} GROUP BY 1 ORDER BY MIN(m.ply)`).all() as Profile['phases'];
  const hasThemes = db.prepare("SELECT 1 FROM pragma_table_info('game_slips') WHERE name = 'theme'").get();
  const rows = (hasThemes ? db.prepare(`SELECT s.theme, COUNT(*) AS count
    FROM game_slips s JOIN game_moves m ON m.game_id = s.game_id AND m.ply = s.ply JOIN games g ON g.id = s.game_id
    WHERE ${mine} AND m.mark IN ('mistake', 'blunder') GROUP BY 1 ORDER BY s.theme IS NULL, 2 DESC`).all() : []) as { theme: string | null; count: number }[];
  const patterns = rows.map(({ theme, count }) => {
    const { id, name, advice } = theme ? themeOf(theme) : unexplained(aiReady(db));
    return { theme: id, name, advice, count };
  });
  return { games, byColor, phases, patterns };
}
