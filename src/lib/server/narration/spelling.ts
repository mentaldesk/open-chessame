// Letter-to-sound rules adapted from HeadTTS (https://github.com/met4citizen/HeadTTS), which takes them from
// NRL Report 7948 (Elovitz et al., 1976).
//
// MIT License
//
// Copyright (c) 2025 Mika Suominen
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in all
// copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.

const RULES: Record<string, string[]> = {
  A: [
    '[A] =AX', ' [ARE] =AA R', ' [AR]O=AX R', '[AR]#=EH R', ' ^[AS]#=EY S', '[A]WA=AX', '[AW]=AO', ' :[ANY]=EH N IY',
    '[A]^+#=EY', '#:[ALLY]=AX L IY', ' [AL]#=AX L', '[AGAIN]=AX G EH N', '#:[AG]E=IH JH', '[A]^+:#=AE', ':[A]^+ =EY', '[A]^%=EY',
    ' [ARR]=AX R', '[ARR]=AE R', ' :[AR] =AA R', '[AR] =ER', '[AR]=AA R', '[AIR]=EH R', '[AI]=EY', '[AY]=EY', '[AU]=AO',
    '#:[AL] =AX L', '#:[ALS] =AX L Z', '[ALK]=AO K', '[AL]^=AO L', ' :[ABLE]=EY B AX L', '[ABLE]=AX B AX L', '[ANG]+=EY N JH', '[A]=AE',
  ],
  B: [' [BE]^#=B IH1', '[BEING]=B IH', ' [BOTH] =B OW1 TH', ' [BUS]#=B IH1 Z', '[BUIL]=B IH L', '[B]=B'],
  C: [' [CH]^=K', '^E[CH]=K', '[CH]=CH', ' S[CI]#=S AY1', '[CI]A=SH', '[CI]O=SH', '[CI]EN=SH', '[C]+=S', '[CK]=K', '[COM]%=K AH M', '[C]=K'],
  D: ['#:[DED] =D IH D', '.E[D] =D', '#^:E[D] =T', ' [DE]^#=D IH1', ' [DO] =D UW1', ' [DOES]=D AH Z', ' [DOING]=D UW IH NX', ' [DOW]=D AW1', '[DU]A=JH UW1', '[D]=D'],
  E: [
    '#:[E] =', "'^:[E] =", ' :[E] =IY', '#[ED] =D', '#:[E]D =', '[EV]ER=EH V', '[E]^%=IY', '[ERI]#=IY R IY', '[ERI]=EH R IH',
    '#:[ER]#=ER', '[ER]#=EH R', '[ER]=ER', ' [EVEN]=IY V EH N', '#:[E]W=', '@[EW]=UW', '[EW]=Y UW', '[E]O=IY', '#:&[ES] =IH Z',
    '#:[E]S =', '#:[ELY] =L IY', '#:[EMENT]=M EH N T', '[EFUL]=F UH L', '[EE]=IY', '[EARN]=ER N', ' [EAR]^=ER', '[EAD]=EH D', '#:[EA] =IY AX',
    '[EA]SU=EH', '[EA]=IY', '[EIGH]=EY', '[EI]=IY', ' [EYE]=AY', '[EY]=IY', '[EU]=Y UW', '[E]=EH',
  ],
  F: ['[FUL]=F UH1 L', '[F]=F'],
  G: ['[GIV]=G IH V', ' [G]I^=G', '[GE]T=G EH', 'SU[GGES]=G JH EH S', '[GG]=G', ' B#[G]=G', '[G]+=JH', '[GREAT]=G R EY T', '#[GH]=', '[G]=G'],
  H: [' [HAV]=HH AE V', ' [HERE]=HH IY R', ' [HOUR]=AW ER', '[HOW]=HH AW', '[H]#=HH', '[H]='],
  I: [
    ' [IN]=IH N', ' [I] =AY', '[IN]D=AY N', '[IER]=IY ER', '#:R[IED] =IY D', '[IED] =AY D', '[IEN]=IY EH N', '[IE]T=AY EH',
    ' :[I]%=AY', '[I]%=IY', '[IE]=IY', '[I]^+:#=IH', '[IR]#=AY R', '[IZ]%=AY Z', '[IS]%=AY Z', '[I]D%=AY', '+^[I]^+=IH',
    '[I]T%=AY', '#^:[I]^+=IH', '[I]^+=AY', '[IR]=ER', '[IGH]=AY', '[ILD]=AY L D', '[IGN] =AY N', '[IGN]^=AY N', '[IGN]%=AY N',
    '[IQUE]=IY K', '[I]=IH',
  ],
  J: ['[J]=JH'],
  K: [' [K]N=', '[K]=K'],
  L: ['[LO]C#=L OW1', 'L[L]=', '#^:[L]%=AX L', '[LEAD]=L IY D', '[L]=L'],
  M: ['[MOV]=M UW V', '[M]=M'],
  N: ['E[NG]+=N JH', '[NG]R=NX G', '[NG]#=NX G', '[NGL]%=NX G AX L', '[NG]=NX', '[NK]=NX K', ' [NOW] =N AW1', '[N]=N'],
  O: [
    '[OF] =AX V', '[OROUGH]=ER OW', '#:[OR] =ER', '#:[ORS] =ER Z', '[OR]=AO R', ' [ONE]=W AH N', '[OW]=OW', ' [OVER]=OW V ER',
    '[OV]=AH V', '[O]^%=OW', '[O]^EN=OW', '[O]^I#=OW', '[OL]D=OW L', '[OUGHT]=AO T', '[OUGH]=AH F', ' [OU]=AW', 'H[OU]S#=AW',
    '[OUS]=AX S', '[OUR]=AO R', '[OULD]=UH D', '^[OU]^L=AH', '[OUP]=UW P', '[OU]=AW', '[OY]=OY', '[OING]=OW IH NX', '[OI]=OY',
    '[OOR]=AO R', '[OOK]=UH K', '[OOD]=UH D', '[OO]=UW', '[O]E=OW', '[O] =OW', '[OA]=OW', ' [ONLY]=OW N L IY', ' [ONCE]=W AH N S',
    "[ON'T]=OW N T", 'C[O]N=AA', '[O]NG=AO', ' ^:[O]N=AH', 'I[ON]=AX N', '#:[ON] =AX N', '#^[ON]=AX N', '[O]ST =OW',
    '[OF]^=AO F', '[OTHER]=AH DH ER', '[OSS] =AO S', '#^:[OM]=AH M', '[O]=AA',
  ],
  P: ['[PH]=F', '[PEOP]=P IY1 P', '[POW]=P AW1', '[PUT] =P UH1 T', '[P]=P'],
  Q: ['[QUAR]=K W AO R', '[QU]=K W', '[Q]=K'],
  R: [' [RE]^#=R IY', '[R]=R'],
  S: [
    '[SH]=SH', '#[SION]=ZH AX N', '[SOME]=S AH M', '#[SUR]#=ZH ER', '[SUR]#=SH ER', '#[SU]#=ZH UW', '#[SSU]#=SH UW', '#[SED] =Z D',
    '#[S]#=Z', '[SAID]=S EH D', '^[SION]=SH AX N', '[S]S=', '.[S] =Z', '#:.E[S] =Z', '#^:##[S] =Z', '#^:#[S] =S',
    'U[S] =S', ' :#[S] =Z', ' [SCH]=S K', '[S]C+=', '#[SM]=Z M', "#[SN]'=Z AX N", '[S]=S',
  ],
  T: [
    ' [THE] =DH AX', '[TO] =T UW', '[THAT] =DH AE T', ' [THIS] =DH IH S', ' [THEY]=DH EY', ' [THERE]=DH EH R', '[THER]=DH ER', '[THEIR]=DH EH R',
    ' [THAN] =DH AE N', ' [THEM] =DH EH M', '[THESE] =DH IY Z', ' [THEN]=DH EH N', '[THROUGH]=TH R UW', '[THOSE]=DH OW Z',
    '[THOUGH] =DH OW', ' [THUS]=DH AH S', '[TH]=TH', '#:[TED] =T IH D', 'S[TI]#N=CH', '[TI]O=SH', '[TI]A=SH', '[TIEN]=SH AX N',
    '[TUR]#=CH ER', '[TU]A=CH UW', ' [TWO]=T UW', '[T]=T',
  ],
  U: [
    ' [UN]I=Y UW N', ' [UN]=AH N', ' [UPON]=AX P AO N', '@[UR]#=UH R', '[UR]#=Y UH R', '[UR]=ER', '[U]^ =AH', '[U]^^=AH',
    '[UY]=AY', ' G[U]#=', 'G[U]%=', 'G[U]#=W', '#N[U]=Y UW', '@[U]=UW', '[U]=Y UW',
  ],
  V: ['[VIEW]=V Y UW', '[V]=V'],
  W: [' [WERE]=W ER', '[WA]S=W AA', '[WA]T=W AA', '[WHERE]=WH EH R', '[WHAT]=WH AA T', '[WHOL]=HH OW L', '[WHO]=HH UW', '[WH]=WH', '[WAR]=W AO R', '[WOR]^=W ER', '[WR]=R', '[W]=W'],
  X: [' [X]=S', '[X]=K S'],
  Y: ['[YOUNG]=Y AH NX', ' [YOU]=Y UW', ' [YES]=Y EH S', ' [Y]=Y', '#^:[Y] =IY', '#^:[Y]I=IY', ' :[Y] =AY', ' :[Y]#=AY', ' :[Y]^+:#=IH', ' :[Y]^#=AY', '[Y]=IH'],
  Z: ['[Z]=Z'],
};

