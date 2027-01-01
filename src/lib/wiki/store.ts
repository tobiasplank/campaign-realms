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
import { checkDeletable, ContentRequestError, deleteCampaignContent, fetchCampaignContent, fetchContentOutline, openCampaignContent, saveCampaignContent, surelyNotStored, type ContentHandle, type ContentOutline } from '../campaignContent/client';
import { WIKI_CONTENT } from './kinds';
import { saveWithRetry } from '../campaignContent/library';
import { saveByRun } from '../campaignContent/runs';
import { keepAiMark } from '../campaignContent/aiMark';
import { fetchUnlockRecipients, type UnlockRecipientsResponse } from '../campaignContent/unlocks';
import type { ContentRecord } from '../campaignContent/wire';
import type { CampaignContentVisibility } from '../../types/database.types';
import { cleanWikiPayload, type WikiPayload } from './entry';
import { nodeText, parseWikiDoc, type WikiDoc, type WikiNode } from './doc';
import type { OpenWikiComment } from './comments';
import { audienceUsers, audienceVisibility, toRecipients } from './audience';
import { deleteWikiImage, dropWikiImages, keepWikiImages } from './images';
import { fragmentPayload, mergeWikiDoc, mergeWikiExtras, splitWikiDoc, splitWikiExtras, type WikiFragment, type WikiFragmentPayload } from './secrets';
import { wikiCode, type WikiItem } from './graph';
import { openPieces } from './openText';
import { isObject } from '../validate';

export interface OpenWikiFragment {
  id: string;
  payload: WikiFragmentPayload;
  handle: ContentHandle;
  record: ContentRecord;
}

export interface OpenWikiItem extends WikiItem {
  handle: ContentHandle;
  record: ContentRecord;
  /** The entry as stored: no secrets, veil placeholders where the DM chose them */
  stored: WikiPayload;
  /** Secret passages the reader can open */
  fragments: OpenWikiFragment[];
  /** Passages whose place in the text was lost; they were appended */
  moved: string[];
}

/** The article and every passage the reader has */
export const articleRows = ({ handle, fragments }: Pick<OpenWikiItem, 'handle' | 'fragments'>): ContentHandle[] => [handle, ...fragments.map((fragment) => fragment.handle)];

const toFragment = ({ id, payload }: OpenWikiFragment): WikiFragment => {
  const { v: _version, entryId: _entry, ...rest } = payload;
  return { id, ...rest };
};

/** JSON with sorted keys, so equal payloads compare equal */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) =>
    isObject(inner) ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => a.localeCompare(b))) : inner,
  );
}

/** A row as text, to see whether two versions say the same. With an audience the visibility only follows who can receive a key. */
export const rowText = (payload: object, visibility: string): string => canonical(['audience' in payload && payload.audience ? null : visibility, payload]);

/** The part of an entry row players with write rights edit, as `rowText` */
export const playerRow = ({ summary, doc }: Pick<WikiPayload, 'summary' | 'doc'>): string => rowText({ summary, doc }, '');

/** The entry as a reader with only these passages sees it */
export function withFragments(item: OpenWikiItem, fragments: OpenWikiFragment[]): OpenWikiItem {
  const parts = fragments.map(toFragment);
  const merged = mergeWikiDoc(item.stored.doc, parts);
  return { ...item, payload: { ...item.stored, doc: merged.doc, ...mergeWikiExtras(item.stored, parts) }, fragments, moved: merged.moved };
}

/** Image files an entry and its fragments use */
const imagePaths = (stored: WikiPayload | undefined, fragments: readonly { payload: WikiFragmentPayload }[]) =>
  new Set([
    ...(stored?.gallery ?? []).flatMap((slot) => (slot.kind === 'image' ? [slot.image.path] : [])),
    ...fragments.flatMap((fragment) => (fragment.payload.image ? [fragment.payload.image.path] : [])),
  ]);

export interface WikiLoad {
  items: OpenWikiItem[];
  /** Rows the reader holds a key for but can't open (damaged or unsigned) */
  unreadable: number;
  /** Ids of every fragment row the reader sees (new fragments avoid them) */
  fragmentIds: Set<string>;
  /** Comments the reader can open, of every entry */
  comments: OpenWikiComment[];
}

export type WikiVisibility = Extract<CampaignContentVisibility, 'party' | 'gm' | 'selected'>;

