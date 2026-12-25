/**
 * Rows whose id is worked out from what they belong to (`keyedRowId`) can't
 * be stored a second time beside a damaged one; it is written over instead
 * (hidden links, 2026-12-25).
 */
import type { CampaignKeys } from '../campaign/keys';
import type { Identity } from '../crypto/identity';
import { fetchCampaignContent, openCampaignContent, type ContentHandle } from './client';
import type { ContentKinds } from './registry';
import type { CampaignContentKind } from '../../types/database.types';

/**
 * The row that holds this id but can't be read by anybody (damaged, or its
 * author is gone), as something to write over; null when it can be read or
 * only these keys don't open it.
 */
export async function unreadableRow<K extends ContentKinds>(kinds: K, campaignId: string, kind: CampaignContentKind, id: string, keys: CampaignKeys, identity: Identity): Promise<ContentHandle | null> {
  const record = (await fetchCampaignContent(campaignId, [kind])).find((row) => row.id === id);
  const opened = record && (await openCampaignContent(kinds, record, keys, identity));
  if (!record || !opened || opened.ok || opened.reason === 'no-key') return null;
  const { keyVersion, revision } = record.envelope;
  // Stored with a new key, so the old one is not missed
  return { id, campaignId, kind: record.kind, visibility: record.visibility, key: new Uint8Array(), keyVersion, revision };
}
