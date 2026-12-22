/**
 * Change entries (plan 20261221_plan_next_stage/01_versioning.md, section 4):
 * the strict parser of the files in `changes/`. Every pull request that
 * changes a part adds one; the version numbers are computed from them
 * (compute.ts), never written by hand.
 */
import { isObject, isOneOf, isText, objectWith } from '../validate.ts';
import { PART_IDS, type PartId } from './parts.ts';
import { highestStep, STAGES, STEPS, type Stage, type Step } from './version.ts';

/** File name without `.json`: the day it was written, then a slug */
export const ENTRY_ID = /^\d{8}-[a-z0-9]+(?:-[a-z0-9]+)*$/;

const SUMMARY_MAX = 200;
const REASON_MAX = 300;

export interface ChangeEntry {
  id: string;
  parts: Partial<Record<PartId, Step>>;
  /** One English sentence: what changes for the user */
  summary: string;
  /** Release note of the change (src/data/releases/), if it has one */
  note?: string;
  /** Pages older than this version must not write any more */
  minClient: boolean;
  /** Why parts are touched without a new number (required for the step `none`) */
  reason?: string;
  /** Why no release before this one may run again: its migration removed something they need */
  noRollback?: string;
  /** Starts the beta or the release: every number begins again */
  stage?: Stage;
}

/** One entry file, or null on anything unexpected */
export function parseChangeEntry(id: string, value: unknown): ChangeEntry | null {
  const fields = objectWith(value, ['parts', 'summary', 'note', 'minClient', 'reason', 'rollback', 'rollbackReason', 'stage']);
  if (!ENTRY_ID.test(id) || !fields || !isObject(fields.parts) || !isText(fields.summary, SUMMARY_MAX)) return null;

  const parts: Partial<Record<PartId, Step>> = {};
  for (const [part, step] of Object.entries(fields.parts)) {
    if (!isOneOf(PART_IDS, part) || !isOneOf(STEPS, step)) return null;
    parts[part] = step;
  }
  const steps = Object.values(parts);
  if (steps.length === 0 && !('stage' in fields)) return null;

  const entry: ChangeEntry = { id, parts, summary: fields.summary.trim(), minClient: false };
  if ('note' in fields) {
    if (typeof fields.note !== 'string' || !ENTRY_ID.test(fields.note)) return null;
    entry.note = fields.note;
  }
  if ('minClient' in fields) {
    if (typeof fields.minClient !== 'boolean') return null;
    // Shutting out old pages is what a major step means
    if (fields.minClient && highestStep(steps) !== 'major') return null;
    entry.minClient = fields.minClient;
  }
  if ('reason' in fields) {
    if (!isText(fields.reason, REASON_MAX)) return null;
    entry.reason = fields.reason.trim();
  } else if (steps.includes('none')) return null;
  if ('rollback' in fields || 'rollbackReason' in fields) {
    if (fields.rollback !== false || !isText(fields.rollbackReason, REASON_MAX)) return null;
    entry.noRollback = fields.rollbackReason.trim();
  }
  if ('stage' in fields) {
    // The alpha is where everything started; nothing leads back to it
    if (!isOneOf(STAGES, fields.stage) || fields.stage === 'alpha') return null;
    entry.stage = fields.stage;
  }
  return entry;
}
