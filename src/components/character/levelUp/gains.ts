/**
 * What a level up brings, as plain texts (plan 20261206_plan_level_up.md,
 * section 5; redesign, step 17): the values before and after, and what is new
 * on the sheet. The wizard, its side column and the celebration at the end
 * show the same. No React here.
 */
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/advancing';
import '../../../i18n/parts/characterEdits';
import '../../../i18n/parts/vocabulary';
import { UNARMED_STRIKE, weaponAttacks } from '../../../lib/play/attacks';
import { changesBetween, type LevelUpValue } from '../../../lib/rules/srd521/advancement';
import type { ResolvedBuild } from '../../../lib/rules/srd521/choices';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import { deriveFromResolved } from '../../../lib/rules/srd521/derive';
import type { CharacterSheet, DerivedFeature, SpellcastingInfo } from '../../../lib/rules/srd521/types';
import { ABILITIES } from '../../../lib/srd/schema';
import { formatMessage } from '../../../lib/ui/format';
import { featureName, type RulesLabels } from '../labels';
import { sheetDifferences } from '../proposalText';

export interface GainTexts {
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
}

export interface ValueChange {
  label: string;
  before: string;
  after: string;
}

/** Values such as the spell slots of a high level: they stand below their name */
export const isLong = ({ before, after }: Pick<ValueChange, 'before' | 'after'>): boolean => Math.max(before.length, after.length) > 6;

/** The numbers of a change that can be counted from one to the other, with the sign before them */
export function countOf({ before, after }: ValueChange): { sign: string; from: number; to: number } | null {
  const [a, b] = [before, after].map((text) => /^(\+?)(\d{1,4})$/.exec(text));
  return a && b && a[1] === b[1] ? { sign: b[1], from: Number(a[2]), to: Number(b[2]) } : null;
}

function valueText(value: LevelUpValue, after: ResolvedBuild, { labels, dictionary }: GainTexts): ValueChange[] {
  const t = dictionary.levelUp.levelStep;
  switch (value.kind) {
    case 'max-hp':
    case 'hit-dice':
      return [{ label: t.values[value.kind], before: String(value.before), after: String(value.after) }];
    case 'proficiency-bonus':
      return [{ label: t.values[value.kind], before: labels.modifier(value.before), after: labels.modifier(value.after) }];
    case 'spell-slots':
      return [{ label: t.values[value.kind], before: value.before.join(' / ') || t.none, after: value.after.join(' / ') || t.none }];
    case 'pact-slots': {
      const text = (slots: { count: number; level: number } | null) => (slots ? formatMessage(t.pactValue, slots) : t.none);
      return [{ label: t.values[value.kind], before: text(value.before), after: text(value.after) }];
    }
    case 'counter': {
      const counter = after.classes.flatMap((cls) => cls.entry.data.counters ?? []).find((entry) => entry.key === value.key);
      const text = (amount: number | string | null) => (amount === null ? t.none : String(amount).replace(/(?<=^|\d)d(?=\d)/, dictionary.statBlock.die));
      return counter ? [{ label: labels.text(counter.name), before: text(value.before), after: text(value.after) }] : [];
    }
  }
}

/**
 * Every value that changes, the ones that matter most first. `weapons`: also
 * the attacks with the starting equipment; in a campaign the character may
 * carry something else by now.
 */
