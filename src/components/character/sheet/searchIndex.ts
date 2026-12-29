/**
 * Search index of the character sheet tabs: one entry per roll, attack,
 * action, spell, item, feature and story field, with its name in every
 * language of the app (content names from LocalizedText, vocabulary from the
 * dictionaries). Modules carry their headings and the extra words from
 * `characters.search.aliases`. The ids are shared with the tab components
 * (`searchId` in searchContext.ts), which hide entries without a hit.
 */
import { hasSpells, sheetSpellRefs } from '../../../lib/rules/srd521/featureSpells';
import { OTHER_SENSES } from '../../../lib/rules/srd521/grantEffects';
import type { Locale } from '../../../i18n';
import '../../../i18n/parts/characterWizard';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/vocabulary';
import type { TranslationDictionary } from '../../../i18n/en';
import { ABILITIES, SKILLS, type MonsterSection } from '../../../lib/srd/schema';
import type { LocalizedText } from '../../../lib/srd/content';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import { STORY_FIELDS, type CharacterStorySection } from '../../../lib/rules/srd521/parse';
import type { CharacterBuild, CharacterSheet } from '../../../lib/rules/srd521/types';
import { UNARMED_STRIKE, weaponAttacks } from '../../../lib/play/attacks';
import type { PlayLimits } from '../../../lib/play/state';
import { searchTerm, type SearchEntry, type SearchIndex, type SearchModule, type SearchTerm } from '../../../lib/sheetSearch/search';
import { formatMessage } from '../../../lib/ui/format';
import { profileFact, profileFactKeys } from './profileFacts';
import { featureName, trainingKindLabel, trainingLabel, type RulesLabels } from '../labels';
import { searchId, type ModuleId, type TrainingKind } from './searchContext';
import { STANDARD_ACTIONS } from '../../../lib/play/standardActions';

export interface LocaleLabels {
  locale: Locale;
  dictionary: TranslationDictionary;
  labels: RulesLabels;
}

export interface SheetIndexInput {
  sheet: CharacterSheet;
  content: RulesContent;
  build: CharacterBuild | null;
  story: CharacterStorySection | null;
  notes: string;
  /** The player's own notes from the play state */
  playNotes?: string;
  limits: PlayLimits | null;
  /** Labels of every language with a dictionary */
  locales: readonly LocaleLabels[];
  /** The entries of a stat block, in place of the actions of a class */
  creature?: readonly CreatureEntryTerms[];
  /** Companion names, their creature in every language, and the player's notes on them */
  companions?: readonly { id: string; names: string[]; notes: string }[];
}

export interface CreatureEntryTerms {
  /** Section and place in it */
  key: string;
  section: MonsterSection;
  name: LocalizedText;
}

/** The training rows of the Features tab, shared with FeaturesTab */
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

