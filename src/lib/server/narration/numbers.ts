const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const SCALES: [number, string][] = [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand']];
const ORDINAL: Record<string, string> = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };

function belowThousand(n: number): string {
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  const tail = rest < 20 ? ONES[rest] : TENS[Math.floor(rest / 10)] + (rest % 10 ? `-${ONES[rest % 10]}` : '');
  if (!hundreds) return tail;
  return `${ONES[hundreds]} hundred` + (rest ? ` and ${tail}` : '');
}

/** An integer in words, as num2words writes it: "one hundred and five". */
export function cardinal(n: number): string {
  if (n < 0) return `minus ${cardinal(-n)}`;
  if (n < 1000) return belowThousand(n);
  const parts: string[] = [];
  let rest = n;
  for (const [size, name] of SCALES) {
    if (rest < size) continue;
    parts.push(`${cardinal(Math.floor(rest / size))} ${name}`);
    rest %= size;
  }
  if (rest) parts.push(rest < 100 ? `and ${belowThousand(rest)}` : belowThousand(rest));
  return parts.join(' ');
}

export function ordinal(n: number): string {
  const words = cardinal(n);
  return words.replace(/(\w+)$/, (last) => ORDINAL[last] ?? (last.endsWith('y') ? `${last.slice(0, -1)}ieth` : `${last}th`));
}

export function year(n: number): string {
  const [high, low] = [Math.floor(n / 100), n % 100];
  if (high === 0 || (high % 10 === 0 && low < 10) || high >= 100) return cardinal(n);
  return `${cardinal(high)} ${low === 0 ? 'hundred' : low < 10 ? `oh-${cardinal(low)}` : cardinal(low)}`;
}

export function decimal(text: string): string {
  const [whole, fraction] = text.split('.');
  return `${cardinal(Number(whole))} point ${[...fraction].map((d) => ONES[Number(d)]).join(' ')}`;
}
