/**
 * An own character with its limits, for work any page of the campaign does on
 * it without its sheet: taking over changed values (ValuesTakeover.tsx) and
 * rolling what a DM role asks for (RollTakeover.tsx).
 */
import type { CampaignKeys } from '../../../lib/campaign/keys';
import { fetchOwnCharacter } from '../../../lib/characters/client';
import type { CharacterRecord } from '../../../lib/characters/wire';
import type { Identity } from '../../../lib/crypto/identity';
import { loadCharacterSheets, type DerivedSheet } from '../../../lib/encounters/initiative';
import { loadWizardSources } from '../../../lib/srd/wizardSources';

export interface LinkedCharacter {
  record: CharacterRecord;
  derived: DerivedSheet;
}

/** `fresh`: also a character nobody has played yet, who gets a play state with the first change (a rest of the group). Null where nothing can be written now. A sheet with a part missing would cut what is spent to wrong limits */
export async function loadLinkedCharacter({ characterId, campaignId, identity, keys, fresh = false }: { characterId: string; campaignId: string; identity: Identity; keys: CampaignKeys; fresh?: boolean }): Promise<LinkedCharacter | null> {
  const [record, sources] = await Promise.all([fetchOwnCharacter(characterId), loadWizardSources()]);
  if (!record || record.campaignId !== campaignId || record.rekeyRequired || (!fresh && !record.sections.state)) return null;
  let complete = true;
  const sheets = await loadCharacterSheets({ campaignId, keys, identity, sources, own: [record], shared: [], onGap: () => (complete = false) });
  const derived = sheets.get(characterId);
  return derived && complete ? { record, derived } : null;
}
