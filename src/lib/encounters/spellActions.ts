/**
 * The spells of a player character's sheet as actions of a running fight
 * (phase E5; split from actions.ts, which the encounters page loads without
 * a fight). Pure; numbers come only from the rules text (`spellFacts` /
 * `spellAt`).
 */
import { clip } from '../validate';
import { germanFeet } from '../play/companions';
import { TOGGLE_CONDITIONS, type ToggleCondition } from '../play/conditions';
import { castingStats, statsFor, spellbookEntries, type CastingStats, type ItemSpellGrant, type SpellbookEntry } from '../play/spellbook';
import type { RulesContent } from '../rules/srd521/content';
import { halfOnSave, spellAt, spellFacts, withModifier, type SpellFacts } from '../rules/srd521/spellFacts';
import type { CharacterSheet } from '../rules/srd521/types';
import { localize, parseContentRef, type LocalizedText } from '../srd/content';
import { entryImage } from '../srd/entryImage';
import type { SrdImage } from '../srd/overrides';
import type { SpellFactsData, SpellSchool } from '../srd/schema';
import { entryTextFacts } from '../srd/spellFactsWire';
import { sentDistances } from './actions';
import { ATTACK_NAME_MAX, parseDamage, type AttackOption, type ExtraCost } from './events';

/** How far a spell gets, from its range in English or German: Touch, feet or metres; undefined for Self and everything else */
export function spellReach(text: string | undefined): Pick<AttackOption, 'reach' | 'range'> {
  const value = (text ?? '').trim();
  if (/^(?:touch|berührung)/i.test(value)) return { reach: 5 };
  const metres = /^(\d{1,4}(?:,\d)?) (?:m|Meter)\b/i.exec(value)?.[1];
  const feet = metres ? germanFeet(metres) : Number(/^(\d{1,4}) (?:feet|ft)\b/i.exec(value)?.[1] ?? 0);
  return sentDistances(feet ? { range: [feet, feet] } : {});
}

/** A spell of a sheet as an action; `at` builds the action for a slot level */
export interface SpellAction {
  entry: SpellbookEntry;
  name: string;
  concentration: boolean;
  school: SpellSchool;
  /** Its picture, for SRD spells that have one */
  image?: SrdImage;
  /** Its casting time when that is longer than an action, as the page writes it */
  longCast?: string;
  /** The action at a slot level (cantrips: the character level counts) */
  at: (castLevel: number) => AttackOption;
  /** Names of the items the spell is cast from (S2), by item reference */
  itemNames: ReadonlyMap<string, string>;
  /** Save DC and attack bonus of every way the character casts, its items included */
  stats: readonly CastingStats[];
  /** A campaign spell whose text and facts name no attack, save, damage or healing: a fight can roll nothing for it */
  unread?: true;
}

/** What casting a spell uses of the turn, from its casting time in English or German (G5); undefined: an action or longer */
export function castingCost(text: string | undefined): ExtraCost | undefined {
  const value = (text ?? '').trim().toLowerCase();
  return /^(?:bonus action|bonusaktion)/.test(value) ? 'bonus' : /^(?:reaction|reaktion)/.test(value) ? 'reaction' : undefined;
}

/** A casting time of a minute or more, without the note that it may be a Ritual; null for anything an action pays for */
export function longCastingTime(text: string): string | null {
  const time = text.trim().replace(/\s+(?:or|oder)\s+(?:a\s+)?ritual$/i, '');
  return /^\d+\s*(?:minuten?|minutes?|hours?|stunden?)$/i.test(time) ? time : null;
}

/** The rules files hold the page's language alone (srd/load.ts) */
const anyLanguage = (text: LocalizedText | undefined): string | undefined => text?.en ?? text?.de;

