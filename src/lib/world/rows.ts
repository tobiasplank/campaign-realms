/**
 * Writing rows beside the entries of the register whose id is worked out from
 * what they belong to (hidden links, hidden whereabouts, ties).
 */
import type { CampaignKeys } from '../campaign/keys';
import { ContentRequestError, saveCampaignContent, type ContentHandle } from '../campaignContent/client';
import { saveWithRetry } from '../campaignContent/library';
import { unreadableRow } from '../campaignContent/unreadable';
import type { Identity } from '../crypto/identity';
import { WORLD_CONTENT } from './kinds';
import type { WorldSecretRow } from './links';
import type { WorldTiesPayload } from './ties';

type RowContent = { kind: 'world_secret'; visibility: 'gm'; payload: WorldSecretRow } | { kind: 'world_ties'; visibility: 'party' | 'gm'; payload: WorldTiesPayload };

/** Writes over `row`, or a new one with the id every DM role would give it */
export async function writeKeyedRow(
  campaignId: string,
  content: RowContent,
  row: { handle: ContentHandle; rekey: boolean } | null,
  newId: () => Promise<string>,
  keys: CampaignKeys,
  identity: Identity,
): Promise<ContentHandle> {
  const save = (at: { previous: ContentHandle; rekey: boolean } | { id: string }) => saveWithRetry(() => saveCampaignContent(WORLD_CONTENT, { campaignId, ...content, ...at }, keys, identity));
  if (row) return save({ previous: row.handle, rekey: row.rekey });
  const id = await newId();
  return save({ id }).catch(async (err: unknown) => {
    const lost = err instanceof ContentRequestError && err.status === 409 ? await unreadableRow(WORLD_CONTENT, campaignId, content.kind, id, keys, identity) : null;
    if (!lost) throw err;
    return save({ previous: lost, rekey: true });
  });
}

/** The server said no, so nothing was stored; after a lost answer nobody knows */
export const refused = (err: unknown): boolean => err instanceof ContentRequestError && err.status >= 400 && err.status < 500;
