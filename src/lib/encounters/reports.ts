/**
 * Storing and reading fight reports (plan 20261215_plan_session_one_feedback.md,
 * S1b) in the browser. A DM browser writes a fight's report once it ended,
 * from the events still stored; the report's id is the encounter's id, so a
 * second writer gets a conflict instead of a copy. Fights that ended before
 * reports existed get theirs when a DM role opens the history, as long as
 * the quota hasn't evicted their events.
 */
import type { Identity } from '../crypto/identity';
import type { CampaignKeys } from '../campaign/keys';
import { ContentRequestError, fetchCampaignContent, openCampaignContent, saveCampaignContent } from '../campaignContent/client';
import { loadEndedEncounter } from './client';
import { playerView } from './conceal';
import { buildReport, type EncounterReport } from './report';
import { deriveState } from './state';

/** The campaign's fight reports by encounter id; reports that don't open are left out */
export async function loadReports(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<Map<string, EncounterReport>> {
  const rows = await fetchCampaignContent(campaignId, ['encounter_report']);
  const reports = new Map<string, EncounterReport>();
  for (const row of rows) {
    const opened = await openCampaignContent(row, keys, identity).catch(() => null);
    if (opened?.ok && opened.value.kind === 'encounter_report') reports.set(row.id, opened.value.payload);
  }
  return reports;
}

export type ReportOutcome = 'stored' | 'exists' | 'no-events';

/** Writes the report of an ended fight from its stored events; DM roles only (the database checks) */
export async function storeReport(campaignId: string, encounterId: string, keys: CampaignKeys, identity: Identity): Promise<ReportOutcome> {
  const loaded = await loadEndedEncounter(campaignId, encounterId, identity);
  if (loaded.events.length === 0) return 'no-events';
  // What players saw: opponents still hidden stay out, DM-only values never enter a report
  const report = buildReport(playerView(deriveState(loaded.events, loaded.authority)));
  try {
    await saveCampaignContent({ campaignId, kind: 'encounter_report', visibility: 'party', payload: report, id: encounterId }, keys, identity);
    return 'stored';
  } catch (err) {
    if (err instanceof ContentRequestError && err.status === 409) return 'exists';
    throw err;
  }
}
