/**
 * The recovery words in a text: typed beside each other, copied from a list
 * with numbers or read from the file the application saved (VaultForms.tsx).
 * Only takes them apart; whether they are right the seed itself says.
 */
export const SEED_WORDS = 12;

const NUMBERED = /^[ \t]*\d{1,2}[.):]?[ \t]+(\p{L}+)[ \t]*$/gmu;

/** The words in their order; a list with numbers counts alone, so that no heading above it gets in */
export function seedWordsIn(text: string): string[] {
  const numbered = [...text.matchAll(NUMBERED)].map(([, word]) => word);
  const words = numbered.length === SEED_WORDS ? numbered : (text.match(/\p{L}+/gu) ?? []);
  return words.map((word) => word.toLowerCase());
}

/** The words of a saved file, or null when it holds anything else */
export function seedWordsOfFile(text: string): string[] | null {
  const words = seedWordsIn(text);
  return words.length === SEED_WORDS ? words : null;
}

/** `text` typed or pasted at one place: a single word stays there, several fill the places from there on, all twelve every place */
export function placeSeedWords(words: readonly string[], at: number, text: string): string[] {
  const found = seedWordsIn(text);
  const from = found.length >= SEED_WORDS ? 0 : at;
  if (found.length === 0) return words.map((word, index) => (index === at ? '' : word));
  return words.map((word, index) => found[index - from] ?? word);
}