export async function loadWiki(campaignId: string, keys: CampaignKeys, identity: Identity, kinds: readonly ('wiki' | 'wiki_fragment' | 'wiki_comment')[] = ['wiki', 'wiki_fragment', 'wiki_comment']): Promise<WikiLoad> {
  const records = await fetchCampaignContent(campaignId, kinds);
  const entries: { record: ContentRecord; payload: WikiPayload; handle: ContentHandle }[] = [];
  const fragments = new Map<string, OpenWikiFragment[]>();
  const comments: OpenWikiComment[] = [];
  let unreadable = 0;
  await Promise.all(
    records.map(async (record) => {
      const opened = await openCampaignContent(WIKI_CONTENT, record, keys, identity).catch(() => null);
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
      } else if (opened.value.kind === 'wiki_comment') comments.push({ id: record.id, payload: opened.value.payload, handle: opened.handle, record });
    }),
  );
  const items = entries.map(({ record, payload, handle }): OpenWikiItem => {
    const own = fragments.get(record.id) ?? [];
    const parts = own.map(toFragment);
    const merged = mergeWikiDoc(payload.doc, parts);
    return {
      id: record.id,
      code: wikiCode(record.id),
      visibility: record.visibility,
      payload: { ...payload, doc: merged.doc, ...mergeWikiExtras(payload, parts) },
      updatedAt: record.updatedAt,
      handle,
      record,
      stored: payload,
      fragments: own,
      moved: merged.moved,
    };
  });
  const fragmentIds = new Set(records.filter((record) => record.kind === 'wiki_fragment').map((record) => record.id));
  return { items, unreadable, fragmentIds, comments };
}

// ---------------------------------------------------------------------------
// Recipients (DM roles)
// ---------------------------------------------------------------------------

/** Characters, party memberships and the trusted public keys of their players */
export type WikiRecipients = UnlockRecipientsResponse;

export async function fetchWikiRecipients(campaignId: string, identity: Identity): Promise<WikiRecipients> {
  const response = await fetchUnlockRecipients(campaignId);
  // Players whose public keys changed since this browser pinned them get no copy until the change is accepted
  const { trusted } = keyTrust(identity.userId).screen(response.publicKeys);
  return { ...response, publicKeys: trusted };
}

/** Player ids holding a key of the row's current version */
const grantedUsers = (record: ContentRecord) => new Set(record.grants.filter((grant) => grant.recipientKind === 'user' && grant.recipientId).map((grant) => grant.recipientId as string));

const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every((value) => b.has(value));

/** What a row needs for its audience: visibility and recipients, and whether the stored row matches (wiki, quests). `only` leaves out everyone else (passages of a document: its holders). */
export function audiencePlan(audience: string, recipients: WikiRecipients, record: ContentRecord | null, extra: readonly string[] = [], only?: readonly string[]) {
  const wanted = audienceUsers(audience, recipients);
  for (const userId of extra) wanted.add(userId);
  if (only) for (const userId of [...wanted]) if (!only.includes(userId)) wanted.delete(userId);
  // Only players who can receive a key count; the others get theirs on a later run
  const reachable = new Set(toRecipients(wanted, recipients.publicKeys).map((recipient) => recipient.userId));
  const visibility = audienceVisibility(reachable);
  const stale = !record || record.visibility !== visibility || record.rekeyRequired || (visibility === 'selected' && !sameSet(grantedUsers(record), reachable));
  return { visibility, recipients: toRecipients(reachable, recipients.publicKeys), stale };
}

/** Whether a row can be out of line with its audience: only then its text is worth loading */
export const mayHaveAudience = (row: ContentOutline): boolean => row.visibility === 'selected' || row.rekeyRequired;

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
  /** Passages of `previous` that stay as they are, although the text does not hold them */
  keep?: ReadonlySet<string>;
  progress?: WikiProgress;
}

/** What the tries of one form did so far (saving.ts) */
export interface WikiProgress {
  /** A row was written or may have been: from then on the entry may name the images of the form */
  stored: boolean;
  /** Every version of a row that was sent, as `rowText`; empty for a removed row */
  sent: Map<string, Set<string>>;
  note: (id: string, text: string) => void;
  /** What every version of the entry that was sent showed to all its readers (openText.ts) */
  shown: string[][];
  /** Files the entry used before: removed when the entry is stored and names them no longer */
  images: Set<string>;
}

export function newProgress(): WikiProgress {
  const sent: WikiProgress['sent'] = new Map();
  return { stored: false, sent, note: (id, text) => void sent.set(id, (sent.get(id) ?? new Set()).add(text)), shown: [], images: new Set() };
}

/** Notes what the entry shows once `save` stored it, or may have */
async function showing<T>(progress: WikiProgress, payload: Parameters<typeof openPieces>[0], save: () => Promise<T>): Promise<T> {
  const pieces = openPieces(payload);
  progress.shown.push(pieces);
  try {
    return await save();
  } catch (err) {
    if (surelyNotStored(err)) progress.shown.splice(progress.shown.indexOf(pieces), 1);
    throw err;
  }
}

