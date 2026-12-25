/**
 * The running fight in the campaign's streams (phase P5a): its events as
 * lines and its combatants for their pictures. Loaded only while a fight
 * runs, because its texts are long (useCampaignStreams.ts).
 */
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/campaign';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/complications';
import '../../../i18n/parts/encounters';
import '../../../i18n/parts/fightLines';
import '../../../i18n/parts/vocabulary';
import { entryText } from '../../../lib/encounters/complications';
import { describeEncounter, type EventLine } from '../../../lib/encounters/describe';
import { stateOf } from '../../../lib/encounters/openedFights';
import { fightReader } from '../../../lib/encounters/reader';
import type { Combatant } from '../../../lib/encounters/state';

type Loaded = Parameters<typeof stateOf>[0];

export function encounterLines(encounter: Loaded, userId: string, dictionary: TranslationDictionary): EventLine[] {
  const { run, attack } = dictionary.encounters;
  return describeEncounter(encounter.events, encounter.authority, { ...dictionary.cockpitChat.encounter, ...dictionary.fightLines }, run.health, attack.outcomes, dictionary.vocabulary.conditions, dictionary.rules.abilities, dictionary.characters.sheet.actions, (type) => (type ? run.unknownKinds[type] : run.unknownCreature), fightReader(encounter, userId), (entry) => entryText(entry, dictionary.complications.entries));
}

export const encounterCombatants = (encounter: Loaded): ReadonlyMap<string, Combatant> => new Map(stateOf(encounter).combatants.map((item) => [item.pid, item] as const));
