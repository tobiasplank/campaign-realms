/** Counting versions from a real Git history, the pull request check and the changelog (plan 01, phases 1 and 2) */
import { cpSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatVersion } from '../../../src/lib/versions/version';
import { changelog } from '../changelog';
import { checkChanges, PARSER_LINE, partToName, suggestedEntry, type ChangeFacts } from '../check';
import { buildNumbers, buildVersion, git, readVersions } from '../git';

let root = '';

const run = (...args: string[]) => git(root, '-c', 'user.name=Test', '-c', 'user.email=test@example.test', '-c', 'commit.gpgsign=false', ...args);

function write(path: string, value: unknown) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), JSON.stringify(value));
}

const add = (name: string, parts: object, more: object = {}) => write(`changes/${name}.json`, { parts, summary: `Change ${name}`, ...more });

function commit(message: string) {
  run('add', '-A');
  run('commit', '-q', '--allow-empty', '-m', message);
  return run('rev-parse', 'HEAD').trim();
}

const mergeInto = (branch: string) => {
  run('switch', '-q', 'main');
  run('merge', '-q', '--no-ff', '-m', `Merge ${branch}`, branch);
  return run('rev-parse', 'HEAD').trim();
};

const numbers = (release = false) => readVersions(root, release).merges.map(({ version }) => formatVersion(version));

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'realm-versions-'));
  run('init', '-q', '-b', 'main');
  const base = commit('Start');
  write('src/data/versions.json', { commit: base, app: '0.30.0-alpha', assistantPackage: '0.2.0', parts: { encounters: '0.7.0-alpha', quests: '0.3.0-alpha' } });
  commit('Count versions');
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('versions from the history', () => {
  it('count merges in the order they reached main, also when an older branch comes later', () => {
    run('switch', '-q', '-c', 'old');
    add('20261223-old', { quests: 'patch' });
    commit('Old work');
    run('switch', '-q', '-c', 'new', 'main');
    add('20270110-new', { encounters: 'minor' });
    commit('New work');
    mergeInto('new');
    const before = readVersions(root, true);
    expect(buildVersion(before)).toBe('0.31.0-alpha');
    const head = mergeInto('old');
    expect(numbers()).toEqual(['0.31.0-alpha', '0.31.1-alpha']);
    expect(readVersions(root, true).merges.at(-1)?.commit).toBe(head);
    // The earlier number stays with its commit
    expect(readVersions(root, true).merges[0]).toEqual(before.merges[0]);
  });

  it('count all entries of a branch as one merge, before and after it', () => {
    run('switch', '-q', '-c', 'feature');
    add('20261223-a', { quests: 'patch' });
    commit('First');
    add('20261224-b', { encounters: 'minor' });
    commit('Second');
    add('20261225-c', { encounters: 'patch' });
    const open = readVersions(root, true);
    expect(open.pending.map(({ id }) => id)).toEqual(['20261223-a', '20261224-b', '20261225-c']);
    expect(buildVersion(open)).toBe('0.31.0-alpha+dev');
    commit('Third');
    mergeInto('feature');
    expect(numbers()).toEqual(['0.31.0-alpha']);
    expect(buildVersion(readVersions(root, true))).toBe('0.31.0-alpha');
    expect(buildVersion(readVersions(root, false))).toBe('0.31.0-alpha+dev');
  });

  it('keep the number of an older commit when it is deployed again', () => {
    add('20261223-a', { quests: 'patch' });
    const first = commit('First');
    add('20261224-b', { quests: 'patch' });
    commit('Second');
    run('switch', '-q', '--detach', first);
    expect(buildVersion(readVersions(root, true))).toBe('0.30.1-alpha');
  });

  it('read an entry as it reached main: later edits, removal and archiving change nothing', () => {
    add('20261223-a', { quests: 'minor' });
    add('20261224-b', { quests: 'patch' });
    commit('Entries');
    add('20261223-a', { quests: 'patch' });
    rmSync(join(root, 'changes/20261224-b.json'));
    commit('Edit and remove');
    mkdirSync(join(root, 'changes/archive'));
    renameSync(join(root, 'changes/20261223-a.json'), join(root, 'changes/archive/20261223-a.json'));
    commit('Archive');
    expect(numbers()).toEqual(['0.31.0-alpha']);
    expect(readVersions(root, true).pending).toEqual([]);
  });

  it('remember the newest version that shut old pages out, open entries included', () => {
    const oldest = () => buildNumbers(root, true).minClient;
    expect(oldest()).toBeNull();
    add('20261223-a', { encounters: 'major' }, { minClient: true });
    expect(oldest()).toBe('0.31.0-alpha');
    commit('Shut out');
    add('20261224-b', { quests: 'minor' });
    commit('Later');
    expect([buildNumbers(root, true).app, oldest()]).toEqual(['0.32.0-alpha', '0.31.0-alpha']);
    add('20261225-c', { quests: 'major' }, { minClient: true });
    expect(oldest()).toBe('0.33.0-alpha');
  });

  it('report entries that do not parse, before and after the merge', () => {
    add('20261223-a', { fights: 'minor' });
    expect(readVersions(root).invalid).toEqual(['changes/20261223-a.json']);
    commit('Broken');
    expect(() => readVersions(root)).toThrow(/20261223-a\.json reached main/);
  });

  it('tell the versions page which release notes belong to which version', () => {
    add('20261223-a', { quests: 'minor' }, { note: '20261223-first' });
    commit('First');
    add('20261224-b', { quests: 'none' }, { reason: 'Moves code', note: '20261224-second' });
    commit('Second');
    add('20261225-c', { quests: 'patch' }, { note: '20261225-open' });
    expect(buildNumbers(root, false).releases.map(({ version, notes }) => [version, notes])).toEqual([
      ['0.31.0-alpha', ['20261223-first', '20261224-second']],
      ['0.31.1-alpha', ['20261225-open']],
    ]);
  });

  it('need the full history for a deploy, but not to work on a copy', () => {
    const copy = mkdtempSync(join(tmpdir(), 'realm-copy-'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      git(copy, 'clone', '-q', '--depth', '1', `file://${root}`, 'shallow');
      const shallow = join(copy, 'shallow');
      expect(() => buildNumbers(shallow, true)).toThrow(/fetch-depth: 0/);
      expect(buildNumbers(shallow, false)).toEqual({ app: '0.30.0-alpha+dev', assistantPackage: '0.2.0', minClient: null, parts: { encounters: '0.7.0-alpha', quests: '0.3.0-alpha' }, releases: [] });
      mkdirSync(join(copy, 'plain'));
      cpSync(join(root, 'src'), join(copy, 'plain/src'), { recursive: true });
      expect(buildNumbers(join(copy, 'plain'), false).app).toBe('0.30.0-alpha+dev');
      expect(warn).toHaveBeenCalledTimes(2);
    } finally {
      warn.mockRestore();
      rmSync(copy, { recursive: true, force: true });
    }
  });

  it('fill the changelog, newest first, with merges that share a number together', () => {
    add('20261223-a', { quests: 'minor' });
    commit('First');
    add('20261224-b', { quests: 'none' }, { reason: 'Moves code' });
    commit('Second');
    const text = changelog(readVersions(root).merges, [
      { version: { major: 0, minor: 30, patch: 0, stage: 'alpha' }, date: '2026-12-21', commit: '', online: true, title: { en: 'Fantasy look', de: 'Fantasy-Gestaltung' }, parts: {}, points: [], art: null },
    ]);
    expect(text.match(/^## \S+/gm)).toEqual(['## 0.31.0-alpha', '## 0.30.0-alpha']);
    expect(text).toContain('- Change 20261223-a\n- Change 20261224-b\n\nParts: quests 0.4.0-alpha\n');
    expect(text).toContain('- Fantasy look\n');
  });
});

describe('the pull request check', () => {
  const entry = (parts: ChangeFacts['pending'][number]['parts'], note?: string) => ({ id: '20261228-a', parts, summary: 'x', minClient: false, note });
  const facts = (more: Partial<ChangeFacts>): ChangeFacts => ({ files: [], pending: [], invalid: [], edited: [], notes: new Set(['20261220-known']), parserFiles: [], ...more });

  it('asks for every touched part', () => {
    const files = ['src/lib/quests/quest.ts', 'src/components/encounters/EncounterRun.tsx', 'src/i18n/en.ts', 'scripts/a.mjs'];
    expect(checkChanges(facts({ files })).missing).toEqual(['encounters', 'quests']);
    expect(checkChanges(facts({ files, pending: [entry({ quests: 'patch' })] })).errors).toEqual(['No change entry names: encounters']);
    expect(checkChanges(facts({ files, pending: [entry({ quests: 'none', encounters: 'minor' })] })).errors).toEqual([]);
  });

  it('asks nothing for tests, shared files and files outside the application', () => {
    expect(['src/lib/quests/__tests__/quest.test.ts', 'src/i18n/de.ts', '.github/workflows/ci.yml', 'supabase/migrations/1.sql'].map(partToName)).toEqual([null, null, null, null]);
  });

  it('refuses broken and edited entries and unknown release notes', () => {
    const result = checkChanges(facts({ invalid: ['changes/a.json'], edited: ['changes/20261223-b.json'], pending: [entry({ quests: 'patch' }, '20261228-missing')] }));
    expect(result.errors).toHaveLength(3);
    expect(checkChanges(facts({ pending: [entry({ quests: 'patch' }, '20261220-known')] })).errors).toEqual([]);
  });

  it('warns when a parser changes with a small step', () => {
    const parserFiles = ['src/lib/quests/quest.ts'];
    expect(checkChanges(facts({ files: parserFiles, parserFiles, pending: [entry({ quests: 'patch' })] })).warnings).toHaveLength(1);
    expect(checkChanges(facts({ files: parserFiles, parserFiles, pending: [entry({ quests: 'major' })] })).warnings).toEqual([]);
    expect(PARSER_LINE.test("--- a/x.ts\n+++ b/x.ts\n@@ -1 +1 @@\n+  const fields = objectWith(value, ['a']);")).toBe(true);
    expect(PARSER_LINE.test('+++ b/function parseThing.ts\n+const quest = parseQuest(value);')).toBe(false);
  });

  it('offers an entry to copy', () => {
    expect(JSON.parse(suggestedEntry(['quests']))).toMatchObject({ parts: { quests: 'patch' } });
  });
});
