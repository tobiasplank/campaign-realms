/**
 * Filtering and sorting spells by their properties (spellbook tab and the
 * prepare panel): level, school, concentration, ritual, damage, healing,
 * saving throw, spell attack, always prepared, castable now, favorites.
 */
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { LocalizedText } from '../../../lib/srd/content';
import type { SpellSchool } from '../../../lib/srd/schema';
import { factsOf } from './SpellCards';

export const SPELL_FLAGS = ['favorite', 'concentration', 'ritual', 'damage', 'healing', 'save', 'attack', 'always', 'castable'] as const;
export type SpellFlag = (typeof SPELL_FLAGS)[number];
export const SPELL_SORTS = ['name', 'school', 'castingTime', 'range'] as const;
export type SpellSort = (typeof SPELL_SORTS)[number];

export interface SpellFilter {
  query: string;
  level: 'all' | `${number}`;
  school: 'all' | SpellSchool;
  flags: SpellFlag[];
  sort: SpellSort;
}

export const emptySpellFilter = (): SpellFilter => ({ query: '', level: 'all', school: 'all', flags: [], sort: 'name' });
export const filterActive = (filter: SpellFilter): boolean => filter.query.trim() !== '' || filter.level !== 'all' || filter.school !== 'all' || filter.flags.length > 0;

/** Lower case without diacritics */
const plain = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/** Pages hold SRD texts in their own language alone (srd/load.ts); the orders below read English and German */
const orderText = (text: LocalizedText): string | undefined => text.en ?? text.de;

/** Order of casting times: Bonus Action, Reaction, Action, then minutes and hours */
export function castingOrder(text: string | undefined): number {
  const value = (text ?? '').toLowerCase();
  if (value.startsWith('bonus')) return 0;
  if (/^rea[ck]tion/.test(value)) return 1;
  if (/^a[ck]tion/.test(value)) return 2;
  const amount = Number(value.match(/(\d+)/)?.[1] ?? 1);
  if (value.includes('minute')) return 10 + amount;
  if (/hour|stunde/.test(value)) return 1000 + amount * 60;
  return 100_000;
}

/** Order of ranges in feet: Self, Touch, distances, then sight and unlimited */
export function rangeOrder(text: string | undefined): number {
  const value = (text ?? '').toLowerCase();
  if (/^sel(?:f|bst)/.test(value)) return 0;
  if (/^(?:touch|berührung)/.test(value)) return 1;
  // As the German SRD converts: 1.5 metres for 5 feet, 1.6 kilometres for a mile
  const metric = /^([\d.]+(?:,\d+)?) (k?m|(?:kilo)?meter)\b/.exec(value);
  if (metric) return Math.round(Number(metric[1].replace(/\./g, '').replace(',', '.')) * (metric[2].startsWith('k') ? 5280 / 1.6 : 1 / 0.3));
  const amount = Number(value.match(/([\d,]+)/)?.[1]?.replace(/,/g, '') ?? NaN);
  if (!Number.isNaN(amount)) return value.includes('mile') ? amount * 5280 : amount;
  return 1_000_000_000;
}

export interface FilterTarget {
  ref: string;
  always?: boolean;
  castable?: boolean;
  favorite?: boolean;
}

export function matchesSpell(target: FilterTarget, filter: SpellFilter, content: RulesContent, name: string): boolean {
  const spell = content.get('spell', target.ref);
  if (!spell) return false;
  const data = spell.data;
  if (filter.query.trim() && !plain(name).includes(plain(filter.query.trim()))) return false;
  if (filter.level !== 'all' && data.level !== Number(filter.level)) return false;
  if (filter.school !== 'all' && data.school !== filter.school) return false;
  const facts = factsOf(content, target.ref);
  for (const flag of filter.flags) {
    if (flag === 'concentration' && !data.concentration) return false;
    if (flag === 'ritual' && !data.ritual) return false;
    if (flag === 'damage' && facts.damage.length === 0) return false;
    if (flag === 'healing' && !facts.heal) return false;
    if (flag === 'save' && !facts.save) return false;
    if (flag === 'attack' && !facts.attack) return false;
    if (flag === 'always' && !target.always) return false;
    if (flag === 'castable' && !target.castable) return false;
    if (flag === 'favorite' && !target.favorite) return false;
  }
  return true;
}

export function compareSpells(a: string, b: string, sort: SpellSort, content: RulesContent, name: (ref: string) => string, locale: string): number {
  const sa = content.get('spell', a)?.data;
  const sb = content.get('spell', b)?.data;
  const byName = name(a).localeCompare(name(b), locale);
  if (!sa || !sb) return byName;
  switch (sort) {
    case 'school':
      return sa.school.localeCompare(sb.school) || byName;
    case 'castingTime':
      return castingOrder(orderText(sa.castingTime)) - castingOrder(orderText(sb.castingTime)) || byName;
    case 'range':
      return rangeOrder(orderText(sa.range)) - rangeOrder(orderText(sb.range)) || byName;
    default:
      return byName;
  }
}
