/**
 * A DM role's answer to a player's request for experience or a level, from
 * the start page. Imported directly there: the list of files behind an
 * `import()` would weigh more on that page than this module.
 */
import { openGrantedSection } from '../characters/sharing';
import type { CampaignCharacterRecord } from '../characters/wire';
import { uuidV7 } from '../crypto/campaignContent';
import type { Identity } from '../crypto/identity';
import { xpForLevel } from '../rules/srd521/advancement';
import { addLedgerEntry, entryForRequest, rejectRequest, type OpenRequest } from './advancements';
import { notifyAdvancement, updateLedger, type OpenLedger } from './advancementStore';
import type { CampaignKeys } from './keys';

interface Answering {
  campaignId: string;
  identity: Identity;
  keys: CampaignKeys;
  ledger: OpenLedger;
  records: readonly CampaignCharacterRecord[];
}

/** `cardLevel`: undefined when the character's card can't be opened; then the sheet says it */
export async function answerAdvancement({ campaignId, identity, keys, ledger, records }: Answering, open: OpenRequest, accepted: boolean, cardLevel: number | undefined): Promise<OpenLedger> {
  const { characterId, kind } = open.request;
  if (!accepted) return updateLedger(campaignId, keys, identity, ledger, (current) => rejectRequest(current, open.id));
  let level = cardLevel ?? null;
  if (level === null) {
    const record = records.find((entry) => entry.id === characterId);
    const sheet = record && (await openGrantedSection(characterId, 'sheet', record.sections.sheet, record.owner.signingKeys, keys));
    if (sheet?.ok) level = sheet.value.build.level;
  }
  // Asked only for a character's first entry, which starts from its level: never from a guessed one
  const startXp = () => {
    if (level === null) throw new Error('level-unknown');
    return xpForLevel(level);
  };
  const next = await updateLedger(campaignId, keys, identity, ledger, (current) => addLedgerEntry(current, entryForRequest(open, uuidV7(), new Date().toISOString()), startXp));
  void notifyAdvancement(campaignId, kind === 'xp' ? 'xp_awarded' : 'level_granted', [characterId]);
  return next;
}
