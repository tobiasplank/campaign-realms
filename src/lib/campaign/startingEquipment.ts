/**
 * Starting equipment of characters for DM roles (phase P2c): the coins and
 * items the sheet derives from the build. The inventory ledger adds its
 * changes on top. Sheets are opened with the DM key and derived with the
 * content each character may use.
 */
import type { Identity } from '../crypto/identity';
import type { CampaignCharacterRecord } from '../characters/wire';
import { contentForCharacter, loadCampaignContext } from '../characters/campaignCheck';
import { openGrantedSection } from '../characters/sharing';
import { deriveCharacterSheet } from '../rules/srd521/derive';
import type { ContentSource } from '../rules/srd521/content';
import type { CharacterSheetSection } from '../rules/srd521/parse';
import type { CharacterSheet } from '../rules/srd521/types';
import type { CampaignKeys } from './keys';

export type StartingEquipment = CharacterSheet['equipment'];

/** Starting equipment by character id; characters whose sheet can't be opened are left out */
export async function loadStartingEquipment(
  campaignId: string,
  records: readonly CampaignCharacterRecord[],
  keys: CampaignKeys,
  identity: Identity,
  sources: ContentSource[],
): Promise<Map<string, StartingEquipment>> {
  const context = await loadCampaignContext(campaignId, keys, identity);
  const result = new Map<string, StartingEquipment>();
  await Promise.all(
    records.map(async (record) => {
      try {
        const sheet = await openGrantedSection(record.id, 'sheet', record.sections.sheet, record.owner.signingKeys, keys);
        if (!sheet.ok) return;
        const value: CharacterSheetSection = sheet.value;
        result.set(record.id, deriveCharacterSheet(value.build, contentForCharacter(sources, context, record.id)).equipment);
      } catch (err) {
        console.warn('[inventory] Deriving the starting equipment failed:', record.id, err);
      }
    }),
  );
  return result;
}
