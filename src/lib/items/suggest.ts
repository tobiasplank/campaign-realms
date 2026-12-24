/**
 * Suggestions for the item a text item becomes (plan
 * 20261221_plan_next_stage/06_text_items.md, section 4b): word comparison in
 * the Dungeon Master's browser, in every language the names come in. Each
 * suggestion says why it is there.
 */
export interface SuggestCandidate {
  ref: string;
  /** Names in every language known */
  names: readonly string[];
  /** Descriptions in every language known */
  texts: readonly string[];
  /** An item of the campaign that nobody carries yet */
  unused: boolean;
  /** Decides between equally good matches: how rare (0: ordinary), then the price in copper */
  rarity?: number;
  cost?: number;
}

export type SuggestReason = { kind: 'before' | 'same' | 'similar' | 'unused' } | { kind: 'matches'; word: string };
export interface Suggestion {
  ref: string;
  reason: SuggestReason;
}

export const SUGGESTIONS_MAX = 5;
/** Shorter words match too much ("der", "and", "ring" still counts) */
const WORD_MIN = 4;
const TEXT_WORD_MIN = 5;
/** Words of descriptions that more candidates share say nothing about an item */
const COMMON_SHARE = 0.04;
const UNUSED_MAX = 2;

/** Beginnings of adjectives almost any item could have, folded: they say nothing about what it is */
const VAGUE = /^(alt|klein|gro(ß|ss)|schon|neu|old|small|little|large|great|some|with|from)(e|er|es|en|em)?$/;

const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
const wordsOf = (text: string, min: number) => [...new Set(fold(text).split(/[^\p{L}\p{N}]+/u).filter((word) => word.length >= min && !VAGUE.test(word)))];

/** What the words of two names share: a word inside another ("trank" in "heiltrank") or the same beginning ("heil" in "heiltrank" and "heilung") */
function sharedParts(a: readonly string[], b: readonly string[]): Set<string> {
  const parts = new Set<string>();
  for (const one of a) {
    for (const other of b) {
      const [short, long] = one.length <= other.length ? [one, other] : [other, one];
      if (long.includes(short)) {
        parts.add(short);
        continue;
      }
      let same = 0;
      while (same < short.length && short[same] === long[same]) same += 1;
      const start = short.slice(0, same);
      // Half the shorter word at least, and more than consonants ("schl" says nothing)
      if (same >= WORD_MIN && same * 2 >= short.length && /[aeiouy]/.test(start)) parts.add(start);
    }
  }
  return parts;
}

/** The folded `part` as it is spelled in `text` ("schlussel" is "Schlüssel" there) */
function spelledIn(text: string, part: string): string {
  let folded = '';
  const from: number[] = [];
  let at = 0;
  for (const char of text) {
    const plain = char.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
    for (let i = 0; i < plain.length; i += 1) from.push(at);
    folded += plain;
    at += char.length;
  }
  const start = folded.indexOf(part);
  return start < 0 ? part : text.slice(from[start], from[start + part.length] ?? text.length);
}

const shortest = ({ names }: SuggestCandidate) => Math.min(...names.map((name) => name.length));
/** Between equally good matches the ordinary and cheap ones come first (without a price last), then the plainest name: the match is a larger part of it */
const byLikelihood = (a: SuggestCandidate, b: SuggestCandidate) => (a.rarity ?? 0) - (b.rarity ?? 0) || (a.cost ?? Number.MAX_SAFE_INTEGER) - (b.cost ?? Number.MAX_SAFE_INTEGER) || shortest(a) - shortest(b);

/** The item to choose in advance: only one whose name is exactly the text item's, and only when it stands on top alone */
export function certainSuggestion(suggestions: readonly Suggestion[]): string | null {
  const [first, second] = suggestions;
  return first?.reason.kind === 'same' && second?.reason.kind !== 'same' ? first.ref : null;
}

/** Up to five suggestions, best first; `before`: what an item of this name became earlier, latest first */
export function suggestItems(item: { name: string; text?: string }, candidates: readonly SuggestCandidate[], before: readonly string[] = []): Suggestion[] {
  const name = fold(item.name);
  const nameWords = wordsOf(item.name, WORD_MIN);
  const textWords = wordsOf(item.text ?? '', TEXT_WORD_MIN);
  const descriptions = candidates.map((candidate) => new Set(wordsOf([...candidate.names, ...candidate.texts].join(' '), TEXT_WORD_MIN)));
  const spread = new Map(textWords.map((word) => [word, descriptions.filter((words) => words.has(word)).length]));
  const limit = Math.max(3, candidates.length * COMMON_SHARE);
  const telling = textWords.filter((word) => (spread.get(word) ?? 0) > 0 && (spread.get(word) ?? 0) <= limit);

  const nameParts = candidates.map((candidate) => sharedParts(nameWords, [...new Set(candidate.names.flatMap((other) => wordsOf(other, WORD_MIN)))]));
  const partSpread = new Map<string, number>();
  for (const parts of nameParts) for (const part of parts) partSpread.set(part, (partSpread.get(part) ?? 0) + 1);

  const scored = candidates.flatMap((candidate, index): (Suggestion & { score: number; index: number })[] => {
    const at = before.indexOf(candidate.ref);
    if (at >= 0) return [{ index, ref: candidate.ref, reason: { kind: 'before' }, score: 5000 - at }];
    const names = candidate.names.map(fold).filter(Boolean);
    if (names.includes(name)) return [{ index, ref: candidate.ref, reason: { kind: 'same' }, score: 4000 }];
    const inside = Math.max(0, ...names.filter((other) => Math.min(other.length, name.length) >= WORD_MIN && (other.includes(name) || name.includes(other))).map((other) => Math.min(other.length, name.length) / Math.max(other.length, name.length)));
    if (inside > 0) return [{ index, ref: candidate.ref, reason: { kind: 'similar' }, score: 3000 + inside * 100 }];
    // Rare parts say more: "heil" stands in few names, "trank" in every potion
    const parts = [...nameParts[index]].sort((one, other) => (partSpread.get(one) ?? 0) - (partSpread.get(other) ?? 0) || other.length - one.length);
    if (parts.length > 0) return [{ index, ref: candidate.ref, reason: { kind: 'matches', word: spelledIn(item.name, parts[0]) }, score: 2000 + parts.reduce((sum, part) => sum + 100 / (partSpread.get(part) ?? 1) + part.length / 100, 0) }];
    const hits = telling.filter((entry) => descriptions[index].has(entry));
    if (hits.length > 0) {
      const rarest = hits.reduce((best, next) => ((spread.get(next) ?? 0) < (spread.get(best) ?? 0) ? next : best));
      return [{ index, ref: candidate.ref, reason: { kind: 'matches', word: spelledIn(item.text ?? '', rarest) }, score: 1000 + hits.reduce((sum, hit) => sum + 100 / (spread.get(hit) ?? 1), 0) }];
    }
    return candidate.unused ? [{ index, ref: candidate.ref, reason: { kind: 'unused' }, score: 0 }] : [];
  });
  // Rounded, so that sums of the same parts in another order stay equal
  const points = (score: number) => Math.round(score * 1000);
  scored.sort((a, b) => points(b.score) - points(a.score) || byLikelihood(candidates[a.index], candidates[b.index]));
  let unused = 0;
  return scored
    .filter(({ reason }) => reason.kind !== 'unused' || (unused += 1) <= UNUSED_MAX)
    .slice(0, SUGGESTIONS_MAX)
    .map(({ ref, reason }) => ({ ref, reason }));
}
