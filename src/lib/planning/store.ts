/**
 * Loading and saving planning folders and entries (phase P). Everything is
 * 'gm' content: only DM roles hold the key. Co-DMs share the folders; a
 * stale save fails with a revision conflict instead of overwriting.
 */
import type { Identity } from '../crypto/identity';
import type { CampaignKeys } from '../campaign/keys';
import { deleteCampaignContent, fetchCampaignContent, openCampaignContent, saveCampaignContent, type ContentHandle } from '../campaignContent/client';
import { PLANNING_CONTENT } from './kinds';
import { saveWithRetry } from '../campaignContent/library';
import { keepAiMark } from '../campaignContent/aiMark';
import { uuidV7 } from '../crypto/campaignContent';
import { ensureHeadingIds } from './doc';
import type { PlanEntryPayload, PlanFolderPayload } from './entry';

export interface OpenPlanItem<T> {
  id: string;
  payload: T;
  handle: ContentHandle;
  rekeyRequired: boolean;
  updatedAt: string;
}

export type OpenPlanFolder = OpenPlanItem<PlanFolderPayload>;
export type OpenPlanEntry = OpenPlanItem<PlanEntryPayload>;

export interface PlanningLoad {
  folders: OpenPlanFolder[];
  entries: OpenPlanEntry[];
  /** Rows the DM holds a key for but can't open (damaged or unsigned) */
  unreadable: number;
}

export async function loadPlanning(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<PlanningLoad> {
  const records = await fetchCampaignContent(campaignId, ['plan_folder', 'plan_entry']);
  const folders: OpenPlanFolder[] = [];
  const entries: OpenPlanEntry[] = [];
  let unreadable = 0;
  await Promise.all(
    records.map(async (record) => {
      const opened = await openCampaignContent(PLANNING_CONTENT, record, keys, identity).catch(() => null);
      if (!opened?.ok) {
        if (!opened || opened.reason !== 'no-key') unreadable++;
        return;
      }
      const base = { id: record.id, handle: opened.handle, rekeyRequired: record.rekeyRequired, updatedAt: record.updatedAt };
      if (opened.value.kind === 'plan_folder') folders.push({ ...base, payload: opened.value.payload });
      else if (opened.value.kind === 'plan_entry') entries.push({ ...base, payload: opened.value.payload });
    }),
  );
  return { folders, entries, unreadable };
}

/** What a save or a delete changed, for the page to show at once: the load that follows may fail */
export const withSavedFolder = (load: PlanningLoad, saved: OpenPlanFolder): PlanningLoad => ({ ...load, folders: [...load.folders.filter((folder) => folder.id !== saved.id), saved] });
export const withSavedEntry = (load: PlanningLoad, saved: OpenPlanEntry): PlanningLoad => ({ ...load, entries: [...load.entries.filter((entry) => entry.id !== saved.id), saved] });
export const withoutItem = (load: PlanningLoad, id: string): PlanningLoad => ({
  ...load,
  folders: load.folders.filter((folder) => folder.id !== id),
  entries: load.entries.filter((entry) => entry.id !== id),
});

async function save<T>(campaignId: string, kind: 'plan_folder' | 'plan_entry', payload: T, previous: OpenPlanItem<T> | null, keys: CampaignKeys, identity: Identity, newId?: string): Promise<OpenPlanItem<T>> {
  const id = previous?.id ?? newId ?? uuidV7();
  const handle = await saveWithRetry(() =>
    saveCampaignContent(PLANNING_CONTENT, { campaignId, kind, visibility: 'gm', payload, ...(previous ? { previous: previous.handle, rekey: previous.rekeyRequired } : { id }) }, keys, identity),
  );
  return { id, payload, handle, rekeyRequired: false, updatedAt: new Date().toISOString() };
}

export const savePlanFolder = (campaignId: string, payload: PlanFolderPayload, previous: OpenPlanFolder | null, keys: CampaignKeys, identity: Identity) =>
  save(campaignId, 'plan_folder', payload, previous, keys, identity);

/** Stores an entry; headings get their stable ids here at the latest */
export const savePlanEntry = (campaignId: string, payload: PlanEntryPayload, previous: OpenPlanEntry | null, keys: CampaignKeys, identity: Identity, newId?: string) =>
  save(campaignId, 'plan_entry', keepAiMark({ ...payload, doc: ensureHeadingIds(payload.doc) }, previous?.payload), previous, keys, identity, newId);

export async function deletePlanItem(campaignId: string, id: string): Promise<void> {
  await deleteCampaignContent(campaignId, id);
}