const OPS: Record<string, string> = {
  '#': '[AEIOUY]+',
  '.': '[BDVGJLMNRWZ]',
  '%': '(?:ER|E|ES|ED|ING|ELY)',
  '&': '(?:[SCGZXJ]|CH|SH)',
  '@': '(?:[TSRDLZNJ]|TH|CH|SH)',
  '^': '[BCDFGHJKLMNPQRSTVWXZ]',
  '+': '[EIY]',
  ':': '[BCDFGHJKLMNPQRSTVWXZ]*',
  ' ': '\\b',
};

const ARPABET: Record<string, string> = {
  AO: 'ɔ', AA: 'ɑ', IY: 'i', UW: 'u', EH: 'ɛ', IH: 'ɪ', UH: 'ʊ', AH: 'ə', AE: 'æ', AX: 'ə', EY: 'A', AY: 'I', OW: 'O', AW: 'W', OY: 'Y',
  P: 'p', B: 'b', T: 't', D: 'd', K: 'k', G: 'ɡ', CH: 'ʧ', JH: 'ʤ', F: 'f', V: 'v', TH: 'θ', DH: 'ð', S: 's', Z: 'z', SH: 'ʃ', ZH: 'ʒ',
  HH: 'h', M: 'm', N: 'n', NX: 'ŋ', NG: 'ŋ', L: 'l', R: 'ɹ', ER: 'ɜɹ', W: 'w', WH: 'w', Y: 'j',
  IH1: 'ˈɪ', IY1: 'ˈi', OW1: 'ˈO', AW1: 'ˈW', AY1: 'ˈI', UW1: 'ˈu', UH1: 'ˈʊ',
};

