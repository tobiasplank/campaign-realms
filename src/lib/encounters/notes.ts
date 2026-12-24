/**
 * Loading and storing the titles and notes of open fights (`note.ts`) in the
 * browser; DM roles write (the database checks).
 */
import type { Identity } from '../crypto/identity';
import type { CampaignKeys } from '../campaign/keys';
import { deleteCampaignContent, fetchCampaignContent, openCampaignContent, saveCampaignContent, type ContentHandle } from '../campaignContent/client';
import { ENCOUNTER_CONTENT } from './kinds';
import { encounterNote, type EncounterNotePayload } from './note';

/** A note with the handle to store it again */
export interface OpenNote {
  note: EncounterNotePayload;
  handle: ContentHandle;
}

/** The campaign's notes by encounter id; ones that don't open are left out */
export async function loadEncounterNotes(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<Map<string, OpenNote>> {
  const notes = new Map<string, OpenNote>();
  for (const row of await fetchCampaignContent(campaignId, ['encounter_note'])) {
    const opened = await openCampaignContent(ENCOUNTER_CONTENT, row, keys, identity).catch(() => null);
    if (!opened?.ok || opened.value.kind !== 'encounter_note') continue;
    // Two DM roles may have written the first one at the same time: the newer id counts
    const before = notes.get(opened.value.payload.encounterId);
    if (!before || before.handle.id < row.id) notes.set(opened.value.payload.encounterId, { note: opened.value.payload, handle: opened.handle });
  }
  return notes;
}

/** DM roles: stores title and note of an open fight; without either the row goes */
export async function saveEncounterNote(input: { campaignId: string; encounterId: string; original: string; edit: { title: string; note: string }; stored: OpenNote | undefined; keys: CampaignKeys; identity: Identity }): Promise<void> {
  const { campaignId, stored } = input;
  const payload = encounterNote(input.encounterId, input.original, input.edit);
  if (payload) await saveCampaignContent(ENCOUNTER_CONTENT, { campaignId, kind: 'encounter_note', visibility: 'party', payload, ...(stored ? { previous: stored.handle } : {}) }, input.keys, input.identity);
  else if (stored) await deleteCampaignContent(campaignId, stored.handle.id);
}
