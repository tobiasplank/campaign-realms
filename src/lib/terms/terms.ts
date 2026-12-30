/**
 * The words of a fight a player can look up (plan
 * 20261229_plan_fight_field.md): weapon properties, masteries and the words
 * of a turn. Their texts stand in the dictionary part `terms`; words that open
 * another explanation are written `[finesse|Finesse]` there. What a word
 * means for a character: ownTerms.ts. Pure.
 */
import type { TranslationDictionary } from '../../i18n/en';
import type { WeaponMastery, WeaponProperty } from '../srd/schema';
import { formatMessage } from '../ui/format';
import { formatMeasure } from '../ui/units';

export type MoreTerm = keyof TranslationDictionary['terms']['more'];
export type TermId = WeaponProperty | WeaponMastery | MoreTerm;

const has = <T extends object>(texts: T, id: string): id is Extract<keyof T, string> => Object.hasOwn(texts, id);

/** The word behind an id of a text, or null for an unknown one */
export function parseTerm(id: string, { terms }: Pick<TranslationDictionary, 'terms'>): TermId | null {
  return has(terms.more, id) || has(terms.weapon, id) || has(terms.mastery, id) ? id : null;
}

export function termName(id: TermId, { terms, vocabulary }: Pick<TranslationDictionary, 'terms' | 'vocabulary'>): string {
  if (has(terms.names, id)) return terms.names[id];
  return has(vocabulary.weaponProperties, id) ? vocabulary.weaponProperties[id] : has(vocabulary.masteries, id) ? vocabulary.masteries[id] : id;
}

/** What the word brings, with its distances in the page's units; `range`: the numbers of an own weapon as the example */
export function termText(id: TermId, { terms }: Pick<TranslationDictionary, 'terms'>, range: readonly [number, number] = [80, 320], locale?: string): string {
  const text = has(terms.more, id) ? terms.more[id] : has(terms.weapon, id) ? terms.weapon[id] : terms.mastery[id];
  const feet = (value: number) => formatMeasure(value, 'foot', locale);
  return formatMessage(text, { near: feet(5), far: feet(10), push: feet(10), normal: feet(range[0]), long: feet(range[1]) });
}

export type TermPart = string | { term: TermId; word: string };

/** A text cut at its words that open their own explanation */
export function termParts(text: string, dictionary: Pick<TranslationDictionary, 'terms'>): TermPart[] {
  const parts: TermPart[] = [];
  let from = 0;
  for (const match of text.matchAll(/\[([a-z-]+)\|([^\]]+)\]/g)) {
    if (match.index > from) parts.push(text.slice(from, match.index));
    const term = parseTerm(match[1], dictionary);
    parts.push(term ? { term, word: match[2] } : match[2]);
    from = match.index + match[0].length;
  }
  if (from < text.length) parts.push(text.slice(from));
  return parts;
}

/** The text without its marks, where nothing can be opened */
export const plainTerm = (text: string): string => text.replace(/\[[a-z-]+\|([^\]]+)\]/g, '$1');
