import { expect, it } from 'vitest';
import { placeSeedWords, seedWordsIn, seedWordsOfFile, SEED_WORDS } from '../seedText';

const words = 'maple orbit candle river stone lantern meadow copper violet harbor thunder acorn'.split(' ');
const empty = Array.from({ length: SEED_WORDS }, () => '');

it('reads the file the application saves, without its heading', () => {
  const file = `Campaign Realms recovery phrase. Keep this file offline and private.\n\n${words.map((word, index) => `${index + 1}. ${word}`).join('\n')}\n`;
  expect(seedWordsOfFile(file)).toEqual(words);
  expect(seedWordsOfFile(file.replaceAll('\n', '\r\n'))).toEqual(words);
});

it('refuses a file without exactly twelve words', () => {
  expect(seedWordsOfFile('')).toBeNull();
  expect(seedWordsOfFile(words.slice(1).join(' '))).toBeNull();
  expect(seedWordsOfFile([...words, 'one'].join(' '))).toBeNull();
});

it('takes words apart however they stand beside each other', () => {
  expect(seedWordsIn(` ${words.join('  ').toUpperCase()}\n`)).toEqual(words);
  expect(seedWordsIn(words.map((word, index) => `${index + 1}. ${word}`).join(' '))).toEqual(words);
  expect(seedWordsIn(words.join(', '))).toEqual(words);
});

it('puts one word in its place, several from there on and all twelve from the start', () => {
  expect(placeSeedWords(empty, 3, 'River').filter(Boolean)).toEqual(['river']);
  expect(placeSeedWords(empty, 3, 'river stone').slice(2, 6)).toEqual(['', 'river', 'stone', '']);
  expect(placeSeedWords(empty, 5, words.join(' '))).toEqual(words);
  expect(placeSeedWords(words, 11, 'one two')[11]).toBe('one');
  expect(placeSeedWords(words, 0, '')).toEqual(['', ...words.slice(1)]);
});
