/**
 * Title and note a DM role gives a fight that hasn't ended (plan
 * 20261221_plan_next_stage/04_audit_speed_and_structure.md, FB-5): campaign
 * content of kind `encounter_note` (visibility `party`), beside the fight,
 * because a paused fight takes no events. Shown wherever the open fight has
 * its name; the report takes both over when the fight ends.
 */
import { clip, isObject, isUuid } from '../validate';
import { TITLE_MAX } from './events';
import { editReport, REPORT_NOTE_MAX, type EncounterReport } from './report';

export interface EncounterNotePayload {
  v: 1;
  encounterId: string;
  /** The fight's name, only when it differs from the one it started with */
  title?: string;
  /** For every member */
  note?: string;
}

const KEYS = ['v', 'encounterId', 'title', 'note'];
const isText = (value: unknown, max: number): value is string => typeof value === 'string' && value.length > 0 && value.length <= max;

/** Strict parser; null on anything unexpected */
export function parseEncounterNote(value: unknown): EncounterNotePayload | null {
  if (!isObject(value) || !Object.keys(value).every((key) => KEYS.includes(key))) return null;
  const { v, encounterId, title, note } = value;
  if (v !== 1 || !isUuid(encounterId)) return null;
  if ((title !== undefined && !isText(title, TITLE_MAX)) || (note !== undefined && !isText(note, REPORT_NOTE_MAX))) return null;
  return { v, encounterId, ...(title !== undefined ? { title } : {}), ...(note !== undefined ? { note } : {}) };
}

/** What a DM role typed, for the fight that started as `original`; null when nothing is left to store */
export function encounterNote(encounterId: string, original: string, edit: { title: string; note: string }): EncounterNotePayload | null {
  const title = clip(edit.title, TITLE_MAX);
  const note = clip(edit.note, REPORT_NOTE_MAX);
  const renamed = title !== '' && title !== original;
  return renamed || note ? { v: 1, encounterId, ...(renamed ? { title } : {}), ...(note ? { note } : {}) } : null;
}

/** The fight under the name a DM role gave it */
export const withTitle = <T extends { title: string }>(state: T, note: Pick<EncounterNotePayload, 'title'> | undefined): T => (note?.title ? { ...state, title: note.title } : state);

/** A new report with the title and note the open fight had; the first title stays beside it */
export const reportWithNote = (report: EncounterReport, note: EncounterNotePayload | undefined): EncounterReport =>
  note ? editReport(report, { title: note.title ?? report.title, result: report.result, note: note.note ?? '' }) : report;

/** Notes that did their part: the fight is over and its report exists, or the campaign keeps none */
export function spentNotes(noted: Iterable<string>, fights: { open: ReadonlySet<string>; reported: { has: (id: string) => boolean }; keepsReports: boolean }): string[] {
  return [...noted].filter((id) => !fights.open.has(id) && (!fights.keepsReports || fights.reported.has(id)));
}
