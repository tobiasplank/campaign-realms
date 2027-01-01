/**
 * Rows of kind 'world_secret' of which a campaign has one (what DM roles
 * decided about articles and entries: notes.ts, opened.ts). Its id is the
 * same for every DM role; two exist only when two DMs with different versions
 * of the DM key made them at once, and are put together with the next change.
 * They hold ids only and no page shows them, so a change also takes over what a
 * former member noted and no DM could confirm.
 */
import { campaignChanged } from '../api/shared';
import type { CampaignKeys } from '../campaign/keys';
import { ContentRequestError, deleteCampaignContent, openCampaignContent, requestCampaignContent, type ContentHandle } from '../campaignContent/client';
import { keyedRowId } from '../crypto/rowId';
import type { Identity } from '../crypto/identity';
import { WORLD_CONTENT } from './kinds';
import type { WorldSecretRow } from './links';
import { writeKeyedRow } from './rows';

/** How such a row is read, put together and stored */
export interface CampaignRow<T> {
  /** Names the kind of row in its id (rowId.ts) */
  use: string;
  /** What a row says; null for one of another shape */
  read: (payload: WorldSecretRow) => T | null;
  /** Several rows as one, none as nothing decided */
  merge: (rows: readonly T[]) => T;
  payload: (value: T) => WorldSecretRow;
}

interface OpenRow<T> {
  value: T;
  handle: ContentHandle;
  rekey: boolean;
}

const TRIES = 3;

/** The rows, the one that is written to first; `whole`: none was closed to these keys */
async function openRows<T>(shape: CampaignRow<T>, campaignId: string, keys: CampaignKeys, identity: Identity, request: typeof requestCampaignContent): Promise<{ rows: OpenRow<T>[]; whole: boolean }> {
  const rows: OpenRow<T>[] = [];
  let whole = true;
  for (const record of await request(campaignId, ['world_secret'])) {
    const opened = await openCampaignContent(WORLD_CONTENT, record, keys, identity).catch(() => null);
    if (!opened || (!opened.ok && opened.reason === 'no-key')) whole = false;
    const value = opened?.ok && opened.value.kind === 'world_secret' ? shape.read(opened.value.payload) : null;
    if (opened?.ok && value) rows.push({ value, handle: opened.handle, rekey: record.rekeyRequired });
  }
  return { rows: rows.sort((a, b) => (a.handle.id < b.handle.id ? -1 : 1)), whole };
}

export async function readCampaignRow<T>(shape: CampaignRow<T>, campaignId: string, keys: CampaignKeys, identity: Identity, request = requestCampaignContent): Promise<{ value: T; whole: boolean }> {
  const { rows, whole } = await openRows(shape, campaignId, keys, identity, request);
  return { value: shape.merge(rows.map((row) => row.value)), whole };
}

/** Changes what is noted; somebody else's change in the meantime is kept. Returns whether something was stored. */
export async function changeCampaignRow<T>(shape: CampaignRow<T>, campaignId: string, change: (value: T) => T, keys: CampaignKeys, identity: Identity): Promise<boolean> {
  const dm = keys.keys.dm;
  if (!dm) throw new Error('keys-missing');
  const said = (value: T) => JSON.stringify(shape.payload(value));
  for (let left = TRIES; ; left--) {
    const { rows, whole } = await openRows(shape, campaignId, keys, identity, requestCampaignContent);
    if (!whole && rows.length === 0) throw new Error('keys-missing');
    const [first = null, ...others] = rows;
    const next = change(shape.merge(rows.map((row) => row.value)));
    const isNew = said(next) !== said(first ? first.value : shape.merge([]));
    try {
      if (isNew) await writeKeyedRow(campaignId, { kind: 'world_secret', visibility: 'gm', payload: shape.payload(next) }, first, () => keyedRowId(shape.use, campaignId, campaignId, dm.key), keys, identity);
      for (const row of others) await deleteCampaignContent(campaignId, row.handle.id).catch(() => undefined);
      return isNew;
    } catch (err) {
      if (!(err instanceof ContentRequestError) || err.status !== 409 || left <= 1) throw err;
      campaignChanged(campaignId);
    }
  }
}
