/**
 * Reads the versions of a checkout (plan
 * 20261221_plan_next_stage/01_versioning.md, section 4): the counted state in
 * src/data/versions.json plus every change entry in the order in which its
 * merge reached `main`. Entries that are not on `main` yet count together as
 * the next merge.
 *
 * An entry is read as it was when it reached `main`, so a later edit never
 * moves numbers that are already used. Used by the build (astro.config.mjs,
 * mcp/vite.config.ts), the deploy and `pnpm versions`.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { applyMerge, computeVersions, minClientOf, parseVersionBase, type NumberedMerge, type VersionBase, type VersionState } from '../../src/lib/versions/compute.ts';
import { parseChangeEntry, type ChangeEntry } from '../../src/lib/versions/entry.ts';
import type { PartId } from '../../src/lib/versions/parts.ts';
import { formatVersion, type Version } from '../../src/lib/versions/version.ts';

const ENTRY_FILE = /^changes\/([^/]+)\.json$/;

export interface VersionReading {
  base: VersionBase;
  /** Newest commit of `main` this checkout contains */
  anchor: string;
  /** Every step of `main` since the base that brought entries, oldest first */
  merges: NumberedMerge[];
  /** Entries of this checkout that are not on `main` yet */
  pending: ChangeEntry[];
  /** Entry files of this checkout that don't parse */
  invalid: string[];
  /** The state on `main` */
  released: VersionState;
  /** The state with the pending entries */
  current: VersionState;
  /** Oldest version whose pages may still write (section 6); null while no change shut pages out */
  minClient: Version | null;
  /** True unless this is the build of a commit on `main` by the deploy */
  dev: boolean;
}

export const git = (root: string, ...args: string[]): string =>
  execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });

const lines = (text: string): string[] => text.split('\n').filter(Boolean);

function resolves(root: string, ref: string): boolean {
  try {
    git(root, 'rev-parse', '--verify', '--quiet', `${ref}^{commit}`);
    return true;
  } catch {
    return false;
  }
}

