import { cardinal, decimal, ordinal, year } from './numbers.ts';

// Ported from misaki's English G2P (https://github.com/hexgrad/misaki, Apache-2.0), with word rules in place of spaCy's tags.

type Entry = string | Record<string, string | null>;
type Dictionary = Map<string, Entry>;

export interface Lexicon {
  british: boolean;
  golds: Dictionary;
  silvers: Dictionary;
}

export interface Token {
  text: string;
  tag: string;
  whitespace: string;
  phonemes: string | null;
  isHead: boolean;
  alias: string | null;
  stress: number | null;
  currency: string | null;
  numFlags: string;
  prespace: boolean;
}

interface Context {
  futureVowel: boolean | null;
  futureTo: boolean;
}

/** Says a word the lexicon doesn't know. */
export type Fallback = (token: Token) => string | null;

const chars = (s: string) => new Set(s);
const DIPHTHONGS = chars('AIOQWYʤʧ');
const SUBTOKEN = /^['‘’]+|\p{Lu}(?=\p{Lu}\p{Ll})|(?:^-)?(?:\d?[,.]?\d)+|[-_]+|['‘’]{2,}|\p{L}*?(?:['‘’]\p{L})*?\p{Ll}(?=\p{Lu})|\p{L}+(?:['‘’]\p{L})*|[^-_\p{L}'‘’\d]|['‘’]+$/gu;
const SUBTOKEN_JUNKS = chars("',-._‘’/");
const PUNCTS = chars(';:,.!?—…"“”');
const NON_QUOTE_PUNCTS = chars(';:,.!?—…');
const PUNCT_TAGS = new Set(['.', ',', '-LRB-', '-RRB-', '``', '""', "''", ':', '$', '#', 'NFP']);
const PUNCT_TAG_PHONEMES: Record<string, string> = { '-LRB-': '(', '-RRB-': ')', '``': '“', '""': '”', "''": '”' };
const CONSONANTS = chars('bdfhjklmnpstvwzðŋɡɹɾʃʒʤʧθ');
const US_TAUS = chars('AIOWYiuæɑəɛɪɹʊʌ');
const CURRENCIES: Record<string, [string, string]> = { $: ['dollar', 'cent'], '£': ['pound', 'pence'], '€': ['euro', 'cent'] };
const ORDINALS = new Set(['st', 'nd', 'rd', 'th']);
const SYMBOLS: Record<string, string> = { '%': 'percent', '&': 'and', '+': 'plus', '@': 'at' };
const PRIMARY = 'ˈ';
const SECONDARY = 'ˌ';
const VOWELS = chars('AIOQWYaiuæɑɒɔəɛɜɪʊʌᵻ');

