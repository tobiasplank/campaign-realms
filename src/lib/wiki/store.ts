/**
 * Loading and saving wiki entries (phase P3): campaign content of kind
 * 'wiki', opened with the campaign key ('party') or the DM key ('gm').
 */
import type { Identity } from '../crypto/identity';
import type { CampaignKeys } from '../campaign/keys';
import { deleteCampaignContent, fetchCampaignContent, openCampaignContent, saveCampaignContent, type ContentHandle } from '../campaignContent/client';
import type { CampaignContentVisibility } from '../../types/database.types';
import type { WikiPayload } from './entry';
import { wikiCode, type WikiItem } from './graph';

export interface OpenWikiItem extends WikiItem {
  handle: ContentHandle;
}

export interface WikiLoad {
  items: OpenWikiItem[];
  /** Rows the reader holds a key for but can't open (damaged or unsigned) */
  unreadable: number;
}

export async function loadWiki(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<WikiLoad> {
  const records = await fetchCampaignContent(campaignId, ['wiki']);
  const items: OpenWikiItem[] = [];
  let unreadable = 0;
  await Promise.all(
    records.map(async (record) => {
      const opened = await openCampaignContent(record, keys, identity).catch(() => null);
      if (!opened?.ok || opened.value.kind !== 'wiki') {
        // Rows without a key are entries the reader may not see
        if (!opened || opened.ok || opened.reason !== 'no-key') unreadable++;
        return;
      }
      items.push({ id: record.id, code: wikiCode(record.id), visibility: record.visibility, payload: opened.value.payload, updatedAt: record.updatedAt, handle: opened.handle });
    }),
  );
  return { items, unreadable };
}

/** Stores a new entry or the next revision; a visibility change re-keys it */
export function saveWikiEntry(
  campaignId: string,
  payload: WikiPayload,
  visibility: Extract<CampaignContentVisibility, 'party' | 'gm'>,
  previous: ContentHandle | null,
  keys: CampaignKeys,
  identity: Identity,
  id?: string,
): Promise<ContentHandle> {
  return saveCampaignContent({ campaignId, kind: 'wiki', visibility, payload, ...(previous ? { previous } : {}), ...(id ? { id } : {}) }, keys, identity);
}

export const deleteWikiEntry = (campaignId: string, id: string) => deleteCampaignContent(campaignId, id);
