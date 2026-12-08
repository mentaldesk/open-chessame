/** Where a square sits on the board, as an inline style for a cell in an overlay layer. */
export function cellStyle(square: number, orientation: 'white' | 'black'): string {
  const file = square & 7, rank = square >> 3;
  const [col, row] = orientation === 'white' ? [file, 7 - rank] : [7 - file, rank];
  return `left:${col * 12.5}%;top:${row * 12.5}%`;
}

/** The square under a pointer, or undefined off the board. */
export function squareAt(e: PointerEvent, board: HTMLElement, orientation: 'white' | 'black'): number | undefined {
  const r = board.getBoundingClientRect();
  const col = Math.floor(((e.clientX - r.left) / r.width) * 8), row = Math.floor(((e.clientY - r.top) / r.height) * 8);
  if (col < 0 || col > 7 || row < 0 || row > 7) return undefined;
  return orientation === 'white' ? (7 - row) * 8 + col : row * 8 + 7 - col;
}
