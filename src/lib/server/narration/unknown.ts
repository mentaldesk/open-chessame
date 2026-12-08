import { applyStress, type Fallback, type Lexicon, phonemize } from './g2p.ts';
import { cardinal } from './numbers.ts';
import { sounds } from './spelling.ts';

/** Openings, players and chess words the dictionaries lack, in misaki's American notation, with the British where it isn't the palm vowel. */
const CHESS: Record<string, string | [string, string]> = {
  airier: 'ˈɛɹiəɹ', alapin: 'ˈæləpɪn', alekhine: 'ˈæləkˌin', allgaier: 'ˈɑlɡIəɹ', anand: 'ˈɑnənd', anderssen: 'ˈændəɹsən',
  aronian: 'əɹˈOniən', benko: 'bˈɛŋkO', blackmar: 'blˈækmɑɹ', bogo: 'bˈOɡO', bogoljubov: 'bˌOɡəljˈubɔf', botvinnik: ['bɑtvˈinɪk', 'bɒtvˈiːnɪk'],
  breyer: 'bɹˈIəɹ', bronstein: ['bɹˈɑnstIn', 'bɹˈɒnstIn'], capablanca: 'kˌɑpəblˈɑŋkə', carls: 'kˈɑɹlz', carlsen: 'kˈɑɹlsən', caro: 'kˈɑɹO',
  caruana: 'kˌɑɹuˈɑnə', chebanenko: 'ʧˌɛbənˈɛŋkO', chigorin: 'ʧɪɡˈɔɹɪn', colle: ['kˈɑlə', 'kˈɒlə'], cozio: 'kˈOtsiO', diemer: 'dˈiməɹ',
  dragadorf: 'dɹˈæɡədˌɔɹf', englund: 'ˈɛŋɡlənd', euwe: 'ˈɜvə', evans: 'ˈɛvənz', falkbeer: 'fˈɑlkbˌɪɹ', fegatello: 'fˌɛɡətˈɛlO',
  fianchettoed: 'fˌiənkˈɛtOd', fianchettoes: 'fˌiənkˈɛtOz', firouzja: 'fɪɹˈuʒə', fischer: 'fˈɪʃəɹ', geller: 'ɡˈɛləɹ',
  giuoco: 'ʤˈwOkO', grischuk: 'ɡɹˈɪʃʊk', grob: ['ɡɹˈɑb', 'ɡɹˈɒb'], grünfeld: 'ɡɹˈunfɛld', gruenfeld: 'ɡɹˈunfɛld', grunfeld: 'ɡɹˈunfɛld',
  gukesh: 'ɡˈukɛʃ', happier: 'hˈæpiəɹ', hemmed: 'hˈɛmd', ivanchuk: 'ˌivənʧˈuk', jaenisch: 'jˈAnɪʃ', jobava: 'ʤObˈɑvə',
  kalashnikov: 'kəlˈæʃnɪkɔf', kan: 'kˈæn', kann: 'kˈɑn', karpov: 'kˈɑɹpɔf', kasparov: 'kˈæspəɹɔf', kieseritzky: 'kˌizəɹˈɪtski',
  kmoch: ['kmˈɔk', 'kmˈɒk'], korchnoi: 'kˈɔɹʧnY', kramnik: 'kɹˈɑmnɪk', lange: 'lˈɑŋə', larsen: 'lˈɑɹsən', lasker: 'lˈæskəɹ', lopez: 'lˈOpɛz',
  löwenthal: 'lˈOvəntˌɑl', lowenthal: 'lˈOvəntˌɑl', maróczy: 'mˈɑɹOtsi', maroczy: 'mˈɑɹOtsi', middlegame: 'mˈɪdᵊlɡˌAm',
  mikenas: 'mɪkˈAnəs', milner: 'mˈɪlnəɹ', morozevich: 'mˌɔɹəzˈAvɪʧ', morphy: 'mˈɔɹfi', morra: 'mˈɔɹə', muzio: 'mˈutsiO',
  najdorf: 'nˈIdɔɹf', nakamura: 'nˌɑkəmˈʊɹə', nepomniachtchi: 'nˌɛpəmnjˈɑʧi', nimzo: 'nˈɪmzO', nimzovich: 'nˈɪmzOvɪʧ',
  nimzowitsch: 'nˈɪmzOvɪʧ', panov: 'pˈɑnɔf', paulsen: 'pˈWlsən', payoff: 'pˈAˌɔf', pelikan: 'pˈɛlɪkˌæn', petroff: 'pˈɛtɹɔf',
  petrosian: 'pˌɛtɹˈOsiən', petrov: 'pˈɛtɹɔf', philidor: 'fˈɪlɪdɔɹ', pirc: 'pˈɪɹts', polgar: 'pˈOlɡɑɹ', polugaevsky: ['pˌɑluɡəˈɛfski', 'pˌɒluːɡəˈɛfski'],
  ponziani: ['pˌɑnziˈɑni', 'pˌɒnziˈɑːni'], prix: 'pɹˈi', ragozin: 'ɹəɡˈOzɪn', rauzer: 'ɹˈWzəɹ', réti: 'ɹˈAti', reti: 'ɹˈAti', retaken: 'ɹitˈAkən',
  richter: 'ɹˈɪktəɹ', rossolimo: ['ɹˌɑsəlˈimO', 'ɹˌɒsəlˈiːmQ'], rubinstein: 'ɹˈubɪnstˌIn', ruy: 'ɹˈui', scheveningen: 'skˈAvənɪŋən',
  schlechter: 'ʃlˈɛktəɹ', schliemann: 'ʃlˈimən', shirov: 'ʃˈiɹɔf', smyslov: 'smˈɪslɔf', sokolsky: ['səkˈɔlski', 'səkˈɒlski'], sozin: 'sˈOzɪn',
  spassky: 'spˈæski', spielmann: 'spˈilmən', steinitz: 'stˈInɪts', sveshnikov: 'svˈɛʃnɪkɔf', svidler: 'svˈɪdləɹ',
  taimanov: 'tˈImənɔf', tarrasch: 'tˈɑɹɑʃ', tartakower: 'tˌɑɹtəkˈOvəɹ', topalov: ['tˈɑpəlɔf', 'tˈɒpəlɒf'], torre: 'tˈɔɹA', traxler: 'tɹˈæksləɹ',
  trompowsky: ['tɹɑmpˈɔfski', 'tɹɒmpˈɒfski'], uncastled: 'ʌnkˈæsᵊld', undevelops: 'ˌʌndɪvˈɛləps', valencian: 'vəlˈɛnsiən', velimirovic: 'vˌɛlɪmˈiɹəvɪʧ',
  veresov: 'vˈɛɹəsɔf', winawer: 'vˈɪnəvəɹ', zaitsev: 'zˈItsɛf', zukertort: 'zˈukəɹtˌɔɹt', zwischenzug: 'tsvˈɪʃəntsˌuk',
};

