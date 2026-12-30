import { expect, it } from 'vitest';
import { allSeedWords, placeSeedWords, seedWordsIn, SEED_WORDS } from '../seedText';

const words = 'maple orbit candle river stone lantern meadow copper violet harbor thunder acorn'.split(' ');
const empty = Array.from({ length: SEED_WORDS }, () => '');

it('reads the file the application saves, without its heading', () => {
  const file = `Campaign Realms recovery phrase. Keep this file offline and private.\n\n${words.map((word, index) => `${index + 1}. ${word}`).join('\n')}\n`;
  expect(allSeedWords(file)).toEqual(words);
  expect(allSeedWords(file.replaceAll('\n', '\r\n'))).toEqual(words);
});

it('refuses a file without exactly twelve words', () => {
  expect(allSeedWords('')).toBeNull();
  expect(allSeedWords(words.slice(1).join(' '))).toBeNull();
  expect(allSeedWords([...words, 'one'].join(' '))).toBeNull();
});

it('takes words apart however they stand beside each other', () => {
  expect(seedWordsIn(` ${words.join('  ').toUpperCase()}\n`)).toEqual(words);
  expect(seedWordsIn(words.map((word, index) => `${index + 1}. ${word}`).join(' '))).toEqual(words);
  expect(seedWordsIn(words.join(', '))).toEqual(words);
  expect(seedWordsIn(words.join('\r\n'))).toEqual(words);
});

it('takes numbers with any sign and on lines of their own, whatever stands around them', () => {
  for (const [between, after] of [['. ', ',\n'], [') ', '; '], ['\n', '\n'], ['', ' '], [': ', '\r\n']]) {
    const list = words.map((word, index) => `${index + 1}${between}${word}`).join(after);
    expect(seedWordsIn(`My 12 words: ${list}\nkept at home`)).toEqual(words);
  }
});

it('puts one word in its place, several from there on and all twelve from the start', () => {
  expect(placeSeedWords(empty, 3, 'River').filter(Boolean)).toEqual(['river']);
  expect(placeSeedWords(empty, 3, 'river stone').slice(2, 6)).toEqual(['', 'river', 'stone', '']);
  expect(placeSeedWords(empty, 5, words.join(' '))).toEqual(words);
  expect(placeSeedWords(words, 11, 'one two')[11]).toBe('one');
  expect(placeSeedWords(words, 0, '')).toEqual(['', ...words.slice(1)]);
});
