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

const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
const wordsOf = (text: string, min: number) => [...new Set(fold(text).split(/[^\p{L}\p{N}]+/u).filter((word) => word.length >= min))];

/** The longest word two names share, also as a part of a longer one ("trank" in "heiltrank") */
function sharedWord(a: readonly string[], b: readonly string[]): string {
  let best = '';
  for (const one of a) {
    for (const other of b) {
      const short = one.length <= other.length ? one : other;
      if (short.length > best.length && (one.includes(other) || other.includes(one))) best = short;
    }
  }
  return best;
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

  const scored = candidates.flatMap((candidate, index): (Suggestion & { score: number })[] => {
    const at = before.indexOf(candidate.ref);
    if (at >= 0) return [{ ref: candidate.ref, reason: { kind: 'before' }, score: 5000 - at }];
    const names = candidate.names.map(fold).filter(Boolean);
    if (names.includes(name)) return [{ ref: candidate.ref, reason: { kind: 'same' }, score: 4000 }];
    const inside = Math.max(0, ...names.filter((other) => Math.min(other.length, name.length) >= WORD_MIN && (other.includes(name) || name.includes(other))).map((other) => Math.min(other.length, name.length) / Math.max(other.length, name.length)));
    if (inside > 0) return [{ ref: candidate.ref, reason: { kind: 'similar' }, score: 3000 + inside * 100 }];
    const word = candidate.names.map((other) => sharedWord(nameWords, wordsOf(other, WORD_MIN))).reduce((best, next) => (next.length > best.length ? next : best), '');
    if (word) return [{ ref: candidate.ref, reason: { kind: 'matches', word }, score: 2000 + word.length }];
    const hits = telling.filter((entry) => descriptions[index].has(entry));
    if (hits.length > 0) {
      const rarest = hits.reduce((best, next) => ((spread.get(next) ?? 0) < (spread.get(best) ?? 0) ? next : best));
      return [{ ref: candidate.ref, reason: { kind: 'matches', word: rarest }, score: 1000 + hits.reduce((sum, hit) => sum + 100 / (spread.get(hit) ?? 1), 0) }];
    }
    return candidate.unused ? [{ ref: candidate.ref, reason: { kind: 'unused' }, score: 0 }] : [];
  });
  scored.sort((a, b) => b.score - a.score);
  let unused = 0;
  return scored
    .filter(({ reason }) => reason.kind !== 'unused' || (unused += 1) <= UNUSED_MAX)
    .slice(0, SUGGESTIONS_MAX)
    .map(({ ref, reason }) => ({ ref, reason }));
}
