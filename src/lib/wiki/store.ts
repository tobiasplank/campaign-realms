/**
 * Loading and saving wiki entries. An entry is campaign content of kind
 * 'wiki' (phase P3), visible to all members ('party'), DM roles ('gm') or an
 * audience of parties and characters ('selected', phase P4). Its secret
 * passages are rows of kind 'wiki_fragment', each readable by its own
 * audience (secrets.ts); the reader's browser puts them back into the text.
 */
import type { Identity } from '../crypto/identity';
import type { CampaignKeys } from '../campaign/keys';
import { uuidV7 } from '../crypto/campaignContent';
import { keyTrust } from '../crypto/keyTrust';
import { deleteCampaignContent, fetchCampaignContent, openCampaignContent, saveCampaignContent, type ContentHandle } from '../campaignContent/client';
import { saveWithRetry } from '../campaignContent/library';
import { fetchUnlockRecipients, type UnlockRecipientsResponse } from '../campaignContent/unlocks';
import type { ContentRecord } from '../campaignContent/wire';
import type { CampaignContentVisibility } from '../../types/database.types';
import type { WikiDoc } from './doc';
import type { WikiPayload } from './entry';
import { audienceUsers, audienceVisibility, toRecipients } from './audience';
import { fragmentPayload, mergeWikiDoc, splitWikiDoc, type WikiFragmentPayload } from './secrets';
import { wikiCode, type WikiItem } from './graph';

export interface OpenWikiFragment {
  id: string;
  payload: WikiFragmentPayload;
  handle: ContentHandle;
  record: ContentRecord;
}

export interface OpenWikiItem extends WikiItem {
  handle: ContentHandle;
  record: ContentRecord;
  /** The stored text: no secrets, veil placeholders where the DM chose them */
  main: WikiDoc;
  /** Secret passages the reader can open */
  fragments: OpenWikiFragment[];
  /** Passages whose place in the text was lost; they were appended */
  moved: string[];
}

export interface WikiLoad {
  items: OpenWikiItem[];
  /** Rows the reader holds a key for but can't open (damaged or unsigned) */
  unreadable: number;
  /** Ids of every fragment row the reader sees (new fragments avoid them) */
  fragmentIds: Set<string>;
}

export type WikiVisibility = Extract<CampaignContentVisibility, 'party' | 'gm' | 'selected'>;

