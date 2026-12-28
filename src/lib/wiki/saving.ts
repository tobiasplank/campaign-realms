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
import type { WikiPayload } from './entry';
import { openPieces, showsAll } from './openText';
import { loadWiki, holdsAll, newProgress, playerRow, rowText, saveWikiEntry, saveWikiText, type OpenWikiItem, type SaveWikiInput, type WikiProgress, type WikiRecipients } from './store';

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

/**
 * Someone else changed the entry; `latest` is how it is stored now, null when
 * it is gone. `replaceable` tells whether the member may store the own version
 * over it.
 */
export class WikiChangedError extends Error {
  constructor(
    readonly latest: OpenWikiItem | null,
    readonly replaceable: boolean,
  ) {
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
const textRow = (item: OpenWikiItem | null): Rows => (item ? new Map([[item.id, playerRow(item.stored)]]) : new Map());

/** Whether a row differs from the one the form knows and was not sent by the form itself; a row that is gone counts as empty text */
export function changedByOthers(known: Rows, now: Rows, sent: WikiProgress['sent']): boolean {
  return [...new Set([...known.keys(), ...now.keys()])].some((id) => {
    const text = now.get(id) ?? '';
    return text !== (known.get(id) ?? '') && !sent.get(id)?.has(text);
  });
}

/** Whether `now` still shows everything this form may put back: the entry it was opened with and all it sent */
const showsKnown = (state: WikiTry, now: OpenWikiItem): boolean => {
  const pieces = openPieces(now.stored);
  return [...(state.base ? [openPieces(state.base.stored)] : []), ...state.progress.shown].every((before) => showsAll(before, pieces));
};

const reach = (visibility: string, audience: string | undefined) => (audience ? `selected ${audience}` : visibility);

/** DM roles: whether the own version can take the place of `now` without showing anyone what it keeps from them */
function keepsSecrets(state: WikiTry, input: WikiFormInput, now: OpenWikiItem | null): boolean {
  if (!now) return true;
  const { base, progress } = state;
  const reachNow = reach(now.visibility, now.stored.audience);
  const known = [base && reach(base.visibility, base.stored.audience), reach(input.visibility, input.visibility === 'selected' ? input.payload.audience : undefined)];
  if (reachNow !== 'party' && !known.includes(reachNow)) return false;
  const ownVersion = (id: string, text: string) => progress.sent.get(id)?.has(text) === true;
  const passage = new Map(now.fragments.map((fragment) => [fragment.id, fragment]));
  // Text that left a passage some players read may be kept from them now
  for (const { id, payload: before } of base?.fragments ?? []) {
    if (before.audience === 'gm') continue;
    const after = passage.get(id);
    if (!ownVersion(id, after ? rowText(after.payload, after.record.visibility) : '') && !(after && holdsAll(before, after.payload))) return false;
  }
  for (const id of progress.sent.keys()) if (id !== state.id && !passage.has(id) && !ownVersion(id, '')) return false;
  let changed = false;
  for (const { id, payload, record } of now.fragments) {
    const before = base?.fragments.find((fragment) => fragment.id === id)?.payload;
    const text = rowText(payload, record.visibility);
    if (ownVersion(id, text) || (before && rowText(before, record.visibility) === text)) continue;
    if ((before || progress.sent.has(id)) && (before?.audience !== payload.audience || before.veil !== payload.veil || before.hint !== payload.hint)) return false;
    changed = true;
  }
  return !changed || showsKnown(state, now);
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
async function attempt<T>(state: WikiTry, live: OpenWikiItem | null, rows: (item: OpenWikiItem | null) => Rows, mayReplace: (now: OpenWikiItem | null) => boolean, load: () => Promise<OpenWikiItem | null>, save: (now: OpenWikiItem | null) => Promise<T>): Promise<T> {
  const store = (now: OpenWikiItem | null) => {
    if (changedByOthers(rows(state.base), rows(now), state.progress.sent)) throw new WikiChangedError(now, mayReplace(now));
    return save(now);
  };
  const now = state.ask ? await load() : live;
  try {
    return await store(now);
  } catch (err) {
    if (err instanceof WikiChangedError) throw err;
    state.ask = true;
    if (!(err instanceof ContentRequestError) || ![403, 404, 409].includes(err.status)) throw err;
    const latest = await load();
    // Players may write no more when the entry is gone; that answer says only that they may not
    if (err.status !== 409 && latest) throw err;
    return store(latest);
  }
}

export type WikiFormInput = Pick<SaveWikiInput, 'campaignId' | 'payload' | 'visibility' | 'reserved'>;

/** Whether anything in it is meant for some readers only */
const hasSecrets = ({ doc, links, gallery }: WikiPayload): boolean => JSON.stringify([doc, links.relations, gallery]).includes('"audience"');

/** DM roles: stores the entry with its secret passages */
export function saveWikiForm(state: WikiTry, input: WikiFormInput, live: OpenWikiItem | null, recipients: WikiRecipients, keys: CampaignKeys, identity: Identity): Promise<ContentHandle> {
  // Passages are stored before the entry, so its row can't be the first to say that someone was faster
  if (state.base && (state.base.fragments.length > 0 || hasSecrets(input.payload))) state.ask = true;
  return attempt(state, live, rowsOf, (now) => keepsSecrets(state, input, now), () => storedNow(input.campaignId, state.id, keys, identity), (previous) =>
    saveWikiEntry({ ...input, previous, id: state.id, keep: state.keep, progress: state.progress }, recipients, keys, identity),
  );
}

/**
 * Players with write rights: stores summary and text. They can't tell deleted
 * text from text they no longer see, so their version never brings any back.
 */
export const saveWikiTextForm = (state: WikiTry, campaignId: string, patch: { summary?: string; doc: WikiDoc }, live: OpenWikiItem, keys: CampaignKeys, identity: Identity): Promise<ContentHandle> =>
  attempt(state, live, textRow, (now) => now !== null && showsKnown(state, now), () => storedNow(campaignId, state.id, keys, identity), async (now) => {
    if (!now) throw new WikiChangedError(null, false);
    return saveWikiText(campaignId, now, patch, keys, identity, state.progress);
  });

/** The member wants the own version although someone else changed the entry: the next try replaces `latest` */
export function replaceOthers(state: WikiTry, latest: OpenWikiItem | null): void {
  const known = rowsOf(state.base);
  for (const { id } of latest?.fragments ?? []) if (!known.has(id) && !state.progress.sent.has(id)) state.keep.add(id);
  state.base = latest;
}
