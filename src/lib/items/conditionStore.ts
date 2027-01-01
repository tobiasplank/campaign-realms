/**
 * Loading and saving the item condition settings of a campaign (phase L).
 * One row per campaign by convention; the newest readable row wins. A
 * campaign without one has conditions switched off.
 */
import type { Identity } from '../crypto/identity';
import type { CampaignKeys } from '../campaign/keys';
import { fetchCampaignContent, openCampaignContent, saveCampaignContent, type ContentHandle } from '../campaignContent/client';
import { CONDITION_CONTENT } from './kinds';
import { mayUse } from '../crypto/formerMembers';
import { saveWithRetry } from '../campaignContent/library';
import { defaultConditionSettings, type ConditionSettings } from './conditions';

export interface OpenConditionSettings {
  settings: ConditionSettings;
  /** null while the campaign has none (conditions off) */
  handle: ContentHandle | null;
  rekeyRequired: boolean;
  /** Newer settings exist but can't be read (damaged or no key yet), or nobody stands for these of a former member */
  unreadable: boolean;
}

export async function loadConditionSettings(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<OpenConditionSettings> {
  const records = (await fetchCampaignContent(campaignId, ['item_conditions'])).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  let unreadable = false;
  for (const record of records) {
    const opened = await openCampaignContent(CONDITION_CONTENT, record, keys, identity).catch(() => null);
    if (opened?.ok && opened.value.kind === 'item_conditions') return { settings: opened.value.payload, handle: opened.handle, rekeyRequired: record.rekeyRequired, unreadable: unreadable || !mayUse(opened.handle) };
    unreadable = true;
  }
  return { settings: defaultConditionSettings(), handle: null, rekeyRequired: false, unreadable };
}

/** DM roles; on a conflict (409) the caller reloads and decides again */
export async function saveConditionSettings(campaignId: string, settings: ConditionSettings, current: OpenConditionSettings, keys: CampaignKeys, identity: Identity): Promise<OpenConditionSettings> {
  const previous = current.handle;
  const handle = await saveWithRetry(() =>
    saveCampaignContent(CONDITION_CONTENT, { campaignId, kind: 'item_conditions', visibility: 'party', payload: settings, ...(previous ? { previous, rekey: current.rekeyRequired } : {}) }, keys, identity),
  );
  return { settings, handle, rekeyRequired: false, unreadable: false };
}