export async function loadWiki(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<WikiLoad> {
  const records = await fetchCampaignContent(campaignId, ['wiki', 'wiki_fragment']);
  const entries: { record: ContentRecord; payload: WikiPayload; handle: ContentHandle }[] = [];
  const fragments = new Map<string, OpenWikiFragment[]>();
  let unreadable = 0;
  await Promise.all(
    records.map(async (record) => {
      const opened = await openCampaignContent(record, keys, identity).catch(() => null);
      if (!opened?.ok) {
        // Rows without a key are entries and passages the reader may not see
        if (!opened || opened.reason !== 'no-key') unreadable++;
        return;
      }
      if (opened.value.kind === 'wiki') entries.push({ record, payload: opened.value.payload, handle: opened.handle });
      else if (opened.value.kind === 'wiki_fragment') {
        const list = fragments.get(opened.value.payload.entryId) ?? [];
        list.push({ id: record.id, payload: opened.value.payload, handle: opened.handle, record });
        fragments.set(opened.value.payload.entryId, list);
      }
    }),
  );
  const items = entries.map(({ record, payload, handle }): OpenWikiItem => {
    const own = fragments.get(record.id) ?? [];
    const merged = mergeWikiDoc(
      payload.doc,
      own.map(({ id, payload: fragment }) => ({ id, audience: fragment.audience, veil: fragment.veil, part: fragment.part, seq: fragment.seq, anchor: fragment.anchor, content: fragment.content })),
    );
    return {
      id: record.id,
      code: wikiCode(record.id),
      visibility: record.visibility,
      payload: { ...payload, doc: merged.doc },
      updatedAt: record.updatedAt,
      handle,
      record,
      main: payload.doc,
      fragments: own,
      moved: merged.moved,
    };
  });
  const fragmentIds = new Set(records.filter((record) => record.kind === 'wiki_fragment').map((record) => record.id));
  return { items, unreadable, fragmentIds };
}

// ---------------------------------------------------------------------------
// Recipients (DM roles)
// ---------------------------------------------------------------------------

/** Characters, party memberships and the trusted public keys of their players */
export interface WikiRecipients extends UnlockRecipientsResponse {}

export async function fetchWikiRecipients(campaignId: string, identity: Identity): Promise<WikiRecipients> {
  const response = await fetchUnlockRecipients(campaignId);
  // Players whose public keys changed since this browser pinned them get no copy until the change is accepted
  const { trusted } = keyTrust(identity.userId).screen(response.publicKeys);
  return { ...response, publicKeys: trusted };
}

/** Player ids holding a key of the row's current version */
const grantedUsers = (record: ContentRecord) => new Set(record.grants.filter((grant) => grant.recipientKind === 'user' && grant.recipientId).map((grant) => grant.recipientId as string));

const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every((value) => b.has(value));

/** What a row needs for its audience: visibility and recipients, and whether the stored row matches */
function plan(audience: string, recipients: WikiRecipients, record: ContentRecord | null) {
  const wanted = audienceUsers(audience, recipients);
  // Only players who can receive a key count; the others get theirs on a later run
  const reachable = new Set(toRecipients(wanted, recipients.publicKeys).map((recipient) => recipient.userId));
  const visibility = audienceVisibility(reachable);
  const stale = !record || record.visibility !== visibility || record.rekeyRequired || (visibility === 'selected' && !sameSet(grantedUsers(record), reachable));
  return { visibility, recipients: toRecipients(reachable, recipients.publicKeys), stale };
}

// ---------------------------------------------------------------------------
// Saving
// ---------------------------------------------------------------------------

export interface SaveWikiInput {
  campaignId: string;
  /** Edited payload; its text may hold secret marks */
  payload: WikiPayload;
  /** 'selected' takes the audience from `payload.audience` */
  visibility: WikiVisibility;
  previous: OpenWikiItem | null;
  /** Id of a new entry */
  id: string;
  /** Fragment ids of other entries */
  reserved: ReadonlySet<string>;
}

/**
 * Stores an entry and its secret passages: the text without secrets in the
 * entry row, each passage in its own fragment row for its audience.
 * Unchanged passages are left alone; removed ones are deleted.
 */
export async function saveWikiEntry(input: SaveWikiInput, recipients: WikiRecipients, keys: CampaignKeys, identity: Identity): Promise<ContentHandle> {
  const { campaignId, previous } = input;
  const entryId = previous?.id ?? input.id;
  const ownIds = new Set(previous?.fragments.map((fragment) => fragment.id) ?? []);
  const reserved = new Set([...input.reserved].filter((id) => !ownIds.has(id)));
  const { main, fragments } = splitWikiDoc(input.payload.doc, () => uuidV7(), reserved);

  const payload: WikiPayload = { ...input.payload, doc: main };
  if (input.visibility !== 'selected') delete payload.audience;
  let visibility: CampaignContentVisibility = input.visibility;
  let entryRecipients: ReturnType<typeof plan>['recipients'] | undefined;
  if (input.visibility === 'selected') {
    const target = plan(payload.audience ?? 'gm', recipients, previous?.record ?? null);
    visibility = target.visibility;
    if (target.visibility === 'selected' && (target.stale || previous?.visibility !== 'selected')) entryRecipients = target.recipients;
  }
  const handle = await saveWithRetry(() =>
    saveCampaignContent(
      {
        campaignId,
        kind: 'wiki',
        visibility,
        payload,
        ...(previous ? { previous: previous.handle } : { id: entryId }),
        ...(entryRecipients ? { recipients: entryRecipients } : {}),
      },
      keys,
      identity,
    ),
  );

  const existing = new Map(previous?.fragments.map((fragment) => [fragment.id, fragment]) ?? []);
  for (const fragment of fragments) {
    const stored = fragmentPayload(entryId, fragment);
    const before = existing.get(fragment.id) ?? null;
    existing.delete(fragment.id);
    const target = plan(fragment.audience, recipients, before?.record ?? null);
    const changed = !before || JSON.stringify(before.payload) !== JSON.stringify(stored);
    if (!changed && !target.stale) continue;
    await saveWithRetry(() =>
      saveCampaignContent(
        {
          campaignId,
          kind: 'wiki_fragment',
          visibility: target.visibility,
          payload: stored,
          ...(before ? { previous: before.handle } : { id: fragment.id }),
          ...(target.visibility === 'selected' && target.stale ? { recipients: target.recipients } : {}),
          ...(before && target.stale ? { rekey: true } : {}),
        },
        keys,
        identity,
      ),
    );
  }
  for (const id of existing.keys()) await deleteCampaignContent(campaignId, id);
  return handle;
}

export async function deleteWikiEntry(campaignId: string, item: OpenWikiItem): Promise<void> {
  for (const fragment of item.fragments) await deleteCampaignContent(campaignId, fragment.id);
  await deleteCampaignContent(campaignId, item.id);
}

/**
 * DM roles: brings every entry and passage with an audience in line with the
 * current parties (a player joined or left). Removing a player always means
 * a new key. Returns how many rows were stored.
 */
export async function reconcileWiki(campaignId: string, items: readonly OpenWikiItem[], recipients: WikiRecipients, keys: CampaignKeys, identity: Identity): Promise<number> {
  let stored = 0;
  for (const item of items) {
    if (item.payload.audience) {
      const target = plan(item.payload.audience, recipients, item.record);
      if (target.stale) {
        const payload: WikiPayload = { ...item.payload, doc: item.main };
        await saveWithRetry(() =>
          saveCampaignContent(
            { campaignId, kind: 'wiki', visibility: target.visibility, payload, previous: item.handle, rekey: true, ...(target.visibility === 'selected' ? { recipients: target.recipients } : {}) },
            keys,
            identity,
          ),
        );
        stored++;
      }
    }
    for (const fragment of item.fragments) {
      const target = plan(fragment.payload.audience, recipients, fragment.record);
      if (!target.stale) continue;
      await saveWithRetry(() =>
        saveCampaignContent(
          {
            campaignId,
            kind: 'wiki_fragment',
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

/**
 * DM roles: the whole run for the campaign workspace's reconciler. Skips the
 * decryption when no row can have an audience.
 */
export async function reconcileWikiAudiences(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<number> {
  const records = await fetchCampaignContent(campaignId, ['wiki', 'wiki_fragment']);
  if (!records.some((record) => record.kind === 'wiki_fragment' || record.visibility === 'selected' || record.rekeyRequired)) return 0;
  const [{ items }, recipients] = await Promise.all([loadWiki(campaignId, keys, identity), fetchWikiRecipients(campaignId, identity)]);
  return reconcileWiki(campaignId, items, recipients, keys, identity);
}
