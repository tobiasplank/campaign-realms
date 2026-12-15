/**
 * Loading and saving secret passages (rows of kind 'text_fragment', see
 * fragment.ts). Each passage is its own row for its audience; audiences
 * follow party changes through `reconcileFragmentAudiences`, which
 * `AudienceAutomat` runs on the campaign pages of DM roles.
 */
import type { Identity } from '../crypto/identity';
import type { CampaignKeys } from '../campaign/keys';
import { deleteCampaignContent, fetchCampaignContent, openCampaignContent, saveCampaignContent, type ContentHandle } from '../campaignContent/client';
import { saveWithRetry } from '../campaignContent/library';
import type { ContentRecord } from '../campaignContent/wire';
import { audiencePlan, fetchWikiRecipients, type WikiRecipients } from '../wiki/store';
import { veilIdsOf, type TextFragmentPayload } from './fragment';

export * from './fragment';

export interface OpenFragment {
  id: string;
  payload: TextFragmentPayload;
  handle: ContentHandle;
  record: ContentRecord;
}

/** A passage as an editor holds it */
export interface FragmentDraft {
  id: string;
  audience: string;
  text: string;
}

/** Fragments the reader can open, by entry id */
export async function loadFragments(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<Map<string, OpenFragment[]>> {
  const records = await fetchCampaignContent(campaignId, ['text_fragment']);
  const result = new Map<string, OpenFragment[]>();
  await Promise.all(
    records.map(async (record) => {
      const opened = await openCampaignContent(record, keys, identity).catch(() => null);
      if (!opened?.ok || opened.value.kind !== 'text_fragment') return;
      const list = result.get(opened.value.payload.entryId) ?? [];
      list.push({ id: record.id, payload: opened.value.payload, handle: opened.handle, record });
      result.set(opened.value.payload.entryId, list);
    }),
  );
  return result;
}

/** Passage texts by fragment id, for rendering */
export const passagesOf = (fragments: readonly OpenFragment[] | undefined): Map<string, string> => new Map((fragments ?? []).map((fragment) => [fragment.id, fragment.payload.text]));

/**
 * Stores the passages of one text: new and changed ones for their audience,
 * and deletes the saver's own passages the text no longer refers to.
 * Passages the saver can't open are never touched.
 */
export async function saveFragments(
  campaignId: string,
  entryId: string,
  text: string,
  drafts: readonly FragmentDraft[],
  previous: readonly OpenFragment[],
  recipients: WikiRecipients,
  keys: CampaignKeys,
  identity: Identity,
  /** 'gm': the text isn't released, every passage stays with DM roles */
  hold?: 'gm',
  /** Users who read every passage besides its audience (the author of a journal entry) */
  alsoFor: readonly string[] = [],
): Promise<void> {
  const also = [...new Set(alsoFor.map((id) => id.toLowerCase()))].sort();
  const used = new Set(veilIdsOf(text));
  const before = new Map(previous.map((fragment) => [fragment.id, fragment]));
  for (const draft of drafts) {
    if (!used.has(draft.id)) continue;
    const existing = before.get(draft.id) ?? null;
    const payload: TextFragmentPayload = { v: 1, entryId, audience: draft.audience, text: draft.text, ...(hold ? { held: true as const } : {}), ...(also.length > 0 ? { also } : {}) };
    const target = audiencePlan(hold ?? draft.audience, recipients, existing?.record ?? null, hold ? [] : also);
    const changed =
      !existing ||
      existing.payload.text !== draft.text ||
      existing.payload.audience !== draft.audience ||
      Boolean(existing.payload.held) !== Boolean(hold) ||
      (existing.payload.also ?? []).join() !== also.join();
    if (!changed && !target.stale) continue;
    await saveWithRetry(() =>
      saveCampaignContent(
        {
          campaignId,
          kind: 'text_fragment',
          visibility: target.visibility,
          payload,
          ...(existing ? { previous: existing.handle, ...(target.stale ? { rekey: true } : {}) } : { id: draft.id }),
          ...(target.visibility === 'selected' ? { recipients: target.recipients } : {}),
        },
        keys,
        identity,
      ),
    );
  }
  for (const fragment of previous) if (!used.has(fragment.id)) await deleteCampaignContent(campaignId, fragment.id);
}

/** Deletes every passage of a text the caller can open (the text is deleted) */
export async function deleteFragments(campaignId: string, fragments: readonly OpenFragment[]): Promise<void> {
  for (const fragment of fragments) await deleteCampaignContent(campaignId, fragment.id);
}

/** Kinds whose texts hold secret passages (`text_fragment` rows point at them by `entryId`) */
const FRAGMENT_OWNERS = ['journal', 'quest'] as const;

/**
 * DM roles: brings passage audiences in line with the current parties and
 * deletes passages whose entry is gone (deleted by a player author, who may
 * not delete passages). Returns how many rows were stored or deleted.
 */
export async function reconcileFragmentAudiences(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<number> {
  const records = await fetchCampaignContent(campaignId, ['text_fragment']);
  if (records.length === 0) return 0;
  const [fragments, recipients, owners] = await Promise.all([
    loadFragments(campaignId, keys, identity),
    fetchWikiRecipients(campaignId, identity),
    fetchCampaignContent(campaignId, [...FRAGMENT_OWNERS]),
  ]);
  const ownerIds = new Set(owners.map((record) => record.id));
  let stored = 0;
  for (const [entryId, list] of [...fragments]) {
    if (ownerIds.has(entryId)) continue;
    await deleteFragments(campaignId, list);
    fragments.delete(entryId);
    stored += list.length;
  }
  if (!records.some((record) => record.visibility === 'selected' || record.rekeyRequired)) return stored;
  for (const list of fragments.values()) {
    for (const fragment of list) {
      const target = fragment.payload.held
        ? audiencePlan('gm', recipients, fragment.record)
        : audiencePlan(fragment.payload.audience, recipients, fragment.record, fragment.payload.also ?? []);
      if (!target.stale) continue;
      await saveWithRetry(() =>
        saveCampaignContent(
          {
            campaignId,
            kind: 'text_fragment',
            visibility: target.visibility,
            payload: fragment.payload,
            previous: fragment.handle,
            rekey: true,
            ...(target.visibility === 'selected' ? { recipients: target.recipients } : {}),
          },
          keys,
          identity,
        ),
      );
      stored++;
    }
  }
  return stored;
}
