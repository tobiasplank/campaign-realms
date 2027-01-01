/**
 * NPC values of members who deleted their account (plan
 * documentation/20261225_plan_account_deletion.md, section 9): what nobody
 * confirmed in time is checked by the browser of a DM right where a fight, a
 * rest or the NPC's page meets it, so nobody is asked about values that are
 * possible. The check itself (formerCheck.ts) loads only where one waits.
 */
import type { CampaignKeys } from '../campaign/keys';
import type { Identity } from '../crypto/identity';
import { fetchNpcs } from './client';
import type { NpcListResponse, NpcRecord } from './wire';

/** Sheet or play state are by a former member, and no DM stands for them yet */
export const valuesWait = ({ settings, sections }: Pick<NpcRecord, 'settings' | 'sections'>): boolean =>
  settings.combat !== 'none' && [sections.sheet, sections.state].some((stored) => stored?.envelope.sig === '' && stored.origin?.state === 'unconfirmed');

/** The list once this DM's browser has taken what waits in it and is possible; `npcIds` names whom alone it is about */
export async function withCheckedValues(list: NpcListResponse, campaignId: string, keys: CampaignKeys, identity: Identity, npcIds?: readonly string[]): Promise<NpcListResponse> {
  if (!keys.dmKeypair) return list;
  const waiting = list.records.filter((record) => (!npcIds || npcIds.includes(record.id)) && valuesWait(record));
  if (waiting.length === 0) return list;
  try {
    const { takePossibleValues } = await import('./formerCheck');
    return (await takePossibleValues(campaignId, waiting, list, keys, identity)) ? await fetchNpcs(campaignId) : list;
  } catch (err) {
    // They wait on, as if nobody had looked
    console.error('[npc] Checking the values of a former member failed:', err instanceof Error ? err.name : 'unknown');
    return list;
  }
}

/** The campaign's NPCs for a DM's browser that is about to act on their values */
export const fetchCheckedNpcs = async (campaignId: string, keys: CampaignKeys, identity: Identity, npcIds?: readonly string[]): Promise<NpcListResponse> =>
  withCheckedValues(await fetchNpcs(campaignId), campaignId, keys, identity, npcIds);
