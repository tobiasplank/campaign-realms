/**
 * What NPCs carry when a DM has no page of theirs open (plan
 * 20261229_plan_npc_like_characters.md, phase 5): the starting equipment of
 * those with class levels, and the gear of a stat block, which goes into the
 * inventory when a fight begins or ends.
 */
import { loadCurrencyBook } from '../campaign/currencyStore';
import { countingChanges, fetchInventory, openInventory, recordInventoryChanges } from '../campaign/inventoryStore';
import type { CampaignKeys } from '../campaign/keys';
import type { StartingEquipment } from '../campaign/startingEquipment';
import { mayUse } from '../crypto/formerMembers';
import type { Identity } from '../crypto/identity';
import type { RulesContent } from '../rules/srd521/content';
import { deriveCharacterSheet } from '../rules/srd521/derive';
import { openNpcSection, openNpcSectionWith } from './client';
import { fetchCheckedNpcs } from './formerValues';
import { blockGear, gearChangeId, gearStep, missingGear } from './gearFill';
import { parseNpcStatBlockSheet } from './statBlock';
import type { NpcListResponse } from './wire';

/** Starting equipment of NPCs with class levels, by NPC id; the others have none, and those whose sheet can't be read are left out */
export async function npcEquipment(list: NpcListResponse, keys: CampaignKeys, identity: Identity, content: () => RulesContent): Promise<Map<string, StartingEquipment>> {
  const found = new Map<string, StartingEquipment>();
  const records = list.records.filter((record) => record.settings.combat === 'build');
  if (records.length === 0) return found;
  const rules = content();
  await Promise.all(
    records.map(async (record) => {
      try {
        const sheet = await openNpcSection(record, 'sheet', list, keys, identity);
        if (sheet.ok && mayUse(sheet)) found.set(record.id, deriveCharacterSheet(sheet.value.build, rules).equipment);
      } catch (err) {
        console.warn('[npc] Deriving the starting equipment failed:', err instanceof Error ? err.name : 'unknown');
      }
    }),
  );
  return found;
}

/** DM roles: gives NPCs the gear of new values that nobody has looked at yet; one that fails leaves the others alone */
export async function fillGear(campaignId: string, keys: CampaignKeys, identity: Identity, npcIds: readonly string[], loadContent: () => Promise<RulesContent>, reason: string): Promise<void> {
  const list = await fetchCheckedNpcs(campaignId, keys, identity, npcIds);
  const records = list.records.filter((record) => record.settings.combat === 'statblock' && npcIds.includes(record.id));
  const opened = await Promise.all(records.map(async (record) => ({ id: record.id, sheet: await openNpcSectionWith(record, 'sheet', parseNpcStatBlockSheet, list, keys, identity).catch(() => null) })));
  // Values from before `assigned` only get an offer on the NPC's page
  const fresh = opened.flatMap(({ id, sheet }) => (sheet?.ok && mayUse(sheet) && sheet.value.assigned ? [{ id, data: sheet.value.statBlock, assigned: sheet.value.assigned }] : []));
  if (fresh.length === 0) return;
  const [response, { book }, content] = await Promise.all([fetchInventory(campaignId, fresh.map(({ id }) => id)), loadCurrencyBook(campaignId, keys, identity), loadContent()]);
  const { entries, unread } = await openInventory(campaignId, response, { kind: 'dm', keys });
  await Promise.all(
    fresh.map(async ({ id, data, assigned }) => {
      try {
        const ledger = { changes: countingChanges(entries, id, book, null), unreadable: unread.filter(({ entry }) => entry.characterId === id).length };
        const missing = missingGear(blockGear(data, content).items, ledger.changes, book);
        const changeId = await gearChangeId(id, assigned);
        if (gearStep(assigned, changeId, missing, ledger) !== 'fill') return;
        await recordInventoryChanges(campaignId, keys, identity, response, [{ id: changeId, characterId: id, coins: {}, items: missing, reason }], null);
      } catch (err) {
        console.error('[npc] Adding the gear failed:', err instanceof Error ? err.name : 'unknown');
      }
    }),
  );
}
