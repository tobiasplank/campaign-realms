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
import { ContentRequestError, fetchCampaignContent, fetchContentOutline, openCampaignContent, requestContentOutline, saveCampaignContent, type ContentHandle } from '../campaignContent/client';
import { ENCOUNTER_CONTENT } from './kinds';
import { readsWhole } from './client';
import { loadEndedEncounter } from './pastFights';
import { playerView } from './conceal';
import { reportWithNote } from './note';
import { loadEncounterNotes } from './notes';
import { editReport, type EncounterReport, type ReportEdit } from './report';
import { buildReport } from './reportState';

/** A report with the handle to store it again */
export interface OpenReport {
  report: EncounterReport;
  handle: ContentHandle;
}

/** The campaign's fight reports by encounter id; reports that don't open are left out */
export async function loadReports(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<Map<string, OpenReport>> {
  const rows = await fetchCampaignContent(campaignId, ['encounter_report']);
  const reports = new Map<string, OpenReport>();
  for (const row of rows) {
    const opened = await openCampaignContent(ENCOUNTER_CONTENT, row, keys, identity).catch(() => null);
    if (opened?.ok && opened.value.kind === 'encounter_report') reports.set(row.id, { report: opened.value.payload, handle: opened.handle });
  }
  return reports;
}

/**
 * `blocked`: something else lies where the report belongs, so it can't be
 * stored. `incomplete`: this browser lacks a key of the fight; one that has it
 * writes the report.
 */
export type ReportOutcome = 'stored' | 'exists' | 'no-events' | 'blocked' | 'incomplete';

/** Whether the report is there already, so nobody loads the fight's events for nothing */
export const hasReport = async (campaignId: string, encounterId: string): Promise<boolean> => (await fetchContentOutline(campaignId, 'encounter_report')).some((row) => row.id === encounterId);

/** Writes the report of an ended fight from its stored events; DM roles only (the database checks) */
export async function storeReport(campaignId: string, encounterId: string, keys: CampaignKeys, identity: Identity): Promise<ReportOutcome> {
  const loaded = await loadEndedEncounter(campaignId, encounterId, identity);
  if (!readsWhole(loaded)) return 'incomplete';
  if (loaded.events.length === 0) return 'no-events';
  // What players saw: opponents still hidden stay out, DM-only values never enter a report
  // The title and note the open fight had go into it (FB-5)
  const noted = (await loadEncounterNotes(campaignId, keys, identity)).get(encounterId);
  // Hit points count as corrected last, also when their owner's page hasn't booked that yet
  const { shownState } = await import('./shownHitPoints');
  const report = reportWithNote(buildReport(playerView(shownState(loaded))), noted?.note);
  try {
    await saveCampaignContent(ENCOUNTER_CONTENT, { campaignId, kind: 'encounter_report', visibility: 'party', payload: report, id: encounterId }, keys, identity);
    return 'stored';
  } catch (err) {
    if (!(err instanceof ContentRequestError) || !err.taken) throw err;
    // Usually another DM browser was faster; asked anew, since a member may have used the id for something else
    const reports = await requestContentOutline(campaignId, 'encounter_report');
    return reports.some((row) => row.id === encounterId) ? 'exists' : 'blocked';
  }
}

/** DM roles: stores title, result and note of a past fight; its log and numbers stay (plan 20261221_plan_next_stage/02, phase 3) */
export async function saveReportEdit(campaignId: string, { report, handle }: OpenReport, edit: ReportEdit, keys: CampaignKeys, identity: Identity): Promise<void> {
  await saveCampaignContent(ENCOUNTER_CONTENT, { campaignId, kind: 'encounter_report', visibility: 'party', payload: editReport(report, edit), previous: handle }, keys, identity);
}
