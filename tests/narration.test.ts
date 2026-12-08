import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Token, lexicon, phonemeString, phonemize } from '../src/lib/server/narration/g2p.ts';
import { chunks, starts, wav } from '../src/lib/server/narration/kokoro.ts';
import { cardinal, ordinal, year } from '../src/lib/server/narration/numbers.ts';
import { toBritish, unknownWords } from '../src/lib/server/narration/unknown.ts';

const GOLD = {
  A: 'ˈA', C: 'sˈi', D: 'dˈi', E: 'ˈi', X: 'ˈɛks', attack: 'ətˈæk', bishop: 'bˈɪʃəp', eighty: 'ˈAɾi', five: 'fˈIv', four: 'fˈɔɹ',
  knight: 'nˈIt', nineteen: 'nˌIntˈin', of: 'ʌv', pawn: 'pˈɔn', pin: 'pˈɪn', smith: 'smˈɪθ', take: 'tˈAk', the: 'ði', three: 'θɹˈi', to: 'tu',
  use: { DEFAULT: 'jˈuz', NOUN: 'jˈus' },
};
const us = lexicon(false, GOLD, {});
const say = (text: string) => phonemeString(phonemize(text, us, unknownWords(us)));

test('squares are said as a letter and a number', () => {
  assert.equal(say('bishop takes c3.'), 'bˈɪʃəp tˈAks sˈi θɹˈi.');
});

test('the and to change before a vowel, and a file letter is said as a letter', () => {
  assert.equal(say('the a-pawn'), 'ði ˈApˌɔn');
  assert.equal(say('the pawn'), 'ðə pˈɔn');
  assert.equal(say('to e4'), 'tʊ ˈi fˈɔɹ');
  assert.equal(say('to d4'), 'tə dˈi fˈɔɹ');
});

test('words the lexicon has only the stem of are built from it', () => {
  assert.equal(say('attacked'), 'ətˈækt');
  assert.equal(say('pinning'), 'pˈɪnɪŋ');
  assert.equal(say('knights'), 'nˈIts');
});

test('a word that is a noun or a verb by its neighbours is said as one', () => {
  assert.equal(say('the use of'), 'ðə jˈus ʌv');
  assert.equal(say('to use'), 'tə jˈuz');
});

test('a four-digit number is read as a year', () => {
  assert.equal(say('1985'), 'nˌIntˈin ˈATi fˈIv');
});

test('opening names come from the chess list, part by part, and in British for British voices', () => {
  assert.equal(say('Smith-Morra'), 'smˈɪθ mˈɔɹə');
  assert.equal(say('Caro-Kann'), 'kˈɑɹO kˈɑn');
  const gb = lexicon(true, {}, {});
  assert.equal(phonemeString(phonemize('Caro-Kann', gb, unknownWords(gb))), 'kˈɑːɹQ kˈɑːn');
});

test('an unknown word with no vowels is spelled out, and any other is guessed from its spelling', () => {
  assert.equal(say('Cxd5'), 'sˈi ˈɛks dˈi fˈIv');
  assert.match(say('Quaxwell'), /^kwˈæks/);
});

test('American phonemes become British ones', () => {
  assert.equal(toBritish('kˈɑɹ'), 'kˈɑː');
  assert.equal(toBritish('ɡˌO'), 'ɡˌQ');
  assert.equal(toBritish('lˈɑt'), 'lˈɒt');
  assert.equal(toBritish('ˈɔf'), 'ˈɒf');
  assert.equal(toBritish('flˈis'), 'flˈiːs');
});

test('numbers are written out as num2words does', () => {
  assert.equal(cardinal(105), 'one hundred and five');
  assert.equal(cardinal(21_000_003), 'twenty-one million and three');
  assert.equal(ordinal(21), 'twenty-first');
  assert.equal(ordinal(12), 'twelfth');
  assert.equal(year(1905), 'nineteen oh-five');
  assert.equal(year(2005), 'two thousand and five');
  assert.equal(year(1800), 'eighteen hundred');
});

const token = (phonemes: string, whitespace = ' ', text = phonemes): Token => ({ text, tag: '', whitespace, phonemes, isHead: true, alias: null, stress: null, currency: null, numFlags: '', prespace: false });

test('a long line is split at the last sentence end that keeps each part under 510 phonemes', () => {
  const sentence = [...Array.from({ length: 30 }, () => token('wˈʌn')), token('.', ' ')];
  const runs = chunks([...sentence, ...sentence, ...sentence, ...sentence].map((t) => ({ ...t })));
  assert.equal(runs.length, 2);
  assert.equal(runs[0].at(-1)!.phonemes, '.');
  for (const run of runs) assert.ok(run.map((t) => t.phonemes + ' ').join('').trim().length <= 510);
});

test('a word starts halfway through the pause before it, by the durations the model gives in 40ths of a second', () => {
  const words = [token('ab'), token('c', '')];
  // <bos>, a, b, space, c, <eos>
  assert.deepEqual(starts(words, [7, 2, 2, 4, 2, 1]), [0.1, 0.25]);
});

test('a recording is a 24 kHz mono 16-bit WAV', () => {
  const file = wav(new Float32Array([0, 0.5, -1, 2]));
  assert.equal(file.toString('ascii', 0, 4), 'RIFF');
  assert.equal(file.readUInt32LE(24), 24_000);
  assert.equal(file.readUInt16LE(22), 1);
  assert.equal(file.readUInt16LE(34), 16);
  assert.deepEqual([0, 1, 2, 3].map((i) => file.readInt16LE(44 + i * 2)), [0, 16384, -32767, 32767]);
});
