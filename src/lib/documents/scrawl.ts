/**
 * Writing that must be deciphered (redesign, stage 8): which words of a page
 * are still there. What is lost leaves the text here already, so neither the
 * page nor a screen reader holds it. The same page always loses the same
 * words. Pure.
 */

export type ScrawlPart =
  /** Words, spaces and line breaks that can be read */
  | { kind: 'kept'; text: string }
  /** Nothing left; `width` in em, too rough to count letters */
  | { kind: 'gone'; width: number }
  /** Crossed out by the writer: strokes that never were a word */
  | { kind: 'struck'; text: string };

/** Letters that look alike in a hurried hand and spell nothing */
const STROKES = 'nmuwvrnumi';
const LETTERS = /[\p{L}\p{N}]/gu;

export type Random = () => number;

/** Numbers from 0 to below 1 that follow from a text */
export function seededRandom(seed: string): Random {
  let state = 2166136261;
  for (let index = 0; index < seed.length; index++) state = Math.imul(state ^ seed.charCodeAt(index), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/** What a page's losses follow from: a copy names its hidden passages anew and still loses the same words */
export const scrawlSeed = (text: string): string => text.replace(/@\[veil:[^\]]*\]/gi, '@[veil]');

const strokes = (length: number, random: Random): string => Array.from({ length }, () => STROKES[Math.floor(random() * STROKES.length)]).join('');
const gap = (letters: number, random: Random): number => Math.min(6, Math.max(2, Math.round(letters * 0.45 + random() * 1.5)));

type Fate = 'kept' | 'partial' | 'struck' | 'gone';

const letterCount = (word: string): number => word.match(LETTERS)?.length ?? 0;

function fateOf(letters: number, afterLoss: boolean, random: Random): Fate {
  const roll = random();
  // Never two holes beside each other, and small words hold the sentence together
  if (letters < 3) return 'kept';
  if (!afterLoss && roll < 0.24) return 'gone';
  if (!afterLoss && roll < 0.32) return 'struck';
  return letters > 4 && roll < 0.66 ? 'partial' : 'kept';
}

/** The parts of a page that are left of its plain text */
export function scrawl(text: string, random: Random): ScrawlPart[] {
  const pieces = text.split(/(\s+)/).filter(Boolean);
  const lengths = pieces.map(letterCount);
  let lost = false;
  const fates = lengths.map((letters): Fate => {
    if (letters === 0) return 'kept';
    const fate = fateOf(letters, lost, random);
    lost = fate === 'gone' || fate === 'struck';
    return fate;
  });
  // Luck must not leave a whole sentence standing
  if (lengths.filter((letters) => letters > 0).length > 3 && !fates.includes('gone')) fates[lengths.indexOf(Math.max(...lengths))] = 'gone';

  const parts: ScrawlPart[] = [];
  const keep = (kept: string) => {
    const before = parts.at(-1);
    if (before?.kind === 'kept') before.text += kept;
    else if (kept) parts.push({ kind: 'kept', text: kept });
  };
  pieces.forEach((piece, index) => {
    const fate = fates[index];
    if (fate === 'kept') return keep(piece);
    if (fate === 'gone') return parts.push({ kind: 'gone', width: gap(lengths[index], random) });
    if (fate === 'struck') return parts.push({ kind: 'struck', text: strokes(3 + Math.floor(random() * 6), random) });
    const letters = [...piece];
    const start = 1 + Math.floor(random() * 2);
    keep(letters.slice(0, start).join(''));
    parts.push({ kind: 'gone', width: gap(letters.length - start - 1, random) });
    if (random() < 0.5) keep(letters.slice(-1).join(''));
  });
  return parts;
}

/** What a screen reader says: the same remains, a gap for all that is lost */
export const scrawlSpoken = (parts: readonly ScrawlPart[]): string => parts.map((part) => (part.kind === 'kept' ? part.text : '…')).join('');

/** Lines on the other side of the sheet; they say nothing */
export function throughLines(length: number, random: Random): string {
  const words: string[] = [];
  for (let written = 0; written < length; ) {
    const word = strokes(2 + Math.floor(random() * 8), random);
    words.push(word);
    written += word.length + 1;
  }
  return words.join(' ');
}
