/**
 * Papers that lie with a person of the world (plan
 * 20261221_plan_next_stage/07, phase 3), for the number at the menu entry of
 * DM roles. Small on purpose: every campaign page of a Dungeon Master loads it.
 */
import type { CampaignKeys } from '../campaign/keys';
import { fetchCampaignContent, fetchContentOutline, openCampaignContent } from '../campaignContent/client';
import type { Identity } from '../crypto/identity';
import { countsAsPlace, npcHolder, parseDocumentPlace } from './place';
import { fetchDocumentNotes } from './seals';
import { strict } from '../campaignContent/registry';

const PLACE = { document_place: strict(parseDocumentPlace) } as const;

/** Ids of the rows whose step gave a document to a person of the world; a new step has a new id */
export async function npcPapers(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<string[]> {
  if ((await fetchContentOutline(campaignId, 'document_place')).length === 0) return [];
  const [records, { steps }] = await Promise.all([fetchCampaignContent(campaignId, ['document_place']), fetchDocumentNotes(campaignId)]);
  const stepOf = new Map(steps.map((step) => [step.documentId, step]));
  const ids = await Promise.all(
    // What a player holds has a key for them
    records.filter((record) => !record.grants.some((grant) => grant.recipientKind === 'user')).map(async (record) => {
      const opened = await openCampaignContent(PLACE, record, keys, identity).catch(() => null);
      if (!opened?.ok) return [];
      const { payload } = opened.value;
      return countsAsPlace({ id: record.id, record }, stepOf.get(payload.documentId)) && npcHolder({ record, place: { id: record.id, payload, record } }) ? [record.id] : [];
    }),
  );
  return ids.flat();
}