interface Rule {
  regex: RegExp;
  length: number;
  phonemes: string;
}

const COMPILED: Record<string, Rule[]> = Object.fromEntries(
  Object.entries(RULES).map(([letter, rules]) => [
    letter,
    rules.map((rule) => {
      const [, left, letters, right, phonemes] = /^(.*)\[(.+)\](.*)=(.*)$/.exec(rule)!;
      const context = (s: string) => [...s].map((c) => OPS[c] ?? c).join('');
      const regex = new RegExp(context(left) + letters[0].toLowerCase() + letters.slice(1) + context(right));
      return { regex, length: letters.length, phonemes: phonemes ? phonemes.split(' ').map((p) => ARPABET[p]).join('') : '' };
    }),
  ]),
);

/** A guess at an American pronunciation from the spelling alone, for words no dictionary has. */
export function sounds(word: string): string {
  const s = word.normalize('NFD').toUpperCase().replace(/[^A-Z']/g, '');
  let out = '';
  for (let i = 0; i < s.length; ) {
    const rules = COMPILED[s[i]];
    const marked = s.slice(0, i) + s[i].toLowerCase() + s.slice(i + 1);
    const rule = rules?.find((r) => r.regex.test(marked));
    if (!rule) {
      i++;
      continue;
    }
    out += rule.phonemes;
    i += rule.length;
  }
  return out;
}
