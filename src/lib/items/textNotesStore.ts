/**
 * Loading and saving what DM roles noted about text items (plan
 * 20261221_plan_next_stage/06_text_items.md, phases 4 and 7). One row per
 * campaign, visibility `gm`: the server gives it to DM roles only, and only
 * their key opens it.
 */
import type { Identity } from '../crypto/identity';
import type { CampaignKeys } from '../campaign/keys';
import { ContentRequestError, fetchCampaignContent, openCampaignContent, saveCampaignContent, type ContentHandle } from '../campaignContent/client';
import { saveWithRetry } from '../campaignContent/library';
import { TEXT_NOTES_CONTENT } from './kinds';
import { EMPTY_TEXT_NOTES, type TextItemNotes } from './textNotes';

export interface OpenTextNotes {
  notes: TextItemNotes;
  handle: ContentHandle | null;
  rekeyRequired: boolean;
}

/** A row that exists but can't be read is an error: saving over it would lose what others prepared */
export async function loadTextNotes(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<OpenTextNotes> {
  const records = (await fetchCampaignContent(campaignId, ['text_item_notes'])).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  if (records.length === 0) return { notes: EMPTY_TEXT_NOTES, handle: null, rekeyRequired: false };
  const [record] = records;
  const opened = await openCampaignContent(TEXT_NOTES_CONTENT, record, keys, identity);
  if (!opened.ok) throw new Error('text-notes-unreadable');
  return { notes: opened.value.payload, handle: opened.handle, rekeyRequired: record.rekeyRequired };
}

/** Applies a change to the newest notes, again when another DM role saved in between (409) */
export async function changeTextNotes(campaignId: string, keys: CampaignKeys, identity: Identity, change: (notes: TextItemNotes) => TextItemNotes): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    const current = await loadTextNotes(campaignId, keys, identity);
    const previous = current.handle;
    try {
      await saveWithRetry(() =>
        saveCampaignContent(TEXT_NOTES_CONTENT, { campaignId, kind: 'text_item_notes', visibility: 'gm', payload: change(current.notes), ...(previous ? { previous, rekey: current.rekeyRequired } : {}) }, keys, identity),
      );
      return;
    } catch (err) {
      if (attempt >= 3 || !(err instanceof ContentRequestError) || err.status !== 409) throw err;
    }
  }
}