const isAlpha = (s: string) => /^\p{L}+$/u.test(s);
const isDigit = (s: string) => /^[0-9]+$/.test(s);
const lexiconOrds = (s: string) => /^[A-Za-z'-]*$/.test(s);
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
const hasStress = (ps: string) => ps.includes(PRIMARY) || ps.includes(SECONDARY);
const hasVowel = (ps: string) => [...ps].some((c) => VOWELS.has(c));
const stressWeight = (ps: string) => [...ps].reduce((sum, c) => sum + (DIPHTHONGS.has(c) ? 2 : 1), 0);

function growDictionary(entries: Record<string, Entry>): Dictionary {
  const grown: Dictionary = new Map();
  for (const [k, v] of Object.entries(entries)) {
    if (k.length < 2) continue;
    if (k === k.toLowerCase()) {
      if (k !== capitalize(k)) grown.set(capitalize(k), v);
    } else if (k === capitalize(k.toLowerCase())) grown.set(k.toLowerCase(), v);
  }
  for (const [k, v] of Object.entries(entries)) grown.set(k, v);
  return grown;
}

export function lexicon(british: boolean, gold: Record<string, Entry>, silver: Record<string, Entry>): Lexicon {
  return { british, golds: growDictionary(gold), silvers: growDictionary(silver) };
}

function restress(ps: string): string {
  const ips = [...ps].map((p, i) => ({ at: i as number, p }));
  ips.forEach((ip, i) => {
    if (ip.p !== PRIMARY && ip.p !== SECONDARY) return;
    const vowel = ips.findIndex((v, j) => j >= i && VOWELS.has(v.p));
    ip.at = vowel - 0.5;
  });
  return ips.sort((a, b) => a.at - b.at).map((ip) => ip.p).join('');
}

export function applyStress(ps: string | null, stress: number | null): string | null {
  if (stress === null || ps === null) return ps;
  if (stress < -1) return ps.replaceAll(PRIMARY, '').replaceAll(SECONDARY, '');
  if (stress === -1 || ((stress === 0 || stress === -0.5) && ps.includes(PRIMARY))) return ps.replaceAll(SECONDARY, '').replaceAll(PRIMARY, SECONDARY);
  if ([0, 0.5, 1].includes(stress) && !hasStress(ps)) return hasVowel(ps) ? restress(SECONDARY + ps) : ps;
  if (stress >= 1 && !ps.includes(PRIMARY) && ps.includes(SECONDARY)) return ps.replaceAll(SECONDARY, PRIMARY);
  if (stress > 1 && !hasStress(ps)) return hasVowel(ps) ? restress(PRIMARY + ps) : ps;
  return ps;
}

function parentTag(tag: string): string {
  if (tag.startsWith('VB')) return 'VERB';
  if (tag.startsWith('NN')) return 'NOUN';
  if (tag.startsWith('ADV') || tag.startsWith('RB')) return 'ADV';
  if (tag.startsWith('ADJ') || tag.startsWith('JJ')) return 'ADJ';
  return tag;
}

type Found = string | null;

class Words {
  private lex: Lexicon;

  constructor(lex: Lexicon) {
    this.lex = lex;
  }

  private get british() {
    return this.lex.british;
  }

  private nnp(word: string): Found {
    const letters = [...word].filter(isAlpha).map((c) => this.lex.golds.get(c.toUpperCase()));
    if (letters.some((l) => typeof l !== 'string')) return null;
    const ps = applyStress(letters.join(''), 0)!;
    const at = ps.lastIndexOf(SECONDARY);
    return at < 0 ? ps : ps.slice(0, at) + PRIMARY + ps.slice(at + 1);
  }

  private gold(word: string): string {
    return this.lex.golds.get(word) as string;
  }

  private specialCase(word: string, tag: string, stress: number | null, ctx: Context): Found | undefined {
    if (word in SYMBOLS) return this.lookup(SYMBOLS[word], '', null, ctx);
    if (word.replace(/^\.+|\.+$/g, '').includes('.') && isAlpha(word.replaceAll('.', '')) && Math.max(...word.split('.').map((p) => p.length)) < 3) return this.nnp(word);
    if (word === 'a' || word === 'A') return tag === 'DT' ? 'ɐ' : 'ˈA';
    if (['am', 'Am', 'AM'].includes(word)) {
      if (tag.startsWith('NN')) return this.nnp(word);
      if (ctx.futureVowel === null || word !== 'am' || (stress && stress > 0)) return this.gold('am');
      return 'ɐm';
    }
    if (['an', 'An', 'AN'].includes(word)) return word === 'AN' && tag.startsWith('NN') ? this.nnp(word) : 'ɐn';
    if (word === 'I' && tag === 'PRP') return `${SECONDARY}I`;
    if (['by', 'By', 'BY'].includes(word) && parentTag(tag) === 'ADV') return 'bˈI';
    if (word === 'to' || word === 'To' || (word === 'TO' && (tag === 'TO' || tag === 'IN'))) return ctx.futureVowel === null ? this.gold('to') : ctx.futureVowel ? 'tʊ' : 'tə';
    if (word === 'in' || word === 'In' || (word === 'IN' && tag !== 'NNP')) return (ctx.futureVowel === null || tag !== 'IN' ? PRIMARY : '') + 'ɪn';
    if (word === 'the' || word === 'The' || (word === 'THE' && tag === 'DT')) return ctx.futureVowel === true ? 'ði' : 'ðə';
    if (tag === 'IN' && /^vs\.?$/i.test(word)) return this.lookup('versus', '', null, ctx);
    if (['used', 'Used', 'USED'].includes(word)) {
      const used = this.lex.golds.get('used') as Record<string, string>;
      return (tag === 'VBD' || tag === 'JJ') && ctx.futureTo ? used.VBD : used.DEFAULT;
    }
    return undefined;
  }

  isKnown(word: string): boolean {
    if (this.lex.golds.has(word) || word in SYMBOLS || this.lex.silvers.has(word)) return true;
    if (!isAlpha(word) || !lexiconOrds(word)) return false;
    if (word.length === 1) return true;
    if (word === word.toUpperCase() && this.lex.golds.has(word.toLowerCase())) return true;
    return word.slice(1) === word.slice(1).toUpperCase();
  }

  lookup(word: string, tag: string, stress: number | null, ctx: Context | null): Found {
    let nnp = false;
    if (word === word.toUpperCase() && !this.lex.golds.has(word)) {
      word = word.toLowerCase();
      nnp = tag === 'NNP';
    }
    let ps: Entry | null | undefined = this.lex.golds.get(word);
    if (ps === undefined && !nnp) ps = this.lex.silvers.get(word);
    if (ps && typeof ps === 'object') {
      if (ctx && ctx.futureVowel === null && 'None' in ps) tag = 'None';
      else if (!(tag in ps)) tag = parentTag(tag);
      ps = tag in ps ? ps[tag] : ps.DEFAULT;
    }
    if (ps == null || (nnp && !ps.includes(PRIMARY))) {
      const spelled = this.nnp(word);
      if (spelled !== null) return spelled;
    }
    return applyStress(ps ?? null, stress);
  }

  private s(stem: Found): Found {
    if (!stem) return null;
    if ('ptkfθ'.includes(stem.at(-1)!)) return `${stem}s`;
    if ('szʃʒʧʤ'.includes(stem.at(-1)!)) return `${stem}${this.british ? 'ɪ' : 'ᵻ'}z`;
    return `${stem}z`;
  }

  stemS(word: string, tag: string, stress: number | null, ctx: Context | null): Found {
    if (word.length < 3 || !word.endsWith('s')) return null;
    let stem: string;
    if (!word.endsWith('ss') && this.isKnown(word.slice(0, -1))) stem = word.slice(0, -1);
    else if ((word.endsWith("'s") || (word.length > 4 && word.endsWith('es') && !word.endsWith('ies'))) && this.isKnown(word.slice(0, -2))) stem = word.slice(0, -2);
    else if (word.length > 4 && word.endsWith('ies') && this.isKnown(word.slice(0, -3) + 'y')) stem = word.slice(0, -3) + 'y';
    else return null;
    return this.s(this.lookup(stem, tag, stress, ctx));
  }

  private ed(stem: Found): Found {
    if (!stem) return null;
    const last = stem.at(-1)!;
    if ('pkfθʃsʧ'.includes(last)) return `${stem}t`;
    if (last === 'd') return `${stem}${this.british ? 'ɪ' : 'ᵻ'}d`;
    if (last !== 't') return `${stem}d`;
    if (this.british || stem.length < 2) return `${stem}ɪd`;
    if (US_TAUS.has(stem.at(-2)!)) return `${stem.slice(0, -1)}ɾᵻd`;
    return `${stem}ᵻd`;
  }

  stemEd(word: string, tag: string, stress: number | null, ctx: Context | null): Found {
    if (word.length < 4 || !word.endsWith('d')) return null;
    let stem: string;
    if (!word.endsWith('dd') && this.isKnown(word.slice(0, -1))) stem = word.slice(0, -1);
    else if (word.length > 4 && word.endsWith('ed') && !word.endsWith('eed') && this.isKnown(word.slice(0, -2))) stem = word.slice(0, -2);
    else return null;
    return this.ed(this.lookup(stem, tag, stress, ctx));
  }

  private ing(stem: Found): Found {
    if (!stem) return null;
    if (this.british) {
      if ('əː'.includes(stem.at(-1)!)) return null;
    } else if (stem.length > 1 && stem.at(-1) === 't' && US_TAUS.has(stem.at(-2)!)) return `${stem.slice(0, -1)}ɾɪŋ`;
    return `${stem}ɪŋ`;
  }

  stemIng(word: string, tag: string, stress: number | null, ctx: Context | null): Found {
    if (word.length < 5 || !word.endsWith('ing')) return null;
    let stem: string;
    if (word.length > 5 && this.isKnown(word.slice(0, -3))) stem = word.slice(0, -3);
    else if (this.isKnown(word.slice(0, -3) + 'e')) stem = word.slice(0, -3) + 'e';
    else if (word.length > 5 && /([bcdgklmnprstvxz])\1ing$|cking$/.test(word) && this.isKnown(word.slice(0, -4))) stem = word.slice(0, -4);
    else return null;
    return this.ing(this.lookup(stem, tag, stress, ctx));
  }

  word(word: string, tag: string, stress: number | null, ctx: Context): Found {
    const special = this.specialCase(word, tag, stress, ctx);
    if (special !== undefined && special !== null) return special;
    const wl = word.toLowerCase();
    if (
      word.length > 1 && isAlpha(word.replaceAll("'", '')) && word !== wl && (tag !== 'NNP' || word.length > 7) &&
      !this.lex.golds.has(word) && !this.lex.silvers.has(word) && (word === word.toUpperCase() || word.slice(1) === word.slice(1).toLowerCase()) &&
      (this.lex.golds.has(wl) || this.lex.silvers.has(wl) || [this.stemS, this.stemEd, this.stemIng].some((fn) => fn.call(this, wl, tag, stress, ctx)))
    ) word = wl;
    if (this.isKnown(word)) return this.lookup(word, tag, stress, ctx);
    if (word.endsWith("s'") && this.isKnown(word.slice(0, -2) + "'s")) return this.lookup(word.slice(0, -2) + "'s", tag, stress, ctx);
    if (word.endsWith("'") && this.isKnown(word.slice(0, -1))) return this.lookup(word.slice(0, -1), tag, stress, ctx);
    return this.stemS(word, tag, stress, ctx) ?? this.stemEd(word, tag, stress, ctx) ?? this.stemIng(word, tag, stress ?? 0.5, ctx);
  }

  private static isCurrency(word: string) {
    if (!word.includes('.')) return true;
    if (word.split('.').length > 2) return false;
    const cents = word.split('.')[1];
    return cents.length < 3 || /^0+$/.test(cents);
  }

  number(word: string, currency: string | null, isHead: boolean, numFlags: string): Found {
    const suffix = /[a-z']+$/.exec(word)?.[0] ?? null;
    if (suffix) word = word.slice(0, -suffix.length);
    const result: Found[] = [];
    if (word.startsWith('-')) {
      result.push(this.lookup('minus', '', null, null));
      word = word.slice(1);
    }
    const extend = (num: string, first = true, escape = false) => {
      const splits = (escape ? num : cardinal(Number(num))).split(/[^a-z]+/);
      splits.forEach((w, i) => {
        if (w !== 'and' || numFlags.includes('&')) {
          if (first && i === 0 && splits.length > 1 && w === 'one' && numFlags.includes('a')) result.push('ə');
          else result.push(this.lookup(w, '', w === 'point' ? -2 : null, null));
        } else if (w === 'and' && numFlags.includes('n') && result.length) result[result.length - 1] += 'ən';
      });
    };
    if (isDigit(word) && suffix && ORDINALS.has(suffix)) extend(ordinal(Number(word)), true, true);
    else if (!result.length && word.length === 4 && !(currency && currency in CURRENCIES) && isDigit(word)) extend(year(Number(word)), true, true);
    else if (!isHead && !word.includes('.')) {
      const num = word.replaceAll(',', '');
      if (num[0] === '0' || num.length > 3) for (const n of num) extend(n, false);
      else if (num.length === 3 && !num.endsWith('00')) {
        extend(num[0]);
        if (num[1] === '0') {
          result.push(this.lookup('O', '', -2, null));
          extend(num[2], false);
        } else extend(num.slice(1), false);
      } else extend(num);
    } else if (word.split('.').length > 2 || !isHead) {
      let first = true;
      for (const num of word.replaceAll(',', '').split('.')) {
        if (!num) continue;
        if (num[0] === '0' || (num.length !== 2 && [...num.slice(1)].some((n) => n !== '0'))) for (const n of num) extend(n, false);
        else extend(num, first);
        first = false;
      }
    } else if (currency && currency in CURRENCIES && Words.isCurrency(word)) {
      let pairs = word.replaceAll(',', '').split('.').slice(0, 2).map((num, i) => [num ? Number(num) : 0, CURRENCIES[currency][i]] as const);
      if (pairs.length > 1) {
        if (pairs[1][0] === 0) pairs = pairs.slice(0, 1);
        else if (pairs[0][0] === 0) pairs = pairs.slice(1);
      }
      pairs.forEach(([num, unit], i) => {
        if (i > 0) result.push(this.lookup('and', '', null, null));
        extend(String(num), i === 0);
        result.push(Math.abs(num) !== 1 && unit !== 'pence' ? this.stemS(`${unit}s`, '', null, null) : this.lookup(unit, '', null, null));
      });
    } else {
      let words: string;
      if (isDigit(word)) words = cardinal(Number(word));
      else if (!word.includes('.')) words = suffix && ORDINALS.has(suffix) ? ordinal(Number(word.replaceAll(',', ''))) : cardinal(Number(word.replaceAll(',', '')));
      else {
        const plain = word.replaceAll(',', '');
        words = plain[0] === '.' ? `point ${[...plain.slice(1)].map((n) => cardinal(Number(n))).join(' ')}` : decimal(plain);
      }
      extend(words, true, true);
    }
    if (!result.length || result.some((r) => r === null)) return null;
    const joined = result.join(' ');
    if (suffix === 's' || suffix === "'s") return this.s(joined);
    if (suffix === 'ed' || suffix === "'d") return this.ed(joined);
    if (suffix === 'ing') return this.ing(joined);
    return joined;
  }

  private appendCurrency(ps: string, currency: string | null) {
    if (!currency || !(currency in CURRENCIES)) return ps;
    const name = this.stemS(`${CURRENCIES[currency][0]}s`, '', null, null);
    return name ? `${ps} ${name}` : ps;
  }

  static isNumber(word: string, isHead: boolean) {
    if (![...word].some((c) => isDigit(c))) return false;
    const suffix = ['ing', "'d", 'ed', "'s", ...ORDINALS, 's'].find((s) => word.endsWith(s));
    if (suffix) word = word.slice(0, -suffix.length);
    return [...word].every((c, i) => isDigit(c) || c === ',' || c === '.' || (isHead && i === 0 && c === '-'));
  }

  phonemes(tk: Token, ctx: Context): Found {
    const word = (tk.alias ?? tk.text).replaceAll('‘', "'").replaceAll('’', "'").normalize('NFKC');
    const stress = word === word.toLowerCase() ? null : word === word.toUpperCase() ? 2 : 0.5;
    const ps = this.word(word, tk.tag, stress, ctx);
    if (ps !== null) return applyStress(this.appendCurrency(ps, tk.currency), tk.stress);
    if (Words.isNumber(word, tk.isHead)) return applyStress(this.number(word, tk.currency, tk.isHead, tk.numFlags), tk.stress);
    return null;
  }
}

const wordSet = (s: string) => new Set(s.split(' '));
const DETERMINERS = wordSet("a an the this that these those every each no its his her their my your our any some another whose");
const VERB_BEFORE = wordSet("to will won't can cannot can't could should would must may might do does did don't doesn't didn't let's");
const PREPOSITIONS = wordSet('of in on at by for with from to into onto behind after before against like than as and or but');
const CLAUSE_BEFORE = wordSet('is was are were so means mean shows show says say sure now except given such proves ensures note notice see sees saw knowing');
const NOUN_BEFORE = wordSet('move moves bishop bishops knight knights rook rooks queen king pawn pawns piece pieces square squares line lines plan idea trade check tempo gambit mistake capture threat structure file diagonal one something anything everything nothing way point reason fact');
const SUBJECT_AFTER = wordSet("the white black it it's this these those black's white's no neither both there he she they you we i his her its their every each a an after if when once even");
const PARTICLE_BEFORE = wordSet('jump jumps jumped jumping tuck tucks tucked tucking shut shuts cash cashes cashing lock locks locked hem hems hemmed box boxed come comes came fit fits sink sinks dig digs digging settle settles slot slots wall walled pen penned stuck keep keeps kept');
const PARTICLE_AFTER = wordSet('with on behind at for after and before by to from as too again here there');

function punctTag(text: string): string {
  if (/^[.!?]+$/.test(text)) return '.';
  if (text === ',') return ',';
  if (text === '(' || text === '[' || text === '{') return '-LRB-';
  if (text === ')' || text === ']' || text === '}') return '-RRB-';
  if (text === '"' || text === '“') return '``';
  if (text === '”') return "''";
  if (text in CURRENCIES) return '$';
  if (text === '#') return '#';
  return ':';
}

function wordTag(word: string, previous: string | undefined, next: string | undefined): string {
  if (isDigit(word.replaceAll(/[,.]/g, ''))) return 'CD';
  const lower = word.toLowerCase();
  const before = previous?.toLowerCase();
  const after = next?.toLowerCase();
  if (lower === 'a' || lower === 'an' || lower === 'the') return 'DT';
  if (lower === 'in') return before && PARTICLE_BEFORE.has(before) && (!after || PARTICLE_AFTER.has(after)) ? 'RP' : 'IN';
  if (lower === 'to') return 'TO';
  if (word === 'I') return 'PRP';
  if (lower === 'that' || lower === "that's") {
    const clause = (after && SUBJECT_AFTER.has(after)) || (before && (CLAUSE_BEFORE.has(before) || NOUN_BEFORE.has(before)));
    return clause ? 'IN' : 'DT';
  }
  if (after === 'of' || (before && DETERMINERS.has(before))) return 'NN';
  if (before && VERB_BEFORE.has(before)) return 'VB';
  if (before && !PREPOSITIONS.has(before) && lower.endsWith('s') && !lower.endsWith('ss')) return 'VBZ';
  return '';
}

const OPENERS = /^[“"(\[{$£€¿¡#]/;
const CLOSERS = /[.,:;!?…"”)\]}—–]$/;

/** Splits text into words and punctuation the way spaCy would for misaki, with a rough tag for each. */
export function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  const make = (text: string, tag: string): Token => ({ text, tag, whitespace: '', phonemes: null, isHead: true, alias: null, stress: null, currency: null, numFlags: '', prespace: false });
  const wordTokens = new Set<Token>();
  for (const [, chunk, space] of text.matchAll(/(\S+)(\s*)/g)) {
    for (let core of chunk.split(/([—–…]|--+)/).filter(Boolean)) {
      const before: Token[] = [];
      const after: Token[] = [];
      while (core.length > 1 && OPENERS.test(core)) {
        before.push(make(core[0], punctTag(core[0])));
        core = core.slice(1);
      }
      while (core.length > 1 && CLOSERS.test(core)) {
        after.unshift(make(core.at(-1)!, punctTag(core.at(-1)!)));
        core = core.slice(0, -1);
      }
      const word = /[\p{L}\p{N}]/u.test(core);
      before.push(make(core, word ? '' : punctTag(core)));
      if (word) wordTokens.add(before.at(-1)!);
      tokens.push(...before, ...after);
    }
    tokens.at(-1)!.whitespace = space;
  }
  const neighbour = (tk: Token | undefined) => (tk && wordTokens.has(tk) ? tk.text : undefined);
  tokens.forEach((tk, i) => {
    if (wordTokens.has(tk)) tk.tag = wordTag(tk.text, neighbour(tokens[i - 1]), neighbour(tokens[i + 1]));
  });
  return tokens;
}

function mergeTokens(tokens: Token[], unk: string | null = null): Token {
  const stresses = new Set(tokens.map((t) => t.stress).filter((s) => s !== null));
  const currencies = tokens.map((t) => t.currency).filter((c): c is string => c !== null);
  let phonemes: string | null = null;
  if (unk !== null) {
    phonemes = '';
    for (const tk of tokens) {
      if (tk.prespace && phonemes && !/\s$/.test(phonemes) && tk.phonemes) phonemes += ' ';
      phonemes += tk.phonemes ?? unk;
    }
  }
  const weight = (t: Token) => [...t.text].reduce((s, c) => s + (c === c.toLowerCase() ? 1 : 2), 0);
  return {
    text: tokens.slice(0, -1).map((t) => t.text + t.whitespace).join('') + tokens.at(-1)!.text,
    tag: tokens.reduce((best, t) => (weight(t) > weight(best) ? t : best)).tag,
    whitespace: tokens.at(-1)!.whitespace,
    phonemes,
    isHead: tokens[0].isHead,
    alias: null,
    stress: stresses.size === 1 ? [...stresses][0] : null,
    currency: currencies.length ? currencies.sort().at(-1)! : null,
    numFlags: [...new Set(tokens.flatMap((t) => [...t.numFlags]))].sort().join(''),
    prespace: tokens[0].prespace,
  };
}

function retokenize(tokens: Token[]): (Token | Token[])[] {
  const words: (Token | Token[])[] = [];
  let currency: string | null = null;
  tokens.forEach((token, i) => {
    const tks = token.alias === null && token.phonemes === null
      ? [...token.text.matchAll(SUBTOKEN)].map(([t]) => ({ ...token, text: t, whitespace: '', isHead: true, prespace: false }))
      : [token];
    tks.at(-1)!.whitespace = token.whitespace;
    tks.forEach((tk, j) => {
      if (tk.alias === null && tk.phonemes === null) {
        if (tk.tag === '$' && tk.text in CURRENCIES) {
          currency = tk.text;
          tk.phonemes = '';
        } else if (tk.tag === ':' && (tk.text === '-' || tk.text === '–')) {
          tk.phonemes = '—';
        } else if (PUNCT_TAGS.has(tk.tag) && !/^[a-z]+$/.test(tk.text.toLowerCase())) {
          tk.phonemes = PUNCT_TAG_PHONEMES[tk.tag] ?? [...tk.text].filter((c) => PUNCTS.has(c)).join('');
        } else if (currency !== null) {
          if (tk.tag !== 'CD') currency = null;
          else if (j + 1 === tks.length && (i + 1 === tokens.length || tokens[i + 1].tag !== 'CD')) tk.currency = currency;
        } else if (j > 0 && j < tks.length - 1 && tk.text === '2' && isAlpha(tks[j - 1].text.at(-1)! + tks[j + 1].text[0])) {
          tk.alias = 'to';
        }
      }
      const last = words.at(-1);
      if (tk.alias !== null || tk.phonemes !== null) words.push(tk);
      else if (Array.isArray(last) && !last.at(-1)!.whitespace) {
        tk.isHead = false;
        last.push(tk);
      } else words.push(tk.whitespace ? tk : [tk]);
    });
  });
  return words.map((w) => (Array.isArray(w) && w.length === 1 ? w[0] : w));
}

function tokenContext(ctx: Context, ps: string | null, token: Token): Context {
  let futureVowel = ctx.futureVowel;
  if (ps) {
    const c = [...ps].find((c) => VOWELS.has(c) || CONSONANTS.has(c) || NON_QUOTE_PUNCTS.has(c));
    if (c !== undefined) futureVowel = NON_QUOTE_PUNCTS.has(c) ? null : VOWELS.has(c);
  }
  const futureTo = token.text === 'to' || token.text === 'To' || (token.text === 'TO' && (token.tag === 'TO' || token.tag === 'IN'));
  return { futureVowel, futureTo };
}

function resolveTokens(tokens: Token[]) {
  const text = tokens.slice(0, -1).map((t) => t.text + t.whitespace).join('') + tokens.at(-1)!.text;
  const kinds = new Set([...text].filter((c) => !SUBTOKEN_JUNKS.has(c)).map((c) => (isAlpha(c) ? 0 : isDigit(c) ? 1 : 2)));
  const prespace = text.includes(' ') || text.includes('/') || kinds.size > 1;
  tokens.forEach((tk, i) => {
    if (tk.phonemes === null) {
      if (i === tokens.length - 1 && NON_QUOTE_PUNCTS.has(tk.text)) tk.phonemes = tk.text;
      else if ([...tk.text].every((c) => SUBTOKEN_JUNKS.has(c))) tk.phonemes = '';
    } else if (i > 0) tk.prespace = prespace;
  });
  if (prespace) return;
  const indices = tokens.flatMap((tk, i) => (tk.phonemes ? [{ primary: tk.phonemes.includes(PRIMARY), weight: stressWeight(tk.phonemes), i }] : []));
  if (indices.length === 2 && tokens[indices[0].i].text.length === 1) {
    const tk = tokens[indices[1].i];
    tk.phonemes = applyStress(tk.phonemes, -0.5);
    return;
  }
  if (indices.length < 2 || indices.filter((x) => x.primary).length <= Math.floor((indices.length + 1) / 2)) return;
  const weakest = indices.sort((a, b) => Number(a.primary) - Number(b.primary) || a.weight - b.weight || a.i - b.i).slice(0, Math.floor(indices.length / 2));
  for (const { i } of weakest) tokens[i].phonemes = applyStress(tokens[i].phonemes, -0.5);
}

/** The text's words, each with the phonemes Kokoro should say for it. */
export function phonemize(text: string, lex: Lexicon, fallback?: Fallback, unk = ''): Token[] {
  const words = new Words(lex);
  const groups = retokenize(tokenize(text));
  let ctx: Context = { futureVowel: null, futureTo: false };
  for (let i = groups.length - 1; i >= 0; i--) {
    const w = groups[i];
    if (!Array.isArray(w)) {
      if (w.phonemes === null) w.phonemes = words.phonemes(w, ctx);
      if (w.phonemes === null && fallback) w.phonemes = fallback(w);
      ctx = tokenContext(ctx, w.phonemes, w);
      continue;
    }
    let [left, right] = [0, w.length];
    let shouldFallback = false;
    while (left < right) {
      const span = w.slice(left, right);
      const tk = span.some((t) => t.alias !== null || t.phonemes !== null) ? null : mergeTokens(span);
      const ps = tk ? words.phonemes(tk, ctx) : null;
      if (ps !== null && tk) {
        w[left].phonemes = ps;
        for (const x of w.slice(left + 1, right)) x.phonemes = '';
        ctx = tokenContext(ctx, ps, tk);
        right = left;
        left = 0;
      } else if (left + 1 < right) left++;
      else {
        right--;
        const last = w[right];
        if (last.phonemes === null) {
          if ([...last.text].every((c) => SUBTOKEN_JUNKS.has(c))) last.phonemes = '';
          else if (fallback) {
            shouldFallback = true;
            break;
          }
        }
        left = 0;
      }
    }
    if (shouldFallback) {
      w[0].phonemes = fallback!(mergeTokens(w));
      for (const x of w.slice(1)) x.phonemes = '';
    } else resolveTokens(w);
  }
  return groups.map((w) => {
    const tk = Array.isArray(w) ? mergeTokens(w, unk) : w;
    if (tk.phonemes) tk.phonemes = tk.phonemes.replaceAll('ɾ', 'T').replaceAll('ʔ', 't');
    return tk;
  });
}

export const phonemeString = (tokens: Token[], unk = '') => tokens.map((t) => (t.phonemes ?? unk) + t.whitespace).join('');
