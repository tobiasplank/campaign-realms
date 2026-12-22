/**
 * The pull request check (plan 20261221_plan_next_stage/01_versioning.md,
 * phase 2): a change that touches the files of a part needs a change entry
 * naming it. Pure; `pnpm versions --check` collects the facts from Git.
 */
import type { ChangeEntry } from '../../src/lib/versions/entry.ts';
import { ownerOf, PART_IDS, type PartId } from '../../src/lib/versions/parts.ts';
import { highestStep, type Step } from '../../src/lib/versions/version.ts';

export interface ChangeFacts {
  /** Every file that differs from `main` */
  files: readonly string[];
  pending: readonly ChangeEntry[];
  /** New entry files that don't parse */
  invalid: readonly string[];
  /** Entry files of `main` whose content this change edits */
  edited: readonly string[];
  /** Ids of the release notes that exist */
  notes: ReadonlySet<string>;
  /** Files whose changed lines touch a strict parser */
  parserFiles: readonly string[];
}

export interface CheckResult {
  errors: string[];
  warnings: string[];
  /** Touched parts no entry names */
  missing: PartId[];
}

/** The part a changed file asks an entry for; tests change nothing members use */
export function partToName(file: string): PartId | null {
  if (file.includes('/__tests__/') || /\.test\.tsx?$/.test(file)) return null;
  const owner = ownerOf(file);
  return owner === 'shared' ? null : owner;
}

const partsOf = (files: readonly string[]): PartId[] => {
  const touched = new Set(files.map(partToName));
  return PART_IDS.filter((part) => touched.has(part));
};

/** Lines that decide which stored or received data a client accepts */
export const PARSER_LINE = /^[+-](?![+-]{2} ).*(?:\b(?:objectWith|hasOnly|looseObject)\(|\bfunction parse[A-Z])/m;

export function checkChanges({ files, pending, invalid, edited, notes, parserFiles }: ChangeFacts): CheckResult {
  const errors = [
    ...invalid.map((file) => `${file} is not a valid change entry (name <YYYYMMDD>-<slug>.json, fields in changes/README.md)`),
    ...edited.map((file) => `${file} is already on main and counted; editing it changes nothing, add a new entry instead`),
    ...pending.flatMap(({ id, note }) => (note && !notes.has(note) ? [`changes/${id}.json names the release note ${note}, which does not exist in src/data/releases/`] : [])),
  ];
  const stepOf = (part: PartId): Step => highestStep(pending.map((entry) => entry.parts[part] ?? 'none'));
  const missing = partsOf(files).filter((part) => !pending.some((entry) => entry.parts[part]));
  if (missing.length > 0) errors.push(`No change entry names: ${missing.join(', ')}`);

  const warnings = partsOf(parserFiles)
    .filter((part) => !missing.includes(part) && ['none', 'patch'].includes(stepOf(part)))
    .map((part) => `${part}: a parser changed, but the step is "${stepOf(part)}". If open pages would reject the new data, it is a major step with "minClient": true.`);
  return { errors, warnings, missing };
}

/** An entry to copy for the parts that miss one */
export const suggestedEntry = (missing: readonly PartId[]): string =>
  JSON.stringify({ parts: Object.fromEntries(missing.map((part) => [part, 'patch'])), summary: 'What changes for the user, in one sentence' }, null, 2);
