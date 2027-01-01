/**
 * Loading and saving secret passages (rows of kind 'text_fragment', see
 * fragment.ts). Each passage is its own row for its audience; audiences
 * follow party changes through `reconcileFragmentAudiences`, which
 * `AudienceAutomat` runs on the campaign pages of DM roles.
 */
import type { Identity } from '../crypto/identity';
import type { CampaignKeys } from '../campaign/keys';
import { deleteCampaignContent, fetchCampaignContent, fetchContentOutline, openCampaignContent, requestContentOutline, saveCampaignContent, type ContentHandle, type ContentOutline } from '../campaignContent/client';
import { TEXT_FRAGMENT_CONTENT } from './kinds';
import { saveWithRetry } from '../campaignContent/library';
import { leavesAlone, saveByRun } from '../campaignContent/runs';
import type { ContentRecord } from '../campaignContent/wire';
import { audiencePlan, fetchWikiRecipients, mayHaveAudience, type WikiRecipients } from '../wiki/store';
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
      const opened = await openCampaignContent(TEXT_FRAGMENT_CONTENT, record, keys, identity).catch(() => null);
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

/** Stores new and changed passages of a text for their audience; passages the text has no mark for are left alone */
async function storeFragments(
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
  /** Nobody but these receives a passage, whoever its audience is (the holders of a document) */
  only?: readonly string[],
  /** Nobody looks at the passages while they are stored (runs.ts) */
  byRun = false,
): Promise<void> {
  const also = [...new Set(alsoFor.map((id) => id.toLowerCase()))].sort();
  const used = new Set(veilIdsOf(text));
  const before = new Map(previous.map((fragment) => [fragment.id, fragment]));
  for (const draft of drafts) {
    if (!used.has(draft.id)) continue;
    const existing = before.get(draft.id) ?? null;
    const payload: TextFragmentPayload = { v: 1, entryId, audience: draft.audience, text: draft.text, ...(hold ? { held: true as const } : {}), ...(also.length > 0 ? { also } : {}) };
    const target = audiencePlan(hold ?? draft.audience, recipients, existing?.record ?? null, hold ? [] : also, only);
    const changed =
      !existing ||
      existing.payload.text !== draft.text ||
      existing.payload.audience !== draft.audience ||
      Boolean(existing.payload.held) !== Boolean(hold) ||
      (existing.payload.also ?? []).join() !== also.join();
    if (!changed && !target.stale) continue;
    if (byRun && (await leavesAlone([existing?.handle], existing?.handle, target))) continue;
    await saveWithRetry(() =>
      saveCampaignContent(
        TEXT_FRAGMENT_CONTENT,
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
}

/**
 * Stores the passages of one text: new and changed ones for their audience,
 * and deletes the saver's own passages the text no longer refers to.
 * Passages the saver can't open are never touched. Only for whoever writes
 * the text: `previous` must be the passages the writer had open with it.
 */
export async function saveFragments(...args: Parameters<typeof storeFragments>): Promise<void> {
  await storeFragments(...args);
  const [campaignId, , text, , previous] = args;
  const used = new Set(veilIdsOf(text));
  for (const fragment of previous) if (!used.has(fragment.id)) await deleteCampaignContent(campaignId, fragment.id);
}

/**
 * Holds the passages of a stored text back or hands them out. Never deletes
 * and never changes words: text and passages are loaded one after the other,
 * so a passage without a mark may be one another tab has just written.
 */
export async function alignFragments(campaignId: string, entryId: string, text: string, fragments: readonly OpenFragment[], recipients: WikiRecipients, keys: CampaignKeys, identity: Identity, hold: 'gm' | undefined, only?: readonly string[]): Promise<void> {
  const drafts = fragments.map(({ id, payload }): FragmentDraft => ({ id, audience: payload.audience, text: payload.text }));
  await storeFragments(campaignId, entryId, text, drafts, fragments, recipients, keys, identity, hold, [], only, true);
}

/** Deletes every passage of a text the caller can open (the text is deleted) */
export async function deleteFragments(campaignId: string, fragments: readonly OpenFragment[]): Promise<void> {
  for (const fragment of fragments) await deleteCampaignContent(campaignId, fragment.id);
}

/** Kinds whose texts hold secret passages (`text_fragment` rows point at them by `entryId`) */
const FRAGMENT_OWNERS = ['journal', 'quest', 'document_text'] as const;

/**
 * DM roles: brings passage audiences in line with the current parties and
 * deletes passages whose entry is gone (deleted by a player author, who may
 * not delete passages). Those of documents also follow who holds the paper:
 * `reconcileDocuments` (src/lib/documents) looks after them. Returns how many
 * rows were stored or deleted.
 */
export async function reconcileFragmentAudiences(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<number> {
  const outline = await fetchContentOutline(campaignId);
  if (!outline.some((row) => row.kind === 'text_fragment')) return 0;
  const [fragments, recipients] = await Promise.all([loadFragments(campaignId, keys, identity), fetchWikiRecipients(campaignId, identity)]);
  const ownersIn = (rows: readonly ContentOutline[]) => new Set(rows.filter((row) => (FRAGMENT_OWNERS as readonly string[]).includes(row.kind)).map((row) => row.id));
  let ownerIds = ownersIn(outline);
  // Never delete on the word of a shared, possibly older list: ask the server again
  if ([...fragments.keys()].some((entryId) => !ownerIds.has(entryId))) ownerIds = ownersIn(await requestContentOutline(campaignId));
  let stored = 0;
  for (const [entryId, list] of [...fragments]) {
    if (ownerIds.has(entryId)) continue;
    await deleteFragments(campaignId, list);
    fragments.delete(entryId);
    stored += list.length;
  }
  if (!outline.some((row) => row.kind === 'text_fragment' && mayHaveAudience(row))) return stored;
  const documentTexts = new Set(outline.filter((row) => row.kind === 'document_text').map((row) => row.id));
  for (const [entryId, list] of fragments) {
    if (documentTexts.has(entryId)) continue;
    for (const fragment of list) {
      const target = fragment.payload.held
        ? audiencePlan('gm', recipients, fragment.record)
        : audiencePlan(fragment.payload.audience, recipients, fragment.record, fragment.payload.also ?? []);
      if (!target.stale) continue;
      const done = await saveByRun(
        TEXT_FRAGMENT_CONTENT,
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
      );
      if (done) stored++;
    }
  }
  return stored;
}
