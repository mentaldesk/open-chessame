const PIECE: Record<string, string> = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight' };

const MOVE = /O-O-O[+#]?|O-O[+#]?|(?<![A-Za-z0-9])(?:\.\.\.)?([KQRBN])?([a-h])?([1-8])?(x)?([a-h][1-8])(?:=([QRBN]))?([+#])?(?![A-Za-z0-9])/g;

export interface Mention {
  /** The move as written, without check marks: "cxb5". A bare square is listed too, as it may be a pawn move. */
  san: string;
  /** Where it starts in the spoken text, counted in characters that are not spaces. */
  at: number;
}

const solid = (text: string) => text.replace(/\s/g, '').length;

/** Chess notation rewritten the way a coach would say it, with where each move is said. */
export function spokenWithMoves(text: string): { text: string; mentions: Mention[] } {
  const plain = text.replace(/\b\d+\.(?:\.\.)?\s*/g, '').replace(/…/g, '');
  const mentions: Mention[] = [];
  let out = '';
  let from = 0;
  for (const m of plain.matchAll(MOVE)) {
    out += plain.slice(from, m.index);
    from = m.index + m[0].length;
    const [all, piece, file, rank, takes, to, promo, check] = m;
    mentions.push({ san: all.replace(/^\.\.\.|[+#]$/g, ''), at: solid(out) });
    if (all.startsWith('O-O')) out += all.startsWith('O-O-O') ? 'castles queenside' : 'castles kingside';
    else if (!piece && !takes && !promo && !check) out += to;
    else {
      out += [
        piece ? PIECE[piece] : '',
        `${file ?? ''}${rank ?? ''}`,
        takes ? 'takes' : '',
        to,
        promo ? `promoting to a ${PIECE[promo]}` : '',
        check === '#' ? 'checkmate' : check ? 'check' : '',
      ].filter(Boolean).join(' ');
    }
  }
  out += plain.slice(from);
  return { text: out.replace(/\s{2,}/g, ' ').trim(), mentions };
}

export const spoken = (text: string) => spokenWithMoves(text).text;
