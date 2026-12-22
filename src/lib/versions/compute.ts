/**
 * Computes the versions (plan 20261221_plan_next_stage/01_versioning.md,
 * section 4): from the state in src/data/versions.json and the change
 * entries, in the order in which they reached `main`. Pure; reading Git is
 * the job of scripts/versions/git.ts.
 */
import { isObject, isOneOf, objectWith } from '../validate.ts';
import type { ChangeEntry } from './entry.ts';
import { PART_IDS, type PartId } from './parts.ts';
import { compareVersions, firstOf, highestStep, parseVersion, raise, STAGES, type Step, type Version } from './version.ts';

export interface VersionState {
  app: Version;
  /** Parts without a usable state yet are missing */
  parts: Partial<Record<PartId, Version>>;
  /**
   * Number of the assistant's package. Programs that install it compare
   * versions the usual way and would take a new stage for a step back, so
   * this one only rises until 1.0.0 replaces it.
   */
  assistantPackage: Version;
}

/** The counted starting point: everything up to `commit` is part of it */
export interface VersionBase extends VersionState {
  commit: string;
  /** Oldest version whose pages may write, when a counted change shut pages out */
  minClient: Version | null;
}

/** One step of `main` with the entries it brought */
export interface Merge {
  commit: string;
  /** ISO time of the commit */
  date: string;
  entries: ChangeEntry[];
}

export interface PartChange {
  part: PartId;
  /** Null when this is the part's first version */
  from: Version | null;
  to: Version;
}

export interface NumberedMerge extends Merge {
  version: Version;
  /** False when the merge changed nothing noticeable and shares the number before it */
  raised: boolean;
  changes: PartChange[];
}

const COMMIT = /^[0-9a-f]{40}$/;

/** src/data/versions.json, or null on anything unexpected */
export function parseVersionBase(value: unknown): VersionBase | null {
  const fields = objectWith(value, ['commit', 'app', 'assistantPackage', 'parts', 'minClient']);
  if (!fields || typeof fields.commit !== 'string' || !COMMIT.test(fields.commit) || !isObject(fields.parts)) return null;
  const app = parseVersion(fields.app);
  const assistantPackage = parseVersion(fields.assistantPackage);
  if (!app || assistantPackage?.stage !== 'release') return null;
  const minClient = 'minClient' in fields ? parseVersion(fields.minClient) : null;
  if ('minClient' in fields && !minClient) return null;
  const parts: Partial<Record<PartId, Version>> = {};
  for (const [part, text] of Object.entries(fields.parts)) {
    const version = parseVersion(text);
    // All parts are always in the stage of the application
    if (!isOneOf(PART_IDS, part) || version?.stage !== app.stage) return null;
    parts[part] = version;
  }
  return { commit: fields.commit, app, assistantPackage, parts, minClient };
}

/** One merge raises every number at most once, by its highest step */
export function applyMerge(state: VersionState, entries: readonly ChangeEntry[]): { state: VersionState; raised: boolean; changes: PartChange[] } {
  const stage = entries.map((entry) => entry.stage).find((next) => next && STAGES.indexOf(next) > STAGES.indexOf(state.app.stage));
  const steps = new Map<PartId, Step>();
  for (const entry of entries) {
    for (const part of PART_IDS) {
      const step = entry.parts[part];
      if (step) steps.set(part, highestStep([steps.get(part) ?? 'none', step]));
    }
  }

  const parts = { ...state.parts };
  const changes: PartChange[] = [];
  for (const part of PART_IDS) {
    const from = state.parts[part] ?? null;
    const step = steps.get(part) ?? 'none';
    let to: Version;
    if (stage && (from || step !== 'none')) to = firstOf(stage);
    else if (step === 'none') continue;
    else to = from ? raise(from, step) : firstOf(state.app.stage);
    parts[part] = to;
    changes.push({ part, from, to });
  }

  const highest = highestStep([...steps.values()]);
  let { assistantPackage } = state;
  if (stage === 'release') assistantPackage = firstOf('release');
  // From 1.0.0 on the package simply carries the part's number
  else if (state.app.stage === 'release') assistantPackage = parts.assistant ?? assistantPackage;
  else if (stage || (steps.get('assistant') ?? 'none') !== 'none') assistantPackage = raise(assistantPackage, 'patch');

  return {
    state: { app: stage ? firstOf(stage) : raise(state.app, highest), parts, assistantPackage },
    raised: Boolean(stage) || highest !== 'none',
    changes,
  };
}

/** Numbers the merges, oldest first */
export function computeVersions(base: VersionState, merges: readonly Merge[]): { state: VersionState; merges: NumberedMerge[] } {
  let state: VersionState = { app: base.app, parts: base.parts, assistantPackage: base.assistantPackage };
  const numbered = merges.map((merge): NumberedMerge => {
    const next = applyMerge(state, merge.entries);
    state = next.state;
    return { ...merge, version: state.app, raised: next.raised, changes: next.changes };
  });
  return { state, merges: numbered };
}

/** The oldest version a server may go back to, with the reason; null when nothing forbids it */
export function rollbackFloor(merges: readonly NumberedMerge[]): { version: Version; reason: string } | null {
  let floor: { version: Version; reason: string } | null = null;
  for (const { version, entries } of merges) {
    const reason = entries.find((entry) => entry.noRollback)?.noRollback;
    if (reason && (!floor || compareVersions(version, floor.version) > 0)) floor = { version, reason };
  }
  return floor;
}

/** The oldest version whose pages may still write: the newest one with a `minClient` entry, or what the base says */
export const minClientOf = (base: Version | null, merges: readonly { version: Version; entries: readonly ChangeEntry[] }[]): Version | null =>
  merges.findLast(({ entries }) => entries.some((entry) => entry.minClient))?.version ?? base;
