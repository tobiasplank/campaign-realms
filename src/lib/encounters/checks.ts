/**
 * Every check a character can roll, as one searchable list (plan
 * 20261229_plan_fight_field.md; asking for rolls uses the same list): skills,
 * ability checks and saving throws with the sheet's values and the other
 * words people use for them. Pure.
 */
import type { TranslationDictionary } from '../../i18n/en';
import { textsMatch } from '../sheetSearch/search';
import { ABILITIES, SKILLS, type Ability, type Skill } from '../srd/schema';
import { compareLabels } from '../ui/collate';
import type { Combatant } from './state';

export type CheckKind = 'skill' | 'check' | 'save';

export interface CheckEntry {
  key: string;
  kind: CheckKind;
  ability: Ability;
  skill?: Skill;
  name: string;
  /** Null without a sheet: whoever is asked rolls with their own value */
  modifier: number | null;
  /** What the search finds it by, its name included */
  words: string[];
}

/** What a check is rolled with; a sheet has it, and so do the values of a creature */
export interface CheckValues {
  skills: Readonly<Record<Skill, { ability: Ability; bonus: number }>>;
  abilities: Readonly<Record<Ability, { modifier: number; save: number }>>;
}

/** The checks of a creature a DM role runs, from its stat block; null where the fight doesn't know its ability scores */
export function creatureChecks({ chase, saves }: Pick<Combatant, 'chase' | 'saves'>, abilityOf: Readonly<Record<Skill, Ability>>): CheckValues | null {
  const mods = chase?.mods;
  if (!mods || ABILITIES.some((ability) => mods[ability] === undefined)) return null;
  const mod = (ability: Ability) => mods[ability] ?? 0;
  return {
    skills: Object.fromEntries(SKILLS.map((skill) => [skill, { ability: abilityOf[skill], bonus: chase.skills?.[skill] ?? mod(abilityOf[skill]) }])) as CheckValues['skills'],
    abilities: Object.fromEntries(ABILITIES.map((ability) => [ability, { modifier: mod(ability), save: saves[ability] ?? mod(ability) }])) as CheckValues['abilities'],
  };
}

export function checkEntries(sheet: CheckValues | null, dictionary: Pick<TranslationDictionary, 'rules' | 'characters' | 'sheetSearchWords'>, abilityOf: Readonly<Record<Skill, Ability>>, locale: string): CheckEntry[] {
  const { abilities, skills } = dictionary.rules;
  const { abilityAliases, skillAliases } = dictionary.sheetSearchWords;
  const groups = dictionary.characters.sheet;
  const skillEntries = SKILLS.map((skill): CheckEntry => {
    const ability = sheet?.skills[skill].ability ?? abilityOf[skill];
    return { key: `skill:${skill}`, kind: 'skill', ability, skill, name: skills[skill], modifier: sheet?.skills[skill].bonus ?? null, words: [skills[skill], skillAliases[skill], abilities[ability], groups.skills] };
  }).sort((a, b) => compareLabels(a.name, b.name, locale));
  const perAbility = (kind: 'check' | 'save'): CheckEntry[] =>
    ABILITIES.map((ability) => ({
      key: `${kind}:${ability}`,
      kind,
      ability,
      name: abilities[ability],
      modifier: sheet ? sheet.abilities[ability][kind === 'save' ? 'save' : 'modifier'] : null,
      words: [abilities[ability], abilityAliases[ability], kind === 'save' ? groups.savingThrows : groups.abilityChecks],
    }));
  return [...skillEntries, ...perAbility('check'), ...perAbility('save')];
}

/** The checks a search finds; an empty search finds all */
export const findChecks = (entries: readonly CheckEntry[], query: string): CheckEntry[] => entries.filter((entry) => textsMatch(query, entry.words));

/** Skills fights ask for most; they stand first */
const OFTEN: ReadonlySet<Skill> = new Set(['acrobatics', 'athletics', 'stealth', 'insight', 'medicine', 'perception']);

export type CheckGroup = 'often' | 'more' | CheckKind;

/** The checks under their headings: all skills in two parts, the few of a search in one; empty groups stay out */
export function checkGroups(entries: readonly CheckEntry[]): { group: CheckGroup; entries: CheckEntry[] }[] {
  const of = (kind: CheckKind) => entries.filter((entry) => entry.kind === kind);
  const skills = of('skill');
  const often = (entry: CheckEntry) => entry.skill !== undefined && OFTEN.has(entry.skill);
  const parts: { group: CheckGroup; entries: CheckEntry[] }[] =
    skills.length === SKILLS.length ? [{ group: 'often', entries: skills.filter(often) }, { group: 'more', entries: skills.filter((entry) => !often(entry)) }] : [{ group: 'skill', entries: skills }];
  return [...parts, { group: 'check' as const, entries: of('check') }, { group: 'save' as const, entries: of('save') }].filter((part) => part.entries.length > 0);
}
