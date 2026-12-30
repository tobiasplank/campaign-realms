/**
 * The rows of a character's training (armor, weapons, tools, languages) as the
 * Features tab, the whole sheet and the search show them. On its own, so
 * views that list them don't load the search index.
 */
import '../../../i18n/parts/characters';
import type { TranslationDictionary } from '../../../i18n/en';
import type { CharacterSheet } from '../../../lib/rules/srd521/types';
import { formatMessage } from '../../../lib/ui/format';
import { trainingKindLabel, trainingLabel, type RulesLabels } from '../labels';
import type { TrainingKind } from './searchContext';

export function trainingRows(sheet: CharacterSheet, labels: RulesLabels, dictionary: TranslationDictionary): [TrainingKind, string, string[]][] {
  const view = dictionary.characters.view;
  // Proficiencies a Dungeon Master added say so (plan 20261222_plan_assistant_gaps.md, step 2)
  const added = sheet.extraTraining;
  const names = (kind: 'item' | 'language', refs: readonly string[], extra: readonly string[] = []) =>
    refs.map((ref) => (extra.includes(ref) ? formatMessage(view.addedByDm, { name: labels.entry(kind, ref) }) : labels.entry(kind, ref)));
  const marked = (kind: 'armor' | 'weaponCategories', value: string) => {
    const name = trainingLabel(kind, value, labels, dictionary);
    return (added?.[kind] as readonly string[] | undefined)?.includes(value) ? formatMessage(view.addedByDm, { name }) : name;
  };
  // Skills and saving throws show their proficiency where they are rolled; this row says which came from a Dungeon Master
  const others = (['skills', 'expertise', 'saves'] as const).flatMap((kind) => (added?.[kind].length ? [`${trainingKindLabel(kind, dictionary)}: ${added[kind].map((value) => trainingLabel(kind, value, labels, dictionary)).join(', ')}`] : []));
  return [
    ['armor', view.armor, sheet.proficiencies.armor.map((value) => marked('armor', value))],
    ['weapons', view.weapons, [...sheet.proficiencies.weaponCategories.map((value) => marked('weaponCategories', value)), ...names('item', added?.weapons ?? [], added?.weapons)]],
    ['masteries', dictionary.characters.sheet.weaponMasteries, sheet.weaponMasteries.map((ref) => labels.entry('item', ref))],
    ['tools', view.tools, names('item', sheet.proficiencies.tools, added?.tools)],
    ['languages', view.languages, names('language', sheet.proficiencies.languages, added?.languages)],
    ...(others.length > 0 ? [['added', dictionary.characters.trainingFromDm, others] as [TrainingKind, string, string[]]] : []),
  ];
}