/** The action a spell is at a slot level */
export function spellAction(
  text: string | undefined,
  level: number,
  castLevel: number,
  characterLevel: number,
  stats: CastingStats | null,
  proficiency: number,
  name: string,
  concentration: boolean,
  stored?: SpellFactsData,
  read?: SpellFacts,
): AttackOption {
  const facts = spellFacts(text, stored, read);
  const at = spellAt(facts, level, castLevel, characterLevel);
  const modifier = stats ? stats.attackBonus - proficiency : 0;
  const damage = at.damage.length > 0 ? at.damage.map((entry) => withModifier(entry, modifier).replace(/\s+/g, '')).join('+') : null;
  const valid = damage && parseDamage(damage) ? damage : null;
  const base = { name: clip(name, ATTACK_NAME_MAX), ...(concentration ? { concentration: true as const } : {}) };
  const condition = facts.conditions.find((entry): entry is ToggleCondition => (TOGGLE_CONDITIONS as readonly string[]).includes(entry));
  if (facts.attack) return { ...base, toHit: Math.max(-10, Math.min(30, stats?.attackBonus ?? 0)), damage: valid };
  if (facts.save) {
    return {
      ...base,
      toHit: 0,
      damage: valid,
      save: { ability: facts.save, dc: Math.max(1, Math.min(40, stats?.saveDc ?? 10)), half: valid !== null && halfOnSave(facts, text) },
      ...(condition ? { condition } : {}),
    };
  }
  if (at.heal) {
    const formula = (at.heal.modifier && modifier !== 0 ? `${at.heal.dice}${modifier > 0 ? '+' : ''}${modifier}` : at.heal.dice).replace(/\s+/g, '');
    if (parseDamage(formula)) return { ...base, toHit: 0, damage: null, effect: true, heal: formula };
  }
  // Automatic damage (Magic Missile) or no roll at all (Bless)
  return { ...base, toHit: 0, damage: valid, effect: true };
}

/**
 * Castable spells of a sheet (class, feat and species spells, and spells of
 * the items in `grants`, S2; spells only in a Wizard's spellbook are left
 * out). Item charges are cast like on the sheet (`castOptions`).
 */
export function sheetSpellActions(sheet: CharacterSheet, content: RulesContent, locale: string, grants: readonly ItemSpellGrant[] = []): SpellAction[] {
  const stats = castingStats(sheet, content, grants);
  return spellbookEntries(sheet, content, grants)
    .filter((entry) => !entry.bookOnly)
    .flatMap((entry): SpellAction[] => {
      const spell = content.get('spell', entry.ref);
      if (!spell) return [];
      const own = statsFor(entry, stats, sheet);
      const text = spell.description?.en ?? Object.values(spell.description ?? {})[0];
      const name = localize(spell.name, locale);
      const concentration = spell.data.concentration === true;
      const cost = castingCost(anyLanguage(spell.data.castingTime));
      const read = entryTextFacts(spell);
      const facts = spellFacts(text, spell.data.facts, read);
      const unread = parseContentRef(entry.ref)?.source === 'campaign' && !facts.attack && !facts.save && !facts.heal && facts.damage.length === 0;
      const at = (castLevel: number) => spellAction(text, entry.level, castLevel, sheet.level, own, sheet.proficiencyBonus, name, concentration, spell.data.facts, read);
      const itemNames = new Map(entry.sources.flatMap((source) => (source.kind === 'item' ? [[source.ref, localize(content.get('item', source.ref)?.name ?? {}, locale)] as const] : [])));
      const reach = spellReach(anyLanguage(spell.data.range));
      const image = entryImage(spell);
      const long = longCastingTime(localize(spell.data.castingTime, locale));
      return [{ entry, name, concentration, school: spell.data.school, ...(image ? { image } : {}), ...(long ? { longCast: long } : {}), itemNames, stats, ...(unread ? { unread: true as const } : {}), at: (castLevel) => ({ ...at(castLevel), ...reach, ...(cost ? { cost } : {}) }) }];
    })
    .sort((a, b) => a.entry.level - b.entry.level || a.name.localeCompare(b.name, locale));
}