export function valueChanges(before: ResolvedBuild, after: ResolvedBuild, texts: GainTexts, weapons: boolean): ValueChange[] {
  const { content, labels, dictionary } = texts;
  const sheets = [deriveFromResolved(before, content), deriveFromResolved(after, content)] as const;
  const values = changesBetween(before, after, content).values;
  const own = (kinds: readonly LevelUpValue['kind'][]) => values.filter(({ kind }) => kinds.includes(kind)).flatMap((value) => valueText(value, after, texts));

  const { fields } = dictionary.proposals;
  const abilityNames = new Set(ABILITIES.map((ability) => labels.ability(ability)));
  const rest = sheetDifferences(sheets[0], sheets[1], labels, dictionary).filter((row) => !row.lost && row.label !== fields.level && row.label !== fields.hitPoints);

  const attacks = weapons ? sheets.map((sheet) => new Map(weaponAttacks(sheet, content).flatMap((attack) => (attack.ref === UNARMED_STRIKE || attack.unusable ? [] : [[attack.ref, attack.attackBonus]])))) : [];
  const hits = [...(attacks[1] ?? [])].flatMap(([ref, bonus]) => {
    const earlier = attacks[0].get(ref);
    return earlier === undefined || earlier === bonus ? [] : [{ label: labels.entry('item', ref), before: labels.modifier(earlier), after: labels.modifier(bonus) }];
  });

  const known = (label: string, amount: (info: SpellcastingInfo) => number) => {
    const [a, b] = sheets.map((sheet: CharacterSheet) => sheet.spellcastingClasses.reduce((sum, info) => sum + amount(info), 0));
    return a === b ? [] : [{ label, before: String(a), after: String(b) }];
  };
  const names = dictionary.levelUp.levelStep.values;
  return [
    ...own(['max-hp', 'hit-dice', 'proficiency-bonus']),
    ...rest.filter((row) => abilityNames.has(row.label)),
    ...hits,
    ...known(names.prepared, (info) => info.preparedSpells),
    ...known(names.cantrips, (info) => info.cantrips),
    ...own(['spell-slots', 'pact-slots', 'counter']),
    ...rest.filter((row) => !abilityNames.has(row.label)),
  ].map(({ label, before: from, after: to }) => ({ label, before: from, after: to }));
}

export interface Gain {
  key: string;
  name: string;
  /** What it is: "New feat", or the choice it was picked for */
  kind: string;
  /** Whose picture and text it has */
  entry: { kind: 'feat' | 'subclass' | 'spell'; ref: string } | null;
  feature: DerivedFeature | null;
}

/** What is new on the sheet: feats and subclasses, features, spells, then what else was picked; `without` leaves replacements out */
export function newGains(before: ResolvedBuild, after: ResolvedBuild, texts: GainTexts, without: ReadonlySet<string> = new Set()): Gain[] {
  const { content, labels, dictionary } = texts;
  const t = dictionary.levelUp.summaryStep;
  const picked: Gain[] = [];
  for (const slot of after.slots) {
    // Points in abilities show among the values
    if (slot.kind === 'ability-increase') continue;
    const earlier = [...(before.picks.get(slot.id) ?? [])];
    const added = new Map<string, number>();
    for (const value of after.picks.get(slot.id) ?? []) {
      const at = earlier.indexOf(value);
      if (at >= 0) earlier.splice(at, 1);
      else added.set(value, (added.get(value) ?? 0) + 1);
    }
    for (const [value, count] of added) {
      if (without.has(value)) continue;
      const kind = slot.kind === 'feat' || slot.kind === 'subclass' ? slot.kind : ['cantrip', 'spell', 'spellbook', 'spellbook-copy'].includes(slot.kind) ? 'spell' : null;
      const name = labels.pick(slot, value, after);
      picked.push({
        key: `${slot.id}|${value}`,
        name: count > 1 ? formatMessage(t.count, { name, count }) : name,
        kind: kind === 'feat' || kind === 'subclass' ? t[kind] : kind === 'spell' ? (slot.kind === 'cantrip' ? t.cantrip : t.spell) : labels.slotParts(slot).title,
        entry: kind && { kind, ref: value },
        feature: null,
      });
    }
  }
  // "Rogue Subclass" only announces the subclass that stands here by its own name, and that a feat may be taken again is nothing new on the sheet
  const named = picked.some(({ entry }) => entry?.kind === 'subclass');
  const features = changesBetween(before, after, content).features.filter(({ key }) => key !== 'repeatable' && !(named && key.endsWith('-subclass'))).map((feature): Gain => ({ key: `${feature.source}|${feature.ref}|${feature.key}|${feature.level}`, name: featureName(feature, content, labels), kind: t.feature, entry: null, feature }));
  const first = picked.filter(({ entry }) => entry && entry.kind !== 'spell');
  const spells = picked.filter(({ entry }) => entry?.kind === 'spell');
  const others = picked.filter(({ entry }) => !entry);
  // The feature "Ability Score Improvement" and the feat of that name are one thing, and a spell may stand in the spellbook and be prepared
  const seen = new Set<string>();
  return [...first, ...features, ...spells, ...others].filter(({ name }) => !seen.has(name) && Boolean(seen.add(name)));
}
