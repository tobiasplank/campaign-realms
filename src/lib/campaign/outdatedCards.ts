/**
 * Cards of characters whose keys changed after the page was made (follow-up of
 * plan 20261221_plan_next_stage/07): the server adds the characters to the
 * page before this browser renews the campaign's keys (a member left), so
 * their wraps fit the old keys only. Loaded only when a card stays closed.
 */
import { shared } from '../api/shared';
import { fetchCampaignRecords } from '../characters/client';
import type { CampaignCharacterRecord } from '../characters/wire';
import type { CampaignKeys } from './keys';

/** What the wraps of a card depend on */
const RECORD_TABLES = ['characters', 'character_key_grants', 'campaign_keys', 'campaign_members'] as const;

/** The card's wraps were made for campaign keys older than the ones held now */
function outdatedWraps(record: CampaignCharacterRecord, keys: CampaignKeys): boolean {
  const grants = record.sections.card?.grants ?? [];
  const held = { campaign: keys.keys.campaign?.version ?? 0, campaign_gm: keys.dmKeypair ? keys.state.versions.dm : 0 };
  return grants.some((grant) => grant.campaignKeyVersion < held[grant.recipientKind]);
}

/** Those of the closed records with outdated wraps as they are now, loaded once for all callers of the page */
export async function reloadOutdated(campaignId: string, closed: readonly CampaignCharacterRecord[], keys: CampaignKeys): Promise<CampaignCharacterRecord[]> {
  const outdated = new Set(closed.filter((record) => outdatedWraps(record, keys)).map((record) => record.id));
  if (outdated.size === 0) return [];
  const fresh = await shared(`character-records:${campaignId}`, { campaignId, tables: RECORD_TABLES }, () => fetchCampaignRecords(campaignId));
  return fresh.filter((record) => outdated.has(record.id));
}
