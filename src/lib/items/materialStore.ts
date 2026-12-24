/**
 * Adds the repair material package to a campaign (homebrew package of the
 * item condition house rule): one campaign item per material and grade the
 * campaign has no item for yet, visible to every member (shops, loot,
 * inventories). Used by the content area and by the material rule.
 */
import type { Identity } from '../crypto/identity';
import type { CampaignKeys } from '../campaign/keys';
import { fetchCampaignContent, openCampaignContent, saveCampaignContent } from '../campaignContent/client';
import { LIBRARY_CONTENT } from '../campaignContent/kinds';
import { saveWithRetry } from '../campaignContent/library';
import { materialPayload, missingMaterials, type MaterialTexts } from './materials';

/** Items of the campaign that are repair materials, as stored */
export async function loadCampaignItems(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<{ data: Record<string, unknown> }[]> {
  const records = await fetchCampaignContent(campaignId, ['item']);
  const opened = await Promise.all(records.map((record) => openCampaignContent(LIBRARY_CONTENT, record, keys, identity).catch(() => null)));
  return opened.flatMap((result) => (result?.ok && result.value.kind === 'item' ? [{ data: result.value.payload.data }] : []));
}

/** Creates the missing materials; returns how many were added */
export async function addMaterialPack(campaignId: string, keys: CampaignKeys, identity: Identity, texts: Record<string, MaterialTexts>): Promise<number> {
  const missing = missingMaterials(await loadCampaignItems(campaignId, keys, identity));
  for (const definition of missing) {
    await saveWithRetry(() => saveCampaignContent(LIBRARY_CONTENT, { campaignId, kind: 'item', visibility: 'party', payload: materialPayload(definition, texts) }, keys, identity));
  }
  return missing.length;
}