const BRITISH_R: Record<string, string> = { ɑ: 'ɑː', ɔ: 'ɔː', ɛ: 'ɛː', ɪ: 'ɪə', ʊ: 'ʊə', ɜ: 'ɜː', ə: 'ə' };

/** Misaki's American notation turned into its British one, near enough for words the British dictionaries lack. */
export function toBritish(us: string, palm = false): string {
  return us
    .replace(/[ɾT]/g, 't')
    .replaceAll('ᵻ', 'ɪ')
    .replace(/([ɑɔɛɪʊɜə])ɹ(?![ˈˌ]?[AIOWYaiuæɑəɛɪʊʌɔɜ])/g, (_, v: string) => BRITISH_R[v])
    .replaceAll('O', 'Q')
    .replaceAll('æ', 'a')
    .replace(/ɑ(?!ː)/g, palm ? 'ɑː' : 'ɒ')
    .replace(/ɔ(?=[fθŋs])/g, 'ɒ')
    .replace(/ɔ(?!ː)/g, 'ɔː')
    .replaceAll('iə', 'ɪə')
    .replace(/i(?![ːə]|$|\s)/g, 'iː')
    .replace(/u(?!ː)/g, 'uː');
}

/** Says words the lexicon lacks: chess names from a list, compounds a part at a time, and anything else from its spelling. */
export function unknownWords(lex: Lexicon): Fallback {
  const accent = (us: string) => (lex.british ? toBritish(us) : us);
  const known = (part: string) => {
    const tokens = phonemize(part, lex);
    return tokens.every((t) => t.phonemes !== null) ? tokens.map((t) => t.phonemes + t.whitespace).join('').trim() : null;
  };
  const say = (part: string): string => {
    if (/^\d+$/.test(part)) return known(cardinal(Number(part))) ?? '';
    const listed = CHESS[part.toLowerCase()];
    if (Array.isArray(listed)) return listed[lex.british ? 1 : 0];
    if (listed) return lex.british ? toBritish(listed, true) : listed;
    const possessive = /^(.+)['’]s$/.exec(part);
    if (possessive) {
      const stem = say(possessive[1]);
      return stem + (/[szʃʒʧʤ]$/.test(stem) ? 'ɪz' : /[ptkfθ]$/.test(stem) ? 's' : 'z');
    }
    if (!/[aeiouy]/i.test(part)) return known([...part.toUpperCase()].join(' ')) ?? '';
    return known(part) ?? accent(applyStress(sounds(part), 2) ?? '');
  };
  return (token) => {
    const parts = token.text.split(/[-–\s]+|(?<=\p{L})(?=\d)|(?<=\d)(?=\p{L})/u).filter((p) => /[\p{L}\d]/u.test(p));
    return parts.map(say).filter(Boolean).join(' ') || null;
  };
}
