/**
 * One form of the codex and its tries to save (plan
 * documentation/20261221_plan_next_stage/07, phase P4 of the codex). An entry
 * and its secret passages are several rows, so a save can stop halfway or
 * lose its answer. The form remembers what it sent: the next try asks the
 * server and goes on from there. What someone else changed since the form was
 * opened is never replaced without asking (`WikiChangedError`).
 */
import type { CampaignKeys } from '../campaign/keys';
import { campaignChanged } from '../api/shared';
import { ContentRequestError, type ContentHandle } from '../campaignContent/client';
import type { Identity } from '../crypto/identity';
import type { WikiDoc } from './doc';
import { loadWiki, newProgress, rowText, saveWikiEntry, saveWikiText, type OpenWikiItem, type SaveWikiInput, type WikiProgress, type WikiRecipients } from './store';

export interface WikiTry {
  id: string;
  /** The entry the form was opened with, or the newer one the member chose to replace; null while it is new */
  base: OpenWikiItem | null;
  progress: WikiProgress;
  /** Passages others added that this form never showed: they stay */
  keep: Set<string>;
  /** A try failed: only the server knows how the entry is stored now */
  ask: boolean;
}

export const wikiTry = (id: string, base: OpenWikiItem | null): WikiTry => ({ id, base, progress: newProgress(), keep: new Set(), ask: false });

/** Someone else changed the entry; `latest` is how it is stored now, null when it is gone */
export class WikiChangedError extends Error {
  constructor(readonly latest: OpenWikiItem | null) {
    super('The entry was changed by someone else');
  }
}

type Rows = ReadonlyMap<string, string>;

/** The entry and its passages as this member reads them */
function rowsOf(item: OpenWikiItem | null): Rows {
  if (!item) return new Map();
  return new Map([[item.id, rowText(item.stored, item.visibility)], ...item.fragments.map((fragment): [string, string] => [fragment.id, rowText(fragment.payload, fragment.record.visibility)])]);
}

/** What a player with write rights edits; everything else is taken from the newest entry */
const textRow = (item: OpenWikiItem | null): Rows => (item ? new Map([[item.id, rowText({ summary: item.stored.summary, doc: item.stored.doc }, '')]]) : new Map());

/** Whether a row differs from the one the form knows and was not sent by the form itself; a row that is gone counts as empty text */
export function changedByOthers(known: Rows, now: Rows, sent: WikiProgress['sent']): boolean {
  return [...new Set([...known.keys(), ...now.keys()])].some((id) => {
    const text = now.get(id) ?? '';
    return text !== (known.get(id) ?? '') && !sent.get(id)?.has(text);
  });
}

/** The entry as it is on the server now */
async function storedNow(campaignId: string, id: string, keys: CampaignKeys, identity: Identity): Promise<OpenWikiItem | null> {
  campaignChanged(campaignId);
  const { items } = await loadWiki(campaignId, keys, identity, ['wiki', 'wiki_fragment']);
  return items.find((item) => item.id === id) ?? null;
}

/**
 * Runs `save` on the entry as it is stored. `live` is the entry as the page
 * shows it; it is enough until a try failed. A refusal because of a newer
 * version is looked at once: when that version is the form's own, or only
 * its keys changed, the save goes on.
 */
async function attempt<T>(state: WikiTry, live: OpenWikiItem | null, rows: (item: OpenWikiItem | null) => Rows, load: () => Promise<OpenWikiItem | null>, save: (now: OpenWikiItem | null) => Promise<T>): Promise<T> {
  const store = (now: OpenWikiItem | null) => {
    if (changedByOthers(rows(state.base), rows(now), state.progress.sent)) throw new WikiChangedError(now);
    return save(now);
  };
  const now = state.ask ? await load() : live;
  try {
    return await store(now);
  } catch (err) {
    if (err instanceof WikiChangedError) throw err;
    state.ask = true;
    if (!(err instanceof ContentRequestError) || err.status !== 409) throw err;
    return store(await load());
  }
}

export type WikiFormInput = Pick<SaveWikiInput, 'campaignId' | 'payload' | 'visibility' | 'reserved'>;

/** DM roles: stores the entry with its secret passages */
export const saveWikiForm = (state: WikiTry, input: WikiFormInput, live: OpenWikiItem | null, recipients: WikiRecipients, keys: CampaignKeys, identity: Identity): Promise<ContentHandle> =>
  attempt(state, live, rowsOf, () => storedNow(input.campaignId, state.id, keys, identity), (previous) =>
    saveWikiEntry({ ...input, previous, id: state.id, keep: state.keep, progress: state.progress }, recipients, keys, identity),
  );

/** Players with write rights: stores summary and text */
export const saveWikiTextForm = (state: WikiTry, campaignId: string, patch: { summary?: string; doc: WikiDoc }, live: OpenWikiItem, keys: CampaignKeys, identity: Identity): Promise<ContentHandle> =>
  attempt(state, live, textRow, () => storedNow(campaignId, state.id, keys, identity), async (now) => {
    if (!now) throw new WikiChangedError(null);
    return saveWikiText(campaignId, now, patch, keys, identity, (stored) => state.progress.note(state.id, rowText({ summary: stored.summary, doc: stored.doc }, '')));
  });

/** The member wants the own version although someone else changed the entry: the next try replaces `latest` */
export function replaceOthers(state: WikiTry, latest: OpenWikiItem | null): void {
  const known = rowsOf(state.base);
  for (const { id } of latest?.fragments ?? []) if (!known.has(id) && !state.progress.sent.has(id)) state.keep.add(id);
  state.base = latest;
}
