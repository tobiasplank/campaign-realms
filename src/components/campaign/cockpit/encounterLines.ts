/**
 * The running fight in the campaign's streams (phase P5a): its events as
 * lines and its combatants for their pictures. Loaded only while a fight
 * runs, because its texts are long (useCampaignStreams.ts).
 */
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/campaign';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/encounters';
import '../../../i18n/parts/fightLines';
import '../../../i18n/parts/vocabulary';
import { describeEncounter, type EventLine } from '../../../lib/encounters/describe';
import { stateOf } from '../../../lib/encounters/openedFights';
import type { Combatant } from '../../../lib/encounters/state';
import { readerOf } from '../../../lib/ui/address';

type Loaded = Parameters<typeof stateOf>[0];

/** Whom the lines call "you": the member's one character in the fight, also after it left; DM roles read names */
function reader({ events, authority }: Loaded, userId: string): string | null {
  if (authority.dmIds.has(userId)) return null;
  const joined = new Map(events.flatMap(({ scope, event }) => (scope === 'all' && event.t === 'join' ? event.combatants.map((item) => [item.pid, item.characterId] as const) : [])));
  return readerOf(joined.keys(), (pid) => {
    const character = joined.get(pid);
    return character !== undefined && authority.owners.get(character) === userId;
  });
}

export function encounterLines(encounter: Loaded, userId: string, dictionary: TranslationDictionary): EventLine[] {
  const { run, attack } = dictionary.encounters;
  return describeEncounter(encounter.events, encounter.authority, { ...dictionary.cockpitChat.encounter, ...dictionary.fightLines }, run.health, attack.outcomes, dictionary.vocabulary.conditions, dictionary.rules.abilities, dictionary.characters.sheet.actions, (type) => (type ? run.unknownKinds[type] : run.unknownCreature), reader(encounter, userId));
}

export const encounterCombatants = (encounter: Loaded): ReadonlyMap<string, Combatant> => new Map(stateOf(encounter).combatants.map((item) => [item.pid, item] as const));