export function buildSheetIndex({ sheet, content, build, story, notes, playNotes = '', limits, locales, companions = [], creature }: SheetIndexInput): SearchIndex {
  const entries: SearchEntry[] = [];
  const modules: SearchModule[] = [];

  /** Terms of every language, without empty texts and repeats */
  const terms = (texts: (entry: LocaleLabels) => (string | null | undefined)[]): SearchTerm[] => {
    const seen = new Set<string>();
    const out: SearchTerm[] = [];
    for (const entry of locales) {
      for (const text of texts(entry)) {
        if (!text || seen.has(`${entry.locale}:${text}`)) continue;
        seen.add(`${entry.locale}:${text}`);
        out.push(searchTerm(text, entry.locale));
      }
    }
    return out;
  };
  const module = (id: ModuleId, tab: string, headings: (entry: LocaleLabels) => string[]) =>
    modules.push({ id, tab, terms: terms((entry) => [...headings(entry), entry.dictionary.characters.search.aliases[id]]) });
  const add = (id: string, tab: string, moduleId: ModuleId, texts: (entry: LocaleLabels) => (string | null | undefined)[], free: string[] = []) =>
    entries.push({ id, tab, module: moduleId, terms: [...terms(texts), ...free.filter(Boolean).map((text) => searchTerm(text, null))] });

  // Rolls
  module('checks', 'abilities', ({ dictionary }) => [dictionary.characters.sheet.abilityChecks]);
  module('saves', 'abilities', ({ dictionary }) => [dictionary.characters.sheet.savingThrows, dictionary.characters.view.savingThrow]);
  module('skills', 'abilities', ({ dictionary }) => [dictionary.characters.sheet.skills]);
  module('senses', 'abilities', ({ dictionary }) => [dictionary.characters.sheet.senses]);
  module('defenses', 'abilities', ({ dictionary }) => [dictionary.characters.sheet.defenses]);
  module('weaknesses', 'abilities', ({ dictionary }) => [dictionary.characters.sheet.weaknesses]);
  /** Other common names of a vocabulary entry, one term each ("Erste Hilfe" stays one) */
  const aliasList = (text: string) => text.split(',').map((alias) => alias.trim());
  for (const ability of ABILITIES) {
    add(searchId.check(ability), 'abilities', 'checks', ({ labels, dictionary }) => [
      labels.ability(ability),
      labels.abilityShort(ability),
      formatMessage(dictionary.characters.play.checkLabel, { ability: labels.ability(ability) }),
      ...aliasList(dictionary.characters.search.abilityAliases[ability]),
    ]);
    add(searchId.save(ability), 'abilities', 'saves', ({ labels, dictionary }) => [
      labels.ability(ability),
      labels.abilityShort(ability),
      formatMessage(dictionary.characters.play.saveLabel, { ability: labels.ability(ability) }),
      ...aliasList(dictionary.characters.search.abilityAliases[ability]),
    ]);
  }
  for (const skill of SKILLS) {
    add(searchId.skill(skill), 'abilities', 'skills', ({ labels, dictionary }) => [labels.skill(skill), ...aliasList(dictionary.characters.search.skillAliases[skill])]);
  }
  add(searchId.sense('perception'), 'abilities', 'senses', ({ dictionary }) => [dictionary.characters.sheet.passivePerception]);
  add(searchId.sense('insight'), 'abilities', 'senses', ({ dictionary }) => [dictionary.characters.sheet.passiveInsight]);
  add(searchId.sense('investigation'), 'abilities', 'senses', ({ dictionary }) => [dictionary.characters.sheet.passiveInvestigation]);
  if (sheet.darkvision > 0) add(searchId.sense('darkvision'), 'abilities', 'senses', ({ dictionary }) => [dictionary.characters.sheet.darkvision]);
  for (const sense of OTHER_SENSES) if ((sheet.creature?.senses ?? sheet.traits?.senses)?.[sense]) add(searchId.sense(sense), 'abilities', 'senses', ({ dictionary }) => [dictionary.characters.sheet[sense]]);
  add(searchId.resistances, 'abilities', 'defenses', ({ dictionary }) => {
    const types = dictionary.vocabulary.damageTypes;
    return [dictionary.characters.sheet.resistances, ...sheet.resistances.map((type) => types[type as keyof typeof types])];
  });
  add(searchId.vulnerabilities, 'abilities', 'weaknesses', ({ dictionary }) => [dictionary.characters.sheet.vulnerabilities]);

  // Actions
  module('attacks', 'actions', ({ dictionary }) => [dictionary.characters.play.attacks]);
  if (creature) {
    for (const { key, section, name } of creature) add(searchId.entry(key), 'actions', 'attacks', ({ labels, dictionary }) => [labels.text(name), dictionary.statBlock.sections[section]]);
  } else {
    module('uses', 'actions', ({ dictionary }) => [dictionary.characters.sheet.uses]);
    module('standard', 'actions', ({ dictionary }) => [dictionary.characters.sheet.standardActions]);
    for (const ref of new Set(weaponAttacks(sheet, content).map((attack) => attack.ref))) {
      add(searchId.attack(ref), 'actions', 'attacks', ({ labels, dictionary }) => [ref === UNARMED_STRIKE ? dictionary.characters.play.unarmedStrike : labels.entry('item', ref)]);
    }
    for (const use of limits?.uses ?? []) add(searchId.use(use.key), 'actions', 'uses', ({ labels }) => [labels.text(use.name) || use.key]);
    for (const action of STANDARD_ACTIONS) add(searchId.action(action), 'actions', 'standard', ({ dictionary }) => [dictionary.characters.sheet.actions[action].name]);
  }

  // Spellbook
  if (hasSpells(sheet)) {
    module('slots', 'spells', ({ dictionary }) => [dictionary.characters.sheet.spellSlots]);
    module('spellcasting', 'spells', ({ dictionary }) => [dictionary.characters.view.spellcastingHeading, dictionary.characters.sheet.tabs.spells]);
    (limits?.slots ?? []).forEach((count, index) => {
      if (count > 0) add(searchId.slot(index + 1), 'spells', 'slots', ({ dictionary }) => [formatMessage(dictionary.characters.play.slotLevel, { level: index + 1 })]);
    });
    if (limits?.pact) {
      const level = limits.pact.level;
      add(searchId.pact, 'spells', 'slots', ({ dictionary }) => [formatMessage(dictionary.characters.play.pactSlots, { level })]);
    }
    for (const casting of sheet.spellcastingClasses) {
      add(searchId.castingStats(casting.prefix), 'spells', 'spellcasting', ({ labels, dictionary }) => [
        dictionary.characterWizard.spellsStep.saveDc,
        dictionary.characterWizard.spellsStep.attack,
        labels.entry('class', casting.class),
      ]);
    }
    for (const group of sheet.spellGroups) {
      add(searchId.castingStats(group.key), 'spells', 'spellcasting', ({ labels, dictionary }) => [
        dictionary.characterWizard.spellsStep.saveDc,
        dictionary.characterWizard.spellsStep.attack,
        labels.entry(group.source, group.ref),
        ...(group.option ? [labels.text(group.option)] : []),
      ]);
    }
    const spells = sheetSpellRefs(sheet);
    for (const ref of spells) add(searchId.spell(ref), 'spells', 'spellcasting', ({ labels }) => [labels.entry('spell', ref)]);
  }

  // Inventory
  module('equipment', 'inventory', ({ dictionary }) => [dictionary.characters.sheet.equipment, dictionary.characters.sheet.tabs.inventory]);
  sheet.equipment.items.forEach((item, index) => add(searchId.item(index), 'inventory', 'equipment', ({ labels }) => [labels.entry('item', item.item)]));
  if (sheet.equipment.coins > 0) {
    add(searchId.coins, 'inventory', 'equipment', ({ dictionary }) => [formatMessage(dictionary.characters.view.coins, { gp: sheet.equipment.coins / 100 })]);
  }

  // Features
  module('classFeatures', 'features', ({ dictionary }) => [dictionary.characters.sheet.classFeatures]);
  module('speciesTraits', 'features', ({ dictionary }) => [dictionary.characters.sheet.speciesTraits]);
  module('feats', 'features', ({ dictionary }) => [dictionary.characters.sheet.feats]);
  module('training', 'features', ({ dictionary }) => [dictionary.characters.sheet.training]);
  for (const feature of sheet.features) {
    if (feature.source === 'feat') continue;
    add(searchId.feature(feature), 'features', feature.source === 'species' ? 'speciesTraits' : 'classFeatures', ({ labels }) => [featureName(feature, content, labels)]);
  }
  for (const ref of sheet.feats) add(searchId.feat(ref), 'features', 'feats', ({ labels }) => [labels.entry('feat', ref)]);
  for (const kind of ['armor', 'weapons', 'masteries', 'tools', 'languages', 'added'] as const) {
    add(searchId.training(kind), 'features', 'training', ({ labels, dictionary }) => {
      const row = trainingRows(sheet, labels, dictionary).find(([candidate]) => candidate === kind);
      return row && row[2].length > 0 ? [row[1], ...row[2]] : [];
    });
  }

  // Persona
  module('facts', 'persona', () => []);
  module('story', 'persona', ({ dictionary }) => [dictionary.characters.view.storyHeading]);
  module('notes', 'persona', ({ dictionary }) => [dictionary.characters.view.notesHeading]);
  if (build?.background) add(searchId.fact('background'), 'persona', 'facts', ({ labels, dictionary }) => [dictionary.characters.sheet.background, labels.entry('background', build.background)]);
  if (build?.alignment) {
    const alignment = build.alignment;
    add(searchId.fact('alignment'), 'persona', 'facts', ({ dictionary }) => [dictionary.characters.sheet.alignment, dictionary.rules.alignments[alignment]]);
  }
  for (const key of profileFactKeys(story)) add(searchId.fact(key), 'persona', 'facts', ({ dictionary }) => profileFact(story, key, dictionary));
  for (const field of STORY_FIELDS) {
    const text = story?.fields[field].trim();
    if (text) add(searchId.story(field), 'persona', 'story', ({ dictionary }) => [dictionary.characterWizard.detailsStep.fields[field]], [text]);
  }
  if (notes.trim()) add(searchId.notes, 'persona', 'notes', () => [], [notes]);
  if (playNotes.trim()) add(searchId.playNotes, 'persona', 'notes', ({ dictionary }) => [dictionary.characters.conditions.playNotes], [playNotes]);

  // Companions
  module('companions', 'companions', ({ dictionary }) => [dictionary.characters.companions.heading]);
  for (const companion of companions) add(searchId.companion(companion.id), 'companions', 'companions', () => [], [...companion.names, companion.notes]);

  // Entries without any term (empty training rows) never match
  return { modules, entries: entries.filter((entry) => entry.terms.length > 0) };
}