/** Whether `longer` is `text` with something put in: at one place, or anywhere between its words */
export function onlyAdded(text: string, longer: string): boolean {
  let start = 0;
  while (start < text.length && text[start] === longer[start]) start++;
  if (longer.length >= text.length && longer.endsWith(text.slice(start))) return true;
  const words = text.split(/\s+/).filter(Boolean);
  let at = 0;
  for (const word of longer.split(/\s+/)) if (at < words.length && word === words[at]) at++;
  return at === words.length;
}

/** Whether a passage still holds everything it held before; storing it before the entry then loses nothing */
export function holdsAll(before: WikiFragmentPayload, now: Pick<WikiFragmentPayload, 'part' | 'content' | 'relations' | 'image'>): boolean {
  if (before.part !== now.part || before.image?.path !== now.image?.path) return false;
  const text = (content: readonly WikiNode[]) => content.map(nodeText).join('\n');
  const relations = new Set(now.relations?.map(canonical));
  return onlyAdded(text(before.content), text(now.content)) && (before.relations ?? []).every((relation) => relations.has(canonical(relation)));
}

/**
 * Stores an entry and its secret passages: the text without secrets in the
 * entry row, each passage in its own fragment row for its audience.
 * Unchanged passages are left alone; removed ones are deleted.
 *
 * A save can stop between two rows, so text is stored in its new place before
 * it leaves the old one: passages that only gain text go before the entry,
 * those that give some back after it, deletions last. The row of a new entry
 * always goes first, because a passage without its entry belongs to nothing.
 */
export async function saveWikiEntry(input: SaveWikiInput, recipients: WikiRecipients, keys: CampaignKeys, identity: Identity): Promise<ContentHandle> {
  const { campaignId, previous, progress = newProgress(), keep } = input;
  const write = async (id: string, content: Parameters<typeof saveCampaignContent<typeof WIKI_CONTENT>>[1] & { payload: WikiPayload | WikiFragmentPayload }): Promise<ContentHandle> => {
    progress.note(id, rowText(content.payload, content.visibility));
    try {
      const saved = await saveWithRetry(() => saveCampaignContent(WIKI_CONTENT, content, keys, identity));
      progress.stored = true;
      return saved;
    } catch (err) {
      if (!surelyNotStored(err) || (err instanceof ContentRequestError && err.taken)) progress.stored = true;
      throw err;
    }
  };
  const entryId = previous?.id ?? input.id;
  for (const path of imagePaths(previous?.stored, previous?.fragments ?? [])) progress.images.add(path);
  const own = previous?.fragments.filter((fragment) => !keep?.has(fragment.id)) ?? [];
  const ownIds = new Set(own.map((fragment) => fragment.id));
  const reserved = new Set([...input.reserved].filter((id) => !ownIds.has(id)));
  const text = splitWikiDoc(input.payload.doc, () => uuidV7(), reserved);
  const stored = own.map((fragment) => ({ id: fragment.id, audience: fragment.payload.audience, part: fragment.payload.part }));
  const extras = splitWikiExtras(input.payload, stored, () => uuidV7(), reserved);
  const fragments = [...text.fragments, ...extras.fragments];

  const payload: WikiPayload = keepAiMark({ ...input.payload, doc: text.main, links: { ...input.payload.links } }, previous?.stored);
  if (extras.relations.length > 0) payload.links.relations = extras.relations;
  else delete payload.links.relations;
  if (extras.gallery.length > 0) payload.gallery = extras.gallery;
  else delete payload.gallery;
  if (input.visibility !== 'selected') delete payload.audience;
  let visibility: CampaignContentVisibility = input.visibility;
  let entryRecipients: ReturnType<typeof audiencePlan>['recipients'] | undefined;
  if (input.visibility === 'selected') {
    const target = audiencePlan(payload.audience ?? 'gm', recipients, previous?.record ?? null);
    visibility = target.visibility;
    if (target.visibility === 'selected' && (target.stale || previous?.visibility !== 'selected')) entryRecipients = target.recipients;
  }
  const others = previous?.fragments.filter((fragment) => keep?.has(fragment.id)) ?? [];
  const used = imagePaths(payload, [...fragments.map((fragment) => ({ payload: fragmentPayload(entryId, fragment) })), ...others]);
  await keepWikiImages(progress.images, used);
  // An entry row that would store the same again is left alone: its time of change tells readers what is new
  const unchanged = previous !== null && !previous.record.rekeyRequired && visibility === previous.record.visibility && !entryRecipients && canonical(payload) === canonical(previous.stored);
  const existing = new Map(own.map((fragment) => [fragment.id, fragment]));
  const storePassage = async (fragment: WikiFragment) => {
    const stored = fragmentPayload(entryId, fragment);
    const before = existing.get(fragment.id) ?? null;
    const target = audiencePlan(fragment.audience, recipients, before?.record ?? null);
    const changed = !before || JSON.stringify(before.payload) !== JSON.stringify(stored);
    if (!changed && !target.stale) return;
    await write(fragment.id, {
      campaignId,
      kind: 'wiki_fragment',
      visibility: target.visibility,
      payload: stored,
      ...(before ? { previous: before.handle } : { id: fragment.id }),
      ...(target.visibility === 'selected' && target.stale ? { recipients: target.recipients } : {}),
      ...(before && target.stale ? { rekey: true } : {}),
    });
  };
  const first = new Set(previous ? fragments.filter((fragment) => {
    const before = existing.get(fragment.id);
    return !before || holdsAll(before.payload, fragment);
  }) : []);
  for (const fragment of first) await storePassage(fragment);

  const handle = unchanged ? previous.handle : await showing(progress, payload, () => write(entryId, {
    campaignId,
    kind: 'wiki',
    visibility,
    payload,
    ...(previous ? { previous: previous.handle } : { id: entryId }),
    ...(entryRecipients ? { recipients: entryRecipients } : {}),
  }));

  for (const fragment of fragments) if (!first.has(fragment)) await storePassage(fragment);
  for (const { id } of fragments) existing.delete(id);
  for (const id of existing.keys()) {
    progress.note(id, '');
    await deleteCampaignContent(campaignId, id).catch((err: unknown) => {
      // Gone already
      if (!(err instanceof ContentRequestError) || err.status !== 404) throw err;
    });
  }

  // Image files no longer in the gallery
  await dropWikiImages(progress.images, used);
  return handle;
}

