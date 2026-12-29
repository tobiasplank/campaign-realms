/**
 * Every check a character can roll, as one searchable list (plan
 * 20261229_plan_fight_field.md; asking for rolls uses the same list): skills,
 * ability checks and saving throws with the sheet's values and the other
 * words people use for them. Pure.
 */
import type { TranslationDictionary } from '../../i18n/en';
import type { CharacterSheet } from '../rules/srd521/types';
import { textsMatch } from '../sheetSearch/search';
import { ABILITIES, SKILLS, type Ability, type Skill } from '../srd/schema';
import { compareLabels } from '../ui/collate';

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

export function checkEntries(sheet: Pick<CharacterSheet, 'skills' | 'abilities'> | null, dictionary: Pick<TranslationDictionary, 'rules' | 'characters'>, abilityOf: Readonly<Record<Skill, Ability>>, locale: string): CheckEntry[] {
  const { abilities, skills } = dictionary.rules;
  const { abilityAliases, skillAliases } = dictionary.characters.search;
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
