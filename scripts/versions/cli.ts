/**
 * `pnpm versions` (plan 20261221_plan_next_stage/01_versioning.md):
 *
 *   pnpm versions               state of main and the next numbers of this checkout
 *   pnpm versions --check       the pull request check (CI job "changes")
 *   pnpm versions --changelog   prints CHANGELOG.md
 *   pnpm versions --current     prints the number a build of this checkout carries
 *   pnpm versions --bundle DIR  writes RELEASE and CHANGELOG.md into a release (deploy)
 *   pnpm versions --past-tags   prints the tags of the versions that were online before
 *                               entries existed; it sets none
 *
 * Plain Node runs this file, so CI needs no install for the check.
 */
import { appendFileSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { applyMerge, rollbackFloor } from '../../src/lib/versions/compute.ts';
import { parseVersionHistory, type HistoricVersion } from '../../src/lib/versions/history.ts';
import { PART_IDS } from '../../src/lib/versions/parts.ts';
import { formatVersion, versionOrder } from '../../src/lib/versions/version.ts';
import { changelog } from './changelog.ts';
import { checkChanges, PARSER_LINE, partToName, suggestedEntry } from './check.ts';
import { buildVersion, git, readVersions, type VersionReading } from './git.ts';

const root = join(import.meta.dirname, '../..');

function readHistory(): HistoricVersion[] {
  const value: unknown = JSON.parse(readFileSync(join(root, 'src/data/version-history.json'), 'utf8'));
  const history = parseVersionHistory(value);
  if (!history) throw new Error('src/data/version-history.json does not parse');
  return history;
}

/** `encounters 0.7.0-alpha -> 0.7.1-alpha`, the application first */
function nextSteps({ released, pending }: VersionReading): string[] {
  const { state, raised, changes } = applyMerge(released, pending);
  if (!raised) return [];
  return [
    `application ${formatVersion(released.app)} -> ${formatVersion(state.app)}`,
    ...changes.map(({ part, from, to }) => `${part} ${from ? formatVersion(from) : 'new'} -> ${formatVersion(to)}`),
  ];
}

function show(reading: VersionReading): void {
  const { released, anchor, pending, invalid } = reading;
  console.log(`On main (${anchor.slice(0, 7)}): ${formatVersion(released.app)}\n`);
  for (const part of PART_IDS) {
    const version = released.parts[part];
    if (version) console.log(`  ${part.padEnd(18)}${formatVersion(version)}`);
  }
  console.log(`\nThis checkout: ${pending.length} new ${pending.length === 1 ? 'entry' : 'entries'}, build ${buildVersion(reading)}`);
  for (const line of nextSteps(reading)) console.log(`  ${line}`);
  if (reading.minClient) console.log(`  pages before ${formatVersion(reading.minClient)} can't save any more`);
  for (const file of invalid) console.log(`  not valid: ${file}`);
}

function check(reading: VersionReading): boolean {
  const { anchor, pending, invalid } = reading;
  const names = (text: string) => text.split('\0').filter(Boolean);
  const changed = names(git(root, 'diff', '--name-only', '--no-renames', '-z', anchor));
  const files = [...changed, ...names(git(root, 'ls-files', '--others', '--exclude-standard', '-z'))];
  const result = checkChanges({
    files,
    pending,
    invalid,
    edited: names(git(root, 'diff', '--name-only', '--no-renames', '--diff-filter=M', '-z', anchor, '--', 'changes/')).filter((file) => /^changes\/[^/]+\.json$/.test(file)),
    notes: new Set(readdirSync(join(root, 'src/data/releases')).map((name) => name.replace(/\.json$/, ''))),
    parserFiles: changed.filter((file) => partToName(file) && PARSER_LINE.test(git(root, 'diff', '--unified=0', anchor, '--', file))),
  });

  const steps = nextSteps(reading);
  const report = [
    steps.length > 0 ? steps.map((line) => `- ${line}`).join('\n') : 'No new version: nothing noticeable changes.',
    ...result.warnings.map((text) => `Warning: ${text}`),
    ...result.errors.map((text) => `Error: ${text}`),
  ];
  if (result.missing.length > 0) {
    const day = new Date().toISOString().slice(0, 10).replaceAll('-', '');
    report.push(
      `Add changes/${day}-<slug>.json, for example:\n\n\`\`\`json\n${suggestedEntry(result.missing)}\n\`\`\``,
      'Steps: "minor" for something new, "patch" for a fix or polish, "major" when open pages must not write any more, "none" with a "reason" when nobody notices.',
    );
  }
  console.log(report.join('\n\n'));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Versions\n\n${report.join('\n\n')}\n`);
  return result.errors.length === 0;
}

/** RELEASE: plain `key=value` lines, which scripts/rollback.sh and scripts/session-guard.sh read on the server */
function bundle(reading: VersionReading, folder: string): void {
  const floor = rollbackFloor(reading.merges);
  const release = [
    `version=${buildVersion(reading)}`,
    `order=${versionOrder(reading.current.app)}`,
    `commit=${git(root, 'rev-parse', 'HEAD').trim()}`,
    ...(reading.minClient ? [`min_client=${versionOrder(reading.minClient)}`] : []),
    ...(floor ? [`floor=${versionOrder(floor.version)}`, `floor_version=${formatVersion(floor.version)}`, `floor_reason=${floor.reason.replace(/\s+/g, ' ')}`] : []),
  ];
  writeFileSync(join(folder, 'RELEASE'), `${release.join('\n')}\n`);
  writeFileSync(join(folder, 'CHANGELOG.md'), changelog(reading.merges, readHistory()));
}

const [mode, argument] = process.argv.slice(2);
if (mode === undefined) show(readVersions(root));
else if (mode === '--check') process.exitCode = check(readVersions(root)) ? 0 : 1;
else if (mode === '--changelog') process.stdout.write(changelog(readVersions(root).merges, readHistory()));
else if (mode === '--current') console.log(buildVersion(readVersions(root)));
else if (mode === '--bundle' && argument) bundle(readVersions(root), argument);
else if (mode === '--past-tags') {
  for (const { version, commit } of readHistory().filter((row) => row.online)) console.log(`git tag v${formatVersion(version)} ${commit}`);
} else {
  console.error('Usage: pnpm versions [--check | --changelog | --current | --bundle DIR | --past-tags]');
  process.exitCode = 2;
}