/**
 * Players with write rights (phase P4c): stores a new text and summary with
 * the entry's current key. Secret passages are not part of what they edit;
 * veil placeholders stay where they are, and passages whose place is lost
 * are put back at the end when the entry is read. `progress` hears what is stored.
 */
export async function saveWikiText(campaignId: string, item: OpenWikiItem, patch: { summary?: string; doc: WikiDoc }, keys: CampaignKeys, identity: Identity, progress: WikiProgress): Promise<ContentHandle> {
  const doc = parseWikiDoc(patch.doc);
  if (!doc) throw new Error('The text holds secret passages');
  const payload = cleanWikiPayload({ ...item.stored, summary: patch.summary, doc }, item.id);
  const visibility = item.record.visibility;
  progress.note(item.id, playerRow(payload));
  return showing(progress, { summary: payload.summary, doc: payload.doc }, () => saveWithRetry(() => saveCampaignContent(WIKI_CONTENT, { campaignId, kind: 'wiki', visibility, payload, previous: item.handle }, keys, identity)));
}

/** Removes an entry with its passages, comments (those the DM sees: all) and image files */
export async function deleteWikiEntry(campaignId: string, item: OpenWikiItem, comments: readonly OpenWikiComment[] = []): Promise<void> {
  const own = comments.filter((comment) => comment.payload.entryId === item.id);
  await checkDeletable(campaignId, [item.id, ...own.map((comment) => comment.id)]);
  for (const comment of own) await deleteCampaignContent(campaignId, comment.id);
  for (const fragment of item.fragments) await deleteCampaignContent(campaignId, fragment.id);
  await deleteCampaignContent(campaignId, item.id);
  for (const path of imagePaths(item.stored, item.fragments)) await deleteWikiImage(path);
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
      const target = audiencePlan(item.payload.audience, recipients, item.record);
      if (target.stale) {
        const done = await saveByRun(
          WIKI_CONTENT,
          { campaignId, kind: 'wiki', visibility: target.visibility, payload: item.stored, previous: item.handle, rekey: true, ...(target.visibility === 'selected' ? { recipients: target.recipients } : {}) },
          keys,
          identity,
        );
        if (done) stored++;
      }
    }
    for (const fragment of item.fragments) {
      const target = audiencePlan(fragment.payload.audience, recipients, fragment.record);
      if (!target.stale) continue;
      const done = await saveByRun(
        WIKI_CONTENT,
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
      );
      if (done) stored++;
    }
  }
  return stored;
}

/**
 * DM roles: the whole run for the campaign workspace's reconciler. Skips the
 * articles when no row can have an audience.
 */
export async function reconcileWikiAudiences(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<number> {
  const outline = await fetchContentOutline(campaignId);
  if (!outline.some((row) => row.kind === 'wiki_fragment' || (row.kind === 'wiki' && mayHaveAudience(row)))) return 0;
  const [{ items }, recipients] = await Promise.all([loadWiki(campaignId, keys, identity), fetchWikiRecipients(campaignId, identity)]);
  return reconcileWiki(campaignId, items, recipients, keys, identity);
}