function json(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** The newest step of `main` that HEAD contains; the base when it contains none after it */
function anchorOf(root: string, base: string): string {
  const main = ['refs/remotes/origin/main', 'refs/heads/main', 'HEAD'].find((ref) => resolves(root, ref)) ?? 'HEAD';
  const contained = new Set(lines(git(root, 'rev-list', `${base}..HEAD`)));
  return lines(git(root, 'rev-list', '--first-parent', `${base}..${main}`)).find((commit) => contained.has(commit)) ?? base;
}

function entriesOnMain(root: string, base: string, anchor: string) {
  const log = git(root, 'log', '--first-parent', '--diff-merges=first-parent', '--reverse', '--diff-filter=A', '--no-renames', '--name-only', '--format=%x00%H %cI', `${base}..${anchor}`, '--', 'changes/');
  return log.split('\0').filter(Boolean).flatMap((block) => {
    const [head = '', ...files] = lines(block);
    const [commit = '', date = ''] = head.split(' ');
    const entries = files.flatMap((file) => {
      const id = ENTRY_FILE.exec(file)?.[1];
      if (!id) return [];
      const entry = parseChangeEntry(id, json(git(root, 'show', `${commit}:${file}`)));
      if (!entry) throw new Error(`${file} reached main in ${commit.slice(0, 7)} but does not parse; count it by hand in src/data/versions.json and move "commit" there past it`);
      return [entry];
    });
    return entries.length > 0 ? [{ commit, date, entries }] : [];
  });
}

function readBase(root: string): VersionBase {
  const base = parseVersionBase(json(readFileSync(join(root, 'src/data/versions.json'), 'utf8')));
  if (!base) throw new Error('src/data/versions.json does not parse');
  return base;
}

/** Reads the versions of the checkout at `root`; `release` marks the build of the deploy */
export function readVersions(root: string, release = Boolean(process.env.GITHUB_SHA)): VersionReading {
  const base = readBase(root);
  if (!resolves(root, base.commit)) {
    throw new Error(`The Git history does not reach ${base.commit.slice(0, 7)}, where the version count starts. Fetch the full history (fetch-depth: 0, or "git fetch --unshallow").`);
  }

  const anchor = anchorOf(root, base.commit);
  const { state: released, merges } = computeVersions(base, entriesOnMain(root, base.commit, anchor));

  const onMain = new Set(lines(git(root, 'ls-tree', '--name-only', anchor, 'changes/')));
  const pending: ChangeEntry[] = [];
  const invalid: string[] = [];
  const folder = join(root, 'changes');
  for (const name of existsSync(folder) ? readdirSync(folder).sort() : []) {
    const file = `changes/${name}`;
    if (!name.endsWith('.json') || onMain.has(file)) continue;
    const entry = parseChangeEntry(name.slice(0, -'.json'.length), json(readFileSync(join(folder, name), 'utf8')));
    if (entry) pending.push(entry);
    else invalid.push(file);
  }

  const dev = !release || git(root, 'rev-parse', 'HEAD').trim() !== anchor || pending.length > 0 || invalid.length > 0;
  const current = applyMerge(released, pending).state;
  const minClient = minClientOf(base.minClient, [...merges, { version: current.app, entries: pending }]);
  return { base, anchor, merges, pending, invalid, released, current, minClient, dev };
}

/** Time stamp and topic of the newest migration this checkout brings; the deploy applies all of them before it starts the server */
export const latestMigration = (root: string): string | null =>
  readdirSync(join(root, 'supabase/migrations')).filter((name) => /^\d{14}_\w+\.sql$/.test(name)).sort().at(-1)?.replace(/\.sql$/, '') ?? null;

/** The number a build carries: `0.30.1-alpha`, outside the deploy `0.30.1-alpha+dev` */
export const buildVersion = ({ current, dev }: Pick<VersionReading, 'current' | 'dev'>): string => `${formatVersion(current.app)}${dev ? '+dev' : ''}`;

export interface BuildNumbers {
  /** The application, as `buildVersion` writes it */
  app: string;
  /** The assistant's package, always a plain number that only rises */
  assistantPackage: string;
  /** Oldest version whose pages may still write */
  minClient: string | null;
  /** Every part that has a usable state */
  parts: Partial<Record<PartId, string>>;
  /** Versions after the counted starting point, oldest first, with the release notes their entries name */
  releases: { version: string; date: string; notes: string[] }[];
}

/**
 * The numbers the build bakes in. A copy without the Git history (a source
 * archive, a shallow clone) still builds on a developer's machine, with the
 * counted starting numbers; the deploy fails instead of guessing.
 */
export function buildNumbers(root: string, release = Boolean(process.env.GITHUB_SHA)): BuildNumbers {
  let reading: Pick<VersionReading, 'current' | 'dev' | 'minClient' | 'merges' | 'pending'>;
  try {
    reading = readVersions(root, release);
  } catch (err) {
    if (release) throw err;
    console.warn('[versions] Counting from Git failed, using src/data/versions.json:', err instanceof Error ? err.message : err);
    const base = readBase(root);
    reading = { current: base, minClient: base.minClient, merges: [], pending: [], dev: true };
  }
  const parts = Object.fromEntries(Object.entries(reading.current.parts).map(([part, version]) => [part, formatVersion(version)]));
  const notesOf = (entries: readonly ChangeEntry[]) => entries.flatMap((entry) => (entry.note ? [entry.note] : []));
  // A merge that raised nothing shares its number with the one before it
  const releases: BuildNumbers['releases'] = [];
  const pending = reading.pending.length > 0 ? [{ version: reading.current.app, date: new Date().toISOString(), entries: reading.pending }] : [];
  for (const { version, date, entries } of [...reading.merges, ...pending]) {
    const number = formatVersion(version);
    const last = releases.at(-1);
    if (last?.version === number) last.notes.push(...notesOf(entries));
    else releases.push({ version: number, date: date.slice(0, 10), notes: notesOf(entries) });
  }
  return { app: buildVersion(reading), parts, releases, assistantPackage: formatVersion(reading.current.assistantPackage), minClient: reading.minClient && formatVersion(reading.minClient) };
}
