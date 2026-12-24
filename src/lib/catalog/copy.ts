/**
 * Copying content into another campaign (plan section 7.3, phase 11c),
 * shared by the catalog and the character takeover (phase 10e). Planning
 * is pure (`planCopy`); this stores the planned rows and the overrides of
 * copied SRD variants.
 */
import type { CampaignKeys } from '../campaign/keys';
import { saveCampaignContent, type ContentHandle } from '../campaignContent/client';
import { LIBRARY_CONTENT } from '../campaignContent/kinds';
import type { ContentRecord } from '../campaignContent/wire';
import { saveWithRetry, updateRulesetManifest, type CampaignLibrary } from '../campaignContent/library';
import { uuidV7 } from '../crypto/campaignContent';
import type { Identity } from '../crypto/identity';
import type { CampaignContentVisibility } from '../../types/database.types';
import { planCopy, type CopyRow } from './transfer';
import type { CatalogEntry } from './model';
import type { LocalizedText } from '../srd/content';
import { formerLineage, type CharacterReferences } from '../rules/srd521/references';

/** A decrypted row with what saving needs */
export interface LibraryRow {
  id: string;
  kind: CopyRow['kind'];
  visibility: CampaignContentVisibility;
  payload: CopyRow['payload'];
  handle: ContentHandle;
}

export const rowsOf = (library: CampaignLibrary): LibraryRow[] => [
  ...library.entries.map((entry) => ({ id: entry.id, kind: entry.kind, visibility: entry.visibility, payload: entry.payload as unknown as CopyRow['payload'], handle: entry.handle })),
  ...library.notes.map((note) => ({ id: note.id, kind: 'note' as const, visibility: note.visibility, payload: note.payload as unknown as CopyRow['payload'], handle: note.handle })),
];

export interface CopyInput {
  contentId: string;
  from: { library: CampaignLibrary; records: readonly ContentRecord[] };
  to: { campaignId: string; library: CampaignLibrary; keys: CampaignKeys };
  identity: Identity;
  /** After each stored row (progress) */
  onStored?: (done: number, total: number) => void;
}

export type CopyResult = { ok: true; newId: string; total: number } | { ok: false; reason: 'already-there' | 'missing-dependency' | 'foreign-dependency'; names: string[] };

export async function copyIntoCampaign({ contentId, from, to, identity, onStored }: CopyInput): Promise<CopyResult> {
  const sourceRows: CopyRow[] = rowsOf(from.library).map((row) => ({ ...row, creatorId: from.records.find((record) => record.id === row.id)?.creatorId ?? null }));
  const targetRows = rowsOf(to.library).map((row) => ({ id: row.id, kind: row.kind, lineageId: row.payload.lineageId, revision: row.handle.revision }));
  const plan = planCopy(contentId, sourceRows, targetRows, identity.userId, () => uuidV7());
  if (!plan.ok) return plan;
  const total = plan.steps.length;
  let done = 0;
  for (const step of plan.steps) {
    await saveWithRetry(() => saveCampaignContent(LIBRARY_CONTENT, { campaignId: to.campaignId, kind: step.kind, visibility: step.visibility, payload: step.payload, id: step.newId }, to.keys, identity));
    done += 1;
    onStored?.(done, total);
  }
  // A copied SRD variant takes the place of its original, unless the target already has a variant there
  const variants = Object.entries(plan.variants).filter(([key]) => !Object.hasOwn(to.library.ruleset.manifest.overrides, key));
  if (variants.length > 0) {
    await updateRulesetManifest(to.campaignId, to.keys, identity, to.library.ruleset, (manifest) => ({
      ...manifest,
      overrides: { ...Object.fromEntries(variants), ...manifest.overrides },
    }));
  }
  const main = plan.steps.find((step) => step.sourceId === contentId);
  return { ok: true, newId: main?.newId ?? '', total };
}

/**
 * Catalog entries that could replace a choice from a previous campaign
 * (`former:<lineageId>`, phase 10e): the same lineage first, then the same
 * kind and name. Only content the user may copy (`campaigns`: where they
 * hold a DM role) and that nobody else unlocked (`readonly`).
 */
export function catalogSuggestions(
  formerRef: string,
  references: CharacterReferences,
  entries: readonly CatalogEntry[],
  campaigns: ReadonlyMap<string, unknown>,
  text: (value: LocalizedText) => string,
  limit = 5,
): { entry: CatalogEntry; same: boolean }[] {
  const lineage = formerLineage(formerRef);
  if (!lineage) return [];
  const reference = references[lineage];
  const name = reference ? text(reference.name).trim().toLowerCase() : '';
  return entries
    .filter((entry) => campaigns.has(entry.campaignId) && !entry.readonly && (!reference || entry.kind === reference.kind))
    .filter((entry) => entry.lineageId === lineage || (name !== '' && text(entry.name).trim().toLowerCase() === name))
    .map((entry) => ({ entry, same: entry.lineageId === lineage }))
    .sort((a, b) => Number(b.same) - Number(a.same))
    .slice(0, limit);
}
