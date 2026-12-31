/**
 * Reading and storing a campaign's own means of travel (plan 10, step 1b).
 * Sharing one and taking it back change who may read its row, which gives it
 * a new key each time; the server drops the old one at once.
 */
import type { CampaignKeys } from '../../campaign/keys';
import { deleteCampaignContent, fetchCampaignContent, openCampaignContent, saveCampaignContent, type ContentHandle } from '../../campaignContent/client';
import { saveWithRetry } from '../../campaignContent/library';
import type { Identity } from '../../crypto/identity';
import { MEANS_CONTENT } from '../kinds';
import type { OwnMeans, TravelMeans } from './means';

export interface StoredMeans {
  means: OwnMeans;
  /** Players can choose it */
  shared: boolean;
  handle: ContentHandle;
  rekeyRequired: boolean;
}

/** All the caller may read; what can't be opened is left out */
export async function loadMeans(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<StoredMeans[]> {
  const records = await fetchCampaignContent(campaignId, ['travel_means']);
  const opened = await Promise.all(
    records.map(async (record): Promise<StoredMeans[]> => {
      const result = await openCampaignContent(MEANS_CONTENT, record, keys, identity);
      return result.ok ? [{ means: { ...result.value.payload, id: record.id }, shared: record.visibility === 'party', handle: result.handle, rekeyRequired: record.rekeyRequired }] : [];
    }),
  );
  return opened.flat();
}

/** New ones are stored under `id`, so sending them once more after a lost answer never makes a second row. Returns the id of the row. */
export async function saveMeans(campaignId: string, payload: TravelMeans, shared: boolean, before: StoredMeans | null, newId: string, keys: CampaignKeys, identity: Identity): Promise<string> {
  const { id } = await saveWithRetry(() =>
    saveCampaignContent(MEANS_CONTENT, { campaignId, kind: 'travel_means', visibility: shared ? 'party' : 'gm', payload, ...(before ? { previous: before.handle, rekey: before.rekeyRequired } : { id: newId }) }, keys, identity),
  );
  return id;
}

export const deleteMeans = (campaignId: string, { means }: StoredMeans): Promise<void> => deleteCampaignContent(campaignId, means.id);
